import { applyFingering } from "@/engine/fingering/track";
import { buildMeasures } from "@/engine/music/measures";
import { nameToMidi, pitchClass } from "@/engine/music/pitch";
import { SCHEMA_VERSION, SongSchema, type GuitarTechnique, type NoteEvent, type Song } from "@/engine/music/schema";

/**
 * ASCII tablature import. ASCII tab has strings and frets but no rhythm, so onsets are placed
 * by their column inside each bar (on a 16th grid) and the result says so. Supported:
 * string labels (tuning), barlines, 2-digit frets, h p / \ b ~ x, <12> natural harmonics and
 * (5) ghost notes. Several systems are concatenated.
 */

export interface AsciiTabResult {
  song: Song;
  warnings: string[];
}

const PPQ = 960;
const MEASURE = 4 * PPQ;
const SIXTEENTH = PPQ / 4;
/** Columns per bar when a bar is very wide or there are no barlines (≈ one column per 16th). */
const COLUMNS_PER_BAR_NO_BARS = 16;

const REFERENCE: Record<number, number[]> = {
  4: [43, 38, 33, 28],
  5: [43, 38, 33, 28, 23],
  6: [64, 59, 55, 50, 45, 40],
  7: [64, 59, 55, 50, 45, 40, 35],
  8: [64, 59, 55, 50, 45, 40, 35, 30],
};

const TAB_LINE = /^\s*([A-Ga-g][#b♯♭]?)?\s*([|:])(.*)$/;
/** Characters the parser understands inside a tab line. */
const KNOWN = /[-0-9|hpbr/\\~x()<>.*\s]/;

interface Line {
  label?: string;
  body: string;
}

function parseLine(raw: string): Line | null {
  const m = TAB_LINE.exec(raw.replace(/\t/g, "    "));
  if (!m) return null;
  const body = m[3]!.replace(/\s+$/, "");
  // A tab line is mostly dashes. Stray characters (PM, let-ring text, …) do not disqualify it:
  // dropping one line of a system would misread every string's tuning.
  const dashes = (body.match(/-/g) ?? []).length;
  if (dashes < 3 || dashes < body.length * 0.3) return null;
  return { ...(m[1] ? { label: m[1] } : {}), body };
}

/** Characters the parser does not understand (reported, then ignored). */
function unknownChars(body: string): number {
  let n = 0;
  for (const c of body) if (!KNOWN.test(c)) n++;
  return n;
}

/** Group consecutive tab lines into systems. */
function systems(text: string): Line[][] {
  const out: Line[][] = [];
  let cur: Line[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = parseLine(raw);
    if (line) cur.push(line);
    else {
      if (cur.length) out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out.filter((s) => s.length >= 4 && s.length <= 8);
}

function inferTuning(labels: (string | undefined)[], count: number): { tuning: number[]; labelled: boolean } {
  const ref = REFERENCE[count] ?? REFERENCE[6]!.slice(0, count);
  if (labels.some((l) => !l)) return { tuning: [...ref], labelled: false };
  const tuning = labels.map((l, i) => {
    const name = l!.replace("♯", "#").replace("♭", "b");
    const letter = name[0]!.toUpperCase() + name.slice(1);
    const pc = pitchClass(nameToMidi(`${letter}4`));
    // Octave closest to the reference pitch for this string.
    let best = pc;
    for (let m = pc; m < 100; m += 12) if (Math.abs(m - ref[i]!) < Math.abs(best - ref[i]!)) best = m;
    return best;
  });
  return { tuning, labelled: true };
}

interface RawNote {
  string: number;
  col: number;
  fret: number;
  techniques: GuitarTechnique[];
  slideFromPrev?: "up" | "down";
}

/** Notes of one string line within [from, to). */
function scanString(body: string, string: number, from: number, to: number): RawNote[] {
  const out: RawNote[] = [];
  let i = from;
  while (i < to) {
    const c = body[i]!;
    const harmonic = c === "<";
    const ghost = c === "(";
    const start = harmonic || ghost ? i + 1 : i;
    if (/\d/.test(body[start] ?? "") || body[i] === "x") {
      let fret = 0;
      let j = start;
      const techniques: GuitarTechnique[] = [];
      if (body[i] === "x") {
        techniques.push({ type: "dead-note" });
        j = i + 1;
      } else {
        // Two digits only for real frets (≤ 24): "12" is twelve.
        const two = body.slice(start, start + 2);
        if (/^\d\d$/.test(two) && Number(two) <= 24) {
          fret = Number(two);
          j = start + 2;
        } else {
          fret = Number(body[start]);
          j = start + 1;
        }
      }
      if (harmonic) {
        techniques.push({ type: "harmonic", kind: "natural" });
        if (body[j] === ">") j++;
      }
      if (ghost) {
        techniques.push({ type: "ghost-note" });
        if (body[j] === ")") j++;
      }
      const before = body[i - 1];
      const note: RawNote = { string, col: i, fret, techniques };
      if (before === "h") techniques.push({ type: "hammer-on" });
      if (before === "p") techniques.push({ type: "pull-off" });
      if (before === "/") note.slideFromPrev = "up";
      if (before === "\\") note.slideFromPrev = "down";
      // Bend: "7b9" (to fret 9) or "7b" (full bend); an optional release "r…" is skipped.
      if (body[j] === "b") {
        const target = /^b(\d{1,2})/.exec(body.slice(j));
        const semis = target ? Math.max(1, Number(target[1]) - fret) : 2;
        techniques.push({ type: "bend", semitones: semis });
        j += target ? target[0].length : 1;
        const rel = /^r\d{1,2}/.exec(body.slice(j));
        if (rel) j += rel[0].length;
      }
      if (body[j] === "~") {
        techniques.push({ type: "vibrato", width: "slight" });
        while (body[j] === "~") j++;
      }
      out.push(note);
      i = j;
      continue;
    }
    i++;
  }
  return out;
}

export function parseAsciiTab(text: string, name = "ASCII tab"): AsciiTabResult {
  const warnings: string[] = [];
  const all = systems(text);
  if (all.length === 0) throw new Error("No tablature found. Expected lines like  e|---0---3---|");
  const count = all[0]!.length;
  const blocks = all.filter((b) => b.length === count);
  if (blocks.length < all.length) warnings.push(`Skipped ${all.length - blocks.length} system(s) with a different number of strings.`);
  const { tuning, labelled } = inferTuning(blocks[0]!.map((l) => l.label), count);
  if (!labelled) warnings.push(`No string names found: assumed ${count === 4 ? "standard bass" : "standard"} tuning.`);

  const notes: NoteEvent[] = [];
  const lastByString = new Map<number, NoteEvent>();
  let barTick = 0;
  let skippedFrets = 0;

  for (const block of blocks) {
    const width = Math.max(...block.map((l) => l.body.length));
    const bodies = block.map((l) => l.body.padEnd(width, "-"));
    // Barlines: columns where every string has "|".
    const bars = [-1];
    for (let c = 0; c < width; c++) if (bodies.every((x) => x[c] === "|")) bars.push(c);
    if (bars[bars.length - 1] !== width - 1) bars.push(width);
    const segments: [number, number][] = [];
    // A column is a safe split point when every string has a dash there (never inside a note).
    const quiet = (c: number) => bodies.every((x) => x[c] === "-" || x[c] === undefined);
    for (let k = 0; k + 1 < bars.length; k++) {
      let a = bars[k]! + 1;
      const b = bars[k + 1]!;
      if (b - a < 2) continue;
      // Very wide bars (or tabs without barlines) are split into ~16-column bars.
      while (b - a > COLUMNS_PER_BAR_NO_BARS * 2.5) {
        let cut = a + COLUMNS_PER_BAR_NO_BARS;
        while (cut < b && !quiet(cut)) cut++;
        if (cut >= b - 2) break;
        segments.push([a, cut]);
        a = cut;
      }
      segments.push([a, b]);
    }

    for (const [a, b] of segments) {
      const raw = bodies.flatMap((body, s) => scanString(body, s, a, b));
      const cols = [...new Set(raw.map((r) => r.col))].sort((x, y) => x - y);
      // Bars are nearly always a whole number of 16ths wide: round the width to a multiple of 4
      // columns so evenly spaced notes stay evenly spaced. Ticks stay strictly increasing.
      const gridCols = Math.max(4, Math.round((b - a) / 4) * 4);
      const tickPerCol = MEASURE / gridCols;
      const tickOf = new Map<number, number>();
      let prev = -Infinity;
      for (const c of cols) {
        let t = Math.round(((c - a) * tickPerCol) / (SIXTEENTH / 2)) * (SIXTEENTH / 2);
        if (t <= prev) t = prev + SIXTEENTH / 2;
        t = Math.min(t, MEASURE - SIXTEENTH / 2);
        tickOf.set(c, t);
        prev = t;
      }
      const onsets = [...tickOf.values()];
      for (const r of raw.sort((x, y) => x.col - y.col || x.string - y.string)) {
        if (r.fret > 24) {
          skippedFrets++;
          continue;
        }
        const t = tickOf.get(r.col)!;
        const next = onsets.find((o) => o > t) ?? MEASURE;
        const prevNote = lastByString.get(r.string);
        if (r.slideFromPrev && prevNote) {
          prevNote.techniques.push({ type: "slide", style: "legato", toFret: r.fret });
        }
        // Hammer-ons must go up and pull-offs down; otherwise drop the marking.
        const techniques = r.techniques.filter((x) => {
          if (x.type === "hammer-on") return !!prevNote && r.fret > prevNote.fret;
          if (x.type === "pull-off") return !!prevNote && r.fret < prevNote.fret;
          return true;
        });
        const note: NoteEvent = {
          id: `a-n${notes.length}`,
          trackId: "ascii",
          string: r.string,
          fret: r.fret,
          midiNote: tuning[r.string]! + r.fret,
          startTick: barTick + t,
          durationTicks: Math.max(1, next - t),
          velocity: techniques.some((x) => x.type === "ghost-note") ? 0.4 : 0.75,
          techniques,
        };
        notes.push(note);
        lastByString.set(r.string, note);
      }
      barTick += MEASURE;
    }
  }
  if (notes.length === 0) throw new Error("The tablature contains no notes.");
  const unknown = blocks.reduce((n, b) => n + b.reduce((m, l) => m + unknownChars(l.body), 0), 0);
  if (unknown) warnings.push(`${unknown} unrecognised character(s) in the tab lines (e.g. PM, let ring) were ignored.`);
  if (skippedFrets) warnings.push(`${skippedFrets} note(s) above fret 24 were skipped.`);
  warnings.push("ASCII tab has no rhythm: note timing is estimated from the spacing (4/4, 100 bpm). Adjust the speed to taste.");

  const bass = count <= 5 && Math.min(...tuning) < 36;
  const timeSignatures = [{ tick: 0, numerator: 4, denominator: 4 }];
  const song: Song = {
    schemaVersion: SCHEMA_VERSION,
    id: globalThis.crypto?.randomUUID?.() ?? `ascii-${Date.now().toString(36)}`,
    title: name.replace(/\.(txt|tab)$/i, ""),
    source: { format: "ascii-tab", fileName: name },
    ticksPerQuarterNote: PPQ,
    tempoMap: [{ tick: 0, bpm: 100 }],
    timeSignatures,
    measures: buildMeasures(timeSignatures, Math.max(1, barTick / MEASURE), PPQ),
    tracks: [
      {
        id: "ascii",
        name: bass ? "Bass" : "Guitar",
        instrument: bass ? "bass" : "guitar",
        tuning,
        capo: 0,
        fretCount: 24,
        notes,
      },
    ],
  };
  const parsed = SongSchema.parse(song);
  // Finger numbers from the fingering engine (positions are kept).
  return { song: { ...parsed, tracks: [applyFingering(parsed, "ascii", "fingers-only").track] }, warnings };
}
