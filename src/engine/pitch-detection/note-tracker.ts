import { detectPolyphonicPitches } from "./polyphonic";
import { decimate2, frequencyToMidi, yin } from "./yin";

/**
 * Note tracker: turns a stream of audio blocks (with their audio-clock times) into note events.
 * Picked notes are found from energy rises; hammer-ons / pull-offs / slides from a stable pitch
 * change without a new attack. Uses YIN for precise monophonic pitch and FFT harmonic-salience
 * extraction for polyphonic chord onsets. Pure and incremental: feed blocks, collect events.
 */

export interface DetectedNote {
  /** Audio-clock time of the onset (seconds), before latency correction. */
  time: number;
  /** Fractional MIDI pitch (YIN), or null when no single stable pitch was found (chord, dead note, noise). */
  midi: number | null;
  /** Simultaneous MIDI pitches detected on attack windows (for polyphonic chord scoring). */
  midis?: number[];
  confidence: number;
  /** How the onset was found. */
  kind: "attack" | "legato";
  /** Level of the attack in dBFS. */
  levelDb: number;
}

export interface PitchFrame {
  time: number;
  midi: number | null;
  confidence: number;
  levelDb: number;
}

export interface TrackerOptions {
  sampleRate: number;
  /** Analysis window (input samples). */
  windowSize?: number;
  /** Hop between analyses (input samples). */
  hopSize?: number;
  /** Energy gate: quieter than this is silence (dBFS). */
  gateDb?: number;
  /** Rise over the recent minimum that counts as an attack (dB). */
  attackDb?: number;
  /** Minimum time between onsets (s). */
  refractory?: number;
  /** Confidence needed for a pitch frame to count. */
  minConfidence?: number;
}

const HISTORY = 0.12; // seconds of level history for the "recent minimum"
const JUMP_DB = 5; // hop-to-hop rise that counts as an attack on its own

export class NoteTracker {
  private readonly sr: number;
  private readonly win: number;
  private readonly hop: number;
  private readonly gateDb: number;
  private readonly attackDb: number;
  private readonly refractory: number;
  private readonly minConfidence: number;

  /** The latest `win` samples (analysis window) and the audio time of its first sample. */
  private buffer: Float32Array;
  private filled = 0;
  private bufferStartTime = 0;
  /** Samples collected for the next hop; the window shifts once per hop, not per sample. */
  private hopBuf: Float32Array;
  private hopFill = 0;
  private hopStartTime = 0;
  private levels: { time: number; db: number }[] = [];
  private lastOnset = -Infinity;
  /** Note being measured after an onset (pitch frames collected until it is emitted). */
  private pending: {
    time: number;
    kind: DetectedNote["kind"];
    levelDb: number;
    pitches: number[];
    confs: number[];
    polyMidis: number[] | null;
  } | null = null;
  /** Pitch of the current note (for legato detection), and frames disagreeing with it. */
  private currentMidi: number | null = null;
  private changeRun: { midi: number; time: number; count: number } | null = null;
  private events: DetectedNote[] = [];
  private frames: PitchFrame[] = [];

  constructor(opts: TrackerOptions) {
    this.sr = opts.sampleRate;
    this.win = opts.windowSize ?? 2048;
    this.hop = opts.hopSize ?? 512;
    this.gateDb = opts.gateDb ?? -50;
    this.attackDb = opts.attackDb ?? 9;
    this.refractory = opts.refractory ?? 0.07;
    this.minConfidence = opts.minConfidence ?? 0.8;
    this.buffer = new Float32Array(this.win);
    this.hopBuf = new Float32Array(this.hop);
  }

  /** Feed one block of samples; `time` is the audio-clock time of its first sample. */
  push(block: Float32Array, time: number): void {
    for (let i = 0; i < block.length; i++) {
      if (this.hopFill === 0) this.hopStartTime = time + i / this.sr;
      this.hopBuf[this.hopFill++] = block[i]!;
      if (this.hopFill < this.hop) continue;
      // A full hop: shift the window once and append it.
      this.buffer.copyWithin(0, this.hop);
      this.buffer.set(this.hopBuf, this.win - this.hop);
      this.filled = Math.min(this.win, this.filled + this.hop);
      this.bufferStartTime = this.hopStartTime - (this.win - this.hop) / this.sr;
      this.hopFill = 0;
      if (this.filled === this.win) this.analyse();
    }
  }

  /** Note events found since the last call. */
  takeEvents(): DetectedNote[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /** Pitch frames since the last call (for the tuner display). */
  takeFrames(): PitchFrame[] {
    const out = this.frames;
    this.frames = [];
    return out;
  }

  private analyse(): void {
    const b = this.buffer;
    // Level of the newest hop (where an attack would show first).
    let sum = 0;
    let peak = 0;
    for (let i = this.win - this.hop; i < this.win; i++) {
      sum += b[i]! * b[i]!;
      peak = Math.max(peak, Math.abs(b[i]!));
    }
    const db = 10 * Math.log10(sum / this.hop + 1e-12);
    const hopStart = this.bufferStartTime + (this.win - this.hop) / this.sr;
    const frameTime = this.bufferStartTime + this.win / this.sr; // end of the window

    // Attack: a clear rise over the recent minimum, above the gate.
    const recent = this.levels.filter((l) => l.time > hopStart - HISTORY);
    const floor = recent.length ? Math.min(...recent.map((l) => l.db)) : -120;
    const prevDb = recent.length ? recent[recent.length - 1]!.db : -120;
    this.levels = [...recent, { time: hopStart, db }];
    // An attack is a clear rise over the recent minimum that is still rising now (otherwise the
    // silence before a note would re-trigger it while it decays), or a sharp hop-to-hop jump
    // (a pick over a note that is still ringing, which keeps the recent minimum high).
    const rising =
      db > this.gateDb && ((db - floor >= this.attackDb && db - prevDb >= 2) || db - prevDb >= JUMP_DB);
    if (rising && hopStart - this.lastOnset >= this.refractory) {
      // Refine to the first sample of the hop that reaches half the hop's peak.
      let k = this.win - this.hop;
      while (k < this.win && Math.abs(b[k]!) < peak * 0.5) k++;
      const onset = this.bufferStartTime + k / this.sr;
      this.startNote(onset, "attack", db);
    }

    // Pitch of the window (decimated ×2: plenty for guitar fundamentals, 4× cheaper).
    const est = db > this.gateDb ? yin(decimate2(b), this.sr / 2, { minHz: 70, maxHz: 1400 }) : null;
    const confident = est && est.confidence >= this.minConfidence;
    const midi = confident ? frequencyToMidi(est.frequency) : null;
    this.frames.push({ time: frameTime, midi, confidence: est?.confidence ?? 0, levelDb: db });

    if (this.pending) {
      const elapsed = frameTime - this.pending.time;
      // Skip the noisy first ~25 ms of the attack, then collect pitch frames.
      if (midi !== null && elapsed > 0.025) {
        this.pending.pitches.push(midi);
        this.pending.confs.push(est!.confidence);
      }
      // Run polyphonic analysis once the strum transient has settled (~50 ms after onset).
      if (this.pending.polyMidis === null && db > this.gateDb && elapsed > 0.05) {
        const poly = detectPolyphonicPitches(b, this.sr);
        if (poly.midis.length > 0) this.pending.polyMidis = poly.midis;
      }
      const hasChord = (this.pending.polyMidis?.length ?? 0) >= 2;
      if (this.pending.pitches.length >= 3 || (hasChord && elapsed > 0.09) || elapsed > 0.16) this.emitPending();
    } else if (midi !== null && this.currentMidi !== null && db > this.gateDb) {
      // Legato: the pitch moved by about a semitone or more without a new attack.
      if (Math.abs(midi - this.currentMidi) >= 0.75) {
        if (this.changeRun && Math.abs(this.changeRun.midi - midi) < 0.5) this.changeRun.count++;
        else this.changeRun = { midi, time: frameTime - this.win / this.sr / 2, count: 1 };
        if (this.changeRun.count >= 2 && this.changeRun.time - this.lastOnset >= this.refractory) {
          const at = this.changeRun.time;
          this.lastOnset = at;
          this.currentMidi = midi;
          this.events.push({ time: at, midi, confidence: est!.confidence, kind: "legato", levelDb: db });
          this.changeRun = null;
        }
      } else {
        this.changeRun = null;
      }
    }
    if (db <= this.gateDb && !this.pending) this.currentMidi = null;
  }

  private startNote(time: number, kind: DetectedNote["kind"], levelDb: number): void {
    if (this.pending) this.emitPending();
    this.lastOnset = time;
    this.changeRun = null;
    this.pending = { time, kind, levelDb, pitches: [], confs: [], polyMidis: null };
  }

  private emitPending(): void {
    const p = this.pending!;
    this.pending = null;
    const sorted = [...p.pitches].sort((a, b) => a - b);
    const midi = sorted.length ? sorted[sorted.length >> 1]! : null;
    const conf = p.confs.length ? p.confs.reduce((s, c) => s + c, 0) / p.confs.length : 0;
    const midis = p.polyMidis && p.polyMidis.length > 0 ? p.polyMidis : midi !== null ? [Math.round(midi)] : undefined;
    this.currentMidi = midi;
    this.events.push({
      time: p.time,
      midi,
      ...(midis ? { midis } : {}),
      confidence: conf,
      kind: p.kind,
      levelDb: p.levelDb,
    });
  }
}
