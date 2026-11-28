// Copies alphaTab's music font (Bravura, SIL Open Font License) into public/ for the notation
// view. Runs before dev/build; the copy is git-ignored (the source of truth is node_modules).
import { cpSync, existsSync, mkdirSync } from "node:fs";

const from = new URL("../node_modules/@coderline/alphatab/dist/font/", import.meta.url);
const to = new URL("../public/alphatab/font/", import.meta.url);
if (!existsSync(from)) {
  console.warn("[copy-alphatab-assets] alphaTab font folder not found; notation will not render");
  process.exit(0);
}
mkdirSync(to, { recursive: true });
cpSync(from, to, { recursive: true });
console.log("[copy-alphatab-assets] copied Bravura to public/alphatab/font/");
