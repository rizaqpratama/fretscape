import { midiToFrequency } from "../music/pitch";
import type { ScheduledNote } from "../playback/transport";
import type { AudioEngine, SoundBank } from "./audio-engine";
import { renderPluck } from "./karplus-strong";

interface SampleEntry {
  midi: number;
  buffer: AudioBuffer;
}

interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  startAt: number;
}

const BUFFER_SECONDS = 3.5;

/**
 * Web Audio implementation: Karplus-Strong buffers per pitch, one source node per note
 * (precisely cancellable), oscillator clicks for the metronome.
 *
 * Before the first user gesture there is no AudioContext; `now()` then falls back to
 * `performance.now()` so the UI clock still works, and nothing is audible.
 */
export class WebAudioGuitarEngine implements AudioEngine {
  private ctx: BaseAudioContext | null = null;
  /** True when rendering into an injected (offline) context, e.g. for video export. */
  private readonly offline: boolean;

  /**
   * @param opts.context render into this context instead of creating a real-time one (an
   *   `OfflineAudioContext` for exports). The engine then never resumes or closes it.
   */
  constructor(opts: { context?: BaseAudioContext } = {}) {
    this.offline = opts.context !== undefined;
    if (opts.context) {
      this.ctx = opts.context;
      this.buildGraph(opts.context);
    }
  }

  /** The real-time AudioContext (null before the first gesture, and for offline engines). */
  get context(): AudioContext | null {
    return this.offline ? null : (this.ctx as AudioContext | null);
  }
  private master: GainNode | null = null;
  private clickBus: GainNode | null = null;
  private readonly trackBuses = new Map<string, GainNode>();
  private readonly trackGains = new Map<string, number>();
  private readonly buffers = new Map<number, AudioBuffer>();
  private readonly sampleBanks = new Map<SoundBank, SampleEntry[]>();
  private readonly loadingBanks = new Map<SoundBank, Promise<void>>();
  private soundBank: SoundBank = "synth";
  private readonly pending = new Set<number>();
  private voices: Voice[] = [];
  private masterVolume = 0.8;
  private failed = false;
  readonly stats = { scheduledNotes: 0, scheduledClicks: 0 };

  get available(): boolean {
    return this.ctx !== null && this.ctx.state !== "closed";
  }

  async resume(): Promise<void> {
    if (this.offline) return;
    if (!this.ctx && !this.failed) {
      try {
        const Ctor =
          globalThis.AudioContext ??
          (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) throw new Error("Web Audio is not supported in this browser.");
        this.ctx = new Ctor({ latencyHint: "interactive" });
        this.buildGraph(this.ctx);
        for (const midi of this.pending) this.render(midi);
        this.pending.clear();
        if (this.soundBank !== "synth") void this.loadBank(this.soundBank);
      } catch (e) {
        this.failed = true;
        console.warn("[fretscape] audio unavailable, continuing silently:", e);
        return;
      }
    }
    if (this.ctx && this.ctx.state === "suspended") await (this.ctx as AudioContext).resume();
  }

  /**
   * The clock. Callers must not switch clocks mid-playback; the controller calls
   * `resume()` before the first `play()`, so playback always runs on the audio clock.
   */
  now(): number {
    return this.ctx ? this.ctx.currentTime : performance.now() / 1000;
  }

  outputLatency(): number {
    if (!this.ctx || this.offline) return 0;
    const rt = this.ctx as AudioContext & { outputLatency?: number };
    const out = rt.outputLatency;
    return (typeof out === "number" && out > 0 ? out : 0) + (rt.baseLatency || 0);
  }

  prepare(midiNotes: Iterable<number>): void {
    for (const m of midiNotes) {
      if (this.buffers.has(m)) continue;
      if (this.ctx) this.render(m);
      else this.pending.add(m);
    }
  }

  async setSoundBank(bank: SoundBank): Promise<void> {
    this.soundBank = bank;
    if (bank !== "synth" && this.ctx) await this.loadBank(bank);
  }

  private async loadBank(bank: SoundBank): Promise<void> {
    if (bank === "synth" || this.sampleBanks.has(bank)) return;
    const inflight = this.loadingBanks.get(bank);
    if (inflight) return inflight;
    const ctx = this.ctx;
    if (!ctx || typeof fetch !== "function") return;
    const task = (async () => {
      try {
        const res = await fetch(`/samples/${bank}/manifest.json`);
        if (!res.ok) return;
        const data = (await res.json()) as { samples: { midi: number; file: string }[] };
        const loaded: SampleEntry[] = [];
        await Promise.all(
          data.samples.map(async (s) => {
            const r = await fetch(`/samples/${bank}/${s.file}`);
            if (!r.ok) return;
            const arr = await r.arrayBuffer();
            const buffer = await ctx.decodeAudioData(arr);
            loaded.push({ midi: s.midi, buffer });
          }),
        );
        if (loaded.length > 0) {
          loaded.sort((a, b) => a.midi - b.midi);
          this.sampleBanks.set(bank, loaded);
        }
      } catch (e) {
        console.warn(`[fretscape] failed to load sample bank "${bank}", falling back to synth:`, e);
      } finally {
        this.loadingBanks.delete(bank);
      }
    })();
    this.loadingBanks.set(bank, task);
    return task;
  }

  private pickBuffer(pitch: number): { buffer: AudioBuffer; baseRate: number; sampled: boolean } {
    if (this.soundBank !== "synth") {
      const bank = this.sampleBanks.get(this.soundBank);
      if (bank && bank.length > 0) {
        let best = bank[0]!;
        let bestDist = Math.abs(best.midi - pitch);
        for (let i = 1; i < bank.length; i++) {
          const d = Math.abs(bank[i]!.midi - pitch);
          if (d < bestDist) {
            best = bank[i]!;
            bestDist = d;
          }
        }
        return { buffer: best.buffer, baseRate: Math.pow(2, (pitch - best.midi) / 12), sampled: true };
      }
    }
    return { buffer: this.buffers.get(pitch) ?? this.render(pitch), baseRate: 1, sampled: false };
  }

  scheduleNote({ note, startAt, releaseAt, glide, bend, vibrato }: ScheduledNote): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const pitch = note.audio.soundingMidi ?? note.midi;
    const { buffer, baseRate, sampled } = this.pickBuffer(pitch);
    const bus = this.busFor(note.trackId);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    if (note.audio.softAttack && sampled) {
      // Legato (hammer-on / pull-off): warmer tone without the bright pick transient.
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 2400;
      src.connect(lp).connect(gain).connect(bus);
    } else {
      src.connect(gain).connect(bus);
    }

    const t0 = Math.max(startAt, ctx.currentTime);
    const level = (sampled ? 0.55 : 0.32) * note.velocity * (note.audio.softAttack ? (sampled ? 0.78 : 0.6) : 1);
    if (note.audio.softAttack) {
      // No pick attack: ramp in smoothly (and on samples, start past the recorded pick transient).
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(level, t0 + (sampled ? 0.025 : 0.012));
    } else {
      gain.gain.setValueAtTime(level, t0);
    }
    let release = Math.max(releaseAt, t0 + 0.03);
    if (note.audio.damped) release = Math.min(release, t0 + 0.18);
    gain.gain.setTargetAtTime(0, release, 0.035);

    // Pitch automation, in time order and never overlapping: bend → vibrato → slide glide.
    const rate = src.playbackRate;
    let base = baseRate;
    rate.setValueAtTime(baseRate, t0);
    if (bend && bend.peakAt > bend.startAt) {
      base = baseRate * Math.pow(2, bend.semitones / 12);
      rate.setValueAtTime(baseRate, Math.max(bend.startAt, t0));
      rate.linearRampToValueAtTime(base, Math.max(bend.peakAt, t0 + 0.01));
    }
    if (vibrato && vibrato.endAt - vibrato.startAt > 0.05) {
      const from = Math.max(vibrato.startAt, t0 + 0.02, bend ? bend.peakAt + 0.005 : 0);
      const dur = vibrato.endAt - from;
      if (dur > 0.05) {
        const points = Math.max(8, Math.ceil(dur * vibrato.rateHz * 16));
        const curve = new Float32Array(points);
        for (let i = 0; i < points; i++) {
          const t = (i / (points - 1)) * dur;
          // Ease in over the first 150 ms so the vibrato does not start abruptly.
          const ease = Math.min(1, t / 0.15);
          curve[i] = base * Math.pow(2, (vibrato.depth * ease * Math.sin(2 * Math.PI * vibrato.rateHz * t)) / 12);
        }
        rate.setValueCurveAtTime(curve, from, dur);
      }
    }
    if (glide && glide.endAt > glide.startAt) {
      const ratio = base * Math.pow(2, (glide.toMidi - note.midi) / 12);
      const from = Math.max(glide.startAt, t0, vibrato ? vibrato.endAt + 0.005 : 0);
      rate.setValueAtTime(base, from);
      rate.exponentialRampToValueAtTime(ratio, Math.max(glide.endAt, from + 0.01));
    }
    // On sampled hammer-ons/pull-offs, skip the first ~65 ms pick transient so it sounds legato.
    const offset = note.audio.softAttack && sampled && buffer.duration > 0.25 ? 0.065 : 0;
    src.start(t0, offset);
    src.stop(release + 0.3);
    const voice: Voice = { src, gain, startAt: t0 };
    this.voices.push(voice);
    src.onended = () => {
      gain.disconnect();
      this.voices = this.voices.filter((v) => v !== voice);
    };
    this.stats.scheduledNotes++;
  }

  scheduleClick(at: number, accent: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.clickBus) return;
    const t0 = Math.max(at, ctx.currentTime);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(accent ? 1760 : 1175, t0);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(accent ? 0.5 : 0.32, t0 + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.06);
    osc.connect(gain).connect(this.clickBus);
    osc.start(t0);
    osc.stop(t0 + 0.08);
    const voice: Voice = { src: osc as unknown as AudioBufferSourceNode, gain, startAt: t0 };
    this.voices.push(voice);
    osc.onended = () => {
      gain.disconnect();
      this.voices = this.voices.filter((v) => v !== voice);
    };
    this.stats.scheduledClicks++;
  }

  cancelFrom(at: number): void {
    const keep: Voice[] = [];
    for (const v of this.voices) {
      if (v.startAt >= at - 1e-4) {
        try {
          v.src.onended = null;
          v.src.stop();
        } catch {
          /* already stopped */
        }
        v.gain.disconnect();
      } else keep.push(v);
    }
    this.voices = keep;
  }

  releaseAll(at: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = Math.max(at, ctx.currentTime);
    for (const v of this.voices) {
      const g = v.gain.gain as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
      if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
      else g.cancelScheduledValues(t);
      g.setTargetAtTime(0, t, 0.015);
      try {
        v.src.stop(t + 0.12);
      } catch {
        /* already stopped */
      }
    }
  }

  setTrackGain(trackId: string, gain: number): void {
    this.trackGains.set(trackId, gain);
    const bus = this.trackBuses.get(trackId);
    if (bus && this.ctx) bus.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.01);
  }

  setMasterVolume(volume: number): void {
    this.masterVolume = volume;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.02);
  }

  dispose(): void {
    this.cancelFrom(-Infinity);
    if (!this.offline) void (this.ctx as AudioContext | null)?.close();
    this.ctx = null;
    this.trackBuses.clear();
    this.buffers.clear();
  }

  // ── internals ────────────────────────────────────────────────────────────

  private buildGraph(ctx: BaseAudioContext): void {
    this.master = ctx.createGain();
    this.master.gain.value = this.masterVolume;
    // Gentle "body": low-mid warmth, tamed highs, a limiter-ish compressor.
    const body = ctx.createBiquadFilter();
    body.type = "peaking";
    body.frequency.value = 220;
    body.Q.value = 0.9;
    body.gain.value = 3;
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 6500;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 4;
    this.master.connect(body).connect(tone).connect(comp).connect(ctx.destination);
    this.clickBus = ctx.createGain();
    this.clickBus.gain.value = 0.8;
    this.clickBus.connect(comp);
  }

  private busFor(trackId: string): GainNode {
    let bus = this.trackBuses.get(trackId);
    if (!bus) {
      bus = this.ctx!.createGain();
      bus.gain.value = this.trackGains.get(trackId) ?? 1;
      bus.connect(this.master!);
      this.trackBuses.set(trackId, bus);
    }
    return bus;
  }

  private render(midi: number): AudioBuffer {
    const ctx = this.ctx!;
    const data = renderPluck(midiToFrequency(midi), ctx.sampleRate, BUFFER_SECONDS, { seed: midi * 7919 + 1 });
    const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    this.buffers.set(midi, buffer);
    return buffer;
  }
}
