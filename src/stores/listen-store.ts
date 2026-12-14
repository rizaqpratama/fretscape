"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  estimateLatency,
  expectedFromTimeline,
  PolyphonicFeedback,
  type FeedbackEngine,
  type FeedbackSummary,
  type Verdict,
} from "@/engine/feedback/feedback";
import type { DetectedNote } from "@/engine/pitch-detection/note-tracker";
import { listInputDevices, startInput, type InputHandle } from "@/features/listen/audio-input";
import { sessionTracker } from "@/features/practice/session-tracker";
import { getController } from "./player";
import { useProjectStore } from "./project-store";

/**
 * Real-time feedback (Phase 3): microphone input, tuner, latency calibration and scored takes.
 * Detections are AudioContext-timed (same clock as playback); `latencyMs` (output + input) is
 * subtracted before they are compared with the song.
 */

export interface TakeRecord {
  at: number;
  trackName: string;
  speed: number;
  summary: FeedbackSummary;
}

interface ListenState {
  status: "off" | "starting" | "on" | "error";
  error: string | null;
  devices: { deviceId: string; label: string }[];
  deviceId: string | null;
  deviceLabel: string;
  latencyMs: number;
  calibrated: boolean;
  /** Mute the track being scored, so the microphone does not hear the reference part. */
  muteScored: boolean;
  tuner: { midi: number | null; levelDb: number };
  calibration: { phase: "idle" | "running" | "done" | "failed"; message?: string };
  /** Verdict per written note id (latest pass wins), for colouring the tab. */
  results: Record<string, Verdict>;
  resultsVersion: number;
  take: FeedbackSummary | null;
  takes: TakeRecord[];
  enable(): Promise<void>;
  disable(): void;
  setDevice(id: string | null): Promise<void>;
  setLatencyMs(ms: number): void;
  setMuteScored(on: boolean): void;
  calibrate(): Promise<void>;
  clearResults(): void;
  /** Called every animation frame while listening. */
  tick(): void;
}

// Runtime objects (not state).
let handle: InputHandle | null = null;
let session: FeedbackEngine | null = null;
let take: { speed: number; trackId: string; startClock: number; lastJudge: number; idMap: Map<string, string> } | null = null;
let calibrationHits: number[] | null = null;
let unsubscribeStatus: (() => void) | null = null;
let unsubscribeTrack: (() => void) | null = null;
/** Audio-clock times of the latest detections (debug / tests). */
export const recentDetections: number[] = [];

/** Detections arrive after analysis; judge this far behind so they are in before a note is judged. */
const JUDGE_MARGIN = 0.1;

export const useListenStore = create<ListenState>()(
  persist(
    (set, get) => {
      const latency = () => get().latencyMs / 1000;

      const applyTemporaryMute = () => {
        const on = get().status === "on" && get().muteScored;
        getController().setTemporaryMute(on ? [useProjectStore.getState().settings.selectedTrackId] : []);
      };

      const startTake = () => {
        const c = getController();
        const trackId = useProjectStore.getState().settings.selectedTrackId;
        const notes = c.currentTimeline.byTrack.get(trackId) ?? [];
        const from = c.songTimeAt(c.engine.now() - latency());
        const expected = expectedFromTimeline(notes).filter((e) => e.time >= from - 0.02);
        session = new PolyphonicFeedback(expected, { speed: c.speed });
        take = {
          speed: c.speed,
          trackId,
          startClock: c.engine.now() - latency(),
          lastJudge: from,
          idMap: new Map(notes.map((n) => [n.id, n.sourceId])),
        };
      };

      const record = (results: { id: string; verdict: Verdict }[]) => {
        if (!results.length || !take) return;
        const map = take.idMap;
        set((s) => {
          const next = { ...s.results };
          for (const r of results) next[map.get(r.id) ?? r.id] = r.verdict;
          return { results: next, resultsVersion: s.resultsVersion + 1, take: session?.summary() ?? null };
        });
      };

      const endTake = (atSong: number) => {
        if (!session || !take) return;
        record(session.close(atSong));
        const summary = session.summary();
        const trackName = useProjectStore.getState().song.tracks.find((t) => t.id === take!.trackId)?.name ?? "";
        if (summary.scored > 0) {
          sessionTracker.addFeedback(summary);
          set((s) => ({ takes: [{ at: Date.now(), trackName, speed: take!.speed, summary }, ...s.takes].slice(0, 12) }));
        }
        session = null;
        take = null;
      };

      const onNotes = (notes: DetectedNote[]) => {
        for (const n of notes) if (n.midi !== null || (n.midis && n.midis.length > 0)) recentDetections.push(n.time);
        recentDetections.splice(0, Math.max(0, recentDetections.length - 32));
        if (calibrationHits) for (const n of notes) calibrationHits.push(n.time);
        if (!session || !take) return;
        const c = getController();
        for (const n of notes) {
          const clock = n.time - latency();
          if (clock < take.startClock) continue;
          session.addPlayed({
            time: c.songTimeAt(clock),
            midi: n.midi,
            ...(n.midis ? { midis: n.midis } : {}),
            confidence: n.confidence,
          });
        }
      };

      return {
        status: "off",
        error: null,
        devices: [],
        deviceId: null,
        deviceLabel: "",
        latencyMs: 100,
        calibrated: false,
        muteScored: true,
        tuner: { midi: null, levelDb: -120 },
        calibration: { phase: "idle" },
        results: {},
        resultsVersion: 0,
        take: null,
        takes: [],

        async enable() {
          if (get().status === "on" || get().status === "starting") return;
          set({ status: "starting", error: null });
          try {
            const ctx = await getController().audioContext();
            if (!ctx) throw new Error("Audio is not available in this browser.");
            handle = await startInput(ctx, get().deviceId, {
              onNotes,
              onFrame: (f) => set({ tuner: { midi: f.midi, levelDb: f.levelDb } }),
            });
            set({ status: "on", deviceLabel: handle.deviceLabel, devices: await listInputDevices() });
            applyTemporaryMute();
            unsubscribeStatus = getController().onStatusChange((s) => {
              if (s !== "playing" && session && take) endTake(take.lastJudge);
            });
            unsubscribeTrack = useProjectStore.subscribe((s, prev) => {
              if (s.settings.selectedTrackId !== prev.settings.selectedTrackId) {
                applyTemporaryMute();
                if (take) endTake(take.lastJudge);
              }
            });
          } catch (e) {
            const msg =
              e instanceof DOMException && e.name === "NotAllowedError"
                ? "Microphone permission was denied. Allow it in the browser's site settings."
                : e instanceof Error
                  ? e.message
                  : String(e);
            set({ status: "error", error: msg });
          }
        },

        disable() {
          if (take) endTake(take.lastJudge);
          handle?.stop();
          handle = null;
          unsubscribeStatus?.();
          unsubscribeTrack?.();
          unsubscribeStatus = unsubscribeTrack = null;
          set({ status: "off", tuner: { midi: null, levelDb: -120 } });
          applyTemporaryMute();
        },

        async setDevice(id) {
          set({ deviceId: id });
          if (get().status === "on") {
            get().disable();
            await get().enable();
          }
        },

        setLatencyMs(ms) {
          // Notes matched with the old latency must not mix with the new one: start a new take.
          if (take) endTake(take.lastJudge);
          set({ latencyMs: Math.max(0, Math.min(600, Math.round(ms))) });
        },

        setMuteScored(on) {
          set({ muteScored: on });
          applyTemporaryMute();
        },

        async calibrate() {
          if (get().status !== "on" || get().calibration.phase === "running") return;
          const c = getController();
          c.pause();
          set({ calibration: { phase: "running", message: "Listening to 8 clicks…" } });
          const period = 0.6;
          const t0 = c.engine.now() + 0.8;
          const clicks = Array.from({ length: 8 }, (_, k) => t0 + k * period);
          calibrationHits = [];
          clicks.forEach((t, k) => c.engine.scheduleClick(t, k === 0));
          // Waiting for the clicks to finish is UI flow, not musical timing.
          await new Promise((r) => setTimeout(r, (0.8 + 8 * period + 0.7) * 1000));
          const est = estimateLatency(clicks, calibrationHits, 0.5);
          calibrationHits = null;
          if (est.ok) {
            set({
              latencyMs: Math.round(est.latency * 1000),
              calibrated: true,
              calibration: {
                phase: "done",
                message: `Measured ${Math.round(est.latency * 1000)} ms (±${Math.round(est.spread * 1000)} ms over ${est.samples} clicks).`,
              },
            });
          } else {
            set({
              calibration: {
                phase: "failed",
                message: `Heard ${est.samples} of 8 clicks. Turn the volume up (or play a muted string on each click) and try again.`,
              },
            });
          }
        },

        clearResults() {
          set({ results: {}, resultsVersion: get().resultsVersion + 1, take: null, takes: [] });
        },

        tick() {
          if (get().status !== "on") return;
          const c = getController();
          if (c.status !== "playing") return;
          const now = c.engine.now();
          const judge = c.songTimeAt(now - latency() - JUDGE_MARGIN);
          const trackId = useProjectStore.getState().settings.selectedTrackId;
          // Loop wrap, seek or speed change: the take ends, a new one starts here.
          if (take && (judge < take.lastJudge - 0.3 || c.speed !== take.speed || trackId !== take.trackId)) endTake(take.lastJudge);
          if (!session) startTake();
          if (!session || !take) return;
          take.lastJudge = Math.max(take.lastJudge, judge);
          record(session.update(judge));
        },
      };
    },
    {
      name: "fretscape:listen",
      version: 1,
      // Device and calibration belong to this browser/computer.
      partialize: (s) => ({ deviceId: s.deviceId, latencyMs: s.latencyMs, calibrated: s.calibrated, muteScored: s.muteScored }),
    },
  ),
);
