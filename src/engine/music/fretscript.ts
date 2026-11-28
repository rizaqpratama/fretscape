/**
 * fretscript — a tiny, original tab-authoring DSL used for built-in demo songs, test
 * fixtures and (Phase 2) generated exercises. It compiles to the normalized Song model.
 *
 * One string per measure. Tokens are separated by whitespace:
 *
 *   :4  :8  :16  :2  :1   set the (sticky) duration; append "." for dotted, "t" for triplet
 *   r                     rest
 *   S/F                   note on tab string S (1 = highest-pitched) at physical fret F
 *   [S/F S/F …]           chord (all notes share the current duration)
 *
 * Note modifiers (suffixes, any order):
 *   h   hammered on from the previous note on the same string
 *   p   pulled off from the previous note on the same string
 *   >   legato slide into the next note on the same string
 *   >>  shift slide (target is re-picked)
 *   ~   vibrato        pm  palm mute        x   dead note
 *   bN  bend up N semitones (b1 = half, b2 = full)        *   natural harmonic
 *   !   accent         ^   downstroke       v   upstroke
 *   @N  fretting finger (0 thumb … 4 pinky)
 */
import { buildMeasures, measureTicks } from "./measures";
import {
  SCHEMA_VERSION,
  SongSchema,
  type GuitarTechnique,
  type NoteEvent,
  type Song,
  type Track,
} from "./schema";

export interface FretscriptTrack {
  id: string;
  name: string;
  instrument?: Track["instrument"];
  tuning: number[];
  capo?: number;
  fretCount?: number;
  velocity?: number;
  measures: string[];
}

export interface FretscriptSong {
  id: string;
  title: string;
  artist?: string;
  ppq?: number;
  /** `measure` is a 0-based measure index. */
  tempo: { measure: number; bpm: number }[];
  timeSignatures?: { measure: number; numerator: number; denominator: number }[];
  tracks: FretscriptTrack[];
  source?: Song["source"];
}

export class FretscriptError extends Error {
  constructor(message: string, readonly trackId: string, readonly measure: number) {
    super(`[${trackId} m${measure + 1}] ${message}`);
  }
}

const DURATION_RE = /^:(1|2|4|8|16|32)(\.?)(t?)$/;
// Longer tokens first: with "p" before "pm", a palm mute was read as a pull-off.
const NOTE_RE = /^(\d{1,2})\/(\d{1,2})((?:>>|>|pm|h|p|~|x|!|\^|v|@\d|b\d|\*)*)$/;
const MOD_RE = />>|>|pm|h|p|~|x|!|\^|v|@\d|b\d|\*/g;

interface ParsedNote {
  tabString: number;
  fret: number;
  mods: string[];
}

function tokenize(src: string): string[] {
  // Keep chords as single tokens.
  const out: string[] = [];
  const re = /\[[^\]]*\]|\S+/g;
  for (const m of src.matchAll(re)) out.push(m[0]);
  return out;
}

function parseNote(tok: string, ctx: () => FretscriptError): ParsedNote {
  const m = NOTE_RE.exec(tok);
  if (!m) throw ctx();
  return { tabString: Number(m[1]), fret: Number(m[2]), mods: m[3]!.match(MOD_RE) ?? [] };
}

export function compileFretscript(def: FretscriptSong): Song {
  const ppq = def.ppq ?? 960;
  const measureCount = Math.max(...def.tracks.map((t) => t.measures.length));
  const tsDefs = def.timeSignatures ?? [{ measure: 0, numerator: 4, denominator: 4 }];

  // Time signatures are given per measure; resolve ticks incrementally.
  const timeSignatures: Song["timeSignatures"] = [];
  {
    let tick = 0;
    let current = { numerator: 4, denominator: 4 };
    for (let m = 0; m < measureCount; m++) {
      const change = tsDefs.find((t) => t.measure === m);
      if (change) {
        current = { numerator: change.numerator, denominator: change.denominator };
        timeSignatures.push({ tick, ...current });
      }
      tick += measureTicks(current.numerator, current.denominator, ppq);
    }
    if (timeSignatures.length === 0 || timeSignatures[0]!.tick !== 0) {
      timeSignatures.unshift({ tick: 0, numerator: 4, denominator: 4 });
    }
  }
  const measures = buildMeasures(timeSignatures, measureCount, ppq);
  const tempoMap = def.tempo.map((t) => {
    const meas = measures[t.measure];
    if (!meas) throw new Error(`Tempo change at missing measure ${t.measure}`);
    return { tick: meas.startTick, bpm: t.bpm };
  });

  const tracks: Track[] = def.tracks.map((t) => compileTrack(t, measures, ppq));

  const song: Song = {
    schemaVersion: SCHEMA_VERSION,
    id: def.id,
    title: def.title,
    ...(def.artist ? { artist: def.artist } : {}),
    source: def.source ?? { format: "generated" },
    ticksPerQuarterNote: ppq,
    tempoMap,
    timeSignatures,
    measures,
    tracks,
  };
  return SongSchema.parse(song);
}

function compileTrack(def: FretscriptTrack, measures: Song["measures"], ppq: number): Track {
  const stringCount = def.tuning.length;
  const notes: NoteEvent[] = [];
  // Per string: the last note placed, for hammer/pull/slide resolution.
  const lastOnString = new Map<number, NoteEvent>();
  const pendingSlide = new Map<number, { note: NoteEvent; style: "legato" | "shift" }>();
  let counter = 0;
  let durationTicks = ppq;
  let tuplet: NoteEvent["tuplet"];

  def.measures.forEach((src, mIndex) => {
    const meas = measures[mIndex]!;
    const err = (msg: string) => new FretscriptError(msg, def.id, mIndex);
    let tick = meas.startTick;

    const place = (parsed: ParsedNote[]) => {
      const used = new Set<number>();
      for (const p of parsed) {
        const string = p.tabString - 1;
        if (string < 0 || string >= stringCount) throw err(`string ${p.tabString} out of range`);
        if (used.has(string)) throw err(`two notes on string ${p.tabString} at once`);
        used.add(string);
        const techniques: GuitarTechnique[] = [];
        let finger: number | undefined;
        let pickingDirection: NoteEvent["pickingDirection"];
        let velocity = def.velocity ?? 0.8;
        let slideOut: "legato" | "shift" | undefined;
        for (const mod of p.mods) {
          switch (mod) {
            case "h":
              techniques.push({ type: "hammer-on" });
              break;
            case "p":
              techniques.push({ type: "pull-off" });
              break;
            case ">":
              slideOut = "legato";
              break;
            case ">>":
              slideOut = "shift";
              break;
            case "~":
              techniques.push({ type: "vibrato", width: "slight" });
              break;
            case "pm":
              techniques.push({ type: "palm-mute" });
              break;
            case "x":
              techniques.push({ type: "dead-note" });
              break;
            case "!":
              techniques.push({ type: "accent" });
              velocity = Math.min(1, velocity + 0.15);
              break;
            case "^":
              pickingDirection = "down";
              break;
            case "v":
              pickingDirection = "up";
              break;
            case "*":
              techniques.push({ type: "harmonic", kind: "natural" });
              break;
            default:
              if (mod.startsWith("b")) techniques.push({ type: "bend", semitones: Number(mod.slice(1)) });
              else finger = Number(mod.slice(1));
          }
        }
        const prev = lastOnString.get(string);
        if (techniques.some((t) => t.type === "hammer-on" || t.type === "pull-off")) {
          if (!prev) throw err(`hammer-on/pull-off on string ${p.tabString} has no previous note`);
          const want = techniques.some((t) => t.type === "hammer-on") ? p.fret > prev.fret : p.fret < prev.fret;
          if (!want) throw err(`hammer-on must go up / pull-off must go down (string ${p.tabString})`);
        }
        const note: NoteEvent = {
          id: `${def.id}-n${counter++}`,
          trackId: def.id,
          string,
          fret: p.fret,
          midiNote: def.tuning[string]! + p.fret,
          startTick: Math.round(tick),
          durationTicks: Math.max(1, Math.round(durationTicks)),
          velocity,
          techniques,
          ...(finger !== undefined ? { finger } : {}),
          ...(pickingDirection ? { pickingDirection } : {}),
          ...(tuplet ? { tuplet } : {}),
        };
        const slide = pendingSlide.get(string);
        if (slide) {
          slide.note.techniques.push({ type: "slide", style: slide.style, toFret: p.fret });
          pendingSlide.delete(string);
        }
        if (slideOut) pendingSlide.set(string, { note, style: slideOut });
        lastOnString.set(string, note);
        notes.push(note);
      }
    };

    for (const tok of tokenize(src)) {
      const d = DURATION_RE.exec(tok);
      if (d) {
        let ticks = (4 * ppq) / Number(d[1]);
        if (d[2]) ticks *= 1.5;
        tuplet = undefined;
        if (d[3]) {
          ticks = (ticks * 2) / 3;
          tuplet = { numerator: 3, denominator: 2 };
        }
        durationTicks = ticks;
        continue;
      }
      if (tok === "r") {
        tick += durationTicks;
        continue;
      }
      if (tok.startsWith("[")) {
        const inner = tok.slice(1, -1).trim().split(/\s+/).filter(Boolean);
        if (inner.length === 0) throw err("empty chord");
        place(inner.map((n) => parseNote(n, () => err(`bad chord note "${n}"`))));
      } else {
        place([parseNote(tok, () => err(`unknown token "${tok}"`))]);
      }
      tick += durationTicks;
    }
    const filled = Math.round(tick - meas.startTick);
    if (filled !== meas.durationTicks) {
      throw err(`measure has ${filled} ticks, expected ${meas.durationTicks}`);
    }
  });

  for (const [string, { note }] of pendingSlide) {
    throw new FretscriptError(`slide from note ${note.id} on string ${string + 1} has no target`, def.id, -1);
  }

  return {
    id: def.id,
    name: def.name,
    instrument: def.instrument ?? "guitar",
    tuning: [...def.tuning],
    capo: def.capo ?? 0,
    fretCount: def.fretCount ?? 24,
    notes,
  };
}
