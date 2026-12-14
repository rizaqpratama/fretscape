"use client";

import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface ResizeHandleProps {
  /** "vertical" separates left/right panes; "horizontal" separates top/bottom panes. */
  orientation: "vertical" | "horizontal";
  label: string;
  /** Called once when a pointer drag begins. */
  onDragStart?: () => void;
  /** Total pointer delta in pixels since drag start (+right for vertical, +down for horizontal). */
  onDrag: (deltaPx: number) => void;
  /** Called on drag end. */
  onDragEnd?: () => void;
  /** Keyboard step in pixels (+right / +down). */
  onStep?: (deltaPx: number) => void;
  /** Double-click resets to default size. */
  onReset?: () => void;
  testId?: string;
}

export function ResizeHandle({
  orientation,
  label,
  onDragStart,
  onDrag,
  onDragEnd,
  onStep,
  onReset,
  testId,
}: ResizeHandleProps) {
  const [dragging, setDragging] = useState(false);
  const startPosRef = useRef<number | null>(null);
  const isVertical = orientation === "vertical";

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    startPosRef.current = isVertical ? e.clientX : e.clientY;
    setDragging(true);
    onDragStart?.();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startPosRef.current === null) return;
    const pos = isVertical ? e.clientX : e.clientY;
    onDrag(pos - startPosRef.current);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startPosRef.current === null) return;
    startPosRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
    onDragEnd?.();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!onStep) return;
    const step = e.shiftKey ? 48 : 16;
    if (isVertical) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        onStep(-step);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onStep(step);
      }
    } else {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        onStep(-step);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        onStep(step);
      }
    }
    if (e.key === "Home" && onReset) {
      e.preventDefault();
      onReset();
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={label}
      title={`${label} (double-click to reset)`}
      data-testid={testId}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      className={cn(
        "group relative z-20 shrink-0 select-none touch-none bg-border transition-colors focus-visible:outline-none",
        isVertical ? "w-px cursor-col-resize" : "h-px cursor-row-resize",
        dragging ? "bg-accent" : "hover:bg-accent focus-visible:bg-accent",
      )}
    >
      {/* Expanded invisible hit target so the 1px divider is easy to grab. */}
      <div
        className={cn(
          "absolute",
          isVertical ? "inset-y-0 -left-1 -right-1" : "inset-x-0 -top-1 -bottom-1",
        )}
      />
      {/* Subtle visual highlight bar on hover/drag. */}
      <div
        className={cn(
          "pointer-events-none absolute transition-opacity",
          isVertical ? "inset-y-0 -left-0.5 w-[3px]" : "inset-x-0 -top-0.5 h-[3px]",
          dragging ? "bg-accent opacity-100" : "bg-accent/70 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
        )}
      />
    </div>
  );
}
