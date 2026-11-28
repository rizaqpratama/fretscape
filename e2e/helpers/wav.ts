import { writeFileSync } from "node:fs";
import { renderPluck } from "../../src/engine/audio/karplus-strong";

/** Write a 16-bit mono WAV of plucked notes (used as Chromium's fake microphone). */
export function writePluckWav(path: string, opts: { midi: number; period: number; seconds: number; sampleRate?: number }): void {
  const sr = opts.sampleRate ?? 48000;
  const n = Math.floor(opts.seconds * sr);
  const audio = new Float32Array(n);
  const f = 440 * Math.pow(2, (opts.midi - 69) / 12);
  for (let t = 0, k = 0; t < opts.seconds; t += opts.period, k++) {
    const tone = renderPluck(f, sr, opts.period, { seed: k + 1 });
    const at = Math.floor(t * sr);
    for (let i = 0; i < tone.length && at + i < n; i++) audio[at + i] = tone[i]! * 0.7;
  }
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(audio[i]! * 32767))), 44 + i * 2);
  writeFileSync(path, buf);
}
