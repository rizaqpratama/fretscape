import { describe, expect, it } from "vitest";
import { playbackOrder } from "@/engine/music/repeats";
import type { Direction } from "@/engine/music/schema";
import { compileFretscript } from "@/engine/music/fretscript";
import { STANDARD_TUNING } from "@/engine/fretboard/tuning";
import { compileTimeline, firstPerformance, performanceRange, toWrittenTick, writtenTickToTime } from "@/engine/playback/timeline";
import { Transport, type ScheduledNote } from "@/engine/playback/transport";

const m = (patch: { repeatStart?: boolean; repeatCount?: number; alternateEndings?: number } = {}) => patch;
const d = (directions: Direction[]) => ({ directions });

describe("repeat expansion", () => {
  it("plays straight through without repeats", () => {
    expect(playbackOrder([m(), m(), m()])).toEqual([0, 1, 2]);
  });
  it("repeats a section twice", () => {
    expect(playbackOrder([m(), m({ repeatStart: true }), m({ repeatCount: 2 }), m()])).toEqual([0, 1, 2, 1, 2, 3]);
  });
  it("repeats from the start when there is no opening bar, and supports ×3", () => {
    expect(playbackOrder([m(), m({ repeatCount: 3 }), m()])).toEqual([0, 1, 0, 1, 0, 1, 2]);
  });
  it("handles first and second endings", () => {
    const ms = [m(), m({ repeatStart: true }), m({ repeatCount: 2, alternateEndings: 1 }), m({ alternateEndings: 2 }), m()];
    expect(playbackOrder(ms)).toEqual([0, 1, 2, 1, 3, 4]);
  });
  it("handles multi-bar endings and two consecutive repeated sections", () => {
    const ms = [
      m({ repeatStart: true }),
      m({ alternateEndings: 1 }),
      m({ alternateEndings: 1, repeatCount: 2 }),
      m({ alternateEndings: 2 }),
      m({ repeatStart: true }),
      m({ repeatCount: 2 }),
    ];
    expect(playbackOrder(ms)).toEqual([0, 1, 2, 0, 3, 4, 5, 4, 5]);
  });
  it("supports an ending shared by passes (1.2.) and a 3rd ending", () => {
    const ms = [m({ repeatStart: true }), m({ alternateEndings: 0b011, repeatCount: 3 }), m({ alternateEndings: 0b100 })];
    // pass 1 and 2 take the shared ending, pass 3 the third
    expect(playbackOrder(ms)).toEqual([0, 1, 0, 1, 0, 2]);
  });
  it("D.S. al Coda: back to the Segno, then from To Coda to the Coda", () => {
    const ms = [m(), d(["segno"]), d(["to-coda"]), d(["ds-al-coda"]), d(["coda"])];
    expect(playbackOrder(ms)).toEqual([0, 1, 2, 3, 1, 2, 4]);
  });
  it("To Coda is ignored before the jump", () => {
    const ms = [d(["to-coda"]), m(), d(["coda"])];
    expect(playbackOrder(ms)).toEqual([0, 1, 2]);
  });
  it("D.C. al Fine stops at Fine; plain D.C. plays to the end", () => {
    expect(playbackOrder([m(), d(["fine"]), m(), d(["dc-al-fine"])])).toEqual([0, 1, 2, 3, 0, 1]);
    expect(playbackOrder([m(), m(), d(["dc"])])).toEqual([0, 1, 2, 0, 1, 2]);
  });
  it("after a jump, repeats play once and take only the last ending", () => {
    const ms = [
      { repeatStart: true, directions: ["segno"] as Direction[] },
      { alternateEndings: 1, repeatCount: 2 },
      { alternateEndings: 2 },
      d(["ds"]),
    ];
    expect(playbackOrder(ms)).toEqual([0, 1, 0, 2, 3, 0, 2, 3]);
  });
  it("a jump on a repeated bar is only taken on the last pass, and only once", () => {
    const ms = [m({ repeatStart: true }), { repeatCount: 2, directions: ["dc"] as Direction[] }];
    expect(playbackOrder(ms)).toEqual([0, 1, 0, 1, 0, 1]);
  });
  it("after the Coda, repeats behave normally again", () => {
    const ms = [d(["segno"]), d(["to-coda"]), d(["ds-al-coda"]), { repeatStart: true, directions: ["coda"] as Direction[] }, m({ repeatCount: 2 })];
    expect(playbackOrder(ms)).toEqual([0, 1, 2, 0, 1, 3, 4, 3, 4]);
  });
  it("D.S. without a Segno is ignored; D.S.S. uses the Segno-Segno", () => {
    expect(playbackOrder([m(), d(["ds"]), m()])).toEqual([0, 1, 2]);
    expect(playbackOrder([d(["segno"]), d(["segno-segno"]), d(["dss"])])).toEqual([0, 1, 2, 1, 2]);
  });
  it("never loops forever on malformed input", () => {
    const ms = [m({ repeatStart: true, repeatCount: 1000 })];
    expect(playbackOrder(ms).length).toBeLessThanOrEqual(64); // guard: 32 × bar count + 32
  });
});

/** 4 bars of whole notes (frets 0,1,2,3 on the high e), 120 bpm → 2 s per bar. */
function repeatedSong(patch: (ms: ReturnType<typeof compileFretscript>["measures"]) => void, tempo = [{ measure: 0, bpm: 120 }]) {
  const song = compileFretscript({
    id: "r",
    title: "R",
    tempo,
    tracks: [{ id: "g", name: "G", tuning: STANDARD_TUNING, measures: [":1 1/0", ":1 1/1", ":1 1/2", ":1 1/3"] }],
  });
  patch(song.measures);
  return song;
}

describe("timeline with repeats", () => {
  // Bars 2–3 repeated: performance order 1 2 3 2 3 4.
  const song = repeatedSong((ms) => {
    ms[1]!.repeatStart = true;
    ms[2]!.repeatCount = 2;
  });
  const tl = compileTimeline(song);

  it("expands measures, notes and duration", () => {
    expect(tl.expanded).toBe(true);
    expect(tl.measures.map((m) => [m.written, m.pass])).toEqual([[0, 1], [1, 1], [2, 1], [1, 2], [2, 2], [3, 1]]);
    expect(tl.duration).toBeCloseTo(12);
    const notes = tl.byTrack.get("g")!;
    expect(notes.map((n) => n.fret)).toEqual([0, 1, 2, 1, 2, 3]);
    expect(notes[3]!.id).toBe(`${notes[1]!.sourceId}#2`);
    expect(notes[3]!.sourceId).toBe(notes[1]!.id);
    expect(notes.map((n) => n.start)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(new Set(notes.map((n) => n.id)).size).toBe(6);
  });

  it("maps performance positions back to the written tab", () => {
    expect(toWrittenTick(tl, 3 * 3840 + 100)).toBe(1 * 3840 + 100); // 2nd pass of bar 2
    expect(toWrittenTick(tl, 5 * 3840)).toBe(3 * 3840);
    expect(firstPerformance(tl, 2)!.index).toBe(2);
    const r = performanceRange(tl, 1, 2)!;
    expect([r.first.index, r.last.index]).toEqual([1, 2]);
  });

  it("maps written positions to their first performance (for seeking from written music)", () => {
    expect(writtenTickToTime(tl, 2 * 3840 + 960)).toBeCloseTo(4.5); // bar 3, beat 2 → first pass
    expect(writtenTickToTime(tl, 3 * 3840)).toBeCloseTo(10); // bar 4 comes after both passes
  });

  it("applies a tempo change inside the repeated section on every pass", () => {
    const s = repeatedSong(
      (ms) => {
        ms[1]!.repeatStart = true;
        ms[2]!.repeatCount = 2;
      },
      [
        { measure: 0, bpm: 120 },
        { measure: 2, bpm: 60 },
      ],
    );
    const t = compileTimeline(s);
    // bar 3 at 60 bpm = 4 s, on both passes; bar 2 on the 2nd pass is back at 120 → 2 s
    const len = (i: number) => t.measures[i]!.end - t.measures[i]!.start;
    expect([len(1), len(2), len(3), len(4)].map((x) => +x.toFixed(6))).toEqual([2, 4, 2, 4]);
  });

  it("the transport schedules the repeated notes in performance order", () => {
    const scheduled: ScheduledNote[] = [];
    const sink = {
      t: 0,
      now() {
        return this.t;
      },
      scheduleNote: (n: ScheduledNote) => scheduled.push(n),
      scheduleClick: () => {},
      cancelFrom: () => {},
      releaseAll: () => {},
    };
    const tr = new Transport(tl, sink, { lookahead: 0.1 });
    tr.play();
    for (; sink.t < 12.5; sink.t += 0.05) tr.pump();
    expect(scheduled.map((n) => n.note.fret)).toEqual([0, 1, 2, 1, 2, 3]);
    expect(scheduled.map((n) => +n.startAt.toFixed(6))).toEqual([0, 2, 4, 6, 8, 10]);
  });

  it("songs without repeats are unchanged", () => {
    const plain = compileTimeline(repeatedSong(() => {}));
    expect(plain.expanded).toBe(false);
    expect(plain.byTrack.get("g")!.map((n) => n.id)).toEqual(plain.song.tracks[0]!.notes.map((n) => n.id));
  });
});
