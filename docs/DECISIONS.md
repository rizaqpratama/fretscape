# Decision log

Short ADR-style entries. Newest last. "Trade-off" states what we give up.

## D1 — Client-only Next.js app
The whole studio is a single client component rendered with `next/dynamic({ ssr: false })`.
Web Audio, WebGL and IndexedDB are browser-only; there is no backend in Phase 1.
**Trade-off:** no SSR content for the workstation (irrelevant for an app shell).

## D2 — Raw Web Audio instead of Tone.js for Phase 1
Tone.js was evaluated. Its `Transport` would be a second clock competing with ours, and
cancelling already-scheduled future notes on seek/speed change is awkward with its
instruments. We need exactly one authoritative clock (`AudioContext.currentTime`) and
per-note cancellable voices, which raw `AudioBufferSourceNode`s give us directly.
Tone.js is not installed. It can return later as an alternative `AudioEngine`
implementation (e.g. for effects), driven by our Transport, not its own.
**Trade-off:** we write our own small synth/scheduler (~300 LOC, fully unit-tested).

## D3 — Karplus-Strong synthesized guitar tone
No sample library is bundled (licensing + download size). Each pitch is rendered once
into an `AudioBuffer` with Karplus-Strong (fractional delay for tuning accuracy).
**Trade-off:** sounds like a clean plucked string, not a specific recorded guitar.

## D4 — alphaTab for parsing; our own SVG tab renderer
alphaTab parses GP3/4/5/GPX/GP7 (and MusicXML) reliably and runs headless. Its renderer
comes with its own player/cursor and layout engine; keeping it in sync with an external
clock and mapping its layout back to our note IDs is heavier than drawing tab from our
normalized model. Our renderer is proportional-time tab (fret numbers placed by tick),
which makes cursor sync trivial and exact.
**Trade-off:** no standard notation and no rhythm stems in Phase 1. Revisit if users
need notation: alphaTab rendering can be added as an optional "score view".

## D5 — alphaTab parsing on the main thread (for now)
alphaTab's main bundle auto-detects worker environments for its own render worker, so
running it inside our worker needs care. Typical GP files parse in < 100 ms. The parser
is loaded via dynamic `import()` so it is not in the initial bundle.
**Trade-off:** very large files may block the UI briefly. Move to a worker using the
`@coderline/alphatab/core` entry in Phase 2.

## D6 — Physical frets in the model
`NoteEvent.fret` is the fret from the nut (capo included). alphaTab/Guitar Pro store frets
relative to the capo; the importer adds the capo. Tab display subtracts it again.
**Trade-off:** one conversion at import/display; in exchange, fretboard and pitch math
never need to know about the capo.

## D7 — String index 0 = highest-pitched string
Matches tab (top line = high e) and alphaTex. alphaTab internally uses 1 = lowest; the
importer converts.

## D8 — Repeats are not expanded in Phase 1
Repeat markers are preserved in `Measure`, but playback is linear. The importer reports a
warning when a file contains repeats. Expansion belongs in `compileTimeline` later.

## D9 — Hand-written shadcn-style components
The shadcn CLI registry (ui.shadcn.com) is not reachable from the build environment, so
`components/ui/*` are written by hand following shadcn conventions (Radix primitives via
`radix-ui`, `cva`, `cn`). They can be replaced 1:1 by CLI-generated versions later.

## D10 — Scheduler wake-up via Worker timer
The scheduler is woken by a Blob-URL Web Worker `setInterval(25ms)` (falls back to a
main-thread interval). Precision comes from scheduling at exact audio times, not from
the timer. Worker timers keep firing in background tabs, where main-thread timers are
throttled to ≥1 s.

## D11 — npm `legacy-peer-deps=true`
npm 10's arborist crashes (`edgesOut` of null) resolving vitest 4's optional peers.
`.npmrc` sets `legacy-peer-deps=true`; all peers we use are explicit dependencies.

## D12 — Technique honesty
Every technique has a registry entry with `visual` and `audio` support levels
(`implemented` | `approximate` | `label` | `none`). Phase 1 animates fretted notes, open
strings, chords, slides, hammer-ons and pull-offs; others (bends, vibrato, harmonics,
palm mute, dead notes) are imported and shown as tab labels only, and the UI says so.

## D13 — Fingering model: (voicing × hand position) with forward/backward DP
State = how an event's pitches map to strings **and** where the index finger sits (fingers 1–4
cover four frets; a pinky stretch reaches a fifth at extra cost). That yields finger numbers as a
by-product. A forward Viterbi pass finds the optimum; a backward pass gives every state the cost
of the best complete path through it, so per-note alternatives are ranked exactly (with real
neighbours), not greedily. A beam of 64 states/event bounds the cost: 2000 notes ≈ 150 ms.
Open-string-only events carry the previous hand position (state expansion keeps it Markov).
Whole-passage alternatives = re-runs anchored to common positions, de-duplicated, ranked by
neutral cost.
**Trade-offs / known blind spots:** costs are hand-tuned heuristics, not learned. The model does
not know that familiar open-chord shapes are easy to land on, so after a high-position passage it
may prefer a movable shape over an open chord (seen in the demo's final Am). Tie-breaks for
unplayable notes drop the higher pitch so bass notes survive.

## D14 — Explicit tab is sacred
`fingers-only` mode locks every string/fret; `reposition` still locks notes joined by
hammer-ons, pull-offs or slides (moving them would change the technique). Repositioning is an
explicit user action with one-level undo.

## D15 — Own SMF parser for MIDI
A ~200-line dependency-free Standard MIDI File reader (+ writer for original fixtures) instead of
a library: small, fully tested, no licensing questions. SMPTE-timed files are rejected with a
clear message. Drums (channel 10) are skipped; out-of-range pitches move by octaves; onsets
within a 1/32 note are merged into chords; programs 32–39 become 4-string bass.

## D16 — Fingering runs on the main thread (for now)
Measured: 2000 single notes ≈ 150 ms; it runs once per import or user action. A worker adds
serialization and complexity without a visible benefit yet. Revisit if chord-dense files exceed
~300 ms (the optimizer is pure and worker-ready).
