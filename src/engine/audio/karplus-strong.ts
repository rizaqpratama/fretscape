/**
 * Karplus-Strong plucked-string synthesis, rendered offline into a sample buffer.
 * Pure function: no Web Audio dependency, unit-testable.
 */
export interface PluckOptions {
  /** 0..1 — lowpass on the excitation noise. Higher = brighter attack. */
  brightness?: number;
  /** 0..1 — where along the string it is plucked (comb filter on the excitation). */
  pickPosition?: number;
  /** Per-period loss factor, ~0.99–0.999. Higher sustains longer. */
  sustain?: number;
  /** Deterministic noise seed so renders are reproducible. */
  seed?: number;
}

export function renderPluck(
  frequency: number,
  sampleRate: number,
  seconds: number,
  opts: PluckOptions = {},
): Float32Array {
  const { brightness = 0.55, pickPosition = 0.18, sustain = 0.996, seed = 1 } = opts;
  const length = Math.max(1, Math.floor(sampleRate * seconds));
  const out = new Float32Array(length);
  // The two-point averaging filter adds half a sample of delay; compensate for accurate tuning.
  const period = sampleRate / frequency - 0.5;
  const L = Math.max(2, Math.floor(period));
  const frac = period - L;

  // Excitation: filtered noise burst one period long.
  let s = seed >>> 0 || 1;
  const rand = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0xffffffff) * 2 - 1;
  };
  const excite = new Float32Array(L + 2);
  const a = 1 - Math.min(0.95, Math.max(0.05, brightness)); // one-pole lowpass coefficient
  let lp = 0;
  for (let i = 0; i < excite.length; i++) {
    lp = lp * a + rand() * (1 - a);
    excite[i] = lp;
  }
  // Pick-position comb: subtract a delayed copy.
  const pd = Math.max(1, Math.round(L * pickPosition));
  for (let i = excite.length - 1; i >= pd; i--) excite[i] = excite[i]! - excite[i - pd]!;
  // Normalize excitation.
  let peak = 0;
  for (const v of excite) peak = Math.max(peak, Math.abs(v));
  const norm = peak > 0 ? 0.9 / peak : 1;

  // Higher notes lose energy faster per second on real strings; scale the loss per period.
  const rho = Math.pow(sustain, Math.max(0.6, Math.min(2.2, frequency / 220)));
  for (let n = 0; n < length; n++) {
    const x = n < excite.length ? excite[n]! * norm : 0;
    let fb = 0;
    if (n - L - 2 >= 0) {
      const avg0 = 0.5 * (out[n - L]! + out[n - L - 1]!);
      const avg1 = 0.5 * (out[n - L - 1]! + out[n - L - 2]!);
      fb = rho * ((1 - frac) * avg0 + frac * avg1);
    }
    out[n] = x + fb;
  }
  // Short fade at the end so the buffer never clicks when it runs out.
  const fade = Math.min(length, Math.floor(sampleRate * 0.15));
  for (let i = 0; i < fade; i++) out[length - 1 - i] = out[length - 1 - i]! * (i / fade);
  return out;
}

/** Rough pitch estimate by autocorrelation (used by tests; also handy for Phase 3). */
export function estimatePitch(samples: Float32Array, sampleRate: number, minHz = 50, maxHz = 1500): number {
  const minLag = Math.floor(sampleRate / maxHz);
  const maxLag = Math.min(samples.length - 1, Math.ceil(sampleRate / minHz));
  const n = Math.min(samples.length - maxLag, 4096);
  const corr = (lag: number) => {
    let c = 0;
    for (let i = 0; i < n; i++) c += samples[i]! * samples[i + lag]!;
    return c;
  };
  let bestLag = minLag;
  let best = -Infinity;
  const values: number[] = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    const c = corr(lag);
    values[lag] = c;
    if (c > best) {
      best = c;
      bestLag = lag;
    }
  }
  // Parabolic interpolation around the peak.
  const y0 = values[bestLag - 1] ?? best;
  const y2 = values[bestLag + 1] ?? best;
  const denom = y0 - 2 * best + y2;
  const shift = denom !== 0 ? (0.5 * (y0 - y2)) / denom : 0;
  return sampleRate / (bestLag + shift);
}
