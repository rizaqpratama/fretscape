import { describe, expect, it } from "vitest";
import { compileTimeline } from "@/engine/playback/timeline";
import { parseAsciiTab } from "@/parsers/ascii-tab/ascii-tab";

// Original snippets written for these tests.
const ARPEGGIO = `
Intro (original)
e|-------0-------|---------------|
B|-----1---1-----|-----3---3-----|
G|---2-------2---|---0-------0---|
D|---------------|-2-----------2-|
A|-3-------------|---------------|
E|---------------|3--------------|
`;

describe("ASCII tab import", () => {
  it("reads strings, frets, bars and tuning; timing comes from the spacing", () => {
    const { song, warnings } = parseAsciiTab(ARPEGGIO, "intro.txt");
    expect(song.title).toBe("intro");
    expect(song.source.format).toBe("ascii-tab");
    const t = song.tracks[0]!;
    expect(t.tuning).toEqual([64, 59, 55, 50, 45, 40]);
    expect(song.measures).toHaveLength(2);
    const bar1 = t.notes.filter((n) => n.startTick < 3840);
    expect(bar1.map((n) => `${n.string}/${n.fret}`)).toEqual(["4/3", "2/2", "1/1", "0/0", "1/1", "2/2"]);
    // Evenly spaced columns → evenly spaced 8th notes.
    const ticks = bar1.map((n) => n.startTick);
    for (let i = 2; i < ticks.length; i++) expect(ticks[i]! - ticks[i - 1]!).toBe(ticks[1]! - ticks[0]!);
    expect(warnings.join(" ")).toMatch(/no rhythm/);
    for (const n of t.notes) expect(t.tuning[n.string]! + n.fret).toBe(n.midiNote);
    expect(t.notes.filter((n) => n.fret > 0).every((n) => n.finger !== undefined)).toBe(true);
    expect(() => compileTimeline(song)).not.toThrow();
  });

  it("parses techniques: h p / b ~ x <12> (5) and two-digit frets", () => {
    const tab = `
e|--5h7p5--7/9--10b12~--<12>--x--(3)--15--|
B|----------------------------------------|
G|----------------------------------------|
D|----------------------------------------|
A|----------------------------------------|
E|----------------------------------------|`;
    const notes = parseAsciiTab(tab).song.tracks[0]!.notes;
    const s = notes.map((n) => `${n.fret}:${n.techniques.map((x) => x.type).join("+")}`);
    expect(s).toEqual([
      "5:",
      "7:hammer-on",
      "5:pull-off",
      "7:slide",
      "9:",
      "10:bend+vibrato",
      "12:harmonic",
      "0:dead-note",
      "3:ghost-note",
      "15:",
    ]);
    expect(notes[3]!.techniques[0]).toEqual({ type: "slide", style: "legato", toFret: 9 });
    expect(notes[5]!.techniques[0]).toEqual({ type: "bend", semitones: 2 });
  });

  it("infers tunings from labels (drop D, bass) and assumes standard without labels", () => {
    const dropD = parseAsciiTab(ARPEGGIO.replace("E|---", "D|---")).song.tracks[0]!;
    expect(dropD.tuning).toEqual([64, 59, 55, 50, 45, 38]);
    const bass = parseAsciiTab(`
G|-----------|
D|-----5-----|
A|---7---7---|
E|-5---------|`).song.tracks[0]!;
    expect(bass.tuning).toEqual([43, 38, 33, 28]);
    expect(bass.instrument).toBe("bass");
    const bare = parseAsciiTab(`
|-0---|
|-1---|
|-0---|
|-2---|
|-3---|
|-----|`);
    expect(bare.song.tracks[0]!.tuning).toEqual([64, 59, 55, 50, 45, 40]);
    expect(bare.warnings.join(" ")).toMatch(/No string names/);
  });

  it("concatenates systems and splits bar-less tabs into measures", () => {
    const two = parseAsciiTab(`${ARPEGGIO}\nVerse\n${ARPEGGIO}`).song;
    expect(two.measures).toHaveLength(4);
    const long = "-0-2-3-5-7-8-10-12-14-15-17-19-20-22-24----";
    const noBars = parseAsciiTab(["e", "B", "G", "D", "A", "E"].map((l, i) => `${l}|${i === 0 ? long : "-".repeat(long.length)}`).join("\n"));
    expect(noBars.song.measures.length).toBeGreaterThan(1);
  });

  it("rejects text without tablature", () => {
    expect(() => parseAsciiTab("Just some lyrics\nand chords: Am F C G")).toThrow(/No tablature/);
  });
});

describe("ASCII tab robustness (regression)", () => {
  it("keeps a string line that contains stray text instead of misreading the tuning", () => {
    const { song, warnings } = parseAsciiTab(
      ["e|--7b9------|", "B|-----------|", "G|-----------|", "D|-----------|", "A|-----------|", "E|-0pm-0pm---|"].join("\n"),
    );
    const t = song.tracks[0]!;
    expect(t.tuning).toEqual([64, 59, 55, 50, 45, 40]);
    expect(t.instrument).toBe("guitar");
    expect(t.notes.filter((n) => n.string === 5)).toHaveLength(2);
    expect(warnings.join(" ")).toMatch(/unrecognised character/);
  });
});
