import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  canEncodeAudio,
  canEncodeVideo,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  WebMOutputFormat,
} from "mediabunny";
import type { AudioCodecName, CodecChoice, VideoCodecName } from "@/engine/export/plan";
import { frameTime, videoBitrate } from "@/engine/export/plan";
import { EXPORT_SAMPLE_RATE, sliceAudio } from "./render-audio";

export interface Capabilities {
  /** WebCodecs encoders exist (and the page is a secure context). */
  webCodecs: boolean;
  video: Set<VideoCodecName>;
  audio: Set<AudioCodecName>;
  /** Best MediaRecorder WebM type for the real-time fallback, or null. */
  mediaRecorder: string | null;
}

const VIDEO_CODECS: VideoCodecName[] = ["avc", "hevc", "vp9", "vp8", "av1"];
const AUDIO_CODECS: AudioCodecName[] = ["aac", "opus"];

/** Probe what this browser can encode at the given size and rate. Never assumes; asks the encoders. */
export async function probeCapabilities(width: number, height: number, fps: number): Promise<Capabilities> {
  const webCodecs =
    typeof globalThis.VideoEncoder === "function" && typeof globalThis.AudioEncoder === "function" && globalThis.isSecureContext !== false;
  const video = new Set<VideoCodecName>();
  const audio = new Set<AudioCodecName>();
  if (webCodecs) {
    const v = await Promise.all(
      VIDEO_CODECS.map((c) => canEncodeVideo(c, { width, height, frameRate: fps, bitrate: videoBitrate(width, height, fps) }).catch(() => false)),
    );
    VIDEO_CODECS.forEach((c, i) => v[i] && video.add(c));
    const a = await Promise.all(
      AUDIO_CODECS.map((c) => canEncodeAudio(c, { numberOfChannels: 2, sampleRate: EXPORT_SAMPLE_RATE, bitrate: 192_000 }).catch(() => false)),
    );
    AUDIO_CODECS.forEach((c, i) => a[i] && audio.add(c));
  }
  let mediaRecorder: string | null = null;
  if (typeof globalThis.MediaRecorder === "function") {
    for (const t of ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]) {
      if (MediaRecorder.isTypeSupported(t)) {
        mediaRecorder = t;
        break;
      }
    }
  }
  return { webCodecs, video, audio, mediaRecorder };
}

export interface EncodeJob {
  choice: CodecChoice;
  /** The composited frame canvas; captured after each `drawFrame`. */
  canvas: HTMLCanvasElement;
  fps: number;
  frames: number;
  /** Draw frame i onto `canvas` (may be async, e.g. waiting for WebGL). */
  drawFrame: (i: number) => void | Promise<void>;
  audio: AudioBuffer;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export class ExportCancelled extends Error {
  constructor() {
    super("Export cancelled");
    this.name = "ExportCancelled";
  }
}

/**
 * Frame-by-frame encode with WebCodecs and mux with mediabunny. Video timestamps are exact
 * (i / fps) and audio is appended in one-second chunks as the video passes them, so the two
 * tracks are interleaved in the file and share one timeline starting at 0.
 */
export async function encodeWithWebCodecs(job: EncodeJob): Promise<Blob> {
  const { choice, canvas, fps, frames } = job;
  const format = choice.container === "mp4" ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat();
  const target = new BufferTarget();
  const output = new Output({ format, target });
  const video = new CanvasSource(canvas, { codec: choice.video, quality: QUALITY_HIGH, keyFrameInterval: 2 });
  const audio = new AudioBufferSource({ codec: choice.audio, quality: QUALITY_HIGH });
  output.addVideoTrack(video, { frameRate: fps });
  output.addAudioTrack(audio);
  await output.start();

  const CHUNK = 1;
  let audioSent = 0;
  const audioTotal = job.audio.duration;
  const pushAudioUntil = async (until: number) => {
    while (audioSent < Math.min(until, audioTotal) - 1e-9) {
      const chunk = sliceAudio(job.audio, audioSent, CHUNK);
      if (!chunk) break;
      await audio.add(chunk);
      audioSent += chunk.duration;
    }
  };

  try {
    for (let i = 0; i < frames; i++) {
      if (job.signal?.aborted) throw new ExportCancelled();
      await job.drawFrame(i);
      await video.add(frameTime(i, fps), 1 / fps);
      await pushAudioUntil(frameTime(i + 1, fps) + CHUNK);
      job.onProgress?.((i + 1) / frames);
    }
    await pushAudioUntil(Infinity);
    video.close();
    audio.close();
    await output.finalize();
  } catch (e) {
    if (output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => {});
    throw e;
  }
  const buffer = target.buffer;
  if (!buffer) throw new Error("The encoder produced no data.");
  return new Blob([buffer], { type: format.mimeType });
}

export interface RecordJob {
  mimeType: string;
  canvas: HTMLCanvasElement;
  fps: number;
  /** Output seconds to record. */
  duration: number;
  /** Draw the frame for output time τ (seconds). */
  drawAt: (tau: number) => void;
  audio: AudioBuffer;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/**
 * Real-time fallback for browsers without WebCodecs: play the offline-rendered soundtrack
 * through a MediaStreamAudioDestinationNode and draw frames from *that* context's clock, while
 * MediaRecorder captures canvas + audio. Takes as long as the clip; sync is as good as the
 * browser's recorder (typically within a frame).
 */
export async function recordWithMediaRecorder(job: RecordJob): Promise<Blob> {
  const ctx = new AudioContext({ sampleRate: job.audio.sampleRate });
  try {
    await ctx.resume();
    const dest = ctx.createMediaStreamDestination();
    const src = ctx.createBufferSource();
    src.buffer = job.audio;
    src.connect(dest);
    const stream = job.canvas.captureStream(job.fps);
    for (const t of dest.stream.getAudioTracks()) stream.addTrack(t);
    const rec = new MediaRecorder(stream, {
      mimeType: job.mimeType,
      videoBitsPerSecond: videoBitrate(job.canvas.width, job.canvas.height, job.fps),
      audioBitsPerSecond: 192_000,
    });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    const stopped = new Promise<void>((resolve) => (rec.onstop = () => resolve()));

    job.drawAt(0);
    rec.start(1000);
    const startAt = ctx.currentTime + 0.1;
    src.start(startAt);
    await new Promise<void>((resolve, reject) => {
      const tick = () => {
        if (job.signal?.aborted) {
          reject(new ExportCancelled());
          return;
        }
        const tau = Math.max(0, ctx.currentTime - startAt);
        job.drawAt(Math.min(tau, job.duration));
        job.onProgress?.(Math.min(1, tau / job.duration));
        if (tau >= job.duration) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }).finally(() => {
      if (rec.state !== "inactive") rec.stop();
      for (const t of stream.getTracks()) t.stop();
    });
    await stopped;
    return new Blob(chunks, { type: job.mimeType.split(";")[0] });
  } finally {
    void ctx.close();
  }
}
