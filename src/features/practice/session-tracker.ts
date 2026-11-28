import type { TransportStatus } from "@/engine/playback/transport";
import { practiceLog, type PracticeSession } from "@/storage/practice-log";
import { getController } from "@/stores/player";

export interface PracticeMeta {
  exerciseKey: string;
  title: string;
  params: Record<string, unknown>;
}

interface Active extends PracticeMeta {
  startedAt: number;
  seconds: number;
  maxBpm: number;
  playingSince: number | null;
  /** Accuracy summed over the takes scored by the feedback engine (microphone on). */
  fb: { scored: number; correct: number; rightPitch: number; points: number } | null;
}

/** Sessions shorter than this are not worth logging (a click to listen, then back). */
const MIN_SECONDS = 5;

/**
 * Measures practice with a generated exercise: time spent playing and the highest effective
 * tempo reached. It only *reads* the transport (durations via performance.now, tempo at the
 * playhead); it never schedules anything, so there is still one musical clock.
 */
class SessionTracker {
  private active: Active | null = null;
  private unsubscribe: (() => void) | null = null;
  private raf = 0;
  private listeners = new Set<() => void>();

  start(meta: PracticeMeta): void {
    void this.finish();
    this.active = { ...meta, startedAt: Date.now(), seconds: 0, maxBpm: 0, playingSince: null, fb: null };
    const c = getController();
    this.unsubscribe = c.onStatusChange((s) => this.onStatus(s));
    if (c.status === "playing") this.onStatus("playing");
  }

  get current(): Readonly<Active> | null {
    return this.active;
  }

  /** End the session and store it (if long enough). Safe to call repeatedly. */
  async finish(): Promise<PracticeSession | null> {
    const a = this.active;
    if (!a) return null;
    this.onStatus("stopped");
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.active = null;
    if (a.seconds < MIN_SECONDS) return null;
    const session: PracticeSession = {
      id: globalThis.crypto?.randomUUID?.() ?? `s-${Date.now().toString(36)}`,
      exerciseKey: a.exerciseKey,
      title: a.title,
      params: a.params,
      startedAt: a.startedAt,
      endedAt: Date.now(),
      seconds: Math.round(a.seconds),
      maxBpm: Math.round(a.maxBpm),
      ...(a.fb && a.fb.scored > 0
        ? {
            feedback: {
              scored: a.fb.scored,
              correct: a.fb.correct,
              rightPitch: a.fb.rightPitch,
              score: Math.round((a.fb.points / a.fb.scored) * 100),
            },
          }
        : {}),
    };
    try {
      await practiceLog().add(session);
    } catch (e) {
      console.warn("[fretscape] could not save practice session", e);
      return null;
    }
    for (const l of this.listeners) l();
    return session;
  }

  /** Add one scored take (from the feedback engine) to the running session, if any. */
  addFeedback(take: { scored: number; correct: number; early: number; late: number }): void {
    const a = this.active;
    if (!a || take.scored === 0) return;
    a.fb ??= { scored: 0, correct: 0, rightPitch: 0, points: 0 };
    a.fb.scored += take.scored;
    a.fb.correct += take.correct;
    a.fb.rightPitch += take.correct + take.early + take.late;
    a.fb.points += take.correct + 0.5 * (take.early + take.late);
  }

  /** Called after a session is stored (to refresh the log UI). */
  onSaved(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private onStatus(s: TransportStatus): void {
    const a = this.active;
    if (!a) return;
    if (s === "playing" && a.playingSince === null) {
      a.playingSince = performance.now();
      const sample = () => {
        if (!this.active || this.active.playingSince === null) return;
        const c = getController();
        const pos = c.visualPosition();
        if (!pos.countingIn) {
          const bpm = c.currentTimeline.tempoMap.bpmAtTick(pos.tick) * c.speed;
          this.active.maxBpm = Math.max(this.active.maxBpm, bpm);
        }
        this.raf = requestAnimationFrame(sample);
      };
      this.raf = requestAnimationFrame(sample);
    } else if (s !== "playing" && a.playingSince !== null) {
      a.seconds += (performance.now() - a.playingSince) / 1000;
      a.playingSince = null;
      cancelAnimationFrame(this.raf);
    }
  }
}

export const sessionTracker = new SessionTracker();

if (typeof window !== "undefined") {
  // Leaving the page ends the session (best effort: IndexedDB writes usually complete).
  window.addEventListener("pagehide", () => void sessionTracker.finish());
}
