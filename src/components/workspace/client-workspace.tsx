"use client";

import dynamic from "next/dynamic";

/** Web Audio, WebGL and IndexedDB are browser-only: never prerender the studio. */
const Workspace = dynamic(() => import("./workspace").then((m) => m.Workspace), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-sm text-muted">Loading Fretscape…</div>
  ),
});

export function ClientWorkspace() {
  return <Workspace />;
}
