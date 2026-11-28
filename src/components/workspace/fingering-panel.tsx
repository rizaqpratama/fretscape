"use client";

import { Hand, RotateCcw, Route, SlidersHorizontal, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { Tip } from "@/components/ui/tooltip";
import { applyFingering, suggestTrackFingerings, type TrackFingeringReport } from "@/engine/fingering";
import {
  DEFAULT_FINGERING_UI,
  isDefaultFingeringUi,
  toEnginePreferences,
  type FingeringUiPrefs,
} from "@/features/fingering/preferences";
import { useProjectStore } from "@/stores/project-store";

interface Option {
  label: string;
  report: TrackFingeringReport;
  effort: number;
  hands: string;
}

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX"];
const roman = (n: number) => ROMAN[n] ?? String(n);

/** Slider that shows its value live while dragging but only commits on release. */
function PrefSlider({
  label,
  value,
  min,
  max,
  step,
  format,
  left,
  right,
  onCommit,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  left: string;
  right: string;
  onCommit: (v: number) => void;
  testId: string;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-xs text-muted" data-testid={`${testId}-value`}>
          {format(shown)}
        </span>
      </div>
      <Slider
        aria-label={label}
        data-testid={testId}
        min={min}
        max={max}
        step={step}
        value={[shown]}
        onValueChange={([v]) => v !== undefined && setDraft(v)}
        onValueCommit={([v]) => {
          if (v !== undefined) onCommit(v);
          setDraft(null);
        }}
      />
      <div className="flex justify-between text-[10px] text-muted/80">
        <span>{left}</span>
        <span>{right}</span>
      </div>
    </div>
  );
}

const openLabel = (v: number) => (v <= -0.5 ? "avoid" : v < -0.1 ? "slightly avoid" : v <= 0.1 ? "neutral" : v < 0.5 ? "slightly prefer" : "prefer");
const amountLabel = (v: number) => (v === 0 ? "off" : v < 0.35 ? "a little" : v < 0.7 ? "some" : v < 0.95 ? "strong" : "very strong");

export function FingeringPanel() {
  const song = useProjectStore((s) => s.song);
  const trackId = useProjectStore((s) => s.settings.selectedTrackId);
  const undo = useProjectStore((s) => s.undo);
  const prefs = useProjectStore((s) => s.fingeringPrefs);
  const setPrefs = useProjectStore((s) => s.setFingeringPrefs);
  const addFingerNumbers = useProjectStore((s) => s.addFingerNumbers);
  const replaceTrack = useProjectStore((s) => s.replaceTrack);
  const undoLast = useProjectStore((s) => s.undoLast);
  const track = song.tracks.find((t) => t.id === trackId) ?? song.tracks[0]!;
  const [open, setOpen] = useState(false);

  const fretted = track.notes.filter((n) => n.fret > track.capo);
  const withFinger = fretted.filter((n) => n.finger !== undefined).length;

  // Recomputed only when the dialog is open and a committed preference (or the song) changes.
  const options = useMemo<Option[]>(() => {
    if (!open) return [];
    const enginePrefs = toEnginePreferences(prefs);
    const suggestions = suggestTrackFingerings(song, track.id, enginePrefs, 4);
    const best = suggestions[0]?.neutralCost ?? 0;
    return suggestions.map((sg) => {
      const report = applyFingering(song, track.id, "reposition", enginePrefs, sg.result);
      const hands = sg.result.events.map((e) => e.handPosition).filter((h): h is number => h !== null);
      const lo = hands.length ? Math.min(...hands) : 0;
      const hi = hands.length ? Math.max(...hands) : 0;
      return {
        label: sg.label === "Best overall" && !isDefaultFingeringUi(prefs) ? "Best for your settings" : sg.label,
        report,
        effort: sg.neutralCost - best,
        hands: hands.length === 0 ? "open strings only" : lo === hi ? `position ${roman(lo)}` : `positions ${roman(lo)}–${roman(hi)}`,
      };
    });
  }, [open, prefs, song, track.id]);

  const commit = (patch: Partial<FingeringUiPrefs>) => setPrefs(patch);

  return (
    <section className="border-b border-border px-3 py-3" data-testid="fingering-panel">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Fingering</h2>
        {undo && (
          <Tip label={`Undo ${undo.label}`}>
            <Button size="sm" variant="ghost" className="h-6 px-1.5 text-xs" onClick={undoLast} data-testid="undo-button">
              <Undo2 /> Undo
            </Button>
          </Tip>
        )}
      </div>
      <p className="mb-2 text-xs text-muted" data-testid="finger-stats">
        {fretted.length === 0
          ? "No fretted notes in this track."
          : `${withFinger} of ${fretted.length} fretted notes have finger numbers.`}
      </p>
      <div className="flex flex-col gap-1.5">
        <Tip label="Choose a fretting finger for every fretted note. Strings and frets stay exactly as in the tab." side="right">
          <Button size="sm" onClick={() => addFingerNumbers(track.id)} disabled={fretted.length === 0} data-testid="add-fingers">
            <Hand /> Add finger numbers
          </Button>
        </Tip>
        <Tip label="Find other strings and frets for the same notes, with adjustable preferences." side="right">
          <Button size="sm" variant="outline" onClick={() => setOpen(true)} disabled={track.notes.length === 0} data-testid="reposition">
            <Route /> Re-finger positions…
          </Button>
        </Tip>
      </div>
      <p className="mt-2 text-[11px] text-muted/80">
        Tip: double-click a note in the tab to see other places to play it.
        {!isDefaultFingeringUi(prefs) && " Your fingering preferences are applied."}
      </p>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl" data-testid="reposition-dialog">
          <DialogHeader>
            <DialogTitle>Re-finger “{track.name}”</DialogTitle>
            <DialogDescription>
              Same notes, different places on the neck, ranked by overall effort (hand shifts, stretches, string jumps).
              Hammer-ons, pull-offs and slides stay where they are. You can undo this.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-5 rounded-md border border-border bg-panel-2/50 p-4 sm:grid-cols-2" data-testid="fingering-prefs">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted sm:col-span-2">
              <SlidersHorizontal className="h-3.5 w-3.5" /> Preferences
              {!isDefaultFingeringUi(prefs) && (
                <button
                  className="ml-auto flex items-center gap-1 font-normal normal-case tracking-normal text-muted hover:text-foreground"
                  onClick={() => setPrefs(DEFAULT_FINGERING_UI)}
                  data-testid="reset-prefs"
                >
                  <RotateCcw className="h-3 w-3" /> Reset
                </button>
              )}
            </div>
            <PrefSlider
              label="Open strings"
              testId="pref-open"
              value={prefs.openStrings}
              min={-1}
              max={1}
              step={0.1}
              format={openLabel}
              left="avoid"
              right="prefer"
              onCommit={(v) => commit({ openStrings: Math.round(v * 10) / 10 })}
            />
            <PrefSlider
              label="Target position"
              testId="pref-position"
              value={prefs.targetPosition}
              min={0}
              max={12}
              step={1}
              format={(v) => (v === 0 ? "automatic" : `position ${roman(v)} (fret ${v})`)}
              left="auto"
              right="XII"
              onCommit={(v) => commit({ targetPosition: v })}
            />
            <PrefSlider
              label="Stretches"
              testId="pref-stretch"
              value={prefs.stretches}
              min={0}
              max={1}
              step={0.05}
              format={(v) => (v < 0.2 ? "avoid" : v < 0.4 ? "only if needed" : v <= 0.6 ? "normal" : v < 0.9 ? "willingly" : "stretch freely")}
              left="avoid"
              right="freely"
              onCommit={(v) => commit({ stretches: v })}
            />
            <PrefSlider
              label="Familiar chord shapes"
              testId="pref-shapes"
              value={prefs.familiarShapes}
              min={0}
              max={1}
              step={0.05}
              format={amountLabel}
              left="ignore"
              right="strongly prefer"
              onCommit={(v) => commit({ familiarShapes: v })}
            />
          </div>

          <ul className="flex flex-col gap-2" data-testid="reposition-options">
            {options.map((o, i) => (
              <li key={o.label} className="flex items-center gap-3 rounded-md border border-border px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">
                    {o.label}
                    {i === 0 && <span className="ml-2 text-xs text-accent">easiest</span>}
                  </div>
                  <div className="text-xs text-muted">
                    {o.hands} · {o.report.changedPositions} note{o.report.changedPositions === 1 ? "" : "s"} move
                    {i > 0 && ` · +${o.effort.toFixed(1)} effort`}
                    {o.report.dropped > 0 && ` · ${o.report.dropped} unplayable`}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant={i === 0 ? "accent" : "default"}
                  disabled={o.report.changedPositions === 0 && o.report.fingered === withFinger}
                  onClick={() => {
                    replaceTrack(o.report.track, `re-fingering (${o.label})`);
                    setOpen(false);
                  }}
                  data-testid={`apply-${i}`}
                >
                  Apply
                </Button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </section>
  );
}
