import { z } from "zod";
import { openFretscapeDB } from "./db";

/**
 * One practice session with a generated exercise. "Highest tempo played" is what the player
 * reached in the tempo progression, not a judgement of accuracy (that needs audio input, Phase 3).
 */
export const PracticeSessionSchema = z.object({
  id: z.string(),
  exerciseKey: z.string(),
  title: z.string(),
  /** Generator parameters, so the session can be repeated. Validated by the exercise module. */
  params: z.record(z.string(), z.unknown()),
  startedAt: z.number(),
  endedAt: z.number(),
  /** Seconds spent with the transport playing. */
  seconds: z.number().min(0),
  /** Effective BPM (tempo × speed) at the furthest point played. */
  maxBpm: z.number().min(0),
  /** Accuracy from listening to the player (Phase 3), when the microphone was on. */
  feedback: z
    .object({
      scored: z.number().int().min(0),
      correct: z.number().int().min(0),
      rightPitch: z.number().int().min(0),
      /** 0–100 (on time = 1, early/late = ½). */
      score: z.number().min(0).max(100),
    })
    .optional(),
});
export type PracticeSession = z.infer<typeof PracticeSessionSchema>;

export interface PracticeSummary {
  exerciseKey: string;
  title: string;
  params: Record<string, unknown>;
  sessions: number;
  seconds: number;
  bestBpm: number;
  lastAt: number;
  /** Best listened-to score (0–100), if any session had the microphone on. */
  bestScore?: number;
}

export class PracticeLog {
  constructor(private readonly dbName?: string) {}

  async add(session: PracticeSession): Promise<void> {
    const valid = PracticeSessionSchema.parse(session);
    await (await openFretscapeDB(this.dbName)).put("practice", valid);
  }

  /** Most recent first; invalid rows (from a future/old version) are skipped. */
  async recent(limit = 20): Promise<PracticeSession[]> {
    const all = await (await openFretscapeDB(this.dbName)).getAllFromIndex("practice", "by-ended");
    return all
      .reverse()
      .flatMap((x) => {
        const r = PracticeSessionSchema.safeParse(x);
        return r.success ? [r.data] : [];
      })
      .slice(0, limit);
  }

  /** Totals per exercise, most recently practiced first. */
  async summary(): Promise<PracticeSummary[]> {
    const map = new Map<string, PracticeSummary>();
    for (const s of await this.recent(10_000)) {
      const cur = map.get(s.exerciseKey);
      if (!cur) {
        map.set(s.exerciseKey, {
          exerciseKey: s.exerciseKey,
          title: s.title,
          params: s.params,
          sessions: 1,
          seconds: s.seconds,
          bestBpm: s.maxBpm,
          lastAt: s.endedAt,
          ...(s.feedback ? { bestScore: s.feedback.score } : {}),
        });
      } else {
        cur.sessions++;
        cur.seconds += s.seconds;
        cur.bestBpm = Math.max(cur.bestBpm, s.maxBpm);
        if (s.feedback) cur.bestScore = Math.max(cur.bestScore ?? 0, s.feedback.score);
      }
    }
    return [...map.values()].sort((a, b) => b.lastAt - a.lastAt);
  }

  async clear(): Promise<void> {
    await (await openFretscapeDB(this.dbName)).clear("practice");
  }
}

let shared: PracticeLog | null = null;
export function practiceLog(): PracticeLog {
  shared ??= new PracticeLog();
  return shared;
}
