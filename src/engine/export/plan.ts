/**
 * Video export planning: pure maths shared by the exporter, the dialog and the tests.
 *
 * Time domains for an export:
 *   output seconds τ — position in the video file (frame i is at τ = i / fps)
 *   song seconds     — song = range.start + (τ − leadIn) × speed, clamped to the range
 *
 * Audio is rendered offline with the same mapping (a note at song time s sounds at
 * τ = leadIn + (s − range.start) / speed), so picture and sound are in sync by construction.
 */

export type Aspect = "16:9" | "9:16" | "1:1";
export type Resolution = 720 | 1080;
export type FrameRate = 30 | 60;
export type Container = "mp4" | "webm";

export const ASPECTS: readonly Aspect[] = ["16:9", "9:16", "1:1"];
export const RESOLUTIONS: readonly Resolution[] = [720, 1080];
export const FRAME_RATES: readonly FrameRate[] = [30, 60];

/** Pixel size; "720p" means the short side is 720 (so 9:16 at 720p is 720×1280). */
export function frameSize(aspect: Aspect, res: Resolution): { width: number; height: number } {
  const short = res;
  const long = Math.round((res * 16) / 9);
  switch (aspect) {
    case "16:9":
      return { width: long, height: short };
    case "9:16":
      return { width: short, height: long };
    case "1:1":
      return { width: short, height: short };
  }
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FrameLayout {
  width: number;
  height: number;
  /** Title and subtitle band (empty when there is no title). */
  title: Rect | null;
  /** Where the 3D fretboard is drawn. */
  stage: Rect;
  /** Scrolling tab strip (null when the overlay is off). */
  tab: Rect | null;
  /** Small branding mark (null when off). */
  brand: Rect | null;
  /** Scale for text and strokes relative to a 1080-line frame. */
  unit: number;
}

export interface LayoutOptions {
  title: boolean;
  tab: boolean;
  brand: boolean;
  /** Strings in the tab strip (its height depends on it). */
  strings: number;
}

/** Split the frame into bands. Vertical video stacks title / fretboard / tab; others do too, shorter. */
export function frameLayout(aspect: Aspect, res: Resolution, o: LayoutOptions): FrameLayout {
  const { width, height } = frameSize(aspect, res);
  const unit = Math.min(width, height) / 1080;
  const pad = Math.round(36 * unit);
  const titleH = o.title ? Math.round((aspect === "9:16" ? 220 : 150) * unit) : 0;
  const stringGap = Math.round((aspect === "9:16" ? 40 : 30) * unit);
  const tabH = o.tab ? Math.round(stringGap * (Math.max(4, o.strings) + 1)) : 0;
  const brandH = o.brand ? Math.round(48 * unit) : 0;
  // The bottom edge: the branding line, or plain padding.
  const bottom = height - (o.brand ? brandH : o.tab ? pad : 0);
  const tabY = bottom - tabH;
  const stageY = titleH;
  const stageBottom = o.tab ? tabY - Math.round(pad * 0.4) : bottom;
  return {
    width,
    height,
    unit,
    title: o.title ? { x: pad, y: Math.round(pad * 0.8), w: width - 2 * pad, h: titleH - pad } : null,
    stage: { x: 0, y: stageY, w: width, h: Math.max(1, stageBottom - stageY) },
    tab: o.tab ? { x: pad, y: tabY, w: width - 2 * pad, h: tabH } : null,
    brand: o.brand ? { x: pad, y: height - brandH, w: width - 2 * pad, h: brandH } : null,
  };
}

// ── timing ───────────────────────────────────────────────────────────────────

export interface ExportTiming {
  /** Song seconds exported (written repeats are already expanded in the timeline). */
  rangeStart: number;
  rangeEnd: number;
  speed: number;
  fps: number;
  /** Seconds of picture before the first note (the board at rest). */
  leadIn: number;
  /** Seconds after the last note for ringing strings to fade. */
  tail: number;
}

export const DEFAULT_LEAD_IN = 1;
export const DEFAULT_TAIL = 2;
/** The last part of the tail where audio fades to silence. */
export const FADE_SECONDS = 0.8;

/** Total output duration in seconds. */
export function outputDuration(t: ExportTiming): number {
  return t.leadIn + Math.max(0, t.rangeEnd - t.rangeStart) / t.speed + t.tail;
}

export function frameCount(t: ExportTiming): number {
  return Math.max(1, Math.ceil(outputDuration(t) * t.fps - 1e-9));
}

/** Output timestamp of frame i (exact; no accumulated float drift). */
export function frameTime(i: number, fps: number): number {
  return i / fps;
}

/** Song time shown at output time τ. Clamped to the range (rest before, held after). */
export function songTimeAt(t: ExportTiming, tau: number): number {
  const s = t.rangeStart + (tau - t.leadIn) * t.speed;
  return Math.max(t.rangeStart, Math.min(t.rangeEnd, s));
}

/** Output time at which a song time sounds (inverse of `songTimeAt` inside the range). */
export function outputTimeOf(t: ExportTiming, song: number): number {
  return t.leadIn + (song - t.rangeStart) / t.speed;
}

/** Whether the music is "playing" at τ (strings vibrate, the tab scrolls). */
export function isPlayingAt(t: ExportTiming, tau: number): boolean {
  return tau >= t.leadIn && tau <= outputDuration(t) - 1e-9;
}

/** Linear fade over the last `seconds` of a channel, in place. */
export function fadeOut(samples: Float32Array, sampleRate: number, seconds = FADE_SECONDS): void {
  const n = Math.min(samples.length, Math.round(seconds * sampleRate));
  const from = samples.length - n;
  for (let i = 0; i < n; i++) samples[from + i]! *= 1 - (i + 1) / n;
}

// ── codecs ───────────────────────────────────────────────────────────────────

export type VideoCodecName = "avc" | "hevc" | "vp9" | "vp8" | "av1";
export type AudioCodecName = "aac" | "opus";

/** Preference order per container (most compatible first). */
export const VIDEO_PREFERENCE: Record<Container, readonly VideoCodecName[]> = {
  mp4: ["avc", "hevc", "vp9", "av1"],
  webm: ["vp9", "vp8", "av1"],
};
export const AUDIO_PREFERENCE: Record<Container, readonly AudioCodecName[]> = {
  mp4: ["aac", "opus"],
  webm: ["opus"],
};

export interface CodecChoice {
  container: Container;
  video: VideoCodecName;
  audio: AudioCodecName;
  /** Honest notes for the UI (e.g. "Opus audio in MP4 does not play in some older players"). */
  warnings: string[];
}

/**
 * Pick codecs from what this browser can actually encode (probed at runtime). Returns null when
 * the container cannot be produced here at all.
 */
export function chooseCodecs(
  container: Container,
  canVideo: ReadonlySet<VideoCodecName>,
  canAudio: ReadonlySet<AudioCodecName>,
): CodecChoice | null {
  const video = VIDEO_PREFERENCE[container].find((c) => canVideo.has(c));
  const audio = AUDIO_PREFERENCE[container].find((c) => canAudio.has(c));
  if (!video || !audio) return null;
  const warnings: string[] = [];
  if (container === "mp4" && audio === "opus")
    warnings.push("This browser cannot encode AAC, so the MP4 uses Opus audio. Browsers and VLC play it; some older players and editors may not.");
  if (container === "mp4" && video !== "avc")
    warnings.push(`H.264 is not available here; the MP4 uses ${video.toUpperCase()}, which some players do not support.`);
  return { container, video, audio, warnings };
}

export function codecLabel(c: VideoCodecName | AudioCodecName): string {
  return { avc: "H.264", hevc: "HEVC", vp9: "VP9", vp8: "VP8", av1: "AV1", aac: "AAC", opus: "Opus" }[c];
}

/** Target video bitrate (bits/s) for the frame size and rate; generous because fretboards have fine detail. */
export function videoBitrate(width: number, height: number, fps: number): number {
  const pixelsPerSecond = width * height * fps;
  return Math.round(Math.min(20e6, Math.max(2e6, pixelsPerSecond * 0.09)));
}

// ── framing ──────────────────────────────────────────────────────────────────

/**
 * Frets to show so the clip's notes fill the frame: the highest fret played in the range plus a
 * little room, at least 5 (an open-position clip still shows a recognisable neck).
 */
export function fitFrets(notes: readonly { fret: number; start: number }[], rangeStart: number, rangeEnd: number, maxFrets: number): number {
  let hi = 0;
  for (const n of notes) if (n.start >= rangeStart - 1e-9 && n.start < rangeEnd && n.fret > hi) hi = n.fret;
  return Math.max(5, Math.min(maxFrets, hi + 2));
}

// ── tab strip ────────────────────────────────────────────────────────────────

export interface TabStripNote {
  string: number;
  fret: number;
  start: number;
  end: number;
}

/** Song seconds shown across the tab strip; the playhead sits at `playhead` (0..1) of its width. */
export interface TabWindow {
  seconds: number;
  playhead: number;
}

/** x (0..1 across the strip) of a song time, given the time under the playhead. */
export function tabX(win: TabWindow, now: number, time: number): number {
  return win.playhead + (time - now) / win.seconds;
}

/** Notes visible in the strip at `now` (binary search over notes sorted by start). */
export function visibleTabNotes<T extends TabStripNote>(sorted: readonly T[], win: TabWindow, now: number): T[] {
  const from = now - win.playhead * win.seconds;
  const to = now + (1 - win.playhead) * win.seconds;
  // Notes may be long; look back a bounded amount so the search stays cheap.
  let lo = 0;
  let hi = sorted.length;
  const back = from - 8;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]!.start < back) lo = mid + 1;
    else hi = mid;
  }
  const out: T[] = [];
  for (let i = lo; i < sorted.length && sorted[i]!.start <= to; i++) {
    const n = sorted[i]!;
    if (n.start >= from || n.end > from) out.push(n);
  }
  return out;
}
