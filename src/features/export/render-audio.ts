import { WebAudioGuitarEngine } from "@/engine/audio/web-audio-engine";
import { fadeOut, outputDuration, type ExportTiming } from "@/engine/export/plan";
import type { Timeline } from "@/engine/playback/timeline";
import { scheduleExportAudio } from "@/engine/export/schedule";

export const EXPORT_SAMPLE_RATE = 48000;

/**
 * Render the export's soundtrack offline (faster than real time, sample-exact) with the app's
 * own guitar engine on an OfflineAudioContext. See `scheduleExportAudio` for the timing.
 */
export async function renderExportAudio(
  timeline: Timeline,
  timing: ExportTiming,
  audible: (trackId: string) => boolean,
  opts: { masterVolume?: number; metronome?: boolean } = {},
): Promise<AudioBuffer> {
  const length = Math.ceil(outputDuration(timing) * EXPORT_SAMPLE_RATE);
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length, sampleRate: EXPORT_SAMPLE_RATE });
  const engine = new WebAudioGuitarEngine({ context: ctx });
  engine.setMasterVolume(opts.masterVolume ?? 0.8);
  engine.prepare(new Set(timeline.notes.map((n) => n.audio.soundingMidi ?? n.midi)));
  for (const t of timeline.song.tracks) engine.setTrackGain(t.id, audible(t.id) ? 1 : 0);

  scheduleExportAudio(timeline, timing, engine, { audible, metronome: opts.metronome ?? false });

  const buffer = await ctx.startRendering();
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    fadeOut(data, buffer.sampleRate);
  }
  return buffer;
}

/** Copy `[from, from + seconds)` of a buffer into a new AudioBuffer (for interleaved muxing). */
export function sliceAudio(buffer: AudioBuffer, from: number, seconds: number): AudioBuffer | null {
  const a = Math.round(from * buffer.sampleRate);
  const b = Math.min(buffer.length, Math.round((from + seconds) * buffer.sampleRate));
  if (b <= a) return null;
  const out = new AudioBuffer({ numberOfChannels: buffer.numberOfChannels, length: b - a, sampleRate: buffer.sampleRate });
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    out.copyToChannel(buffer.getChannelData(ch).subarray(a, b), ch);
  }
  return out;
}
