"use client";

import { Music, Trash2 } from "lucide-react";
import { useState, type ReactElement } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { projectRepository, type ProjectSummary } from "@/storage/project-repository";
import { useProjectStore } from "@/stores/project-store";

export function OpenProjectDialog({ children }: { children: ReactElement }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const openProject = useProjectStore((s) => s.openProject);
  const loadDemo = useProjectStore((s) => s.loadDemo);

  const refresh = async () => {
    try {
      setItems(await projectRepository().list());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read saved projects.");
      setItems([]);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) void refresh();
      }}
    >
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent data-testid="open-dialog">
        <DialogHeader>
          <DialogTitle>Open project</DialogTitle>
          <DialogDescription>Projects saved in this browser. Nothing is uploaded anywhere.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1">
          <button
            className="flex items-center gap-3 rounded-md border border-border px-3 py-2 text-left hover:bg-panel-3"
            onClick={() => {
              loadDemo();
              setOpen(false);
            }}
          >
            <Music className="h-4 w-4 text-accent" />
            <div>
              <div className="text-sm font-medium">Etude in A Minor</div>
              <div className="text-xs text-muted">Built-in original demo</div>
            </div>
          </button>
          {error && <p className="text-sm text-danger">{error}</p>}
          {items === null && <p className="px-1 py-2 text-sm text-muted">Loading…</p>}
          {items?.length === 0 && <p className="px-1 py-2 text-sm text-muted">No saved projects yet.</p>}
          {items?.map((p) => (
            <div key={p.id} className="flex items-center gap-2 rounded-md px-3 py-2 hover:bg-panel-3">
              <button
                className="min-w-0 flex-1 text-left"
                data-testid={`open-${p.name}`}
                onClick={async () => {
                  await openProject(p.id);
                  setOpen(false);
                }}
              >
                <div className="truncate text-sm font-medium">{p.name}</div>
                <div className="text-xs text-muted">
                  {p.title} · {p.trackCount} track{p.trackCount === 1 ? "" : "s"} · {new Date(p.updatedAt).toLocaleString()}
                </div>
              </button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Delete ${p.name}`}
                onClick={async () => {
                  if (!confirm(`Delete "${p.name}"? This cannot be undone.`)) return;
                  await projectRepository().delete(p.id);
                  void refresh();
                }}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
