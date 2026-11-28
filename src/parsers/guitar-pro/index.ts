import { scoreToSong, type ImportResult } from "./alphatab-to-song";

export type { ImportResult };

export const GUITAR_PRO_EXTENSIONS = [".gp", ".gp3", ".gp4", ".gp5", ".gpx", ".gp7"] as const;
export const MUSICXML_EXTENSIONS = [".xml", ".musicxml", ".mxl"] as const;

/**
 * Parse Guitar Pro (GP3–GP7) or MusicXML bytes with alphaTab. alphaTab is imported lazily so
 * it is not part of the initial bundle.
 */
export async function parseScoreBytes(bytes: Uint8Array, fileName?: string): Promise<ImportResult> {
  // The "core" entry has no start-up side effects. The main entry auto-initialises alphaTab's
  // own worker protocol when it detects a worker, which would hijack our import worker.
  const alphaTab = await import("@coderline/alphatab/core");
  const settings = new alphaTab.Settings();
  let score;
  try {
    score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
  } catch (e) {
    throw new Error(
      `Could not read this file as Guitar Pro or MusicXML${e instanceof Error && e.message ? ` (${e.message})` : ""}.`,
    );
  }
  const result = scoreToSong(score, fileName);
  const lower = fileName?.toLowerCase() ?? "";
  if (MUSICXML_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    result.song.source.format = "musicxml";
    result.warnings.unshift("MusicXML import is experimental.");
  }
  return result;
}
