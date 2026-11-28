"use client";

import { BookOpen, Dumbbell, Lock, Music2 } from "lucide-react";
import { Tip } from "@/components/ui/tooltip";
import { tuningLabel } from "@/engine/fretboard/tuning";
import type { TechniqueType } from "@/engine/music/schema";
import { TECHNIQUES, type SupportLevel } from "@/engine/techniques/registry";
import { cn } from "@/lib/utils";
import { useExplorerStore } from "@/stores/explorer-store";
import { getController } from "@/stores/player";
import { FingeringPanel } from "./fingering-panel";
import { useProjectStore } from "@/stores/project-store";

const SUPPORT_LABEL: Record<SupportLevel, string> = {
  implemented: "animated",
  approximate: "approximate",
  label: "tab label only",
  none: "not rendered",
};

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="border-b border-border px-3 py-3">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Sidebar() {
  const song = useProjectStore((s) => s.song);
  const settings = useProjectStore((s) => s.settings);
  const selectTrack = useProjectStore((s) => s.selectTrack);
  const toggleMute = useProjectStore((s) => s.toggleMute);
  const toggleSolo = useProjectStore((s) => s.toggleSolo);
  const setPanel = useExplorerStore((s) => s.setPanel);
  const track = song.tracks.find((t) => t.id === settings.selectedTrackId) ?? song.tracks[0]!;

  const techniques = new Map<TechniqueType, number>();
  for (const n of track.notes) for (const t of n.techniques) techniques.set(t.type, (techniques.get(t.type) ?? 0) + 1);

  return (
    <aside className="flex w-64 shrink-0 flex-col overflow-y-auto border-r border-border bg-panel" data-testid="sidebar">
      <Section title="Tracks" right={<span className="text-[11px] text-muted">{song.tracks.length}</span>}>
        <ul className="flex flex-col gap-1">
          {song.tracks.map((t) => {
            const selected = t.id === track.id;
            const muted = settings.mutedTrackIds.includes(t.id);
            const solo = settings.soloTrackIds.includes(t.id);
            const silent = settings.soloTrackIds.length > 0 ? !solo : muted;
            return (
              <li
                key={t.id}
                className={cn(
                  "group flex items-center gap-2 rounded-md border px-2 py-1.5",
                  selected ? "border-accent/50 bg-accent/10" : "border-transparent hover:bg-panel-3",
                )}
              >
                <button
                  className="min-w-0 flex-1 text-left"
                  onClick={() => selectTrack(t.id)}
                  aria-pressed={selected}
                  data-testid={`track-${t.id}`}
                >
                  <div className={cn("truncate text-sm", silent && "text-muted line-through decoration-muted/50")}>{t.name}</div>
                  <div className="truncate text-[11px] text-muted">
                    {t.instrument} · {tuningLabel(t.tuning)} · {t.notes.length} notes
                  </div>
                </button>
                <Tip label={muted ? "Unmute" : "Mute"}>
                  <button
                    className={cn(
                      "h-6 w-6 rounded text-[11px] font-bold",
                      muted ? "bg-danger/80 text-white" : "bg-panel-3 text-muted hover:text-foreground",
                    )}
                    onClick={() => toggleMute(t.id)}
                    aria-pressed={muted}
                    aria-label={`Mute ${t.name}`}
                  >
                    M
                  </button>
                </Tip>
                <Tip label={solo ? "Unsolo" : "Solo"}>
                  <button
                    className={cn(
                      "h-6 w-6 rounded text-[11px] font-bold",
                      solo ? "bg-accent text-accent-foreground" : "bg-panel-3 text-muted hover:text-foreground",
                    )}
                    onClick={() => toggleSolo(t.id)}
                    aria-pressed={solo}
                    aria-label={`Solo ${t.name}`}
                  >
                    S
                  </button>
                </Tip>
              </li>
            );
          })}
        </ul>
      </Section>

      <FingeringPanel />

      <Section title="Techniques in this track">
        {techniques.size === 0 ? (
          <p className="text-xs text-muted">Plain fretted and open notes only.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {[...techniques].map(([type, count]) => {
              const info = TECHNIQUES[type];
              return (
                <li key={type} className="text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-6 text-center font-mono text-accent-2">{info.symbol}</span>
                    <span className="font-medium">{info.name}</span>
                    <span className="text-muted">×{count}</span>
                  </div>
                  <p className="ml-8 mt-0.5 text-muted">{info.description}</p>
                  <p className="ml-8 mt-0.5 text-[10px] text-muted/80">
                    Visual: {SUPPORT_LABEL[info.visual]} · Audio: {SUPPORT_LABEL[info.audio]}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Practice library">
        <ul className="flex flex-col gap-1" aria-label="Planned features">
          <li>
            <button
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-panel-3"
              onClick={() => {
                getController().pause();
                setPanel("chords");
              }}
              data-testid="open-chord-library"
            >
              <BookOpen className="h-4 w-4 text-accent" />
              <span className="flex-1">Chord library</span>
            </button>
          </li>
          <li>
            <button
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-panel-3"
              onClick={() => {
                getController().pause();
                setPanel("scales");
              }}
              data-testid="open-scale-library"
            >
              <Music2 className="h-4 w-4 text-accent" />
              <span className="flex-1">Scale library</span>
            </button>
          </li>
          {[{ icon: Dumbbell, name: "Practice exercises" }].map(({ icon: Icon, name }) => (
            <li key={name} className="flex cursor-not-allowed items-center gap-2 rounded px-2 py-1.5 text-sm text-muted/70">
              <Icon className="h-4 w-4" />
              <span className="flex-1">{name}</span>
              <Lock className="h-3 w-3" />
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[11px] text-muted/80">More exercise types (picking, legato, string skipping) are planned for Phase 2. Scale runs are available in the Scale library.</p>
      </Section>

      <div className="mt-auto px-3 py-3 text-[11px] leading-relaxed text-muted/70">
        <p>
          <kbd className="font-mono">Space</kbd> play/pause · <kbd className="font-mono">←/→</kbd> measure ·{" "}
          <kbd className="font-mono">L</kbd> loop · <kbd className="font-mono">M</kbd> metronome ·{" "}
          <kbd className="font-mono">Home</kbd> stop
        </p>
      </div>
    </aside>
  );
}
