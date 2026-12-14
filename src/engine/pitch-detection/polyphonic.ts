/**
 * Lightweight polyphonic pitch detector for guitar chords.
 * Pure TypeScript, no dependencies: Hann-windowed radix-2 FFT + iterative harmonic-salience
 * extraction (simplified Klapuri) over the guitar fundamental range (E2–C6).
 *
 * Designed to run inside `analysis.worker.ts` on attack windows (~0.3 ms per call).
 */

export interface PolyphonicOptions {
  /** Lowest MIDI note to consider (default 40 = E2). */
  minMidi?: number;
  /** Highest MIDI note to consider (default 84 = C6). */
  maxMidi?: number;
  /** Maximum simultaneous pitches to extract (default 6, for 6-string guitar). */
  maxNotes?: number;
  /** Minimum salience relative to the strongest pitch in the frame (default 0.28). */
  minRelativeSalience?: number;
  /** Minimum absolute spectral peak magnitude to treat as non-silence (default 0.01). */
  minMagnitude?: number;
}

export interface PolyphonicEstimate {
  /** Detected MIDI note numbers, sorted ascending. */
  midis: number[];
  /** Unique pitch classes (0–11, C = 0), sorted ascending. */
  pitchClasses: number[];
}

const HARMONIC_WEIGHTS = [1.0, 0.72, 0.5, 0.34];
/** Decay subtraction by harmonic order so shared upper harmonics (e.g. root's 3rd = fifth's 2nd) survive. */
const SUBTRACT_WEIGHTS = [0.85, 0.55, 0.3, 0.2, 0.15, 0.1];

/** In-place radix-2 Cooley-Tukey FFT. `re.length` must be a power of 2. */
export function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  // Bit-reversal permutation.
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]!;
      re[i] = re[j]!;
      re[j] = tr;
      const ti = im[i]!;
      im[i] = im[j]!;
      im[j] = ti;
    }
  }
  // Butterfly stages.
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (-2 * Math.PI) / len;
    const wLenRe = Math.cos(angle);
    const wLenIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j]!;
        const uIm = im[i + j]!;
        const vRe = re[i + j + half]! * wRe - im[i + j + half]! * wIm;
        const vIm = re[i + j + half]! * wIm + im[i + j + half]! * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextRe;
      }
    }
  }
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Detect multiple simultaneous pitches in a single audio frame.
 * Zero-pads short windows to 4096 samples for ~10.8 Hz bin resolution at 44.1 kHz.
 */
export function detectPolyphonicPitches(
  samples: Float32Array,
  sampleRate: number,
  opts: PolyphonicOptions = {},
): PolyphonicEstimate {
  const minMidi = opts.minMidi ?? 40;
  const maxMidi = opts.maxMidi ?? 84;
  const maxNotes = opts.maxNotes ?? 6;
  const minRel = opts.minRelativeSalience ?? 0.28;
  const minMag = opts.minMagnitude ?? 0.01;

  // Choose power-of-2 FFT size >= max(4096, samples.length).
  let n = 4096;
  while (n < samples.length) n <<= 1;

  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const len = samples.length;
  const invLen = len > 1 ? 1 / (len - 1) : 1;
  for (let i = 0; i < len; i++) {
    // Hann window reduces spectral leakage between adjacent semitones.
    const w = 0.5 * (1 - Math.cos(2 * Math.PI * i * invLen));
    re[i] = samples[i]! * w;
  }

  fft(re, im);

  const half = n >> 1;
  const mag = new Float32Array(half);
  const scale = 2 / len;
  let maxBin = 0;
  for (let k = 1; k < half; k++) {
    const m = Math.hypot(re[k]!, im[k]!) * scale;
    mag[k] = m;
    if (m > maxBin) maxBin = m;
  }

  if (maxBin < minMag) return { midis: [], pitchClasses: [] };

  const binHz = sampleRate / n;
  const residual = new Float32Array(mag);
  const detected: number[] = [];
  let firstSalience = 0;

  for (let iter = 0; iter < maxNotes; iter++) {
    let bestMidi = -1;
    let bestSalience = 0;

    for (let midi = minMidi; midi <= maxMidi; midi++) {
      if (detected.includes(midi)) continue;
      const f0 = midiToHz(midi);
      let salience = 0;
      let weightSum = 0;
      for (let h = 1; h <= HARMONIC_WEIGHTS.length; h++) {
        const fh = f0 * h;
        const center = Math.round(fh / binHz);
        if (center <= 0 || center >= half - 1) break;
        // Take the local peak within ±1 bin to handle slight tuning/bin-center offset.
        const peak = Math.max(residual[center - 1]!, residual[center]!, residual[center + 1]!);
        const w = HARMONIC_WEIGHTS[h - 1]!;
        salience += w * peak;
        weightSum += w;
      }
      if (weightSum > 0) salience /= weightSum;
      if (salience > bestSalience) {
        bestSalience = salience;
        bestMidi = midi;
      }
    }

    if (bestMidi < 0 || bestSalience < minMag * 0.5) break;
    if (iter === 0) firstSalience = bestSalience;
    else if (bestSalience < firstSalience * minRel) break;

    detected.push(bestMidi);

    // Subtract this note's harmonics from the residual spectrum (strongest at f0, decaying
    // for upper harmonics so shared overtones like root's 3rd / fifth's 2nd aren't wiped out).
    const f0 = midiToHz(bestMidi);
    for (let h = 1; h <= SUBTRACT_WEIGHTS.length; h++) {
      const center = Math.round((f0 * h) / binHz);
      if (center <= 0 || center >= half - 1) break;
      const peak = Math.max(residual[center - 1]!, residual[center]!, residual[center + 1]!);
      const cut = peak * SUBTRACT_WEIGHTS[h - 1]!;
      for (let dk = -1; dk <= 1; dk++) {
        const idx = center + dk;
        if (idx > 0 && idx < half) residual[idx] = Math.max(0, residual[idx]! - cut);
      }
    }
  }

  detected.sort((a, b) => a - b);
  const pcSet = new Set(detected.map((m) => ((m % 12) + 12) % 12));
  const pitchClasses = [...pcSet].sort((a, b) => a - b);
  return { midis: detected, pitchClasses };
}
