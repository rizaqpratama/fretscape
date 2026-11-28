import { describe, expect, it } from "vitest";
import { renderPluck } from "@/engine/audio/karplus-strong";
import { midiToFrequency } from "@/engine/music/pitch";
import { NoteTracker, type DetectedNote } from "@/engine/pitch-detection/note-tracker";
import { frequencyToMidi, yin } from "@/engine/pitch-detection/yin";

const SR = 48000;

function sine(f: number, n: number, sr = SR): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = 0.5 * Math.sin((2 * Math.PI * f * i) / sr);
  return out;
}
function saw(f: number, n: number, sr = SR): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = 0.3 * (((f * i) / sr) % 1) - 0.15;
  return out;
}
const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);

interface SynthNote {
  time: number;
  midi: number;
  /** Fade into this pitch without a pick attack (hammer-on / pull-off). */
  legato?: boolean;
}

/** Guitar-like test audio: Karplus-Strong plucks at known times over a -65 dBFS noise floor. */
function synth(notes: SynthNote[], seconds: number, sr = SR): Float32Array {
  const out = new Float32Array(Math.floor(seconds * sr));
  let seed = 12345;
  for (let i = 0; i < out.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    out[i] = ((seed / 0x7fffffff) * 2 - 1) * 0.0006;
  }
  notes.forEach((n, k) => {
    const start = Math.floor(n.time * sr);
    const end = k + 1 < notes.length ? Math.floor(notes[k + 1]!.time * sr) : out.length;
    const tone = renderPluck(midiToFrequency(n.midi), sr, (end - start) / sr + 0.1, { seed: k + 7 });
    // Legato: skip the pluck's noise burst and match the level the previous note had reached
    // (RMS of the last 10 ms), so the pitch changes without any new attack.
    const skip = n.legato ? Math.floor(0.04 * sr) : 0;
    const rms = (a: Float32Array, from: number, len: number) => {
      let s = 0;
      for (let i = from; i < from + len; i++) s += a[i]! * a[i]!;
      return Math.sqrt(s / len);
    };
    const span = Math.floor(0.01 * sr);
    const gain = n.legato ? rms(out, start - span, span) / (0.6 * rms(tone, skip, span)) : 1;
    for (let i = 0; i < end - start && i + skip < tone.length; i++) {
      const fade = n.legato ? Math.min(1, i / (0.004 * sr)) : 1;
      out[start + i] = out[start + i]! * (1 - fade) + tone[i + skip]! * gain * fade * 0.6;
    }
  });
  return out;
}

function track(audio: Float32Array, block = 128, sr = SR): DetectedNote[] {
  const t = new NoteTracker({ sampleRate: sr });
  for (let i = 0; i < audio.length; i += block) t.push(audio.subarray(i, i + block), i / sr);
  return t.takeEvents();
}

describe("YIN pitch detection", () => {
  it("finds the pitch of sines and harmonic-rich waves across the guitar range", () => {
    for (const midi of [40, 45, 52, 57, 64, 69, 76, 84]) {
      const f = midiToFrequency(midi);
      for (const wave of [sine(f, 2048), saw(f, 2048)]) {
        const est = yin(wave, SR)!;
        expect(Math.abs(cents(est.frequency, f)), `midi ${midi}`).toBeLessThan(5);
        expect(est.confidence).toBeGreaterThan(0.85);
      }
    }
  });

  it("finds plucked-string pitches without octave errors", () => {
    for (const midi of [40, 43, 47, 50, 55, 59, 62, 64, 67, 72, 76]) {
      const tone = renderPluck(midiToFrequency(midi), SR, 0.3, { seed: midi });
      const est = yin(tone.subarray(4800, 4800 + 2048), SR)!;
      expect(Math.round(frequencyToMidi(est.frequency)), `midi ${midi}`).toBe(midi);
    }
  });

  it("reports nothing in silence and low confidence in noise", () => {
    expect(yin(new Float32Array(2048), SR)).toBeNull();
    let s = 1;
    const noise = new Float32Array(2048).map(() => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1);
    const est = yin(noise, SR);
    expect(est === null || est.confidence < 0.85).toBe(true);
  });
});

describe("note tracker", () => {
  it("finds picked notes: onset within 15 ms and the right pitch", () => {
    const notes = [
      { time: 0.3, midi: 45 },
      { time: 0.8, midi: 52 },
      { time: 1.2, midi: 57 },
      { time: 1.5, midi: 60 },
      { time: 1.75, midi: 64 },
      { time: 2.1, midi: 64 }, // the same note re-picked
    ];
    const ev = track(synth(notes, 2.6));
    expect(ev).toHaveLength(notes.length);
    ev.forEach((e, i) => {
      expect(Math.abs(e.time - notes[i]!.time), `onset ${i}`).toBeLessThan(0.015);
      expect(Math.round(e.midi!), `pitch ${i}`).toBe(notes[i]!.midi);
      expect(e.kind).toBe("attack");
    });
  });

  it("finds hammer-ons / pull-offs from the pitch change", () => {
    const notes = [
      { time: 0.3, midi: 57 },
      { time: 0.65, midi: 59, legato: true },
      { time: 1.0, midi: 57, legato: true },
    ];
    const ev = track(synth(notes, 1.4));
    expect(ev.map((e) => [e.kind, Math.round(e.midi!)])).toEqual([
      ["attack", 57],
      ["legato", 59],
      ["legato", 57],
    ]);
    expect(Math.abs(ev[1]!.time - 0.65)).toBeLessThan(0.05);
  });

  it("is independent of the block size and keeps audio-clock time", () => {
    const audio = synth([{ time: 0.5, midi: 50 }], 1);
    const a = track(audio, 128);
    const b = track(audio, 441);
    expect(a.map((e) => +e.time.toFixed(4))).toEqual(b.map((e) => +e.time.toFixed(4)));
    // Offset clock: the same audio starting at audio time 100 s.
    const t = new NoteTracker({ sampleRate: SR });
    for (let i = 0; i < audio.length; i += 128) t.push(audio.subarray(i, i + 128), 100 + i / SR);
    expect(t.takeEvents()[0]!.time).toBeCloseTo(100 + a[0]!.time, 6);
  });

  it("ignores the noise floor", () => {
    expect(track(synth([], 1))).toEqual([]);
  });

  // ≥ 10× real time leaves the analysis worker plenty of headroom (measured ~25×); 20× was too
  // close to the measurement under parallel test load and flaked.
  it("runs fast enough for real time (≥ 10× faster than the audio)", () => {
    const audio = synth([{ time: 0.2, midi: 45 }, { time: 1, midi: 52 }, { time: 2, midi: 57 }], 4);
    const t0 = performance.now();
    track(audio);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(4000 / 10);
  });
});
