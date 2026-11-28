# Roadmap

Status legend: ✅ done · 🚧 in progress · ⏳ planned

## Phase 1 — Core MVP (vertical slice)
Acceptance criteria: see [PRODUCT.md](./PRODUCT.md#phase-1-acceptance-criteria).

- ✅ App shell (toolbar, sidebar, 3D workspace, tab panel, timeline, transport)
- ✅ Procedural 3D fretboard, 5 view modes, capo, left-handed, fret count
- ✅ Music theory + fretboard mapping utilities
- ✅ Normalized song model (Zod) + `fretscript` authoring DSL
- ✅ Original demo song (two tracks, tempo change, slides, hammer-ons/pull-offs, chords)
- ✅ Guitar Pro import (alphaTab), Fretscape JSON import/export
- ✅ Web Audio playback (Karplus-Strong), metronome, count-in, mute/solo, volume
- ✅ Single-clock transport: speed 25–200 %, seek, measure & region looping
- ✅ Synchronized fretboard + SVG tab + timeline
- ✅ IndexedDB persistence (save / open / delete)

Known Phase 1 limits (documented, honest):
- Repeats play through once (D8). No standard notation (D4).
- Bends/vibrato/harmonics/palm-mute/dead notes: tab labels, approximate or no audio (D12).
- MusicXML import is available through alphaTab but marked experimental.

## Phase 2 — Practice Studio
- ⏳ Scale explorer (major, minors, pentatonics, blues, modes; positions; intervals)
- ⏳ Chord explorer (triads, 7ths, sus, power, barre shapes, inversions)
- ⏳ Exercise generator → emits normal `Song`s (alternate picking, string skipping,
  chromatic, pentatonic runs, legato, finger independence, sweeps)
- ⏳ Fingering optimizer (DP / shortest path over candidate positions) + MIDI import
- ⏳ Technique visualization for more techniques (bends, vibrato, harmonics)
- ⏳ Progressive BPM training, practice sessions
- ⏳ Repeat expansion; parser in a Web Worker; ASCII tab import

## Phase 3 — Intelligent Guitar Trainer
- ⏳ Audio input (AudioWorklet), YIN/MPM pitch detection, onset detection
- ⏳ Latency calibration, timing + accuracy scoring (monophonic first), history

## Phase 4 — Content Creation
- ⏳ Video export (WebCodecs + muxing, MediaRecorder fallback), 16:9 / 9:16 / 1:1,
  720p/1080p, 30/60 fps, themes, overlays, branding

## Phase 5 — SaaS readiness (only when needed)
- ⏳ Auth, cloud sync, profiles, sharing, public exercise library, subscriptions
