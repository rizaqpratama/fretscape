import { lowerBound, type Timeline, type TimelineNote } from "./timeline";

/**
 * The single authoritative playhead.
 *
 * Time domains:
 *   song seconds  — position in the piece at speed 1.0 (from the tempo map)
 *   raw seconds   — "virtual" song time that keeps increasing through loop iterations
 *   clock seconds — the sink's clock (AudioContext.currentTime in the app)
 *
 *   raw(now)  = anchorRaw + (now − anchorClock) × speed
 *   song(raw) = raw < loop.end ? raw : loop.start + (raw − loop.end) mod loopLength
 *
 * Every visual consumer calls `position(clockTime)`; nothing else keeps time.
 */

export interface ScheduledNote {
  note: TimelineNote;
  /** Clock time the note starts. */
  startAt: number;
  /** Clock time the sound should be released. */
  releaseAt: number;
  glide?: { startAt: number; endAt: number; toMidi: number };
  bend?: { startAt: number; peakAt: number; semitones: number };
  /** Rate stays in real time (a vibrato does not slow down with the song). */
  vibrato?: { startAt: number; endAt: number; depth: number; rateHz: number };
}

export interface TransportSink {
  now(): number;
  scheduleNote(n: ScheduledNote): void;
  scheduleClick(at: number, accent: boolean): void;
  /** Cancel everything scheduled to start at or after `at`. */
  cancelFrom(at: number): void;
  /** Quickly fade out everything sounding at `at`. */
  releaseAll(at: number): void;
}

export type TransportStatus = "stopped" | "playing" | "paused";

export interface LoopRange {
  /** Song seconds. */
  start: number;
  end: number;
}

export interface TransportPosition {
  /** Song seconds, clamped to [0, duration]. */
  time: number;
  /** Fractional tick. */
  tick: number;
  countingIn: boolean;
  /** 1-based beat of the count-in while counting in. */
  countInBeat?: number;
}

export interface TransportOptions {
  /** How far ahead (clock seconds) audio is scheduled. */
  lookahead?: number;
}

const EPS = 1e-7;
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 2;

interface CountIn {
  startRaw: number;
  endRaw: number;
  beats: number;
  beatLength: number;
}

export class Transport {
  private _status: TransportStatus = "stopped";
  private _speed = 1;
  private _loop: LoopRange | null = null;
  private _loopEnabled = false;
  private metronome = false;
  private countInEnabled = false;
  private audible: (trackId: string) => boolean = () => true;

  /** Position while not playing. */
  private heldTime = 0;
  /** Clock time and raw song time at the last (re)start; see the formula above. */
  private anchorClock = 0;
  private anchorRaw = 0;
  private loopActive = false;
  private scheduledRaw = 0;
  private countIn: CountIn | null = null;
  private readonly lookahead: number;
  private readonly listeners = new Set<(s: TransportStatus) => void>();

  constructor(
    private timeline: Timeline,
    private readonly sink: TransportSink,
    opts: TransportOptions = {},
  ) {
    this.lookahead = opts.lookahead ?? 0.12;
  }

  // ── configuration ──────────────────────────────────────────────────────────

  get status(): TransportStatus {
    return this._status;
  }
  get speed(): number {
    return this._speed;
  }
  get loop(): LoopRange | null {
    return this._loop;
  }
  get loopEnabled(): boolean {
    return this._loopEnabled;
  }
  get duration(): number {
    return this.timeline.duration;
  }

  onStatusChange(cb: (s: TransportStatus) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  setTimeline(timeline: Timeline): void {
    this.stop();
    this.timeline = timeline;
    this._loop = null;
    this.heldTime = 0;
  }

  setAudibleFilter(fn: (trackId: string) => boolean): void {
    this.audible = fn;
    // Notes already scheduled for muted tracks are silenced by the engine's track gain.
  }

  setMetronome(on: boolean): void {
    if (on === this.metronome) return;
    this.metronome = on;
    this.reschedule();
  }

  setCountIn(on: boolean): void {
    this.countInEnabled = on;
  }

  setSpeed(speed: number): void {
    const s = Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed));
    if (s === this._speed) return;
    if (this._status === "playing") {
      const pos = this.currentRawSong();
      this._speed = s;
      this.reanchor(pos, false);
    } else {
      this._speed = s;
    }
  }

  setLoop(range: LoopRange | null, enabled = this._loopEnabled): void {
    if (range) {
      const start = Math.max(0, Math.min(range.start, this.duration));
      const end = Math.max(0, Math.min(range.end, this.duration));
      if (end - start < 0.01) throw new Error("Loop region is too short");
      this._loop = { start, end };
    } else {
      this._loop = null;
    }
    this._loopEnabled = enabled && this._loop !== null;
    if (this._status === "playing") {
      let pos = this.position().time;
      if (this._loopEnabled && this._loop && (pos < this._loop.start - EPS || pos >= this._loop.end)) {
        pos = this._loop.start;
        this.sink.releaseAll(this.sink.now());
      }
      this.reanchor(pos, false);
    } else if (this._loopEnabled && this._loop) {
      if (this.heldTime < this._loop.start || this.heldTime >= this._loop.end) this.heldTime = this._loop.start;
    }
  }

  // ── transport control ──────────────────────────────────────────────────────

  play(): void {
    if (this._status === "playing") return;
    let start = this.heldTime;
    if (start >= this.duration - EPS) start = 0;
    if (this._loopEnabled && this._loop && (start < this._loop.start - EPS || start >= this._loop.end)) {
      start = this._loop.start;
    }
    const now = this.sink.now();
    this._status = "playing";
    this.anchorClock = now;
    this.countIn = null;
    if (this.countInEnabled) {
      const tick = this.timeline.tempoMap.secondsToTick(start);
      const meas = this.timeline.measures.find((m) => m.startTick <= tick + EPS && tick < m.endTick) ??
        this.timeline.measures[0]!;
      const bpm = this.timeline.tempoMap.bpmAtTick(tick);
      const beatLength = (60 / bpm) * (4 / meas.denominator);
      const beats = meas.numerator;
      this.countIn = { startRaw: start - beats * beatLength, endRaw: start, beats, beatLength };
      this.anchorRaw = this.countIn.startRaw;
    } else {
      this.anchorRaw = start;
    }
    this.loopActive = this.isLoopActiveFrom(start);
    this.scheduledRaw = this.anchorRaw;
    this.emit();
    this.pump();
  }

  pause(): void {
    if (this._status !== "playing") return;
    this.heldTime = this.position().time;
    this.halt();
    this._status = "paused";
    this.emit();
  }

  /** Stop and return to the loop start (if looping) or the song start. */
  stop(): void {
    if (this._status === "playing") this.halt();
    const changed = this._status !== "stopped";
    this._status = "stopped";
    this.heldTime = this._loopEnabled && this._loop ? this._loop.start : 0;
    if (changed) this.emit();
  }

  seek(time: number): void {
    const t = Math.max(0, Math.min(time, this.duration));
    if (this._status === "playing") {
      this.sink.releaseAll(this.sink.now());
      this.countIn = null;
      this.reanchor(t, true);
    } else {
      this.heldTime = t;
    }
  }

  // ── time queries ───────────────────────────────────────────────────────────

  /** Song position at clock time `at` (defaults to now). */
  position(at: number = this.sink.now()): TransportPosition {
    if (this._status !== "playing") {
      return { time: this.heldTime, tick: this.timeline.tempoMap.secondsToTick(this.heldTime), countingIn: false };
    }
    const raw = this.anchorRaw + (at - this.anchorClock) * this._speed;
    if (this.countIn && raw < this.countIn.endRaw) {
      const beat = Math.floor((raw - this.countIn.startRaw) / this.countIn.beatLength) + 1;
      const time = this.countIn.endRaw;
      return {
        time,
        tick: this.timeline.tempoMap.secondsToTick(time),
        countingIn: true,
        countInBeat: Math.max(1, Math.min(this.countIn.beats, beat)),
      };
    }
    const time = Math.max(0, Math.min(this.rawToSong(raw), this.duration));
    return { time, tick: this.timeline.tempoMap.secondsToTick(time), countingIn: false };
  }

  // ── scheduling ─────────────────────────────────────────────────────────────

  /** Schedule audio up to now + lookahead. Call frequently (timer + animation frame). */
  pump(): void {
    if (this._status !== "playing") return;
    const now = this.sink.now();
    const rawNow = this.anchorRaw + (now - this.anchorClock) * this._speed;

    if (!this.loopActive && rawNow >= this.duration) {
      // Natural end of the song: let the last notes ring, reset the playhead.
      this._status = "stopped";
      this.heldTime = this._loopEnabled && this._loop ? this._loop.start : 0;
      this.countIn = null;
      this.emit();
      return;
    }

    const target = this.anchorRaw + (now + this.lookahead - this.anchorClock) * this._speed;
    let a = this.scheduledRaw;
    if (target <= a) return;

    if (this.countIn && a < this.countIn.endRaw) {
      const end = Math.min(target, this.countIn.endRaw);
      for (let i = 0; i < this.countIn.beats; i++) {
        const raw = this.countIn.startRaw + i * this.countIn.beatLength;
        if (raw >= a - EPS && raw < end - EPS) this.sink.scheduleClick(this.rawToClock(raw), i === 0);
      }
      a = end;
    }

    while (a < target - EPS) {
      let songA: number;
      let chunkEnd: number;
      if (!this.loopActive || !this._loop || a < this._loop.end - EPS) {
        songA = a;
        chunkEnd = this.loopActive && this._loop ? Math.min(target, this._loop.end) : Math.min(target, this.duration);
        if (chunkEnd <= a + EPS) break; // past the end of a non-looping song
      } else {
        const len = this._loop.end - this._loop.start;
        const rel = a - this._loop.end;
        const k = Math.floor(rel / len + EPS);
        songA = this._loop.start + Math.max(0, rel - k * len);
        if (songA - this._loop.start < EPS) songA = this._loop.start;
        chunkEnd = Math.min(target, this._loop.end + (k + 1) * len);
      }
      const offset = a - songA; // raw = song + offset within this chunk
      this.scheduleSongInterval(songA, songA + (chunkEnd - a), offset);
      a = chunkEnd;
    }
    this.scheduledRaw = Math.max(this.scheduledRaw, target);
  }

  private scheduleSongInterval(from: number, to: number, offset: number): void {
    const notes = this.timeline.notes;
    const loopEnd = this.loopActive && this._loop ? this._loop.end : Infinity;
    for (let i = lowerBound(notes, from - EPS, (n) => n.start); i < notes.length; i++) {
      const n = notes[i]!;
      if (n.start >= to - EPS) break;
      if (n.start < from - EPS) continue;
      if (n.audio.silent || !this.audible(n.trackId)) continue;
      const releaseSong = Math.min(n.audio.sustainUntil, loopEnd);
      const sched: ScheduledNote = {
        note: n,
        startAt: this.rawToClock(n.start + offset),
        releaseAt: this.rawToClock(releaseSong + offset),
      };
      if (n.audio.glide && n.audio.glide.end <= loopEnd + EPS) {
        sched.glide = {
          startAt: this.rawToClock(n.audio.glide.start + offset),
          endAt: this.rawToClock(n.audio.glide.end + offset),
          toMidi: n.audio.glide.toMidi,
        };
      }
      const b = n.audio.bend;
      if (b && b.peak <= loopEnd + EPS) {
        sched.bend = { startAt: this.rawToClock(b.start + offset), peakAt: this.rawToClock(b.peak + offset), semitones: b.semitones };
      }
      const v = n.audio.vibrato;
      if (v) {
        const endSong = Math.min(v.end, loopEnd);
        if (endSong > v.start) {
          sched.vibrato = {
            startAt: this.rawToClock(v.start + offset),
            endAt: this.rawToClock(endSong + offset),
            depth: v.depth,
            rateHz: v.rateHz,
          };
        }
      }
      this.sink.scheduleNote(sched);
    }
    if (this.metronome) {
      const beats = this.timeline.beats;
      for (let i = lowerBound(beats, from - EPS, (b) => b.time); i < beats.length; i++) {
        const b = beats[i]!;
        if (b.time >= to - EPS) break;
        this.sink.scheduleClick(this.rawToClock(b.time + offset), b.accent);
      }
    }
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private rawToClock(raw: number): number {
    return this.anchorClock + (raw - this.anchorRaw) / this._speed;
  }

  private rawToSong(raw: number): number {
    if (!this.loopActive || !this._loop || raw < this._loop.end) return raw;
    const len = this._loop.end - this._loop.start;
    return this._loop.start + ((((raw - this._loop.end) % len) + len) % len);
  }

  /** Current raw position expressed as a song time (re-anchoring point). */
  private currentRawSong(): number {
    const raw = this.anchorRaw + (this.sink.now() - this.anchorClock) * this._speed;
    if (this.countIn && raw < this.countIn.endRaw) return raw; // keep counting in
    return this.rawToSong(raw);
  }

  private isLoopActiveFrom(songTime: number): boolean {
    return !!(this._loopEnabled && this._loop && songTime < this._loop.end - EPS);
  }

  private reanchor(songTime: number, hard: boolean): void {
    const now = this.sink.now();
    this.sink.cancelFrom(now);
    if (!hard && this.countIn && songTime < this.countIn.endRaw) {
      // Still counting in: keep the count-in, just rescale it.
      this.anchorRaw = songTime;
    } else {
      this.countIn = null;
      this.anchorRaw = songTime;
    }
    this.anchorClock = now;
    this.loopActive = this.isLoopActiveFrom(Math.max(songTime, this.countIn?.endRaw ?? songTime));
    this.scheduledRaw = this.anchorRaw;
    this.pump();
  }

  private reschedule(): void {
    if (this._status !== "playing") return;
    this.reanchor(this.currentRawSong(), false);
  }

  private halt(): void {
    const now = this.sink.now();
    this.sink.cancelFrom(now);
    this.sink.releaseAll(now);
    this.countIn = null;
  }

  private emit(): void {
    for (const l of this.listeners) l(this._status);
  }
}
