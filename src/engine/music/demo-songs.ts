import { STANDARD_TUNING } from "../fretboard/tuning";
import { compileFretscript } from "./fretscript";
import type { Song } from "./schema";

/**
 * "Etude in A Minor" — an original study written for Fretscape (no third-party material).
 * Covers: open strings, fretted notes, chords, hammer-ons, pull-offs, a legato slide,
 * a shift slide, fingering hints, two tracks and two tempo changes (ritardando).
 */
export function createDemoSong(): Song {
  return compileFretscript({
    id: "demo-etude-a-minor",
    title: "Etude in A Minor",
    artist: "Fretscape (original demo)",
    source: { format: "demo" },
    tempo: [
      { measure: 0, bpm: 96 },
      { measure: 6, bpm: 84 },
      { measure: 7, bpm: 72 },
    ],
    tracks: [
      {
        id: "lead",
        name: "Lead Guitar",
        tuning: STANDARD_TUNING,
        measures: [
          // Am arpeggio
          ":8 5/0^ 4/2@2v 3/2@3^ 2/1@1v 1/0^ 2/1@1v 3/2@3^ 4/2@2v",
          // Fmaj7
          ":8 4/3@3^ 3/2@2v 2/1@1^ 1/0v 1/1@1^ 2/1@1v 3/2@2^ 4/3@3v",
          // C
          ":8 5/3@3^ 4/2@2v 3/0^ 2/1@1v 1/0^ 2/1@1v 3/0^ 4/2@2v",
          // G
          ":8 6/3@2^ 5/2@1v 4/0^ 3/0v 2/0^ 1/3@4v 2/0^ 3/0v",
          // A minor pentatonic lick with hammer-ons and pull-offs
          ":8 3/5@1^ 3/7h@3 2/5@1^ 2/8h@4 :4 1/5@1^ :8 1/8@4^ 1/5p@1",
          // Descending pull-offs into a legato slide 7 → 9 on the G string
          ":8 2/8@4^ 2/5p@1 3/7@3^ 3/5p@1 :4 3/7>@3^ 3/9@3",
          // Shift slide on the D string, then an Am chord (tempo 84)
          ":4 4/7>>@3^ 4/9@3^ :2 [5/0 4/2@2 3/2@3 2/1@1 1/0]",
          // Final Am, let it ring (tempo 72)
          ":1 [5/0 4/2@2 3/2@3 2/1@1 1/0~]",
        ],
      },
      {
        id: "rhythm",
        name: "Rhythm Guitar",
        tuning: STANDARD_TUNING,
        velocity: 0.6,
        measures: [
          ":4 5/0 [4/2 3/2 2/1] 5/0 [4/2 3/2 2/1]",
          ":4 4/3 [3/2 2/1 1/1] 4/3 [3/2 2/1 1/1]",
          ":4 5/3 [4/2 3/0 2/1] 5/3 [4/2 3/0 2/1]",
          ":4 6/3 [5/2 4/0 3/0] 6/3 [4/0 3/0 2/0]",
          ":4 5/0 [4/2 3/2 2/1] 5/0 [4/2 3/2 2/1]",
          ":4 6/3 [5/2 4/0 3/0] 6/3 [4/0 3/0 2/0]",
          ":2 [5/0 4/2 3/2 2/1] r",
          ":1 [6/0 5/0 4/2 3/2 2/1]",
        ],
      },
    ],
  });
}
