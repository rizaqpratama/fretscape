import { z } from "zod";

/**
 * Normalized song model. Every importer produces this; every consumer reads it.
 * See docs/ARCHITECTURE.md for invariants.
 */

export const SCHEMA_VERSION = 1 as const;

export const SlideStyleSchema = z.enum([
  "legato", // slide into the next note without re-picking it
  "shift", // slide, then re-pick the target note
  "in-from-below",
  "in-from-above",
  "out-down",
  "out-up",
]);
export type SlideStyle = z.infer<typeof SlideStyleSchema>;

export const GuitarTechniqueSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hammer-on") }),
  z.object({ type: z.literal("pull-off") }),
  z.object({
    type: z.literal("slide"),
    style: SlideStyleSchema,
    /** Physical target fret for legato/shift slides. */
    toFret: z.number().int().min(0).optional(),
  }),
  z.object({ type: z.literal("bend"), semitones: z.number() }),
  z.object({ type: z.literal("vibrato"), width: z.enum(["slight", "wide"]) }),
  z.object({ type: z.literal("palm-mute") }),
  z.object({ type: z.literal("dead-note") }),
  z.object({ type: z.literal("let-ring") }),
  z.object({
    type: z.literal("harmonic"),
    kind: z.enum(["natural", "artificial", "pinch", "tapped", "semi", "feedback"]),
  }),
  z.object({ type: z.literal("tapping") }),
  z.object({ type: z.literal("ghost-note") }),
  z.object({ type: z.literal("staccato") }),
  z.object({ type: z.literal("accent") }),
]);
export type GuitarTechnique = z.infer<typeof GuitarTechniqueSchema>;
export type TechniqueType = GuitarTechnique["type"];

export const NoteEventSchema = z.object({
  id: z.string(),
  trackId: z.string(),
  /** Index into Track.tuning; 0 = highest-pitched string (top line of tab). */
  string: z.number().int().min(0),
  /** Physical fret counted from the nut (capo already included). */
  fret: z.number().int().min(0),
  midiNote: z.number().int().min(0).max(127),
  startTick: z.number().int().min(0),
  durationTicks: z.number().int().min(1),
  /** 0..1 */
  velocity: z.number().min(0).max(1),
  techniques: z.array(GuitarTechniqueSchema),
  /** Fretting-hand finger: 0 = thumb, 1 = index … 4 = pinky. */
  finger: z.number().int().min(0).max(4).optional(),
  pickingDirection: z.enum(["up", "down"]).optional(),
  tuplet: z.object({ numerator: z.number().int(), denominator: z.number().int() }).optional(),
  grace: z.boolean().optional(),
});
export type NoteEvent = z.infer<typeof NoteEventSchema>;

export const TempoEventSchema = z.object({
  tick: z.number().int().min(0),
  bpm: z.number().positive().max(1000),
});
export type TempoEvent = z.infer<typeof TempoEventSchema>;

export const TimeSignatureEventSchema = z.object({
  tick: z.number().int().min(0),
  numerator: z.number().int().min(1).max(64),
  denominator: z.number().int().refine((d) => [1, 2, 4, 8, 16, 32].includes(d), "invalid denominator"),
});
export type TimeSignatureEvent = z.infer<typeof TimeSignatureEventSchema>;

/**
 * Targets (where jumps land or stop) and jumps (taken at the end of their bar).
 * "to-coda" / "to-double-coda" are only followed after a D.C./D.S. jump.
 */
export const DIRECTIONS = [
  "fine",
  "segno",
  "segno-segno",
  "coda",
  "double-coda",
  "dc",
  "dc-al-coda",
  "dc-al-double-coda",
  "dc-al-fine",
  "ds",
  "ds-al-coda",
  "ds-al-double-coda",
  "ds-al-fine",
  "dss",
  "dss-al-coda",
  "dss-al-double-coda",
  "dss-al-fine",
  "to-coda",
  "to-double-coda",
] as const;
export const DirectionSchema = z.enum(DIRECTIONS);
export type Direction = z.infer<typeof DirectionSchema>;

export const MeasureSchema = z.object({
  index: z.number().int().min(0),
  startTick: z.number().int().min(0),
  durationTicks: z.number().int().min(1),
  numerator: z.number().int().min(1),
  denominator: z.number().int().min(1),
  repeatStart: z.boolean().optional(),
  /** >0 on a measure that closes a repeat: total play count. */
  repeatCount: z.number().int().min(0).optional(),
  /** Alternate ending bitmask: bit k set = played on pass k + 1 ("1.", "2." brackets). */
  alternateEndings: z.number().int().min(0).optional(),
  /** Navigation marks and jumps on this bar (Segno, Coda, Fine, D.C., D.S. al Coda, …). */
  directions: z.array(z.lazy(() => DirectionSchema)).optional(),
  marker: z.string().optional(),
});
export type Measure = z.infer<typeof MeasureSchema>;

export const InstrumentSchema = z.enum(["guitar", "bass", "other"]);

export const TrackSchema = z.object({
  id: z.string(),
  name: z.string(),
  instrument: InstrumentSchema,
  /** MIDI note per open string, index 0 = highest-pitched string. */
  tuning: z.array(z.number().int().min(0).max(127)).min(1).max(12),
  capo: z.number().int().min(0).max(24),
  fretCount: z.number().int().min(12).max(36),
  notes: z.array(NoteEventSchema),
});
export type Track = z.infer<typeof TrackSchema>;

export const SongSourceSchema = z.object({
  format: z.enum(["demo", "guitar-pro", "musicxml", "midi", "ascii-tab", "fretscape-json", "generated"]),
  fileName: z.string().optional(),
});

export const SongSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: z.string(),
  title: z.string(),
  artist: z.string().optional(),
  source: SongSourceSchema,
  ticksPerQuarterNote: z.number().int().positive(),
  tempoMap: z.array(TempoEventSchema).min(1),
  timeSignatures: z.array(TimeSignatureEventSchema).min(1),
  measures: z.array(MeasureSchema).min(1),
  tracks: z.array(TrackSchema).min(1),
});
export type Song = z.infer<typeof SongSchema>;

export function songEndTick(song: Song): number {
  const last = song.measures[song.measures.length - 1]!;
  return last.startTick + last.durationTicks;
}
