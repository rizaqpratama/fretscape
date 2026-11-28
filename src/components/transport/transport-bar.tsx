"use client";

import {
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Square,
  Timer,
  Volume2,
  X,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Tip } from "@/components/ui/tooltip";
import { measureAtTime } from "@/engine/playback/timeline";
import { formatTime } from "@/lib/utils";
import { getController } from "@/stores/player";
import { useProjectStore } from "@/stores/project-store";

const SPEED_PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

/** Metronome icon (lucide has none). */
function MetronomeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 3h6l4 18H5L9 3z" />
      <path d="M12 15l5-8" />
      <path d="M7 16h10" />
    </svg>
  );
}

export function TransportBar() {
  const status = useProjectStore((s) => s.status);
  const settings = useProjectStore((s) => s.settings);
  const togglePlay = useProjectStore((s) => s.togglePlay);
  const stop = useProjectStore((s) => s.stop);
  const stepMeasure = useProjectStore((s) => s.stepMeasure);
  const setSpeed = useProjectStore((s) => s.setSpeed);
  const setMetronome = useProjectStore((s) => s.setMetronome);
  const setCountIn = useProjectStore((s) => s.setCountIn);
  const setLoopEnabled = useProjectStore((s) => s.setLoopEnabled);
  const clearLoop = useProjectStore((s) => s.clearLoop);
  const setMasterVolume = useProjectStore((s) => s.setMasterVolume);
  const song = useProjectStore((s) => s.song);

  const timeRef = useRef<HTMLSpanElement>(null);
  const posRef = useRef<HTMLSpanElement>(null);
  const bpmRef = useRef<HTMLSpanElement>(null);
  const countRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf = 0;
    const frame = () => {
      const c = getController();
      const pos = c.visualPosition();
      const tl = c.currentTimeline;
      const m = measureAtTime(tl, pos.time);
      const beatTicks = (4 * tl.song.ticksPerQuarterNote) / m.denominator;
      const beat = Math.floor((pos.tick - m.startTick) / beatTicks) + 1;
      const bpm = tl.tempoMap.bpmAtTick(pos.tick);
      if (timeRef.current) timeRef.current.textContent = `${formatTime(pos.time)} / ${formatTime(tl.duration)}`;
      if (posRef.current)
        posRef.current.textContent = `${m.written + 1}.${Math.min(beat, m.numerator)}${m.pass > 1 ? ` (×${m.pass})` : ""}`;
      if (bpmRef.current)
        bpmRef.current.textContent =
          c.speed === 1 ? `${Math.round(bpm)}` : `${Math.round(bpm * c.speed)} (${Math.round(bpm)})`;
      if (countRef.current) countRef.current.textContent = pos.countingIn ? `Count-in ${pos.countInBeat}` : "";
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [song]);

  const playing = status === "playing";
  const loopLabel = settings.loop
    ? settings.loop.startMeasure === settings.loop.endMeasure
      ? `m${settings.loop.startMeasure + 1}`
      : `m${settings.loop.startMeasure + 1}–${settings.loop.endMeasure + 1}`
    : null;

  return (
    <div className="flex h-14 shrink-0 items-center gap-3 border-t border-border bg-panel px-3" data-testid="transport">
      <div className="flex items-center gap-1">
        <Tip label="Previous measure (←)">
          <Button size="icon" variant="ghost" onClick={() => stepMeasure(-1)} aria-label="Previous measure">
            <SkipBack />
          </Button>
        </Tip>
        <Tip label={playing ? "Pause (Space)" : "Play (Space)"}>
          <Button
            size="icon"
            variant="accent"
            className="h-10 w-10 rounded-full"
            onClick={() => void togglePlay()}
            aria-label={playing ? "Pause" : "Play"}
            data-testid="play-button"
          >
            {playing ? <Pause /> : <Play className="translate-x-px" />}
          </Button>
        </Tip>
        <Tip label="Stop (Home)">
          <Button size="icon" variant="ghost" onClick={stop} aria-label="Stop">
            <Square />
          </Button>
        </Tip>
        <Tip label="Next measure (→)">
          <Button size="icon" variant="ghost" onClick={() => stepMeasure(1)} aria-label="Next measure">
            <SkipForward />
          </Button>
        </Tip>
      </div>

      <div className="flex min-w-[150px] flex-col leading-tight">
        <span ref={timeRef} className="font-mono text-sm tabular-nums" data-testid="timestamp">
          0:00.0
        </span>
        <span className="text-[11px] text-muted">
          bar <span ref={posRef} className="font-mono tabular-nums" data-testid="bar-beat" /> ·{" "}
          <span ref={bpmRef} className="font-mono tabular-nums" data-testid="bpm" /> bpm{" "}
          <span ref={countRef} className="font-semibold text-accent" />
        </span>
      </div>

      <div className="mx-1 h-8 w-px bg-border" />

      <div className="flex items-center gap-2">
        <span className="text-xs text-muted">Speed</span>
        <Slider
          aria-label="Playback speed"
          className="w-28"
          min={25}
          max={200}
          step={5}
          value={[Math.round(settings.speed * 100)]}
          onValueChange={([v]) => v !== undefined && setSpeed(v / 100)}
        />
        <select
          aria-label="Speed preset"
          data-testid="speed-select"
          className="h-7 rounded border border-border bg-panel-2 px-1 font-mono text-xs tabular-nums"
          value={SPEED_PRESETS.includes(settings.speed) ? String(settings.speed) : "custom"}
          onChange={(e) => e.target.value !== "custom" && setSpeed(Number(e.target.value))}
        >
          {!SPEED_PRESETS.includes(settings.speed) && <option value="custom">{Math.round(settings.speed * 100)}%</option>}
          {SPEED_PRESETS.map((s) => (
            <option key={s} value={s}>
              {s * 100}%
            </option>
          ))}
        </select>
      </div>

      <div className="mx-1 h-8 w-px bg-border" />

      <div className="flex items-center gap-1">
        <Tip label="Metronome (M)">
          <Button
            size="icon"
            variant="ghost"
            pressed={settings.metronome}
            onClick={() => setMetronome(!settings.metronome)}
            aria-label="Metronome"
          >
            <MetronomeIcon />
          </Button>
        </Tip>
        <Tip label="One-measure count-in before playback">
          <Button
            size="icon"
            variant="ghost"
            pressed={settings.countIn}
            onClick={() => setCountIn(!settings.countIn)}
            aria-label="Count-in"
          >
            <Timer />
          </Button>
        </Tip>
        <Tip label={loopLabel ? `Loop ${loopLabel} (L)` : "Loop the current measure (L) — or shift-click measures / drag the timeline"}>
          <Button
            size={loopLabel ? "default" : "icon"}
            variant="ghost"
            pressed={settings.loopEnabled}
            onClick={() => setLoopEnabled(!settings.loopEnabled)}
            aria-label="Loop"
            data-testid="loop-button"
          >
            <Repeat />
            {loopLabel && <span className="font-mono text-xs">{loopLabel}</span>}
          </Button>
        </Tip>
        {settings.loop && (
          <Tip label="Clear loop region">
            <Button size="icon-sm" variant="ghost" onClick={clearLoop} aria-label="Clear loop">
              <X />
            </Button>
          </Tip>
        )}
      </div>

      <div className="ml-auto flex items-center gap-2">
        <Volume2 className="h-4 w-4 text-muted" />
        <Slider
          aria-label="Master volume"
          className="w-24"
          min={0}
          max={100}
          value={[Math.round(settings.masterVolume * 100)]}
          onValueChange={([v]) => v !== undefined && setMasterVolume(v / 100)}
        />
      </div>
    </div>
  );
}
