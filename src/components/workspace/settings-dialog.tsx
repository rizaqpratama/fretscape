"use client";

import { Settings } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tip } from "@/components/ui/tooltip";
import { SOUND_BANKS, type SoundBank } from "@/engine/audio/audio-engine";
import {
  FINGERBOARDS,
  FINISHES,
  PICKGUARDS,
  type BodyFinish,
  type FingerboardWood,
  type GuitarStyle,
  type PickguardColor,
} from "@/engine/fretboard/body-styles";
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
          <Row label="Sound" hint="Playback instrument (CC0 samples or synth)">
            <Select value={view.soundBank} onValueChange={(v) => setView({ soundBank: v as SoundBank })}>
              <SelectTrigger className="h-8 w-52 text-xs" aria-label="Sound bank">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(SOUND_BANKS).map(([id, b]) => (
                  <SelectItem key={id} value={id}>
                    {b.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
          <Row label="Guitar" hint="Body style of the 3D guitar">
            <Select
              value={view.guitar}
              onValueChange={(v) => {
                const guitar = v as GuitarStyle;
                setView({ guitar, ...(guitar === "single-cut" ? { neckFrets: 24 } : {}) });
              }}
            >
              <SelectTrigger className="h-8 w-48 text-xs" aria-label="Guitar body">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="s-style">S-style (double cutaway)</SelectItem>
                <SelectItem value="t-style">T-style (single cutaway)</SelectItem>
                <SelectItem value="single-cut">Carved single-cut (24 frets)</SelectItem>
                <SelectItem value="acoustic">Acoustic dreadnought</SelectItem>
                <SelectItem value="classic">Simple</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          {view.guitar !== "classic" && (
            <>
              <Row label="Finish">
                <Select value={view.finish} onValueChange={(v) => setView({ finish: v as BodyFinish })}>
                  <SelectTrigger className="h-8 w-48 text-xs" aria-label="Body finish">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(FINISHES).map(([id, f]) => (
                      <SelectItem key={id} value={id}>
                        {f.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Row>
              <Row label="Pickguard">
                <ToggleGroup type="single" value={view.pickguard} onValueChange={(v) => v && setView({ pickguard: v as PickguardColor })}>
                  {Object.entries(PICKGUARDS).map(([id, p]) => (
                    <ToggleGroupItem key={id} value={id}>
                      {p.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </Row>
              <Row label="Fingerboard">
                <ToggleGroup
                  type="single"
                  value={view.fingerboard}
                  onValueChange={(v) => v && setView({ fingerboard: v as FingerboardWood })}
                >
                  {Object.entries(FINGERBOARDS).map(([id, f]) => (
                    <ToggleGroupItem key={id} value={id}>
                      {f.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </Row>
              <Row label="Neck frets">
                <ToggleGroup
                  type="single"
                  value={String(view.neckFrets)}
                  onValueChange={(v) => v && setView({ neckFrets: Number(v) as 22 | 24 })}
                >
                  <ToggleGroupItem value="22">22</ToggleGroupItem>
                  <ToggleGroupItem value="24">24</ToggleGroupItem>
                </ToggleGroup>
              </Row>
            </>
          )}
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
          <Row label={`Frets shown: ${view.visibleFrets}`} hint={
              view.guitar === "classic"
                ? `This track has ${track.fretCount} frets`
                : "How much of the neck the camera frames (this guitar has 22 frets)"
            }>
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
