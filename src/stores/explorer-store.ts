"use client";

import { create } from "zustand";
import type { Inversion } from "@/engine/theory/chords";

export type LowerPanel = "tab" | "chords";
export type ExplorerLabels = "finger" | "note" | "interval";

/** What the fretboard shows instead of the song while an explorer is open. */
export interface FretboardOverlay {
  kind: "chord";
  notes: { string: number; fret: number; midi: number; finger?: number; label: { finger: string; note: string; interval: string }; root: boolean }[];
  /** Muted strings (drawn as × behind the nut). */
  muted: number[];
  barre?: { fret: number; fromString: number; toString: number };
}

interface ExplorerState {
  panel: LowerPanel;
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
  rootPc: 0,
  qualityId: "maj",
  inversion: "all",
  labels: "finger",
  selectedId: null,
  overlay: null,
  setPanel: (panel) => set(panel === "tab" ? { panel, overlay: null, selectedId: null } : { panel }),
  setChord: (patch) => set({ ...patch, selectedId: null, overlay: null }),
  setLabels: (labels) => set({ labels }),
  select: (selectedId, overlay) => set({ selectedId, overlay }),
}));
