import { describe, expect, it } from "vitest";
import { renderPluck } from "@/engine/audio/karplus-strong";
import { PolyphonicFeedback, type ExpectedNote } from "@/engine/feedback/feedback";
import { midiToFrequency } from "@/engine/music/pitch";
import { NoteTracker } from "@/engine/pitch-detection/note-tracker";
import { detectPolyphonicPitches } from "@/engine/pitch-detection/polyphonic";

const SR = 44100;

function synthChord(midis: number[], durationSec = 0.6): Float32Array {
  const len = Math.floor(SR * durationSec);
  const out = new Float32Array(len);
  const gain = 0.85 / midis.length;
  for (const m of midis) {
    const pluck = renderPluck(midiToFrequency(m), SR, durationSec);
    for (let i = 0; i < Math.min(len, pluck.length); i++) out[i]! += pluck[i]! * gain;
  }
  return out;
}

describe("detectPolyphonicPitches", () => {
  it("returns empty on silence", () => {
    const res = detectPolyphonicPitches(new Float32Array(4096), SR);
    expect(res.midis).toEqual([]);
    expect(res.pitchClasses).toEqual([]);
  });

  it("detects pitch classes of synthesized guitar triads", () => {
    // C major: C3 (48), E3 (52), G3 (55) → pitch classes 0, 4, 7
    const cMaj = synthChord([48, 52, 55]);
    const window = cMaj.subarray(Math.floor(SR * 0.05), Math.floor(SR * 0.05) + 4096);
    const res = detectPolyphonicPitches(window, SR);
    expect(res.pitchClasses).toEqual(expect.arrayContaining([0, 4, 7]));

    // A minor: A2 (45), E3 (52), A3 (57), C4 (60) → pitch classes 0, 4, 9
    const aMin = synthChord([45, 52, 57, 60]);
    const winAm = aMin.subarray(Math.floor(SR * 0.05), Math.floor(SR * 0.05) + 4096);
    const resAm = detectPolyphonicPitches(winAm, SR);
    expect(resAm.pitchClasses).toEqual(expect.arrayContaining([0, 4, 9]));
  });
});

describe("PolyphonicFeedback", () => {
  const chordAt = (time: number, midis: number[], prefix: string): ExpectedNote[] =>
    midis.map((midi, i) => ({ id: `${prefix}-${i}`, time, midi, chord: true }));

  it("scores chords as correct, early, late, wrong-pitch and missed", () => {
    const expected: ExpectedNote[] = [
      ...chordAt(1.0, [48, 52, 55], "c"), // C major (0, 4, 7)
      ...chordAt(2.0, [45, 52, 57, 60], "am"), // A minor (0, 4, 9)
      ...chordAt(3.0, [43, 47, 50], "g"), // G major (2, 7, 11)
    ];
    const fb = new PolyphonicFeedback(expected, { speed: 1 });
    // Right C major on time
    fb.addPlayed({ time: 1.02, midi: null, midis: [48, 52, 55], confidence: 0 });
    // Wrong chord at t=2 (played C major instead of Am → C and E match, A is wrong)
    fb.addPlayed({ time: 2.01, midi: null, midis: [48, 52, 55], confidence: 0 });
    // Nothing at t=3 → missed
    fb.finish();

    const byId = Object.fromEntries(fb.results().map((r) => [r.id, r.verdict]));
    expect([byId["c-0"], byId["c-1"], byId["c-2"]]).toEqual(["correct", "correct", "correct"]);
    expect([byId["am-0"], byId["am-1"], byId["am-2"], byId["am-3"]]).toEqual([
      "wrong-pitch",
      "correct",
      "wrong-pitch",
      "correct",
    ]);
    expect([byId["g-0"], byId["g-1"], byId["g-2"]]).toEqual(["missed", "missed", "missed"]);
    expect(fb.summary().extra).toBe(0);
    expect(fb.summary().notScored).toBe(0);
  });

  it("scores end-to-end synthesized chords through NoteTracker", () => {
    const totalSec = 2.6;
    const audio = new Float32Array(Math.floor(SR * totalSec));
    const place = (sec: number, buf: Float32Array) => {
      const start = Math.floor(sec * SR);
      for (let i = 0; i < buf.length && start + i < audio.length; i++) audio[start + i]! += buf[i]!;
    };
    place(0.5, synthChord([48, 52, 55], 0.7)); // C major
    place(1.5, synthChord([45, 52, 57, 60], 0.7)); // A minor

    const tracker = new NoteTracker({ sampleRate: SR });
    const events = [];
    for (let i = 0; i < audio.length; i += 1024) {
      tracker.push(audio.subarray(i, Math.min(audio.length, i + 1024)), i / SR);
      events.push(...tracker.takeEvents());
    }

    const expected: ExpectedNote[] = [
      ...chordAt(0.5, [48, 52, 55], "c"),
      ...chordAt(1.5, [45, 52, 57, 60], "am"),
    ];
    const fb = new PolyphonicFeedback(expected, { speed: 1 });
    for (const e of events) fb.addPlayed({ time: e.time, midi: e.midi, midis: e.midis, confidence: e.confidence });
    fb.finish();

    const s = fb.summary();
    expect(s.scored).toBe(7);
    expect(s.pitchAccuracy).toBeGreaterThanOrEqual(0.85);
    expect(s.score).toBeGreaterThanOrEqual(80);
  });
});
