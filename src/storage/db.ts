import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { PracticeSession } from "./practice-log";
import type { Project } from "./project";

export interface FretscapeDB extends DBSchema {
  projects: {
    key: string;
    value: Project;
    indexes: { "by-updated": number };
  };
  practice: {
    key: string;
    value: PracticeSession;
    indexes: { "by-ended": number; "by-key": string };
  };
}

export const DB_NAME = "fretscape";
/** v1: projects. v2: practice log. Upgrades are incremental so saved projects survive. */
export const DB_VERSION = 2;

const cache = new Map<string, Promise<IDBPDatabase<FretscapeDB>>>();

export function openFretscapeDB(name = DB_NAME): Promise<IDBPDatabase<FretscapeDB>> {
  let p = cache.get(name);
  if (!p) {
    p = openDB<FretscapeDB>(name, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const store = db.createObjectStore("projects", { keyPath: "id" });
          store.createIndex("by-updated", "updatedAt");
        }
        if (oldVersion < 2) {
          const practice = db.createObjectStore("practice", { keyPath: "id" });
          practice.createIndex("by-ended", "endedAt");
          practice.createIndex("by-key", "exerciseKey");
        }
      },
    });
    cache.set(name, p);
  }
  return p;
}

export async function closeFretscapeDB(name = DB_NAME): Promise<void> {
  const p = cache.get(name);
  cache.delete(name);
  if (p) (await p).close();
}
