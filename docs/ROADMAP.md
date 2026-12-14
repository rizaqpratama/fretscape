# Roadmap

Status legend: ✅ done · 🚧 in progress · ⏳ planned

## Phase 1 — Core MVP (vertical slice) ✅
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

## Phase 2 — Practice Studio ✅
- ✅ Fingering optimizer: DP over voicing × hand position, finger numbers, locked tab,
  familiar open-chord shapes, preference sliders, per-note alternatives ranked by full-path
  cost, whole-track alternatives by position; UI with undo (D13–D18)
- ✅ MIDI import (own SMF parser; positions + fingers from the optimizer) (D15)
- ✅ Chord explorer: 17 qualities × 12 roots, every playable voicing fingered and named, inversion
  filter, chord charts, shown on the 3D neck, strum preview (D19–D20)
- ✅ Scale explorer: 12 scales, degree-correct spelling, pentatonic boxes and 3-notes-per-string
  positions with fingers, whole-neck view, neck map (D21)
- ✅ Exercise generator: 7 techniques × 3 levels as ordinary songs (D22, D24)
- ✅ Progressive BPM training (tempo rounds in the tempo map) (D23)
- ✅ Practice session management: practice log with time played, highest tempo, "continue
  from" (IndexedDB v2) (D25)
- ✅ Technique visualization: bends, vibrato, harmonics, palm mute, dead notes on the neck, with
  approximate audio (D27)
- ✅ Repeats and alternate endings: performance timeline, tab repeat signs (D26)
- ✅ ASCII tab import (file or paste), timing estimated from spacing (D28)
- ✅ Parsing in a Web Worker with main-thread fallback (D29)
- ✅ D.C. / D.S. / Coda / Fine jumps (D30)
- ✅ Standard notation view (alphaTab engraving of any song, synced cursor, click to seek) (D31)

Known limits (documented, honest):
- MusicXML import is experimental; nested repeats are not supported (D26).
- Notation uses one voice per bar (D31).
- Technique audio is approximate (synthesized string, no amp/effects).

## Phase 3 — Intelligent Guitar Trainer ✅
- ✅ Audio input: microphone / interface via AudioWorklet on the playback clock, analysis in a
  worker (D32)
- ✅ YIN pitch detection, onset detection (attacks and legato), tuner (D33)
- ✅ Latency calibration (clicks + median delay) (D35)
- ✅ Timing + accuracy scoring for single notes: correct / early / late / wrong / missed / extra,
  timing tendency and consistency, tab colouring, takes (D34)
- ✅ Polyphonic (chord) scoring: FFT harmonic-salience detection + pitch-class matching behind
  `FeedbackEngine` (D42)
- ✅ Practice history: scores in the practice log ("best score") (D34)
- 🚧 Validate thresholds with real guitars, microphones and interfaces (D36): one setup checked
  (Maono PS22 Lite, ~43 ms latency); more interfaces, microphones and guitars to go
- ⏳ String / picking-direction detection; a learned model behind the `FeedbackEngine` interface

## Phase 4 — Content Creation ✅
- ✅ Video export: offline, frame-by-frame WebCodecs encoding muxed with mediabunny; picture and
  audio from one timeline, in sync by construction at any speed (D37, D38)
- ✅ 16:9 / 9:16 / 1:1, 720p / 1080p, 30 / 60 fps; codecs chosen by probing this browser (MP4
  H.264 + AAC or Opus, WebM VP9 + Opus), never assumed (D39)
- ✅ Real-time MediaRecorder fallback for browsers without WebCodecs (D39)
- ✅ Content: background presets, solid colour or your own image, title and subtitle, scrolling
  tab overlay, optional "Made with Fretscape", speed, whole song or the loop, camera angle,
  frame fitted to the frets played, optional metronome (D40)
- ✅ Live preview with a scrubber, progress, cancel, download
- ⏳ Streaming to disk for very long, high-resolution exports (today the file is built in memory)
- ⏳ Notation overlay in video (alphaTab rendering per frame; attribution must stay visible, D31)
- ⏳ Background music / voice-over track, multiple tracks on screen, custom fonts

## Guitar models (between phases)
- ✅ S-style double-cutaway body (default): sunburst / black / cream / red / seafoam / metallic
  midnight, white / black / mint pickguard, three single coils, in-line headstock (D41)
- ✅ T-style single-cutaway body (procedural, generic shape, two single coils)
- ✅ Carved single-cut body (procedural, generic shape, 24 frets, dual humbuckers, 3+3 headstock)
- ✅ Acoustic dreadnought body (procedural, 14-fret-to-body, soundhole + rosette, rosewood bridge)
- ✅ Maple fingerboard option (with dark dot inlays) and 24-fret neck option
- ⏳ Wood-grain textures

## Phase 5 — SaaS readiness (only when needed)
- ⏳ Auth, cloud sync, profiles, sharing, public exercise library, subscriptions

## Backlog (ideas beyond the brief)
- Scales: CAGED positions for 7-note scales, sequences (thirds, groups of 3/4)
- Chords: drop-2/3 and rootless jazz voicings, triad-only view, add voicings to a practice list
- Nested repeats; multi-voice notation
