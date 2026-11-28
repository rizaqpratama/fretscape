import {
  chooseCodecs,
  DEFAULT_LEAD_IN,
  DEFAULT_TAIL,
  frameCount,
  frameLayout,
  frameTime,
  isPlayingAt,
  outputDuration,
  songTimeAt,
  type Aspect,
  type CodecChoice,
  type Container,
  type ExportTiming,
  type FrameLayout,
  type FrameRate,
  type Resolution,
} from "@/engine/export/plan";
import type { ExportAngle } from "@/engine/export/camera";
import { midiToName } from "@/engine/music/pitch";
import type { Track } from "@/engine/music/schema";
import { performanceRange, type Timeline } from "@/engine/playback/timeline";
import type { StageRenderer } from "@/components/export/export-stage";
import { drawFrame, type Background, type CompositorScene, type TabOverlay } from "./compositor";
import { encodeWithWebCodecs, recordWithMediaRecorder, type Capabilities } from "./encode";
import type { ExportFrameSource } from "./frame-source";
import { renderExportAudio } from "./render-audio";

export type EncoderChoice = "webcodecs" | "mediarecorder";

export interface ExportSettings {
  aspect: Aspect;
  resolution: Resolution;
  fps: FrameRate;
  container: Container;
  encoder: EncoderChoice;
  /** Whole song, or the loop's written bars (inclusive, 0-based). */
  range: { startMeasure: number; endMeasure: number } | null;
  speed: number;
  angle: ExportAngle;
  /** Frame the frets the clip uses ("fit") or the studio's whole visible neck ("all"). */
  frets: "fit" | "all";
  showTitle: boolean;
  title: string;
  subtitle: string;
  tab: boolean;
  brand: boolean;
  background: Background;
  metronome: boolean;
}

export function exportTiming(timeline: Timeline, s: Pick<ExportSettings, "range" | "speed" | "fps">): ExportTiming {
  let rangeStart = 0;
  let rangeEnd = timeline.duration;
  if (s.range) {
    const r = performanceRange(timeline, s.range.startMeasure, s.range.endMeasure);
    if (r) {
      rangeStart = r.first.start;
      rangeEnd = r.last.end;
    }
  }
  return { rangeStart, rangeEnd, speed: s.speed, fps: s.fps, leadIn: DEFAULT_LEAD_IN, tail: DEFAULT_TAIL };
}

export function layoutFor(s: Pick<ExportSettings, "aspect" | "resolution" | "showTitle" | "title" | "tab" | "brand">, track: Track): FrameLayout {
  return frameLayout(s.aspect, s.resolution, {
    title: s.showTitle && s.title.trim().length > 0,
    tab: s.tab,
    brand: s.brand,
    strings: track.tuning.length,
  });
}

export function tabOverlayFor(timeline: Timeline, track: Track, aspect: Aspect, speed: number): TabOverlay {
  const notes = (timeline.byTrack.get(track.id) ?? []).map((n) => ({ string: n.string, fret: n.fret, start: n.start, end: n.end }));
  return {
    notes,
    bars: timeline.measures.map((m) => m.start),
    strings: track.tuning.length,
    names: track.tuning.map((m, i) => {
      const name = midiToName(m, { octave: false });
      return i === 0 && track.tuning.length >= 6 ? name.toLowerCase() : name;
    }),
    // Constant on-screen scroll speed: the window covers more song time when sped up.
    window: { seconds: (aspect === "9:16" ? 2.6 : 4.5) * speed, playhead: 0.2 },
  };
}

export function sceneFor(s: ExportSettings, timeline: Timeline, track: Track): CompositorScene {
  return {
    layout: layoutFor(s, track),
    background: s.background,
    title: s.showTitle ? s.title.trim() : "",
    subtitle: s.subtitle.trim(),
    brand: s.brand,
    tab: s.tab ? tabOverlayFor(timeline, track, s.aspect, s.speed) : null,
  };
}

/** Render output time τ: set the frame source, render the 3D stage, composite onto `out`. */
export function renderAt(
  tau: number,
  timing: ExportTiming,
  scene: CompositorScene,
  source: ExportFrameSource,
  stage: StageRenderer,
  out: CanvasRenderingContext2D,
): void {
  const songTime = songTimeAt(timing, tau);
  source.set({ songTime, clock: tau, speed: timing.speed, playing: isPlayingAt(timing, tau) });
  stage.render(tau);
  drawFrame(out, scene, stage.canvas, songTime);
}

export interface ExportResult {
  blob: Blob;
  fileName: string;
  duration: number;
  frames: number;
  encoder: EncoderChoice;
  choice: CodecChoice | null;
}

export type ExportPhase = "audio" | "video" | "finishing";

export async function runExport(args: {
  settings: ExportSettings;
  timeline: Timeline;
  track: Track;
  audible: (trackId: string) => boolean;
  caps: Capabilities;
  stage: StageRenderer;
  source: ExportFrameSource;
  out: HTMLCanvasElement;
  signal: AbortSignal;
  onProgress: (phase: ExportPhase, fraction: number) => void;
}): Promise<ExportResult> {
  const { settings: s, timeline, track, caps } = args;
  const timing = exportTiming(timeline, s);
  const scene = sceneFor(s, timeline, track);
  const ctx = args.out.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is not available.");
  args.out.width = scene.layout.width;
  args.out.height = scene.layout.height;

  args.onProgress("audio", 0);
  const audio = await renderExportAudio(timeline, timing, args.audible, { metronome: s.metronome });
  if (args.signal.aborted) throw new DOMException("Export cancelled", "AbortError");

  const duration = outputDuration(timing);
  const frames = frameCount(timing);
  const base = slug(s.title || timeline.song.title || "fretscape");

  if (s.encoder === "webcodecs") {
    const choice = chooseCodecs(s.container, caps.video, caps.audio);
    if (!choice) throw new Error(`This browser cannot encode ${s.container.toUpperCase()} video.`);
    const blob = await encodeWithWebCodecs({
      choice,
      canvas: args.out,
      fps: s.fps,
      frames,
      audio,
      signal: args.signal,
      drawFrame: (i) => renderAt(frameTime(i, s.fps), timing, scene, args.source, args.stage, ctx),
      onProgress: (f) => args.onProgress(f >= 1 ? "finishing" : "video", f),
    });
    return { blob, fileName: `${base}-${s.aspect.replace(":", "x")}-${s.resolution}p.${s.container}`, duration, frames, encoder: "webcodecs", choice };
  }
  if (!caps.mediaRecorder) throw new Error("This browser cannot record video.");
  const blob = await recordWithMediaRecorder({
    mimeType: caps.mediaRecorder,
    canvas: args.out,
    fps: s.fps,
    duration,
    audio,
    signal: args.signal,
    drawAt: (tau) => renderAt(tau, timing, scene, args.source, args.stage, ctx),
    onProgress: (f) => args.onProgress("video", f),
  });
  return { blob, fileName: `${base}-${s.aspect.replace(":", "x")}-${s.resolution}p.webm`, duration, frames, encoder: "mediarecorder", choice: null };
}

export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_]+/g, "-")
      .slice(0, 60) || "fretscape"
  );
}
