import { beforeEach, describe, expect, it } from "vitest";
import { compileFretscript } from "@/engine/music/fretscript";
import { createDemoSong } from "@/engine/music/demo-songs";
import { STANDARD_TUNING } from "@/engine/fretboard/tuning";
import { NoteIndex } from "@/engine/playback/note-index";
import { compileTimeline, measureAtTime } from "@/engine/playback/timeline";
import { Transport, type ScheduledNote, type TransportSink } from "@/engine/playback/transport";

class FakeSink implements TransportSink {
  t = 0;
  notes: ScheduledNote[] = [];
  clicks: { at: number; accent: boolean }[] = [];
  cancelled: number[] = [];
  released: number[] = [];
  now() {
    return this.t;
  }
  scheduleNote(n: ScheduledNote) {
    this.notes.push(n);
  }
  scheduleClick(at: number, accent: boolean) {
    this.clicks.push({ at, accent });
  }
  cancelFrom(at: number) {
    this.cancelled.push(at);
    this.notes = this.notes.filter((n) => n.startAt < at);
    this.clicks = this.clicks.filter((c) => c.at < at);
  }
  releaseAll(at: number) {
    this.released.push(at);
  }
}

/** Advance the fake clock in small steps, pumping like the real ticker. */
function run(tr: Transport, sink: FakeSink, seconds: number, step = 0.025) {
  const end = sink.t + seconds;
  while (sink.t < end - 1e-9) {
    sink.t = Math.min(end, sink.t + step);
    tr.pump();
  }
}

// 120 bpm, 4/4: one quarter = 0.5 s, one measure = 2 s. Four quarter notes per measure.
const simple = () =>
  compileTimeline(
    compileFretscript({
      id: "s",
      title: "S",
      tempo: [{ measure: 0, bpm: 120 }],
      tracks: [
        { id: "a", name: "A", tuning: STANDARD_TUNING, measures: [":4 1/0 1/1 1/2 1/3", ":4 1/4 1/5 1/6 1/7"] },
        { id: "b", name: "B", tuning: STANDARD_TUNING, measures: [":1 6/0", ":1 6/3"] },
      ],
    }),
  );

describe("timeline", () => {
  it("converts notes to seconds through the tempo map", () => {
    const tl = compileTimeline(createDemoSong());
    expect(tl.measures[0]!.start).toBe(0);
    expect(tl.measures[1]!.start).toBeCloseTo(2.5); // 4 beats at 96 bpm
    expect(tl.measures[7]!.end - tl.measures[7]!.start).toBeCloseTo((4 * 60) / 72);
    expect(tl.duration).toBeCloseTo(6 * 2.5 + (4 * 60) / 84 + (4 * 60) / 72);
    expect(measureAtTime(tl, 2.5).index).toBe(1);
    expect(measureAtTime(tl, 2.4999).index).toBe(0);
  });
  it("marks legato slide targets silent and extends the origin's sustain", () => {
    const tl = compileTimeline(createDemoSong());
    const lead = tl.byTrack.get("lead")!;
    const origin = lead.find((n) => n.techniques.some((t) => t.type === "slide" && t.style === "legato"))!;
    const target = lead.find((n) => n.string === origin.string && n.start === origin.end)!;
    expect(target.audio.silent).toBe(true);
    expect(origin.audio.sustainUntil).toBeCloseTo(target.end);
    expect(origin.audio.glide?.toMidi).toBe(target.midi);
    const hammer = lead.find((n) => n.techniques.some((t) => t.type === "hammer-on"))!;
    expect(hammer.audio.softAttack).toBe(true);
  });
  it("enforces one sounding note per string", () => {
    const tl = compileTimeline(createDemoSong());
    for (const notes of tl.byTrack.values()) {
      const byString = new Map<number, typeof notes>();
      for (const n of notes) byString.set(n.string, [...(byString.get(n.string) ?? []), n]);
      for (const list of byString.values())
        for (let i = 1; i < list.length; i++) expect(list[i - 1]!.end).toBeLessThanOrEqual(list[i]!.start + 1e-9);
    }
  });
});

describe("NoteIndex", () => {
  it("returns active and upcoming notes", () => {
    const tl = simple();
    const idx = new NoteIndex(tl.byTrack.get("a")!);
    const w = idx.query(0.75, 0.5);
    expect(w.active.map((n) => n.fret)).toEqual([1]);
    expect(w.upcoming.map((n) => n.fret)).toEqual([2]);
    expect(idx.query(0.5, 0).active.map((n) => n.fret)).toEqual([1]); // [start, end)
    expect(new NoteIndex(tl.byTrack.get("b")!).query(3.9, 0).active.map((n) => n.fret)).toEqual([3]);
  });
});

describe("Transport", () => {
  let sink: FakeSink;
  let tr: Transport;
  beforeEach(() => {
    sink = new FakeSink();
    sink.t = 10; // arbitrary non-zero clock origin
    tr = new Transport(simple(), sink, { lookahead: 0.1 });
  });

  const startsOf = (trackId = "a") =>
    sink.notes.filter((n) => n.note.trackId === trackId).map((n) => +(n.startAt - 10).toFixed(6));

  it("schedules every note exactly once at its audio time", () => {
    tr.play();
    run(tr, sink, 5);
    expect(startsOf()).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
    expect(startsOf("b")).toEqual([0, 2]);
    expect(tr.status).toBe("stopped"); // reached the end
    expect(tr.position().time).toBe(0);
  });

  it("reports position from the clock", () => {
    tr.play();
    run(tr, sink, 1.25);
    expect(tr.position().time).toBeCloseTo(1.25);
    expect(tr.position().tick).toBeCloseTo(2400);
    tr.pause();
    sink.t += 3;
    expect(tr.position().time).toBeCloseTo(1.25);
    expect(sink.released.length).toBe(1);
  });

  it("scales time with playback speed without changing scheduled pitch", () => {
    tr.setSpeed(0.5);
    tr.play();
    run(tr, sink, 2.2);
    expect(startsOf()).toEqual([0, 1, 2]);
    expect(tr.position().time).toBeCloseTo(1.1);
  });

  it("changes speed mid-play without a position jump and reschedules the future", () => {
    tr.play();
    run(tr, sink, 0.8);
    const before = tr.position().time;
    tr.setSpeed(2);
    expect(tr.position().time).toBeCloseTo(before);
    run(tr, sink, 0.55);
    expect(tr.position().time).toBeCloseTo(before + 1.1);
    // 0 and 0.5 at speed 1; then song 1.0 → clock 0.8 + 0.2/2 = 0.9, song 1.5 → 1.15, song 2.0 → 1.4
    expect(startsOf().slice(0, 5)).toEqual([0, 0.5, 0.9, 1.15, 1.4]);
  });

  it("clamps speed to 25%–200%", () => {
    tr.setSpeed(0.1);
    expect(tr.speed).toBe(0.25);
    tr.setSpeed(5);
    expect(tr.speed).toBe(2);
  });

  it("loops a region seamlessly with no duplicated or dropped notes", () => {
    tr.setLoop({ start: 1, end: 3 }, true);
    tr.play(); // starts at the loop start
    run(tr, sink, 6.01);
    // song 1,1.5,2,2.5 repeated three times at clock 0..6
    expect(startsOf()).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6]);
    expect(tr.status).toBe("playing");
    sink.t = 10 + 2.25; // inside the second iteration
    expect(tr.position().time).toBeCloseTo(1.25);
  });

  it("loops correctly at awkward boundaries (floating point)", () => {
    tr.setLoop({ start: 0.5, end: 1.5 }, true);
    tr.play();
    run(tr, sink, 10.001, 0.013);
    const s = startsOf();
    expect(s.length).toBe(21); // 2 notes per 1 s iteration × 10 + the note at t=10
    for (let i = 1; i < s.length; i++) expect(s[i]! - s[i - 1]!).toBeCloseTo(0.5, 6);
  });

  it("caps note release at the loop end", () => {
    tr.setLoop({ start: 0, end: 1 }, true);
    tr.play();
    run(tr, sink, 0.5);
    const whole = sink.notes.find((n) => n.note.trackId === "b")!;
    expect(whole.releaseAt - whole.startAt).toBeCloseTo(1);
  });

  it("seeks while playing and while stopped", () => {
    tr.seek(2);
    expect(tr.position().time).toBe(2);
    tr.play();
    run(tr, sink, 0.6);
    expect(startsOf()).toEqual([0, 0.5]); // song 2.0 and 2.5
    tr.seek(0.5);
    expect(sink.released.length).toBe(1);
    run(tr, sink, 0.3);
    expect(tr.position().time).toBeCloseTo(0.8);
    expect(startsOf().slice(2)).toEqual([0.6]); // song 0.5 at the seek time
  });

  it("stops back to the loop start or song start", () => {
    tr.seek(1.7);
    tr.play();
    run(tr, sink, 0.3);
    tr.stop();
    expect(tr.status).toBe("stopped");
    expect(tr.position().time).toBe(0);
    tr.setLoop({ start: 2, end: 4 }, true);
    tr.stop();
    expect(tr.position().time).toBe(2);
  });

  it("plays a one-measure count-in with accented first click before the music", () => {
    tr.setCountIn(true);
    tr.play();
    expect(tr.position().countingIn).toBe(true);
    expect(tr.position().countInBeat).toBe(1);
    run(tr, sink, 2.6);
    expect(sink.clicks.map((c) => [+(c.at - 10).toFixed(6), c.accent])).toEqual([
      [0, true],
      [0.5, false],
      [1, false],
      [1.5, false],
    ]);
    expect(startsOf()).toEqual([2, 2.5]);
    expect(tr.position().time).toBeCloseTo(0.6);
  });

  it("schedules metronome clicks on beats, accenting downbeats", () => {
    tr.setMetronome(true);
    tr.play();
    run(tr, sink, 2.6);
    expect(sink.clicks.map((c) => [+(c.at - 10).toFixed(6), c.accent])).toEqual([
      [0, true],
      [0.5, false],
      [1, false],
      [1.5, false],
      [2, true],
      [2.5, false],
    ]);
  });

  it("respects the audible-track filter", () => {
    tr.setAudibleFilter((id) => id !== "b");
    tr.play();
    run(tr, sink, 4.1);
    expect(startsOf("b")).toEqual([]);
    expect(startsOf("a")).toHaveLength(8);
  });

  it("follows tempo changes", () => {
    const t2 = new Transport(compileTimeline(createDemoSong()), sink, { lookahead: 0.1 });
    sink.t = 0;
    sink.notes = [];
    t2.seek(15); // start of measure 7 (84 bpm)
    t2.play();
    run(t2, sink, 1);
    const first = sink.notes.find((n) => n.note.trackId === "lead")!;
    expect(first.note.startTick).toBe(6 * 3840);
    expect(t2.position().tick).toBeCloseTo(6 * 3840 + (84 / 60) * 960, 0);
  });
});
