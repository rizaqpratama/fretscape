"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { fretDistance, noteMarkerPosition, stringOffset } from "@/engine/fretboard/geometry";
import { midiToName } from "@/engine/music/pitch";
import type { Track } from "@/engine/music/schema";
import type { NoteIndex, NoteWindow } from "@/engine/playback/note-index";
import type { TimelineNote } from "@/engine/playback/timeline";
import { hasTechnique, techniqueSymbol } from "@/engine/techniques/registry";
import type { LabelMode } from "@/stores/project-store";
import { getController } from "@/stores/player";
import { useExplorerStore, type ExplorerLabels, type FretboardOverlay } from "@/stores/explorer-store";
import { labelTexture, stringColor } from "./labels";

/** Exaggerated string radii (real gauges are invisible at this scale). High e first. */
const STRING_RADII = [0.0042, 0.0055, 0.007, 0.0095, 0.0125, 0.016, 0.018, 0.02];
const ACTIVE_POOL = 24;
const UPCOMING_POOL = 112;
const HIGHWAY_SPEED = 0.9; // scene units per second of lookahead

export function stringHeight(x: number, L: number): number {
  return 0.03 + 0.035 * Math.min(1, Math.max(0, x / L));
}

export interface LiveLayerProps {
  track: Track;
  scaleLength: number;
  labelMode: LabelMode;
  showUpcoming: boolean;
  upcomingSeconds: number;
  stringVibration: boolean;
  highway: boolean;
  /**
   * Where time comes from. Omitted: the app's playback controller (live). Video export passes a
   * deterministic source driven by the frame index, so frames do not depend on wall-clock time.
   */
  source?: FrameSource;
}

/** What LiveLayer reads each frame. */
export interface FrameSource {
  /** Song seconds under the playhead. */
  songTime(): number;
  /** A monotonically increasing clock in seconds (drives string wobble and spinning markers). */
  clock(): number;
  speed(): number;
  playing(): boolean;
  noteIndex(trackId: string): NoteIndex | undefined;
}

const stringVertex = /* glsl */ `
  uniform float uFretT;
  uniform float uAmp;
  uniform float uTime;
  uniform float uLength;
  varying vec3 vNormal;
  varying float vT;
  void main() {
    float t = position.y / uLength + 0.5;     // 0 at the nut, 1 at the bridge
    vT = t;
    vec4 world = modelMatrix * vec4(position, 1.0);
    float u = (t - uFretT) / max(0.0001, 1.0 - uFretT);
    if (u > 0.0 && u < 1.0) {
      float shape = sin(3.14159265 * u) + 0.25 * sin(6.2831853 * u) * sin(uTime * 41.0);
      world.y += uAmp * shape * sin(uTime * 63.0);
    }
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const stringFragment = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uGlow;
  uniform float uActive;
  varying vec3 vNormal;
  varying float vT;
  void main() {
    vec3 n = normalize(vNormal);
    float diff = clamp(dot(n, normalize(vec3(0.3, 1.0, 0.6))), 0.0, 1.0);
    float spec = pow(clamp(dot(n, normalize(vec3(0.0, 1.0, 0.2))), 0.0, 1.0), 24.0);
    vec3 base = uBase * (0.35 + 0.75 * diff) + vec3(spec * 0.6);
    vec3 col = mix(base, uGlow * (0.7 + 0.5 * diff) + vec3(spec * 0.4), uActive);
    gl_FragColor = vec4(col, 1.0);
  }
`;

interface StringState {
  mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  lastStart: number;
  lastEnd: number;
  lastVelocity: number;
  fretT: number;
  activeLevel: number;
}

interface Marker {
  group: THREE.Group;
  ball: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  /** Harmonic marker (shown instead of the ball). */
  diamond: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshStandardMaterial>;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  label: THREE.Sprite;
  labelKey: string;
}

/** Dynamic parts of the fretboard, updated imperatively every frame from the transport clock. */
export function LiveLayer(props: LiveLayerProps) {
  const { track, scaleLength: L } = props;
  const stringCount = track.tuning.length;
  const propsRef = useRef(props);
  useEffect(() => {
    propsRef.current = props;
  });

  // ── strings ───────────────────────────────────────────────────────────────
  const strings = useMemo<StringState[]>(() => {
    return Array.from({ length: stringCount }, (_, i) => {
      const a = new THREE.Vector3(-0.02, stringHeight(0, L), stringOffset(i, stringCount, 0, L));
      const b = new THREE.Vector3(L, stringHeight(L, L), stringOffset(i, stringCount, L, L));
      const len = a.distanceTo(b);
      const radius = STRING_RADII[Math.round((i / Math.max(1, stringCount - 1)) * 5)] ?? 0.008;
      const geo = new THREE.CylinderGeometry(radius, radius, len, 8, 160, true);
      const mat = new THREE.ShaderMaterial({
        vertexShader: stringVertex,
        fragmentShader: stringFragment,
        uniforms: {
          uFretT: { value: 0 },
          uAmp: { value: 0 },
          uTime: { value: 0 },
          uLength: { value: len },
          uBase: { value: new THREE.Color(i < 2 ? "#cfd3d8" : "#c8a96a") },
          uGlow: { value: new THREE.Color(stringColor(i)) },
          uActive: { value: 0 },
        },
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      mesh.frustumCulled = false;
      return { mesh, lastStart: -1e9, lastEnd: -1e9, lastVelocity: 0, fretT: 0, activeLevel: 0 };
    });
  }, [stringCount, L]);

  useEffect(
    () => () => {
      for (const s of strings) {
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
      }
    },
    [strings],
  );

  // ── marker pools ──────────────────────────────────────────────────────────
  const pools = useMemo(() => {
    const make = (count: number, upcoming: boolean): Marker[] =>
      Array.from({ length: count }, () => {
        const group = new THREE.Group();
        const ball = new THREE.Mesh(
          new THREE.SphereGeometry(upcoming ? 0.045 : 0.06, 24, 16),
          new THREE.MeshStandardMaterial({
            color: "#ffffff",
            emissive: "#ffffff",
            emissiveIntensity: upcoming ? 0.25 : 0.9,
            roughness: 0.3,
            transparent: upcoming,
          }),
        );
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.07, 0.085, 40),
          new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, depthWrite: false, side: THREE.DoubleSide }),
        );
        ring.rotation.x = -Math.PI / 2;
        const label = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false }));
        label.renderOrder = 10;
        label.scale.set(0.2, 0.1, 1);
        label.position.y = 0.13;
        const diamond = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.065, 0),
          new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#ffffff", emissiveIntensity: 0.9, roughness: 0.2 }),
        );
        diamond.visible = false;
        group.add(ball, ring, label, diamond);
        group.visible = false;
        return { group, ball, ring, label, diamond, labelKey: "" };
      });
    return { active: make(ACTIVE_POOL, false), upcoming: make(UPCOMING_POOL, true) };
  }, []);

  useEffect(
    () => () => {
      for (const m of [...pools.active, ...pools.upcoming]) {
        m.ball.geometry.dispose();
        m.ball.material.dispose();
        m.diamond.geometry.dispose();
        m.diamond.material.dispose();
        m.ring.geometry.dispose();
        m.ring.material.dispose();
        m.label.material.dispose();
      }
    },
    [pools],
  );

  // Palm-mute indicator: the edge of the picking hand resting on the strings near the bridge.
  const palm = useMemo(() => {
    const width = stringOffset(stringCount - 1, stringCount, L, L) - stringOffset(0, stringCount, L, L) + 0.12;
    const mesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.035, width, 4, 12),
      new THREE.MeshStandardMaterial({ color: "#d9a58a", transparent: true, opacity: 0, roughness: 0.7, depthWrite: false }),
    );
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(L - 0.18, stringHeight(L, L) + 0.03, 0);
    mesh.visible = false;
    return mesh;
  }, [stringCount, L]);
  useEffect(
    () => () => {
      palm.geometry.dispose();
      palm.material.dispose();
    },
    [palm],
  );

  const windowRef = useRef<NoteWindow>({ active: [], upcoming: [] });
  // Three.js objects are mutated every frame; hold them in refs so that is explicit.
  const sceneRef = useRef({ strings, pools, palm });
  useEffect(() => {
    sceneRef.current = { strings, pools, palm };
  }, [strings, pools, palm]);

  useFrame(() => {
    const { strings, pools, palm } = sceneRef.current;
    const p = propsRef.current;
    const c = getController();
    const src = p.source;
    if (!src) c.pump();
    const explorer = useExplorerStore.getState();
    if (!src && explorer.overlay) {
      palm.visible = false;
      renderOverlay(explorer.overlay, explorer.labels, strings, pools, stringCount, L, c.engine.now(), c.lastPreviewAt, p.stringVibration);
      return;
    }
    if (!src) debugFrame.overlay = false;
    const t = src ? src.songTime() : c.visualPosition().time;
    const speed = src ? src.speed() : c.speed;
    const playing = src ? src.playing() : c.status === "playing";
    const index = src ? src.noteIndex(p.track.id) : c.noteIndex(p.track.id);
    const win = windowRef.current;
    const look = p.showUpcoming || p.highway ? (p.highway ? Math.max(2.5, p.upcomingSeconds) : p.upcomingSeconds) * speed : 0;
    if (index) index.query(t, look, win);
    else {
      win.active.length = 0;
      win.upcoming.length = 0;
    }
    // While stopped/paused, show what is under the playhead but do not animate strings.
    const clockT = src ? src.clock() : c.engine.now();

    // strings
    for (let i = 0; i < strings.length; i++) {
      const s = strings[i]!;
      const active = win.active.find((n) => n.string === i);
      if (active) {
        s.lastStart = active.start;
        s.lastEnd = active.end;
        s.lastVelocity = active.velocity;
        s.fretT = Math.max(0, fretDistance(L, slideFret(active, t)) / L);
      }
      const u = s.mesh.material.uniforms;
      const since = (t - s.lastStart) / speed;
      const afterEnd = Math.max(0, (t - s.lastEnd) / speed);
      const amp =
        p.stringVibration && playing && since >= 0
          ? 0.016 * (0.4 + s.lastVelocity) * Math.exp(-since * 2.2) * Math.exp(-afterEnd * 14)
          : 0;
      u.uAmp!.value = amp;
      u.uFretT!.value = s.fretT;
      u.uTime!.value = clockT;
      const targetActive = active ? 1 : 0;
      s.activeLevel += (targetActive - s.activeLevel) * (targetActive > s.activeLevel ? 0.6 : 0.12);
      u.uActive!.value = s.activeLevel;
    }

    // active markers
    const markers: string[] = [];
    pools.active.forEach((m, k) => {
      const n = win.active[k];
      if (!n) {
        m.group.visible = false;
        return;
      }
      markers.push(n.id);
      placeMarker(m, n, slideFret(n, t), stringCount, L, 0);
      const fx = expression(n, t, speed, stringCount);
      m.group.position.z += fx.dz;
      if (fx.harmonic && n.fret > 0) m.group.position.x = fretDistance(L, n.fret); // touched over the fret wire
      const dead = n.techniques.some((x) => x.type === "dead-note");
      const color = dead ? "#8c9099" : stringColor(n.string);
      m.ball.visible = !fx.harmonic;
      m.diamond.visible = fx.harmonic;
      m.diamond.rotation.y = clockT * 2;
      m.diamond.material.color.set(color);
      m.diamond.material.emissive.set(color);
      m.label.visible = true;
      m.ball.material.color.set(color);
      m.ball.material.emissive.set(color);
      const progress = Math.min(1, (t - n.start) / Math.max(0.001, n.end - n.start));
      m.ball.scale.setScalar(1.15 - 0.25 * progress);
      m.ring.visible = n.fret === 0; // open strings: halo
      m.ring.material.color.set(color);
      m.ring.material.opacity = 0.9;
      setLabel(m, labelFor(n, p.labelMode, p.track), "#ffffff", null);
      m.group.visible = true;
    });

    // palm mute: fade the hand edge in while palm-muted notes sound
    const muted = win.active.some((n) => n.techniques.some((x) => x.type === "palm-mute"));
    const pm = palm.material;
    pm.opacity += ((muted ? 0.55 : 0) - pm.opacity) * 0.35;
    palm.visible = pm.opacity > 0.02;

    // upcoming markers
    pools.upcoming.forEach((m, k) => {
      const n = win.upcoming[k];
      if (!n || look <= 0) {
        m.group.visible = false;
        return;
      }
      const dt = (n.start - t) / speed; // clock seconds until it sounds
      const frac = Math.min(1, dt / (look / speed));
      const color = stringColor(n.string);
      if (p.highway) {
        placeMarker(m, n, n.fret, stringCount, L, dt * HIGHWAY_SPEED);
        m.ball.visible = true;
        m.ball.material.opacity = 1 - frac * 0.6;
        m.ball.scale.setScalar(1);
        m.ring.visible = false;
      } else {
        placeMarker(m, n, n.fret, stringCount, L, 0);
        m.ball.visible = false;
        m.ring.visible = true;
        m.ring.scale.setScalar(0.8 + frac * 1.6);
        m.ring.material.opacity = (1 - frac) * 0.85;
      }
      m.ball.material.color.set(color);
      m.ball.material.emissive.set(color);
      m.ring.material.color.set(color);
      if (p.highway) {
        setLabel(m, labelFor(n, p.labelMode, p.track), "#ffffff", null);
        m.label.visible = true;
        } else m.label.visible = false;
      m.group.visible = true;
    });

    // The e2e debug handle describes the studio view, not an export in progress.
    const dbg = src ? exportDebugFrame : debugFrame;
    dbg.time = t;
    dbg.markers = markers;
    dbg.trackId = p.track.id;
    dbg.frames++;
  });

  return (
    <group>
      {strings.map((s, i) => (
        <primitive key={`s${i}`} object={s.mesh} />
      ))}
      {pools.active.map((m, i) => (
        <primitive key={`a${i}`} object={m.group} />
      ))}
      <primitive object={palm} />
      {pools.upcoming.map((m, i) => (
        <primitive key={`u${i}`} object={m.group} />
      ))}
    </group>
  );
}

/** Read by the e2e test through window.__fretscape. */
export const debugFrame = { time: 0, markers: [] as string[], trackId: "", frames: 0, overlay: false };
/** Same, for the video-export renderer (lets tests check exported frames show the right notes). */
export const exportDebugFrame = { time: 0, markers: [] as string[], trackId: "", frames: 0, overlay: false };

/** Static chord (explorer) display: replaces the song's notes while an explorer is open. */
function renderOverlay(
  overlay: FretboardOverlay,
  labels: ExplorerLabels,
  strings: StringState[],
  pools: { active: Marker[]; upcoming: Marker[] },
  stringCount: number,
  L: number,
  clockNow: number,
  strummedAt: number,
  vibration: boolean,
) {
  const since = clockNow - strummedAt;
  for (let i = 0; i < strings.length; i++) {
    const st = strings[i]!;
    const u = st.mesh.material.uniforms;
    const note = overlay.notes.find((n) => n.string === i);
    st.fretT = note ? Math.max(0, fretDistance(L, note.fret) / L) : 0;
    u.uFretT!.value = st.fretT;
    u.uTime!.value = clockNow;
    // Each string is plucked a little later in a down-strum (low string first).
    const pluck = since - (stringCount - 1 - i) * 0.035;
    u.uAmp!.value = note && vibration && pluck >= 0 ? 0.016 * Math.exp(-pluck * 1.6) : 0;
    const target = note ? 1 : 0;
    st.activeLevel += (target - st.activeLevel) * 0.25;
    u.uActive!.value = st.activeLevel;
  }
  const markers: string[] = [];
  const primary = overlay.notes.filter((n) => n.emphasis !== "secondary");
  const secondary = overlay.notes.filter((n) => n.emphasis === "secondary");
  pools.active.forEach((m, k) => {
    const n = primary[k];
    if (!n) {
      m.group.visible = false;
      return;
    }
    markers.push(`${overlay.kind}-${n.string}-${n.fret}`);
    const x = fretToX(n.fret, L);
    m.group.position.set(x, stringHeight(x, L) + 0.03, stringOffset(n.string, stringCount, x, L));
    const color = stringColor(n.string);
    m.ball.material.color.set(color);
    m.ball.material.emissive.set(color);
    m.ball.scale.setScalar(n.root ? 1.25 : 1);
    m.ball.visible = true;
    m.diamond.visible = false;
    m.ring.visible = n.root || n.fret === 0;
    m.ring.material.color.set(n.root ? "#f2a33a" : color);
    m.ring.material.opacity = 0.95;
    m.ring.scale.setScalar(1);
    const text = labels === "finger" ? (n.fret === 0 ? "0" : n.label.finger) : n.label[labels];
    setLabel(m, text, "#ffffff", null);
    m.label.visible = true;
    m.group.visible = true;
  });
  // Secondary notes (dimmed, smaller), then muted strings as × just behind the nut.
  pools.upcoming.forEach((m, k) => {
    const n = secondary[k];
    if (n) {
      const x = fretToX(n.fret, L);
      m.group.position.set(x, stringHeight(x, L) + 0.03, stringOffset(n.string, stringCount, x, L));
      const color = n.root ? "#f2a33a" : stringColor(n.string);
      m.ball.visible = true;
      m.ball.material.color.set(color);
      m.ball.material.emissive.set(color);
      m.ball.material.opacity = 0.45;
      m.ball.scale.setScalar(0.9);
      m.ring.visible = false;
      const text = labels === "finger" ? n.label.note : n.label[labels];
      setLabel(m, text, "#9aa0a8", null);
      m.label.visible = true;
      m.group.visible = true;
      return;
    }
    const s = overlay.muted[k - secondary.length];
    if (s === undefined) {
      m.group.visible = false;
      return;
    }
    const x = -0.16;
    m.group.position.set(x, stringHeight(0, L) + 0.02, stringOffset(s, stringCount, x, L));
    m.ball.visible = false;
    m.ring.visible = false;
    setLabel(m, "×", "#8c9099", null);
    m.label.visible = true;
    m.group.visible = true;
  });
  debugFrame.time = clockNow;
  debugFrame.markers = markers;
  debugFrame.overlay = true;
  debugFrame.frames++;
}

function placeMarker(m: Marker, n: TimelineNote, fret: number, stringCount: number, L: number, lift: number) {
  const x = fretToX(fret, L);
  m.group.position.set(x, stringHeight(x, L) + 0.03 + lift, stringOffset(n.string, stringCount, x, L));
}

/** Continuous fret → x, so slides can glide between frets. */
function fretToX(fret: number, L: number): number {
  if (fret <= 0) return noteMarkerPosition(L, 0);
  const lo = Math.floor(fret);
  const frac = fret - lo;
  const a = lo === 0 ? noteMarkerPosition(L, 0) : noteMarkerPosition(L, lo);
  if (frac === 0) return a;
  return a + (noteMarkerPosition(L, lo + 1) - a) * frac;
}

/** During a slide's glide window the fretting finger moves between frets. */
function slideFret(n: TimelineNote, t: number): number {
  const slide = hasTechnique(n.techniques, "slide");
  if (!slide || slide.toFret === undefined || !n.audio.glide) return n.fret;
  const { start, end } = n.audio.glide;
  if (t <= start) return n.fret;
  const k = Math.min(1, (t - start) / Math.max(0.001, end - start));
  return n.fret + (slide.toFret - n.fret) * k;
}

/** Lateral marker offset (bends, vibrato) and harmonic flag for an active note at song time t. */
function expression(n: TimelineNote, t: number, speed: number, stringCount: number): { dz: number; harmonic: boolean } {
  // Bends push treble strings toward the bass side and pull bass strings the other way.
  const dir = n.string < stringCount / 2 ? 1 : -1;
  let dz = 0;
  const b = n.audio.bend;
  if (b) {
    const k = Math.min(1, Math.max(0, (t - b.start) / Math.max(0.001, b.peak - b.start)));
    dz += dir * 0.035 * b.semitones * k;
  }
  const v = n.audio.vibrato;
  if (v && t >= v.start && t < v.end) {
    const real = (t - v.start) / speed; // vibrato speed is real time
    dz += dir * 0.012 * (v.depth / 0.25) * Math.min(1, real / 0.15) * Math.sin(2 * Math.PI * v.rateHz * real);
  }
  return { dz, harmonic: n.techniques.some((x) => x.type === "harmonic") };
}

function labelFor(n: TimelineNote, mode: LabelMode, track: Track): string {
  if (n.techniques.some((t) => t.type === "dead-note")) return "×";
  const sym = n.techniques
    .filter((t) => t.type === "hammer-on" || t.type === "pull-off" || t.type === "slide")
    .map(techniqueSymbol)
    .join("");
  if (mode === "note") return midiToName(n.midi, { octave: false });
  if (mode === "finger") return n.finger !== undefined ? (n.finger === 0 ? "T" : String(n.finger)) : n.fret === 0 ? "0" : "·";
  return `${n.fret - track.capo}${sym}`;
}

function setLabel(m: Marker, text: string, color: string, bg: string | null) {
  const key = `${text}|${color}|${bg}`;
  if (m.labelKey === key) return;
  m.labelKey = key;
  m.label.material.map = labelTexture(text, color, bg);
  m.label.material.needsUpdate = true;
}
