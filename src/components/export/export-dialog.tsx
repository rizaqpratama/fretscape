"use client";

import { AlertTriangle, Download, Loader2, Video, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tip } from "@/components/ui/tooltip";
import {
  chooseCodecs,
  codecLabel,
  fitFrets,
  frameSize,
  outputDuration,
  outputTimeOf,
  type Aspect,
  type Container,
  type FrameRate,
  type Resolution,
} from "@/engine/export/plan";
import type { ExportAngle } from "@/engine/export/camera";
import { compileTimeline } from "@/engine/playback/timeline";
import { BACKGROUND_PRESETS, type Background, type BackgroundPreset } from "@/features/export/compositor";
import { probeCapabilities, type Capabilities } from "@/features/export/encode";
import { createExportFrameSource } from "@/features/export/frame-source";
import {
  exportTiming,
  layoutFor,
  renderAt,
  runExport,
  sceneFor,
  type EncoderChoice,
  type ExportPhase,
  type ExportResult,
  type ExportSettings,
} from "@/features/export/run-export";
import { getController } from "@/stores/player";
import { useProjectStore } from "@/stores/project-store";
import { ExportStage, type StageRenderer } from "./export-stage";

/** Read-only view of the last export, for e2e tests. */
export const exportDebug: { last: (ExportResult & { url: string }) | null; error: string | null; caps: Capabilities | null } = {
  last: null,
  error: null,
  caps: null,
};

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-xs text-muted">{label}</Label>
      {children}
      {hint && <p className="text-[11px] leading-snug text-muted">{hint}</p>}
    </div>
  );
}

function formatBytes(n: number): string {
  return n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`;
}

function formatSeconds(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.round(s % 60)).padStart(2, "0")}`;
}

const PHASE_LABEL: Record<ExportPhase, string> = {
  audio: "Rendering audio…",
  video: "Rendering and encoding frames…",
  finishing: "Finishing the file…",
};

export function ExportDialog() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Tip label="Export a video of the fretboard with audio (rendered on this device)">
        <DialogTrigger asChild>
          <Button size="sm" variant="outline" data-testid="export-video">
            <Video /> Export video
          </Button>
        </DialogTrigger>
      </Tip>
      {open && <ExportPanel onClose={() => setOpen(false)} />}
    </Dialog>
  );
}

function ExportPanel({ onClose }: { onClose: () => void }) {
  const song = useProjectStore((s) => s.song);
  const settings = useProjectStore((s) => s.settings);
  const view = useProjectStore((s) => s.view);
  const projectName = useProjectStore((s) => s.projectName);
  const track = song.tracks.find((t) => t.id === settings.selectedTrackId) ?? song.tracks[0]!;
  const timeline = useMemo(() => compileTimeline(song), [song]);
  const source = useMemo(() => createExportFrameSource(timeline), [timeline]);
  const loop = settings.loop;

  const [s, setS] = useState<ExportSettings>(() => ({
    aspect: "16:9",
    resolution: 1080,
    fps: 30,
    container: "mp4",
    encoder: "webcodecs",
    range: settings.loopEnabled && loop ? loop : null,
    speed: settings.speed,
    angle: "angled",
    frets: "fit",
    showTitle: true,
    title: projectName || song.title,
    subtitle: [song.artist, track.name].filter(Boolean).join(" · "),
    tab: true,
    brand: true,
    background: { preset: "studio", color: "#16181c", image: null, dim: 0.45 },
    metronome: false,
  }));
  const patch = (p: Partial<ExportSettings>) => setS((cur) => ({ ...cur, ...p }));
  const patchBg = (p: Partial<Background>) => setS((cur) => ({ ...cur, background: { ...cur.background, ...p } }));

  const { width, height } = frameSize(s.aspect, s.resolution);
  const [caps, setCaps] = useState<Capabilities | null>(null);
  useEffect(() => {
    let live = true;
    void probeCapabilities(width, height, s.fps).then((c) => {
      if (!live) return;
      exportDebug.caps = c;
      setCaps(c);
    });
    return () => {
      live = false;
    };
  }, [width, height, s.fps]);

  const choice = caps ? chooseCodecs(s.container, caps.video, caps.audio) : null;
  const webCodecsOk = !!caps?.webCodecs && (chooseCodecs("mp4", caps.video, caps.audio) || chooseCodecs("webm", caps.video, caps.audio));
  const encoder: EncoderChoice = caps && !webCodecsOk ? "mediarecorder" : s.encoder;
  const canExport = !!caps && (encoder === "webcodecs" ? !!choice : !!caps.mediaRecorder);

  const timing = exportTiming(timeline, s);
  // The 3D canvas is exactly the size of the band it is drawn into (no scaling, no distortion).
  const stageRect = layoutFor(s, track).stage;
  const trackNotes = timeline.byTrack.get(track.id) ?? [];
  const frets = s.frets === "fit" ? fitFrets(trackNotes, timing.rangeStart, timing.rangeEnd, track.fretCount) : view.visibleFrets;
  const duration = outputDuration(timing);

  // ── preview ──────────────────────────────────────────────────────────────
  const [stage, setStage] = useState<StageRenderer | null>(null);
  const onReady = useCallback((r: StageRenderer | null) => setStage(r), []);
  const outRef = useRef<HTMLCanvasElement>(null);
  const firstNote = trackNotes.find((n) => n.start >= timing.rangeStart)?.start ?? timing.rangeStart;
  const [previewAt, setPreviewAt] = useState<number | null>(null);
  const previewTau = Math.min(duration, previewAt ?? outputTimeOf(timing, firstNote) + 0.05);
  const [busy, setBusy] = useState<{ phase: ExportPhase; fraction: number } | null>(null);

  useEffect(() => {
    const out = outRef.current;
    if (!stage || !out || busy) return;
    const scene = sceneFor(s, timeline, track);
    out.width = scene.layout.width;
    out.height = scene.layout.height;
    const ctx = out.getContext("2d");
    if (ctx) renderAt(previewTau, timing, scene, source, stage, ctx);
  }, [stage, s, timeline, track, source, previewTau, timing, busy]);

  // ── export ───────────────────────────────────────────────────────────────
  const abortRef = useRef<AbortController | null>(null);
  const [result, setResult] = useState<(ExportResult & { url: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => () => void (result && URL.revokeObjectURL(result.url)), [result]);

  const start = async () => {
    if (!stage || !outRef.current || !caps) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setError(null);
    setResult(null);
    exportDebug.error = null;
    setBusy({ phase: "audio", fraction: 0 });
    // The studio's transport would compete for the CPU; pause it (the export has its own clock).
    if (getController().status === "playing") getController().pause();
    try {
      const r = await runExport({
        settings: { ...s, encoder },
        timeline,
        track,
        audible: (id) => getController().isAudible(id),
        caps,
        stage,
        source,
        out: outRef.current,
        signal: ac.signal,
        onProgress: (phase, fraction) => setBusy({ phase, fraction }),
      });
      const url = URL.createObjectURL(r.blob);
      const withUrl = { ...r, url };
      exportDebug.last = withUrl;
      setResult(withUrl);
      const a = document.createElement("a");
      a.href = url;
      a.download = r.fileName;
      a.click();
    } catch (e) {
      const cancelled = ac.signal.aborted;
      const msg = cancelled ? "Export cancelled." : e instanceof Error ? e.message : String(e);
      exportDebug.error = msg;
      if (!cancelled) console.error("[fretscape] export failed", e);
      setError(msg);
    } finally {
      abortRef.current = null;
      setBusy(null);
    }
  };

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    try {
      const image = await createImageBitmap(file);
      patchBg({ preset: "image", image });
    } catch {
      setError("That image could not be read.");
    }
  };

  const vertical = s.aspect === "9:16";
  const previewStyle = vertical ? { height: "min(56vh, 520px)" } : { width: "100%" };
  const sixtyNote = s.fps === 60 && encoder === "mediarecorder" ? "Real-time capture at 60 fps depends on this device keeping up." : undefined;

  return (
    <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto" data-testid="export-dialog" onInteractOutside={(e) => busy && e.preventDefault()}>
      <DialogHeader>
        <DialogTitle>Export video</DialogTitle>
        <DialogDescription>
          Rendered frame by frame on this device (nothing is uploaded). Picture and sound come from the same timeline, so they stay in
          sync at any speed.
        </DialogDescription>
      </DialogHeader>

      <ExportStage
        width={stageRect.w}
        height={stageRect.h}
        track={track}
        visibleFrets={frets}
        leftHanded={view.leftHanded}
        labelMode={view.labelMode}
        angle={s.angle}
        guitar={view.guitar}
        finish={view.finish}
        pickguard={view.pickguard}
        fingerboard={view.fingerboard}
        neckFrets={view.neckFrets}
        source={source}
        onReady={onReady}
      />

      <div className="grid gap-5 md:grid-cols-[1fr_300px]">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center justify-center rounded-md border border-border bg-black/40 p-2">
            <canvas ref={outRef} data-testid="export-preview" className="max-h-[56vh] max-w-full rounded" style={previewStyle} />
          </div>
          <div className="flex items-center gap-3">
            <span className="w-24 shrink-0 text-xs text-muted">Preview {formatSeconds(previewTau)}</span>
            <Slider
              aria-label="Preview position"
              min={0}
              max={Math.max(0.1, duration)}
              step={1 / 30}
              value={[previewTau]}
              onValueChange={([v]) => setPreviewAt(v ?? 0)}
              disabled={!!busy}
            />
            <span className="w-12 shrink-0 text-right text-xs text-muted">{formatSeconds(duration)}</span>
          </div>
          {busy && (
            <div className="flex flex-col gap-1" data-testid="export-progress">
              <div className="h-2 overflow-hidden rounded bg-panel-3">
                <div className="h-full bg-accent transition-[width]" style={{ width: `${Math.round(busy.fraction * 100)}%` }} />
              </div>
              <div className="flex items-center justify-between text-xs text-muted">
                <span>
                  {PHASE_LABEL[busy.phase]} {Math.round(busy.fraction * 100)}%
                </span>
                <Button size="sm" variant="ghost" onClick={() => abortRef.current?.abort()}>
                  <X /> Cancel
                </Button>
              </div>
            </div>
          )}
          {result && !busy && (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-panel-2 p-2 text-sm" data-testid="export-result">
              <a href={result.url} download={result.fileName} className="inline-flex items-center gap-1 font-medium text-accent hover:underline">
                <Download className="h-4 w-4" /> {result.fileName}
              </a>
              <span className="text-xs text-muted">
                {formatBytes(result.blob.size)} · {formatSeconds(result.duration)} ·{" "}
                {result.choice ? `${codecLabel(result.choice.video)} + ${codecLabel(result.choice.audio)}` : "MediaRecorder WebM"}
              </span>
            </div>
          )}
          {error && (
            <p className="flex items-center gap-1.5 text-sm text-red-400" data-testid="export-error">
              <AlertTriangle className="h-4 w-4" /> {error}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <Field label="Format">
            <ToggleGroup type="single" value={s.aspect} onValueChange={(v) => v && patch({ aspect: v as Aspect })} disabled={!!busy}>
              <ToggleGroupItem value="16:9">16:9</ToggleGroupItem>
              <ToggleGroupItem value="9:16">9:16</ToggleGroupItem>
              <ToggleGroupItem value="1:1">1:1</ToggleGroupItem>
            </ToggleGroup>
          </Field>
          <div className="flex gap-4">
            <Field label="Resolution">
              <ToggleGroup type="single" value={String(s.resolution)} onValueChange={(v) => v && patch({ resolution: Number(v) as Resolution })} disabled={!!busy}>
                <ToggleGroupItem value="720">720p</ToggleGroupItem>
                <ToggleGroupItem value="1080">1080p</ToggleGroupItem>
              </ToggleGroup>
            </Field>
            <Field label="Frame rate">
              <ToggleGroup type="single" value={String(s.fps)} onValueChange={(v) => v && patch({ fps: Number(v) as FrameRate })} disabled={!!busy}>
                <ToggleGroupItem value="30">30</ToggleGroupItem>
                <ToggleGroupItem value="60">60</ToggleGroupItem>
              </ToggleGroup>
            </Field>
          </div>
          <p className="-mt-2 text-[11px] text-muted">
            {width}×{height}
            {sixtyNote ? ` · ${sixtyNote}` : ""}
          </p>

          <Field
            label="File"
            hint={
              !caps
                ? "Checking what this browser can encode…"
                : encoder === "mediarecorder"
                  ? `Real-time recording (${caps.mediaRecorder ?? "unsupported"}). It takes as long as the video.`
                  : choice
                    ? `${codecLabel(choice.video)} video + ${codecLabel(choice.audio)} audio. ${choice.warnings.join(" ")}`
                    : `This browser cannot encode ${s.container.toUpperCase()} here.`
            }
          >
            <div className="flex gap-2">
              <ToggleGroup type="single" value={encoder === "mediarecorder" ? "webm" : s.container} onValueChange={(v) => v && patch({ container: v as Container })} disabled={!!busy || encoder === "mediarecorder"}>
                <ToggleGroupItem value="mp4" data-testid="container-mp4">
                  MP4
                </ToggleGroupItem>
                <ToggleGroupItem value="webm" data-testid="container-webm">
                  WebM
                </ToggleGroupItem>
              </ToggleGroup>
              <Select value={encoder} onValueChange={(v) => patch({ encoder: v as EncoderChoice })} disabled={!!busy}>
                <SelectTrigger className="h-8 flex-1 text-xs" aria-label="Encoder">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="webcodecs" disabled={!webCodecsOk}>
                    Fast (WebCodecs){webCodecsOk ? "" : " · unavailable"}
                  </SelectItem>
                  <SelectItem value="mediarecorder" disabled={!caps?.mediaRecorder}>
                    Real-time (MediaRecorder){caps?.mediaRecorder ? "" : " · unavailable"}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </Field>

          <Field label="Range">
            <ToggleGroup
              type="single"
              value={s.range ? "loop" : "song"}
              onValueChange={(v) => v && patch({ range: v === "loop" && loop ? loop : null })}
              disabled={!!busy}
            >
              <ToggleGroupItem value="song">Whole song</ToggleGroupItem>
              <ToggleGroupItem value="loop" disabled={!loop} data-testid="range-loop">
                {loop ? `Bars ${loop.startMeasure + 1}–${loop.endMeasure + 1}` : "Loop (none set)"}
              </ToggleGroupItem>
            </ToggleGroup>
          </Field>

          <Field label={`Speed ${Math.round(s.speed * 100)}%`}>
            <Slider aria-label="Export speed" min={0.25} max={1.5} step={0.05} value={[s.speed]} onValueChange={([v]) => patch({ speed: v ?? 1 })} disabled={!!busy} />
          </Field>

          <Field label="Camera">
            <ToggleGroup type="single" value={s.angle} onValueChange={(v) => v && patch({ angle: v as ExportAngle })} disabled={!!busy}>
              <ToggleGroupItem value="angled">Angled</ToggleGroupItem>
              <ToggleGroupItem value="top">Top-down</ToggleGroupItem>
            </ToggleGroup>
            <ToggleGroup type="single" value={s.frets} onValueChange={(v) => v && patch({ frets: v as "fit" | "all" })} disabled={!!busy}>
              <ToggleGroupItem value="fit">Fit to notes ({frets} frets)</ToggleGroupItem>
              <ToggleGroupItem value="all">Whole neck</ToggleGroupItem>
            </ToggleGroup>
          </Field>

          <Field label="Background">
            <div className="flex items-center gap-2">
              <Select
                value={s.background.preset}
                onValueChange={(v) => {
                  if (v === "image") document.getElementById("export-bg-file")?.click();
                  else patchBg({ preset: v as BackgroundPreset });
                }}
                disabled={!!busy}
              >
                <SelectTrigger className="h-8 flex-1 text-xs" aria-label="Background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BACKGROUND_PRESETS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {s.background.preset === "solid" && (
                <input
                  type="color"
                  aria-label="Background colour"
                  value={s.background.color}
                  onChange={(e) => patchBg({ color: e.target.value })}
                  className="h-8 w-10 cursor-pointer rounded border border-border bg-transparent"
                />
              )}
              <input id="export-bg-file" type="file" accept="image/*" className="hidden" onChange={(e) => void pickImage(e.target.files?.[0])} />
            </div>
            {s.background.preset === "image" && (
              <div className="mt-1 flex items-center gap-2">
                <span className="w-16 shrink-0 text-[11px] text-muted">Dim</span>
                <Slider aria-label="Dim background image" min={0} max={0.85} step={0.05} value={[s.background.dim]} onValueChange={([v]) => patchBg({ dim: v ?? 0.45 })} />
              </div>
            )}
          </Field>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="export-title-on">Title</Label>
              <Switch id="export-title-on" checked={s.showTitle} onCheckedChange={(v) => patch({ showTitle: v })} disabled={!!busy} />
            </div>
            {s.showTitle && (
              <>
                <input
                  aria-label="Video title"
                  value={s.title}
                  onChange={(e) => patch({ title: e.target.value })}
                  className="h-8 rounded-md border border-border bg-panel-2 px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <input
                  aria-label="Video subtitle"
                  placeholder="Subtitle (optional)"
                  value={s.subtitle}
                  onChange={(e) => patch({ subtitle: e.target.value })}
                  className="h-8 rounded-md border border-border bg-panel-2 px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </>
            )}
            <div className="flex items-center justify-between">
              <Label htmlFor="export-tab-on">Tab overlay</Label>
              <Switch id="export-tab-on" checked={s.tab} onCheckedChange={(v) => patch({ tab: v })} disabled={!!busy} />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="export-brand-on">“Made with Fretscape”</Label>
              <Switch id="export-brand-on" checked={s.brand} onCheckedChange={(v) => patch({ brand: v })} disabled={!!busy} />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="export-metronome-on">Metronome in audio</Label>
              <Switch id="export-metronome-on" checked={s.metronome} onCheckedChange={(v) => patch({ metronome: v })} disabled={!!busy} />
            </div>
          </div>

          <div className="mt-1 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={onClose} disabled={!!busy}>
              Close
            </Button>
            <Button size="sm" onClick={() => void start()} disabled={!canExport || !stage || !!busy} data-testid="export-start">
              {busy ? <Loader2 className="animate-spin" /> : <Video />} Export {formatSeconds(duration)}
            </Button>
          </div>
        </div>
      </div>
    </DialogContent>
  );
}
