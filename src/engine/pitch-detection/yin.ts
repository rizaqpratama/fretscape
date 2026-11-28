/**
 * YIN pitch detection (de Cheveigné & Kawahara, 2002), tuned for the guitar range.
 *
 * Steps: squared difference function d(τ), cumulative mean normalised difference d'(τ), the
 * first dip below the threshold (then its local minimum), parabolic interpolation. Pure function
 * over a sample buffer; no Web Audio dependency.
 */
export interface YinOptions {
  minHz?: number;
  maxHz?: number;
  /** Absolute threshold on d'(τ). Lower = stricter (fewer, more reliable estimates). */
  threshold?: number;
}

export interface PitchEstimate {
  frequency: number;
  /** 0..1, 1 − d'(τ) at the chosen lag. */
  confidence: number;
}

/** Scratch buffers reused between calls of the same size (the detector runs ~50×/s). */
let scratch: Float32Array | null = null;

export function yin(buf: Float32Array, sampleRate: number, opts: YinOptions = {}): PitchEstimate | null {
  const { minHz = 70, maxHz = 1500, threshold = 0.15 } = opts;
  const tauMax = Math.min(Math.floor(sampleRate / minHz), Math.floor(buf.length / 2));
  const tauMin = Math.max(2, Math.floor(sampleRate / maxHz));
  const W = buf.length - tauMax;
  if (W < tauMax || tauMax <= tauMin) return null;
  if (!scratch || scratch.length < tauMax + 1) scratch = new Float32Array(tauMax + 1);
  const d = scratch;

  // Silence check: no pitch in (near) silence.
  let energy = 0;
  for (let i = 0; i < W; i++) energy += buf[i]! * buf[i]!;
  if (energy / W < 1e-8) return null;

  // Difference function.
  d[0] = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let j = 0; j < W; j++) {
      const diff = buf[j]! - buf[j + tau]!;
      sum += diff * diff;
    }
    d[tau] = sum;
  }
  // Cumulative mean normalised difference.
  let running = 0;
  d[0] = 1;
  for (let tau = 1; tau <= tauMax; tau++) {
    running += d[tau]!;
    d[tau] = running > 0 ? (d[tau]! * tau) / running : 1;
  }
  // First dip below the threshold, then walk to its local minimum.
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t]! < threshold) {
      while (t + 1 <= tauMax && d[t + 1]! < d[t]!) t++;
      tau = t;
      break;
    }
  }
  if (tau === -1) {
    // No confident dip: report the global minimum with its (low) confidence.
    let best = tauMin;
    for (let t = tauMin + 1; t <= tauMax; t++) if (d[t]! < d[best]!) best = t;
    tau = best;
  }
  // Parabolic interpolation around τ.
  let refined = tau;
  if (tau > 1 && tau < tauMax) {
    const a = d[tau - 1]!;
    const b = d[tau]!;
    const c = d[tau + 1]!;
    const denom = a - 2 * b + c;
    if (denom !== 0) refined = tau + (0.5 * (a - c)) / denom;
  }
  return { frequency: sampleRate / refined, confidence: Math.max(0, Math.min(1, 1 - d[tau]!)) };
}

export function frequencyToMidi(f: number, a4 = 440): number {
  return 69 + 12 * Math.log2(f / a4);
}

/** Halve the sample rate with a 2-tap average (cheap anti-aliasing; guitar fundamentals are low). */
export function decimate2(input: Float32Array): Float32Array {
  const out = new Float32Array(input.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * (input[2 * i]! + input[2 * i + 1]!);
  return out;
}
