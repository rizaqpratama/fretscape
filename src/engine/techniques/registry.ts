import type { GuitarTechnique, TechniqueType } from "../music/schema";

/** How completely Fretscape supports a technique in a given channel. Never overstate. */
export type SupportLevel = "implemented" | "approximate" | "label" | "none";

export interface TechniqueInfo {
  type: TechniqueType;
  name: string;
  /** Short tab symbol. */
  symbol: string;
  description: string;
  visual: SupportLevel;
  audio: SupportLevel;
  /** Animation parameters the renderer reads; extend per technique. */
  animation?: { glide?: boolean; softAttack?: boolean };
}

export const TECHNIQUES: Record<TechniqueType, TechniqueInfo> = {
  "hammer-on": {
    type: "hammer-on",
    name: "Hammer-on",
    symbol: "h",
    description:
      "Sound a higher note on the same string by bringing a fretting finger down sharply, without picking again.",
    visual: "implemented",
    audio: "approximate",
    animation: { softAttack: true },
  },
  "pull-off": {
    type: "pull-off",
    name: "Pull-off",
    symbol: "p",
    description:
      "Sound a lower note on the same string by flicking the fretting finger off the string, without picking again.",
    visual: "implemented",
    audio: "approximate",
    animation: { softAttack: true },
  },
  slide: {
    type: "slide",
    name: "Slide",
    symbol: "/",
    description:
      "Keep pressure on the string and slide the finger to the target fret. Legato slides do not re-pick the target; shift slides do.",
    visual: "implemented",
    audio: "approximate",
    animation: { glide: true },
  },
  bend: {
    type: "bend",
    name: "Bend",
    symbol: "b",
    description: "Push or pull the string across the fret to raise its pitch.",
    visual: "implemented",
    audio: "approximate",
  },
  vibrato: {
    type: "vibrato",
    name: "Vibrato",
    symbol: "~",
    description: "Rapid, small, repeated bends that make a sustained note shimmer.",
    visual: "implemented",
    audio: "approximate",
  },
  "palm-mute": {
    type: "palm-mute",
    name: "Palm mute",
    symbol: "PM",
    description: "Rest the edge of the picking hand on the strings near the bridge for a short, muted tone.",
    visual: "implemented",
    audio: "approximate",
  },
  "dead-note": {
    type: "dead-note",
    name: "Dead note",
    symbol: "x",
    description: "Lightly touch the string without fretting it and pick, producing a percussive click.",
    visual: "implemented",
    audio: "approximate",
  },
  "let-ring": {
    type: "let-ring",
    name: "Let ring",
    symbol: "LR",
    description: "Let the note sustain past its written length.",
    visual: "label",
    audio: "none",
  },
  harmonic: {
    type: "harmonic",
    name: "Harmonic",
    symbol: "<>",
    description: "Touch the string lightly at a node to sound a bell-like overtone.",
    visual: "implemented",
    audio: "approximate",
  },
  tapping: {
    type: "tapping",
    name: "Tapping",
    symbol: "T",
    description: "Fret the note with a picking-hand finger by tapping it onto the fretboard.",
    visual: "label",
    audio: "none",
  },
  "ghost-note": {
    type: "ghost-note",
    name: "Ghost note",
    symbol: "( )",
    description: "A very quiet, implied note.",
    visual: "label",
    audio: "approximate",
  },
  staccato: {
    type: "staccato",
    name: "Staccato",
    symbol: "·",
    description: "Play the note short and detached.",
    visual: "label",
    audio: "approximate",
  },
  accent: {
    type: "accent",
    name: "Accent",
    symbol: ">",
    description: "Play the note louder than its neighbours.",
    visual: "label",
    audio: "implemented",
  },
};

export function techniqueSymbol(t: GuitarTechnique): string {
  if (t.type === "slide") {
    if (t.style === "in-from-above" || t.style === "out-down") return "\\";
    return "/";
  }
  if (t.type === "bend") return `b${t.semitones / 2 === 1 ? "full" : t.semitones / 2}`;
  return TECHNIQUES[t.type].symbol;
}

export function hasTechnique<T extends TechniqueType>(
  techniques: readonly GuitarTechnique[],
  type: T,
): Extract<GuitarTechnique, { type: T }> | undefined {
  return techniques.find((t) => t.type === type) as Extract<GuitarTechnique, { type: T }> | undefined;
}
