"use client";

import { useMemo } from "react";
import * as THREE from "three";
import {
  DEFAULT_STRING_LAYOUT,
  fretDistance,
  inlayFrets,
  stringOffset,
} from "@/engine/fretboard/geometry";
import {
  bodySpec,
  FINGERBOARDS,
  inch,
  type BodyFinish,
  type FingerboardWood,
  type GuitarStyle,
  type PickguardColor,
} from "@/engine/fretboard/body-styles";
import { labelTexture } from "./labels";
import { HEAD_THICKNESS, NECK_TOP, neckAndHeadGeometry, SStyleGuitar, StudioEnvironment } from "./s-style";

export const BOARD_MARGIN = 0.05;

export interface NeckProps {
  scaleLength: number;
  visibleFrets: number;
  stringCount: number;
  capo: number;
  /** Body style; "classic" is the original simple body. */
  style?: GuitarStyle;
  finish?: BodyFinish;
  pickguard?: PickguardColor;
  fingerboard?: FingerboardWood;
  neckFrets?: 22 | 24;
}

/** Half-width of the fingerboard at distance x from the nut. */
export function boardHalfWidth(x: number, scaleLength: number): number {
  const spread = stringOffset(1, 2, x, scaleLength) - stringOffset(0, 2, x, scaleLength);
  return spread / 2 + BOARD_MARGIN;
}

function taperedSlab(x0: number, x1: number, hw0: number, hw1: number, depth: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(x0, -hw0);
  shape.lineTo(x1, -hw1);
  shape.lineTo(x1, hw1);
  shape.lineTo(x0, hw0);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  // Shape plane XY → world XZ, extrusion goes downward from y=0.
  g.rotateX(Math.PI / 2);
  return g;
}

/** Procedural guitar neck: fingerboard, frets, nut, inlays, headstock, body, bridge, capo. */
export function Neck({
  scaleLength: L,
  visibleFrets: requestedFrets,
  stringCount,
  capo,
  style = "classic",
  finish = "sunburst",
  pickguard = "white",
  fingerboard = "rosewood",
  neckFrets,
}: NeckProps) {
  const spec = bodySpec(style);
  const boardStyle = FINGERBOARDS[fingerboard] ?? FINGERBOARDS.rosewood;
  // A real body fixes the neck: it always has all its frets (22 or 24), and the board ends just past the last.
  const visibleFrets = spec ? (neckFrets ?? spec.frets) : requestedFrets;
  const boardEnd = spec ? fretDistance(L, visibleFrets) + 0.3 * inch(L) : fretDistance(L, visibleFrets) + 0.22;

  const geo = useMemo(() => {
    const hw = (x: number) => boardHalfWidth(x, L);
    const board = taperedSlab(-0.02, boardEnd, hw(0), hw(boardEnd), 0.06);
    let neckBack: THREE.BufferGeometry;
    if (spec) {
      // Rounded neck that flows into the headstock (starts inside it, ends inside the body).
      neckBack = neckAndHeadGeometry(L, spec.headstock, boardEnd, hw, HEAD_THICKNESS * inch(L));
    } else {
      neckBack = taperedSlab(-0.02, boardEnd, hw(0) - 0.01, hw(boardEnd) - 0.01, 0.16);
      neckBack.translate(0, -0.06, 0);
    }
    const head = taperedSlab(-1.25, -0.02, hw(0) + 0.1, hw(0), 0.07);
    const body = new THREE.ExtrudeGeometry(bodyShape(boardEnd - 0.55, L), {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 3,
      curveSegments: 24,
    });
    body.rotateX(Math.PI / 2);
    return { board, neckBack, head, body };
  }, [L, boardEnd, spec]);

  const frets = useMemo(
    () =>
      Array.from({ length: visibleFrets }, (_, i) => {
        const x = fretDistance(L, i + 1);
        return { x, width: boardHalfWidth(x, L) * 2 };
      }),
    [L, visibleFrets],
  );

  const inlays = useMemo(
    () =>
      inlayFrets(visibleFrets).map(({ fret, double }) => ({
        fret,
        double,
        x: (fretDistance(L, fret - 1) + fretDistance(L, fret)) / 2,
      })),
    [L, visibleFrets],
  );

  const capoX = capo > 0 ? fretDistance(L, capo) - (fretDistance(L, capo) - fretDistance(L, capo - 1)) * 0.3 : 0;
  const bridgeHalf = DEFAULT_STRING_LAYOUT.bridgeSpread / 2 + 0.06;

  return (
    <group>
      {/* fingerboard (rosewood or maple) */}
      <mesh geometry={geo.board} receiveShadow>
        {boardStyle.glossy ? (
          <meshPhysicalMaterial color={boardStyle.color} roughness={0.35} clearcoat={0.85} clearcoatRoughness={0.12} />
        ) : (
          <meshStandardMaterial color={boardStyle.color} roughness={0.85} />
        )}
      </mesh>
      <mesh geometry={geo.neckBack}>
        {spec ? (
          <meshPhysicalMaterial color="#d8a967" roughness={0.42} clearcoat={0.9} clearcoatRoughness={0.1} />
        ) : (
          <meshStandardMaterial color="#6b4423" roughness={0.6} />
        )}
      </mesh>
      {spec && (
        <>
          <StudioEnvironment />
          <SStyleGuitar spec={spec} scaleLength={L} stringCount={stringCount} finish={finish} pickguard={pickguard} />
        </>
      )}
      {!spec && (
      <>
      <mesh geometry={geo.head} position={[0, -0.01, 0]}>
        <meshStandardMaterial color="#1c1410" roughness={0.5} />
      </mesh>
      {/* body */}
      <mesh geometry={geo.body} position={[0, -0.06, 0]}>
        <meshStandardMaterial color="#181b22" roughness={0.45} metalness={0.15} />
      </mesh>
      {/* pickups */}
      {[L * 0.8, L * 0.93].map((x) => (
        <mesh key={x} position={[x, -0.02, 0]}>
          <boxGeometry args={[0.18, 0.06, DEFAULT_STRING_LAYOUT.bridgeSpread + 0.12]} />
          <meshStandardMaterial color="#0b0c0e" roughness={0.4} />
        </mesh>
      ))}
      {/* bridge */}
      <mesh position={[L + 0.04, 0.0, 0]}>
        <boxGeometry args={[0.14, 0.08, bridgeHalf * 2]} />
        <meshStandardMaterial color="#9aa0a8" metalness={0.8} roughness={0.3} />
      </mesh>
      </>
      )}
      {/* nut (on a real neck it stands on the headstock face, in front of the fingerboard) */}
      <mesh position={[-0.01, spec ? (0.05 + NECK_TOP) / 2 : 0.025, 0]}>
        <boxGeometry args={[0.03, spec ? 0.05 - NECK_TOP : 0.05, boardHalfWidth(0, L) * 2]} />
        <meshStandardMaterial color="#e9e2cf" roughness={0.4} />
      </mesh>
      {/* frets */}
      {frets.map((f, i) => (
        <mesh key={i} position={[f.x, 0.008, 0]}>
          <boxGeometry args={[0.018, 0.016, f.width]} />
          <meshStandardMaterial color="#c9ccd1" metalness={0.9} roughness={0.25} />
        </mesh>
      ))}
      {/* inlays */}
      {inlays.map((inl) =>
        (inl.double ? [-0.09, 0.09] : [0]).map((z) => (
          <mesh key={`${inl.fret}-${z}`} position={[inl.x, 0.001, z]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.032, 24]} />
            <meshStandardMaterial color={boardStyle.inlay} roughness={0.3} />
          </mesh>
        )),
      )}
      {/* fret numbers along the near edge */}
      {inlays.map((inl) => (
        <sprite
          key={`n${inl.fret}`}
          position={[inl.x, 0.01, boardHalfWidth(inl.x, L) + 0.09]}
          scale={[0.16, 0.08, 1]}
        >
          <spriteMaterial map={labelTexture(String(inl.fret), "#8c9099")} transparent depthWrite={false} />
        </sprite>
      ))}
      {/* capo */}
      {capo > 0 && (
        <mesh position={[capoX, 0.075, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <capsuleGeometry args={[0.035, boardHalfWidth(capoX, L) * 2 + 0.06, 4, 12]} />
          <meshStandardMaterial color="#2b2f36" roughness={0.5} metalness={0.3} />
        </mesh>
      )}
      {/* tuning pegs (decorative) */}
      {!spec && Array.from({ length: stringCount }, (_, i) => (
        <mesh key={`peg${i}`} position={[-0.25 - i * 0.16, 0.03, (i % 2 === 0 ? -1 : 1) * 0.26]}>
          <cylinderGeometry args={[0.035, 0.035, 0.06, 16]} />
          <meshStandardMaterial color="#b9bec6" metalness={0.85} roughness={0.25} />
        </mesh>
      ))}
    </group>
  );
}

function bodyShape(x0: number, L: number): THREE.Shape {
  // Clean, minimalist symmetrical double-cutaway outline with a sculpted waist and rounded lower bout.
  const s = new THREE.Shape();
  const x1 = L + 1.55;
  const waistX = (x0 + x1) * 0.46;
  const boutX = L + 0.55;
  s.moveTo(x0, -0.45);
  // Treble cutaway horn → waist → treble lower bout
  s.bezierCurveTo(x0 - 0.55, -0.7, x0 - 0.75, -1.25, x0 - 0.2, -1.38);
  s.bezierCurveTo(x0 + 0.35, -1.48, waistX - 0.45, -1.08, waistX, -1.08);
  s.bezierCurveTo(waistX + 0.55, -1.08, boutX - 0.55, -1.72, boutX, -1.72);
  // Lower bout around tail
  s.bezierCurveTo(boutX + 0.75, -1.72, x1 + 0.12, -1.0, x1 + 0.12, 0);
  s.bezierCurveTo(x1 + 0.12, 1.0, boutX + 0.75, 1.72, boutX, 1.72);
  // Bass lower bout → waist → bass cutaway horn
  s.bezierCurveTo(boutX - 0.55, 1.72, waistX + 0.55, 1.08, waistX, 1.08);
  s.bezierCurveTo(waistX - 0.45, 1.08, x0 + 0.35, 1.48, x0 - 0.2, 1.38);
  s.bezierCurveTo(x0 - 0.75, 1.25, x0 - 0.55, 0.7, x0, 0.45);
  s.closePath();
  return s;
}
