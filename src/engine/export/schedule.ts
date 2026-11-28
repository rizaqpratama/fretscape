import type { Timeline } from "../playback/timeline";
import { Transport, type TransportSink } from "../playback/transport";
import type { ExportTiming } from "./plan";

export interface ExportScheduleOptions {
  audible?: (trackId: string) => boolean;
  metronome?: boolean;
}

/**
 * Schedule an export's whole soundtrack onto `sink` (an offline audio engine) in one go.
 *
 * It reuses the app's Transport, so speed, repeats, mute/solo and expression hints behave exactly
 * as in playback. The sink's clock is held at τ = leadIn and the lookahead covers the range, so
 * a note at song time s is scheduled at τ = leadIn + (s − rangeStart) / speed: the same mapping
 * the video frames use (`songTimeAt`). Notes starting at or after the range end are not included.
 */
export function scheduleExportAudio(timeline: Timeline, timing: ExportTiming, sink: TransportSink, opts: ExportScheduleOptions = {}): void {
  const held: TransportSink = {
    now: () => timing.leadIn,
    scheduleNote: (n) => sink.scheduleNote(n),
    scheduleClick: (at, accent) => sink.scheduleClick(at, accent),
    cancelFrom: () => {},
    releaseAll: () => {},
  };
  const span = Math.max(0, timing.rangeEnd - timing.rangeStart) / timing.speed;
  const transport = new Transport(timeline, held, { lookahead: Math.max(1e-6, span - 1e-6) });
  if (opts.audible) transport.setAudibleFilter(opts.audible);
  transport.setSpeed(timing.speed);
  transport.setMetronome(opts.metronome ?? false);
  transport.seek(timing.rangeStart);
  transport.play();
  transport.pump();
  transport.stop();
}
