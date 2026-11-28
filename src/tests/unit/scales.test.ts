import { describe, expect, it } from "vitest";
import { compileTimeline } from "@/engine/playback/timeline";
import { scaleRunSong } from "@/engine/exercises/scale-run";
import { STANDARD_TUNING } from "@/engine/fretboard/tuning";
import { SongSchema } from "@/engine/music/schema";
import { fingerString, scaleOnNeck, scalePatterns, type ScalePattern } from "@/engine/theory/scale-patterns";
import { SCALE_TYPES, scaleFormula, scaleType, spellScale } from "@/engine/theory/scales";

const neck = (rootPc: number, id: string) => ({ rootPc, scale: scaleType(id), tuning: STANDARD_TUNING, fretCount: 22 });
/** Frets per string, low E first: "5,8|5,7|…" */
const shape = (p: ScalePattern) =>
  [5, 4, 3, 2, 1, 0]
    .map((s) => p.notes.filter((n) => n.string === s).map((n) => n.fret).join(","))
    .join("|");
const fingers = (p: ScalePattern) =>
  [5, 4, 3, 2, 1, 0]
    .map((s) => p.notes.filter((n) => n.string === s).map((n) => n.finger ?? 0).join(""))
    .join("|");

describe("scale spelling", () => {
  it("spells one letter per degree", () => {
    expect(spellScale(0, scaleType("major"))).toEqual(["C", "D", "E", "F", "G", "A", "B"]);
    expect(spellScale(9, scaleType("minor"))).toEqual(["A", "B", "C", "D", "E", "F", "G"]);
    expect(spellScale(8, scaleType("major"))).toEqual(["Ab", "Bb", "C", "Db", "Eb", "F", "G"]);
    expect(spellScale(5, scaleType("lydian"))).toEqual(["F", "G", "A", "B", "C", "D", "E"]);
    expect(spellScale(9, scaleType("harmonic-minor"))).toEqual(["A", "B", "C", "D", "E", "F", "G#"]);
  });
  it("picks the root spelling with fewer accidentals", () => {
    expect(spellScale(1, scaleType("minor"))[0]).toBe("C#"); // C# minor, not Db minor (Fb, Bbb…)
    expect(spellScale(1, scaleType("major"))[0]).toBe("Db"); // Db major (5 flats) over C# major (7 sharps)
    expect(spellScale(6, scaleType("major"))[0]).toBe("Gb"); // 6 vs 6: ties go to flats
    expect(spellScale(8, scaleType("minor"))[0]).toBe("G#"); // G# minor (5 sharps) over Ab minor (7 flats)
  });
  it("names the blues ♭5 and the lydian ♯4 by degree", () => {
    expect(scaleFormula(scaleType("blues"))).toEqual(["1", "♭3", "4", "♭5", "5", "♭7"]);
    expect(spellScale(9, scaleType("blues"))).toEqual(["A", "C", "D", "Eb", "E", "G"]);
    expect(scaleFormula(scaleType("lydian"))).toContain("♯4");
    expect(scaleFormula(scaleType("locrian"))).toEqual(["1", "♭2", "♭3", "4", "♭5", "♭6", "♭7"]);
  });
  it("every scale spells without doubled letters in every key", () => {
    for (const s of SCALE_TYPES.filter((x) => x.tones.length === 7)) {
      for (let pc = 0; pc < 12; pc++) {
        const letters = spellScale(pc, s).map((n) => n[0]);
        expect(new Set(letters).size, `${s.id} ${pc}`).toBe(7);
      }
    }
  });
});

describe("scale patterns", () => {
  it("builds the five standard A minor pentatonic boxes", () => {
    const boxes = scalePatterns(neck(9, "minor-pentatonic"), "boxes");
    expect(boxes.map((b) => b.index)).toEqual([1, 2, 3, 4, 5]);
    expect(shape(boxes[0]!)).toBe("5,8|5,7|5,7|5,7|5,8|5,8");
    expect(fingers(boxes[0]!)).toBe("14|13|13|13|14|14");
    expect(shape(boxes[1]!)).toBe("8,10|7,10|7,10|7,9|8,10|8,10");
    expect(boxes[0]!.notes.filter((n) => n.root).map((n) => `${n.string}/${n.fret}`)).toEqual(["5/5", "3/7", "0/5"]);
  });

  it("E minor pentatonic position 1 is the open-position box", () => {
    const box = scalePatterns(neck(4, "minor-pentatonic"), "boxes")[0]!;
    expect(shape(box)).toBe("0,3|0,2|0,2|0,2|0,3|0,3");
    expect(fingers(box)).toBe("03|02|02|02|03|03");
  });

  it("adds the blue note inside the boxes (A string 5-6-7, G string 5-7-8)", () => {
    const box = scalePatterns(neck(9, "blues"), "boxes")[0]!;
    expect(shape(box)).toBe("5,8|5,6,7|5,7|5,7,8|5,8|5,8");
    expect(fingers(box)).toBe("14|123|13|134|14|14");
    expect(box.notes.filter((n) => n.label === "♭5").map((n) => n.name)).toEqual(["Eb", "Eb"]);
  });

  it("builds seven 3-notes-per-string patterns for the major scale", () => {
    const pats = scalePatterns(neck(7, "major"), "3nps");
    expect(pats).toHaveLength(7);
    expect(shape(pats[0]!)).toBe("3,5,7|3,5,7|4,5,7|4,5,7|5,7,8|5,7,8");
    for (const p of pats) {
      for (let s = 0; s < 6; s++) expect(p.notes.filter((n) => n.string === s)).toHaveLength(3);
      const midis = p.notes.map((n) => n.midi);
      for (let i = 1; i < midis.length; i++) expect(midis[i]!).toBeGreaterThan(midis[i - 1]!);
      for (const n of p.notes) {
        expect(STANDARD_TUNING[n.string]! + n.fret).toBe(n.midi);
        if (n.fret > 0) expect(n.finger).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("every pattern contains only scale tones and every scale tone of its range", () => {
    for (const s of SCALE_TYPES) {
      for (const sys of ["boxes", "3nps"] as const) {
        if (sys === "boxes" && s.group !== "pentatonic") continue;
        if (sys === "3nps" && s.group === "pentatonic") continue;
        for (const p of scalePatterns(neck(2, s.id), sys)) {
          const pcs = new Set(p.notes.map((n) => n.midi % 12));
          const tones = new Set(s.tones.map(([i]) => (2 + i) % 12));
          for (const pc of pcs) expect(tones.has(pc)).toBe(true);
          expect(pcs.size).toBe(tones.size);
          expect(p.maxFret - p.minFret).toBeLessThanOrEqual(7);
        }
      }
    }
  });

  it("whole-neck view lists every scale note once", () => {
    const all = scaleOnNeck(neck(9, "minor-pentatonic"));
    expect(all.every((n) => [9, 0, 2, 4, 7].includes(n.midi % 12))).toBe(true);
    expect(new Set(all.map((n) => `${n.string}/${n.fret}`)).size).toBe(all.length);
    expect(all.filter((n) => n.string === 5).map((n) => n.fret).slice(0, 6)).toEqual([0, 3, 5, 8, 10, 12]); // E G A C D E
  });

  it("fingers single strings sensibly", () => {
    expect(fingerString([5, 7, 9])).toEqual([1, 2, 4]);
    expect(fingerString([5, 7, 8])).toEqual([1, 3, 4]);
    expect(fingerString([5, 6, 8])).toEqual([1, 2, 4]);
    expect(fingerString([0, 2, 3])).toEqual([undefined, 2, 3]);
  });
});

describe("scale run exercises", () => {
  const box = scalePatterns(neck(9, "minor-pentatonic"), "boxes")[0]!;
  const base = { title: "A minor pentatonic", tuning: STANDARD_TUNING, fretCount: 22, bpm: 80, repeats: 1 } as const;

  it("builds an up-and-down run as a normal song with alternate picking", () => {
    const song = scaleRunSong(box.notes, { ...base, notesPerBeat: 2, direction: "up-down" });
    expect(SongSchema.safeParse(song).success).toBe(true);
    const notes = song.tracks[0]!.notes;
    // 12 up + 10 back down (no repeated top or bottom) + the final root.
    expect(notes).toHaveLength(23);
    expect(notes[0]!.midiNote).toBe(notes[notes.length - 1]!.midiNote);
    expect(notes.map((n) => n.pickingDirection).slice(0, 4)).toEqual(["down", "up", "down", "up"]);
    expect(notes[1]!.startTick - notes[0]!.startTick).toBe(480);
    expect(notes.every((n) => n.fret === 0 || n.finger !== undefined)).toBe(true);
    for (const n of notes) expect(STANDARD_TUNING[n.string]! + n.fret).toBe(n.midiNote);
    const tl = compileTimeline(song);
    expect(tl.duration).toBeCloseTo(song.measures.length * 3, 5); // 4 beats at 80 bpm = 3 s
  });

  it("supports one-way runs, triplets, sixteenths and repeats", () => {
    const up = scaleRunSong(box.notes, { ...base, notesPerBeat: 4, direction: "up" });
    expect(up.tracks[0]!.notes.map((n) => n.midiNote)).toEqual(box.notes.map((n) => n.midi));
    const down = scaleRunSong(box.notes, { ...base, notesPerBeat: 3, direction: "down", repeats: 2 });
    const d = down.tracks[0]!.notes;
    expect(d).toHaveLength(24);
    expect(d[0]!.tuplet).toEqual({ numerator: 3, denominator: 2 });
    expect(d[1]!.startTick).toBe(320);
  });
});
