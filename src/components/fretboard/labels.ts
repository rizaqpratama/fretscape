import * as THREE from "three";

/**
 * Canvas-generated label textures (no runtime font downloads), cached by text+style.
 */
const cache = new Map<string, THREE.CanvasTexture>();

export function labelTexture(text: string, color = "#ffffff", bg: string | null = null): THREE.CanvasTexture {
  const key = `${text}|${color}|${bg ?? ""}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 64);
  if (bg) {
    ctx.fillStyle = bg;
    const w = Math.min(124, 26 + text.length * 20);
    roundRect(ctx, 64 - w / 2, 6, w, 52, 18);
    ctx.fill();
  }
  ctx.font = `700 ${text.length > 3 ? 30 : 40}px ui-sans-serif, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (!bg) {
    ctx.lineWidth = 8;
    ctx.strokeStyle = "rgba(0,0,0,0.85)";
    ctx.strokeText(text, 64, 34);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, 64, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** String colours, index 0 = high e. Mirrors the CSS variables in globals.css. */
export const STRING_COLORS = ["#ff6b6b", "#ffb347", "#ffe066", "#6bdc8b", "#5ec8ff", "#b18cff", "#ff8fd1", "#9aa5b1"];

export function stringColor(i: number): string {
  return STRING_COLORS[i % STRING_COLORS.length]!;
}
