/// <reference lib="webworker" />
import { parseFile, type ParseRequest } from "@/features/import/parse-file";

/**
 * Import worker: Guitar Pro / MusicXML (alphaTab core), MIDI (incl. the fingering optimizer) and
 * ASCII tab are parsed off the main thread so large files never freeze the UI.
 */
const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = async (e: MessageEvent<{ id: number; req: ParseRequest }>) => {
  const { id, req } = e.data;
  try {
    const result = await parseFile(req);
    ctx.postMessage({ id, ok: true, result });
  } catch (err) {
    ctx.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
