"use client";

import { useEffect, useRef, useState } from "react";
import { measureAtTime, performanceRange } from "@/engine/playback/timeline";
import { getController } from "@/stores/player";
import { useProjectStore } from "@/stores/project-store";

/** Whole-song overview: click to seek, drag across measures to set a loop region. */
export function TimelineStrip() {
  const song = useProjectStore((s) => s.song);
  const loop = useProjectStore((s) => s.settings.loop);
  const loopEnabled = useProjectStore((s) => s.settings.loopEnabled);
  const setLoopRange = useProjectStore((s) => s.setLoopRange);
  const barRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);

  // song is a dependency so the timeline is recompiled first
  const timeline = getController().currentTimeline;
  const duration = timeline.duration;

  useEffect(() => {
    let raf = 0;
    const frame = () => {
      const t = getController().visualPosition().time;
      if (headRef.current) headRef.current.style.left = `${(t / Math.max(0.001, duration)) * 100}%`;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [duration, song]);

  const timeAt = (clientX: number) => {
    const r = barRef.current!.getBoundingClientRect();
    return Math.min(duration, Math.max(0, ((clientX - r.left) / r.width) * duration));
  };

  // Drag in performance measures; loops are stored as written measures.
  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const m = measureAtTime(timeline, timeAt(e.clientX)).index;
    setDrag({ from: m, to: m });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const m = measureAtTime(timeline, timeAt(e.clientX)).index;
    if (m !== drag.to) setDrag({ ...drag, to: m });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!drag) return;
    if (drag.from === drag.to) getController().seek(timeAt(e.clientX));
    else {
      const a = timeline.measures[Math.min(drag.from, drag.to)]!.written;
      const b = timeline.measures[Math.max(drag.from, drag.to)]!.written;
      setLoopRange(Math.min(a, b), Math.max(a, b));
    }
    setDrag(null);
  };

  const pct = (t: number) => `${(t / Math.max(0.001, duration)) * 100}%`;
  const looped = loop ? performanceRange(timeline, loop.startMeasure, loop.endMeasure) : null;
  const region = drag
    ? { a: Math.min(drag.from, drag.to), b: Math.max(drag.from, drag.to) }
    : looped
      ? { a: looped.first.index, b: looped.last.index }
      : null;
  const step = Math.max(1, Math.ceil(timeline.measures.length / 24));

  return (
    <div className="px-3 pb-1 pt-2">
      <div
        ref={barRef}
        data-testid="timeline"
        className="relative h-7 cursor-pointer touch-none overflow-hidden rounded bg-panel-2"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        title="Click to seek · drag across measures to loop them"
      >
        {timeline.measures.map((m) => (
          <div
            key={m.index}
            className="absolute top-0 h-full border-l border-[#2f333a]"
            style={{ left: pct(m.start), width: pct(m.end - m.start) }}
          >
            {m.index % step === 0 && (
              <span className="absolute left-1 top-0.5 text-[9px] leading-none text-muted">
                {m.written + 1}
                {m.pass > 1 ? `′` : ""}
              </span>
            )}
          </div>
        ))}
        {region && timeline.measures[region.a] && timeline.measures[region.b] && (
          <div
            data-testid="timeline-loop"
            className={`absolute top-0 h-full border-x-2 border-accent ${loopEnabled || drag ? "bg-accent/25" : "bg-accent/10"}`}
            style={{
              left: pct(timeline.measures[region.a]!.start),
              width: pct(timeline.measures[region.b]!.end - timeline.measures[region.a]!.start),
            }}
          />
        )}
        <div ref={headRef} className="pointer-events-none absolute top-0 h-full w-0.5 bg-foreground" />
      </div>
    </div>
  );
}
