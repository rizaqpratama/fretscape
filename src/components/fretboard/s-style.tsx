"use client";

import { RoundedBox } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  FINISHES,
  headToScene,
  inch,
  insidePolygon,
  PICKGUARDS,
  toScene,
  type BodyFinish,
  type BodySpec,
  type PickguardColor,
  type Pt,
} from "@/engine/fretboard/body-styles";
import { DEFAULT_STRING_LAYOUT, stringOffset } from "@/engine/fretboard/geometry";

/** Height of the body's top face (the fingerboard's top is y = 0). */
export const BODY_TOP = -0.075;
/** Headstock face height and thickness (inches): flat, set just below the fingerboard. */
const HEAD_TOP = -0.06;
export const HEAD_THICKNESS = 0.55;
const CHROME = "#cfd2d7";

/** Top of the maple neck (= underside of the fingerboard); the headstock face is flush with it. */
export const NECK_TOP = -0.06;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Neck and headstock as ONE continuous surface (no seam at the nut), the way a maple neck is
 * carved from one piece. Stations run along x from the headstock tip to the body; each
 * cross-section has a flat top (flush with the fingerboard's underside / headstock face) with
 * rounded edges, and a bottom that is flat on the headstock and becomes the neck's round "C"
 * just past the nut, with a slight thickening (volute) where the two meet.
 */
export function neckAndHeadGeometry(
  scaleLength: number,
  headOutline: readonly Pt[],
  toX: number,
  neckHalfWidth: (x: number) => number,
  headDepth: number,
): THREE.BufferGeometry {
  const k = inch(scaleLength);
  // Headstock edges as functions of x: split the smoothed outline at its tip.
  const curve = new THREE.CatmullRomCurve3(
    headOutline.map((p) => {
      const q = headToScene(p, scaleLength);
      return new THREE.Vector3(q.x, q.z, 0);
    }),
    true,
    "centripetal",
  );
  const pts = curve.getPoints(600).map((v) => ({ x: v.x, z: v.y }));
  let tip = 0;
  pts.forEach((p, i) => p.x < pts[tip]!.x && (tip = i));
  const tipX = pts[tip]!.x;
  // Walk from the tip both ways round the outline until reaching the nut end: those are the two
  // edges. (Splitting by the sign of z would fail: the tip curls across the centre line.)
  const maxX = Math.max(...pts.map((p) => p.x));
  const walk = (dir: 1 | -1) => {
    const out: { x: number; z: number }[] = [];
    for (let i = 0, j = tip; i < pts.length; i++, j = (j + dir + pts.length) % pts.length) {
      out.push(pts[j]!);
      if (pts[j]!.x >= maxX - 1e-4) break;
    }
    return out;
  };
  const edgeA = walk(1);
  const edgeB = walk(-1);
  const meanZ = (e: { z: number }[]) => e.reduce((s, p) => s + p.z, 0) / e.length;
  const [bass, treble] = meanZ(edgeA) > meanZ(edgeB) ? [edgeA, edgeB] : [edgeB, edgeA];
  const edgeAt = (side: { x: number; z: number }[], x: number, fallback: number) => {
    let best = fallback;
    let bestD = Infinity;
    for (let i = 0; i + 1 < side.length; i++) {
      const a = side[i]!;
      const b = side[i + 1]!;
      if ((a.x - x) * (b.x - x) <= 0 && a.x !== b.x) {
        const z = a.z + ((b.z - a.z) * (x - a.x)) / (b.x - a.x);
        const d = Math.abs(z - fallback);
        if (d < bestD) {
          bestD = d;
          best = z;
        }
      }
    }
    return best;
  };

  const HEAD_STATIONS = 140;
  const NECK_STATIONS = 110;
  const RING = 48; // per half
  const pos: number[] = [];
  const idx: number[] = [];
  const stations: number[] = [];
  for (let i = 0; i <= HEAD_STATIONS; i++) {
    // denser near the tip so its rounded end stays smooth
    const t = i / HEAD_STATIONS;
    stations.push(tipX + 0.0005 + (0 - tipX - 0.0005) * (1 - Math.pow(1 - t, 1.6)));
  }
  for (let i = 1; i <= NECK_STATIONS; i++) stations.push((toX * i) / NECK_STATIONS);

  const nw0 = neckHalfWidth(0);
  for (const x of stations) {
    let zc: number;
    let a: number;
    let depth: number;
    let nb: number; // bottom exponent: large = flat with rounded edges, 2 = round "C"
    if (x <= 0) {
      const hi = edgeAt(bass, x, nw0);
      const lo = edgeAt(treble, x, -nw0);
      zc = (hi + lo) / 2;
      a = Math.max(0.0005, (hi - lo) / 2);
      // a slight volute just behind the nut
      const v = smoothstep(-0.9 * k, 0, x) * (1 - smoothstep(0, 0.15 * k, x));
      depth = headDepth * (1 + 0.06 * v);
      nb = 10;
    } else {
      const b = smoothstep(0, 2.0 * k, x);
      zc = 0;
      a = neckHalfWidth(x);
      const neckDepth = (0.58 + 0.1 * Math.min(1, x / (scaleLength / 2))) * k;
      depth = headDepth * 1.06 + (neckDepth - headDepth * 1.06) * b;
      nb = 10 - 8 * b;
    }
    // rounded top edges (the headstock face's edge); kept small and never wider than the station
    const e = Math.min(0.09 * k, a * 0.9, depth * 0.45);
    const NT = 12;
    // top half: θ 0 → π (right edge → over the top → left edge)
    for (let j = 0; j <= RING; j++) {
      const th = (Math.PI * j) / RING;
      const c = Math.cos(th);
      const sn = Math.sin(th);
      pos.push(x, NECK_TOP - e + e * Math.pow(sn, 2 / NT), zc + a * Math.sign(c) * Math.pow(Math.abs(c), 2 / NT));
    }
    // bottom half: θ π → 2π (left edge → under → right edge); skip duplicated end points
    for (let j = 1; j < RING; j++) {
      const th = Math.PI + (Math.PI * j) / RING;
      const c = Math.cos(th);
      const sn = Math.abs(Math.sin(th));
      pos.push(x, NECK_TOP - e - (depth - e) * Math.pow(sn, 2 / nb), zc + a * Math.sign(c) * Math.pow(Math.abs(c), 2 / nb));
    }
  }
  const per = 2 * RING; // points per station (closed ring)
  for (let i = 0; i + 1 < stations.length; i++) {
    for (let j = 0; j < per; j++) {
      const a = i * per + j;
      const b = i * per + ((j + 1) % per);
      const c = a + per;
      const d = b + per;
      idx.push(a, c, b, b, c, d); // outward-facing (normal = Δx × ring tangent)
    }
  }
  // close the tip with a fan to its centre
  const tipCentre = pos.length / 3;
  pos.push(stations[0]! - 0.0004, NECK_TOP - headDepth / 2, edgeAt(bass, stations[0]!, 0));
  for (let j = 0; j < per; j++) idx.push(tipCentre, (j + 1) % per, j);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Our own logo decal for the headstock face (dark ink, transparent background). */
function logoTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "rgba(24,16,10,0.92)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = 'italic 700 150px Georgia, "Times New Roman", serif';
  ctx.fillText("Fretscape", 512, 132);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Smooth closed shape through the control points (Catmull-Rom), in scene x/z. */
function smoothShape(points: readonly Pt[], map: (p: Pt) => { x: number; z: number }, segments = 240): THREE.Shape {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => {
      const s = map(p);
      return new THREE.Vector3(s.x, s.z, 0);
    }),
    true,
    "centripetal",
  );
  return new THREE.Shape(curve.getPoints(segments).map((v) => new THREE.Vector2(v.x, v.y)));
}

/** Extrude a scene-x/z shape downward from y = 0 (shape y → world z). */
function slab(shape: THREE.Shape, depth: number, bevel = 0): THREE.ExtrudeGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, depth - 2 * bevel),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 8,
  });
  g.rotateX(Math.PI / 2);
  g.translate(0, -bevel, 0);
  return g;
}

/**
 * Smooth-shade a bevelled slab: weld the vertices and average normals so the rounded edge reads
 * as a curve (ExtrudeGeometry is faceted), but keep the flat top and bottom faces exactly flat,
 * and project UVs from above (shape coordinates) so a finish texture wraps over the edge.
 */
function smoothSlab(g: THREE.BufferGeometry, top: number, bottom: number): THREE.BufferGeometry {
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  const m = mergeVertices(g, 1e-6);
  g.dispose();
  m.computeVertexNormals();
  const pos = m.getAttribute("position");
  const nor = m.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (Math.abs(y - top) < 1e-5) nor.setXYZ(i, 0, 1, 0);
    else if (Math.abs(y - bottom) < 1e-5) nor.setXYZ(i, 0, -1, 0);
    uv[2 * i] = pos.getX(i);
    uv[2 * i + 1] = pos.getZ(i);
  }
  m.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return m;
}

function bbox(shape: THREE.Shape) {
  const pts = shape.getPoints();
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** Sunburst: amber centre over the lower bout, darkening to the edges (an original gradient). */
function sunburstTexture(shape: THREE.Shape, centerX: number, finish: { base: string; center?: string }): THREE.CanvasTexture {
  const b = bbox(shape);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const N = 512;
  const c = document.createElement("canvas");
  c.width = N;
  c.height = N;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = finish.base;
  ctx.fillRect(0, 0, N, N);
  const cx = ((centerX - b.minX) / w) * N;
  const cy = (1 - (0 - b.minY) / h) * N;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, w / h); // elliptical: the body is longer than wide
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, N * 0.62);
  g.addColorStop(0, finish.center ?? "#e3a33c");
  g.addColorStop(0.42, "#c4651f");
  g.addColorStop(0.68, "#6a2310");
  g.addColorStop(0.86, finish.base);
  g.addColorStop(1, finish.base);
  ctx.fillStyle = g;
  ctx.fillRect(-N * 2, -N * 2, N * 4, N * 4);
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // ExtrudeGeometry's cap UVs are the shape's own coordinates; map the bounding box to 0..1.
  tex.repeat.set(1 / w, 1 / h);
  tex.offset.set(-b.minX / w, -b.minY / h);
  return tex;
}

/**
 * A neutral studio environment for reflections (procedural, no image download): glossy
 * finishes, chrome hardware and fret wire pick up highlights instead of looking flat.
 */
export function StudioEnvironment({ intensity = 0.28 }: { intensity?: number }) {
  const get = useThree((s) => s.get);
  useEffect(() => {
    const { gl, scene } = get();
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = intensity;
    // Tilt the room so its ceiling panels catch the body at an angle instead of mirroring
    // straight into a top-down camera.
    scene.environmentRotation.set(0.85, 0.4, 0);
    return () => {
      scene.environment = null;
      env.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [get, intensity]);
  return null;
}

export interface SStyleProps {
  spec: BodySpec;
  scaleLength: number;
  stringCount: number;
  finish: BodyFinish;
  pickguard: PickguardColor;
}

/** Body, pickguard, electronics, bridge and headstock of an S-style electric. */
export function SStyleGuitar({ spec, scaleLength: L, stringCount, finish, pickguard }: SStyleProps) {
  const k = inch(L);
  const fin = FINISHES[finish];
  const guardColor = PICKGUARDS[pickguard].color;
  const hardware = pickguard === "black" ? "#16171a" : "#efeee8";

  const parts = useMemo(() => {
    const bodyShape = smoothShape(spec.outline, (p) => toScene(p, L));
    const body = smoothSlab(slab(bodyShape, spec.thickness * k, spec.edgeRadius * k), 0, -spec.thickness * k);
    const guard = slab(smoothShape(spec.pickguard, (p) => toScene(p, L), 200), 0.09 * k);
    const logo = logoTexture();
    const map = fin.center ? sunburstTexture(bodyShape, toScene({ u: 1.2, v: 0 }, L).x, fin) : null;
    const jackPlate = spec.jackPlate ? slab(smoothShape(spec.jackPlate, (p) => toScene(p, L), 80), 0.03 * k) : null;
    return { body, guard, map, jackPlate, logo };
  }, [spec, L, k, fin]);

  useEffect(
    () => () => {
      parts.body.dispose();
      parts.guard.dispose();
      parts.map?.dispose();
      parts.jackPlate?.dispose();
      parts.logo.dispose();
    },
    [parts],
  );

  // Strings across each pickup / saddle line (aligned with the animated strings).
  const across = (x: number) => Array.from({ length: stringCount }, (_, i) => stringOffset(i, stringCount, x, L));
  const headStyle = spec.headstockStyle ?? "inline";
  const tuners = useMemo(() => {
    const n = stringCount;
    if (headStyle === "3+3" || headStyle === "slotted") {
      // Three per side: low half on bass (+v), high half on treble (-v).
      const half = Math.ceil(n / 2);
      const uPos = headStyle === "slotted" ? [-2.0, -3.5, -5.0] : [-1.8, -3.5, -5.2];
      const vOff = headStyle === "slotted" ? 0.6 : 1.08;
      return Array.from({ length: n }, (_, j) => {
        const bass = j < half;
        const idx = bass ? j : n - 1 - j;
        const u = uPos[Math.min(idx, uPos.length - 1)]!;
        const v = bass ? vOff : -vOff;
        const p = headToScene({ u, v }, L);
        return { ...p, string: n - 1 - j, side: bass ? 1 : -1 };
      });
    }
    // Low string on the post nearest the nut, as on in-line headstocks.
    const step = Math.min(1.0, 5.4 / Math.max(1, n - 1));
    return Array.from({ length: n }, (_, j) => {
      const p = headToScene({ u: -1.45 - j * step, v: spec.tuners[0]?.v ?? 0.75 }, L);
      return { ...p, string: n - 1 - j, side: 1 };
    });
  }, [stringCount, L, spec, headStyle]);

  const bridge = spec.bridge;
  const bridgeFront = toScene({ u: bridge.front, v: 0 }, L).x;
  const bridgeBack = toScene({ u: bridge.back, v: 0 }, L).x;
  const guardTop = BODY_TOP + 0.09 * k;

  return (
    <group>
      {/* body */}
      <mesh geometry={parts.body} position={[0, BODY_TOP, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial
          color={spec.soundhole ? (finish === "sunburst" ? "#e5c185" : fin.base) : parts.map ? "#ffffff" : fin.base}
          map={spec.soundhole ? null : parts.map}
          roughness={spec.soundhole ? 0.48 : fin.metallic ? 0.32 : 0.42}
          metalness={spec.soundhole ? 0 : fin.metallic ? 0.55 : 0}
          clearcoat={spec.soundhole ? 0.45 : 0.7}
          clearcoatRoughness={0.14}
        />
      </mesh>
      {/* acoustic soundhole + rosette */}
      {spec.soundhole &&
        (() => {
          const c = toScene(spec.soundhole, L);
          const r = spec.soundhole.radius * k;
          return (
            <group position={[c.x, BODY_TOP + 0.003, c.z]} rotation={[-Math.PI / 2, 0, 0]}>
              <mesh>
                <circleGeometry args={[r, 48]} />
                <meshStandardMaterial color="#120d0a" roughness={0.95} />
              </mesh>
              <mesh position={[0, 0, 0.001]}>
                <ringGeometry args={[r * 1.04, r * 1.12, 48]} />
                <meshStandardMaterial color="#e8dec6" roughness={0.5} />
              </mesh>
              <mesh position={[0, 0, 0.001]}>
                <ringGeometry args={[r * 1.14, r * 1.18, 48]} />
                <meshStandardMaterial color="#2a1c14" roughness={0.6} />
              </mesh>
            </group>
          );
        })()}
      {/* pickguard */}
      <mesh geometry={parts.guard} position={[0, guardTop, 0]}>
        <meshPhysicalMaterial
          color={spec.soundhole && pickguard === "white" ? "#3b1c12" : guardColor}
          roughness={0.35}
          clearcoat={0.6}
          clearcoatRoughness={0.2}
        />
      </mesh>
      {/* single-coil pickups with a pole piece under each string */}
      {spec.pickups.map((p, idx) => {
        const c = toScene(p, L);
        return (
          <group key={idx} position={[c.x, guardTop, c.z]} rotation={[0, (-p.angle * Math.PI) / 180, 0]}>
            <RoundedBox args={[p.width * k, 0.16 * k, p.length * k]} radius={0.06 * k} smoothness={3} position={[0, 0.08 * k, 0]}>
              <meshStandardMaterial color={hardware} roughness={0.45} />
            </RoundedBox>
            {across(c.x).map((z, i) => (
              <mesh key={i} position={[0, 0.165 * k, z]}>
                <cylinderGeometry args={[0.09 * k, 0.09 * k, 0.02 * k, 12]} />
                <meshStandardMaterial color="#c5c9cf" metalness={0.9} roughness={0.25} />
              </mesh>
            ))}
          </group>
        );
      })}
      {/* bridge plate and saddles */}
      {spec.soundhole ? (
        <group>
          <mesh position={[(bridgeFront + bridgeBack) / 2, BODY_TOP + 0.08 * k, 0]}>
            <boxGeometry args={[bridgeBack - bridgeFront, 0.16 * k, bridge.halfWidth * 2 * k]} />
            <meshStandardMaterial color="#382216" roughness={0.7} />
          </mesh>
          <mesh position={[L, BODY_TOP + 0.18 * k, 0]}>
            <boxGeometry args={[0.12 * k, 0.12 * k, (DEFAULT_STRING_LAYOUT.bridgeSpread + 0.14)]} />
            <meshStandardMaterial color="#efe8d5" roughness={0.35} />
          </mesh>
          {across(L).map((z, i) => (
            <mesh key={`pin${i}`} position={[L + 0.45 * k, BODY_TOP + 0.17 * k, z]}>
              <cylinderGeometry args={[0.07 * k, 0.07 * k, 0.06 * k, 12]} />
              <meshStandardMaterial color="#efe8d5" roughness={0.35} />
            </mesh>
          ))}
        </group>
      ) : (
        <>
          <mesh position={[(bridgeFront + bridgeBack) / 2, BODY_TOP + 0.03 * k, 0]}>
            <boxGeometry args={[bridgeBack - bridgeFront, 0.06 * k, bridge.halfWidth * 2 * k]} />
            <meshStandardMaterial color="#c9ccd1" metalness={0.95} roughness={0.2} />
          </mesh>
          {across(L).map((z, i) => (
            <mesh key={`s${i}`} position={[L + 0.12 * k, (BODY_TOP + 0.058) / 2, z]}>
              <boxGeometry args={[0.55 * k, 0.058 - BODY_TOP, Math.max(0.012, (bridge.halfWidth * 2 * k) / Math.max(6, stringCount) - 0.006)]} />
              <meshStandardMaterial color="#d3d6db" metalness={0.95} roughness={0.18} />
            </mesh>
          ))}
        </>
      )}
      {/* knobs, selector, jack */}
      {spec.knobs.map((kp, i) => {
        const c = toScene(kp, L);
        return (
          <mesh key={`k${i}`} position={[c.x, guardTop + 0.3 * k, c.z]}>
            <cylinderGeometry args={[0.4 * k, 0.47 * k, 0.6 * k, 28]} />
            <meshStandardMaterial color={hardware} roughness={0.4} />
          </mesh>
        );
      })}
      {spec.selector &&
        (() => {
          const c = toScene(spec.selector, L);
          return (
            <mesh position={[c.x, guardTop + 0.18 * k, c.z]} rotation={[0, (spec.selector.angle * Math.PI) / 180, 0]}>
              <boxGeometry args={[0.18 * k, 0.36 * k, 0.5 * k]} />
              <meshStandardMaterial color={hardware} roughness={0.4} />
            </mesh>
          );
        })()}
      {/* jack: an angled chrome plate (when the style has one) with the socket at its centre */}
      {parts.jackPlate && (
        <mesh geometry={parts.jackPlate} position={[0, BODY_TOP + 0.03 * k, 0]}>
          <meshStandardMaterial color="#c9ccd1" metalness={0.95} roughness={0.2} />
        </mesh>
      )}
      {spec.jack &&
        (() => {
          const c = toScene(spec.jack, L);
        return (
          <group position={[c.x, BODY_TOP + 0.03 * k, c.z]}>
            <mesh position={[0, 0.02 * k, 0]}>
              <cylinderGeometry args={[0.26 * k, 0.26 * k, 0.04 * k, 24]} />
              <meshStandardMaterial color="#a9adb3" metalness={0.95} roughness={0.25} />
            </mesh>
            <mesh position={[0, 0.045 * k, 0]}>
              <cylinderGeometry args={[0.15 * k, 0.15 * k, 0.02 * k, 20]} />
              <meshStandardMaterial color="#050506" />
            </mesh>
          </group>
        );
      })()}
      {/* screws: on the pickguard, else on the body or the bridge plate */}
      {(spec.screws ?? []).map((sp, i) => {
        const c = toScene(sp, L);
        const onGuard = insidePolygon(sp, spec.pickguard);
        const onBridge = sp.u >= bridge.front && sp.u <= bridge.back && Math.abs(sp.v) <= bridge.halfWidth;
        const y = onBridge ? BODY_TOP + 0.06 * k : onGuard ? guardTop : BODY_TOP + (insidePolygon(sp, spec.jackPlate ?? []) ? 0.03 * k : 0);
        return (
          <mesh key={`sc${i}`} position={[c.x, y + 0.012 * k, c.z]}>
            <sphereGeometry args={[0.1 * k, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color="#d3d6db" metalness={0.95} roughness={0.25} />
          </mesh>
        );
      })}
      {/* strap buttons on the horn tip and the tail (on the body's edge) */}
      {(spec.strapButtons ?? []).map((sp, i) => {
        const c = toScene(sp, L);
        const out = i === 0 ? -1 : 1; // horn button points toward the neck, tail button away
        return (
          <mesh key={`sb${i}`} position={[c.x + out * 0.2 * k, BODY_TOP - (spec.thickness * k) / 2, c.z]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.2 * k, 0.14 * k, 0.45 * k, 16]} />
            <meshStandardMaterial color="#d3d6db" metalness={0.95} roughness={0.2} />
          </mesh>
        );
      })}
      {/* headstock: maple face, logo decal, tuners, string tree, strings from the nut to the posts */}
      {(() => {
        const c = headToScene({ u: -4.1, v: -0.2 }, L);
        return (
          <mesh position={[c.x, HEAD_TOP + 0.0015, c.z]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[2.4 * k, 0.6 * k]} />
            <meshStandardMaterial map={parts.logo} transparent depthWrite={false} roughness={0.5} />
          </mesh>
        );
      })()}
      {/* slotted headstock channels + brass side plates (three per side) */}
      {headStyle === "slotted" && (
        <group>
          {[0.6, -0.6].map((vSlot) => {
            const c = headToScene({ u: -3.5, v: vSlot }, L);
            const side = vSlot > 0 ? 1 : -1;
            const plateZ = headToScene({ u: 0, v: side * 1.48 }, L).z;
            return (
              <group key={`slot-${vSlot}`}>
                {/* dark recessed slot cutout */}
                <mesh position={[c.x, HEAD_TOP + 0.002, c.z]}>
                  <boxGeometry args={[4.3 * k, 0.015, 0.56 * k]} />
                  <meshStandardMaterial color="#120d0a" roughness={0.95} />
                </mesh>
                {/* side mounting plate */}
                <mesh position={[c.x, HEAD_TOP - (HEAD_THICKNESS * k) / 2, plateZ]}>
                  <boxGeometry args={[4.5 * k, 0.36 * k, 0.06 * k]} />
                  <meshStandardMaterial color="#c9a85c" metalness={0.85} roughness={0.28} />
                </mesh>
              </group>
            );
          })}
        </group>
      )}
      {tuners.map((t, i) => {
        const postTop = HEAD_TOP + 0.5 * k;
        const back = HEAD_TOP - HEAD_THICKNESS * k;
        const shaftY = headStyle === "slotted" ? HEAD_TOP - (HEAD_THICKNESS * k) / 2 : back - 0.12 * k;
        const nutZ = stringOffset(t.string, stringCount, 0, L);
        const from = new THREE.Vector3(-0.02, 0.03, nutZ);
        const to = new THREE.Vector3(t.x, headStyle === "slotted" ? HEAD_TOP + 0.02 * k : postTop - 0.12 * k, t.z);
        const mid = from.clone().add(to).multiplyScalar(0.5);
        const len = from.distanceTo(to);
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
        const edgeV = headStyle === "inline" ? 1.27 + 0.12 : 1.52 + 0.12;
        const keyZ = headToScene({ u: 0, v: t.side * edgeV }, L).z;
        const shaftLen = Math.abs(keyZ - t.z);
        return (
          <group key={`t${i}`}>
            {headStyle === "slotted" ? (
              <>
                {/* horizontal cream capstan roller across the slot */}
                <mesh position={[t.x, HEAD_TOP - 0.04 * k, t.z]} rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.14 * k, 0.14 * k, 0.58 * k, 18]} />
                  <meshStandardMaterial color="#f0e8d4" roughness={0.35} />
                </mesh>
                {/* side-mounted shaft + cream oval tuning key */}
                <mesh position={[t.x, shaftY, (t.z + keyZ) / 2]} rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.055 * k, 0.055 * k, shaftLen, 10]} />
                  <meshStandardMaterial color="#c9a85c" metalness={0.85} roughness={0.25} />
                </mesh>
                <mesh position={[t.x, shaftY, keyZ + t.side * 0.28 * k]} scale={[0.12 * k, 0.28 * k, 0.34 * k]}>
                  <sphereGeometry args={[1, 24, 16]} />
                  <meshStandardMaterial color="#f0e8d4" roughness={0.3} />
                </mesh>
              </>
            ) : (
              <>
                {/* bushing + post on the face */}
                <mesh position={[t.x, HEAD_TOP + 0.03 * k, t.z]}>
                  <cylinderGeometry args={[0.2 * k, 0.2 * k, 0.06 * k, 24]} />
                  <meshStandardMaterial color={CHROME} metalness={0.95} roughness={0.18} />
                </mesh>
                <mesh position={[t.x, HEAD_TOP + 0.25 * k, t.z]}>
                  <cylinderGeometry args={[0.11 * k, 0.12 * k, 0.5 * k, 16]} />
                  <meshStandardMaterial color={CHROME} metalness={0.95} roughness={0.18} />
                </mesh>
                {/* gear housing on the back, shaft and oval key out of the tuner's side edge */}
                <RoundedBox args={[0.5 * k, 0.3 * k, 0.6 * k]} radius={0.07 * k} smoothness={3} position={[t.x, back - 0.12 * k, t.z + t.side * 0.2 * k]}>
                  <meshStandardMaterial color={CHROME} metalness={0.95} roughness={0.2} />
                </RoundedBox>
                <mesh position={[t.x, shaftY, (t.z + keyZ) / 2 + t.side * 0.1 * k]} rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.05 * k, 0.05 * k, shaftLen, 10]} />
                  <meshStandardMaterial color={CHROME} metalness={0.95} roughness={0.2} />
                </mesh>
                <mesh position={[t.x, shaftY, keyZ + t.side * 0.3 * k]} scale={[0.1 * k, 0.26 * k, 0.32 * k]}>
                  <sphereGeometry args={[1, 24, 16]} />
                  <meshStandardMaterial color={CHROME} metalness={0.95} roughness={0.16} />
                </mesh>
              </>
            )}
            {/* the string from the nut to its post / capstan */}
            <mesh position={mid} quaternion={q}>
              <cylinderGeometry args={[0.0035, 0.0035, len, 6]} />
              <meshStandardMaterial color={t.string < 2 ? "#cfd3d8" : "#c8a96a"} metalness={0.9} roughness={0.3} />
            </mesh>
          </group>
        );
      })}
      {headStyle === "inline" &&
        (() => {
        // String tree holding down the two highest strings between the nut and their posts.
        const hi = tuners.filter((t) => t.string <= 1);
        if (hi.length === 0) return null;
        const at = headToScene({ u: -2.3, v: 0 }, L).x;
        const zs = hi.map((t) => {
          const z0 = stringOffset(t.string, stringCount, 0, L);
          return z0 + ((t.z - z0) * (at - -0.02)) / (t.x - -0.02);
        });
        const z = zs.reduce((a, b) => a + b, 0) / zs.length;
        const w = Math.max(0.12 * k, Math.abs(zs[0]! - zs[zs.length - 1]!) + 0.12 * k);
        return (
          <group position={[at, HEAD_TOP, z]}>
            <mesh position={[0, 0.12 * k, 0]}>
              <cylinderGeometry args={[0.07 * k, 0.07 * k, 0.24 * k, 12]} />
              <meshStandardMaterial color={CHROME} metalness={0.95} roughness={0.2} />
            </mesh>
            <RoundedBox args={[0.22 * k, 0.06 * k, w]} radius={0.025 * k} smoothness={2} position={[0, 0.27 * k, 0]}>
              <meshStandardMaterial color={CHROME} metalness={0.95} roughness={0.2} />
            </RoundedBox>
          </group>
        );
      })()}
    </group>
  );
}
