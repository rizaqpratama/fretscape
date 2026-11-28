import type { NoteEvent, Song, Track } from "../music/schema";
import { TempoMap } from "../music/tempo-map";
import { optimizeFingering, suggestFingerings } from "./optimizer";
import type { FingeredNote, FingeringAlternative, FingeringEvent, FingeringPreferences, FingeringResult } from "./types";

export type FingeringMode =
  /** Keep every string/fret from the tab; only choose fretting fingers. */
  | "fingers-only"
  /** Choose new strings/frets (and fingers). Notes joined by hammer-ons, pull-offs or slides stay put. */
  | "reposition";

export interface TrackFingeringReport {
  track: Track;
  changedPositions: number;
  fingered: number;
  /** Notes that could not be placed and were removed. */
  dropped: number;
  result: FingeringResult;
  /** Note ids per event, aligned with result.events. */
  eventNoteIds: string[][];
}

/** Group a track's notes into simultaneous events (same start tick). */
export function trackToEvents(
  song: Song,
  track: Track,
  mode: FingeringMode,
): { events: FingeringEvent[]; ids: string[][] } {
  const tm = new TempoMap(song.tempoMap, song.ticksPerQuarterNote);
  const legato = legatoNoteIds(track);
  const groups = new Map<number, NoteEvent[]>();
  for (const n of track.notes) {
    const g = groups.get(n.startTick) ?? [];
    g.push(n);
    groups.set(n.startTick, g);
  }
  const events: FingeringEvent[] = [];
  const ids: string[][] = [];
  for (const tick of [...groups.keys()].sort((a, b) => a - b)) {
    const notes = groups.get(tick)!;
    events.push({
      time: tm.tickToSeconds(tick),
      end: Math.max(...notes.map((n) => tm.tickToSeconds(n.startTick + n.durationTicks))),
      notes: notes.map((n) => ({
        midi: n.midiNote,
        ...(mode === "fingers-only" || legato.has(n.id) ? { locked: { string: n.string, fret: n.fret } } : {}),
      })),
    });
    ids.push(notes.map((n) => n.id));
  }
  return { events, ids };
}

/** Notes connected by hammer-ons, pull-offs or slides must stay on their string. */
function legatoNoteIds(track: Track): Set<string> {
  const out = new Set<string>();
  const lastOnString = new Map<number, NoteEvent>();
  for (const n of [...track.notes].sort((a, b) => a.startTick - b.startTick)) {
    const prev = lastOnString.get(n.string);
    const isDest = n.techniques.some((t) => t.type === "hammer-on" || t.type === "pull-off");
    const prevSlides = prev?.techniques.some((t) => t.type === "slide" && t.toFret !== undefined);
    if (isDest || prevSlides) {
      out.add(n.id);
      if (prev) out.add(prev.id);
    }
    if (n.techniques.some((t) => t.type === "slide")) out.add(n.id);
    lastOnString.set(n.string, n);
  }
  return out;
}

export function applyFingering(
  song: Song,
  trackId: string,
  mode: FingeringMode,
  prefs: Partial<FingeringPreferences> = {},
  precomputed?: FingeringResult,
): TrackFingeringReport {
  const track = song.tracks.find((t) => t.id === trackId);
  if (!track) throw new Error(`Track ${trackId} not found`);
  const { events, ids } = trackToEvents(song, track, mode);
  const inst = { tuning: track.tuning, fretCount: track.fretCount, capo: track.capo };
  const result = precomputed ?? optimizeFingering(events, inst, prefs);

  const byId = new Map(track.notes.map((n) => [n.id, n]));
  const updated = new Map<string, NoteEvent>();
  let changed = 0;
  let fingered = 0;
  result.events.forEach((ev, i) => {
    const pending = ids[i]!.map((id) => byId.get(id)!);
    for (const fn of ev.notes) {
      // Match output notes to input notes by pitch (dropped notes leave gaps).
      const k = pending.findIndex((n) => n && n.midiNote === fn.midi);
      if (k < 0) continue;
      const orig = pending[k]!;
      pending.splice(k, 1);
      if (orig.string !== fn.string || orig.fret !== fn.fret) changed++;
      if (fn.finger !== undefined) fingered++;
      // Copy techniques: slide targets are rewritten below and must not touch the original song.
      const next: NoteEvent = {
        ...orig,
        string: fn.string,
        fret: fn.fret,
        techniques: orig.techniques.map((t) => ({ ...t })),
      };
      if (fn.finger !== undefined) next.finger = fn.finger;
      else delete next.finger;
      updated.set(orig.id, next);
    }
  });
  const notes = track.notes.filter((n) => updated.has(n.id)).map((n) => updated.get(n.id)!);
  // Slide targets follow their destination notes.
  fixSlideTargets(notes);
  return {
    track: { ...track, notes },
    changedPositions: changed,
    fingered,
    dropped: track.notes.length - notes.length,
    result,
    eventNoteIds: ids,
  };
}

function fixSlideTargets(notes: NoteEvent[]): void {
  const sorted = [...notes].sort((a, b) => a.startTick - b.startTick);
  for (let i = 0; i < sorted.length; i++) {
    const n = sorted[i]!;
    const slide = n.techniques.find((t) => t.type === "slide");
    if (!slide || slide.type !== "slide" || slide.toFret === undefined) continue;
    const next = sorted.slice(i + 1).find((m) => m.string === n.string);
    if (next) slide.toFret = next.fret;
  }
}

/** Whole-track alternatives (different positions) for the reposition mode. */
export function suggestTrackFingerings(song: Song, trackId: string, prefs: Partial<FingeringPreferences> = {}, count = 3) {
  const track = song.tracks.find((t) => t.id === trackId);
  if (!track) throw new Error(`Track ${trackId} not found`);
  const { events } = trackToEvents(song, track, "reposition");
  return suggestFingerings(events, { tuning: track.tuning, fretCount: track.fretCount, capo: track.capo }, prefs, count);
}

export interface EventAlternatives {
  noteIds: string[];
  alternatives: FingeringAlternative[];
  /** Why no alternatives are offered (e.g. the note is part of a hammer-on). */
  reason?: string;
}

/**
 * Alternatives for the event (note or chord) containing `noteId`, with every other note in
 * the track held where it is, so the ranking reflects the real neighbouring notes.
 */
export function eventAlternatives(
  song: Song,
  trackId: string,
  noteId: string,
  limit = 6,
  prefs: Partial<FingeringPreferences> = {},
): EventAlternatives {
  const track = song.tracks.find((t) => t.id === trackId);
  const note = track?.notes.find((n) => n.id === noteId);
  if (!track || !note) return { noteIds: [], alternatives: [], reason: "Note not found." };
  const { events, ids } = trackToEvents(song, track, "fingers-only");
  const index = ids.findIndex((group) => group.includes(noteId));
  const groupIds = ids[index]!;
  const legato = legatoNoteIds(track);
  if (groupIds.some((id) => legato.has(id))) {
    return {
      noteIds: groupIds,
      alternatives: [],
      reason: "This note is part of a hammer-on, pull-off or slide, so it has to stay on its string.",
    };
  }
  events[index] = { ...events[index]!, notes: events[index]!.notes.map((n) => ({ midi: n.midi })) };
  const result = optimizeFingering(events, { tuning: track.tuning, fretCount: track.fretCount, capo: track.capo }, prefs);
  return { noteIds: groupIds, alternatives: result.alternatives(index, limit) };
}

/** Put one event's notes at new positions (matched by pitch). Returns a new track. */
export function setEventPositions(track: Track, noteIds: readonly string[], notes: readonly FingeredNote[]): Track {
  const pool = [...notes];
  const ids = new Set(noteIds);
  return {
    ...track,
    notes: track.notes.map((n) => {
      if (!ids.has(n.id)) return n;
      const k = pool.findIndex((p) => p.midi === n.midiNote);
      if (k < 0) return n;
      const p = pool.splice(k, 1)[0]!;
      const next: NoteEvent = { ...n, string: p.string, fret: p.fret };
      if (p.finger !== undefined) next.finger = p.finger;
      else delete next.finger;
      return next;
    }),
  };
}
