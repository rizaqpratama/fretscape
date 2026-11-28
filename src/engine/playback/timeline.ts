import { beatsBetween } from "../music/measures";
import { songEndTick, type GuitarTechnique, type Song } from "../music/schema";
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
}

export interface TimelineNote {
  id: string;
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

export interface TimelineMeasure {
  index: number;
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
  tempoMap: TempoMap;
  measures: TimelineMeasure[];
  beats: TimelineBeat[];
  /** All notes of all tracks, sorted by start then string. */
  notes: TimelineNote[];
  byTrack: Map<string, TimelineNote[]>;
  duration: number;
  endTick: number;
}

const SLIDE_GLIDE_MAX = 0.14;

export function compileTimeline(song: Song): Timeline {
  const tempoMap = new TempoMap(song.tempoMap, song.ticksPerQuarterNote);
  const endTick = songEndTick(song);
  const measures: TimelineMeasure[] = song.measures.map((m) => ({
    index: m.index,
    startTick: m.startTick,
    endTick: m.startTick + m.durationTicks,
    start: tempoMap.tickToSeconds(m.startTick),
    end: tempoMap.tickToSeconds(m.startTick + m.durationTicks),
    numerator: m.numerator,
    denominator: m.denominator,
  }));

  const beats: TimelineBeat[] = [];
  for (const b of beatsBetween(song.measures, 0, endTick, song.ticksPerQuarterNote)) {
    beats.push({ tick: b.tick, time: tempoMap.tickToSeconds(b.tick), accent: b.beat === 0 });
  }

  const byTrack = new Map<string, TimelineNote[]>();
  const all: TimelineNote[] = [];
  for (const track of song.tracks) {
    const notes: TimelineNote[] = track.notes.map((n) => {
      const start = tempoMap.tickToSeconds(n.startTick);
      const end = tempoMap.tickToSeconds(n.startTick + n.durationTicks);
      const softAttack = n.techniques.some((t) => t.type === "hammer-on" || t.type === "pull-off");
      const damped = n.techniques.some((t) => t.type === "palm-mute" || t.type === "dead-note");
      return {
        id: n.id,
        trackId: track.id,
        string: n.string,
        fret: n.fret,
        midi: n.midiNote,
        startTick: n.startTick,
        endTick: n.startTick + n.durationTicks,
        start,
        end,
        velocity: n.velocity,
        techniques: n.techniques,
        ...(n.finger !== undefined ? { finger: n.finger } : {}),
        audio: { silent: false, softAttack, sustainUntil: end, damped },
      };
    });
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
    byTrack.set(track.id, notes);
    all.push(...notes);
  }
  all.sort((a, b) => a.start - b.start || a.string - b.string);

  return {
    song,
    tempoMap,
    measures,
    beats,
    notes: all,
    byTrack,
    duration: tempoMap.tickToSeconds(endTick),
    endTick,
  };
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

export function measureAtTime(timeline: Timeline, time: number): TimelineMeasure {
  const i = Math.max(0, lowerBound(timeline.measures, time + 1e-9, (m) => m.start) - 1);
  return timeline.measures[Math.min(i, timeline.measures.length - 1)]!;
}
