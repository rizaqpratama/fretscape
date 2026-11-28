import { optimizeFingering, type FingeringEvent } from "@/engine/fingering";
import { STANDARD_TUNING } from "@/engine/fretboard/tuning";
import { buildMeasures } from "@/engine/music/measures";
import { SCHEMA_VERSION, SongSchema, type NoteEvent, type Song, type Track } from "@/engine/music/schema";
import { TempoMap } from "@/engine/music/tempo-map";
import { parseMidi, type MidiNote } from "./smf";

export interface MidiImportResult {
  song: Song;
  warnings: string[];
}

const BASS_TUNING = [43, 38, 33, 28]; // G2 D2 A1 E1
const DRUM_CHANNEL = 9;
const FRET_COUNT = 24;

/**
 * MIDI has pitches but no strings or frets, so every part is run through the fingering
 * optimizer. Drums are skipped; out-of-range notes are moved by octaves; notes starting
 * within a 1/32 note of each other are treated as one chord (humanized playing).
 */
export function midiToSong(data: Uint8Array, fileName?: string): MidiImportResult {
  const midi = parseMidi(data);
  const warnings: string[] = [];
  const ppq = midi.ppq;
  const tempoMap = midi.tempos.length ? dedupeTempos(midi.tempos) : [{ tick: 0, bpm: 120 }];
  if (tempoMap[0]!.tick !== 0) tempoMap.unshift({ tick: 0, bpm: tempoMap[0]!.bpm });
  const tm = new TempoMap(tempoMap, ppq);

  // One part per (track, channel); format-0 files keep everything in one track.
  const parts: { name: string; program: number; notes: MidiNote[] }[] = [];
  let skippedDrums = false;
  midi.tracks.forEach((t, ti) => {
    const channels = [...new Set(t.notes.map((n) => n.channel))].sort((a, b) => a - b);
    for (const ch of channels) {
      if (ch === DRUM_CHANNEL) {
        skippedDrums = true;
        continue;
      }
      const notes = t.notes.filter((n) => n.channel === ch);
      const base = t.name || `Track ${ti + 1}`;
      parts.push({ name: channels.length > 1 ? `${base} (ch ${ch + 1})` : base, program: t.programs[ch] ?? 24, notes });
    }
  });
  if (skippedDrums) warnings.push("Drum parts (MIDI channel 10) were skipped.");
  if (parts.length === 0) throw new Error("This MIDI file has no pitched notes to place on a fretboard.");

  const endTick = Math.max(...parts.flatMap((p) => p.notes.map((n) => n.endTick)));
  const tsEvents = midi.timeSignatures.length
    ? dedupeTimeSignatures(midi.timeSignatures)
    : [{ tick: 0, numerator: 4, denominator: 4 }];
  if (tsEvents[0]!.tick !== 0) tsEvents.unshift({ tick: 0, numerator: 4, denominator: 4 });
  // Enough measures to cover the music.
  let measureCount = 1;
  const endOf = (n: number) => {
    const ms = buildMeasures(tsEvents, n, ppq);
    const last = ms[ms.length - 1]!;
    return last.startTick + last.durationTicks;
  };
  while (endOf(measureCount) < endTick) measureCount++;
  const measures = buildMeasures(tsEvents, measureCount, ppq);
  // Time signatures that fall mid-measure in the file are snapped to measure starts by buildMeasures.
  const timeSignatures = dedupeTimeSignatures(
    measures.map((m) => ({ tick: m.startTick, numerator: m.numerator, denominator: m.denominator })),
  );

  const tracks: Track[] = [];
  let transposed = 0;
  let dropped = 0;
  parts.forEach((part, pi) => {
    const isBass = part.program >= 32 && part.program <= 39;
    const tuning = isBass ? BASS_TUNING : STANDARD_TUNING;
    const lowest = Math.min(...tuning);
    const highest = Math.max(...tuning) + FRET_COUNT;
    const trackId = `m${pi}`;

    // Fit pitches into the instrument's range by octaves.
    const notes = part.notes.map((n) => {
      let m = n.midi;
      while (m < lowest) m += 12;
      while (m > highest) m -= 12;
      if (m !== n.midi) transposed++;
      return { ...n, midi: m };
    });

    // Group near-simultaneous onsets into events.
    const tolerance = Math.max(1, Math.round(ppq / 8));
    const groups: { tick: number; notes: typeof notes }[] = [];
    for (const n of notes) {
      const g = groups[groups.length - 1];
      if (g && n.startTick - g.tick <= tolerance) {
        if (!g.notes.some((x) => x.midi === n.midi)) g.notes.push(n);
      } else groups.push({ tick: n.startTick, notes: [n] });
    }
    const events: FingeringEvent[] = groups.map((g) => ({
      time: tm.tickToSeconds(g.tick),
      end: Math.max(...g.notes.map((n) => tm.tickToSeconds(n.endTick))),
      notes: g.notes.map((n) => ({ midi: n.midi })),
    }));
    const result = optimizeFingering(events, { tuning, fretCount: FRET_COUNT });
    dropped += result.unplayable.length;

    const out: NoteEvent[] = [];
    result.events.forEach((ev, i) => {
      const g = groups[i]!;
      const pool = [...g.notes];
      for (const fn of ev.notes) {
        const k = pool.findIndex((n) => n.midi === fn.midi);
        if (k < 0) continue;
        const src = pool.splice(k, 1)[0]!;
        out.push({
          id: `${trackId}-n${out.length}`,
          trackId,
          string: fn.string,
          fret: fn.fret,
          midiNote: fn.midi,
          startTick: g.tick,
          durationTicks: Math.max(1, src.endTick - g.tick),
          velocity: Math.max(0.05, Math.min(1, src.velocity)),
          techniques: [],
          ...(fn.finger !== undefined ? { finger: fn.finger } : {}),
        });
      }
    });
    tracks.push({
      id: trackId,
      name: part.name,
      instrument: isBass ? "bass" : "guitar",
      tuning: [...tuning],
      capo: 0,
      fretCount: FRET_COUNT,
      notes: out.sort((a, b) => a.startTick - b.startTick || a.string - b.string),
    });
  });
  if (transposed) warnings.push(`${transposed} note(s) were outside the instrument's range and moved by octaves.`);
  if (dropped) warnings.push(`${dropped} note(s) could not be fingered (too many notes at once) and were left out.`);
  warnings.push("String and fret positions were generated by the fingering optimizer (MIDI has no tab information).");

  const song: Song = {
    schemaVersion: SCHEMA_VERSION,
    id: globalThis.crypto?.randomUUID?.() ?? `midi-${Date.now().toString(36)}`,
    title: fileName?.replace(/\.(mid|midi)$/i, "") || "MIDI import",
    source: { format: "midi", ...(fileName ? { fileName } : {}) },
    ticksPerQuarterNote: ppq,
    tempoMap,
    timeSignatures,
    measures,
    tracks,
  };
  return { song: SongSchema.parse(song), warnings };
}

function dedupeTempos(list: { tick: number; bpm: number }[]) {
  const out: { tick: number; bpm: number }[] = [];
  for (const t of [...list].sort((a, b) => a.tick - b.tick)) {
    const bpm = Math.round(t.bpm * 1000) / 1000;
    const last = out[out.length - 1];
    if (last && last.tick === t.tick) last.bpm = bpm;
    else if (!last || last.bpm !== bpm) out.push({ tick: t.tick, bpm });
  }
  return out;
}

function dedupeTimeSignatures(list: { tick: number; numerator: number; denominator: number }[]) {
  const out: typeof list = [];
  for (const t of [...list].sort((a, b) => a.tick - b.tick)) {
    const last = out[out.length - 1];
    if (last && last.tick === t.tick) Object.assign(last, t);
    else if (!last || last.numerator !== t.numerator || last.denominator !== t.denominator) out.push({ ...t });
  }
  return out;
}
