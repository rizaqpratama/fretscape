import { lowerBound, type TimelineNote } from "./timeline";

export interface NoteWindow {
  /** Notes sounding at `time`: start <= time < end. */
  active: TimelineNote[];
  /** Notes starting in (time, time + lookahead]. */
  upcoming: TimelineNote[];
}

/** Fast "what is sounding now / next" queries over one track's sorted notes. */
export class NoteIndex {
  private readonly maxDuration: number;

  constructor(private readonly notes: readonly TimelineNote[]) {
    let max = 0;
    for (const n of notes) max = Math.max(max, n.end - n.start);
    this.maxDuration = max;
  }

  query(time: number, lookahead: number, out?: NoteWindow): NoteWindow {
    const result = out ?? { active: [], upcoming: [] };
    result.active.length = 0;
    result.upcoming.length = 0;
    const first = lowerBound(this.notes, time - this.maxDuration, (n) => n.start);
    for (let i = first; i < this.notes.length; i++) {
      const n = this.notes[i]!;
      if (n.start > time + lookahead) break;
      if (n.start <= time) {
        if (time < n.end) result.active.push(n);
      } else {
        result.upcoming.push(n);
      }
    }
    return result;
  }
}
