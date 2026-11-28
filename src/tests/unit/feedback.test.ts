import { describe, expect, it } from "vitest";
import { renderPluck } from "@/engine/audio/karplus-strong";
import { createDemoSong } from "@/engine/music/demo-songs";
import { midiToFrequency } from "@/engine/music/pitch";
import { compileTimeline } from "@/engine/playback/timeline";
import { NoteTracker } from "@/engine/pitch-detection/note-tracker";
import {
  estimateLatency,
  expectedFromTimeline,
  MonophonicFeedback,
  type ExpectedNote,
} from "@/engine/feedback/feedback";

const line = (times: number[], midi = 57): ExpectedNote[] => times.map((t, i) => ({ id: `n${i}`, time: t, midi, chord: false }));

describe("feedback matcher", () => {
  it("judges correct, early, late, wrong pitch and missed notes", () => {
    const fb = new MonophonicFeedback(line([1, 2, 3, 4, 5]), { speed: 1 });
    fb.addPlayed({ time: 1.02, midi: 57.1, confidence: 0.9 }); // on time
    fb.addPlayed({ time: 1.88, midi: 57, confidence: 0.9 }); // 120 ms early
    fb.addPlayed({ time: 3.15, midi: 57, confidence: 0.9 }); // 150 ms late
    fb.addPlayed({ time: 4.0, midi: 59, confidence: 0.9 }); // wrong pitch
    // nothing for 5 → missed
    fb.finish();
    expect(fb.results().map((r) => r.verdict)).toEqual(["correct", "early", "late", "wrong-pitch", "missed"]);
    expect(fb.results()[1]!.timingError).toBeCloseTo(-0.12);
    expect(fb.results()[3]!.pitchError).toBe(2);
    const s = fb.summary();
    expect([s.scored, s.correct, s.early, s.late, s.wrongPitch, s.missed]).toEqual([5, 1, 1, 1, 1, 1]);
    expect(s.pitchAccuracy).toBeCloseTo(3 / 5);
    expect(s.onTime).toBeCloseTo(1 / 5);
    expect(s.score).toBe(40);
    expect(s.meanOffsetMs).toBe(Math.round((20 - 120 + 150) / 3));
  });

  it("prefers the right pitch over a closer wrong one, and counts extra notes", () => {
    const fb = new MonophonicFeedback(line([1]), { speed: 1 });
    fb.addPlayed({ time: 1.0, midi: 60, confidence: 0.9 });
    fb.addPlayed({ time: 1.05, midi: 57, confidence: 0.9 });
    fb.addPlayed({ time: 2.5, midi: 57, confidence: 0.9 }); // nothing expected here
    fb.finish();
    expect(fb.results()[0]).toMatchObject({ verdict: "correct" });
    expect(fb.summary().extra).toBe(2);
  });

  it("scales time tolerances with playback speed", () => {
    // 50 % speed: 60 ms real = 30 ms of song time.
    const fb = new MonophonicFeedback(line([1]), { speed: 0.5 });
    fb.addPlayed({ time: 1.025, midi: 57, confidence: 0.9 }); // 25 ms song = 50 ms real: on time
    fb.finish();
    expect(fb.results()[0]!.verdict).toBe("correct");
    expect(fb.results()[0]!.timingError).toBeCloseTo(0.05);
    const fast = new MonophonicFeedback(line([1]), { speed: 2 });
    fast.addPlayed({ time: 1.1, midi: 57, confidence: 0.9 }); // 100 ms song = 50 ms real
    fast.finish();
    expect(fast.results()[0]!.verdict).toBe("correct");
  });

  it("does not score chords and does not call chord notes extra", () => {
    const expected: ExpectedNote[] = [
      { id: "a", time: 1, midi: 45, chord: true },
      { id: "b", time: 1, midi: 52, chord: true },
      { id: "c", time: 2, midi: 57, chord: false },
    ];
    const fb = new MonophonicFeedback(expected, { speed: 1 });
    fb.addPlayed({ time: 1.01, midi: 45, confidence: 0.9 });
    fb.addPlayed({ time: 2.0, midi: 57, confidence: 0.9 });
    fb.finish();
    expect(fb.results().map((r) => r.verdict)).toEqual(["not-scored", "not-scored", "correct"]);
    expect(fb.summary()).toMatchObject({ scored: 1, extra: 0, notScored: 2 });
  });

  it("closing a take judges notes up to the playhead and drops the ones never reached", () => {
    const fb = new MonophonicFeedback(line([1, 2, 3, 4]), { speed: 1 });
    fb.addPlayed({ time: 1.0, midi: 57, confidence: 0.9 });
    fb.close(2.2);
    expect(fb.results().map((r) => r.verdict)).toEqual(["correct", "missed"]);
  });

  it("ignores unpitched sounds (clicks, pick noise)", () => {
    const fb = new MonophonicFeedback(line([1]), { speed: 1 });
    fb.addPlayed({ time: 1.0, midi: null, confidence: 0 });
    fb.addPlayed({ time: 3.0, midi: null, confidence: 0 });
    fb.finish();
    expect(fb.results()[0]!.verdict).toBe("missed");
    expect(fb.summary().extra).toBe(0);
  });

  it("finalises incrementally as time passes", () => {
    const fb = new MonophonicFeedback(line([1, 2]), { speed: 1 });
    fb.addPlayed({ time: 1.0, midi: 57, confidence: 0.9 });
    expect(fb.update(1.1)).toEqual([]); // window still open
    expect(fb.update(1.3).map((r) => r.verdict)).toEqual(["correct"]);
    expect(fb.update(2.3).map((r) => r.verdict)).toEqual(["missed"]);
  });

  it("builds expected notes from a timeline, flagging chords and skipping legato slide targets", () => {
    const tl = compileTimeline(createDemoSong());
    const exp = expectedFromTimeline(tl.byTrack.get("lead")!);
    expect(exp.filter((e) => e.chord)).toHaveLength(10); // the two final Am chords
    expect(exp.length).toBe(tl.byTrack.get("lead")!.length - 1); // one silent slide target
  });
});

describe("latency calibration", () => {
  it("takes the median delay and rejects outliers", () => {
    const clicks = [1, 2, 3, 4, 5, 6, 7, 8];
    const onsets = clicks.map((c, i) => c + 0.085 + (i % 2 ? 0.004 : -0.004));
    onsets[3] = 4.4; // a stray noise
    const est = estimateLatency(clicks, onsets);
    expect(est.latency).toBeCloseTo(0.085, 2);
    expect(est.ok).toBe(true);
    expect(est.samples).toBe(7);
  });
  it("is not ok with too few matches", () => {
    expect(estimateLatency([1, 2, 3, 4], [1.1]).ok).toBe(false);
  });
});

describe("full offline pipeline: synthesized playing → tracker → latency → feedback", () => {
  it("scores a played line, including a wrong note and a missed one", () => {
    const SR = 48000;
    // Expected: A3 quarter notes at 120 bpm from t = 1 s.
    const expected = line([1, 1.5, 2, 2.5, 3, 3.5], 57);
    // The player: 120 ms of latency, small timing wobble, one wrong note (B3), one missed note.
    const latency = 0.12;
    const played = [
      { t: 1.01, m: 57 },
      { t: 1.49, m: 57 },
      { t: 2.0, m: 59 },
      { t: 2.53, m: 57 },
      { t: 3.0, m: 57 },
      // 3.5 missed
    ];
    const audio = new Float32Array(SR * 5);
    played.forEach((p, k) => {
      const tone = renderPluck(midiToFrequency(p.m), SR, 0.45, { seed: k + 1 });
      const at = Math.floor((p.t + latency) * SR);
      for (let i = 0; i < tone.length && at + i < audio.length; i++) audio[at + i]! += tone[i]! * 0.6;
    });
    const tracker = new NoteTracker({ sampleRate: SR });
    for (let i = 0; i < audio.length; i += 128) tracker.push(audio.subarray(i, i + 128), i / SR);
    const detected = tracker.takeEvents();

    const fb = new MonophonicFeedback(expected, { speed: 1 });
    for (const d of detected) fb.addPlayed({ time: d.time - latency, midi: d.midi, confidence: d.confidence });
    fb.finish();
    expect(fb.results().map((r) => r.verdict)).toEqual(["correct", "correct", "wrong-pitch", "correct", "correct", "missed"]);
    for (const r of fb.results().filter((x) => x.verdict === "correct")) expect(Math.abs(r.timingError!)).toBeLessThan(0.045);
  });
});
