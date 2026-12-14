"use client";

import { Headphones, Mic, MicOff, Timer } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tip } from "@/components/ui/tooltip";
import type { FeedbackSummary } from "@/engine/feedback/feedback";
import { midiToName } from "@/engine/music/pitch";
import { cn } from "@/lib/utils";
import { useListenStore } from "@/stores/listen-store";
import { useProjectStore } from "@/stores/project-store";

/** Drives scoring every animation frame while the microphone is on (mounted once). */
export function ListenDriver() {
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      useListenStore.getState().tick();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return null;
}

function Tuner() {
  const tuner = useListenStore((s) => s.tuner);
  const nearest = tuner.midi === null ? null : Math.round(tuner.midi);
  const cents = tuner.midi === null ? 0 : Math.round((tuner.midi - nearest!) * 100);
  const inTune = Math.abs(cents) <= 5;
  // Level meter: −60 dBFS … 0 dBFS.
  const level = Math.max(0, Math.min(1, (tuner.levelDb + 60) / 60));
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border bg-panel-2/50 p-3" data-testid="tuner">
      <div className="flex items-end justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted">Tuner</span>
        <span className="font-mono text-[11px] text-muted">{tuner.levelDb > -119 ? `${Math.round(tuner.levelDb)} dBFS` : "—"}</span>
      </div>
      <div className="flex items-baseline gap-3">
        <span className={cn("w-20 text-4xl font-semibold tabular-nums", inTune && nearest !== null && "text-[#6bdc8b]")} data-testid="tuner-note">
          {nearest === null ? "—" : midiToName(nearest)}
        </span>
        <span className="font-mono text-sm text-muted" data-testid="tuner-cents">
          {nearest === null ? "" : `${cents > 0 ? "+" : ""}${cents} ¢`}
        </span>
      </div>
      <div className="relative h-2 rounded bg-panel-3" aria-label="Cents off">
        <div className="absolute left-1/2 top-0 h-full w-px bg-foreground/60" />
        {nearest !== null && (
          <div
            className={cn("absolute top-0 h-full w-1.5 -translate-x-1/2 rounded", inTune ? "bg-[#6bdc8b]" : "bg-accent")}
            style={{ left: `${50 + Math.max(-50, Math.min(50, cents))}%` }}
          />
        )}
      </div>
      <div className="h-1.5 overflow-hidden rounded bg-panel-3" aria-label="Input level">
        <div className={cn("h-full", level > 0.92 ? "bg-danger" : "bg-accent-2")} style={{ width: `${level * 100}%` }} />
      </div>
    </div>
  );
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function Summary({ s, title }: { s: FeedbackSummary; title?: string }) {
  const tendency =
    Math.abs(s.meanOffsetMs) < 15 ? "Right on the beat" : s.meanOffsetMs > 0 ? `${s.meanOffsetMs} ms late on average` : `${-s.meanOffsetMs} ms early on average`;
  return (
    <div className="flex flex-col gap-2" data-testid="feedback-summary">
      {title && <div className="text-xs text-muted">{title}</div>}
      <div className="flex items-baseline gap-4">
        <span className="text-3xl font-semibold tabular-nums" data-testid="feedback-score">
          {s.score}
        </span>
        <span className="text-xs text-muted">
          score · {pct(s.onTime)} on time · {pct(s.pitchAccuracy)} right notes
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5 text-[11px]">
        {(
          [
            ["correct", s.correct, "bg-[#6bdc8b]/20 text-[#6bdc8b]"],
            ["early", s.early, "bg-accent/20 text-accent"],
            ["late", s.late, "bg-accent/20 text-accent"],
            ["wrong note", s.wrongPitch, "bg-danger/20 text-danger"],
            ["missed", s.missed, "bg-panel-3 text-muted"],
            ["extra", s.extra, "bg-panel-3 text-muted"],
          ] as const
        ).map(([label, n, cls]) => (
          <span key={label} className={cn("rounded px-1.5 py-0.5", cls)}>
            {n} {label}
          </span>
        ))}
        {s.notScored > 0 && <span className="rounded bg-panel-3 px-1.5 py-0.5 text-muted">{s.notScored} chord notes not scored</span>}
      </div>
      {s.correct + s.early + s.late > 1 && (
        <div className="text-xs text-muted">
          Timing: {tendency} · consistency ±{s.spreadMs} ms
        </div>
      )}
    </div>
  );
}

export function ListenPanel() {
  const st = useListenStore();
  const song = useProjectStore((s) => s.song);
  const trackId = useProjectStore((s) => s.settings.selectedTrackId);
  const track = song.tracks.find((t) => t.id === trackId) ?? song.tracks[0]!;
  const on = st.status === "on";

  return (
    <div className="flex h-full min-h-0" data-testid="listen-panel">
      <div className="flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-r border-border p-3">
        <div className="flex items-center gap-2">
          {on ? (
            <Button size="sm" variant="outline" onClick={st.disable} data-testid="mic-off">
              <MicOff /> Stop listening
            </Button>
          ) : (
            <Button size="sm" variant="accent" onClick={() => void st.enable()} disabled={st.status === "starting"} data-testid="mic-on">
              <Mic /> {st.status === "starting" ? "Starting…" : "Listen to my guitar"}
            </Button>
          )}
        </div>
        {st.error && (
          <p className="text-xs text-danger" role="alert">
            {st.error}
          </p>
        )}
        {on && st.devices.length > 1 && (
          <select
            aria-label="Input device"
            className="h-8 rounded-md border border-border bg-panel-2 px-2 text-xs"
            value={st.deviceId ?? ""}
            onChange={(e) => void st.setDevice(e.target.value || null)}
          >
            <option value="">Default input</option>
            {st.devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label}
              </option>
            ))}
          </select>
        )}
        {on && <div className="truncate text-[11px] text-muted">Input: {st.deviceLabel}</div>}
        {on && <Tuner />}
        <p className="flex items-start gap-1.5 text-[11px] leading-snug text-muted">
          <Headphones className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Use headphones, or keep the scored track muted, so the microphone hears your guitar and not the playback.
        </p>
      </div>

      <div className="flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-r border-border p-3" data-testid="calibration">
        <div className="text-xs font-semibold uppercase tracking-wider text-muted">Latency</div>
        <div className="text-sm">
          <span className="font-mono text-lg tabular-nums" data-testid="latency-value">
            {st.latencyMs} ms
          </span>{" "}
          <span className="text-xs text-muted">{st.calibrated ? "calibrated" : "default, not calibrated"}</span>
        </div>
        <p className="text-[11px] leading-snug text-muted">
          Sound takes time to leave the speakers and come back through the input. Calibrate once per setup: Fretscape plays 8 clicks
          and listens. With headphones, play a muted string on each click instead.
        </p>
        <Button size="sm" onClick={() => void st.calibrate()} disabled={!on || st.calibration.phase === "running"} data-testid="calibrate">
          <Timer /> {st.calibration.phase === "running" ? "Listening…" : "Calibrate"}
        </Button>
        {st.calibration.message && (
          <p className={cn("text-xs", st.calibration.phase === "failed" ? "text-danger" : "text-muted")} data-testid="calibration-message">
            {st.calibration.message}
          </p>
        )}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs">Fine-tune</span>
          <Slider aria-label="Latency" min={0} max={400} step={5} value={[st.latencyMs]} onValueChange={([v]) => v !== undefined && st.setLatencyMs(v)} />
        </div>
        <label className="flex items-center justify-between gap-2 text-xs">
          <span>Mute “{track.name}” while scoring</span>
          <Switch checked={st.muteScored} onCheckedChange={st.setMuteScored} aria-label="Mute scored track" />
        </label>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-3" data-testid="feedback-results">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted">Play along: {track.name}</div>
          {st.takes.length > 0 && (
            <Tip label="Clear results and tab colours">
              <button className="text-xs text-muted hover:text-foreground" onClick={st.clearResults}>
                Clear
              </button>
            </Tip>
          )}
        </div>
        {st.take ? (
          <Summary s={st.take} title="This take" />
        ) : (
          <p className="text-sm text-muted">
            {on
              ? "Press play and play the selected track along with the music. Notes turn green, yellow (early/late) or red in the tab."
              : "Turn on the microphone (or an audio interface) to get feedback on what you play."}
          </p>
        )}
        {st.takes.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted">Recent takes</div>
            <ul className="flex flex-col gap-1" data-testid="takes">
              {st.takes.map((t) => (
                <li key={t.at} className="flex items-center gap-3 rounded border border-border px-2 py-1 text-xs">
                  <span className="w-8 font-mono text-sm tabular-nums">{t.summary.score}</span>
                  <span className="text-muted">
                    {t.trackName} · {Math.round(t.speed * 100)}% · {t.summary.correct}/{t.summary.scored} on time ·{" "}
                    {t.summary.meanOffsetMs > 0 ? "+" : ""}
                    {t.summary.meanOffsetMs} ms
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="mt-auto text-[10px] leading-snug text-muted/80">
          Single notes are judged by exact pitch (YIN); chords are judged by pitch class (FFT harmonic salience). Strings and picking
          direction are not judged, and very fast legato or heavy distortion can confuse detection.
        </p>
      </div>
    </div>
  );
}
