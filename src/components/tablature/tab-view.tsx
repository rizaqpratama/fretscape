"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { midiToName } from "@/engine/music/pitch";
import type { Direction, NoteEvent, Song, Track } from "@/engine/music/schema";
import type { NoteWindow } from "@/engine/playback/note-index";
import { toWrittenTick } from "@/engine/playback/timeline";
import { techniqueSymbol } from "@/engine/techniques/registry";
import { getController } from "@/stores/player";
import { useListenStore } from "@/stores/listen-store";
import { useProjectStore } from "@/stores/project-store";
import type { Verdict } from "@/engine/feedback/feedback";

const FB_CLASS: Partial<Record<Verdict, string>> = {
  correct: "fb-correct",
  early: "fb-timing",
  late: "fb-timing",
  "wrong-pitch": "fb-wrong",
  missed: "fb-missed",
};
const FB_CLASSES = ["fb-correct", "fb-timing", "fb-wrong", "fb-missed"];
import { NoteAlternatives } from "./note-alternatives";
import { boxAtTick, layoutTab, TAB, tickToX, type MeasureBox, type TabLayout } from "./tab-layout";

/** Proportional-time SVG tablature with an imperatively driven cursor. */
export function TabView() {
  const song = useProjectStore((s) => s.song);
  const trackId = useProjectStore((s) => s.settings.selectedTrackId);
  const loop = useProjectStore((s) => s.settings.loop);
  const loopEnabled = useProjectStore((s) => s.settings.loopEnabled);
  const anchor = useProjectStore((s) => s.selectionAnchor);
  const selectMeasure = useProjectStore((s) => s.selectMeasure);
  const track = song.tracks.find((t) => t.id === trackId) ?? song.tracks[0]!;

  const scrollRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(900);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(() => layoutTab(song, track, width), [song, track, width]);
  const [popover, setPopover] = useState<{ noteId: string; x: number; y: number } | null>(null);
  // Close the popover when the song or track changes underneath it.
  const [popoverKey, setPopoverKey] = useState(`${song.id}|${track.id}`);
  if (popoverKey !== `${song.id}|${track.id}`) {
    setPopoverKey(`${song.id}|${track.id}`);
    setPopover(null);
  }

  /** Double-click a note to see alternative positions (single click still seeks). */
  const onDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    let best: { id: string; x: number; y: number; d: number } | null = null;
    for (const n of track.notes) {
      const box = boxAtTick(layout, n.startTick);
      const x = tickToX(box, n.startTick);
      const y = box.y + TAB.rowTop + n.string * TAB.lineGap;
      const d = Math.hypot(px - x, py - y);
      if (d < 12 && (!best || d < best.d)) best = { id: n.id, x, y, d };
    }
    if (best) setPopover({ noteId: best.id, x: best.x, y: best.y });
  };

  // Cursor + active-note highlighting, driven by the transport clock.
  useEffect(() => {
    const svg = svgRef.current;
    const cursor = cursorRef.current;
    const scroller = scrollRef.current;
    if (!svg || !cursor || !scroller) return;
    const elements = new Map<string, Element>();
    svg.querySelectorAll("[data-note-id]").forEach((el) => elements.set(el.getAttribute("data-note-id")!, el));
    let lit = new Set<string>();
    let fbVersion = -1;
    const win: NoteWindow = { active: [], upcoming: [] };
    let raf = 0;
    let lastRow = -1;
    const frame = () => {
      const c = getController();
      const pos = c.visualPosition();
      // The tab is written music: map the performed position (repeats expanded) back to it.
      const tick = toWrittenTick(c.currentTimeline, pos.tick);
      const box = boxAtTick(layout, tick);
      const x = tickToX(box, tick);
      cursor.style.transform = `translate(${x}px, ${box.y + TAB.rowTop - 10}px)`;
      cursor.style.height = `${layout.staffHeight + 20}px`;
      cursor.dataset.measure = String(box.index);
      // Keep the playing row in view while playing.
      if (c.status === "playing" && box.row !== lastRow) {
        lastRow = box.row;
        const top = box.y;
        if (top < scroller.scrollTop || top + layout.rowHeight > scroller.scrollTop + scroller.clientHeight) {
          scroller.scrollTo({ top: Math.max(0, top - 8), behavior: "smooth" });
        }
      }
      const idx = c.noteIndex(track.id);
      const next = new Set<string>();
      if (idx) {
        idx.query(pos.time, 0, win);
        for (const n of win.active) next.add(n.sourceId);
      }
      for (const id of lit) if (!next.has(id)) elements.get(id)?.classList.remove("is-active");
      for (const id of next) if (!lit.has(id)) elements.get(id)?.classList.add("is-active");
      lit = next;
      // Feedback colours (Play along): re-apply only when the results change.
      const fb = useListenStore.getState();
      if (fb.resultsVersion !== fbVersion) {
        fbVersion = fb.resultsVersion;
        for (const el of elements.values()) el.classList.remove(...FB_CLASSES);
        for (const [id, verdict] of Object.entries(fb.results)) {
          const cls = FB_CLASS[verdict];
          if (cls) elements.get(id)?.classList.add(cls);
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [layout, track.id]);

  const loopRange = loop ? { a: loop.startMeasure, b: loop.endMeasure } : null;

  return (
    <div ref={scrollRef} className="relative h-full overflow-y-auto overflow-x-hidden" data-testid="tablature">
      <svg
        ref={svgRef}
        width={layout.width}
        height={layout.height}
        className="block select-none"
        role="img"
        aria-label={`Tablature for ${track.name}`}
        onDoubleClick={onDoubleClick}
      >
        <MeasureBackgrounds
          layout={layout}
          loop={loopRange}
          loopEnabled={loopEnabled}
          anchor={anchor}
          onSelect={selectMeasure}
        />
        <TabStaff layout={layout} song={song} track={track} />
      </svg>
      <div
        ref={cursorRef}
        data-testid="tab-cursor"
        className="pointer-events-none absolute left-0 top-0 w-0.5 rounded bg-accent shadow-[0_0_8px_var(--accent)]"
        style={{ height: layout.staffHeight + 20 }}
      />
      {popover && (
        <NoteAlternatives
          song={song}
          trackId={track.id}
          noteId={popover.noteId}
          x={popover.x}
          y={popover.y}
          onClose={() => setPopover(null)}
        />
      )}
    </div>
  );
}

function MeasureBackgrounds({
  layout,
  loop,
  loopEnabled,
  anchor,
  onSelect,
}: {
  layout: TabLayout;
  loop: { a: number; b: number } | null;
  loopEnabled: boolean;
  anchor: number | null;
  onSelect: (i: number, extend: boolean) => void;
}) {
  return (
    <g>
      {layout.measures.map((m) => {
        const inLoop = loop && m.index >= loop.a && m.index <= loop.b;
        return (
          <g key={m.index}>
            <rect
              data-testid={`measure-${m.index + 1}`}
              x={m.x}
              y={m.y + 4}
              width={m.width}
              height={layout.rowHeight - 8}
              rx={3}
              className="cursor-pointer"
              fill={inLoop ? (loopEnabled ? "rgba(242,163,58,0.14)" : "rgba(242,163,58,0.06)") : "transparent"}
              stroke={anchor === m.index ? "rgba(242,163,58,0.6)" : "none"}
              onClick={(e) => onSelect(m.index, e.shiftKey)}
            >
              <title>Measure {m.index + 1} — click to jump, shift-click to loop a range, double-click a note for other positions</title>
            </rect>
          </g>
        );
      })}
    </g>
  );
}

/** Repeat barlines (thick + thin + dots), "×N", and "1." / "2." ending brackets. */
const DIRECTION_LABEL: Record<Direction, string> = {
  fine: "Fine",
  segno: "Segno",
  "segno-segno": "Segno Segno",
  coda: "Coda",
  "double-coda": "Double Coda",
  dc: "D.C.",
  "dc-al-coda": "D.C. al Coda",
  "dc-al-double-coda": "D.C. al Double Coda",
  "dc-al-fine": "D.C. al Fine",
  ds: "D.S.",
  "ds-al-coda": "D.S. al Coda",
  "ds-al-double-coda": "D.S. al Double Coda",
  "ds-al-fine": "D.S. al Fine",
  dss: "D.S.S.",
  "dss-al-coda": "D.S.S. al Coda",
  "dss-al-double-coda": "D.S.S. al Double Coda",
  "dss-al-fine": "D.S.S. al Fine",
  "to-coda": "To Coda",
  "to-double-coda": "To Double Coda",
};
/** Targets sit at the start of the bar, jumps (and "To Coda", Fine) at the end. */
const AT_START = new Set<Direction>(["segno", "segno-segno", "coda", "double-coda"]);

function DirectionMarks({ m, top }: { m: MeasureBox; top: number }) {
  if (m.directions.length === 0) return null;
  const start = m.directions.filter((d) => AT_START.has(d)).map((d) => DIRECTION_LABEL[d]);
  const end = m.directions.filter((d) => !AT_START.has(d)).map((d) => DIRECTION_LABEL[d]);
  // Above the ending bracket, if there is one.
  const y = top - (m.alternateEndings ? 20 : 8);
  return (
    <g data-testid={`direction-${m.index + 1}`} fontSize={10} fontStyle="italic" fontWeight={600} fill="var(--accent)">
      {start.length > 0 && <text x={m.x + 4} y={y}>{start.join(" · ")}</text>}
      {end.length > 0 && (
        <text x={m.x + m.width - 4} y={y} textAnchor="end">
          {end.join(" · ")}
        </text>
      )}
    </g>
  );
}

function RepeatMarks({ m, top, height }: { m: MeasureBox; top: number; height: number }) {
  const dotsY = [top + height * 0.38, top + height * 0.62];
  const endings = [0, 1, 2, 3, 4, 5, 6, 7].filter((k) => m.alternateEndings & (1 << k)).map((k) => k + 1);
  return (
    <g data-testid={m.repeatStart || m.repeatCount || endings.length ? `repeat-${m.index + 1}` : undefined}>
      {m.repeatStart && (
        <>
          <rect x={m.x} y={top} width={3} height={height} fill="var(--foreground)" />
          <line x1={m.x + 5} x2={m.x + 5} y1={top} y2={top + height} stroke="var(--foreground)" />
          {dotsY.map((y) => (
            <circle key={y} cx={m.x + 9} cy={y} r={1.8} fill="var(--foreground)" />
          ))}
        </>
      )}
      {m.repeatCount > 0 && (
        <>
          <rect x={m.x + m.width - 3} y={top} width={3} height={height} fill="var(--foreground)" />
          <line x1={m.x + m.width - 5} x2={m.x + m.width - 5} y1={top} y2={top + height} stroke="var(--foreground)" />
          {dotsY.map((y) => (
            <circle key={y} cx={m.x + m.width - 9} cy={y} r={1.8} fill="var(--foreground)" />
          ))}
          {m.repeatCount > 2 && (
            <text x={m.x + m.width - 4} y={top - 4} textAnchor="end" fontSize={10} fill="var(--foreground)">
              ×{m.repeatCount}
            </text>
          )}
        </>
      )}
      {endings.length > 0 && (
        <>
          <path
            d={`M ${m.x + 2} ${top - 6} V ${top - 16} H ${m.x + m.width - 4}`}
            fill="none"
            stroke="var(--accent-2)"
            strokeWidth={1.2}
          />
          <text x={m.x + 6} y={top - 8} fontSize={9} fill="var(--accent-2)">
            {endings.join(".")}.
          </text>
        </>
      )}
    </g>
  );
}

const TabStaff = memo(function TabStaff({ layout, song, track }: { layout: TabLayout; song: Song; track: Track }) {
  const { lineGap, rowTop } = TAB;
  const tuningNames = track.tuning.map((m) => midiToName(m, { octave: false }));
  // previous note on each string, for slide lines
  const prevByString = new Map<number, NoteEvent>();
  const slideLines: { x1: number; x2: number; y: number; up: boolean }[] = [];
  const noteEls: React.ReactNode[] = [];

  for (const n of track.notes) {
    const box = boxAtTick(layout, n.startTick);
    const x = tickToX(box, n.startTick);
    const y = box.y + rowTop + n.string * lineGap;
    const shown = n.fret - track.capo;
    const label = n.techniques.some((t) => t.type === "dead-note") ? "x" : String(shown);
    const ghost = n.techniques.some((t) => t.type === "ghost-note");
    const text = ghost ? `(${label})` : label;
    const w = 6 + text.length * 7;
    const legato = n.techniques.find((t) => t.type === "hammer-on" || t.type === "pull-off");
    const above = n.techniques
      .filter((t) => ["palm-mute", "vibrato", "bend", "harmonic", "let-ring", "tapping"].includes(t.type))
      .map(techniqueSymbol);

    const prev = prevByString.get(n.string);
    if (prev) {
      const slide = prev.techniques.find((t) => t.type === "slide" && (t.style === "legato" || t.style === "shift"));
      if (slide) {
        const pbox = boxAtTick(layout, prev.startTick);
        if (pbox.row === box.row) {
          slideLines.push({ x1: tickToX(pbox, prev.startTick) + 7, x2: x - 7, y, up: n.fret > prev.fret });
        }
      }
    }
    prevByString.set(n.string, n);

    noteEls.push(
      <g key={n.id} className="tab-note" data-note-id={n.id}>
        <rect x={x - w / 2} y={y - 7} width={w} height={14} rx={3} fill="var(--panel)" />
        <text
          x={x}
          y={y + 4}
          textAnchor="middle"
          fontSize={11.5}
          fontFamily="var(--font-mono)"
          fill={n.grace ? "var(--muted)" : "var(--foreground)"}
        >
          {text}
        </text>
        {legato && (
          <text x={x - w / 2 - 2} y={y - 6} textAnchor="end" fontSize={9} fill="var(--accent-2)">
            {legato.type === "hammer-on" ? "h" : "p"}
          </text>
        )}
        {above.length > 0 && (
          <text x={x} y={box.y + rowTop - 10} textAnchor="middle" fontSize={9} fill="var(--muted)">
            {above.join(" ")}
          </text>
        )}
      </g>,
    );
  }

  return (
    <g>
      {layout.measures.map((m) => {
        const top = m.y + rowTop;
        return (
          <g key={m.index} pointerEvents="none">
            {Array.from({ length: layout.stringCount }, (_, s) => (
              <line key={s} x1={m.x} x2={m.x + m.width} y1={top + s * lineGap} y2={top + s * lineGap} stroke="#3a3e45" />
            ))}
            <line x1={m.x} x2={m.x} y1={top} y2={top + layout.staffHeight} stroke="#6b707a" />
            <line x1={m.x + m.width} x2={m.x + m.width} y1={top} y2={top + layout.staffHeight} stroke="#6b707a" />
            <RepeatMarks m={m} top={top} height={layout.staffHeight} />
            <DirectionMarks m={m} top={top} />
            <text x={m.x + 3} y={m.y + 14} fontSize={10} fill="var(--muted)">
              {m.index + 1}
              {m.showSignature ? `  ${m.numerator}/${m.denominator}` : ""}
            </text>
            {m.x < 30 &&
              tuningNames.map((name, s) => (
                <text key={`t${s}`} x={m.x - 4} y={top + s * lineGap + 3} fontSize={9} textAnchor="end" fill="#5c616b">
                  {name}
                </text>
              ))}
          </g>
        );
      })}
      {slideLines.map((l, i) => (
        <line
          key={`sl${i}`}
          x1={l.x1}
          x2={l.x2}
          y1={l.y + (l.up ? 4 : -4)}
          y2={l.y + (l.up ? -4 : 4)}
          stroke="var(--accent-2)"
          strokeWidth={1.4}
          pointerEvents="none"
        />
      ))}
      <g pointerEvents="none">{noteEls}</g>
      {song.measures.length === 0 && null}
    </g>
  );
});
