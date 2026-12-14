#!/usr/bin/env node
/**
 * Fetches one CC0 1.0 OGG sample per semitone for the Meta Open Sound guitars
 * (facebookincubator/Meta-open-sound) into public/samples/{steel,nylon}/.
 *
 * The clean electric set (FreePats, CC0) is not fetched here yet: its archive is a 7z file with
 * FLAC samples, and it has to be extracted by hand (see public/samples/electric/manifest.json).
 */
import fs from "node:fs";
import path from "node:path";

const REPO = "facebookincubator/Meta-open-sound";
const RAW = `https://raw.githubusercontent.com/${REPO}/main/systems/instruments`;
const API = `https://api.github.com/repos/${REPO}/contents/systems/instruments`;

// Note name in Meta filenames ("As2" = A#2, "Cs3" = C#3) → MIDI number.
const NAMES = ["C", "Cs", "D", "Ds", "E", "F", "Fs", "G", "Gs", "A", "As", "B"];
function noteToMidi(token) {
  const m = /^([A-G]s?)(\d)$/.exec(token);
  if (!m) return null;
  return NAMES.indexOf(m[1]) + (Number(m[2]) + 1) * 12;
}

async function listDir(dir) {
  const res = await fetch(`${API}/${dir}/ogg?per_page=1000`, { headers: { Accept: "application/vnd.github+json" } });
  if (!res.ok) throw new Error(`GitHub listing ${dir}: ${res.status}`);
  return (await res.json()).map((f) => f.name);
}

/** One file per pitch, preferring the mid velocity layer (then the others). */
function pickOnePerPitch(files, { velocityPreference, mustMatch }) {
  const byMidi = new Map();
  for (const name of files) {
    if (!name.endsWith(".ogg") || (mustMatch && !mustMatch.test(name))) continue;
    const m = /_([A-Gs#]+\d)_\d+\.ogg$/.exec(name);
    if (!m) continue;
    const midi = noteToMidi(m[1]);
    if (midi === null) continue;
    const vel = /_Vel(\d+)/.exec(name)?.[1] ?? "99";
    const rank = velocityPreference.indexOf(vel);
    const score = rank === -1 ? 99 : rank;
    const prev = byMidi.get(midi);
    if (!prev || score < prev.score) byMidi.set(midi, { name, score });
  }
  return [...byMidi.entries()].sort((a, b) => a[0] - b[0]).map(([midi, v]) => ({ midi, name: v.name }));
}

async function fetchBank(id, dirName, opts) {
  const files = await listDir(dirName);
  const picks = pickOnePerPitch(files, opts);
  const outDir = path.join("public", "samples", id);
  fs.mkdirSync(outDir, { recursive: true });
  // Clear old samples so removed pitches do not linger.
  for (const f of fs.readdirSync(outDir)) if (f.endsWith(".ogg")) fs.unlinkSync(path.join(outDir, f));

  const manifest = [];
  let bytes = 0;
  for (const { midi, name } of picks) {
    const res = await fetch(`${RAW}/${dirName}/ogg/${name}`);
    if (!res.ok) {
      console.error(`[fetch-samples] MISS ${id} ${res.status} ${name}`);
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(path.join(outDir, `${midi}.ogg`), buf);
    bytes += buf.length;
    manifest.push({ midi, file: `${midi}.ogg`, source: name });
  }
  const lic = await fetch(`${RAW}/${dirName}/LICENSE`);
  if (lic.ok) fs.writeFileSync(path.join(outDir, "LICENSE"), await lic.text());
  fs.writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify({ id, license: "CC0-1.0", source: `${REPO}/systems/instruments/${dirName}`, samples: manifest }, null, 2),
  );
  console.log(`[fetch-samples] ${id}: ${manifest.length} samples (MIDI ${manifest[0]?.midi}-${manifest.at(-1)?.midi}), ${Math.round(bytes / 1024)} KB`);
}

await fetchBank("steel", "meta-steel-guitar", { velocityPreference: ["02", "01", "03"] });
// Nylon: use the picked layers (the fingerstyle layer is a different articulation).
await fetchBank("nylon", "meta-nylon-guitar", { velocityPreference: ["02", "01"], mustMatch: /Pick/ });
