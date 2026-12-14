"use client";

import { Box, Eye, Layers, Square, Users, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ChordExplorer } from "@/components/explorer/chord-explorer";
import { ListenDriver, ListenPanel } from "@/components/listen/listen-panel";
import { NotationView } from "@/components/notation/notation-view";
import { ExercisePanel } from "@/components/explorer/exercise-panel";
import { ScaleExplorer } from "@/components/explorer/scale-explorer";
import { FretboardCanvas } from "@/components/fretboard/fretboard-canvas";
import { exportDebug } from "@/components/export/export-dialog";
import { debugFrame, exportDebugFrame } from "@/components/fretboard/live-layer";
import { TabView } from "@/components/tablature/tab-view";
import { TimelineStrip } from "@/components/tablature/timeline-strip";
import { TransportBar } from "@/components/transport/transport-bar";
import { ResizeHandle } from "@/components/ui/resize-handle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tip, TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useExplorerStore } from "@/stores/explorer-store";
import { recentDetections, useListenStore } from "@/stores/listen-store";
import { firstPerformance } from "@/engine/playback/timeline";
import { importStats } from "@/features/import/import-client";
import { getController } from "@/stores/player";
import { useProjectStore, type ViewMode } from "@/stores/project-store";
import { Sidebar } from "./sidebar";
import { Toolbar } from "./toolbar";

const VIEW_MODES: { id: ViewMode; label: string; icon: typeof Box; hint: string }[] = [
  { id: "neck3d", label: "3D", icon: Box, hint: "Realistic 3D neck — drag to orbit, scroll to zoom" },
  { id: "flat2d", label: "2D", icon: Square, hint: "Flat top-down fretboard diagram" },
  { id: "player", label: "Player", icon: Eye, hint: "Looking down the neck, as the player sees it" },
  { id: "instructor", label: "Instructor", icon: Users, hint: "Facing the guitarist, like a teacher across the room" },
  { id: "highway", label: "Highway", icon: Layers, hint: "Upcoming notes fall onto the strings" },
];

declare global {
  interface Window {
    /** Read-only debug/testing handle. */
    __fretscape?: {
      position(): { time: number; tick: number; status: string; speed: number };
      frame(): { time: number; markers: string[]; trackId: string; frames: number; overlay: boolean };
      expectedActive(trackId: string, time: number): string[];
      stats(): { scheduledNotes: number; scheduledClicks: number; audio: boolean };
      measureStart(index: number): number;
      notes(trackId: string): { id: string; string: number; fret: number; midi: number; finger?: number }[];
      importPath(): "none" | "worker" | "main";
      listen(): {
        status: string;
        tunerMidi: number | null;
        latencyMs: number;
        score: number | null;
        scored: number;
        verdicts: Record<string, string>;
        /** Song times (latency not applied) of the latest pitched detections. */
        onsetSongTimes: number[];
      };
      /** Test-only: set the latency without the calibration UI. */
      setLatencyMs(ms: number): void;
      /** The last video export (Phase 4), its error and the probed encoder support. */
      exported(): {
        url: string | null;
        fileName: string | null;
        size: number;
        duration: number;
        frames: number;
        encoder: string | null;
        codecs: string | null;
        error: string | null;
        caps: { webCodecs: boolean; video: string[]; audio: string[]; mediaRecorder: string | null } | null;
        /** Markers on the last exported frame (same shape as `frame()`). */
        lastFrame: { time: number; markers: string[]; frames: number };
      };
    };
  }
}

function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "SELECT" ||
          el.tagName === "TEXTAREA" ||
          el.isContentEditable ||
          el.getAttribute("role") === "separator")
      )
        return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const s = useProjectStore.getState();
      switch (e.key) {
        case " ": {
          e.preventDefault();
          // In the chord explorer, Space strums the chord shown on the neck.
          const overlay = useExplorerStore.getState().overlay;
          if (useExplorerStore.getState().panel === "chords" && overlay) void getController().previewChord(overlay.notes);
          else void s.togglePlay();
          break;
        }
        case "ArrowLeft":
          e.preventDefault();
          s.stepMeasure(-1);
          break;
        case "ArrowRight":
          e.preventDefault();
          s.stepMeasure(1);
          break;
        case "Home":
          e.preventDefault();
          s.stop();
          break;
        case "l":
        case "L":
          s.setLoopEnabled(!s.settings.loopEnabled);
          break;
        case "m":
        case "M":
          s.setMetronome(!s.settings.metronome);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function installDebugHandle() {
  window.__fretscape = {
    position() {
      const c = getController();
      const p = c.visualPosition();
      return { time: p.time, tick: p.tick, status: c.status, speed: c.speed };
    },
    frame() {
      return { ...debugFrame, markers: [...debugFrame.markers] };
    },
    exported() {
      const l = exportDebug.last;
      const c = exportDebug.caps;
      return {
        url: l?.url ?? null,
        fileName: l?.fileName ?? null,
        size: l?.blob.size ?? 0,
        duration: l?.duration ?? 0,
        frames: l?.frames ?? 0,
        encoder: l?.encoder ?? null,
        codecs: l?.choice ? `${l.choice.container}:${l.choice.video}+${l.choice.audio}` : null,
        error: exportDebug.error,
        caps: c ? { webCodecs: c.webCodecs, video: [...c.video], audio: [...c.audio], mediaRecorder: c.mediaRecorder } : null,
        lastFrame: { time: exportDebugFrame.time, markers: [...exportDebugFrame.markers], frames: exportDebugFrame.frames },
      };
    },
    expectedActive(trackId, time) {
      const notes = getController().currentTimeline.byTrack.get(trackId) ?? [];
      return notes.filter((n) => n.start <= time && time < n.end).map((n) => n.id);
    },
    stats() {
      const c = getController();
      return { ...c.engine.stats, audio: c.engine.available };
    },
    measureStart(index) {
      // Written measure → its first performance.
      return firstPerformance(getController().currentTimeline, index)?.start ?? NaN;
    },
    importPath() {
      return importStats.last;
    },
    listen() {
      const l = useListenStore.getState();
      return {
        status: l.status,
        tunerMidi: l.tuner.midi,
        latencyMs: l.latencyMs,
        score: l.take?.score ?? null,
        scored: l.take?.scored ?? 0,
        verdicts: { ...l.results },
        onsetSongTimes: recentDetections.map((t) => getController().songTimeAt(t)),
      };
    },
    setLatencyMs(ms) {
      useListenStore.getState().setLatencyMs(ms);
    },
    notes(trackId) {
      const t = useProjectStore.getState().song.tracks.find((x) => x.id === trackId);
      return (t?.notes ?? []).map((n) => ({
        id: n.id,
        string: n.string,
        fret: n.fret,
        midi: n.midiNote,
        ...(n.finger !== undefined ? { finger: n.finger } : {}),
      }));
    },
  };
}

/** Shown while a generated exercise is loaded: what it is and the way back. */
function ExerciseBanner() {
  const back = useProjectStore((s) => s.exerciseReturn);
  const title = useProjectStore((s) => s.projectName);
  const returnFromExercise = useProjectStore((s) => s.returnFromExercise);
  if (!back) return null;
  return (
    <div className="ml-auto flex items-center gap-2 pb-1 text-xs" data-testid="exercise-banner">
      <span className="rounded bg-accent/15 px-2 py-0.5 text-accent">Exercise</span>
      <span className="max-w-[40ch] truncate text-muted">{title}</span>
      <button
        className="rounded border border-border px-2 py-0.5 hover:bg-panel-3"
        onClick={() => {
          getController().stop();
          returnFromExercise();
        }}
        data-testid="exercise-return"
      >
        Back to “{back.projectName}”
      </button>
    </div>
  );
}

const DEFAULT_SIDEBAR_WIDTH = 256;
const MIN_SIDEBAR_WIDTH = 180;
const MAX_SIDEBAR_WIDTH = 480;
const MIN_LOWER_HEIGHT = 140;
const MIN_FRETBOARD_HEIGHT = 140;
const SIDEBAR_STORAGE_KEY = "fretscape.layout.sidebarWidth";
const LOWER_STORAGE_KEY = "fretscape.layout.lowerHeight";

function readStoredNumber(key: string): number | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function writeStoredNumber(key: string, value: number | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, String(Math.round(value)));
  } catch {
    // Ignore storage quota / private-mode errors.
  }
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function LowerPanel({
  height,
  panelRef,
}: {
  height: number | null;
  panelRef: React.RefObject<HTMLDivElement | null>;
}) {
  const panel = useExplorerStore((s) => s.panel);
  const setPanel = useExplorerStore((s) => s.setPanel);
  // Song views (tab, notation) follow playback; explorers replace the fretboard's content.
  const songView = panel === "tab" || panel === "notation" || panel === "listen";
  return (
    <div
      ref={panelRef}
      style={height !== null ? { height } : undefined}
      data-testid="lower-panel"
      className={cn(
        "flex flex-col bg-panel",
        height !== null
          ? "max-h-[calc(100%-140px)] min-h-[140px] shrink-0"
          : panel === "listen"
            ? "min-h-[420px] flex-[4]"
            : !songView || panel === "notation"
              ? "min-h-[300px] flex-[3]"
              : "min-h-[180px] flex-[2]",
      )}
    >
      <div className="flex items-center gap-2 border-b border-border px-3 pt-1.5">
        <div role="tablist" aria-label="Lower panel" className="flex gap-1">
          {(
            [
              { id: "tab", label: "Tablature" },
              { id: "notation", label: "Notation" },
              { id: "listen", label: "Play along" },
              { id: "chords", label: "Chords" },
              { id: "scales", label: "Scales" },
              { id: "exercises", label: "Exercises" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={panel === t.id}
              data-testid={`panel-${t.id}`}
              onClick={() => {
                if (t.id !== "tab" && t.id !== "notation" && t.id !== "listen") getController().pause();
                setPanel(t.id);
              }}
              className={cn(
                "-mb-px border-b-2 px-3 py-1.5 text-xs font-medium",
                panel === t.id ? "border-accent text-foreground" : "border-transparent text-muted hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        {!songView && (
          <span className="ml-auto pb-1 text-[11px] text-muted">
            The fretboard shows the selected {panel === "chords" ? "chord" : panel === "scales" ? "scale" : "exercise pattern"} · back to
            Tablature for the song
          </span>
        )}
        {songView && <ExerciseBanner />}
      </div>
      {songView ? (
        <>
          <TimelineStrip />
          {panel === "listen" && (
            <div className="h-[230px] shrink-0 border-b border-border">
              <ListenPanel />
            </div>
          )}
          <div className="min-h-0 flex-1">{panel === "notation" ? <NotationView /> : <TabView />}</div>
        </>
      ) : (
        <div className="min-h-0 flex-1">
          {panel === "chords" ? <ChordExplorer /> : panel === "scales" ? <ScaleExplorer /> : <ExercisePanel />}
        </div>
      )}
    </div>
  );
}

export function Workspace() {
  const init = useProjectStore((s) => s.init);
  const viewMode = useProjectStore((s) => s.view.viewMode);
  const setView = useProjectStore((s) => s.setView);
  const notices = useProjectStore((s) => s.notices);
  const dismissNotice = useProjectStore((s) => s.dismissNotice);

  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const stored = readStoredNumber(SIDEBAR_STORAGE_KEY);
    return stored !== null ? clamp(stored, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH) : DEFAULT_SIDEBAR_WIDTH;
  });
  const [lowerHeight, setLowerHeight] = useState<number | null>(() => {
    const stored = readStoredNumber(LOWER_STORAGE_KEY);
    return stored !== null ? Math.max(MIN_LOWER_HEIGHT, stored) : null;
  });

  const mainRef = useRef<HTMLElement | null>(null);
  const lowerRef = useRef<HTMLDivElement | null>(null);
  const sidebarStartRef = useRef(sidebarWidth);
  const lowerStartRef = useRef(0);

  const updateSidebarWidth = (next: number) => {
    const clamped = clamp(next, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH);
    setSidebarWidth(clamped);
    writeStoredNumber(SIDEBAR_STORAGE_KEY, clamped);
  };

  const clampLowerHeight = (next: number) => {
    const mainHeight = mainRef.current?.getBoundingClientRect().height ?? 800;
    const maxLower = Math.max(MIN_LOWER_HEIGHT, mainHeight - MIN_FRETBOARD_HEIGHT);
    return clamp(next, MIN_LOWER_HEIGHT, maxLower);
  };

  const updateLowerHeight = (next: number) => {
    const clamped = clampLowerHeight(next);
    setLowerHeight(clamped);
    writeStoredNumber(LOWER_STORAGE_KEY, clamped);
  };

  useEffect(() => {
    const off = init();
    installDebugHandle();
    return off;
  }, [init]);
  useKeyboardShortcuts();

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-full flex-col bg-background text-foreground">
        <ListenDriver />
        <Toolbar />
        <div className="flex min-h-0 flex-1">
          <Sidebar width={sidebarWidth} />
          <ResizeHandle
            orientation="vertical"
            label="Resize sidebar"
            testId="resize-sidebar"
            onDragStart={() => {
              sidebarStartRef.current = sidebarWidth;
            }}
            onDrag={(dx) => updateSidebarWidth(sidebarStartRef.current + dx)}
            onStep={(dx) => updateSidebarWidth(sidebarWidth + dx)}
            onReset={() => {
              setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
              writeStoredNumber(SIDEBAR_STORAGE_KEY, null);
            }}
          />
          <main ref={mainRef} className="flex min-w-0 flex-1 flex-col">
            <div className={cn("relative min-h-[140px]", lowerHeight !== null ? "flex-1" : "flex-[3]")}>
              <FretboardCanvas />
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
                <ToggleGroup
                  type="single"
                  value={viewMode}
                  onValueChange={(v) => v && setView({ viewMode: v as ViewMode })}
                  aria-label="View mode"
                  className="bg-panel/90 backdrop-blur"
                >
                  {VIEW_MODES.map(({ id, label, icon: Icon, hint }) => (
                    // Tooltip trigger goes inside the item: both set data-state, and the item's must win.
                    <ToggleGroupItem key={id} value={id} aria-label={label} data-testid={`view-${id}`} className="p-0">
                      <Tip label={hint}>
                        <span className="inline-flex h-full items-center gap-1 px-2">
                          <Icon />
                          <span className="hidden sm:inline">{label}</span>
                        </span>
                      </Tip>
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
            </div>
            <ResizeHandle
              orientation="horizontal"
              label="Resize lower panel"
              testId="resize-lower"
              onDragStart={() => {
                lowerStartRef.current = lowerRef.current?.getBoundingClientRect().height ?? 240;
              }}
              onDrag={(dy) => updateLowerHeight(lowerStartRef.current - dy)}
              onStep={(dy) => {
                const current = lowerRef.current?.getBoundingClientRect().height ?? 240;
                updateLowerHeight(current - dy);
              }}
              onReset={() => {
                setLowerHeight(null);
                writeStoredNumber(LOWER_STORAGE_KEY, null);
              }}
            />
            <LowerPanel height={lowerHeight} panelRef={lowerRef} />
          </main>
        </div>
        <TransportBar />
        <div className="pointer-events-none fixed bottom-16 right-4 z-40 flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2">
          {notices.map((n, i) => (
            <div
              key={`${i}-${n.message}`}
              role={n.kind === "error" ? "alert" : "status"}
              className={cn(
                "pointer-events-auto flex items-start gap-2 rounded-md border bg-panel-2 px-3 py-2 text-sm shadow-xl",
                n.kind === "error" && "border-danger/60",
                n.kind === "warning" && "border-accent/60",
                n.kind === "info" && "border-border",
              )}
            >
              <span className="flex-1">{n.message}</span>
              <button aria-label="Dismiss" className="text-muted hover:text-foreground" onClick={() => dismissNotice(i)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </TooltipProvider>
  );
}
