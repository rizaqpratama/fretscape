@AGENTS.md

# Fretscape: notes for coding agents

Read `docs/ARCHITECTURE.md` and `docs/DECISIONS.md` before changing engine code.

## Ground rules
- **One clock.** Never add `setInterval`/`Date.now()`-based musical timing or a second transport.
  Everything time-related goes through `Transport` (`src/engine/playback/transport.ts`) via
  `PlaybackController`; visuals use `controller.visualPosition()`.
- **Engine is pure TS.** `src/engine/**` must not import React, Three.js, alphaTab or the DOM
  (only `engine/audio/web-audio-engine.ts` touches Web Audio). Keep new domain logic there, with tests.
- **Song model invariants** (`src/engine/music/schema.ts`): string index 0 = highest string;
  `fret` is physical (capo included); `midiNote === tuning[string] + fret` (except harmonics);
  ties are merged at import.
- **Fingering never moves locked notes** (explicit tab in fingers-only mode; hammer-on/pull-off/slide
  notes always). Keep `src/parsers/midi/smf.ts` free of path aliases and parameter properties:
  `scripts/make-fixtures.mjs` imports it with Node type stripping. Parsing runs in
  `workers/import.worker.ts`; import alphaTab from `@coderline/alphatab/core` only.
- **Written vs performed time.** `Song` is written music; `Timeline` is performed (repeats
  expanded). Anything time-based uses performance ticks/seconds; the tab converts with
  `toWrittenTick`; bar numbers shown to users and stored loops are written bars.
- **alphaTab's attribution** ("♪ alphaTab.net" on rendered scores) must never be hidden, covered
  or cropped (licence terms; see DECISIONS D31). Fonts are copied by `npm run assets`.
- **Microphone analysis** runs on the playback AudioContext (same clock) and in
  `workers/analysis.worker.ts`, never on the main or audio thread. Scoring is single-note only:
  never present chords, strings or picking direction as judged (see DECISIONS D32–D36).
- **Video export is offline and deterministic** (DECISIONS D37–D40): frames come from the frame
  index (`songTimeAt(i / fps)`), never the wall clock; audio is scheduled by the real `Transport`
  via `scheduleExportAudio` on an `OfflineAudioContext`. Probe codecs (`probeCapabilities`); never
  assume AAC/H.264. LiveLayer reads an injected `FrameSource` during export.
- **Parsers only produce `Song`s.** Nothing downstream may depend on alphaTab types.
- **Per-frame work is imperative.** `useFrame`/`requestAnimationFrame` mutate refs and Three.js
  objects; do not set React state per frame. Hold mutable scene objects in refs (React Compiler lint).
- **Honest UI.** No control may look functional unless it is. Planned features are disabled and
  labelled with their phase. Technique support levels live in `engine/techniques/registry.ts`.
- **Original content only** for demos and fixtures. Regenerate GP fixtures with `npm run fixtures`.

## Workflow
- After each change: `npm run check` (typecheck + lint + unit tests). Before finishing UI work:
  `npm run e2e`. Fix lint instead of disabling rules.
- `.npmrc` has `legacy-peer-deps=true` (npm arborist bug with vitest 4).
- This Next.js version differs from older ones; read `node_modules/next/dist/docs/` first.
- e2e tests read the read-only `window.__fretscape` handle (see `components/workspace/workspace.tsx`).
- Record notable decisions in `docs/DECISIONS.md` and update `docs/ROADMAP.md`.

## Layout
`src/engine` (music, fretboard, playback, audio, techniques, fingering, theory, exercises, pitch-detection, feedback) · `src/parsers` · `src/storage` ·
`src/exporters` (alphaTex for notation) · `src/stores` (Zustand + controller singleton) · `src/features/player` · `src/components`
(ui, workspace, fretboard, tablature, notation, transport, explorer, listen) · `src/tests` (unit + fixtures) · `e2e/`.
