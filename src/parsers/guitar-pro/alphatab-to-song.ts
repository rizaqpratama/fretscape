import type { model } from "@coderline/alphatab";
import { measureTicks } from "@/engine/music/measures";
import {
  SCHEMA_VERSION,
  SongSchema,
  type Direction,
  type GuitarTechnique,
  type Measure,
  type NoteEvent,
  type Song,
  type TempoEvent,
  type TimeSignatureEvent,
  type Track,
} from "@/engine/music/schema";

type Score = model.Score;
type ATNote = model.Note;
type ATBeat = model.Beat;

/** alphaTab always uses 960 ticks per quarter note (MidiUtils.QuarterTime). */
const ALPHATAB_PPQ = 960;

export interface ImportResult {
  song: Song;
  warnings: string[];
}

// alphaTab enum values (stable public API, mirrored here so this module has no runtime import).
const SLIDE_OUT = { Shift: 1, Legato: 2, OutUp: 3, OutDown: 4, PickSlideDown: 5, PickSlideUp: 6 } as const;
const SLIDE_IN = { IntoFromBelow: 1, IntoFromAbove: 2 } as const;
const HARMONIC: Record<number, Extract<GuitarTechnique, { type: "harmonic" }>["kind"]> = {
  1: "natural",
  2: "artificial",
  3: "pinch",
  4: "tapped",
  5: "semi",
  6: "feedback",
};
/** alphaTab `Direction` enum (public API) → our direction names. */
const ALPHATAB_DIRECTION: Record<number, Direction> = {
  0: "fine",
  1: "segno",
  2: "segno-segno",
  3: "coda",
  4: "double-coda",
  5: "dc",
  6: "dc-al-coda",
  7: "dc-al-double-coda",
  8: "dc-al-fine",
  9: "ds",
  10: "ds-al-coda",
  11: "ds-al-double-coda",
  12: "ds-al-fine",
  13: "dss",
  14: "dss-al-coda",
  15: "dss-al-double-coda",
  16: "dss-al-fine",
  17: "to-coda",
  18: "to-double-coda",
};
const DYNAMIC_VELOCITY: Record<number, number> = {
  10: 0.15, 9: 0.2, 8: 0.25, 0: 0.3, 1: 0.4, 2: 0.5, 3: 0.6, 4: 0.7, 5: 0.8, 6: 0.9, 7: 0.95, 11: 1,
};

export function scoreToSong(score: Score, fileName?: string): ImportResult {
  const warnings: string[] = [];
  const ppq = ALPHATAB_PPQ;

  // ── measures, time signatures, tempo ────────────────────────────────────────
  const measures: Measure[] = [];
  const timeSignatures: TimeSignatureEvent[] = [];
  const tempoMap: TempoEvent[] = [{ tick: 0, bpm: score.tempo > 0 ? score.tempo : 120 }];
  for (const mb of score.masterBars) {
    const durationTicks = Math.max(1, mb.calculateDuration());
    const m: Measure = {
      index: mb.index,
      startTick: mb.start,
      durationTicks,
      numerator: mb.timeSignatureNumerator,
      denominator: mb.timeSignatureDenominator,
    };
    if (mb.isRepeatStart) m.repeatStart = true;
    if (mb.repeatCount > 0) m.repeatCount = mb.repeatCount;
    if (mb.alternateEndings) m.alternateEndings = mb.alternateEndings;
    if (mb.section?.text) m.marker = mb.section.text;
    if (mb.directions && mb.directions.size > 0) {
      const dirs = [...mb.directions].map((d) => ALPHATAB_DIRECTION[d]).filter((d): d is Direction => !!d);
      if (dirs.length) m.directions = dirs;
    }
    measures.push(m);

    const prev = timeSignatures[timeSignatures.length - 1];
    if (!prev || prev.numerator !== m.numerator || prev.denominator !== m.denominator) {
      timeSignatures.push({ tick: mb.start, numerator: m.numerator, denominator: m.denominator });
    }
    for (const a of mb.tempoAutomations) {
      if (!(a.value > 0)) continue;
      const tick = Math.round(mb.start + a.ratioPosition * durationTicks);
      const last = tempoMap[tempoMap.length - 1]!;
      if (last.tick === tick) last.bpm = a.value;
      else if (last.bpm !== a.value) tempoMap.push({ tick, bpm: a.value });
    }
    if (!mb.isAnacrusis && durationTicks !== measureTicks(m.numerator, m.denominator, ppq)) {
      warnings.push(`Measure ${mb.index + 1} has an unusual length.`);
    }
  }
  if (measures.length === 0) throw new Error("The file contains no measures.");

  // ── tracks ──────────────────────────────────────────────────────────────────
  const tracks: Track[] = [];
  let skipped = 0;
  for (const t of score.tracks) {
    const staff = t.staves.find((s) => !s.isPercussion && s.stringTuning.tunings.length > 0);
    if (!staff) {
      skipped++;
      continue;
    }
    const trackId = `t${t.index}`;
    const tuning = [...staff.stringTuning.tunings]; // alphaTab: highest string first, like ours
    const capo = staff.capo;
    const stringCount = tuning.length;
    const notes: NoteEvent[] = [];
    const byAlphaTabId = new Map<number, NoteEvent>();
    let maxFret = 0;
    let counter = 0;

    for (const bar of staff.bars) {
      for (const voice of bar.voices) {
        for (const beat of voice.beats) {
          if (beat.isRest || beat.isEmpty) continue;
          for (const n of beat.notes) {
            if (!n.isStringed || !n.isVisible) continue;
            if (n.isTieDestination && n.tieOrigin) {
              const origin = byAlphaTabId.get(rootTieOrigin(n).id);
              if (origin) {
                origin.durationTicks = Math.max(
                  origin.durationTicks,
                  beat.absolutePlaybackStart + beat.playbackDuration - origin.startTick,
                );
                byAlphaTabId.set(n.id, origin);
                continue;
              }
            }
            const string = stringCount - n.string;
            if (string < 0 || string >= stringCount) {
              warnings.push(`Skipped a note on a non-existent string in track "${t.name}".`);
              continue;
            }
            const fret = n.fret + capo;
            maxFret = Math.max(maxFret, fret);
            const midiNote = tuning[string]! + fret;
            if (midiNote < 0 || midiNote > 127) continue;
            const ev: NoteEvent = {
              id: `${trackId}-n${counter++}`,
              trackId,
              string,
              fret,
              midiNote,
              startTick: beat.absolutePlaybackStart,
              durationTicks: Math.max(1, beat.playbackDuration),
              velocity: velocityOf(n, beat),
              techniques: techniquesOf(n, beat, capo),
            };
            const finger = n.leftHandFinger;
            if (finger >= 0 && finger <= 4) ev.finger = finger;
            if (beat.pickStroke === 1) ev.pickingDirection = "up";
            else if (beat.pickStroke === 2) ev.pickingDirection = "down";
            if (beat.hasTuplet) ev.tuplet = { numerator: beat.tupletNumerator, denominator: beat.tupletDenominator };
            if (beat.graceType !== 0) ev.grace = true;
            notes.push(ev);
            byAlphaTabId.set(n.id, ev);
          }
        }
      }
    }
    notes.sort((a, b) => a.startTick - b.startTick || a.string - b.string);
    tracks.push({
      id: trackId,
      name: t.name || `Track ${t.index + 1}`,
      instrument: guessInstrument(t.playbackInfo.program, stringCount, tuning),
      tuning,
      capo,
      fretCount: Math.min(36, Math.max(24, maxFret)),
      notes,
    });
  }
  if (skipped > 0) warnings.push(`${skipped} non-guitar track(s) (drums, piano, …) were skipped.`);
  if (tracks.length === 0) throw new Error("No fretted (guitar/bass) tracks found in this file.");

  const song: Song = {
    schemaVersion: SCHEMA_VERSION,
    id: newId(),
    title: score.title?.trim() || fileName?.replace(/\.[^.]+$/, "") || "Untitled",
    ...(score.artist?.trim() ? { artist: score.artist.trim() } : {}),
    source: { format: "guitar-pro", ...(fileName ? { fileName } : {}) },
    ticksPerQuarterNote: ppq,
    tempoMap,
    timeSignatures,
    measures,
    tracks,
  };
  return { song: SongSchema.parse(song), warnings };
}

function rootTieOrigin(n: ATNote): ATNote {
  let cur = n;
  while (cur.isTieDestination && cur.tieOrigin) cur = cur.tieOrigin;
  return cur;
}

function velocityOf(n: ATNote, beat: ATBeat): number {
  let v = DYNAMIC_VELOCITY[n.dynamics] ?? DYNAMIC_VELOCITY[beat.dynamics] ?? 0.75;
  if (n.isGhost) v *= 0.5;
  if (n.accentuated) v = Math.min(1, v + 0.15);
  return v;
}

function techniquesOf(n: ATNote, beat: ATBeat, capo: number): GuitarTechnique[] {
  const out: GuitarTechnique[] = [];
  if (n.isHammerPullDestination && n.hammerPullOrigin) {
    out.push(n.fret >= n.hammerPullOrigin.fret ? { type: "hammer-on" } : { type: "pull-off" });
  }
  switch (n.slideOutType) {
    case SLIDE_OUT.Shift:
    case SLIDE_OUT.Legato: {
      const target = n.slideTarget;
      out.push({
        type: "slide",
        style: n.slideOutType === SLIDE_OUT.Legato ? "legato" : "shift",
        ...(target ? { toFret: target.fret + capo } : {}),
      });
      break;
    }
    case SLIDE_OUT.OutDown:
    case SLIDE_OUT.PickSlideDown:
      out.push({ type: "slide", style: "out-down" });
      break;
    case SLIDE_OUT.OutUp:
    case SLIDE_OUT.PickSlideUp:
      out.push({ type: "slide", style: "out-up" });
      break;
  }
  if (n.slideInType === SLIDE_IN.IntoFromBelow) out.push({ type: "slide", style: "in-from-below" });
  if (n.slideInType === SLIDE_IN.IntoFromAbove) out.push({ type: "slide", style: "in-from-above" });
  if (n.hasBend && n.maxBendPoint) out.push({ type: "bend", semitones: n.maxBendPoint.value / 2 });
  const vib = n.vibrato || beat.vibrato;
  if (vib) out.push({ type: "vibrato", width: vib === 2 ? "wide" : "slight" });
  if (n.isPalmMute) out.push({ type: "palm-mute" });
  if (n.isDead) out.push({ type: "dead-note" });
  if (n.isLetRing) out.push({ type: "let-ring" });
  const h = HARMONIC[n.harmonicType];
  if (h) out.push({ type: "harmonic", kind: h });
  if (beat.tap || n.isLeftHandTapped) out.push({ type: "tapping" });
  if (n.isGhost) out.push({ type: "ghost-note" });
  if (n.isStaccato) out.push({ type: "staccato" });
  if (n.accentuated) out.push({ type: "accent" });
  return out;
}

function guessInstrument(program: number, strings: number, tuning: number[]): Track["instrument"] {
  if (program >= 32 && program <= 39) return "bass";
  if (strings <= 5 && Math.min(...tuning) < 36) return "bass";
  if (program >= 24 && program <= 31) return "guitar";
  return strings >= 6 ? "guitar" : "other";
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `song-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
