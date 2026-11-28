"use client";

import { Settings } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tip } from "@/components/ui/tooltip";
import { useProjectStore, type LabelMode } from "@/stores/project-store";

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <Label>{label}</Label>
        {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

export function SettingsDialog() {
  const view = useProjectStore((s) => s.view);
  const setView = useProjectStore((s) => s.setView);
  const song = useProjectStore((s) => s.song);
  const selectedTrackId = useProjectStore((s) => s.settings.selectedTrackId);
  const setCapo = useProjectStore((s) => s.setCapo);
  const track = song.tracks.find((t) => t.id === selectedTrackId) ?? song.tracks[0]!;
  const [capoError, setCapoError] = useState<string | null>(null);

  return (
    <Dialog>
      <Tip label="Settings">
        <DialogTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="Settings">
            <Settings />
          </Button>
        </DialogTrigger>
      </Tip>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>View preferences are remembered in this browser.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <Row label="Left-handed" hint="Mirror the fretboard">
            <Switch checked={view.leftHanded} onCheckedChange={(v) => setView({ leftHanded: v })} aria-label="Left-handed" />
          </Row>
          <Row label="Marker labels">
            <ToggleGroup
              type="single"
              value={view.labelMode}
              onValueChange={(v) => v && setView({ labelMode: v as LabelMode })}
            >
              <ToggleGroupItem value="fret">Fret</ToggleGroupItem>
              <ToggleGroupItem value="note">Note</ToggleGroupItem>
              <ToggleGroupItem value="finger" className="p-0">
                <Tip label="Finger numbers come from the file (1 index … 4 pinky, T thumb); · means the file has none">
                  <span className="inline-flex h-full items-center px-2">Finger</span>
                </Tip>
              </ToggleGroupItem>
            </ToggleGroup>
          </Row>
          <Row label="Upcoming notes" hint="Show notes before they are played">
            <Switch checked={view.showUpcoming} onCheckedChange={(v) => setView({ showUpcoming: v })} aria-label="Upcoming notes" />
          </Row>
          <Row label={`Look-ahead: ${view.upcomingSeconds.toFixed(1)} s`}>
            <Slider
              className="w-40"
              min={0.5}
              max={4}
              step={0.25}
              value={[view.upcomingSeconds]}
              onValueChange={([v]) => v !== undefined && setView({ upcomingSeconds: v })}
              aria-label="Look-ahead seconds"
            />
          </Row>
          <Row label="String vibration">
            <Switch
              checked={view.stringVibration}
              onCheckedChange={(v) => setView({ stringVibration: v })}
              aria-label="String vibration"
            />
          </Row>
          <Row label={`Frets shown: ${view.visibleFrets}`} hint={`This track has ${track.fretCount} frets`}>
            <Slider
              className="w-40"
              min={12}
              max={Math.max(12, track.fretCount)}
              step={1}
              value={[Math.min(view.visibleFrets, track.fretCount)]}
              onValueChange={([v]) => v !== undefined && setView({ visibleFrets: v })}
              aria-label="Visible frets"
            />
          </Row>
          <div className="border-t border-border pt-4">
            <Row
              label={`Capo (${track.name}): ${track.capo === 0 ? "none" : `fret ${track.capo}`}`}
              hint="Tab numbers are shown relative to the capo"
            >
              <Slider
                className="w-40"
                min={0}
                max={12}
                step={1}
                value={[track.capo]}
                onValueChange={([v]) => {
                  if (v === undefined) return;
                  setCapoError(setCapo(track.id, v));
                }}
                aria-label="Capo"
              />
            </Row>
            {capoError && <p className="mt-2 text-xs text-danger">{capoError}</p>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
