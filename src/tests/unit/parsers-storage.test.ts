import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseScoreBytes } from "@/parsers/guitar-pro";
import { createDemoSong } from "@/engine/music/demo-songs";
import { compileTimeline } from "@/engine/playback/timeline";
import {
  defaultPracticeSettings,
  parseProjectFile,
  serializeProject,
  type Project,
} from "@/storage/project";
import { ProjectRepository } from "@/storage/project-repository";

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../fixtures/${name}`, import.meta.url)));

describe("Guitar Pro import (alphaTab → Song)", () => {
  it("normalizes tracks, tuning, measures, tempo and notes", async () => {
    const { song, warnings } = await parseScoreBytes(fixture("fixture-basic.gp"), "fixture-basic.gp");
    expect(warnings).toEqual([]);
    expect(song.title).toBe("Fixture Basic");
    expect(song.artist).toBe("Fretscape Tests");
    expect(song.source.format).toBe("guitar-pro");
    expect(song.tracks.map((t) => [t.name, t.tuning, t.instrument])).toEqual([
      ["Lead", [64, 59, 55, 50, 45, 40], "guitar"],
      ["Bass", [43, 38, 33, 28], "bass"],
    ]);
    expect(song.measures.map((m) => [m.numerator, m.denominator])).toEqual([
      [4, 4],
      [4, 4],
      [4, 4],
      [3, 4],
    ]);
    expect(song.timeSignatures).toEqual([
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 11520, numerator: 3, denominator: 4 },
    ]);
    expect(song.tempoMap).toEqual([
      { tick: 0, bpm: 100 },
      { tick: 7680, bpm: 140 },
    ]);
    const lead = song.tracks[0]!.notes;
    // first note: low E open (alphaTex "0.6" → our string index 5)
    expect(lead[0]).toMatchObject({ string: 5, fret: 0, midiNote: 40, startTick: 0, durationTicks: 960 });
    for (const t of song.tracks) for (const n of t.notes) expect(n.midiNote).toBe(t.tuning[n.string]! + n.fret);
  });

  it("maps hammer-ons, slides and chords", async () => {
    const { song } = await parseScoreBytes(fixture("fixture-basic.gp"));
    const lead = song.tracks[0]!.notes;
    const hammerDest = lead.find((n) => n.techniques.some((t) => t.type === "hammer-on"))!;
    expect(hammerDest).toMatchObject({ string: 4, fret: 7 });
    const slide = lead.find((n) => n.techniques.some((t) => t.type === "slide"))!;
    expect(slide.techniques).toContainEqual({ type: "slide", style: "legato", toFret: 7 });
    const chord = lead.filter((n) => n.startTick === 3840);
    expect(chord.map((n) => n.string).sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it("merges ties into one note", async () => {
    const { song } = await parseScoreBytes(fixture("fixture-basic.gp"));
    const lastBar = song.tracks[0]!.notes.filter((n) => n.startTick >= 11520);
    expect(lastBar.map((n) => [n.startTick, n.durationTicks])).toEqual([
      [11520, 1920],
      [13440, 960],
    ]);
  });

  it("converts capo-relative frets to physical frets and maps techniques", async () => {
    const { song } = await parseScoreBytes(fixture("fixture-capo-ties.gp"));
    const t = song.tracks[0]!;
    expect(t.capo).toBe(2);
    const [first] = t.notes;
    expect(first).toMatchObject({ string: 0, fret: 2, midiNote: 66, durationTicks: 3840 }); // tied whole
    const types = t.notes.flatMap((n) => n.techniques.map((x) => x.type));
    expect(types).toEqual(expect.arrayContaining(["palm-mute", "dead-note", "vibrato"]));
  });

  it("produces songs the playback engine can compile", async () => {
    const { song } = await parseScoreBytes(fixture("fixture-basic.gp"));
    const tl = compileTimeline(song);
    expect(tl.duration).toBeCloseTo(2 * 2.4 + (4 * 60) / 140 + (3 * 60) / 140);
  });

  it("imports repeats and alternate endings and plays them in performance order", async () => {
    const { song, warnings } = await parseScoreBytes(fixture("fixture-repeats.gp"));
    expect(warnings).toEqual([]);
    expect(song.measures.map((m) => [!!m.repeatStart, m.repeatCount ?? 0, m.alternateEndings ?? 0])).toEqual([
      [false, 0, 0],
      [true, 0, 0],
      [false, 2, 1],
      [false, 0, 2],
      [false, 0, 0],
    ]);
    const tl = compileTimeline(song);
    expect(tl.measures.map((m) => m.written)).toEqual([0, 1, 2, 1, 3, 4]);
    expect(tl.byTrack.get(song.tracks[0]!.id)!.map((n) => n.fret)).toEqual([0, 1, 2, 1, 3, 4]);
    expect(tl.duration).toBeCloseTo(12);
  });

  it("imports D.S. al Coda markings and follows them", async () => {
    const { song, warnings } = await parseScoreBytes(fixture("fixture-jumps.gp"));
    expect(warnings).toEqual([]);
    expect(song.measures.map((m) => m.directions ?? [])).toEqual([[], ["segno"], ["to-coda"], ["ds-al-coda"], ["coda"]]);
    const tl = compileTimeline(song);
    expect(tl.measures.map((m) => m.written)).toEqual([0, 1, 2, 3, 1, 2, 4]);
    expect(tl.byTrack.get(song.tracks[0]!.id)!.map((n) => n.fret)).toEqual([0, 1, 2, 3, 1, 2, 4]);
  });

  it("rejects garbage with a readable error", async () => {
    await expect(parseScoreBytes(new Uint8Array([1, 2, 3, 4, 5]), "x.gp")).rejects.toThrow(/Could not read/);
  });
});

describe("project files + IndexedDB", () => {
  const make = (): Project => {
    const song = createDemoSong();
    return {
      id: "p1",
      name: "My practice",
      createdAt: 1,
      updatedAt: 1,
      song,
      settings: { ...defaultPracticeSettings(song), speed: 0.5, loop: { startMeasure: 4, endMeasure: 5 }, loopEnabled: true },
    };
  };

  it("round-trips through JSON", () => {
    const p = make();
    expect(parseProjectFile(serializeProject(p))).toEqual(p);
  });

  it("rejects invalid project files", () => {
    expect(() => parseProjectFile("{")).toThrow(/not a valid JSON/);
    expect(() => parseProjectFile(JSON.stringify({ format: "nope" }))).toThrow(/not a valid Fretscape project/);
  });

  it("sanitizes dangling references", () => {
    const p = make();
    p.settings.selectedTrackId = "ghost";
    p.settings.mutedTrackIds = ["ghost", "rhythm"];
    p.settings.loop = { startMeasure: 2, endMeasure: 99 };
    const out = parseProjectFile(serializeProject(p));
    expect(out.settings.selectedTrackId).toBe("lead");
    expect(out.settings.mutedTrackIds).toEqual(["rhythm"]);
    expect(out.settings.loop).toBeNull();
    expect(out.settings.loopEnabled).toBe(false);
  });

  it("saves, lists, loads and deletes projects", async () => {
    const repo = new ProjectRepository(`test-${Math.random()}`);
    const saved = await repo.save(make());
    await repo.save({ ...make(), id: "p2", name: "Second" });
    const list = await repo.list();
    expect(list.map((x) => x.id).sort()).toEqual(["p1", "p2"]);
    const loaded = await repo.load("p1");
    expect(loaded.song).toEqual(saved.song);
    expect(loaded.settings.speed).toBe(0.5);
    await repo.delete("p1");
    await expect(repo.load("p1")).rejects.toThrow(/not found/);
    await repo.close();
  });
});
