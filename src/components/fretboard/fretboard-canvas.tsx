"use client";

import { OrbitControls, OrthographicCamera, PerspectiveCamera } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { DEFAULT_SCALE_LENGTH, fretDistance } from "@/engine/fretboard/geometry";
import { useProjectStore, type ViewMode } from "@/stores/project-store";
import { LiveLayer } from "./live-layer";
import { Neck } from "./neck";

const L = DEFAULT_SCALE_LENGTH;

interface Preset {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
  rotate: boolean;
  up: [number, number, number];
}

const Y_UP: [number, number, number] = [0, 1, 0];

/** Camera presets for a right-handed player; x is mirrored for left-handed. */
function presetFor(mode: ViewMode, visibleLength: number): Preset {
  const cx = visibleLength / 2;
  switch (mode) {
    case "neck3d":
      return { position: [cx, 2.05, 2.7], target: [cx, 0, 0.1], fov: 38, rotate: true, up: Y_UP };
    case "flat2d":
      // Straight down; "up" on screen is −z so the high e string is on top, like a chord diagram.
      return { position: [cx, 10, 0], target: [cx, 0, 0], fov: 38, rotate: false, up: [0, 0, -1] };
    case "player":
      // From above the body looking up the neck toward the headstock, as the player sees it.
      return { position: [visibleLength * 0.86, 0.8, 0.95], target: [visibleLength * 0.3, 0, -0.1], fov: 55, rotate: true, up: Y_UP };
    case "instructor":
      // Facing the guitarist: low E on top, headstock on the viewer's right.
      return { position: [cx, 2.4, -2.1], target: [cx, 0, 0], fov: 38, rotate: true, up: Y_UP };
    case "highway":
      return { position: [cx, 1.7, 3.2], target: [cx, 0.75, 0], fov: 46, rotate: true, up: Y_UP };
  }
}

function CameraRig({ mode, visibleLength, mirror, resetKey }: { mode: ViewMode; visibleLength: number; mirror: number; resetKey: number }) {
  const get = useThree((s) => s.get);
  const width = useThree((s) => s.size.width);
  // OrbitControls registers after the first render; re-apply the preset once it exists.
  const controlsReady = useThree((s) => s.controls !== null);
  // Switching 2D ↔ 3D swaps the default camera; re-apply the preset to the new one.
  const cameraId = useThree((s) => s.camera.uuid);
  const preset = useMemo(() => presetFor(mode, visibleLength), [mode, visibleLength]);
  useEffect(() => {
    const { camera, controls, size } = get();
    const [px, py, pz] = preset.position;
    const [tx, ty, tz] = preset.target;
    camera.position.set(px * mirror, py, pz);
    camera.up.set(...preset.up);
    camera.lookAt(tx * mirror, ty, tz);
    if (camera instanceof THREE.OrthographicCamera) {
      camera.zoom = size.width / (visibleLength + 1.6);
      camera.updateProjectionMatrix();
    }
    const oc = controls as OrbitControlsImpl | null;
    if (oc) {
      oc.target.set(tx * mirror, ty, tz);
      oc.update();
    }
  }, [get, preset, mirror, width, visibleLength, resetKey, controlsReady, cameraId]);
  return null;
}

export function FretboardCanvas() {
  const view = useProjectStore((s) => s.view);
  const song = useProjectStore((s) => s.song);
  const selectedTrackId = useProjectStore((s) => s.settings.selectedTrackId);
  const track = song.tracks.find((t) => t.id === selectedTrackId) ?? song.tracks[0]!;
  const [resetKey, setResetKey] = useState(0);

  const visibleFrets = Math.max(12, Math.min(view.visibleFrets, track.fretCount));
  const visibleLength = fretDistance(L, visibleFrets);
  const mirror = view.leftHanded ? -1 : 1;
  const preset = presetFor(view.viewMode, visibleLength);
  const ortho = view.viewMode === "flat2d";

  return (
    <div className="relative h-full w-full" data-testid="fretboard">
      <Canvas
        dpr={[1, 2]}
        gl={{ antialias: true }}
        onCreated={({ gl }) => gl.setClearColor("#121315")}
      >
        {ortho ? (
          <OrthographicCamera makeDefault position={preset.position} up={preset.up} near={0.1} far={50} />
        ) : (
          <PerspectiveCamera makeDefault position={preset.position} fov={preset.fov} near={0.05} far={60} />
        )}
        {/* Remount per mode: OrbitControls caches the camera's up vector when it is created. */}
        <OrbitControls
          key={view.viewMode}
          makeDefault
          enableDamping
          enableRotate={preset.rotate}
          enablePan
          maxDistance={14}
          minDistance={0.6}
        />
        <CameraRig mode={view.viewMode} visibleLength={visibleLength} mirror={mirror} resetKey={resetKey} />
        <ambientLight intensity={0.55} />
        <directionalLight position={[3, 6, 4]} intensity={1.6} />
        <directionalLight position={[-4, 3, -3]} intensity={0.5} color="#9fb8ff" />
        {/* Left-handed: mirror the whole instrument. Sprites (labels) are unaffected by negative scale. */}
        <group scale={[mirror, 1, 1]}>
          <Neck
            scaleLength={L}
            visibleFrets={visibleFrets}
            stringCount={track.tuning.length}
            capo={track.capo}
            style={view.guitar}
            finish={view.finish}
            pickguard={view.pickguard}
            fingerboard={view.fingerboard}
            neckFrets={view.neckFrets}
          />
          <LiveLayer
            track={track}
            scaleLength={L}
            labelMode={view.labelMode}
            showUpcoming={view.showUpcoming}
            upcomingSeconds={view.upcomingSeconds}
            stringVibration={view.stringVibration}
            highway={view.viewMode === "highway"}
          />
        </group>
      </Canvas>
      <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1 text-xs text-muted">
        <span className="rounded bg-black/40 px-2 py-1">
          {track.name} · {track.tuning.length} strings{track.capo > 0 ? ` · capo ${track.capo}` : ""}
        </span>
      </div>
      <div className="absolute right-3 top-3">
        <Tip label="Reset camera">
          <Button size="icon-sm" variant="ghost" onClick={() => setResetKey((k) => k + 1)} aria-label="Reset camera">
            <RotateCcw />
          </Button>
        </Tip>
      </div>
    </div>
  );
}
