import type { Song } from "@/engine/music/schema";

export type ImportKind = "score" | "midi" | "ascii";

export interface ParseRequest {
  kind: ImportKind;
  fileName: string;
  /** Bytes for score/midi, text for ascii. */
  bytes?: Uint8Array;
  text?: string;
}

export interface ParseResult {
  song: Song;
  warnings: string[];
}

export function importKindFor(fileName: string): ImportKind | "project" {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".json") || lower.endsWith(".fretscape")) return "project";
  if (lower.endsWith(".mid") || lower.endsWith(".midi")) return "midi";
  if (lower.endsWith(".txt") || lower.endsWith(".tab")) return "ascii";
  return "score";
}

/** The actual parsing, shared by the worker and the main-thread fallback. */
export async function parseFile(req: ParseRequest): Promise<ParseResult> {
  switch (req.kind) {
    case "score": {
      const { parseScoreBytes } = await import("@/parsers/guitar-pro");
      return parseScoreBytes(req.bytes!, req.fileName);
    }
    case "midi": {
      const { midiToSong } = await import("@/parsers/midi/midi-to-song");
      return midiToSong(req.bytes!, req.fileName);
    }
    case "ascii": {
      const { parseAsciiTab } = await import("@/parsers/ascii-tab/ascii-tab");
      return parseAsciiTab(req.text!, req.fileName);
    }
  }
}
