"use client";

import { Download, FileUp, FolderOpen, Guitar, Loader2, Save, Video } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tip } from "@/components/ui/tooltip";
import { findPreset, TUNING_PRESETS, tuningFromNames, tuningLabel } from "@/engine/fretboard/tuning";
import { GUITAR_PRO_EXTENSIONS, MUSICXML_EXTENSIONS } from "@/parsers/guitar-pro";
import { useProjectStore } from "@/stores/project-store";
import { OpenProjectDialog } from "./open-project-dialog";
import { PasteTabDialog } from "./paste-tab-dialog";
import { SettingsDialog } from "./settings-dialog";

const ACCEPT = [...GUITAR_PRO_EXTENSIONS, ...MUSICXML_EXTENSIONS, ".mid", ".midi", ".txt", ".tab", ".json"].join(",");

export function Toolbar() {
  const fileRef = useRef<HTMLInputElement>(null);
  const projectName = useProjectStore((s) => s.projectName);
  const dirty = useProjectStore((s) => s.dirty);
  const busy = useProjectStore((s) => s.busy);
  const song = useProjectStore((s) => s.song);
  const selectedTrackId = useProjectStore((s) => s.settings.selectedTrackId);
  const importFile = useProjectStore((s) => s.importFile);
  const saveProject = useProjectStore((s) => s.saveProject);
  const setProjectName = useProjectStore((s) => s.setProjectName);
  const exportProjectJson = useProjectStore((s) => s.exportProjectJson);
  const retuneTrack = useProjectStore((s) => s.retuneTrack);
  const track = song.tracks.find((t) => t.id === selectedTrackId) ?? song.tracks[0]!;
  const preset = findPreset(track.tuning);
  const sixString = track.tuning.length === 6;

  const download = () => {
    const { fileName, text } = exportProjectJson();
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-panel px-3" data-testid="toolbar">
      <div className="mr-2 flex items-center gap-2 font-semibold tracking-tight">
        <Guitar className="h-5 w-5 text-accent" />
        <span>Fretscape</span>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        data-testid="file-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importFile(f);
          e.target.value = "";
        }}
      />
      <Tip label="Import Guitar Pro (.gp, .gp5, .gpx…), MIDI (positions are generated), ASCII tab (.txt/.tab), MusicXML (experimental) or a Fretscape .json project">
        <Button size="sm" onClick={() => fileRef.current?.click()} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <FileUp />} Import
        </Button>
      </Tip>
      <PasteTabDialog />
      <OpenProjectDialog>
        <Button size="sm" variant="ghost">
          <FolderOpen /> Open
        </Button>
      </OpenProjectDialog>
      <Tip label="Save to this browser (IndexedDB)">
        <Button size="sm" variant="ghost" onClick={() => void saveProject()} data-testid="save-button">
          <Save /> Save
        </Button>
      </Tip>
      <Tip label="Download the project as a .json file">
        <Button size="icon-sm" variant="ghost" onClick={download} aria-label="Export project JSON">
          <Download />
        </Button>
      </Tip>

      <div className="mx-2 flex min-w-0 flex-1 items-center justify-center gap-2">
        <input
          aria-label="Project title"
          data-testid="project-title"
          className="w-full max-w-xs truncate rounded border border-transparent bg-transparent px-2 py-1 text-center text-sm font-medium hover:border-border focus:border-border focus:outline-none"
          value={projectName}
          onChange={(e) => setProjectName(e.target.value)}
        />
        {dirty && <span className="text-xs text-muted" title="Unsaved changes">●</span>}
      </div>

      <Tip label="Retune this track. Fret positions are kept, pitches change (e.g. play an E♭ tab on an E-standard guitar).">
        <div>
          <Select
            value={preset?.id ?? "custom"}
            disabled={!sixString}
            onValueChange={(id) => {
              const p = TUNING_PRESETS.find((x) => x.id === id);
              if (p) retuneTrack(track.id, tuningFromNames(p.notes));
            }}
          >
            <SelectTrigger className="h-7 w-48 text-xs" aria-label="Guitar tuning">
              <SelectValue>{preset ? preset.name : tuningLabel(track.tuning)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {!preset && <SelectItem value="custom">{tuningLabel(track.tuning)}</SelectItem>}
              {TUNING_PRESETS.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Tip>
      <SettingsDialog />
      <Tip label="Video export is planned for Phase 4 — not available yet">
        <span>
          <Button size="sm" variant="outline" disabled aria-label="Export video (planned)">
            <Video /> Export video
          </Button>
        </span>
      </Tip>
    </header>
  );
}
