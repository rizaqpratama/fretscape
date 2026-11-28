import { z } from "zod";
import { SongSchema, type Song } from "@/engine/music/schema";

export const PracticeSettingsSchema = z.object({
  selectedTrackId: z.string(),
  speed: z.number().min(0.25).max(2),
  /** Inclusive measure indices. */
  loop: z.object({ startMeasure: z.number().int().min(0), endMeasure: z.number().int().min(0) }).nullable(),
  loopEnabled: z.boolean(),
  metronome: z.boolean(),
  countIn: z.boolean(),
  mutedTrackIds: z.array(z.string()),
  soloTrackIds: z.array(z.string()),
  masterVolume: z.number().min(0).max(1),
});
export type PracticeSettings = z.infer<typeof PracticeSettingsSchema>;

export const ProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  song: SongSchema,
  settings: PracticeSettingsSchema,
});
export type Project = z.infer<typeof ProjectSchema>;

export const PROJECT_FILE_FORMAT = "fretscape-project" as const;
export const PROJECT_FILE_VERSION = 1 as const;

export const ProjectFileSchema = z.object({
  format: z.literal(PROJECT_FILE_FORMAT),
  version: z.literal(PROJECT_FILE_VERSION),
  project: ProjectSchema,
});

export function defaultPracticeSettings(song: Song): PracticeSettings {
  return {
    selectedTrackId: song.tracks[0]!.id,
    speed: 1,
    loop: null,
    loopEnabled: false,
    metronome: false,
    countIn: false,
    mutedTrackIds: [],
    soloTrackIds: [],
    masterVolume: 0.8,
  };
}

export function newProjectId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function serializeProject(project: Project): string {
  return JSON.stringify({ format: PROJECT_FILE_FORMAT, version: PROJECT_FILE_VERSION, project });
}

/** Parse and validate a Fretscape project file. Throws a readable error on bad input. */
export function parseProjectFile(text: string): Project {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("This is not a valid JSON file.");
  }
  const res = ProjectFileSchema.safeParse(json);
  if (!res.success) {
    const issue = res.error.issues[0];
    throw new Error(
      `This is not a valid Fretscape project${issue ? ` (${issue.path.join(".") || "root"}: ${issue.message})` : ""}.`,
    );
  }
  return sanitizeSettings(res.data.project);
}

/** Drop references to tracks/measures that do not exist (defensive against hand-edited files). */
export function sanitizeSettings(project: Project): Project {
  const ids = new Set(project.song.tracks.map((t) => t.id));
  const s = project.settings;
  const lastMeasure = project.song.measures.length - 1;
  const loop =
    s.loop && s.loop.startMeasure <= s.loop.endMeasure && s.loop.endMeasure <= lastMeasure ? s.loop : null;
  return {
    ...project,
    settings: {
      ...s,
      selectedTrackId: ids.has(s.selectedTrackId) ? s.selectedTrackId : project.song.tracks[0]!.id,
      mutedTrackIds: s.mutedTrackIds.filter((id) => ids.has(id)),
      soloTrackIds: s.soloTrackIds.filter((id) => ids.has(id)),
      loop,
      loopEnabled: s.loopEnabled && loop !== null,
    },
  };
}
