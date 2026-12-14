/**
 * Feedback engine: compares what the player played (detected notes) with what the song expects.
 * Pure and incremental. The `FeedbackEngine` interface lets a better detector/matcher (e.g.
 * polyphonic, ML-based) replace this one later without touching the UI.
 *
 * Scope (honest): single notes only. Expected chords are "not scored", and detections around them
 * are not counted as extra notes. No string or picking-direction judgement.
 */

export type Verdict = "correct" | "early" | "late" | "wrong-pitch" | "missed" | "not-scored";

export interface ExpectedNote {
  id: string;
  /** Performed song time (seconds at speed 1). */
  time: number;
  midi: number;
  /** Part of a chord (several notes at one onset): not scored. */
  chord: boolean;
}

export interface PlayedNote {
  /** Song time, already corrected for latency. */
  time: number;
  /** Fractional MIDI pitch (YIN), null if no single stable pitch. */
  midi: number | null;
  /** Simultaneous MIDI pitches detected on attack windows (for polyphonic chord scoring). */
  midis?: number[];
  confidence: number;
}

export interface FeedbackOptions {
  /** Playback speed (time tolerances are in real time, so they scale with speed). */
  speed: number;
  /** Search window around each expected note, real seconds. */
  matchWindow?: number;
  /** "On time" if within ±goodWindow, real seconds. */
  goodWindow?: number;
  /** Allowed pitch error, semitones (0.5 = ±50 cents). */
  pitchTolerance?: number;
}

export interface NoteResult {
  id: string;
  verdict: Verdict;
  /** Real seconds, + = late. Present when something was played for the note. */
  timingError?: number;
  /** Semitones, played − expected. */
  pitchError?: number;
}

export interface FeedbackSummary {
  scored: number;
  correct: number;
  early: number;
  late: number;
  wrongPitch: number;
  missed: number;
  notScored: number;
  /** Played notes that matched nothing. */
  extra: number;
  /** Right pitch (on time or not) / scored, 0–1. */
  pitchAccuracy: number;
  /** Right pitch and on time / scored, 0–1. */
  onTime: number;
  /** Mean timing error of right-pitch notes, ms (+ = late). */
  meanOffsetMs: number;
  /** Standard deviation of those timing errors, ms (timing consistency). */
  spreadMs: number;
  /** 0–100: on time = 1, early/late = 0.5, else 0. */
  score: number;
}

export interface FeedbackEngine {
  addPlayed(note: PlayedNote): void;
  close(songTime: number): NoteResult[];
  /** Finalise every expected note whose window has passed `songTime`; returns the new results. */
  update(songTime: number): NoteResult[];
  /** Finalise everything (end of a take). */
  finish(): NoteResult[];
  results(): readonly NoteResult[];
  summary(): FeedbackSummary;
}

export class MonophonicFeedback implements FeedbackEngine {
  private readonly expected: ExpectedNote[];
  private readonly played: (PlayedNote & { used: boolean })[] = [];
  private readonly done: NoteResult[] = [];
  private next = 0;
  private extra = 0;
  private readonly speed: number;
  private readonly match: number;
  private readonly good: number;
  private readonly tol: number;

  constructor(expected: readonly ExpectedNote[], opts: FeedbackOptions) {
    this.expected = [...expected].sort((a, b) => a.time - b.time);
    this.speed = Math.max(0.05, opts.speed);
    // Song-time windows = real-time windows × speed.
    this.match = (opts.matchWindow ?? 0.25) * this.speed;
    this.good = (opts.goodWindow ?? 0.06) * this.speed;
    this.tol = opts.pitchTolerance ?? 0.5;
  }

  addPlayed(note: PlayedNote): void {
    // Unpitched sounds (metronome clicks, pick noise, dead notes) are neither notes nor extras.
    if (note.midi === null) return;
    this.played.push({ ...note, used: false });
    this.played.sort((a, b) => a.time - b.time);
  }

  update(songTime: number): NoteResult[] {
    const out: NoteResult[] = [];
    while (this.next < this.expected.length && this.expected[this.next]!.time + this.match < songTime) {
      out.push(this.judge(this.expected[this.next++]!));
    }
    this.countExtra(songTime);
    return out;
  }

  finish(): NoteResult[] {
    const out: NoteResult[] = [];
    while (this.next < this.expected.length) out.push(this.judge(this.expected[this.next++]!));
    this.countExtra(Infinity);
    return out;
  }

  /**
   * End a take at `songTime` (pause, stop, loop): notes up to there are judged, notes the player
   * never reached are dropped (they were not "missed").
   */
  close(songTime: number): NoteResult[] {
    const out: NoteResult[] = [];
    while (this.next < this.expected.length && this.expected[this.next]!.time <= songTime) {
      out.push(this.judge(this.expected[this.next++]!));
    }
    this.next = this.expected.length;
    this.countExtra(Infinity);
    return out;
  }

  results(): readonly NoteResult[] {
    return this.done;
  }

  summary(): FeedbackSummary {
    const count = (v: Verdict) => this.done.filter((r) => r.verdict === v).length;
    const correct = count("correct");
    const early = count("early");
    const late = count("late");
    const wrongPitch = count("wrong-pitch");
    const missed = count("missed");
    const notScored = count("not-scored");
    const scored = this.done.length - notScored;
    const timed = this.done
      .filter((r) => r.verdict === "correct" || r.verdict === "early" || r.verdict === "late")
      .map((r) => r.timingError! * 1000);
    const mean = timed.length ? timed.reduce((s, x) => s + x, 0) / timed.length : 0;
    const sd = timed.length > 1 ? Math.sqrt(timed.reduce((s, x) => s + (x - mean) ** 2, 0) / (timed.length - 1)) : 0;
    return {
      scored,
      correct,
      early,
      late,
      wrongPitch,
      missed,
      notScored,
      extra: this.extra,
      pitchAccuracy: scored ? (correct + early + late) / scored : 0,
      onTime: scored ? correct / scored : 0,
      meanOffsetMs: Math.round(mean),
      spreadMs: Math.round(sd),
      score: scored ? Math.round(((correct + 0.5 * (early + late)) / scored) * 100) : 0,
    };
  }

  private judge(e: ExpectedNote): NoteResult {
    const candidates = this.played.filter((p) => !p.used && Math.abs(p.time - e.time) <= this.match);
    if (e.chord) {
      // Not scored, and whatever was played for it is not an "extra" note.
      for (const c of candidates) c.used = true;
      return this.record({ id: e.id, verdict: "not-scored" });
    }
    if (candidates.length === 0) return this.record({ id: e.id, verdict: "missed" });
    const err = (p: PlayedNote) => (p.midi === null ? Infinity : Math.abs(p.midi - e.midi));
    const right = candidates.filter((p) => err(p) <= this.tol);
    // Prefer a right-pitch note closest in time; otherwise the closest note (wrong pitch).
    const pool = right.length ? right : candidates;
    const best = pool.reduce((a, b) => (Math.abs(b.time - e.time) < Math.abs(a.time - e.time) ? b : a));
    best.used = true;
    const timingError = (best.time - e.time) / this.speed;
    const pitchError = best.midi === null ? undefined : best.midi - e.midi;
    if (!right.length) return this.record({ id: e.id, verdict: "wrong-pitch", timingError, ...(pitchError !== undefined ? { pitchError } : {}) });
    const verdict: Verdict = Math.abs(best.time - e.time) <= this.good ? "correct" : best.time < e.time ? "early" : "late";
    return this.record({ id: e.id, verdict, timingError, pitchError: pitchError! });
  }

  /** Played notes that can no longer match any expected note are extra. */
  private countExtra(songTime: number): void {
    const open = this.expected[this.next];
    for (const p of this.played) {
      if (p.used) continue;
      const tooOld = p.time + this.match < songTime && (!open || p.time < open.time - this.match);
      if (tooOld) {
        p.used = true;
        this.extra++;
      }
    }
  }

  private record(r: NoteResult): NoteResult {
    this.done.push(r);
    return r;
  }
}

interface ExpectedGroup {
  time: number;
  isChord: boolean;
  notes: ExpectedNote[];
}

function groupExpected(expected: readonly ExpectedNote[]): ExpectedGroup[] {
  const sorted = [...expected].sort((a, b) => a.time - b.time);
  const groups: ExpectedGroup[] = [];
  for (const e of sorted) {
    const prev = groups[groups.length - 1];
    if (e.chord && prev && prev.isChord && Math.abs(e.time - prev.time) <= 0.03) {
      prev.notes.push(e);
    } else {
      groups.push({ time: e.time, isChord: e.chord, notes: [e] });
    }
  }
  return groups;
}

function pitchClass(midi: number): number {
  return ((Math.round(midi) % 12) + 12) % 12;
}

function playedPitchClasses(p: PlayedNote): Set<number> {
  const pcs = new Set<number>();
  if (p.midis && p.midis.length > 0) {
    for (const m of p.midis) pcs.add(pitchClass(m));
  }
  if (p.midi !== null) pcs.add(pitchClass(p.midi));
  return pcs;
}

/**
 * Polyphonic feedback engine: scores both single notes (exact MIDI within ±pitchTolerance) and
 * chords (grouped by onset, matched by pitch class against detected simultaneous pitches).
 * Strings and picking direction are still not judged.
 */
export class PolyphonicFeedback implements FeedbackEngine {
  private readonly groups: ExpectedGroup[];
  private readonly played: (PlayedNote & { used: boolean })[] = [];
  private readonly done: NoteResult[] = [];
  private next = 0;
  private extra = 0;
  private readonly speed: number;
  private readonly match: number;
  private readonly good: number;
  private readonly tol: number;

  constructor(expected: readonly ExpectedNote[], opts: FeedbackOptions) {
    this.groups = groupExpected(expected);
    this.speed = Math.max(0.05, opts.speed);
    this.match = (opts.matchWindow ?? 0.25) * this.speed;
    this.good = (opts.goodWindow ?? 0.06) * this.speed;
    this.tol = opts.pitchTolerance ?? 0.5;
  }

  addPlayed(note: PlayedNote): void {
    const hasPoly = (note.midis?.length ?? 0) > 0;
    if (note.midi === null && !hasPoly) return;
    this.played.push({ ...note, used: false });
    this.played.sort((a, b) => a.time - b.time);
  }

  update(songTime: number): NoteResult[] {
    const out: NoteResult[] = [];
    while (this.next < this.groups.length && this.groups[this.next]!.time + this.match < songTime) {
      out.push(...this.judgeGroup(this.groups[this.next++]!));
    }
    this.countExtra(songTime);
    return out;
  }

  finish(): NoteResult[] {
    const out: NoteResult[] = [];
    while (this.next < this.groups.length) out.push(...this.judgeGroup(this.groups[this.next++]!));
    this.countExtra(Infinity);
    return out;
  }

  close(songTime: number): NoteResult[] {
    const out: NoteResult[] = [];
    while (this.next < this.groups.length && this.groups[this.next]!.time <= songTime) {
      out.push(...this.judgeGroup(this.groups[this.next++]!));
    }
    this.next = this.groups.length;
    this.countExtra(Infinity);
    return out;
  }

  results(): readonly NoteResult[] {
    return this.done;
  }

  summary(): FeedbackSummary {
    const count = (v: Verdict) => this.done.filter((r) => r.verdict === v).length;
    const correct = count("correct");
    const early = count("early");
    const late = count("late");
    const wrongPitch = count("wrong-pitch");
    const missed = count("missed");
    const notScored = count("not-scored");
    const scored = this.done.length - notScored;
    const timed = this.done
      .filter((r) => r.verdict === "correct" || r.verdict === "early" || r.verdict === "late")
      .map((r) => r.timingError! * 1000);
    const mean = timed.length ? timed.reduce((s, x) => s + x, 0) / timed.length : 0;
    const sd = timed.length > 1 ? Math.sqrt(timed.reduce((s, x) => s + (x - mean) ** 2, 0) / (timed.length - 1)) : 0;
    return {
      scored,
      correct,
      early,
      late,
      wrongPitch,
      missed,
      notScored,
      extra: this.extra,
      pitchAccuracy: scored ? (correct + early + late) / scored : 0,
      onTime: scored ? correct / scored : 0,
      meanOffsetMs: Math.round(mean),
      spreadMs: Math.round(sd),
      score: scored ? Math.round(((correct + 0.5 * (early + late)) / scored) * 100) : 0,
    };
  }

  private judgeGroup(g: ExpectedGroup): NoteResult[] {
    const candidates = this.played.filter((p) => !p.used && Math.abs(p.time - g.time) <= this.match);
    if (candidates.length === 0) {
      return g.notes.map((e) => this.record({ id: e.id, verdict: "missed" }));
    }

    if (!g.isChord || g.notes.length === 1) {
      const e = g.notes[0]!;
      const err = (p: PlayedNote) => {
        if (p.midi !== null) return Math.abs(p.midi - e.midi);
        if (p.midis && p.midis.length > 0) return Math.min(...p.midis.map((m) => Math.abs(m - e.midi)));
        return Infinity;
      };
      const right = candidates.filter((p) => err(p) <= this.tol);
      const pool = right.length ? right : candidates;
      const best = pool.reduce((a, b) => (Math.abs(b.time - e.time) < Math.abs(a.time - e.time) ? b : a));
      best.used = true;
      const timingError = (best.time - e.time) / this.speed;
      const bestMidi =
        best.midi !== null
          ? best.midi
          : best.midis?.length
            ? best.midis.reduce((a, b) => (Math.abs(b - e.midi) < Math.abs(a - e.midi) ? b : a))
            : undefined;
      const pitchError = bestMidi === undefined ? undefined : bestMidi - e.midi;
      if (!right.length) {
        return [
          this.record({
            id: e.id,
            verdict: "wrong-pitch",
            timingError,
            ...(pitchError !== undefined ? { pitchError } : {}),
          }),
        ];
      }
      const verdict: Verdict = Math.abs(best.time - e.time) <= this.good ? "correct" : best.time < e.time ? "early" : "late";
      return [this.record({ id: e.id, verdict, timingError, pitchError: pitchError! })];
    }

    // Chord group: pick the candidate that matches the most expected pitch classes (tie-break: closest in time).
    const scoreCand = (p: PlayedNote) => {
      const pcs = playedPitchClasses(p);
      let hits = 0;
      for (const e of g.notes) if (pcs.has(pitchClass(e.midi))) hits++;
      return hits;
    };
    const best = candidates.reduce((a, b) => {
      const sa = scoreCand(a);
      const sb = scoreCand(b);
      if (sb !== sa) return sb > sa ? b : a;
      return Math.abs(b.time - g.time) < Math.abs(a.time - g.time) ? b : a;
    });
    best.used = true;
    const pcs = playedPitchClasses(best);
    const timingError = (best.time - g.time) / this.speed;
    const timeVerdict: Verdict = Math.abs(best.time - g.time) <= this.good ? "correct" : best.time < g.time ? "early" : "late";

    return g.notes.map((e) => {
      if (pcs.has(pitchClass(e.midi))) {
        return this.record({ id: e.id, verdict: timeVerdict, timingError, pitchError: 0 });
      }
      return this.record({ id: e.id, verdict: "wrong-pitch", timingError });
    });
  }

  private countExtra(songTime: number): void {
    const open = this.groups[this.next];
    for (const p of this.played) {
      if (p.used) continue;
      const tooOld = p.time + this.match < songTime && (!open || p.time < open.time - this.match);
      if (tooOld) {
        p.used = true;
        this.extra++;
      }
    }
  }

  private record(r: NoteResult): NoteResult {
    this.done.push(r);
    return r;
  }
}

/** Expected notes for one track from compiled timeline notes (chords flagged). */
export function expectedFromTimeline(notes: readonly { id: string; start: number; midi: number; audio: { silent: boolean } }[]): ExpectedNote[] {
  const byStart = new Map<number, number>();
  for (const n of notes) byStart.set(Math.round(n.start * 1000), (byStart.get(Math.round(n.start * 1000)) ?? 0) + 1);
  // Silent notes (targets of legato slides) are not played separately.
  return notes
    .filter((n) => !n.audio.silent)
    .map((n) => ({ id: n.id, time: n.start, midi: n.midi, chord: (byStart.get(Math.round(n.start * 1000)) ?? 0) > 1 }));
}

export interface LatencyEstimate {
  /** Seconds to subtract from detection times (output + input latency, or tap offset). */
  latency: number;
  /** Median absolute deviation of the measurements, seconds. */
  spread: number;
  samples: number;
  ok: boolean;
}

/**
 * Latency from clicks and the onsets heard after them: for each click, the first onset within
 * `maxLatency`; outliers beyond 3 MADs are dropped; the median is the estimate.
 */
export function estimateLatency(clicks: readonly number[], onsets: readonly number[], maxLatency = 0.5, minSamples = 4): LatencyEstimate {
  const sorted = [...onsets].sort((a, b) => a - b);
  const deltas: number[] = [];
  for (const c of clicks) {
    const o = sorted.find((t) => t >= c - 0.02 && t <= c + maxLatency);
    if (o !== undefined) deltas.push(o - c);
  }
  const med = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? (s.length % 2 ? s[s.length >> 1]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : 0;
  };
  const m = med(deltas);
  const mad = med(deltas.map((d) => Math.abs(d - m)));
  const kept = deltas.filter((d) => Math.abs(d - m) <= Math.max(3 * mad, 0.005));
  return { latency: med(kept), spread: med(kept.map((d) => Math.abs(d - med(kept)))), samples: kept.length, ok: kept.length >= minSamples };
}
