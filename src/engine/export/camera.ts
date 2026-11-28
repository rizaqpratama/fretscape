/**
 * Camera framing for exported video. Pure vector maths so it can be tested without WebGL.
 *
 * The neck lies along +x (nut at x = 0), strings across z, the board's top face at y ≈ 0.
 * Horizontal frames show the neck left-to-right; the vertical (9:16) frame turns the camera so
 * the neck runs top-to-bottom with the nut at the top, which uses a phone screen far better.
 */
export type ExportAngle = "angled" | "top";

export interface CameraSetup {
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
  fov: number;
}

const FOV = 34;
const BOARD_WIDTH = 0.62; // across the strings, with margin (scene units)

function norm(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Distance at which a span of `size` (perpendicular to the view) fills the given field of view. */
export function fitDistance(size: number, fovDeg: number): number {
  return size / 2 / Math.tan((fovDeg * Math.PI) / 360);
}

/** Horizontal field of view for a vertical fov and an aspect ratio (w/h). */
export function horizontalFov(vfovDeg: number, aspect: number): number {
  return (2 * Math.atan(Math.tan((vfovDeg * Math.PI) / 360) * aspect) * 180) / Math.PI;
}

/**
 * Frame `visibleLength` of neck in a stage of aspect `aspect` (w/h).
 * `mirror` = −1 for left-handed (the scene is mirrored in x).
 */
export function exportCamera(visibleLength: number, aspect: number, angle: ExportAngle, mirror: 1 | -1 = 1): CameraSetup {
  const cx = visibleLength / 2;
  const vertical = aspect < 1;
  const along = visibleLength * 1.06; // neck length plus a margin
  if (vertical) {
    // Neck along the screen's vertical axis; nut at the top (up = −x).
    const fitAlong = fitDistance(along, FOV);
    const fitAcross = fitDistance(BOARD_WIDTH * 1.6, horizontalFov(FOV, aspect));
    const d = Math.max(fitAlong, fitAcross);
    const dir = norm(angle === "top" ? [0, 1, 0] : [0.42, 1, 0]);
    const target: [number, number, number] = [cx * mirror, 0, 0];
    return {
      position: [target[0] + dir[0] * d * mirror, dir[1] * d, dir[2] * d],
      target,
      up: [-mirror, 0, 0],
      fov: FOV,
    };
  }
  const hfov = horizontalFov(FOV, aspect);
  const fitAlong = fitDistance(along, hfov);
  const fitAcross = fitDistance(BOARD_WIDTH * 1.5, FOV);
  const d = Math.max(fitAlong, fitAcross);
  if (angle === "top") {
    const target: [number, number, number] = [cx * mirror, 0, 0];
    return { position: [target[0], d, 0], target, up: [0, 0, -1], fov: FOV };
  }
  // Like the studio's 3D neck view: from the player's side, above the strings.
  const dir = norm([0, 0.78, 0.63]);
  const target: [number, number, number] = [cx * mirror, 0, 0.06];
  return { position: [target[0], dir[1] * d, target[2] + dir[2] * d], target, up: [0, 1, 0], fov: FOV };
}
