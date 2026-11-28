import { closeFretscapeDB, openFretscapeDB } from "./db";
import { ProjectSchema, sanitizeSettings, type Project } from "./project";

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
  title: string;
  trackCount: number;
}


/** Local project persistence (IndexedDB). Everything read back is validated. */
export class ProjectRepository {
  constructor(private readonly dbName?: string) {}

  private db() {
    return openFretscapeDB(this.dbName);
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
    await closeFretscapeDB(this.dbName);
  }
}

let shared: ProjectRepository | null = null;
export function projectRepository(): ProjectRepository {
  shared ??= new ProjectRepository();
  return shared;
}
