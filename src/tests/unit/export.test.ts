import { describe, expect, it } from "vitest";
import { exportCamera, fitDistance, horizontalFov } from "@/engine/export/camera";
import {
  chooseCodecs,
  fadeOut,
  frameCount,
  frameLayout,
  frameSize,
  frameTime,
  isPlayingAt,
  outputDuration,
  outputTimeOf,
  songTimeAt,
  tabX,
  visibleTabNotes,
  type AudioCodecName,
  type ExportTiming,
  type VideoCodecName,
} from "@/engine/export/plan";
import { scheduleExportAudio } from "@/engine/export/schedule";
import { createDemoSong } from "@/engine/music/demo-songs";
import { compileTimeline, performanceRange } from "@/engine/playback/timeline";
import type { ScheduledNote, TransportSink } from "@/engine/playback/transport";

const timing = (o: Partial<ExportTiming> = {}): ExportTiming => ({
  rangeStart: 0,
  rangeEnd: 10,
  speed: 1,
  fps: 30,
  leadIn: 1,
  tail: 2,
  ...o,
});

describe("export formats and layout", () => {
  it("sizes frames by the short side", () => {
    expect(frameSize("16:9", 1080)).toEqual({ width: 1920, height: 1080 });
    expect(frameSize("16:9", 720)).toEqual({ width: 1280, height: 720 });
    expect(frameSize("9:16", 1080)).toEqual({ width: 1080, height: 1920 });
    expect(frameSize("1:1", 720)).toEqual({ width: 720, height: 720 });
  });

  it("keeps every band inside the frame and the bands from overlapping", () => {
    for (const aspect of ["16:9", "9:16", "1:1"] as const) {
      for (const res of [720, 1080] as const) {
        for (const title of [true, false]) {
          for (const tab of [true, false]) {
            for (const brand of [true, false]) {
              const L = frameLayout(aspect, res, { title, tab, brand, strings: 6 });
              const rects = [L.title, L.stage, L.tab, L.brand].filter((r) => r !== null);
              for (const r of rects) {
                expect(r.x).toBeGreaterThanOrEqual(0);
                expect(r.y).toBeGreaterThanOrEqual(0);
                expect(r.x + r.w).toBeLessThanOrEqual(L.width);
                expect(r.y + r.h).toBeLessThanOrEqual(L.height);
              }
              // vertical order: title above stage above tab above brand
              if (L.title) expect(L.title.y + L.title.h).toBeLessThanOrEqual(L.stage.y);
              if (L.tab) expect(L.stage.y + L.stage.h).toBeLessThanOrEqual(L.tab.y);
              if (L.tab && L.brand) expect(L.tab.y + L.tab.h).toBeLessThanOrEqual(L.brand.y);
              if (!L.tab && L.brand) expect(L.stage.y + L.stage.h).toBeLessThanOrEqual(L.brand.y);
              // the fretboard keeps most of the frame
              expect(L.stage.h).toBeGreaterThan(L.height * 0.4);
            }
          }
        }
      }
    }
  });

  it("scales text with resolution", () => {
    expect(frameLayout("16:9", 720, { title: true, tab: true, brand: true, strings: 6 }).unit).toBeCloseTo(720 / 1080);
  });
});

describe("export timing", () => {
  it("adds lead-in and tail, and divides by speed", () => {
    expect(outputDuration(timing())).toBe(13);
    expect(outputDuration(timing({ speed: 0.5 }))).toBe(23);
    expect(frameCount(timing())).toBe(390);
    expect(frameCount(timing({ fps: 60 }))).toBe(780);
  });

  it("timestamps frames exactly (no accumulated drift)", () => {
    expect(frameTime(0, 30)).toBe(0);
    expect(frameTime(29_999, 30)).toBe(29_999 / 30);
    let acc = 0;
    for (let i = 0; i < 29_999; i++) acc += 1 / 30;
    expect(Math.abs(acc - frameTime(29_999, 30))).toBeGreaterThan(0); // why we do not accumulate
  });

  it("maps output time to song time and back", () => {
    const t = timing({ rangeStart: 4, rangeEnd: 8, speed: 0.75 });
    expect(songTimeAt(t, 0)).toBe(4); // lead-in: rest at the range start
    expect(songTimeAt(t, 1)).toBe(4);
    expect(songTimeAt(t, 3)).toBeCloseTo(4 + 2 * 0.75);
    expect(songTimeAt(t, 100)).toBe(8); // tail: held at the end
    for (const s of [4, 5.5, 7.9]) expect(songTimeAt(t, outputTimeOf(t, s))).toBeCloseTo(s);
    expect(isPlayingAt(t, 0.5)).toBe(false);
    expect(isPlayingAt(t, 1.5)).toBe(true);
  });

  it("fades the last part of the soundtrack to silence", () => {
    const sr = 100;
    const x = new Float32Array(300).fill(1);
    fadeOut(x, sr, 1);
    expect(x[199]).toBe(1);
    expect(x[250]).toBeCloseTo(0.49, 1);
    expect(x[299]).toBe(0);
  });
});

describe("export audio scheduling (A/V sync)", () => {
  class Recorder implements TransportSink {
    notes: ScheduledNote[] = [];
    clicks: number[] = [];
    now() {
      return 0;
    }
    scheduleNote(n: ScheduledNote) {
      this.notes.push(n);
    }
    scheduleClick(at: number) {
      this.clicks.push(at);
    }
    cancelFrom() {}
    releaseAll() {}
  }

  it("schedules every note in the range at the output time the video shows it", () => {
    const tl = compileTimeline(createDemoSong());
    for (const speed of [1, 0.6, 1.25]) {
      const t = timing({ rangeStart: 0, rangeEnd: tl.duration, speed });
      const rec = new Recorder();
      scheduleExportAudio(tl, t, rec);
      const audible = tl.notes.filter((n) => !n.audio.silent);
      expect(rec.notes.length).toBe(audible.length);
      for (const s of rec.notes) {
        expect(s.startAt).toBeCloseTo(outputTimeOf(t, s.note.start), 9);
        // …and the frame at that time shows the note's start under the playhead.
        expect(songTimeAt(t, s.startAt)).toBeCloseTo(s.note.start, 9);
      }
    }
  });

  it("exports a bar range (the loop) without notes outside it", () => {
    const tl = compileTimeline(createDemoSong());
    const r = performanceRange(tl, 1, 2)!;
    const t = timing({ rangeStart: r.first.start, rangeEnd: r.last.end, speed: 0.8 });
    const rec = new Recorder();
    scheduleExportAudio(tl, t, rec);
    expect(rec.notes.length).toBeGreaterThan(0);
    for (const s of rec.notes) {
      expect(s.note.start).toBeGreaterThanOrEqual(r.first.start - 1e-9);
      expect(s.note.start).toBeLessThan(r.last.end);
      expect(s.startAt).toBeGreaterThanOrEqual(t.leadIn - 1e-9);
    }
    const expected = tl.notes.filter((n) => !n.audio.silent && n.start >= r.first.start - 1e-9 && n.start < r.last.end);
    expect(rec.notes.length).toBe(expected.length);
  });

  it("respects mute/solo and the optional metronome", () => {
    const tl = compileTimeline(createDemoSong());
    const t = timing({ rangeEnd: tl.duration });
    const muted = new Recorder();
    scheduleExportAudio(tl, t, muted, { audible: () => false });
    expect(muted.notes).toHaveLength(0);
    const click = new Recorder();
    scheduleExportAudio(tl, t, click, { metronome: true });
    expect(click.clicks.length).toBeGreaterThan(4);
    expect(click.clicks[0]).toBeCloseTo(t.leadIn);
  });
});

describe("codec choice", () => {
  const v = (...c: VideoCodecName[]) => new Set(c);
  const a = (...c: AudioCodecName[]) => new Set(c);

  it("prefers H.264 + AAC for MP4, and says so honestly when it has to use Opus", () => {
    expect(chooseCodecs("mp4", v("avc", "vp9"), a("aac", "opus"))).toMatchObject({ video: "avc", audio: "aac", warnings: [] });
    const chromium = chooseCodecs("mp4", v("avc", "vp9", "vp8", "av1"), a("opus"))!;
    expect(chromium).toMatchObject({ video: "avc", audio: "opus" });
    expect(chromium.warnings.join(" ")).toMatch(/AAC/);
  });

  it("uses VP9 + Opus for WebM and refuses containers it cannot fill", () => {
    expect(chooseCodecs("webm", v("avc", "vp9"), a("opus"))).toMatchObject({ video: "vp9", audio: "opus" });
    expect(chooseCodecs("webm", v("avc"), a("opus"))).toBeNull(); // H.264 is not allowed in WebM
    expect(chooseCodecs("webm", v("vp8"), a("aac"))).toBeNull(); // nor AAC
    expect(chooseCodecs("mp4", v(), a("aac"))).toBeNull();
  });
});

describe("tab strip", () => {
  it("places the playhead and finds the visible notes", () => {
    const win = { seconds: 4, playhead: 0.25 };
    expect(tabX(win, 10, 10)).toBe(0.25);
    expect(tabX(win, 10, 13)).toBe(1);
    expect(tabX(win, 10, 9)).toBe(0);
    const notes = Array.from({ length: 100 }, (_, i) => ({ string: 0, fret: i, start: i * 0.5, end: i * 0.5 + 0.25 }));
    const vis = visibleTabNotes(notes, win, 10);
    expect(vis[0]!.start).toBe(9);
    expect(vis.at(-1)!.start).toBe(13);
    // A long note that started before the window but still rings is kept.
    const long = [{ string: 1, fret: 3, start: 2, end: 9.5 }, ...notes.slice(20)];
    expect(visibleTabNotes(long, win, 10)[0]!.fret).toBe(3);
  });
});

describe("export camera", () => {
  it("fits the neck across a landscape frame and along a vertical one", () => {
    const len = 5.3; // 22 frets of the default scale length
    const land = exportCamera(len, 16 / 9, "angled");
    expect(land.up).toEqual([0, 1, 0]);
    const vert = exportCamera(len, 9 / 16, "angled");
    expect(vert.up).toEqual([-1, 0, 0]); // nut at the top
    const dist = (c: typeof land) => Math.hypot(c.position[0] - c.target[0], c.position[1] - c.target[1], c.position[2] - c.target[2]);
    // the neck spans the visible width (landscape) / height (vertical)
    expect(2 * dist(land) * Math.tan((horizontalFov(land.fov, 16 / 9) * Math.PI) / 360)).toBeCloseTo(len * 1.06, 3);
    expect(dist(vert)).toBeCloseTo(fitDistance(len * 1.06, vert.fov), 3);
    expect(exportCamera(len, 1, "top").position[1]).toBeGreaterThan(0);
  });

  it("mirrors for left-handed players", () => {
    const r = exportCamera(5.3, 9 / 16, "angled", 1);
    const l = exportCamera(5.3, 9 / 16, "angled", -1);
    expect(l.target[0]).toBeCloseTo(-r.target[0]);
    expect(l.position[0]).toBeCloseTo(-r.position[0]);
    expect(l.up[0]).toBe(1);
  });
});

describe("framing", () => {
  it("fits the frets used in the range", async () => {
    const { fitFrets } = await import("@/engine/export/plan");
    const notes = [
      { fret: 3, start: 0 },
      { fret: 9, start: 1 },
      { fret: 15, start: 5 },
    ];
    expect(fitFrets(notes, 0, 2, 24)).toBe(11);
    expect(fitFrets(notes, 0, 10, 24)).toBe(17);
    expect(fitFrets(notes, 0, 10, 16)).toBe(16);
    expect(fitFrets([{ fret: 0, start: 0 }], 0, 1, 24)).toBe(5);
  });
});
