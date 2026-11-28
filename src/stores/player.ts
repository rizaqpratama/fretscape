import { createDemoSong } from "@/engine/music/demo-songs";
import { PlaybackController } from "@/features/player/playback-controller";

let controller: PlaybackController | null = null;

/** The one PlaybackController for the app (client-only). */
export function getController(): PlaybackController {
  if (typeof window === "undefined") throw new Error("PlaybackController is client-only");
  controller ??= new PlaybackController(createDemoSong());
  return controller;
}
