import { beatsBetween, measureIndexAtTick } from "../music/measures";
import { playbackOrder } from "../music/repeats";
import { type GuitarTechnique, type Measure, type NoteEvent, type Song } from "../music/schema";
import { TempoMap } from "../music/tempo-map";
import { hasTechnique } from "../techniques/registry";

/** Audio rendering hints derived from techniques. All times are song seconds. */
export interface AudioHints {
  /** Do not trigger a new pluck (e.g. target of a legato slide; the origin keeps sounding). */
  silent: boolean;
  /** Hammer-on / pull-off: no pick attack. */
  softAttack: boolean;
  /** When the sound should stop (may exceed `end` for a legato slide origin). */
  sustainUntil: number;
  /** Pitch glide toward another pitch (slides). */
  glide?: { start: number; end: number; toMidi: number };
  /** Muted / percussive notes decay quickly. */
  damped: boolean;
  /** Bend: pitch rises by `semitones` between `start` and `peak`, then holds. */
  bend?: { start: number; peak: number; semitones: number };
  /** Vibrato: pitch modulation between `start` and `end` (never overlapping a ramp). */
  vibrato?: { start: number; end: number; depth: number; rateHz: number };
  /** Sounding pitch when it differs from the fretted one (harmonics). */
  soundingMidi?: number;
}

export interface TimelineNote {
  /** Unique per performance: the written note id, plus "#2", "#3"… on repeated passes. */
  id: string;
  /** The written note this performs (for the tab and editing). */
  sourceId: string;
  /** Start tick of the written note (tab position). */
  writtenTick: number;
  trackId: string;
  string: number;
  fret: number;
  midi: number;
  startTick: number;
  endTick: number;
  /** Song seconds at speed 1.0. */
  start: number;
  end: number;
  velocity: number;
  techniques: GuitarTechnique[];
  finger?: number;
  audio: AudioHints;
}

/**
 * A measure as performed. With repeats, a written measure appears once per pass. Ticks and
 * times are in the performance domain; `written` points back to the written measure.
 */
export interface TimelineMeasure {
  /** Index in performance order. */
  index: number;
  /** Index of the written measure. */
  written: number;
  /** 1 on the first time through, 2 on the repeat, … */
  pass: number;
  startTick: number;
  endTick: number;
  start: number;
  end: number;
  numerator: number;
  denominator: number;
}

export interface TimelineBeat {
  time: number;
  tick: number;
  accent: boolean;
}

export interface Timeline {
  song: Song;
  /** Performance-domain tempo map (repeats expanded). */
  tempoMap: TempoMap;
  /** Measures in performance order. */
  measures: TimelineMeasure[];
  /** True when repeats/endings make performance differ from the written order. */
  expanded: boolean;
  beats: TimelineBeat[];
  /** All notes of all tracks, sorted by start then string. */
  notes: TimelineNote[];
  byTrack: Map<string, TimelineNote[]>;
  duration: number;
  endTick: number;
}

const SLIDE_GLIDE_MAX = 0.14;

export function compileTimeline(song: Song): Timeline {
  const ppq = song.ticksPerQuarterNote;
  const written = song.measures;
  const writtenTempo = new TempoMap(song.tempoMap, ppq);
  const order = playbackOrder(written);
  const expanded = order.length !== written.length || order.some((w, i) => w !== i);

  // ── performance measures and tempo ────────────────────────────────────────
  const passes = new Map<number, number>();
  const perf: (Omit<TimelineMeasure, "start" | "end"> & { src: Measure })[] = [];
  const tempoEvents: { tick: number; bpm: number }[] = [];
  let tick = 0;
  order.forEach((w, k) => {
    const wm = written[w]!;
    const pass = (passes.get(w) ?? 0) + 1;
    passes.set(w, pass);
    perf.push({
      index: k,
      written: w,
      pass,
      startTick: tick,
      endTick: tick + wm.durationTicks,
      numerator: wm.numerator,
      denominator: wm.denominator,
      src: wm,
    });
    tempoEvents.push({ tick, bpm: writtenTempo.bpmAtTick(wm.startTick) });
    for (const e of song.tempoMap) {
      if (e.tick > wm.startTick && e.tick < wm.startTick + wm.durationTicks) {
        tempoEvents.push({ tick: tick + e.tick - wm.startTick, bpm: e.bpm });
      }
    }
    tick += wm.durationTicks;
  });
  const endTick = tick;
  const tempoMap = expanded ? new TempoMap(tempoEvents, ppq) : writtenTempo;
  const measures: TimelineMeasure[] = perf.map((m) => ({
    index: m.index,
    written: m.written,
    pass: m.pass,
    startTick: m.startTick,
    endTick: m.endTick,
    numerator: m.numerator,
    denominator: m.denominator,
    start: tempoMap.tickToSeconds(m.startTick),
    end: tempoMap.tickToSeconds(m.endTick),
  }));

  const beats: TimelineBeat[] = [];
  const perfMeasures = measures.map((m) => ({
    index: m.index,
    startTick: m.startTick,
    durationTicks: m.endTick - m.startTick,
    numerator: m.numerator,
    denominator: m.denominator,
  }));
  for (const b of beatsBetween(perfMeasures, 0, endTick, ppq)) {
    beats.push({ tick: b.tick, time: tempoMap.tickToSeconds(b.tick), accent: b.beat === 0 });
  }

  const byTrack = new Map<string, TimelineNote[]>();
  const all: TimelineNote[] = [];
  for (const track of song.tracks) {
    // Notes grouped by the written measure they start in.
    const perWritten: NoteEvent[][] = written.map(() => []);
    for (const n of track.notes) perWritten[measureIndexAtTick(written, n.startTick)]!.push(n);
    const notes: TimelineNote[] = [];
    for (const pm of perf) {
      for (const n of perWritten[pm.written]!) {
        const startTick = pm.startTick + (n.startTick - pm.src.startTick);
        const start = tempoMap.tickToSeconds(startTick);
        const end = tempoMap.tickToSeconds(startTick + n.durationTicks);
        const softAttack = n.techniques.some((t) => t.type === "hammer-on" || t.type === "pull-off");
        const damped = n.techniques.some((t) => t.type === "palm-mute" || t.type === "dead-note");
        const harmonic = n.techniques.find((t) => t.type === "harmonic");
        const soundingMidi = harmonic ? harmonicPitch(track.tuning[n.string]!, n.fret, harmonic.kind) : undefined;
        notes.push({
          id: pm.pass === 1 ? n.id : `${n.id}#${pm.pass}`,
          sourceId: n.id,
          writtenTick: n.startTick,
          trackId: track.id,
          string: n.string,
          fret: n.fret,
          midi: n.midiNote,
          startTick,
          endTick: startTick + n.durationTicks,
          start,
          end,
          velocity: n.velocity,
          techniques: n.techniques,
          ...(n.finger !== undefined ? { finger: n.finger } : {}),
          audio: {
            silent: false,
            softAttack,
            sustainUntil: end,
            damped,
            ...(soundingMidi !== undefined && soundingMidi !== n.midiNote ? { soundingMidi } : {}),
          },
        });
      }
    }
    notes.sort((a, b) => a.start - b.start || a.string - b.string);

    // Per-string monophony and slide resolution.
    const perString = new Map<number, TimelineNote[]>();
    for (const n of notes) {
      const list = perString.get(n.string) ?? [];
      list.push(n);
      perString.set(n.string, list);
    }
    for (const list of perString.values()) {
      for (let i = 0; i < list.length; i++) {
        const n = list[i]!;
        const next = list[i + 1];
        if (next && next.start < n.end) {
          n.end = next.start;
          n.endTick = next.startTick;
          n.audio.sustainUntil = Math.min(n.audio.sustainUntil, next.start);
        }
        const slide = hasTechnique(n.techniques, "slide");
        if (slide && next && (slide.style === "legato" || slide.style === "shift") && slide.toFret === next.fret) {
          const glideLen = Math.min(SLIDE_GLIDE_MAX, (n.end - n.start) * 0.5);
          n.audio.glide = { start: n.end - glideLen, end: n.end, toMidi: next.midi };
          if (slide.style === "legato" && next.start <= n.end + 1e-6) {
            n.audio.sustainUntil = next.end;
            next.audio.silent = true;
          }
        }
      }
    }
    for (const n of notes) addExpressionHints(n);
    byTrack.set(track.id, notes);
    all.push(...notes);
  }
  all.sort((a, b) => a.start - b.start || a.string - b.string);

  return {
    song,
    tempoMap,
    measures,
    expanded,
    beats,
    notes: all,
    byTrack,
    duration: tempoMap.tickToSeconds(endTick),
    endTick,
  };
}

const BEND_RISE_MAX = 0.25;

/** Bend and vibrato hints, placed so the audio ramps never overlap. */
function addExpressionHints(n: TimelineNote): void {
  const dur = n.end - n.start;
  if (dur <= 0) return;
  const bend = hasTechnique(n.techniques, "bend");
  let free = n.start; // earliest time no pitch ramp is running
  if (bend && bend.semitones > 0) {
    const start = n.start + Math.min(0.03, dur * 0.1);
    const peak = start + Math.min(BEND_RISE_MAX, dur * 0.4);
    n.audio.bend = { start, peak, semitones: bend.semitones };
    free = peak;
  }
  const vib = hasTechnique(n.techniques, "vibrato");
  if (vib) {
    const start = Math.max(n.start + Math.min(0.12, dur * 0.25), free + 0.02);
    const stop = Math.min(n.audio.sustainUntil, n.audio.glide ? n.audio.glide.start : Infinity) - 0.02;
    if (stop - start >= 0.08) {
      n.audio.vibrato = { start, end: stop, depth: vib.width === "wide" ? 0.5 : 0.25, rateHz: 5.5 };
    }
  }
}

/**
 * Sounding pitch of a harmonic. Natural harmonics depend on where the string is touched
 * (12th fret = octave, 7th/19th = octave + fifth, 5th/24th = two octaves, …); artificial,
 * tapped and semi harmonics sound an octave above the fretted note; pinch harmonics vary with
 * the picking position, so an octave + fifth is used as a typical value.
 */
export function harmonicPitch(openMidi: number, fret: number, kind: string): number {
  if (kind === "natural") {
    const table: Record<number, number> = { 12: 12, 24: 24, 7: 19, 19: 19, 5: 24, 4: 28, 9: 28, 16: 28, 3: 31 };
    return openMidi + (table[fret] ?? 12);
  }
  if (kind === "pinch") return openMidi + fret + 19;
  return openMidi + fret + 12;
}

/** First index in `arr` (sorted by `key`) whose key is >= value. */
export function lowerBound<T>(arr: readonly T[], value: number, key: (t: T) => number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (key(arr[mid]!) < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Map a performance tick to the written tick (where the tab cursor goes). */
export function toWrittenTick(timeline: Timeline, perfTick: number): number {
  if (!timeline.expanded) return perfTick;
  const ms = timeline.measures;
  const i = Math.max(0, lowerBound(ms, perfTick + 1e-9, (m) => m.startTick) - 1);
  const pm = ms[Math.min(i, ms.length - 1)]!;
  const wm = timeline.song.measures[pm.written]!;
  return wm.startTick + Math.min(perfTick - pm.startTick, wm.durationTicks);
}

/**
 * Performed time (song seconds) of a written tick, at its first performance. Used to seek
 * from a click on written music (tab or notation).
 */
export function writtenTickToTime(timeline: Timeline, writtenTick: number): number {
  const written = timeline.song.measures;
  const w = measureIndexAtTick(written, writtenTick);
  const pm = firstPerformance(timeline, w);
  if (!pm) return 0;
  const wm = written[w]!;
  const offset = Math.max(0, Math.min(writtenTick - wm.startTick, wm.durationTicks));
  return timeline.tempoMap.tickToSeconds(pm.startTick + offset);
}

/** First performance of a written measure (where "go to bar N" lands). */
export function firstPerformance(timeline: Timeline, writtenIndex: number): TimelineMeasure | undefined {
  return timeline.measures.find((m) => m.written === writtenIndex);
}

/**
 * Performance range for a written measure range (inclusive): from the first performance of
 * `start` to the first performance of `end` that follows it. Used for loops.
 */
export function performanceRange(
  timeline: Timeline,
  start: number,
  end: number,
): { first: TimelineMeasure; last: TimelineMeasure } | null {
  const first = firstPerformance(timeline, start);
  if (!first) return null;
  const last = timeline.measures.find((m) => m.index >= first.index && m.written === end);
  return last ? { first, last } : null;
}

export function measureAtTime(timeline: Timeline, time: number): TimelineMeasure {
  const i = Math.max(0, lowerBound(timeline.measures, time + 1e-9, (m) => m.start) - 1);
  return timeline.measures[Math.min(i, timeline.measures.length - 1)]!;
}
