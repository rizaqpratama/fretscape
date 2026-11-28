"use client";

import { ClipboardPaste } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tip } from "@/components/ui/tooltip";
import { useProjectStore } from "@/stores/project-store";

const EXAMPLE = `e|-------0-------|
B|-----1---1-----|
G|---2-------2---|
D|---------------|
A|-3-------------|
E|---------------|`;

export function PasteTabDialog() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const importAsciiTab = useProjectStore((s) => s.importAsciiTab);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Tip label="Paste ASCII tablature (e.g. copied from a web page)">
        <DialogTrigger asChild>
          <Button size="sm" variant="ghost" data-testid="paste-tab">
            <ClipboardPaste /> Paste tab
          </Button>
        </DialogTrigger>
      </Tip>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Paste ASCII tab</DialogTitle>
          <DialogDescription>
            Strings, frets, barlines and h p / \\ b ~ x &lt;12&gt; are read. ASCII tab has no rhythm, so timing is estimated from
            the spacing.
          </DialogDescription>
        </DialogHeader>
        <input
          aria-label="Title"
          placeholder="Title (optional)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="h-8 rounded-md border border-border bg-panel-2 px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <textarea
          aria-label="ASCII tab"
          data-testid="paste-tab-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={EXAMPLE}
          spellCheck={false}
          className="h-64 w-full resize-y rounded-md border border-border bg-panel-2 p-2 font-mono text-xs leading-snug focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="accent"
            disabled={!text.trim()}
            data-testid="paste-tab-import"
            onClick={() => {
              if (importAsciiTab(text, name.trim() || "Pasted tab")) {
                setOpen(false);
                setText("");
                setName("");
              }
            }}
          >
            Import
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
