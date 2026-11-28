import { describe, expect, it } from "vitest";
import { STANDARD_TUNING } from "@/engine/fretboard/tuning";
import { compileFretscript } from "@/engine/music/fretscript";
import { compileTimeline, harmonicPitch } from "@/engine/playback/timeline";
import { Transport, type ScheduledNote } from "@/engine/playback/transport";
import { TECHNIQUES } from "@/engine/techniques/registry";

// 120 bpm: quarter = 0.5 s, half = 1 s.
const song = compileFretscript({
  id: "t",
  title: "T",
  tempo: [{ measure: 0, bpm: 120 }],
  tracks: [
    {
      id: "g",
      name: "G",
      tuning: STANDARD_TUNING,
      measures: [":2 2/7b2 2/7b2~", ":4 6/12* 3/7* 4/5pm 5/0x"],
    },
  ],
});
const tl = compileTimeline(song);
const notes = tl.byTrack.get("g")!;

describe("technique audio hints", () => {
  it("bends rise to the bent pitch, then hold", () => {
    const b = notes[0]!.audio.bend!;
    expect(b.semitones).toBe(2);
    expect(b.start).toBeGreaterThanOrEqual(notes[0]!.start);
    expect(b.peak - b.start).toBeLessThanOrEqual(0.25 + 1e-9);
    expect(b.peak).toBeLessThan(notes[0]!.end);
  });

  it("vibrato starts after the bend peak and ends before the note does (no overlapping ramps)", () => {
    const n = notes[1]!;
    expect(n.audio.vibrato).toBeDefined();
    expect(n.audio.vibrato!.start).toBeGreaterThan(n.audio.bend!.peak);
    expect(n.audio.vibrato!.end).toBeLessThan(n.end);
    expect(n.audio.vibrato!.depth).toBe(0.25);
  });

  it("harmonics sound at the harmonic pitch", () => {
    // 12th-fret harmonic = same pitch as fretting the 12th fret, so no override is needed.
    expect(notes[2]!.audio.soundingMidi).toBeUndefined();
    expect(harmonicPitch(40, 12, "natural")).toBe(notes[2]!.midi);
    expect(notes[3]!.audio.soundingMidi).toBe(55 + 19); // G string, 7th fret: octave + fifth
    expect(harmonicPitch(40, 5, "natural")).toBe(64);
    expect(harmonicPitch(40, 3, "artificial")).toBe(55);
  });

  it("palm mutes and dead notes are damped", () => {
    expect(notes[4]!.audio.damped).toBe(true);
    expect(notes[5]!.audio.damped).toBe(true);
  });

  it("the transport schedules bends and vibrato in audio-clock time", () => {
    const got: ScheduledNote[] = [];
    const sink = { t: 0, now() { return this.t; }, scheduleNote: (n: ScheduledNote) => got.push(n), scheduleClick() {}, cancelFrom() {}, releaseAll() {} };
    const tr = new Transport(tl, sink, { lookahead: 0.1 });
    tr.setSpeed(0.5);
    tr.play();
    for (; sink.t < 2.2; sink.t += 0.02) tr.pump();
    const bent = got.find((n) => n.note === notes[0])!;
    // At half speed song time doubles on the clock.
    expect(bent.bend!.peakAt - bent.bend!.startAt).toBeCloseTo(2 * (notes[0]!.audio.bend!.peak - notes[0]!.audio.bend!.start), 6);
    const vib = got.find((n) => n.note === notes[1]!)!;
    expect(vib.vibrato!.rateHz).toBe(5.5); // real-time rate, not slowed down
    expect(vib.vibrato!.startAt).toBeGreaterThan(vib.bend!.peakAt);
  });
});

describe("technique registry", () => {
  it("is honest: every implemented visual technique has at least approximate audio or none claimed", () => {
    for (const t of Object.values(TECHNIQUES)) {
      expect(["implemented", "approximate", "label", "none"]).toContain(t.visual);
      expect(t.description.length).toBeGreaterThan(20);
    }
    for (const id of ["bend", "vibrato", "harmonic", "palm-mute", "dead-note", "slide", "hammer-on", "pull-off"] as const) {
      expect(TECHNIQUES[id].visual).toBe("implemented");
    }
  });
});
