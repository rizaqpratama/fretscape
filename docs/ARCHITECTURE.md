# Architecture

## Layers

```
┌─────────────────────────────── UI (React, Next.js App Router, client-only) ──────────┐
│ components/workspace  toolbar · sidebar · transport · dialogs                         │
│ components/fretboard  R3F scene (procedural neck, markers, strings, cameras)          │
│ components/tablature  SVG tab + imperatively-updated cursor                           │
├──────────────────────────────── State (Zustand) ─────────────────────────────────────┤
│ stores/project-store   song, track selection, practice settings, view settings        │
│ stores/player          bridges store → PlaybackController (one instance)              │
├──────────────────────────────── Engine (pure TypeScript, no React) ──────────────────┤
│ engine/music       schema (Zod), pitch, tempo map, measures, fretscript DSL           │
│ engine/fretboard   fret geometry, tuning, string/fret ↔ pitch mapping                 │
│ engine/playback    compile timeline · Transport (clock + scheduler) · NoteIndex       │
│ engine/audio       AudioEngine interface · WebAudioGuitarEngine (Karplus-Strong)      │
│ engine/techniques  technique registry (musical/visual/audio/education metadata)      │
│ engine/fingering   voicings · DP optimizer · track application · alternatives          │
│ engine/theory      chords & voicing finder · scales, spelling & position patterns     │
│ engine/pitch-detection  YIN · FFT polyphonic detector · note tracker (attacks, legato) │
│ engine/feedback    monophonic & polyphonic matching, summaries, latency estimation     │
│ engine/exercises   scale runs + technique exercises (tempo rounds) as ordinary Songs │
├──────────────────────────────── I/O ─────────────────────────────────────────────────┤
│ parsers/guitar-pro   alphaTab Score → normalized Song                                 │
│ parsers/midi         own SMF reader/writer → fingering optimizer → Song               │
│ parsers/json         Fretscape project files (Zod-validated, versioned)              │
│ exporters/alphatex   Song → alphaTex (rhythm engraving) for the Notation view        │
│ storage/             IndexedDB (idb) project repository                               │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

Rules:

- `engine/*` never imports React, Three.js, alphaTab or the DOM (the Web Audio engine
  is the one exception, isolated in `engine/audio/web-audio-engine.ts`).
- Parsers produce a `Song`; nothing downstream knows which format it came from.
- Rendering reads time; it never advances time.

## Normalized song model (`engine/music/schema.ts`)

Zod schemas are the source of truth; TypeScript types are inferred from them.

- `Song` — `ticksPerQuarterNote`, `tempoMap[]`, `timeSignatures[]`, `measures[]`,
  `tracks[]`, `source`, `schemaVersion`.
- `Track` — `tuning` (MIDI numbers, **index 0 = highest-pitched string**, i.e. the top
  line of tab), `capo`, `fretCount`, `instrument`, `notes[]`.
- `NoteEvent` — `string` (index into `tuning`), `fret` (**physical fret from the nut**;
  capo already included), `midiNote`, `startTick`, `durationTicks`, `velocity`,
  `techniques[]`, optional `finger`, `pickingDirection`, `tuplet`, `grace`.
  Invariant: `midiNote === tuning[string] + fret` for non-harmonic notes.
- Ties are merged at import time into one longer note.
- `Measure` keeps `repeatStart` / `repeatCount` so repeat expansion can be added
  without re-importing; Phase 1 plays repeats through once (importer warns).

## Time

```
tick ──TempoMap──▶ songSeconds ──÷ speed──▶ audioSeconds (AudioContext.currentTime)
```

- `TempoMap` converts tick ↔ song seconds piecewise across tempo events (O(log n)).
- `compileTimeline(song)` produces per-track `TimelineNote`s in song seconds, with
  per-string monophony (a new note on a string ends the previous one) and audio hints
  for legato slides / hammer-ons / pull-offs.
- `Transport` owns **the** playhead. Its only notion of "now" is `clock.now()`, which in
  the app is `AudioContext.currentTime`. Position while playing:

  ```
  raw  = anchorSong + (now − anchorAudio) × speed
  pos  = raw < loopEnd ? raw : loopStart + (raw − loopEnd) mod (loopEnd − loopStart)
  ```

  Speed changes, seeks and loop edits re-anchor; audio scheduled ahead is cancelled
  and rescheduled, so position never jumps.
- **Scheduling** uses the "two clocks" pattern: a coarse timer (Web Worker interval,
  25 ms; immune to most background-tab throttling) calls `transport.pump()`, which
  schedules every note / click whose start falls in `[scheduledUntil, now + 120 ms)` at
  its exact audio time. Loop wrap splits the window into contiguous song intervals, so
  boundary notes are scheduled exactly once.
- **Count-in** is just negative raw time before the start position; clicks are emitted
  from the same scheduler.
- **Visual time** = `currentTime − outputLatency`, so what you see matches what you hear.

## Rendering

- The fretboard scene is procedural (no model files). Fret `n` sits at
  `scaleLength × (1 − 2^(−n/12))`; strings taper linearly from nut to bridge spacing.
- Per frame, `useFrame` asks the `NoteIndex` for active + upcoming notes of the selected
  track and updates a fixed pool of marker objects. No React re-render per frame.
- Strings are cylinders with a vertex-shader standing wave between the fretted point
  and the bridge, excited on note start and decaying exponentially.
- Labels are canvas-generated sprite textures (no runtime font downloads).
- Guitar bodies are data in `engine/fretboard/body-styles.ts` (inches from the bridge saddle,
  `toScene` maps into the scene) rendered by `components/fretboard/s-style.tsx`; `Neck` takes
  `style`/`finish`/`pickguard` from the view settings. A procedural `RoomEnvironment` provides
  reflections (D41).
- The tab is SVG laid out once per song/track/width; the cursor and active-note
  highlighting are updated imperatively from `requestAnimationFrame`.

## Audio

`AudioEngine` (interface) — `resume`, `now`, `outputLatency`, `prepare(pitches)`,
`scheduleNote`, `scheduleClick`, `cancelFrom`, `releaseAll`, `setTrackGain`,
`setMasterVolume`. The Phase 1 implementation synthesizes plucked-string tones with
Karplus-Strong into cached `AudioBuffer`s (one per pitch), plays each note as its own
`AudioBufferSourceNode` (so future notes can be cancelled precisely), glides
`playbackRate` for slides, and plays metronome clicks with short oscillator bursts.
alphaTab's synth or a sample-based engine can be dropped in behind the same interface.

## Fingering (`engine/fingering`)

```
track notes ─group by onset─▶ FingeringEvent[] ─enumerateVoicings─▶ voicings (distinct strings,
fits a hand span) ─handStates─▶ (voicing, index-finger fret, fingers, static cost)
─forward DP─▶ optimum   ─backward DP─▶ best full-path cost through every state ─▶ alternatives
```

- Static cost: stretches, finger effort (pinky > ring > middle > index), barres, position height,
  open-string preference, optional anchor position.
- Transition cost: hand shift (base + per fret, halved across rests), string jumps in single-note
  lines, re-fingering a repeated pitch, cutting off a string that is still ringing.
- Locked notes (explicit tab, or legato-connected notes in reposition mode) have one position;
  the optimizer only chooses their fingers.
- Familiar open-chord shapes (`chord-shapes.ts`) override fingers and lower the landing cost.
- UI sliders map to weights in `features/fingering/preferences.ts`.
- See DECISIONS D13–D18 for trade-offs.

## Video export (`engine/export`, `features/export`, `components/export`)

```
ExportDialog ──settings──▶ runExport
   │                         ├─ renderExportAudio: OfflineAudioContext + WebAudioGuitarEngine({context})
   │                         │     └─ scheduleExportAudio: the app's Transport, clock held at τ = leadIn,
   │                         │        lookahead = whole range → every note scheduled up front
   │                         └─ for frame i: τ = i / fps
   │                               ExportFrameSource.set({ songTime: songTimeAt(τ), clock: τ, … })
   │                               ExportStage.render(τ)   (R3F, frameloop="never", LiveLayer source=…)
   │                               drawFrame(2D): background, title, 3D stage, tab strip, branding
   │                               CanvasSource.add(τ, 1/fps)  + AudioBufferSource.add(1 s chunks)
   └─ mediabunny Output (Mp4OutputFormat | WebMOutputFormat) → BufferTarget → Blob → download
```

- **Time.** Output time τ is the only clock: frame *i* is at `i / fps` (exact, no accumulation);
  `songTimeAt(τ) = rangeStart + (τ − leadIn) × speed`. Audio uses the same mapping because the
  real Transport schedules it against a clock frozen at `leadIn`. Nothing reads wall-clock time,
  so an export is a pure function of (song, settings) and renders as fast as the device can.
- **LiveLayer** takes an optional `FrameSource`; without one it reads the playback controller as
  before. The export stage is a second R3F root (portalled to `<body>`, invisible, exactly the
  size of the stage band) with a transparent clear colour so the background shows through.
- **Pure parts** (`engine/export`): formats and layout bands, timing, codec preference, tab-strip
  maths, camera framing (`exportCamera`, vertical video turns the neck so the nut is on top),
  `fitFrets`, and `scheduleExportAudio`. All unit-tested.
- **Fallback.** Without WebCodecs, `recordWithMediaRecorder` plays the offline-rendered audio
  through a `MediaStreamAudioDestinationNode` and draws frames from *that* context's clock while
  `MediaRecorder` captures canvas + audio (real time, WebM).

## Persistence

`storage/db.ts` opens the versioned database (v1 projects, v2 practice log).
`storage/project-repository.ts` stores `Project { id, name, song, settings, updatedAt }`
in IndexedDB. Everything read back is validated with Zod; `schemaVersion` allows
migrations. JSON export/import uses the same schema.

## Testing

- Vitest unit tests for all engine modules (theory, geometry, mapping, tempo map,
  measures, transport scheduling/looping, parsers, persistence with fake-indexeddb).
- The Guitar Pro fixture is generated from original alphaTex by alphaTab's GP7 exporter
  (`scripts/make-fixtures.mjs`), so it is original and reproducible.
- Playwright e2e drives the real app; the app exposes a read-only `window.__fretscape`
  debug handle (position, active notes) so sync can be asserted without pixel diffing.
