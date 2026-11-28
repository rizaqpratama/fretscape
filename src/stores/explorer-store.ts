"use client";

import { create } from "zustand";
import { DEFAULT_EXERCISE, type ExerciseParams } from "@/engine/exercises/technique";
import type { Inversion } from "@/engine/theory/chords";

export type LowerPanel = "tab" | "notation" | "listen" | "chords" | "scales" | "exercises";
export type ExplorerLabels = "finger" | "note" | "interval";

/** What the fretboard shows instead of the song while an explorer is open. */
export interface FretboardOverlay {
  kind: "chord" | "scale" | "exercise";
  notes: {
    string: number;
    fret: number;
    midi: number;
    finger?: number;
    label: { finger: string; note: string; interval: string };
    root: boolean;
    /** Secondary notes (rest of the scale outside the selected pattern) are drawn dimmed. */
    emphasis?: "primary" | "secondary";
  }[];
  /** Muted strings (drawn as × behind the nut). */
  muted: number[];
  barre?: { fret: number; fromString: number; toString: number };
}

export interface ScaleExerciseOptions {
  bpm: number;
  notesPerBeat: 2 | 3 | 4;
  direction: "up-down" | "up" | "down";
  repeats: number;
}

interface ExplorerState {
  panel: LowerPanel;
  // scales
  scaleRootPc: number;
  scaleId: string;
  /** 0 = whole neck, otherwise the 1-based pattern index. */
  patternIndex: number;
  exercise: ScaleExerciseOptions;
  /** Technique exercise generator settings. */
  technique: ExerciseParams;
  setTechnique(patch: Partial<ExerciseParams>): void;
  setScale(patch: Partial<Pick<ExplorerState, "scaleRootPc" | "scaleId" | "patternIndex">>): void;
  setExercise(patch: Partial<ScaleExerciseOptions>): void;
  setOverlay(overlay: FretboardOverlay | null): void;
  rootPc: number;
  qualityId: string;
  inversion: Inversion | "all";
  labels: ExplorerLabels;
  selectedId: string | null;
  overlay: FretboardOverlay | null;
  setPanel(p: LowerPanel): void;
  setChord(patch: Partial<Pick<ExplorerState, "rootPc" | "qualityId" | "inversion">>): void;
  setLabels(l: ExplorerLabels): void;
  select(id: string | null, overlay: FretboardOverlay | null): void;
}

export const useExplorerStore = create<ExplorerState>()((set) => ({
  panel: "tab",
  scaleRootPc: 9,
  scaleId: "minor-pentatonic",
  patternIndex: 1,
  exercise: { bpm: 80, notesPerBeat: 2, direction: "up-down", repeats: 2 },
  setScale: (patch) => set(patch),
  setExercise: (patch) => set((s) => ({ exercise: { ...s.exercise, ...patch } })),
  technique: DEFAULT_EXERCISE,
  setTechnique: (patch) => set((s) => ({ technique: { ...s.technique, ...patch } })),
  setOverlay: (overlay) => set({ overlay }),
  rootPc: 0,
  qualityId: "maj",
  inversion: "all",
  labels: "finger",
  selectedId: null,
  overlay: null,
  // Switching panels clears the overlay; the opened explorer publishes its own.
  setPanel: (panel) => set({ panel, overlay: null, selectedId: null }),
  setChord: (patch) => set({ ...patch, selectedId: null, overlay: null }),
  setLabels: (labels) => set({ labels }),
  select: (selectedId, overlay) => set({ selectedId, overlay }),
}));
