import { midiToName } from "@/engine/music/pitch";
import type { Direction, GuitarTechnique, Measure, NoteEvent, Song, Track } from "@/engine/music/schema";

/**
 * Song → alphaTex, so alphaTab can engrave standard notation for ANY song (imports, MIDI, ASCII
 * tab, generated exercises, re-fingered tracks). This is where rhythm gets engraved: onsets are
 * snapped to a readable grid, each bar becomes one voice of beats (chords at shared onsets,
 * rests in gaps), and lengths are split into standard values (dots, triplets) joined by ties.
 *
 * Simplification (documented): one voice per bar. A note that keeps ringing while later notes
 * start is shown with the length up to the next onset, as tab usually does.
 */

const PPQ = 960;
/** Straight values: [ticks, alphaTex duration, dotted]. Largest first. */
const STRAIGHT: [number, number, boolean][] = [
  [3840, 1, false],
  [2880, 2, true],
  [1920, 2, false],
  [1440, 4, true],
  [960, 4, false],
  [720, 8, true],
  [480, 8, false],
  [360, 16, true],
  [240, 16, false],
  [180, 32, true],
  [120, 32, false],
  [60, 64, false],
];
/** Triplet values: [ticks, alphaTex duration]. */
const TRIPLET: [number, number][] = [
  [1280, 2],
  [640, 4],
  [320, 8],
  [160, 16],
  [80, 32],
];

interface Piece {
  ticks: number;
  token: string;
}

/** Split a length into notatable pieces (straight first, triplets for what remains). */
export function decompose(length: number): Piece[] {
  const out: Piece[] = [];
  let left = Math.round(length);
  while (left >= 60) {
    if (left % 60 === 0) {
      // Straight values (multiples of a 64th): largest first.
      const s = STRAIGHT.find(([t]) => t <= left)!;
      out.push({ ticks: s[0], token: `${s[1]}${s[2] ? " {d}" : ""}` });
      left -= s[0];
      continue;
    }
    // Otherwise a triplet value that leaves a notatable remainder.
    const t = TRIPLET.find(([v]) => v <= left && ((left - v) % 60 === 0 || (left - v) % 80 === 0));
    if (!t) break; // below the grid: dropped (onsets are snapped, so this is rounding noise)
    out.push({ ticks: t[0], token: `${t[1]} {tu 3}` });
    left -= t[0];
  }
  return out;
}

/** Snap a tick to the nearest 32nd or 16th-triplet grid point (readable rhythms from MIDI). */
function snap(tick: number): number {
  const a = Math.round(tick / 120) * 120;
  const b = Math.round(tick / 160) * 160;
  return Math.abs(a - tick) <= Math.abs(b - tick) ? a : b;
}

const DIRECTION_TEX: Record<Direction, string> = {
  fine: "Fine",
  segno: "Segno",
  "segno-segno": "SegnoSegno",
  coda: "Coda",
  "double-coda": "DoubleCoda",
  dc: "DaCapo",
  "dc-al-coda": "DaCapoAlCoda",
  "dc-al-double-coda": "DaCapoAlDoubleCoda",
  "dc-al-fine": "DaCapoAlFine",
  ds: "DalSegno",
  "ds-al-coda": "DalSegnoAlCoda",
  "ds-al-double-coda": "DalSegnoAlDoubleCoda",
  "ds-al-fine": "DalSegnoAlFine",
  dss: "DalSegnoSegno",
  "dss-al-coda": "DalSegnoSegnoAlCoda",
  "dss-al-double-coda": "DalSegnoSegnoAlDoubleCoda",
  "dss-al-fine": "DalSegnoSegnoAlFine",
  "to-coda": "DaCoda",
  "to-double-coda": "DaDoubleCoda",
};

const HARMONIC_TEX: Record<string, string> = {
  natural: "nh",
  artificial: "ah",
  pinch: "ph",
  tapped: "th",
  semi: "sh",
  feedback: "fh",
};

const quote = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** alphaTex note-level effects. `legatoToNext`: this note is the origin of a hammer-on/pull-off. */
function noteEffects(n: NoteEvent, legatoToNext: boolean): string[] {
  const fx: string[] = [];
  if (legatoToNext) fx.push("h");
  for (const t of n.techniques as GuitarTechnique[]) {
    switch (t.type) {
      case "slide":
        if (t.style === "legato") fx.push("sl");
        else if (t.style === "shift") fx.push("ss");
        else if (t.style === "in-from-below") fx.push("sib");
        else if (t.style === "in-from-above") fx.push("sia");
        else if (t.style === "out-down") fx.push("sod");
        else fx.push("sou");
        break;
      case "bend":
        // Bend points in quarter tones: rise to the bent pitch.
        fx.push(`b (0 ${Math.round(t.semitones * 2)})`);
        break;
      case "vibrato":
        fx.push("v");
        break;
      case "palm-mute":
        fx.push("pm");
        break;
      case "dead-note":
        fx.push("x");
        break;
      case "let-ring":
        fx.push("lr");
        break;
      case "harmonic":
        fx.push(HARMONIC_TEX[t.kind] ?? "nh");
        break;
      case "ghost-note":
        fx.push("g");
        break;
      case "staccato":
        fx.push("st");
        break;
      case "accent":
        fx.push("ac");
        break;
      default:
        break; // hammer-on / pull-off are written on the origin note ("h"); tapping is a beat effect
    }
  }
  // alphaTex counts fingers from the thumb (lf 1 = thumb, lf 2 = index); ours: 0 = thumb, 1 = index.
  if (n.finger !== undefined && n.finger >= 0) fx.push(`lf ${n.finger + 1}`);
  return fx;
}

export interface AlphaTexOptions {
  /** "score" = standard notation only, "score-tab" = notation + tablature. */
  staves: "score" | "score-tab";
}

/** One track of a song as alphaTex (alphaTab renders a single track at a time here). */
export function songToAlphaTex(song: Song, trackId: string, opts: AlphaTexOptions = { staves: "score-tab" }): string {
  const track = song.tracks.find((t) => t.id === trackId) ?? song.tracks[0]!;
  const scale = PPQ / song.ticksPerQuarterNote;
  const tuningNames = track.tuning.map((m) => midiToName(m, { flats: false }).toLowerCase());
  const lines: string[] = [];
  lines.push(`\\title ${quote(song.title)}`);
  if (song.artist) lines.push(`\\artist ${quote(song.artist)}`);
  lines.push(`\\tempo ${Math.round(song.tempoMap[0]!.bpm)}`);
  lines.push(`\\track ${quote(track.name)}`);
  lines.push(`\\staff {${opts.staves === "score" ? "score" : "score tabs"}}`);
  lines.push(`\\tuning (${tuningNames.join(" ")})`);
  if (track.capo > 0) lines.push(`\\capo ${track.capo}`);

  // Origins of hammer-ons / pull-offs: the previous note on the same string.
  const legatoOrigin = new Set<string>();
  const lastOnString = new Map<number, NoteEvent>();
  for (const n of [...track.notes].sort((a, b) => a.startTick - b.startTick)) {
    const prev = lastOnString.get(n.string);
    if (prev && n.techniques.some((t) => t.type === "hammer-on" || t.type === "pull-off")) legatoOrigin.add(prev.id);
    lastOnString.set(n.string, n);
  }

  const bars: string[] = [];
  let prevSig = "";
  song.measures.forEach((m, mi) => {
    bars.push(barTex(song, track, m, mi, scale, legatoOrigin, prevSig));
    prevSig = `${m.numerator}/${m.denominator}`;
  });
  return `${lines.join("\n")}\n${bars.join(" |\n")}`;
}

function barTex(
  song: Song,
  track: Track,
  m: Measure,
  mi: number,
  scale: number,
  legatoOrigin: Set<string>,
  prevSig: string,
): string {
  const meta: string[] = [];
  const sig = `${m.numerator}/${m.denominator}`;
  if (sig !== prevSig) meta.push(`\\ts (${m.numerator} ${m.denominator})`);
  const start = m.startTick;
  const end = start + m.durationTicks;
  const full = Math.round((m.numerator * 4 * song.ticksPerQuarterNote) / m.denominator);
  if (m.durationTicks < full && mi === 0) meta.push("\\ac");
  // Tempo changes inside this bar (alphaTex: at the start of the bar).
  if (mi > 0) {
    const t = song.tempoMap.filter((e) => e.tick >= start && e.tick < end).pop();
    if (t) meta.push(`\\tempo ${Math.round(t.bpm)}`);
  }
  if (m.repeatStart) meta.push("\\ro");
  if ((m.repeatCount ?? 0) > 1) meta.push(`\\rc ${m.repeatCount}`);
  if (m.alternateEndings) {
    const endings = [0, 1, 2, 3, 4, 5, 6, 7].filter((k) => m.alternateEndings! & (1 << k)).map((k) => k + 1);
    meta.push(`\\ae (${endings.join(" ")})`);
  }
  for (const d of m.directions ?? []) meta.push(`\\jump ${DIRECTION_TEX[d]}`);

  const length = Math.round(m.durationTicks * scale);
  const notes = track.notes.filter((n) => n.startTick >= start && n.startTick < end);
  // Onsets on a readable grid, inside the bar.
  const byOnset = new Map<number, NoteEvent[]>();
  for (const n of notes) {
    const on = Math.min(length - 60, Math.max(0, snap((n.startTick - start) * scale)));
    const list = byOnset.get(on) ?? [];
    if (!list.some((x) => x.string === n.string)) list.push(n);
    byOnset.set(on, list);
  }
  const onsets = [...byOnset.keys()].sort((a, b) => a - b);
  const beats: string[] = [];
  const rest = (len: number) => {
    for (const p of decompose(len)) beats.push(`r.${p.token.replace(" ", " ")}`);
  };
  let pos = 0;
  onsets.forEach((on, k) => {
    if (on > pos) rest(on - pos);
    const group = byOnset.get(on)!;
    const next = onsets[k + 1] ?? length;
    const longest = Math.max(...group.map((n) => n.durationTicks * scale));
    const soundLen = Math.max(60, Math.min(next - on, snap(longest) || longest));
    const pieces = decompose(soundLen);
    pieces.forEach((p, pi) => {
      const noteTex = group.map((n) => {
        const string = n.string + 1; // alphaTex: 1 = highest string (ours: 0 = highest)
        if (pi > 0) return `-.${string}`; // tie continuation
        const fx = noteEffects(n, legatoOrigin.has(n.id));
        return `${n.fret - track.capo}.${string}${fx.length ? ` {${fx.join(" ")}}` : ""}`;
      });
      const beatFx: string[] = [];
      const [dur, ...durFx] = p.token.split(" ");
      if (durFx.length) beatFx.push(durFx.join(" ").replace(/[{}]/g, ""));
      if (pi === 0) {
        const pick = group[0]!.pickingDirection;
        if (pick) beatFx.push(pick === "down" ? "sd" : "su");
        if (group.some((n) => n.techniques.some((t) => t.type === "tapping"))) beatFx.push("tt");
      }
      const body = noteTex.length === 1 ? noteTex[0]! : `(${noteTex.join(" ")})`;
      beats.push(`${body}.${dur}${beatFx.length ? ` {${beatFx.join(" ")}}` : ""}`);
    });
    const sounded = pieces.reduce((s, p) => s + p.ticks, 0);
    pos = on + sounded;
    if (pos < next) {
      rest(next - pos);
      pos = next;
    }
  });
  if (onsets.length === 0) rest(length);
  else if (pos < length) rest(length - pos);
  if (beats.length === 0) beats.push(`r.1`);
  return `${meta.join(" ")}${meta.length ? " " : ""}${beats.join(" ")}`;
}
