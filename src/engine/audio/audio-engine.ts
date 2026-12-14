import type { TransportSink } from "../playback/transport";

export type SoundBank = "synth" | "electric" | "steel" | "nylon";

export const SOUND_BANKS: Record<SoundBank, { label: string }> = {
  electric: { label: "Clean electric (CC0 samples)" },
  steel: { label: "Steel acoustic (CC0 samples)" },
  nylon: { label: "Nylon acoustic (CC0 samples)" },
  synth: { label: "Karplus-Strong synth" },
};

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
  /** Switch between synthesized strings and multisampled acoustic banks. */
  setSoundBank?(bank: SoundBank): Promise<void>;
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
