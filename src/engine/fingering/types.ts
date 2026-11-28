import type { FretPosition } from "../fretboard/mapping";

/** One moment in time where one or more pitches start together (a single note or a chord). */
export interface FingeringEvent {
  /** Start, in seconds (only differences matter). */
  time: number;
  /** When the longest note of the event stops sounding. */
  end: number;
  notes: FingeringNoteInput[];
}

export interface FingeringNoteInput {
  midi: number;
  /** Explicit tablature position: kept as-is, only a finger is chosen. */
  locked?: FretPosition;
}

export interface FingeredNote extends FretPosition {
  midi: number;
  /** 1 index … 4 pinky; undefined for open strings (and when no finger could be assigned). */
  finger?: number;
}

export interface FingeringPreferences {
  /** Highest fret the optimizer may use (defaults to the instrument's fret count). */
  maxFret: number;
  /** −1 avoid open strings … 0 neutral … 1 prefer them. */
  openStrings: number;
  /** Hand position (index-finger fret) to gravitate towards, e.g. 5 for "fifth position". */
  anchorPosition?: number;
  /** Weight of the anchor pull. */
  anchorWeight: number;
  /** Cost per fret of hand movement between events. */
  shiftWeight: number;
  /** Mild preference for lower positions (cost per fret of hand position). */
  heightWeight: number;
  /** Cost of a pinky stretch to a fifth fret. Set very high to forbid stretches. */
  stretchWeight: number;
  /** Cost per extra string jumped in a single-note line. */
  stringChangeWeight: number;
  /** 0 … 1: how much familiar open-chord shapes are preferred (and how easy they are to land on). */
  familiarShapes: number;
}

export const DEFAULT_PREFERENCES: FingeringPreferences = {
  maxFret: 24,
  openStrings: 0.3,
  anchorWeight: 0.6,
  shiftWeight: 1,
  heightWeight: 0.05,
  stretchWeight: 1.5,
  stringChangeWeight: 0.35,
  familiarShapes: 0.7,
};

export interface FingeringInstrument {
  /** MIDI per open string, index 0 = highest string. */
  tuning: readonly number[];
  fretCount: number;
  capo?: number;
}

export interface FingeredEvent {
  notes: FingeredNote[];
  /** Index-finger fret, or null if only open strings have been played so far. */
  handPosition: number | null;
}

export interface FingeringAlternative {
  notes: FingeredNote[];
  handPosition: number | null;
  /** Familiar open-chord shape name (e.g. "Am"), if this alternative is one. */
  shape?: string;
  /** Extra cost of the best whole-passage fingering that uses this alternative (0 = optimal). */
  costDelta: number;
}

export interface FingeringResult {
  events: FingeredEvent[];
  cost: number;
  /** Notes that could not be placed on the instrument at all (event index + midi). */
  unplayable: { event: number; midi: number }[];
  /** Ranked alternatives for one event, each with the cost of the best full path through it. */
  alternatives(eventIndex: number, limit?: number): FingeringAlternative[];
}
