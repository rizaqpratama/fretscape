import { parseFile, type ParseRequest, type ParseResult } from "./parse-file";

type Pending = { resolve: (r: ParseResult) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let workerFailed = false;
let nextId = 1;
const pending = new Map<number, Pending>();

/** Which path the last import took (read by the e2e tests through the debug handle). */
export const importStats = { last: "none" as "none" | "worker" | "main" };

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === "undefined") return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL("../../workers/import.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: ParseResult; error?: string }>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.result!);
      else p.reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      // A worker that cannot load (bundling, CSP) is retired; pending imports fall back.
      console.warn("[fretscape] import worker failed, parsing on the main thread", e.message);
      workerFailed = true;
      worker?.terminate();
      worker = null;
      for (const [, p] of pending) p.reject(new Error("__worker_failed__"));
      pending.clear();
    };
    return worker;
  } catch {
    workerFailed = true;
    return null;
  }
}

/** Parse a file off the main thread; falls back to the main thread if workers are unavailable. */
export async function parseInWorker(req: ParseRequest): Promise<ParseResult> {
  const w = getWorker();
  if (w) {
    try {
      const result = await new Promise<ParseResult>((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        // Transfer the bytes instead of copying them.
        const copy = req.bytes ? new Uint8Array(req.bytes) : undefined;
        w.postMessage({ id, req: { ...req, ...(copy ? { bytes: copy } : {}) } }, copy ? [copy.buffer] : []);
      });
      importStats.last = "worker";
      return result;
    } catch (e) {
      if (!(e instanceof Error) || e.message !== "__worker_failed__") throw e;
    }
  }
  importStats.last = "main";
  return parseFile(req);
}
