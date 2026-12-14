"use client";

import { PerspectiveCamera } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { LiveLayer, type FrameSource } from "@/components/fretboard/live-layer";
import { Neck } from "@/components/fretboard/neck";
import { DEFAULT_SCALE_LENGTH, fretDistance } from "@/engine/fretboard/geometry";
import { exportCamera, type ExportAngle } from "@/engine/export/camera";
import type { BodyFinish, FingerboardWood, GuitarStyle, PickguardColor } from "@/engine/fretboard/body-styles";
import type { Track } from "@/engine/music/schema";
import type { LabelMode } from "@/stores/project-store";

const L = DEFAULT_SCALE_LENGTH;

export interface StageRenderer {
  canvas: HTMLCanvasElement;
  /** Run one frame (LiveLayer reads the frame source) and draw it into `canvas`, synchronously. */
  render(clockSeconds: number): void;
}

export interface ExportStageProps {
  width: number;
  height: number;
  track: Track;
  visibleFrets: number;
  leftHanded: boolean;
  labelMode: LabelMode;
  angle: ExportAngle;
  guitar: GuitarStyle;
  finish: BodyFinish;
  pickguard: PickguardColor;
  fingerboard?: FingerboardWood;
  neckFrets?: 22 | 24;
  source: FrameSource;
  onReady: (r: StageRenderer | null) => void;
}

function Driver({ onReady }: { onReady: ExportStageProps["onReady"] }) {
  const get = useThree((s) => s.get);
  // Re-announce after every resize so the caller re-renders its preview at the new size.
  const w = useThree((s) => s.size.width);
  const h = useThree((s) => s.size.height);
  useEffect(() => {
    if (w <= 0 || h <= 0) return;
    const { gl, advance } = get();
    onReady({
      canvas: gl.domElement,
      render: (clock) => advance(clock * 1000, true),
    });
    return () => onReady(null);
  }, [get, w, h, onReady]);
  return null;
}

function CameraSetter({ visibleLength, aspect, angle, mirror }: { visibleLength: number; aspect: number; angle: ExportAngle; mirror: 1 | -1 }) {
  const get = useThree((s) => s.get);
  const cam = useMemo(() => exportCamera(visibleLength, aspect, angle, mirror), [visibleLength, aspect, angle, mirror]);
  useEffect(() => {
    const { camera } = get();
    camera.position.set(...cam.position);
    camera.up.set(...cam.up);
    camera.lookAt(...cam.target);
    camera.updateProjectionMatrix();
  }, [get, cam]);
  return null;
}

/**
 * The fretboard as an off-screen render target for video export: fixed pixel size, dpr 1,
 * `frameloop="never"` (frames are rendered only when the exporter asks, at exact times), a
 * transparent clear so the export's background shows through.
 */
export function ExportStage(props: ExportStageProps) {
  const { width, height, track } = props;
  const visibleFrets = Math.max(5, Math.min(props.visibleFrets, track.fretCount));
  const visibleLength = fretDistance(L, visibleFrets);
  const mirror = props.leftHanded ? -1 : 1;
  const aspect = width / height;
  const cam = exportCamera(visibleLength, aspect, props.angle, mirror);
  // Portalled to <body>: inside the (transformed) dialog, `position: fixed` would not be fixed.
  return createPortal(
    <div
      aria-hidden
      data-testid="export-stage"
      style={{ position: "fixed", left: 0, top: 0, width, height, opacity: 0, pointerEvents: "none", zIndex: -1 }}
    >
      <Canvas
        frameloop="never"
        dpr={1}
        gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true }}
        onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
        style={{ width, height }}
      >
        <PerspectiveCamera makeDefault position={cam.position} fov={cam.fov} near={0.05} far={80} />
        <CameraSetter visibleLength={visibleLength} aspect={aspect} angle={props.angle} mirror={mirror} />
        <Driver onReady={props.onReady} />
        <ambientLight intensity={0.6} />
        <directionalLight position={[3, 6, 4]} intensity={1.6} />
        <directionalLight position={[-4, 3, -3]} intensity={0.5} color="#9fb8ff" />
        <group scale={[mirror, 1, 1]}>
          <Neck
            scaleLength={L}
            visibleFrets={visibleFrets}
            stringCount={track.tuning.length}
            capo={track.capo}
            style={props.guitar}
            finish={props.finish}
            pickguard={props.pickguard}
            fingerboard={props.fingerboard}
            neckFrets={props.neckFrets}
          />
          <LiveLayer
            track={track}
            scaleLength={L}
            labelMode={props.labelMode}
            showUpcoming
            upcomingSeconds={1.2}
            stringVibration
            highway={false}
            source={props.source}
          />
        </group>
      </Canvas>
    </div>,
    document.body,
  );
}
