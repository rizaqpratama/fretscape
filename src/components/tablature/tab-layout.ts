import type { Direction, Measure, NoteEvent, Song, Track } from "@/engine/music/schema";

export const TAB = {
  lineGap: 13,
  rowTop: 30,
  rowBottom: 22,
  padX: 14,
  pxPerBeat: 54,
  minNoteSpacing: 20,
  minMeasureWidth: 110,
} as const;

export interface MeasureBox {
  index: number;
  row: number;
  x: number;
  y: number;
  width: number;
  startTick: number;
  endTick: number;
  numerator: number;
  denominator: number;
  showSignature: boolean;
  repeatStart: boolean;
  /** Total passes on a closing repeat bar (0 = not a closing bar). */
  repeatCount: number;
  alternateEndings: number;
  directions: readonly Direction[];
}

export interface TabLayout {
  measures: MeasureBox[];
  rowHeight: number;
  staffHeight: number;
  height: number;
  width: number;
  stringCount: number;
}

function naturalWidth(m: Measure, notes: readonly NoteEvent[], ppq: number): number {
  const beats = (m.durationTicks / ppq) * 1; // quarter-note beats
  let w = beats * TAB.pxPerBeat;
  // Widen dense measures so adjacent onsets keep at least minNoteSpacing px apart.
  const onsets = [...new Set(notes.map((n) => n.startTick))].sort((a, b) => a - b);
  let minGap = Infinity;
  for (let i = 1; i < onsets.length; i++) minGap = Math.min(minGap, onsets[i]! - onsets[i - 1]!);
  if (Number.isFinite(minGap) && minGap > 0) {
    const px = (minGap / m.durationTicks) * w;
    if (px < TAB.minNoteSpacing) w *= TAB.minNoteSpacing / px;
  }
  return Math.max(TAB.minMeasureWidth, w + TAB.padX * 2);
}

/** Greedy row packing, then stretch each full row to the available width. */
export function layoutTab(song: Song, track: Track, width: number): TabLayout {
  const stringCount = track.tuning.length;
  const staffHeight = (stringCount - 1) * TAB.lineGap;
  const rowHeight = TAB.rowTop + staffHeight + TAB.rowBottom;
  const avail = Math.max(240, width - 34);

  // Group notes per measure once.
  const perMeasure: NoteEvent[][] = song.measures.map(() => []);
  let mi = 0;
  for (const n of track.notes) {
    while (mi + 1 < song.measures.length && song.measures[mi + 1]!.startTick <= n.startTick) mi++;
    perMeasure[mi]?.push(n);
  }
  // notes are sorted, but guard against unsorted input
  if (track.notes.some((n, i) => i > 0 && n.startTick < track.notes[i - 1]!.startTick)) {
    for (const list of perMeasure) list.length = 0;
    for (const n of track.notes) {
      const idx = song.measures.findIndex((m) => n.startTick >= m.startTick && n.startTick < m.startTick + m.durationTicks);
      if (idx >= 0) perMeasure[idx]!.push(n);
    }
  }

  const rows: { measure: Measure; w: number }[][] = [[]];
  let used = 0;
  song.measures.forEach((m, i) => {
    const w = Math.min(avail, naturalWidth(m, perMeasure[i]!, song.ticksPerQuarterNote));
    if (used + w > avail && rows[rows.length - 1]!.length > 0) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1]!.push({ measure: m, w });
    used += w;
  });

  const boxes: MeasureBox[] = [];
  let prevSig = "";
  rows.forEach((row, r) => {
    const total = row.reduce((s, x) => s + x.w, 0);
    const stretch = r < rows.length - 1 ? avail / total : Math.min(1.4, avail / total);
    let x = 24;
    for (const { measure: m, w } of row) {
      const sig = `${m.numerator}/${m.denominator}`;
      const box: MeasureBox = {
        index: m.index,
        row: r,
        x,
        y: r * rowHeight,
        width: w * stretch,
        startTick: m.startTick,
        endTick: m.startTick + m.durationTicks,
        numerator: m.numerator,
        denominator: m.denominator,
        showSignature: sig !== prevSig,
        repeatStart: !!m.repeatStart,
        repeatCount: m.repeatCount ?? 0,
        alternateEndings: m.alternateEndings ?? 0,
        directions: m.directions ?? [],
      };
      prevSig = sig;
      boxes.push(box);
      x += box.width;
    }
  });

  return {
    measures: boxes,
    rowHeight,
    staffHeight,
    height: rows.length * rowHeight + 8,
    width: avail + 34,
    stringCount,
  };
}

export function tickToX(box: MeasureBox, tick: number): number {
  const inner = box.width - TAB.padX * 2;
  const f = (tick - box.startTick) / (box.endTick - box.startTick);
  return box.x + TAB.padX + Math.min(1, Math.max(0, f)) * inner;
}

/** Binary search: the measure box containing `tick`. */
export function boxAtTick(layout: TabLayout, tick: number): MeasureBox {
  const ms = layout.measures;
  let lo = 0;
  let hi = ms.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ms[mid]!.startTick <= tick) lo = mid;
    else hi = mid - 1;
  }
  return ms[lo]!;
}
