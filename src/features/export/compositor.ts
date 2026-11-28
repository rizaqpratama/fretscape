import { tabX, visibleTabNotes, type FrameLayout, type Rect, type TabStripNote, type TabWindow } from "@/engine/export/plan";
import { stringColor } from "@/components/fretboard/labels";

export type BackgroundPreset = "studio" | "midnight" | "sunset" | "forest" | "solid" | "image";

export interface Background {
  preset: BackgroundPreset;
  /** For "solid". */
  color: string;
  /** For "image" (drawn to cover the frame, then dimmed so the board stays readable). */
  image: ImageBitmap | null;
  dim: number;
}

export const BACKGROUND_PRESETS: { id: BackgroundPreset; label: string; stops?: [string, string] }[] = [
  { id: "studio", label: "Studio", stops: ["#1b1d22", "#0c0d10"] },
  { id: "midnight", label: "Midnight", stops: ["#1a2140", "#07080f"] },
  { id: "sunset", label: "Sunset", stops: ["#4a2033", "#120a12"] },
  { id: "forest", label: "Forest", stops: ["#173326", "#070d0a"] },
  { id: "solid", label: "Solid colour" },
  { id: "image", label: "Image…" },
];

export interface TabOverlay {
  /** Sorted by start (song seconds). */
  notes: TabStripNote[];
  /** Bar-line times (song seconds). */
  bars: number[];
  strings: number;
  /** Open-string names, high string first (shown at the left edge). */
  names: string[];
  window: TabWindow;
}

export interface CompositorScene {
  layout: FrameLayout;
  background: Background;
  title: string;
  subtitle: string;
  brand: boolean;
  tab: TabOverlay | null;
}

const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** Draw one complete output frame. `stage` is the WebGL canvas, already rendered for this frame. */
export function drawFrame(ctx: CanvasRenderingContext2D, scene: CompositorScene, stage: CanvasImageSource, songTime: number): void {
  const { layout: L } = scene;
  drawBackground(ctx, scene.background, L.width, L.height);
  ctx.drawImage(stage, L.stage.x, L.stage.y, L.stage.w, L.stage.h);
  if (L.title && scene.title) drawTitle(ctx, L.title, scene.title, scene.subtitle, L.unit);
  if (L.tab && scene.tab) drawTab(ctx, L.tab, scene.tab, songTime, L.unit);
  if (L.brand && scene.brand) drawBrand(ctx, L.brand, L.unit);
}

function drawBackground(ctx: CanvasRenderingContext2D, bg: Background, w: number, h: number): void {
  if (bg.preset === "image" && bg.image) {
    const s = Math.max(w / bg.image.width, h / bg.image.height);
    const iw = bg.image.width * s;
    const ih = bg.image.height * s;
    ctx.drawImage(bg.image, (w - iw) / 2, (h - ih) / 2, iw, ih);
    ctx.fillStyle = `rgba(0,0,0,${bg.dim})`;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  if (bg.preset === "solid") {
    ctx.fillStyle = bg.color;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  const stops = BACKGROUND_PRESETS.find((p) => p.id === bg.preset)?.stops ?? BACKGROUND_PRESETS[0]!.stops!;
  const g = ctx.createRadialGradient(w / 2, h * 0.38, 0, w / 2, h * 0.5, Math.hypot(w, h) * 0.62);
  g.addColorStop(0, stops[0]);
  g.addColorStop(1, stops[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) s = s.slice(0, -1);
  return `${s}…`;
}

function drawTitle(ctx: CanvasRenderingContext2D, r: Rect, title: string, subtitle: string, u: number): void {
  ctx.save();
  ctx.textBaseline = "top";
  ctx.fillStyle = "#f4f5f7";
  const size = Math.round(Math.min(64 * u, r.h * 0.5));
  ctx.font = `700 ${size}px ${FONT}`;
  ctx.fillText(fitText(ctx, title, r.w), r.x, r.y);
  if (subtitle) {
    ctx.fillStyle = "rgba(230,232,236,0.72)";
    ctx.font = `500 ${Math.round(size * 0.52)}px ${FONT}`;
    ctx.fillText(fitText(ctx, subtitle, r.w), r.x, r.y + size * 1.18);
  }
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawTab(ctx: CanvasRenderingContext2D, r: Rect, tab: TabOverlay, now: number, u: number): void {
  ctx.save();
  roundRect(ctx, r.x, r.y, r.w, r.h, 14 * u);
  ctx.fillStyle = "rgba(8,9,12,0.78)";
  ctx.fill();
  ctx.clip();

  const gap = r.h / (tab.strings + 1);
  const left = r.x + 52 * u; // room for string names
  const width = r.x + r.w - left;
  const yOf = (s: number) => r.y + gap * (s + 1);
  const xOf = (t: number) => left + tabX(tab.window, now, t) * width;

  // strings + names
  ctx.lineWidth = Math.max(1, 1.4 * u);
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = `600 ${Math.round(gap * 0.5)}px ${MONO}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let s = 0; s < tab.strings; s++) {
    ctx.beginPath();
    ctx.moveTo(left, yOf(s));
    ctx.lineTo(r.x + r.w, yOf(s));
    ctx.stroke();
    ctx.fillText(tab.names[s] ?? "", r.x + 26 * u, yOf(s));
  }
  // bar lines
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  for (const b of tab.bars) {
    const x = xOf(b);
    if (x < left || x > r.x + r.w) continue;
    ctx.beginPath();
    ctx.moveTo(x, yOf(0));
    ctx.lineTo(x, yOf(tab.strings - 1));
    ctx.stroke();
  }
  // notes (clipped to the staff so they never run over the string names)
  const fontPx = Math.round(gap * 0.68);
  ctx.font = `700 ${fontPx}px ${MONO}`;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left - 4 * u, r.y, r.x + r.w - left + 4 * u, r.h);
  ctx.clip();
  for (const n of visibleTabNotes(tab.notes, tab.window, now)) {
    const x = xOf(n.start);
    if (x < left - fontPx) continue;
    const y = yOf(n.string);
    const label = String(n.fret);
    const active = n.start <= now && now < Math.max(n.end, n.start + 0.08);
    const w = ctx.measureText(label).width + fontPx * 0.45;
    roundRect(ctx, x - w / 2, y - fontPx * 0.62, w, fontPx * 1.24, fontPx * 0.3);
    ctx.fillStyle = active ? stringColor(n.string) : "#1d1f25";
    ctx.fill();
    ctx.fillStyle = active ? "#0b0c0f" : "#eef0f3";
    ctx.fillText(label, x, y + fontPx * 0.04);
  }
  ctx.restore();
  // playhead
  const px = left + tab.window.playhead * width;
  ctx.strokeStyle = "rgba(255,214,102,0.9)";
  ctx.lineWidth = Math.max(2, 3 * u);
  ctx.beginPath();
  ctx.moveTo(px, r.y + gap * 0.35);
  ctx.lineTo(px, r.y + r.h - gap * 0.35);
  ctx.stroke();
  ctx.restore();
}

function drawBrand(ctx: CanvasRenderingContext2D, r: Rect, u: number): void {
  ctx.save();
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${Math.round(24 * u)}px ${FONT}`;
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.fillText("Made with Fretscape", r.x + r.w, r.y + r.h / 2);
  ctx.restore();
}
