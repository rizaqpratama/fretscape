"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AlphaTabApi, model } from "@coderline/alphatab/core";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { toWrittenTick, writtenTickToTime } from "@/engine/playback/timeline";
import { songToAlphaTex } from "@/exporters/alphatex";
import { getController } from "@/stores/player";
import { useProjectStore } from "@/stores/project-store";

/** alphaTab works at 960 ticks per quarter note; our songs may use another resolution. */
const ALPHATAB_PPQ = 960;

interface BeatBox {
  tick: number;
  x: number;
  /** Staff system the beat sits in (cursor height). */
  top: number;
  height: number;
  /** x of the system's right edge (cursor runs to it at the end of a line). */
  systemRight: number;
}

/**
 * Standard notation (and optionally tab) engraved by alphaTab from our Song via alphaTex.
 * alphaTab only draws: its player is disabled; the cursor follows Fretscape's single clock,
 * mapped from performed to written time. The "alphaTab" attribution alphaTab draws on rendered
 * scores is part of its licence terms and is left visible.
 */
export function NotationView() {
  const song = useProjectStore((s) => s.song);
  const trackId = useProjectStore((s) => s.settings.selectedTrackId);
  const [staves, setStaves] = useState<"score-tab" | "score">("score-tab");
  const [state, setState] = useState<{ status: "loading" | "ready" | "error"; message?: string }>({ status: "loading" });
  const hostRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const beatsRef = useRef<BeatBox[]>([]);
  const apiRef = useRef<AlphaTabApi | null>(null);

  const tex = useMemo(() => songToAlphaTex(song, trackId, { staves }), [song, trackId, staves]);
  const scale = ALPHATAB_PPQ / song.ticksPerQuarterNote;

  // (Re)render whenever the alphaTex changes.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    setState({ status: "loading" });
    (async () => {
      try {
        const at = await import("@coderline/alphatab/core");
        if (cancelled) return;
        let api = apiRef.current;
        if (!api) {
          const settings = new at.Settings();
          settings.core.fontDirectory = "/alphatab/font/";
          settings.core.useWorkers = false; // render on the main thread: no bundler worker setup
          settings.core.engine = "svg";
          settings.player.enablePlayer = false; // Fretscape owns time
          settings.display.scale = 0.95;
          api = new at.AlphaTabApi(host, settings);
          apiRef.current = api;
          api.renderFinished.on(() => {
            beatsRef.current = collectBeats(api!);
            setState({ status: "ready" });
          });
          api.error.on((e: Error) => setState({ status: "error", message: e.message }));
        }
        api.tex(tex);
      } catch (e) {
        if (!cancelled) setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tex]);

  useEffect(
    () => () => {
      apiRef.current?.destroy();
      apiRef.current = null;
    },
    [],
  );

  // Cursor from the transport clock (performed time → written tick → alphaTab beat).
  useEffect(() => {
    let raf = 0;
    let lastTop = -1;
    const frame = () => {
      const cursor = cursorRef.current;
      const scroller = scrollRef.current;
      const beats = beatsRef.current;
      if (cursor && scroller && beats.length) {
        const c = getController();
        const pos = c.visualPosition();
        const tick = toWrittenTick(c.currentTimeline, pos.tick) * scale;
        const i = Math.max(0, upperBound(beats, tick) - 1);
        const b = beats[i]!;
        const next = beats[i + 1];
        let x = b.x;
        if (next && next.top === b.top && next.tick > b.tick) {
          x = b.x + ((next.x - b.x) * Math.min(1, (tick - b.tick) / (next.tick - b.tick)));
        }
        cursor.style.transform = `translate(${x}px, ${b.top}px)`;
        cursor.style.height = `${b.height}px`;
        cursor.style.opacity = "1";
        if (c.status === "playing" && b.top !== lastTop) {
          lastTop = b.top;
          if (b.top < scroller.scrollTop || b.top + b.height > scroller.scrollTop + scroller.clientHeight) {
            scroller.scrollTo({ top: Math.max(0, b.top - 12), behavior: "smooth" });
          }
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [scale]);

  // Click a beat to seek there (its first performance, if the song has repeats).
  const onClick = (e: React.MouseEvent) => {
    const api = apiRef.current;
    const host = hostRef.current;
    if (!api?.boundsLookup || !host) return;
    const r = host.getBoundingClientRect();
    const beat = api.boundsLookup.getBeatAtPos(e.clientX - r.left, e.clientY - r.top);
    if (!beat) return;
    const c = getController();
    c.seek(writtenTickToTime(c.currentTimeline, beat.absolutePlaybackStart / scale));
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="notation">
      <div className="flex items-center gap-3 px-3 py-1.5">
        <ToggleGroup type="single" value={staves} onValueChange={(v) => v && setStaves(v as typeof staves)} aria-label="Staves">
          <ToggleGroupItem value="score-tab" data-testid="notation-score-tab">
            Notation + tab
          </ToggleGroupItem>
          <ToggleGroupItem value="score" data-testid="notation-score">
            Notation only
          </ToggleGroupItem>
        </ToggleGroup>
        <span className="text-[11px] text-muted" data-testid="notation-status">
          {state.status === "loading"
            ? "Engraving…"
            : state.status === "error"
              ? `Could not render notation: ${state.message}`
              : "Click a note to jump there. Rhythms are engraved from the song (one voice per bar)."}
        </span>
      </div>
      <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-auto">
        {/* Light "paper": alphaTab engraves black glyphs. */}
        <div className="relative m-2 min-h-[200px] rounded bg-[#f4f1ea]" onClick={onClick}>
          <div ref={hostRef} className="cursor-pointer" />
          <div
            ref={cursorRef}
            data-testid="notation-cursor"
            className="pointer-events-none absolute left-0 top-0 w-0.5 rounded bg-accent opacity-0 shadow-[0_0_6px_var(--accent)]"
          />
        </div>
      </div>
    </div>
  );
}

/** Beat positions of the rendered track, sorted by tick. */
function collectBeats(api: AlphaTabApi): BeatBox[] {
  const lookup = api.boundsLookup;
  const score = api.score;
  if (!lookup || !score) return [];
  const out: BeatBox[] = [];
  const staff = score.tracks[0]?.staves[0];
  if (!staff) return [];
  for (const bar of staff.bars) {
    for (const voice of bar.voices) {
      for (const beat of voice.beats as model.Beat[]) {
        const b = lookup.findBeat(beat);
        if (!b) continue;
        const sys = b.barBounds.masterBarBounds.staffSystemBounds;
        const sb = sys?.realBounds ?? b.barBounds.masterBarBounds.realBounds;
        out.push({
          tick: beat.absolutePlaybackStart,
          x: b.onNotesX || b.visualBounds.x,
          top: sb.y,
          height: sb.h,
          systemRight: sb.x + sb.w,
        });
      }
    }
  }
  return out.sort((a, b) => a.tick - b.tick);
}

function upperBound(arr: readonly BeatBox[], tick: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid]!.tick <= tick) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
