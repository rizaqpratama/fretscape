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
*Update:* done as a separate Notation view (D31); the tab view stays ours.

## D5 — alphaTab parsing on the main thread (for now) — superseded by D29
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

## D8 — Repeats are not expanded in Phase 1 — superseded by D26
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
**Trade-offs:** costs are hand-tuned heuristics, not learned. Tie-breaks for unplayable notes
drop the higher pitch so bass notes survive. (The original blind spot, not knowing that open
chord shapes are easy, is addressed by D17.)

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

## D17 — Familiar open-chord shapes and saturating shifts
A library of 21 open shapes (C, G, D, A, E, Am, Em, Dm, 7ths, sus, Fmaj7) with the fingerings
teachers use. A voicing of ≥ 3 notes that is (part of) a shape, in standard tuning, relative to the
capo, gets: (a) the canonical fingering, which also fixes a model limitation, since Am is 2-3-1
with two fingers on fret 2 and one-finger-per-fret cannot express that; (b) a static bonus; and
(c) a cheaper landing (shift cost × (1 − 0.75·familiarShapes)). Shift distance itself is now
linear up to 4 frets and flatter beyond (`4 + 0.35·(d − 4)`): a 9-fret jump is not twice as hard
as a 4-fret one once the hand lifts.
Found via the demo: the optimizer moved the final open Am to 5th position after a slide; then,
in a test, it chose an odd hybrid voicing (E8 A7 G0 D10 e0) over open C after a 12th-fret run.
**Trade-offs:** the shape list is a curated opinion and standard-tuning only; `familiarShapes`
(slider, default 0.7) lets users turn it down or off.

## D18 — Fingering preferences as four plain sliders
Users adjust open strings, target position, stretches and familiar shapes; a pure mapping
(`features/fingering/preferences.ts`) converts them to engine weights. The stretch slider is
geometric on each half so its middle is exactly the engine default. Preferences are per user
(localStorage), not per project, and apply to all fingering actions. Sliders commit on release
so large tracks are not re-optimized on every drag step.

## D19 — Chord voicing finder: exhaustive window search + guitarist ranking
For each 4-fret window, every string is muted or plays a chord tone (open strings always
allowed). Candidates must contain the required tones, sound ≥ 3 strings (2 for power chords),
have ≤ 1 interior mute and be fingerable: one finger per note in fret order, or an index barre
when > 4 notes are fretted (a barre may not cross an open string). A pitch-class bitmask during
the search rejects most dead ends early: ~20–35 ms per chord.
Ranking encodes what players value: named shapes first (open shapes, then CAGED shapes moved up
the neck, named only after open shapes of the same quality), full chords over fragments, a
moderate barre cost, penalties for open strings mixed into high positions and for inversions.
A voicing that is just a fuller voicing with strings left out (same bass, same frets, not much
harder) is dropped: it is the same chord strummed differently. Chord tones are spelled by scale
degree (Bm/F♯, not Bm/G♭).
**Trade-offs:** ranking weights are hand-tuned; found by inspecting A, Bm, G7 and Cmaj7 lists
(the first version ranked odd 3-note fragments above the A barre chord and lost open Cmaj7).
No rootless/jazz drop voicings yet; shape names are for standard 6-string tuning.

## D20 — Chord preview strums bypass the Transport (still one clock)
A preview strum is a one-shot sound, not timeline playback, so `PlaybackController.previewChord`
pauses the song and schedules notes directly on the AudioEngine at audio-clock times. No second
transport or timer is introduced. While an explorer is open, the fretboard shows a static
overlay (`stores/explorer-store.ts`) instead of the song; Space strums the chord.

## D21 — Scale patterns are generated, not hand-written
Positions come from one rule: start on scale degree k on the lowest string (fret 0–11) and walk
up the scale N notes per string. N = 2 reproduces the five standard pentatonic boxes; N = 3 the
seven 3-notes-per-string patterns. Position 1 starts on the root (the usual teaching numbering).
Scales with extra tones over a box base (blues = minor pentatonic + ♭5) place each extra tone
between consecutive base notes: on the lower note's string if within a fret of the box, else on
the next string. That reproduces the conventional blues box, including the ♭5 on the G string,
which a first "inside one string's range" rule missed.
Spelling is by degree (one letter per degree); the root spelling with fewer accidentals wins
(C♯ minor, D♭ major), ties go to flats.
**Trade-offs:** no CAGED-position system for 7-note scales yet (3NPS only); per-string fingering
is a simple rule (1-2-4 / 1-3-4, pinky on 3-fret gaps), not run through the DP optimizer.

## D22 — Generated exercises are ordinary songs, with a way back
"Practice in player" turns a pattern into a `Song` (alternate picking, fingers, final note held)
and loads it like any import, with metronome and count-in on. The current project is
snapshotted (song, settings, unsaved flag, undo) and a banner returns to it. Loading any other
song clears the snapshot. Reusing the song model means loops, speed, tab sync and saving work
for exercises with no extra code; this is the foundation for the exercise generator.

## D23 — Tempo progression lives in the song's tempo map
"Automatic BPM progression" is written into the generated song: the exercise cycle is repeated
at each tempo (start, start + step, …, target), every round starting on a new bar with its own
tempo event. Nothing ramps at runtime, so the single-clock transport, tab, seek and loops work
unchanged, and the tab shows exactly where each tempo step happens.
**Trade-off:** progression is fixed when the exercise is generated; it cannot react to how well
the player is doing (that needs Phase 3 audio feedback). Looping one round is still possible
(the normal measure loop), at its own tempo.

## D24 — Technique exercises reuse the engines
Seven types × three levels. Patterns are small pure functions; sweeps take real minor voicings
from the chord-voicing finder (with a `keepPartials` option, since the chord library's partial
pruning hides the small triads sweeps need), 3-notes-per-string runs come from the scale
machinery, and fingers come from the pattern (chromatic / spider) or the fingering optimizer.
Legato notes carry real hammer-on / pull-off techniques and only the first note per string has
a picking direction; sweeps are all down-strokes ascending, up-strokes descending.
Known limit: transitions between string-skipping units are adjacent strings (inherent in how
these units walk across the neck); skipping is enforced within each unit.

## D25 — Practice log in IndexedDB (database v2)
Sessions with generated exercises (and scale runs) record time spent playing and the highest
effective tempo reached (tempo × speed at the playhead), measured by a read-only tracker; it
never schedules audio. Sessions under 5 s are ignored. Stored in a new `practice` object store;
the database upgrade is incremental (`oldVersion` checks) and tested against a real v1 database
so saved projects survive. "Continue from N bpm" regenerates the same exercise starting at the
highest tempo played. The UI says "highest tempo played", never "mastered": without audio input
the app cannot judge accuracy.

## D26 — Repeats: written song, performed timeline
The `Song` stays as written (the tab shows each bar once, with repeat signs and "1." / "2."
brackets). `compileTimeline` expands repeats and alternate endings (`playbackOrder`) into a
performance timeline: measures carry `written` and `pass`, notes are copied per pass (pass 1
keeps the written id, later passes get `#2`, `#3` and a `sourceId`), and tempo is re-mapped per
pass. Everything time-based (transport, fretboard, timeline strip, metronome, count-in) runs on
performance time; the tab maps back with `toWrittenTick`, the bar counter shows `2.1 (×2)`.
"Go to bar N" and loops use written bars, resolved to their first performance
(`firstPerformance`, `performanceRange`); prev/next step through the performance.
Songs without repeats compile to exactly the same timeline as before (tested).
**Trade-offs:** nested repeats are not supported; looping a range inside a repeat loops its
first pass. (D.C./D.S./Coda/Fine: see D30.)

## D27 — Technique visuals and approximate audio
Bend: the marker moves across the string (treble strings toward the bass side, bass strings
away), pitch ramps to the bent pitch. Vibrato: real-time lateral wobble and a pitch-modulation
curve (rate in real time, not slowed with the song). Harmonics: diamond marker over the fret
wire, sounding pitch from the node (12th = octave, 7th/19th = octave + 5th, 5th = 2 octaves…;
artificial/tapped = octave above the fretted note). Palm mute: translucent hand-edge at the
bridge while muted notes sound. Dead notes: grey ×. Pitch automation is ordered and never
overlaps (bend → vibrato → slide glide), because overlapping Web Audio automation throws; an e2e
test plays all of them together and asserts no page errors.
**Trade-off:** audio is approximate (synthesized string). Registry levels updated accordingly.
Found on the way: in fretscript, `p` was matched before `pm`, so palm mutes were read as
pull-offs; fixed with a regression test.

## D28 — ASCII tab import
Systems are runs of 4–8 lines that are at least 30 % dashes; labels give the tuning (octave
inferred against standard guitar/bass ranges); barlines are columns where every string has "|";
very wide bars are split at columns that are dashes on every string (never inside a note).
Rhythm does not exist in ASCII tab: a bar's width is rounded to a multiple of 4 columns and one
column = one grid step, so evenly spaced notes stay even; the import always says timing is
estimated. Unknown characters (PM, let ring) are ignored with a warning instead of dropping the
line, since losing one line would misread every string's tuning (a bug found in a screenshot).

## D29 — Parsing in a Web Worker (alphaTab `core` entry)
Guitar Pro / MusicXML (alphaTab), MIDI (with the fingering optimizer) and ASCII tab are parsed in
`workers/import.worker.ts`; bytes are transferred, the result is a plain `Song`. alphaTab is
imported from `@coderline/alphatab/core`: the main entry calls `Environment.initializeWorker()`
when it detects a worker and would take over the worker's messages. If the worker cannot start
or crashes, imports fall back to the main thread (`features/import/import-client.ts`); the debug
handle reports which path ran and an e2e test asserts the worker is used.
Licensing note: alphaTab's attribution requirement applies to scores *rendered* by alphaTab;
Fretscape only uses its parser (its own SVG tab renderer, D4).

## D30 — D.C. / D.S. / Coda / Fine
`playbackOrder` follows navigation marks with the conventions Guitar Pro users expect (the same
rules alphaTab's player applies; implemented independently from the written rules):
- a jump (D.C., D.S., D.S.S. and their "al Coda" / "al Double Coda" / "al Fine" forms) is taken at
  the end of its bar, once, and only on the last pass of a repeat around it;
- D.C. goes to bar 1; D.S. / D.S.S. to the Segno / Segno-Segno, searching backwards first;
- after a jump, repeats play as their final pass: no repeating, only the last ending (the "last
  ending" is the highest number in the run of ending bars, since "2." sits after the closing bar);
- "To Coda" is ignored until a jump is active, then continues at the Coda (searching forwards
  first), after which repeats behave normally again; Fine stops the song.
Directions are stored on `Measure.directions` (our own names), imported from alphaTab, drawn in
the tab as labels (system fonts often lack the Unicode Segno/Coda glyphs), and exported to
alphaTex. A D.S. without a Segno is ignored rather than guessed.
**Trade-off:** nested repeats are still unsupported.

## D31 — Standard notation via alphaTab, from our own Song
The Notation view engraves *any* song (imports, MIDI, ASCII tab, exercises, re-fingered tracks):
`exporters/alphatex.ts` turns a track into alphaTex and alphaTab renders it. The exporter does the
rhythm engraving: onsets snapped to a 32nd / 16th-triplet grid, one voice per bar (chords at
shared onsets, rests in gaps), lengths split into standard values with dots, triplets and ties.
It also writes techniques, fingers (alphaTex counts from the thumb: `lf 1` = thumb), pick
strokes, capo, tempo, time signatures, repeats, endings and jumps. It is verified by a round trip
Song → alphaTex → alphaTab → our importer for the demo, triplets/dots/bends/harmonics/capo,
repeats/jumps, generated exercises and MIDI. Two bugs were caught that way: inverted string
numbering and fingers off by one.
alphaTab only draws: `core` entry, player disabled, rendered on the main thread (no bundler
worker setup), Bravura font copied from node_modules by `scripts/copy-alphatab-assets.mjs`
(SIL OFL; git-ignored copy). The cursor follows Fretscape's clock (performed → written tick →
alphaTab beat bounds); clicking a beat seeks to its first performance (`writtenTickToTime`).
Notation sits on a light "paper" panel because alphaTab engraves black glyphs.
**Attribution:** alphaTab's terms require its "♪ alphaTab.net" attribution to stay visible on
rendered scores. alphaTab draws it as vector outlines above the first system on scores longer
than 10 bars (shorter scores are exempt by alphaTab's own rule); Fretscape does not hide, cover or
crop it (verified on a 30-bar exercise).
**Trade-offs:** one voice per bar, so a note that rings under later notes is shown up to the next
onset; MIDI rhythms are only as readable as the snapping makes them; large scores render on the
main thread (a short "Engraving…" pause).

## D32 — Microphone pipeline on the playback clock
getUserMedia (echo cancellation, noise suppression and auto-gain off: they smear attacks and
pitch) → MediaStreamSource → a tiny AudioWorklet (plain JS from a Blob: no bundler support for
worklets needed) that copies 1024-sample blocks stamped with the AudioContext time of their first
sample → a MessagePort straight to `workers/analysis.worker.ts` (NoteTracker) → note events and a
throttled tuner stream to the main thread. It runs on the *playback* AudioContext, so detections
share the transport's clock (still one clock); analysis never runs on the main or audio thread.

### D32 addendum — loudest input channel
The worklet originally read only the first channel of the device. Audio interfaces such as the
Maono PS22 Lite can present a stereo input with the instrument on one side, so the app heard
silence (-95 dBFS) while the OS meter moved. Each 128-sample block now uses the channel with the
most energy. Single-channel devices are unaffected.

## D33 — YIN + a monophonic note tracker
YIN (difference function, cumulative mean normalisation, first dip below 0.15, parabolic
interpolation) over 70–1400 Hz on a 2× decimated window (2048 samples, 512 hop; ~25× real time).
Chosen over MPM for its simplicity and low octave-error rate on plucked strings (tested E2–E6 on
Karplus-Strong plucks: no octave errors, < 5 cents on clean tones). Onsets: an energy rise over
the recent minimum that is still rising, or a sharp hop-to-hop jump (a pick over a ringing note);
legato notes from a stable pitch change of ≥ ¾ semitone. Two issues found with synthetic audio and
fixed: double triggers while a note decays, and missed picks over still-ringing notes.
**Not attempted (by design):** chords, string identification, picking direction.

## D34 — Feedback: monophonic matching, honest scope
`MonophonicFeedback` (behind the `FeedbackEngine` interface, replaceable by a better model): each
expected single note looks for detections within ±250 ms real time (tolerances scale with speed);
right pitch (±50 cents) within ±60 ms = correct, otherwise early/late; wrong pitch; missed;
unmatched detections = extra; unpitched sounds (clicks, pick noise) are ignored. Expected chords
are "not scored" and detections around them are not extras. Takes start on play and end on pause,
stop, loop wrap, seek, speed change, track change or latency change; pausing judges only notes up
to the playhead. Results colour the written tab notes; takes feed the practice log (score, on time,
right notes), shown as "best score" next to "highest tempo played".
The scored track is muted by default while listening (a temporary mute, not saved), so speakers
do not feed the reference part into the microphone.

## D35 — Latency calibration
Fretscape schedules 8 clicks on the audio clock and listens: the median delay between each click
and the first onset after it (outliers beyond 3 MADs dropped) is the combined output + input
latency (or the player's offset when they play a muted string on each click with headphones). It
is subtracted from every detection. Stored per browser with the input device.

## D36 — How Phase 3 is tested (and what is not)
Unit: YIN and the tracker on synthesised Karplus-Strong audio with known onsets/pitches, the
matcher and calibration maths, and a full offline pipeline (synthesised playing with latency, a
wrong and a missed note → tracker → latency correction → verdicts). E2E: Chromium's fake
microphone plays a WAV generated by the same synth: the tuner reads A2, calibration completes,
and a play-along take on an imported part scores ≥ 75 with green tab notes (stable across random
mic/playback phases). **Not tested: a real guitar, microphone or audio interface.** Thresholds
(gate −50 dBFS, attack +9 dB, YIN 0.15) are tuned on synthetic audio and may need adjusting on
real setups; that is the first thing to validate with users.

**First real-hardware check (Dec 2026):** a Maono PS22 Lite (USB interface, instrument on input
1/2, a real electric guitar) with about 43 ms of latency. Play-along takes on an imported part
were scored, and the score matched the player's own judgement. This is one setup; other
interfaces, microphones and guitars are still untested.

## D37 — Video export renders offline, frame by frame
Options: (a) record the live studio canvas with `MediaRecorder`; (b) render each frame at an exact
timestamp and encode with WebCodecs. (a) is simple but inherits every dropped frame, tab switch
and GC pause, its timestamps come from the wall clock, and it takes as long as the clip. (b) is
deterministic: frame *i* shows song time `rangeStart + (i/fps − leadIn) × speed`, the audio is
rendered offline with the same mapping, and the file takes as long as the device needs to render
it: measured 56 s for a 24 s clip at 720p30 with *software* WebGL (SwiftShader, CI container);
a GPU should be several times faster, but that has not been measured yet. **Chosen: (b)**, with
(a) as the fallback (D39). The export has its own clock (output time τ); it never starts a
second live transport, and the live transport is paused while exporting.

## D38 — A/V sync by construction, reusing the real Transport and synth
The soundtrack is not a separate re-implementation: `scheduleExportAudio` runs the app's own
`Transport` against a sink whose clock is frozen at τ = leadIn, with a lookahead covering the
whole range, so speed, repeats/jumps, mute/solo, expression hints and the metronome behave
exactly as in playback. `WebAudioGuitarEngine` accepts an injected `OfflineAudioContext`. A unit
test checks every scheduled note starts at the output time whose frame shows it under the
playhead; the e2e test decodes the exported file and finds the first onset at 1.00 s (± 30 ms,
the lead-in), and `ffprobe` shows both streams starting at 0 with equal durations. Audio is
appended in 1-second chunks as the video advances, so the muxer interleaves the tracks.

## D39 — Codecs are probed, never assumed; mediabunny for muxing
Probed in Chromium (Playwright, secure context): H.264 High, VP9, VP8 and AV1 encode; **AAC does
not**; Opus does. `MediaRecorder` offers WebM (VP9/VP8 + Opus) only. Safari has AAC. So the
dialog asks the browser (`canEncodeVideo/Audio` at the chosen size and rate) and picks by
container preference: MP4 → H.264 (else HEVC, VP9, AV1) + AAC (else Opus, with a visible note that
some older players do not play Opus-in-MP4); WebM → VP9 (else VP8, AV1) + Opus. Containers that
cannot be produced are refused with a message. No WebCodecs → the real-time `MediaRecorder` path
(WebM), labelled as taking as long as the clip.
Muxer: **mediabunny** (MPL-2.0, used unmodified as a dependency, like alphaTab). Its predecessors
`mp4-muxer`/`webm-muxer` (MIT) are deprecated in its favour. The file is built in memory
(`BufferTarget`); streaming to disk is a later improvement for very long 1080p60 exports.

## D40 — What goes into the frame
Layout bands (pure, tested for every format/option combination): title, the 3D stage (a canvas
exactly the band's size, so nothing is stretched), the tab strip, the branding line. The 3D view
uses export-specific cameras: horizontal frames look at the neck from the player's side (or from
above); **vertical 9:16 turns the neck to run top-to-bottom, nut on top**, which uses a phone
screen far better than a tiny horizontal neck. "Fit to notes" frames only the frets the clip
uses (highest + 2, at least 5). The tab strip is drawn with Canvas2D (not alphaTab), scrolls at a
constant on-screen speed, highlights sounding notes in their string colour and draws bar lines.
Branding ("Made with Fretscape") is optional and off-able; no third-party marks are drawn, so the
alphaTab attribution rule (D31) does not apply to video (notation is not rendered into video).
A one-second lead-in shows the first notes approaching; a two-second tail lets strings ring and
fades the audio over its last 0.8 s.

## D41 — Guitar bodies: procedural, generic "types", no trademarked shapes or names
The guitar stays procedural (no model files): it scales with the fret formula, mirrors for
left-handed players, frames per export and loads instantly. Bodies are pure data in
`engine/fretboard/body-styles.ts` (inches from the bridge saddle line, unit-tested: size, horn
asymmetry, reachable upper frets, hardware on the body and pickguard, pickups clear of the
board), turned into Three.js geometry by `components/fretboard/s-style.tsx` (Catmull-Rom outline
→ extruded body with rounded edges, procedural sunburst texture, clearcoat).
Trademark care: **the names** (Stratocaster, Telecaster, Les Paul) and some **shapes** are
protected. Fender holds the headstock silhouette; Gibson enforces its body shapes. Fender's own
attempt to register the bare Strat/Tele body shapes was refused in the US. So styles are named by
type ("S-style", "T-style", "carved single-cut"), outlines are our own drawings, and headstocks
are generic. A future single-cut must not trace a Gibson outline.
The S-style is the default: 22 frets (the neck is fixed by the body, so "Frets shown" now only
frames the camera), maple neck and in-line headstock with strings running to the posts.
A procedural `RoomEnvironment` (no HDR download) gives gloss and chrome real reflections; it is
tilted and kept at low intensity because a top-down camera otherwise mirrors its ceiling panels
and washes the finish out. Notes above fret 22 still render (floating past the board), which is
honest but rare. "Simple" keeps the original body. T-style, single-cut and acoustic are listed
as planned (disabled).

### D41 addendum — S-style measured from a 1:1 plan
The first S-style outline was drawn from memory and did not read as a Strat (body meeting the
neck at fret 23, stubby horns, an hourglass waist). It is now **measured from a 1:1 vector plan
supplied by the user** (`stratocaster_plan.cdr`): the paths were sampled with svgpathtools,
aligned on the strings (nut → 25.5" saddle line, centreline from the outer strings) and stored
in `engine/fretboard/s-style-plan.ts` (generated data). Landmarks, unit-tested: body
18.1 × 12.74 in; bass horn to the 12th fret; body meets the neck at ≈ fret 16 (bass) / 19.5
(treble); pickups at 6.19 / 3.83 / 1.60 in from the saddles (bridge one slanted 8.4°); 2.75 ×
0.71 in covers as drawn; knobs, 45° selector slot, angled jack plate, screws, strap buttons.
The plan's headstock is deliberately not used (registered trademark); ours stays generic.
Rendering: the bevelled body is welded and smooth-shaded (flat top/bottom kept exactly flat), with
top-projected UVs so the sunburst wraps over the edge. Not yet modelled: the arm and belly contours.
Headstock (redesigned after feedback that the first one was ugly): our own "swept" in-line shape,
with a long straight bass edge carrying the tuners and a treble edge tapering in one line to a
tip angled toward the bass side. It was chosen from three original sketches and deliberately
avoids the trademarked rounded-tip silhouette. Hardware: chrome bushings and posts, gear
housings on the back, oval keys just past the bass edge, a string tree for the two highest
strings, strings from the nut to each post (low string on the nearest post), and a "Fretscape"
logo decal (our own mark).
Neck–headstock transition: the neck and headstock are now ONE lofted surface
(`neckAndHeadGeometry`), not a box neck butted against an extruded headstock (which left a
step and a groove at the nut). Each cross-section has a flat top flush with the fingerboard's
underside and the headstock face (the nut stands on it), rounded edges, and a bottom that is
flat under the tuners and becomes a round "C" neck (0.58" → 0.68" deep) within 2" of the nut, with
a slight volute behind the nut. The headstock's width at the nut equals the neck's. Its edges
are found by walking the outline from the tip (the tip curls across the centre line).

## D42 — Polyphonic chord scoring (FFT harmonic salience + pitch-class matching)
`detectPolyphonicPitches` (`engine/pitch-detection/polyphonic.ts`) adds a pure-TS, zero-dependency
multi-pitch detector alongside YIN: a Hann-windowed 4096-point radix-2 FFT followed by iterative
harmonic-salience extraction (simplified Klapuri, up to 6 pitches over E2–C6). Subtraction weights
decay by harmonic order (`[0.85, 0.55, 0.3, 0.2, 0.15, 0.1]`) so the fundamental is strongly
removed without wiping out shared upper harmonics (e.g. a root's 3rd harmonic coinciding with a
fifth's 2nd harmonic). `NoteTracker` runs it once per attack after the pick transient settles
(~50 ms) inside `analysis.worker.ts` and attaches `midis` to `DetectedNote`, leaving YIN untouched
for monophonic pitch and tuner accuracy.
`PolyphonicFeedback` (`engine/feedback/feedback.ts`, implementing `FeedbackEngine` while keeping
`MonophonicFeedback` intact) groups simultaneous expected chord notes (within 30 ms) and matches
each strum by **pitch class** against the detected `midis`, while single notes continue to require
exact MIDI pitch within `±pitchTolerance`. Pitch-class matching is deliberate: guitar chords double
octaves and share harmonics, so pitch-class scoring catches wrong chords or missing chord tones
without penalising octave ambiguity. Strings and picking direction remain unjudged (honest scope).


