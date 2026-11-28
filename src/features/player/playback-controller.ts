import type { AudioEngine } from "@/engine/audio/audio-engine";
import { WebAudioGuitarEngine } from "@/engine/audio/web-audio-engine";
import type { Song } from "@/engine/music/schema";
import { NoteIndex } from "@/engine/playback/note-index";
import { compileTimeline, firstPerformance, measureAtTime, performanceRange, type Timeline } from "@/engine/playback/timeline";
import { Transport, type TransportPosition, type TransportStatus } from "@/engine/playback/transport";
import { createTicker } from "@/lib/ticker";

export interface MixState {
  mutedTrackIds: readonly string[];
  soloTrackIds: readonly string[];
}

/**
 * Owns the one Transport, the AudioEngine and the compiled Timeline. UI code talks to this
 * object; it never creates clocks of its own.
 */
export class PlaybackController {
  readonly engine: AudioEngine;
  private transport: Transport;
  private timeline: Timeline;
  private indexes = new Map<string, NoteIndex>();
  private stopTicker: (() => void) | null = null;
  private mix: MixState = { mutedTrackIds: [], soloTrackIds: [] };
  private statusListeners = new Set<(s: TransportStatus) => void>();

  constructor(song: Song, engine: AudioEngine = new WebAudioGuitarEngine()) {
    this.engine = engine;
    this.timeline = compileTimeline(song);
    this.transport = new Transport(this.timeline, engine);
    this.transport.onStatusChange((s) => this.handleStatus(s));
    this.rebuildIndexes();
    this.prepareAudio();
  }

  // ── song ──────────────────────────────────────────────────────────────────

  load(song: Song): void {
    this.timeline = compileTimeline(song);
    this.transport.setTimeline(this.timeline);
    this.rebuildIndexes();
    this.prepareAudio();
    this.applyMix();
  }

  get currentTimeline(): Timeline {
    return this.timeline;
  }

  noteIndex(trackId: string): NoteIndex | undefined {
    return this.indexes.get(trackId);
  }

  // ── transport ─────────────────────────────────────────────────────────────

  get status(): TransportStatus {
    return this.transport.status;
  }

  onStatusChange(cb: (s: TransportStatus) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  /** Must be called from a user gesture (click / key press) so audio may start. */
  async play(): Promise<void> {
    await this.engine.resume();
    this.transport.play();
  }

  pause(): void {
    this.transport.pause();
  }

  stop(): void {
    this.transport.stop();
  }

  async togglePlay(): Promise<void> {
    if (this.transport.status === "playing") this.pause();
    else await this.play();
  }

  seek(time: number): void {
    this.transport.seek(time);
  }

  /** Go to a written measure (its first performance when the song has repeats). */
  seekMeasure(writtenIndex: number): void {
    const last = this.timeline.song.measures.length - 1;
    const m = firstPerformance(this.timeline, Math.max(0, Math.min(writtenIndex, last)));
    if (m) this.transport.seek(m.start);
  }

  /** Step through measures in performance order (so repeats are followed). */
  stepMeasure(delta: number): void {
    const cur = measureAtTime(this.timeline, this.position().time);
    // "Previous" from inside a measure goes to its start first, like most players.
    const pos = this.position().time;
    const ms = this.timeline.measures;
    const target = delta < 0 && pos - cur.start > 0.25 ? cur : ms[Math.max(0, Math.min(cur.index + delta, ms.length - 1))];
    if (target) this.transport.seek(target.start);
  }

  setSpeed(speed: number): void {
    this.transport.setSpeed(speed);
  }

  setMetronome(on: boolean): void {
    this.transport.setMetronome(on);
  }

  setCountIn(on: boolean): void {
    this.transport.setCountIn(on);
  }

  /** Inclusive measure range, or null to clear. */
  setLoopMeasures(range: { startMeasure: number; endMeasure: number } | null, enabled: boolean): void {
    if (!range) {
      this.transport.setLoop(null, false);
      return;
    }
    // Written measures → their (first) performance, so loops inside repeats work.
    const r = performanceRange(this.timeline, range.startMeasure, range.endMeasure);
    if (!r) {
      this.transport.setLoop(null, false);
      return;
    }
    this.transport.setLoop({ start: r.first.start, end: r.last.end }, enabled);
  }

  setMasterVolume(v: number): void {
    this.engine.setMasterVolume(v);
  }

  setMix(mix: MixState): void {
    this.mix = mix;
    this.applyMix();
  }

  isAudible(trackId: string): boolean {
    if (this.tempMuted.has(trackId)) return false;
    const { mutedTrackIds, soloTrackIds } = this.mix;
    if (soloTrackIds.length > 0) return soloTrackIds.includes(trackId);
    return !mutedTrackIds.includes(trackId);
  }

  /** Temporary mutes that are not part of the project (e.g. the track being scored). */
  private tempMuted = new Set<string>();
  setTemporaryMute(trackIds: readonly string[]): void {
    this.tempMuted = new Set(trackIds);
    this.applyMix();
  }

  /** The playback AudioContext (after the first `play()`/`resume`), for microphone analysis. */
  async audioContext(): Promise<AudioContext | null> {
    await this.engine.resume();
    return this.engine.context ?? null;
  }

  /** Song time at an audio-clock time (handles speed, loops and count-in). */
  songTimeAt(clockTime: number): number {
    return this.transport.position(clockTime).time;
  }

  // ── one-shot previews (chord explorer) ────────────────────────────────────

  /** Audio-clock time of the last preview strum (for string-vibration visuals). */
  lastPreviewAt = -Infinity;

  /**
   * Strum notes once, low string to high. Not timeline playback: the song is paused and the
   * notes are scheduled directly on the same audio clock, so there is still only one clock.
   */
  async previewChord(notes: readonly { midi: number; string: number }[], strumSeconds = 0.035): Promise<void> {
    await this.engine.resume();
    if (this.transport.status === "playing") this.transport.pause();
    const now = this.engine.now();
    this.engine.cancelFrom(now);
    this.engine.releaseAll(now);
    this.engine.prepare(notes.map((n) => n.midi));
    const ordered = [...notes].sort((a, b) => b.string - a.string); // low string first
    const start = now + 0.03;
    this.lastPreviewAt = start;
    ordered.forEach((n, i) => {
      const at = start + i * strumSeconds;
      this.engine.scheduleNote({
        note: {
          id: `preview-${n.string}`,
          sourceId: `preview-${n.string}`,
          writtenTick: 0,
          trackId: "__preview__",
          string: n.string,
          fret: 0,
          midi: n.midi,
          startTick: 0,
          endTick: 0,
          start: 0,
          end: 0,
          velocity: 0.75,
          techniques: [],
          audio: { silent: false, softAttack: false, sustainUntil: 0, damped: false },
        },
        startAt: at,
        releaseAt: at + 2.5,
      });
    });
  }

  // ── time ──────────────────────────────────────────────────────────────────

  /** Scheduling position (what is being sent to the audio hardware now). */
  position(): TransportPosition {
    return this.transport.position();
  }

  /** What the listener hears right now: compensates output latency. Use for all visuals. */
  visualPosition(): TransportPosition {
    return this.transport.position(this.engine.now() - this.engine.outputLatency());
  }

  get speed(): number {
    return this.transport.speed;
  }

  /** Keep the scheduler fed from the animation loop too (cheap, idempotent). */
  pump(): void {
    this.transport.pump();
  }

  dispose(): void {
    this.transport.stop();
    this.stopTicker?.();
    this.engine.dispose();
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private handleStatus(s: TransportStatus): void {
    if (s === "playing" && !this.stopTicker) {
      this.stopTicker = createTicker(() => this.transport.pump());
    } else if (s !== "playing" && this.stopTicker) {
      this.stopTicker();
      this.stopTicker = null;
    }
    for (const l of this.statusListeners) l(s);
  }

  private applyMix(): void {
    this.transport.setAudibleFilter((id) => this.isAudible(id));
    for (const t of this.timeline.song.tracks) this.engine.setTrackGain(t.id, this.isAudible(t.id) ? 1 : 0);
  }

  private rebuildIndexes(): void {
    this.indexes = new Map([...this.timeline.byTrack].map(([id, notes]) => [id, new NoteIndex(notes)]));
  }

  private prepareAudio(): void {
    this.engine.prepare(new Set(this.timeline.notes.map((n) => n.audio.soundingMidi ?? n.midi)));
  }
}
