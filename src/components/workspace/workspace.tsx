"use client";

import { Box, Eye, Layers, Square, Users, X } from "lucide-react";
import { useEffect } from "react";
import { FretboardCanvas } from "@/components/fretboard/fretboard-canvas";
import { debugFrame } from "@/components/fretboard/live-layer";
import { TabView } from "@/components/tablature/tab-view";
import { TimelineStrip } from "@/components/tablature/timeline-strip";
import { TransportBar } from "@/components/transport/transport-bar";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tip, TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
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
      frame(): { time: number; markers: string[]; trackId: string; frames: number };
      expectedActive(trackId: string, time: number): string[];
      stats(): { scheduledNotes: number; scheduledClicks: number; audio: boolean };
      measureStart(index: number): number;
      notes(trackId: string): { id: string; string: number; fret: number; midi: number; finger?: number }[];
    };
  }
}

function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const s = useProjectStore.getState();
      switch (e.key) {
        case " ":
          e.preventDefault();
          void s.togglePlay();
          break;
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
    expectedActive(trackId, time) {
      const notes = getController().currentTimeline.byTrack.get(trackId) ?? [];
      return notes.filter((n) => n.start <= time && time < n.end).map((n) => n.id);
    },
    stats() {
      const c = getController();
      return { ...c.engine.stats, audio: c.engine.available };
    },
    measureStart(index) {
      return getController().currentTimeline.measures[index]?.start ?? NaN;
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

export function Workspace() {
  const init = useProjectStore((s) => s.init);
  const viewMode = useProjectStore((s) => s.view.viewMode);
  const setView = useProjectStore((s) => s.setView);
  const notices = useProjectStore((s) => s.notices);
  const dismissNotice = useProjectStore((s) => s.dismissNotice);

  useEffect(() => {
    const off = init();
    installDebugHandle();
    return off;
  }, [init]);
  useKeyboardShortcuts();

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-full flex-col bg-background text-foreground">
        <Toolbar />
        <div className="flex min-h-0 flex-1">
          <Sidebar />
          <main className="flex min-w-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-[3]">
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
            <div className="flex min-h-[180px] flex-[2] flex-col border-t border-border bg-panel">
              <TimelineStrip />
              <div className="min-h-0 flex-1">
                <TabView />
              </div>
            </div>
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
