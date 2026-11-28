import type { FrameSource } from "@/components/fretboard/live-layer";
import { NoteIndex } from "@/engine/playback/note-index";
import type { Timeline } from "@/engine/playback/timeline";

export interface FrameState {
  songTime: number;
  /** Output seconds (also drives string wobble), so every frame is a pure function of its index. */
  clock: number;
  speed: number;
  playing: boolean;
}

export interface ExportFrameSource extends FrameSource {
  set(state: FrameState): void;
}

/** A deterministic time source for the export renderer: the exporter sets it before each frame. */
export function createExportFrameSource(timeline: Timeline): ExportFrameSource {
  let st: FrameState = { songTime: 0, clock: 0, speed: 1, playing: false };
  const indexes = new Map<string, NoteIndex>();
  return {
    set(s) {
      st = s;
    },
    songTime: () => st.songTime,
    clock: () => st.clock,
    speed: () => st.speed,
    playing: () => st.playing,
    noteIndex(trackId) {
      let ix = indexes.get(trackId);
      if (!ix) {
        const notes = timeline.byTrack.get(trackId);
        if (!notes) return undefined;
        ix = new NoteIndex(notes);
        indexes.set(trackId, ix);
      }
      return ix;
    },
  };
}
