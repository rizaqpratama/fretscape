/// <reference lib="webworker" />
import { NoteTracker } from "@/engine/pitch-detection/note-tracker";

/**
 * Microphone analysis off the main thread. The input AudioWorklet sends blocks (with their
 * AudioContext time) straight to this worker over a MessagePort; note events and a throttled
 * tuner/level stream go to the main thread.
 */
const ctx = self as unknown as DedicatedWorkerGlobalScope;
let tracker: NoteTracker | null = null;
let lastFrameSent = 0;

ctx.onmessage = (e: MessageEvent<{ type: "init"; port: MessagePort; sampleRate: number }>) => {
  if (e.data.type !== "init") return;
  tracker = new NoteTracker({ sampleRate: e.data.sampleRate });
  e.data.port.onmessage = (m: MessageEvent<{ samples: Float32Array; time: number }>) => {
    if (!tracker) return;
    tracker.push(m.data.samples, m.data.time);
    const notes = tracker.takeEvents();
    if (notes.length) ctx.postMessage({ type: "notes", notes });
    const frames = tracker.takeFrames();
    const last = frames[frames.length - 1];
    // ~20 tuner updates per second are plenty for the display.
    if (last && last.time - lastFrameSent > 0.05) {
      lastFrameSent = last.time;
      ctx.postMessage({ type: "frame", frame: last });
    }
  };
  ctx.postMessage({ type: "ready" });
};
