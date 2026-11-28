import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { ProjectSchema, sanitizeSettings, type Project } from "./project";

interface FretscapeDB extends DBSchema {
  projects: {
    key: string;
    value: Project;
    indexes: { "by-updated": number };
  };
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
  title: string;
  trackCount: number;
}

const DB_NAME = "fretscape";
const DB_VERSION = 1;

/** Local project persistence (IndexedDB). Everything read back is validated. */
export class ProjectRepository {
  private dbPromise: Promise<IDBPDatabase<FretscapeDB>> | null = null;

  constructor(private readonly dbName = DB_NAME) {}

  private db(): Promise<IDBPDatabase<FretscapeDB>> {
    this.dbPromise ??= openDB<FretscapeDB>(this.dbName, DB_VERSION, {
      upgrade(db) {
        const store = db.createObjectStore("projects", { keyPath: "id" });
        store.createIndex("by-updated", "updatedAt");
      },
    });
    return this.dbPromise;
  }

  async save(project: Project): Promise<Project> {
    const valid = ProjectSchema.parse({ ...project, updatedAt: Date.now() });
    await (await this.db()).put("projects", valid);
    return valid;
  }

  async load(id: string): Promise<Project> {
    const raw = await (await this.db()).get("projects", id);
    if (!raw) throw new Error("Project not found.");
    const res = ProjectSchema.safeParse(raw);
    if (!res.success) throw new Error("This saved project is damaged or from an incompatible version.");
    return sanitizeSettings(res.data);
  }

  async list(): Promise<ProjectSummary[]> {
    const all = await (await this.db()).getAllFromIndex("projects", "by-updated");
    return all
      .reverse()
      .map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, title: p.song?.title ?? "", trackCount: p.song?.tracks?.length ?? 0 }));
  }

  async delete(id: string): Promise<void> {
    await (await this.db()).delete("projects", id);
  }

  async close(): Promise<void> {
    if (this.dbPromise) (await this.dbPromise).close();
    this.dbPromise = null;
  }
}

let shared: ProjectRepository | null = null;
export function projectRepository(): ProjectRepository {
  shared ??= new ProjectRepository();
  return shared;
}
