// Generates original Guitar Pro 7 test fixtures from alphaTex using alphaTab's own exporter.
// Usage: node scripts/make-fixtures.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import * as alphaTab from "@coderline/alphatab";

const out = new URL("../src/tests/fixtures/", import.meta.url);
mkdirSync(out, { recursive: true });

// Original material written for Fretscape's tests. alphaTex note syntax: fret.string (string 1 = high e).
const fixtures = {
  "fixture-basic.gp": `\\title "Fixture Basic"
\\artist "Fretscape Tests"
\\tempo 100
\\track "Lead"
\\staff {tabs}
\\tuning (e4 b3 g3 d3 a2 e2)
:4 0.6 3.6 5.5{h} 7.5 |
(0.1 1.2 0.3 2.4 3.5).2 5.3{sl} 7.3 |
\\tempo 140 :8 5.2 8.2 5.2 8.2 :2 7.3 |
\\ts (3 4) :4 12.1 -.1 12.1
\\track "Bass"
\\staff {tabs}
\\tuning (g2 d2 a1 e1)
:1 0.3 | :1 3.4 | :1 5.4 | :2 0.4{d}`,
  "fixture-capo-ties.gp": `\\title "Fixture Capo Ties"
\\tempo 90
\\track "Capo Guitar"
\\staff {tabs}
\\tuning (e4 b3 g3 d3 a2 e2)
\\capo 2
:2 0.1 -.1 | :4 2.3 2.3{pm} 0.4{x} 5.2{v}`,
  // Repeat with first and second endings: performance order is bars 1 2 3 2 4 5.
  "fixture-repeats.gp": `\\title "Fixture Repeats"
\\tempo 120
\\track "Guitar"
\\staff {tabs}
\\tuning (e4 b3 g3 d3 a2 e2)
:1 0.6 | \\ro :1 1.6 | \\ae (1) \\rc 2 :1 2.6 | \\ae (2) :1 3.6 | :1 4.6`,
  // D.S. al Coda: performance order is bars 1 2 3 4 2 3 5.
  "fixture-jumps.gp": `\\title "Fixture Jumps"
\\tempo 120
\\track "Guitar"
\\staff {tabs}
\\tuning (e4 b3 g3 d3 a2 e2)
:1 0.6 | \\jump Segno :1 1.6 | \\jump DaCoda :1 2.6 | \\jump DalSegnoAlCoda :1 3.6 | \\jump Coda :1 4.6`,
};

for (const [name, tex] of Object.entries(fixtures)) {
  const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex);
  const bytes = new alphaTab.exporter.Gp7Exporter().export(score, new alphaTab.Settings());
  writeFileSync(new URL(name, out), bytes);
  console.log(`wrote ${name} (${bytes.length} bytes, ${score.tracks.length} tracks, ${score.masterBars.length} bars)`);
}

// ── MIDI fixture (original): melody + bass + drums, tempo change, humanized chord, one note out of range.
const { writeMidi } = await import("../src/parsers/midi/smf.ts");
const q = 480;
const seq = (pitches, start, len) => pitches.map((midi, i) => ({ midi, startTick: start + i * len, endTick: start + (i + 1) * len }));
const melody = [
  ...seq([57, 60, 62, 64, 67, 69, 67, 64], 0, q / 2), // A minor pentatonic up and back (bar 1)
  ...seq([62, 60, 57, 60], 4 * q, q), // bar 2
  // bar 3: humanized Am chord, onsets spread over 30 ticks
  ...[45, 52, 57, 60, 64].map((midi, i) => ({ midi, startTick: 8 * q + i * 6, endTick: 12 * q })),
  { midi: 108, startTick: 12 * q, endTick: 13 * q }, // C8: far above the guitar → moved down by octaves
];
const bass = seq([33, 33, 36, 38, 33, 40, 33, 33], 0, 2 * q).slice(0, 6);
const drums = seq([36, 38, 36, 38], 0, q);
const mid = writeMidi({
  ppq: q,
  tempos: [{ tick: 0, bpm: 100 }, { tick: 8 * q, bpm: 80 }],
  timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
  tracks: [
    { name: "Melody", program: 25, notes: melody },
    { name: "Bass", program: 33, channel: 1, notes: bass },
    { name: "Drums", channel: 9, notes: drums },
  ],
});
writeFileSync(new URL("fixture-melody.mid", out), mid);
console.log(`wrote fixture-melody.mid (${mid.length} bytes)`);
