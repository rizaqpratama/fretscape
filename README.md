# Fretscape — 3D Guitar Fretboard & Practice Studio

Turn guitar tablature into a synchronized 3D fretboard, audio playback and focused
practice loops, entirely in the browser.

- **3D fretboard**: procedurally built neck with physically correct fret spacing, five views
  (3D, flat 2D, player, instructor, note highway), left-handed, capo, tunings.
- **Audio**: synthesized plucked-string playback (Karplus-Strong), metronome, count-in,
  mute/solo, 25–200 % speed without pitch change.
- **One clock**: audio, fretboard, tab cursor and timeline all read the Web Audio clock.
- **Import**: Guitar Pro 3–7 (via alphaTab), MusicXML (experimental) and Fretscape `.json` projects.
- **Practice**: loop any measure range, step measure by measure, save projects locally.

Status: **Phase 1 (MVP) complete.** See [docs/ROADMAP.md](docs/ROADMAP.md).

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
5. **Save** stores the project in this browser (IndexedDB). **Open** lists saved projects.
   The download button exports a `.fretscape.json` file you can import elsewhere.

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
