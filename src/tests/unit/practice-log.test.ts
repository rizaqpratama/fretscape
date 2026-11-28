import "fake-indexeddb/auto";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";
import { createDemoSong } from "@/engine/music/demo-songs";
import { closeFretscapeDB, openFretscapeDB } from "@/storage/db";
import { PracticeLog, type PracticeSession } from "@/storage/practice-log";
import { defaultPracticeSettings } from "@/storage/project";
import { ProjectRepository } from "@/storage/project-repository";

const session = (patch: Partial<PracticeSession>): PracticeSession => ({
  id: Math.random().toString(36),
  exerciseKey: "chromatic:1:5:0-5",
  title: "Chromatic — 1-2-3-4",
  params: { type: "chromatic" },
  startedAt: 1000,
  endedAt: 2000,
  seconds: 60,
  maxBpm: 80,
  ...patch,
});

describe("practice log", () => {
  it("records sessions and summarizes them per exercise", async () => {
    const log = new PracticeLog(`practice-${Math.random()}`);
    await log.add(session({ endedAt: 1, seconds: 30, maxBpm: 70 }));
    await log.add(session({ endedAt: 3, seconds: 90, maxBpm: 85 }));
    await log.add(session({ exerciseKey: "legato:1:5:0-5", title: "Legato", endedAt: 2, seconds: 45, maxBpm: 60 }));
    const recent = await log.recent();
    expect(recent.map((s) => s.endedAt)).toEqual([3, 2, 1]);
    const sum = await log.summary();
    expect(sum.map((x) => [x.exerciseKey, x.sessions, x.seconds, x.bestBpm])).toEqual([
      ["chromatic:1:5:0-5", 2, 120, 85],
      ["legato:1:5:0-5", 1, 45, 60],
    ]);
    await log.clear();
    expect(await log.recent()).toEqual([]);
  });

  it("rejects invalid sessions", async () => {
    const log = new PracticeLog(`practice-${Math.random()}`);
    await expect(log.add(session({ seconds: -5 }))).rejects.toThrow();
  });

  it("upgrades a version-1 database without losing saved projects", async () => {
    const name = `upgrade-${Math.random()}`;
    // A database as Phase 1 created it: only the projects store.
    const v1 = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore("projects", { keyPath: "id" }).createIndex("by-updated", "updatedAt");
      },
    });
    const song = createDemoSong();
    await v1.put("projects", { id: "old", name: "From Phase 1", createdAt: 1, updatedAt: 1, song, settings: defaultPracticeSettings(song) });
    v1.close();

    const repo = new ProjectRepository(name);
    expect((await repo.load("old")).name).toBe("From Phase 1");
    const db = await openFretscapeDB(name);
    expect([...db.objectStoreNames].sort()).toEqual(["practice", "projects"]);
    await new PracticeLog(name).add(session({}));
    expect(await new PracticeLog(name).recent()).toHaveLength(1);
    await closeFretscapeDB(name);
  });
});
