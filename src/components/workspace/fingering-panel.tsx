"use client";

import { Hand, Route, Undo2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tip } from "@/components/ui/tooltip";
import { applyFingering, suggestTrackFingerings, type TrackFingeringReport } from "@/engine/fingering";
import { useProjectStore } from "@/stores/project-store";

interface Option {
  label: string;
  report: TrackFingeringReport;
  effort: number;
  hands: string;
}

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX"];

export function FingeringPanel() {
  const song = useProjectStore((s) => s.song);
  const trackId = useProjectStore((s) => s.settings.selectedTrackId);
  const undo = useProjectStore((s) => s.undo);
  const addFingerNumbers = useProjectStore((s) => s.addFingerNumbers);
  const replaceTrack = useProjectStore((s) => s.replaceTrack);
  const undoLast = useProjectStore((s) => s.undoLast);
  const track = song.tracks.find((t) => t.id === trackId) ?? song.tracks[0]!;
  const [options, setOptions] = useState<Option[] | null>(null);

  const fretted = track.notes.filter((n) => n.fret > track.capo);
  const withFinger = fretted.filter((n) => n.finger !== undefined).length;

  const openReposition = () => {
    const suggestions = suggestTrackFingerings(song, track.id, {}, 4);
    const best = suggestions[0]?.neutralCost ?? 0;
    setOptions(
      suggestions.map((sg) => {
        const report = applyFingering(song, track.id, "reposition", {}, sg.result);
        const hands = sg.result.events.map((e) => e.handPosition).filter((h): h is number => h !== null);
        const lo = hands.length ? Math.min(...hands) : 0;
        const hi = hands.length ? Math.max(...hands) : 0;
        return {
          label: sg.label,
          report,
          effort: sg.neutralCost - best,
          hands: hands.length === 0 ? "open strings only" : lo === hi ? `position ${ROMAN[lo] ?? lo}` : `positions ${ROMAN[lo] ?? lo}–${ROMAN[hi] ?? hi}`,
        };
      }),
    );
  };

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
        <Tip label="Find other strings and frets for the same notes (e.g. open position vs. 7th position)." side="right">
          <Button size="sm" variant="outline" onClick={openReposition} disabled={track.notes.length === 0} data-testid="reposition">
            <Route /> Re-finger positions…
          </Button>
        </Tip>
      </div>
      <p className="mt-2 text-[11px] text-muted/80">Tip: double-click a note in the tab to see other places to play it.</p>

      <Dialog open={options !== null} onOpenChange={(o) => !o && setOptions(null)}>
        <DialogContent data-testid="reposition-dialog">
          <DialogHeader>
            <DialogTitle>Re-finger “{track.name}”</DialogTitle>
            <DialogDescription>
              Same notes, different places on the neck. Ranked by overall effort (hand shifts, stretches, string jumps).
              Hammer-ons, pull-offs and slides stay where they are. You can undo this.
            </DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-2">
            {options?.map((o, i) => (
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
                    setOptions(null);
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
