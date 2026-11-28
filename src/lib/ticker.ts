/**
 * A coarse wake-up timer for the audio scheduler. Runs in a Blob-URL Web Worker so it keeps
 * firing in background tabs (main-thread timers get throttled to ≥1 s there). Timing
 * precision does not matter: notes are scheduled at exact audio-clock times.
 */
export function createTicker(onTick: () => void, intervalMs = 25): () => void {
  if (typeof Worker !== "undefined" && typeof Blob !== "undefined" && typeof URL !== "undefined") {
    try {
      const src = `let id=null;onmessage=e=>{clearInterval(id);if(e.data>0)id=setInterval(()=>postMessage(0),e.data)}`;
      const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      const worker = new Worker(url);
      worker.onmessage = onTick;
      worker.postMessage(intervalMs);
      return () => {
        worker.postMessage(0);
        worker.terminate();
        URL.revokeObjectURL(url);
      };
    } catch {
      /* CSP or unsupported: fall through */
    }
  }
  const id = setInterval(onTick, intervalMs);
  return () => clearInterval(id);
}
