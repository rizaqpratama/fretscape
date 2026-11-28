import { describe, expect, it } from "vitest";
import { STANDARD_TUNING } from "@/engine/fretboard/tuning";
import {
  applyFingering,
  optimizeFingering,
  suggestFingerings,
  type FingeringEvent,
} from "@/engine/fingering";
import { createDemoSong } from "@/engine/music/demo-songs";
import { nameToMidi } from "@/engine/music/pitch";

const GUITAR = { tuning: STANDARD_TUNING, fretCount: 22 };

/** A monophonic line, one note every `step` seconds, legato. */
function line(names: string[], step = 0.25): FingeringEvent[] {
  return names.map((n, i) => ({ time: i * step, end: (i + 1) * step, notes: [{ midi: nameToMidi(n) }] }));
}
const chord = (names: string[], time = 0, dur = 1): FingeringEvent => ({
  time,
  end: time + dur,
  notes: names.map((n) => ({ midi: nameToMidi(n) })),
});
const pos = (r: ReturnType<typeof optimizeFingering>) =>
  r.events.map((e) => e.notes.map((n) => `${n.string}/${n.fret}`).join(" "));

describe("fingering optimizer", () => {
  it("plays a C major scale in open position with fingers matching frets", () => {
    const r = optimizeFingering(line(["C3", "D3", "E3", "F3", "G3", "A3", "B3", "C4"]), GUITAR);
    expect(pos(r)).toEqual(["4/3", "3/0", "3/2", "3/3", "2/0", "2/2", "1/0", "1/1"]);
    for (const e of r.events) for (const n of e.notes) if (n.fret > 0) expect(n.finger).toBe(n.fret);
    expect(r.unplayable).toEqual([]);
  });

  it("keeps a pentatonic run in one position instead of jumping around", () => {
    // A minor pentatonic box: every note fits at the fifth position.
    const r = optimizeFingering(
      line(["A3", "C4", "D4", "E4", "G4", "A4", "C5"]),
      GUITAR,
      { openStrings: -1 },
    );
    const hands = new Set(r.events.map((e) => e.handPosition));
    expect(hands.size).toBe(1);
    expect([...hands][0]).toBe(5);
  });

  it("finds the standard open C chord and its fingering", () => {
    const r = optimizeFingering([chord(["C3", "E3", "G3", "C4", "E4"])], GUITAR);
    const notes = [...r.events[0]!.notes].sort((a, b) => b.string - a.string);
    expect(notes.map((n) => [n.string, n.fret, n.finger ?? 0])).toEqual([
      [4, 3, 3],
      [3, 2, 2],
      [2, 0, 0],
      [1, 1, 1],
      [0, 0, 0],
    ]);
  });

  it("never puts two notes of an event on the same string, and respects the hand span", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const events: FingeringEvent[] = [];
    for (let i = 0; i < 200; i++) {
      const size = 1 + Math.floor(rnd() * 3);
      const base = 45 + Math.floor(rnd() * 24);
      const notes = [...new Set(Array.from({ length: size }, (_, k) => base + k * (3 + Math.floor(rnd() * 3))))];
      events.push({ time: i * 0.3, end: i * 0.3 + 0.3, notes: notes.map((midi) => ({ midi })) });
    }
    const r = optimizeFingering(events, GUITAR);
    r.events.forEach((e, i) => {
      const strings = e.notes.map((n) => n.string);
      expect(new Set(strings).size).toBe(strings.length);
      for (const n of e.notes) expect(STANDARD_TUNING[n.string]! + n.fret).toBe(n.midi);
      const fretted = e.notes.filter((n) => n.fret > 0).map((n) => n.fret);
      if (fretted.length) expect(Math.max(...fretted) - Math.min(...fretted)).toBeLessThanOrEqual(4);
      expect(e.notes.length + r.unplayable.filter((u) => u.event === i).length).toBe(events[i]!.notes.length);
    });
  });

  it("keeps locked tab positions and only chooses fingers", () => {
    const events: FingeringEvent[] = [
      { time: 0, end: 0.5, notes: [{ midi: 64, locked: { string: 2, fret: 9 } }] },
      { time: 0.5, end: 1, notes: [{ midi: 67, locked: { string: 1, fret: 8 } }] },
    ];
    const r = optimizeFingering(events, GUITAR);
    expect(pos(r)).toEqual(["2/9", "1/8"]);
    // One hand position covers both: frets 9 and 8 are played by adjacent fingers, no shift.
    const [f1, f2] = r.events.map((e) => e.notes[0]!.finger!);
    expect(f1! - f2!).toBe(1);
    expect(r.events[0]!.handPosition).toBe(r.events[1]!.handPosition);
    expect(f2).toBeLessThan(4);
  });

  it("reports notes that cannot be played and drops the minimum", () => {
    const r = optimizeFingering(
      [
        chord(["C2"]), // below low E
        chord(["E2", "F2"]), // both only on the low E string
      ],
      GUITAR,
    );
    expect(r.unplayable).toEqual([
      { event: 0, midi: 36 },
      { event: 1, midi: 41 },
    ]);
    expect(pos(r)).toEqual(["", "5/0"]);
  });

  it("ranks alternatives by the cost of the best full path through them", () => {
    const r = optimizeFingering(line(["E4"]), GUITAR, { openStrings: 0 });
    const alts = r.alternatives(0);
    expect(alts.length).toBeGreaterThanOrEqual(4);
    expect(alts[0]!.costDelta).toBe(0);
    expect(`${alts[0]!.notes[0]!.string}/${alts[0]!.notes[0]!.fret}`).toBe(pos(r)[0]);
    for (let i = 1; i < alts.length; i++) expect(alts[i]!.costDelta).toBeGreaterThanOrEqual(alts[i - 1]!.costDelta);
  });

  it("alternatives account for the neighbours, not just the note itself", () => {
    // The top-ranked alternative must be the note actually chosen on the optimal path.
    const events = line(["A4", "B4", "C5", "D5", "E5"]);
    const r = optimizeFingering(events, GUITAR, { openStrings: -1, anchorPosition: 7 });
    const mid = r.alternatives(2);
    const chosen = r.events[2]!.notes[0]!;
    expect(mid[0]!.notes[0]).toMatchObject({ string: chosen.string, fret: chosen.fret });
  });

  it("honours preferences: anchor position and avoiding open strings", () => {
    const melody = line(["E4", "G4", "A4", "B4", "D5", "E5"]);
    const open = optimizeFingering(melody, GUITAR, { openStrings: 1 });
    expect(open.events[0]!.notes[0]!.fret).toBe(0);
    const high = optimizeFingering(melody, GUITAR, { openStrings: -1, anchorPosition: 12, anchorWeight: 2 });
    for (const e of high.events) {
      expect(e.notes[0]!.fret).toBeGreaterThan(0);
      expect(e.handPosition).toBeGreaterThanOrEqual(9);
    }
  });

  it("respects a capo: nothing below it, capo fret acts as the open string", () => {
    const r = optimizeFingering(line(["F#4", "A4", "B4"]), { ...GUITAR, capo: 2 }, { openStrings: 1 });
    for (const e of r.events) for (const n of e.notes) expect(n.fret).toBeGreaterThanOrEqual(2);
    expect(r.events[0]!.notes[0]).toMatchObject({ string: 0, fret: 2 });
    expect(r.events[0]!.notes[0]!.finger).toBeUndefined();
  });

  it("offers several distinct whole-passage fingerings", () => {
    const s = suggestFingerings(line(["A4", "C5", "D5", "E5", "G5", "A5"]), GUITAR, {}, 3);
    expect(s.length).toBe(3);
    const sigs = s.map((x) => pos(x.result).join("|"));
    expect(new Set(sigs).size).toBe(3);
    for (let i = 1; i < s.length; i++) expect(s[i]!.neutralCost).toBeGreaterThanOrEqual(s[i - 1]!.neutralCost);
  });

  it("handles long pieces quickly", () => {
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const events: FingeringEvent[] = Array.from({ length: 2000 }, (_, i) => ({
      time: i * 0.15,
      end: i * 0.15 + 0.15,
      notes: [{ midi: 48 + Math.floor(rnd() * 30) }],
    }));
    const t0 = performance.now();
    const r = optimizeFingering(events, GUITAR);
    const ms = performance.now() - t0;
    expect(r.events).toHaveLength(2000);
    expect(ms).toBeLessThan(1500);
  });
});

describe("applying fingering to tracks", () => {
  it("fingers-only keeps every tab position and assigns fingers to fretted notes", () => {
    const song = createDemoSong();
    const rep = applyFingering(song, "rhythm", "fingers-only");
    expect(rep.changedPositions).toBe(0);
    expect(rep.dropped).toBe(0);
    const orig = song.tracks.find((t) => t.id === "rhythm")!;
    rep.track.notes.forEach((n, i) => {
      expect([n.string, n.fret]).toEqual([orig.notes[i]!.string, orig.notes[i]!.fret]);
      if (n.fret > 0) expect(n.finger).toBeGreaterThanOrEqual(1);
    });
  });

  it("reposition keeps pitches, keeps legato notes on their strings, and does not mutate the song", () => {
    const song = createDemoSong();
    const snapshot = JSON.stringify(song);
    const rep = applyFingering(song, "lead", "reposition", { anchorPosition: 7, openStrings: -1 });
    expect(JSON.stringify(song)).toBe(snapshot);
    const lead = song.tracks.find((t) => t.id === "lead")!;
    const byId = new Map(lead.notes.map((n) => [n.id, n]));
    for (const n of rep.track.notes) {
      const o = byId.get(n.id)!;
      expect(n.midiNote).toBe(o.midiNote);
      expect(lead.tuning[n.string]! + n.fret).toBe(n.midiNote);
      if (o.techniques.some((t) => t.type === "hammer-on" || t.type === "pull-off" || t.type === "slide")) {
        expect([n.string, n.fret]).toEqual([o.string, o.fret]);
      }
    }
    expect(rep.changedPositions).toBeGreaterThan(0);
  });
});

describe("per-note alternatives", () => {
  it("ranks positions for one note with the rest of the track fixed", async () => {
    const { eventAlternatives, setEventPositions } = await import("@/engine/fingering");
    const song = createDemoSong();
    const rhythm = song.tracks.find((t) => t.id === "rhythm")!;
    const first = rhythm.notes[0]!; // open A string
    const alt = eventAlternatives(song, "rhythm", first.id);
    expect(alt.noteIds).toEqual([first.id]);
    expect(alt.alternatives.length).toBeGreaterThanOrEqual(2);
    expect(alt.alternatives[0]!.costDelta).toBe(0);
    for (const a of alt.alternatives) expect(a.notes[0]!.midi).toBe(first.midiNote);
    const other = alt.alternatives.find((a) => a.notes[0]!.string !== first.string)!;
    const moved = setEventPositions(rhythm, alt.noteIds, other.notes);
    const n = moved.notes.find((x) => x.id === first.id)!;
    expect(rhythm.tuning[n.string]! + n.fret).toBe(first.midiNote);
    expect(n.string).not.toBe(first.string);
  });

  it("refuses to move notes tied together by legato techniques", async () => {
    const { eventAlternatives } = await import("@/engine/fingering");
    const song = createDemoSong();
    const hammer = song.tracks[0]!.notes.find((n) => n.techniques.some((t) => t.type === "hammer-on"))!;
    const alt = eventAlternatives(song, "lead", hammer.id);
    expect(alt.alternatives).toEqual([]);
    expect(alt.reason).toMatch(/hammer-on/);
  });
});

describe("familiar open-chord shapes", () => {
  it("recognizes full and partial shapes, relative to the capo, in standard tuning only", async () => {
    const { matchChordShape } = await import("@/engine/fingering");
    const am = [
      { string: 4, fret: 0 },
      { string: 3, fret: 2 },
      { string: 2, fret: 2 },
      { string: 1, fret: 1 },
      { string: 0, fret: 0 },
    ];
    const full = matchChordShape(am, STANDARD_TUNING);
    expect(full?.shape.name).toBe("Am");
    expect(full?.fingers).toEqual([undefined, 2, 3, 1, undefined]);
    // Partial strum (D, G, B strings only) still counts.
    expect(matchChordShape(am.slice(1, 4), STANDARD_TUNING)?.shape.name).toBe("Am");
    // Two notes are too few to call it a shape.
    expect(matchChordShape(am.slice(1, 3), STANDARD_TUNING)).toBeNull();
    // Capo 2: the same shape two frets up.
    const capoAm = am.map((p) => ({ ...p, fret: p.fret + 2 }));
    expect(matchChordShape(capoAm, STANDARD_TUNING, 2)?.shape.name).toBe("Am");
    expect(matchChordShape(capoAm, STANDARD_TUNING)).toBeNull();
    // Drop D: shapes are standard-tuning shapes.
    const dropD = [64, 59, 55, 50, 45, 38];
    expect(matchChordShape(am, dropD)).toBeNull();
  });

  it("fingers a partial Am the way teachers do (2-3-1), not one finger per fret", () => {
    const song = createDemoSong();
    const rep = applyFingering(song, "rhythm", "fingers-only");
    const chord = rep.track.notes.filter((n) => n.startTick === 960).sort((a, b) => b.string - a.string);
    // D string fret 2 = finger 2, G string fret 2 = finger 3, B string fret 1 = finger 1.
    expect(chord.map((n) => [n.string, n.fret, n.finger])).toEqual([
      [3, 2, 2],
      [2, 2, 3],
      [1, 1, 1],
    ]);
  });

  it("keeps the demo's final open Am chords instead of moving them to 5th position", () => {
    const song = createDemoSong();
    const lead = song.tracks.find((t) => t.id === "lead")!;
    const finalChords = lead.notes.filter((n) => n.startTick >= 6 * 3840 + 1920);
    const rep = applyFingering(song, "lead", "reposition");
    for (const o of finalChords) {
      const n = rep.track.notes.find((x) => x.id === o.id)!;
      expect([n.string, n.fret]).toEqual([o.string, o.fret]);
    }
    // With the preference switched off, the old behaviour (movable shape) comes back.
    const off = applyFingering(song, "lead", "reposition", { familiarShapes: 0 });
    expect(off.track.notes.some((n, i) => finalChords.some((o) => o.id === n.id && (n.fret !== o.fret || n.string !== o.string)) && i >= 0)).toBe(true);
  });

  it("lands on an open C after a high passage instead of a movable shape", () => {
    const events: FingeringEvent[] = [
      ...line(["A4", "C5", "D5", "E5"]).map((e) => ({ ...e, notes: e.notes.map((n) => ({ ...n })) })),
      chord(["C3", "E3", "G3", "C4", "E4"], 1, 2),
    ];
    const r = optimizeFingering(events, GUITAR, { openStrings: -1 }); // even when open strings are discouraged
    const last = r.events[4]!;
    expect(last.notes.some((n) => n.fret === 0)).toBe(true);
    expect(r.alternatives(4)[0]!.shape).toBe("C");
  });
});

describe("shift cost", () => {
  it("is linear for small moves and flattens out for big jumps", async () => {
    const { shiftDistance } = await import("@/engine/fingering/optimizer");
    expect([1, 2, 3, 4].map(shiftDistance)).toEqual([1, 2, 3, 4]);
    expect(shiftDistance(9)).toBeLessThan(2 * shiftDistance(4) - 1);
    for (let d = 1; d < 20; d++) expect(shiftDistance(d + 1)).toBeGreaterThan(shiftDistance(d));
  });
});
