import type { DetectedNote, PitchFrame } from "@/engine/pitch-detection/note-tracker";

/**
 * Microphone / audio-interface input. Pipeline:
 *   getUserMedia → MediaStreamSource → AudioWorklet (copies blocks, stamps AudioContext time)
 *   → MessagePort → analysis Worker (NoteTracker) → note events + tuner frames → callbacks.
 * Runs on the playback AudioContext so detections share the transport's clock.
 */

/** Plain-JS worklet, loaded from a Blob (no bundler support for worklets needed). */
const WORKLET = `
class FretscapeInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.port.onmessage = (e) => { this.out = e.data.port; };
    this.buf = new Float32Array(1024);
    this.fill = 0;
    this.startTime = 0;
  }
  process(inputs) {
    const chans = inputs[0];
    if (!chans || !chans.length || !this.out) return true;
    // Interfaces often put the instrument on one channel of a stereo pair (the other is silent),
    // so use the louder channel of each block rather than always the first.
    let ch = chans[0];
    let bestEnergy = -1;
    for (const c of chans) {
      let energy = 0;
      for (let i = 0; i < c.length; i++) energy += c[i] * c[i];
      if (energy > bestEnergy) { bestEnergy = energy; ch = c; }
    }
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        if (this.fill === 0) this.startTime = currentTime + i / sampleRate;
        this.buf[this.fill++] = ch[i];
        if (this.fill === this.buf.length) {
          const samples = this.buf;
          this.out.postMessage({ samples, time: this.startTime }, [samples.buffer]);
          this.buf = new Float32Array(1024);
          this.fill = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("fretscape-input", FretscapeInput);
`;

export interface InputCallbacks {
  onNotes(notes: DetectedNote[]): void;
  onFrame(frame: PitchFrame): void;
}

export interface InputHandle {
  stop(): void;
  deviceLabel: string;
}

const registered = new WeakSet<BaseAudioContext>();

export async function listInputDevices(): Promise<{ deviceId: string; label: string }[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === "audioinput")
    .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Input ${i + 1}` }));
}

export async function startInput(ctx: AudioContext, deviceId: string | null, cb: InputCallbacks): Promise<InputHandle> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot access audio inputs.");
  if (typeof AudioWorkletNode === "undefined") throw new Error("This browser does not support AudioWorklet.");
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      // Guitar, not speech: no processing that would smear attacks or pitch.
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  if (!registered.has(ctx)) {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    registered.add(ctx);
  }
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "fretscape-input", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
  // Keep the node pulled by the graph without making it audible.
  const sink = ctx.createGain();
  sink.gain.value = 0;
  source.connect(node).connect(sink).connect(ctx.destination);

  const worker = new Worker(new URL("../../workers/analysis.worker.ts", import.meta.url), { type: "module" });
  const channel = new MessageChannel();
  node.port.postMessage({ port: channel.port1 }, [channel.port1]);
  worker.postMessage({ type: "init", port: channel.port2, sampleRate: ctx.sampleRate }, [channel.port2]);
  worker.onmessage = (e: MessageEvent<{ type: string; notes?: DetectedNote[]; frame?: PitchFrame }>) => {
    if (e.data.type === "notes" && e.data.notes) cb.onNotes(e.data.notes);
    else if (e.data.type === "frame" && e.data.frame) cb.onFrame(e.data.frame);
  };

  return {
    deviceLabel: stream.getAudioTracks()[0]?.label ?? "Input",
    stop() {
      worker.terminate();
      source.disconnect();
      node.disconnect();
      sink.disconnect();
      for (const t of stream.getTracks()) t.stop();
    },
  };
}
