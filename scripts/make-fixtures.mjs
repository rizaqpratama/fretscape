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
};

for (const [name, tex] of Object.entries(fixtures)) {
  const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex);
  const bytes = new alphaTab.exporter.Gp7Exporter().export(score, new alphaTab.Settings());
  writeFileSync(new URL(name, out), bytes);
  console.log(`wrote ${name} (${bytes.length} bytes, ${score.tracks.length} tracks, ${score.masterBars.length} bars)`);
}
