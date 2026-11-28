# Fretscape — Product

Fretscape is a browser-based guitar practice studio. It turns guitar tablature into
a synchronized 3D fretboard animation, audio playback and (later) structured,
measurable practice.

> Inspiration note: the brief referenced neural-fretboard.com. That site could not be
> reached from the build environment (DNS failure), so no features, copy, assets or
> code were reviewed or copied. Fretscape is an original implementation built from
> the written brief only.

## Who it is for

| Player       | Typical need                                  | How Fretscape helps                                    |
| ------------ | --------------------------------------------- | ------------------------------------------------------ |
| Beginner     | "Where on the neck is this note?"             | Notes light up on a realistic neck as they sound        |
| Intermediate | "I can't get this lick up to speed"           | Loop a measure range, slow to 25 %, count-in, metronome |
| Advanced     | "Show me the fingering / technique precisely" | Technique markers, multiple camera perspectives         |

## Core jobs (Phase 1 — the vertical slice)

1. Open the app and get something playable immediately (original demo song).
2. Import a Guitar Pro file (GP3–GP7 via alphaTab) or a saved Fretscape project.
3. Pick a guitar track; mute / solo others.
4. Press play, hear it, and watch each string/fret light up in sync with the tab.
5. Slow it down, loop a hard section, step measure by measure.
6. Save the project locally and reopen it later (IndexedDB, no account).

## Principles

- **Honest features.** Nothing that looks functional unless it is. Planned
  features are visibly labelled with their phase and are non-interactive.
- **One clock.** Audio, fretboard, tab cursor, timeline and metronome all read
  the same Web Audio clock. Drift is a bug.
- **Local first.** All parsing, audio and storage happen in the browser.
- **Original content only.** Demo songs and test fixtures are written for this
  project.

## Phase 1 acceptance criteria

The MVP is done when every item below is demonstrably true (manually and, where
marked 🧪, by automated tests).

1. **Boot:** opening `/` shows the workstation with the original demo song loaded,
   tracks listed, the tab rendered and the 3D neck drawn. 🧪
2. **Import:** a `.gp`/`.gp5`/`.gpx` file (and Fretscape `.json` project) can be
   imported via the toolbar; tracks, tuning, tempo map, measures and notes appear. 🧪
   Unparseable files show a clear error and leave the current song intact.
3. **Track selection:** selecting a track changes the fretboard + tab to that
   track; mute/solo changes what is heard, immediately, while playing.
4. **Playback:** Play starts audio after a user gesture (autoplay-safe), Pause holds
   position, Stop returns to the loop start (or song start). 🧪
5. **Sync:** while playing, the notes lit on the fretboard are exactly the notes
   whose `[start, end)` contains the audio clock's audible time, and the tab cursor is
   at the same tick. Verified by an e2e test reading engine state. 🧪
6. **Speed:** 25 %–200 % playback speed, changeable during playback without a jump
   in position. Pitch is unaffected. 🧪
7. **Seek:** clicking a measure (tab or timeline) and prev/next-measure buttons move
   the playhead to that measure start. 🧪
8. **Loop:** a measure range (shift-click / drag) loops seamlessly with no
   duplicated or dropped notes at the boundary. 🧪
9. **Metronome & count-in:** clicks are scheduled on the same clock, accent on
   beat 1, count-in of one measure before playback starts.
10. **Tempo changes:** songs with tempo changes play and animate correctly. 🧪
11. **Fretboard:** physically correct fret spacing, configurable fret count, capo,
    left-handed, tuning; five view modes (3D, flat 2D, player, instructor, highway).
12. **Persistence:** Save stores the project (song + practice settings) in IndexedDB;
    Open lists saved projects and restores them; Export/Import JSON round-trips. 🧪
13. **Quality gates:** `npm run typecheck`, `npm run lint`, `npm test` and
    `npm run e2e` pass.
