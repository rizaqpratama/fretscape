import type { TransportSink } from "../playback/transport";

/**
 * Everything the app needs from an audio backend. The Transport only sees the
 * `TransportSink` part; the app controls mixing through the rest. Alternative
 * implementations (alphaTab synth, sample libraries, Tone.js) plug in here.
 */
export interface AudioEngine extends TransportSink {
  /** Create/resume the audio context. Must be called from a user gesture the first time. */
  resume(): Promise<void>;
  /** True once real audio output is available. */
  readonly available: boolean;
  /** Seconds between "scheduled at t" and "heard"; visuals subtract this. */
  outputLatency(): number;
  /** Pre-render anything needed for these pitches. */
  prepare(midiNotes: Iterable<number>): void;
  setTrackGain(trackId: string, gain: number): void;
  setMasterVolume(volume: number): void;
  dispose(): void;
  readonly stats: { scheduledNotes: number; scheduledClicks: number };
  /**
   * The AudioContext, when there is one. Microphone analysis must run on the same context so
   * detections are timed on the same clock as playback.
   */
  readonly context?: AudioContext | null;
}
