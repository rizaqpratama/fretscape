import { DEFAULT_PREFERENCES, type FingeringPreferences } from "@/engine/fingering";

/** What the user adjusts. Plain 0–1 / small-integer values; mapped to engine weights below. */
export interface FingeringUiPrefs {
  /** −1 avoid … 0 neutral … 1 prefer open strings. */
  openStrings: number;
  /** 0 = automatic, otherwise the index-finger fret to stay near. */
  targetPosition: number;
  /** 0 avoid stretches … 1 stretch freely. */
  stretches: number;
  /** 0 ignore … 1 strongly prefer familiar open-chord shapes. */
  familiarShapes: number;
}

export const DEFAULT_FINGERING_UI: FingeringUiPrefs = {
  openStrings: DEFAULT_PREFERENCES.openStrings,
  targetPosition: 0,
  stretches: 0.5,
  familiarShapes: DEFAULT_PREFERENCES.familiarShapes,
};

/**
 * Slider → engine stretch cost. Geometric on each half so the middle is exactly the engine
 * default: 0 → 6 (practically forbidden), 0.5 → 1.5 (default), 1 → 0.3 (stretch freely).
 */
export function stretchWeightFor(stretches: number): number {
  const v = Math.min(1, Math.max(0, stretches));
  return v <= 0.5 ? 6 * Math.pow(0.25, v / 0.5) : 1.5 * Math.pow(0.2, (v - 0.5) / 0.5);
}

export function toEnginePreferences(ui: FingeringUiPrefs): Partial<FingeringPreferences> {
  return {
    openStrings: Math.min(1, Math.max(-1, ui.openStrings)),
    stretchWeight: stretchWeightFor(ui.stretches),
    familiarShapes: Math.min(1, Math.max(0, ui.familiarShapes)),
    ...(ui.targetPosition > 0 ? { anchorPosition: ui.targetPosition, anchorWeight: 1.2 } : {}),
  };
}

export function isDefaultFingeringUi(ui: FingeringUiPrefs): boolean {
  return (Object.keys(DEFAULT_FINGERING_UI) as (keyof FingeringUiPrefs)[]).every(
    (k) => Math.abs(ui[k] - DEFAULT_FINGERING_UI[k]) < 1e-9,
  );
}
