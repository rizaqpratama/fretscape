# Fretscape — 3D Guitar Fretboard & Practice Studio

Turn guitar tablature into a synchronized 3D fretboard, audio playback and focused
practice loops, entirely in the browser.

- **3D fretboard**: procedurally built neck with physically correct fret spacing, five views
  (3D, flat 2D, player, instructor, note highway), left-handed, capo, tunings.
- **Audio**: synthesized plucked-string playback (Karplus-Strong), metronome, count-in,
  mute/solo, 25–200 % speed without pitch change.
- **One clock**: audio, fretboard, tab cursor and timeline all read the Web Audio clock.
- **Import**: Guitar Pro 3–7 (via alphaTab, with repeats, endings and D.C./D.S. jumps), MIDI (positions generated
  by the fingering optimizer), ASCII tab (file or paste), MusicXML (experimental) and Fretscape
  `.json` projects. Parsing runs in a Web Worker.
- **Standard notation**: any song engraved as notation (+ tab) with a synced cursor, via alphaTab.
- **Song structure**: repeats, 1st/2nd endings and D.C./D.S./Coda/Fine are followed in playback.
- **Play along with feedback**: listens to your guitar (microphone or interface): tuner, latency
  calibration, and per-note scoring (on time / early / late / wrong / missed) coloured in the tab.
  Single notes only for now; chords are not scored.
- **Techniques on the neck**: slides, hammer-ons/pull-offs, bends, vibrato, harmonics, palm mutes
  and dead notes are animated, with approximate audio.
- **Fingering optimizer**: finger numbers for any tab, re-finger a track in another position,
  double-click a note to see where else to play it, ranked against its neighbours.
- **Practice**: loop any measure range, step measure by measure, save projects locally.
- **Chord library**: every playable voicing of 17 chord types in any key, ranked and fingered,
  with chord charts, inversions, and the selected chord shown on the 3D neck.
- **Scale library**: 12 scales in any key with pentatonic boxes and 3-notes-per-string positions,
  shown on the neck, and turned into practice runs at any tempo with one click.
- **Exercises**: 7 technique exercises (picking, chromatic, spider, string skipping, legato,
  pentatonic runs, sweeps) with automatic tempo progression and a practice log.
- **Video export**: render the fretboard, a scrolling tab strip and the audio to MP4 or WebM in
  16:9, 9:16 or 1:1, 720p/1080p, 30/60 fps, on your device, in sync at any speed.

Status: **Phases 1–4 complete** (Phase 3 for single notes; not yet validated on real guitars). Phase 5 (accounts, sync) only when needed. See [docs/ROADMAP.md](docs/ROADMAP.md).

## Quick start

```bash
npm install          # .npmrc sets legacy-peer-deps (see docs/DECISIONS.md D11)
npm run dev          # http://localhost:3000
```

| Command             | What it does                                              |
| ------------------- | --------------------------------------------------------- |
| `npm run dev`       | Dev server                                                |
| `npm run build`     | Production build                                          |
| `npm run typecheck` | `tsc --noEmit` (strict)                                   |
| `npm run lint`      | ESLint (Next + React Compiler rules)                       |
| `npm test`          | Vitest unit + integration tests                           |
| `npm run e2e`       | Playwright end-to-end tests (builds and serves on :3200)  |
| `npm run check`     | typecheck + lint + unit tests                             |
| `npm run fixtures`  | Regenerate the original Guitar Pro test fixtures          |

## Using it

1. The original demo **"Etude in A Minor"** loads on start. Press <kbd>Space</kbd> to play.
2. **Import** a Guitar Pro file from the toolbar. Pick a track in the sidebar; use **M**/**S** to mute/solo.
3. Click a measure in the tab to jump there; **shift-click** another measure (or drag on the
   timeline) to loop that range. <kbd>L</kbd> toggles the loop.
4. Slow down with the **Speed** slider. Turn on the metronome (<kbd>M</kbd>) or a count-in.
5. **Fingering** (sidebar): *Add finger numbers* keeps the tab and picks fingers; *Re-finger
   positions…* offers the same notes elsewhere on the neck (undoable). Double-click a tab note
   for its alternatives. Switch marker labels to *Finger* in Settings to see them on the neck.
6. **Chords** (lower panel tab, or *Chord library* in the sidebar): pick a root and quality, filter
   by inversion, click a chart to see it on the neck and hear it. <kbd>Space</kbd> strums it.
7. **Scales**: pick a key, scale and position; *Practice in player* loads an up-and-down run
   with metronome and count-in. The banner takes you back to your song.
8. **Exercises**: choose a technique, difficulty, fret, strings and a start → target tempo;
   *Start practice* builds the whole progression as one song. Sessions appear in the practice
   log with time played and the highest tempo you reached.
9. **Save** stores the project in this browser (IndexedDB). **Open** lists saved projects.
   The download button exports a `.fretscape.json` file you can import elsewhere.
10. **Export video** (toolbar): choose format, resolution, frame rate, file type, range (whole song
    or the loop), speed, camera, background, title, tab overlay and branding; scrub the preview,
    then export. Rendering happens in your browser; nothing is uploaded. Chromium has no AAC
    encoder, so its MP4s carry Opus audio (the dialog says so); Safari uses AAC.

Keyboard: <kbd>Space</kbd> play/pause · <kbd>←</kbd>/<kbd>→</kbd> previous/next measure ·
<kbd>Home</kbd> stop · <kbd>L</kbd> loop · <kbd>M</kbd> metronome.

## Documentation

- [docs/PRODUCT.md](docs/PRODUCT.md): audience, principles, **Phase 1 acceptance criteria**
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): layers, song model, timing model, rendering
- [docs/DECISIONS.md](docs/DECISIONS.md): decision log with trade-offs
- [docs/ROADMAP.md](docs/ROADMAP.md): phases 1–5 and known limits

## Tech

Next.js 16 (App Router, client-only studio) · React 19 · TypeScript strict · Tailwind CSS 4 ·
shadcn-style components on Radix · Three.js + React Three Fiber + Drei · alphaTab (parsing) ·
Web Audio API · Zustand · Zod · IndexedDB (idb) · Vitest · Playwright.

## Licensing notes

- All demo songs and test fixtures are original works written for this project.
- alphaTab is MPL-2.0 (used unmodified as a dependency); other dependencies are MIT/ISC.
- No third-party samples, models or fonts are bundled.
