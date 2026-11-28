import { describe, expect, it } from "vitest";
import { STANDARD_TUNING, tuningFromNames } from "@/engine/fretboard/tuning";
import { pitchClass } from "@/engine/music/pitch";
import {
  CHORD_QUALITIES,
  chordQuality,
  chordSymbol,
  intervalLabel,
  inversionOf,
  rootName,
} from "@/engine/theory/chords";
import { findChordVoicings, type ChordVoicing } from "@/engine/theory/chord-voicings";

const C = 0, E = 4, F = 5, A = 9, B = 11;
const find = (root: number, q: string, tuning = STANDARD_TUNING) =>
  findChordVoicings({ rootPc: root, quality: chordQuality(q), tuning, fretCount: 22, limit: 1000 });
/** Chart notation, low E → high e, e.g. "x32010". */
const chart = (v: ChordVoicing) =>
  [...v.frets]
    .reverse()
    .map((f) => (f === null ? "x" : f > 9 ? `(${f})` : String(f)))
    .join("");
const byChart = (list: ChordVoicing[], c: string) => list.find((v) => chart(v) === c);
const fingersLowToHigh = (v: ChordVoicing) =>
  [...v.frets]
    .map((_, s) => v.notes.find((n) => n.string === s)?.finger ?? 0)
    .reverse()
    .join("");

describe("chord theory", () => {
  it("spells roots and symbols conventionally", () => {
    expect(rootName(10)).toBe("Bb");
    expect(rootName(6)).toBe("Gb");
    expect(rootName(1)).toBe("Db");
    expect(chordSymbol(C, chordQuality("maj"))).toBe("C");
    expect(chordSymbol(A, chordQuality("m7"))).toBe("Am7");
    expect(chordSymbol(C, chordQuality("maj"), E)).toBe("C/E");
    expect(chordSymbol(C, chordQuality("maj"), C + 12)).toBe("C");
    expect(chordSymbol(B, chordQuality("min"), 6)).toBe("Bm/F#");
    expect(chordSymbol(8, chordQuality("maj"), 0)).toBe("Ab/C");
    expect(chordSymbol(10, chordQuality("maj"), 5)).toBe("Bb/F");
  });
  it("spells chord tones by scale degree", async () => {
    const { spellChordTone } = await import("@/engine/theory/chords");
    expect([0, 4, 7, 11].map((i) => spellChordTone(4, i))).toEqual(["E", "G#", "B", "D#"]);
    expect([0, 3, 6, 9].map((i) => spellChordTone(11, i, chordQuality("dim7")))).toEqual(["B", "D", "F", "Ab"]);
    expect(spellChordTone(1, 4)).toBe("F"); // Db major 3rd
    expect(spellChordTone(6, 4)).toBe("Bb"); // pc 6 is spelled Gb; its major 3rd is Bb
  });
  it("labels intervals and inversions", () => {
    expect(intervalLabel(3, chordQuality("min"))).toBe("♭3");
    expect(intervalLabel(9, chordQuality("dim7"))).toBe("♭♭7");
    expect(inversionOf(4, chordQuality("maj"))).toBe("first");
    expect(inversionOf(7, chordQuality("maj"))).toBe("second");
    expect(inversionOf(10, chordQuality("7"))).toBe("third");
    expect(inversionOf(0, chordQuality("m7"))).toBe("root");
  });
  it("every quality requires its root and only uses its own tones", () => {
    for (const q of CHORD_QUALITIES) {
      expect(q.intervals[0]).toBe(0);
      expect(q.required).toContain(0);
      for (const r of q.required) expect(q.intervals).toContain(r);
    }
  });
});

describe("chord voicing finder", () => {
  it("ranks the open C shape first, fingered 3-2-1", () => {
    const list = find(C, "maj");
    expect(chart(list[0]!)).toBe("x32010");
    expect(fingersLowToHigh(list[0]!)).toBe("032010");
    expect(list[0]!.shape).toBe("Open C shape");
    expect(list[0]!.inversion).toBe("root");
  });

  it("finds the F barre chord as an E-shape barre", () => {
    const f = byChart(find(F, "maj"), "133211")!;
    expect(f).toBeDefined();
    expect(f.barre).toEqual({ fret: 1, fromString: 5, toString: 0 });
    expect(fingersLowToHigh(f)).toBe("134211");
    expect(f.shape).toBe("E-shape barre");
  });

  it("finds A major as an E-shape barre at the 5th fret and Bm as an Am-shape barre", () => {
    expect(byChart(find(A, "maj"), "577655")?.shape).toBe("E-shape barre");
    const bm = byChart(find(B, "min"), "x24432")!;
    expect(bm.shape).toBe("Am-shape barre");
    expect(fingersLowToHigh(bm)).toBe("013421");
    expect(bm.position).toBe(2);
  });

  it("finds open minor shapes and slash-chord inversions", () => {
    expect(chart(find(A, "min")[0]!)).toBe("x02210");
    expect(fingersLowToHigh(find(A, "min")[0]!)).toBe("002310");
    const ce = byChart(find(C, "maj"), "032010")!;
    expect(ce.inversion).toBe("first");
    expect(ce.symbol).toBe("C/E");
  });

  it("finds compact power chords, including in drop D", () => {
    const e5 = find(E, "5");
    expect(e5.some((v) => chart(v) === "022xxx")).toBe(true);
    for (const v of e5) expect(v.notes.length).toBeLessThanOrEqual(3);
    const dropD = tuningFromNames(["E4", "B3", "G3", "D3", "A2", "D2"]);
    expect(find(2, "5", dropD).some((v) => chart(v) === "000xxx")).toBe(true);
  });

  // Exhaustive sweep (every quality × 4 roots × up to 1000 voicings, all validated): ~5 s, so it
  // gets its own timeout. Speed is covered by the "fast enough" test below.
  it("only returns playable, correct voicings for every quality", { timeout: 20_000 }, () => {
    for (const q of CHORD_QUALITIES) {
      for (const root of [0, 4, 7, 10]) {
        const list = find(root, q.id);
        expect(list.length, `${rootName(root)}${q.symbol}`).toBeGreaterThan(0);
        for (const v of list) {
          const pcs = new Set(v.notes.map((n) => pitchClass(n.midi)));
          for (const r of q.required) expect(pcs.has(pitchClass(root + r))).toBe(true);
          for (const n of v.notes) {
            expect(q.intervals).toContain(n.interval);
            expect(STANDARD_TUNING[n.string]! + n.fret).toBe(n.midi);
            if (n.fret > 0) expect(n.finger).toBeGreaterThanOrEqual(1);
            if (n.fret === 0) expect(n.finger).toBeUndefined();
          }
          const fingers = new Set(v.notes.map((n) => n.finger).filter((x) => x !== undefined));
          expect(fingers.size).toBeLessThanOrEqual(4);
          const fretted = v.notes.filter((n) => n.fret > 0).map((n) => n.fret);
          if (fretted.length) expect(Math.max(...fretted) - Math.min(...fretted)).toBeLessThanOrEqual(3);
          if (v.barre) {
            for (let s = v.barre.toString; s <= v.barre.fromString; s++) expect(v.frets[s]).not.toBe(0);
          }
          // Lower-numbered fingers never sit on a higher fret than higher-numbered ones.
          const byFinger = v.notes.filter((n) => n.finger !== undefined).sort((a, b) => a.finger! - b.finger!);
          for (let i = 1; i < byFinger.length; i++) expect(byFinger[i]!.fret).toBeGreaterThanOrEqual(byFinger[i - 1]!.fret);
        }
        // Sorted easiest first, no duplicates.
        for (let i = 1; i < list.length; i++) expect(list[i]!.difficulty).toBeGreaterThanOrEqual(list[i - 1]!.difficulty);
        expect(new Set(list.map((v) => v.id)).size).toBe(list.length);
      }
    }
  });

  it("keeps root-position open shapes even when an inversion adds a bass note", () => {
    const list = find(C, "maj7");
    expect(list.slice(0, 5).map(chart)).toContain("x32000");
    expect(byChart(list, "x32000")!.inversion).toBe("root");
  });

  it("ranks standard barre shapes above odd fragments", () => {
    const list = find(A, "maj");
    const barre = list.findIndex((v) => chart(v) === "577655");
    const fragment = list.findIndex((v) => chart(v) === "x076xx");
    expect(barre).toBeGreaterThanOrEqual(0);
    // The fragment is either pruned (it is a fuller A with strings left out) or ranked lower.
    if (fragment >= 0) expect(barre).toBeLessThan(fragment);
    expect(barre).toBeLessThan(5);
  });

  it("is fast enough to run on every selection", () => {
    const t0 = performance.now();
    for (const q of CHORD_QUALITIES) find(0, q.id);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
