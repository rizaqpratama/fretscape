/**
 * Minimal Standard MIDI File (SMF) reader and writer. Dependency-free, no path aliases
 * (scripts/make-fixtures.mjs imports it directly with Node's type stripping).
 */

export interface MidiNote {
  channel: number;
  midi: number;
  startTick: number;
  endTick: number;
  velocity: number;
}

export interface MidiTrack {
  name: string;
  notes: MidiNote[];
  /** Program (instrument) per channel, as last set before the first note. */
  programs: Record<number, number>;
}

export interface MidiFile {
  format: number;
  ppq: number;
  tracks: MidiTrack[];
  tempos: { tick: number; bpm: number }[];
  timeSignatures: { tick: number; numerator: number; denominator: number }[];
}

export class MidiParseError extends Error {}

class Reader {
  pos = 0;
  readonly data: Uint8Array;
  // No parameter properties: this file must stay runnable with Node's type stripping.
  constructor(data: Uint8Array) {
    this.data = data;
  }
  get eof() {
    return this.pos >= this.data.length;
  }
  u8(): number {
    if (this.pos >= this.data.length) throw new MidiParseError("Unexpected end of file");
    return this.data[this.pos++]!;
  }
  u16(): number {
    return (this.u8() << 8) | this.u8();
  }
  u32(): number {
    return ((this.u8() << 24) | (this.u8() << 16) | (this.u8() << 8) | this.u8()) >>> 0;
  }
  vlq(): number {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.u8();
      v = (v << 7) | (b & 0x7f);
      if (!(b & 0x80)) return v;
    }
    throw new MidiParseError("Invalid variable-length quantity");
  }
  str(n: number): string {
    let s = "";
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8());
    return s;
  }
  bytes(n: number): Uint8Array {
    if (this.pos + n > this.data.length) throw new MidiParseError("Unexpected end of file");
    const out = this.data.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
}

export function parseMidi(data: Uint8Array): MidiFile {
  const r = new Reader(data);
  if (r.str(4) !== "MThd") throw new MidiParseError("Not a MIDI file (missing MThd header)");
  const headerLen = r.u32();
  const format = r.u16();
  const ntrks = r.u16();
  const division = r.u16();
  r.pos += headerLen - 6;
  if (division & 0x8000) throw new MidiParseError("SMPTE-timed MIDI files are not supported");
  if (division === 0) throw new MidiParseError("Invalid ticks-per-quarter-note");

  const tracks: MidiTrack[] = [];
  const tempos: MidiFile["tempos"] = [];
  const timeSignatures: MidiFile["timeSignatures"] = [];

  for (let t = 0; t < ntrks && !r.eof; t++) {
    const id = r.str(4);
    const len = r.u32();
    const chunk = new Reader(r.bytes(len));
    if (id !== "MTrk") continue; // skip unknown chunks
    const track: MidiTrack = { name: "", notes: [], programs: {} };
    const open = new Map<number, { startTick: number; velocity: number }[]>();
    let tick = 0;
    let status = 0;
    while (!chunk.eof) {
      tick += chunk.vlq();
      let b = chunk.u8();
      if (b < 0x80) {
        if (!status) throw new MidiParseError("Running status without a previous status byte");
        chunk.pos--; // data byte: reuse running status
        b = status;
      } else if (b < 0xf0) {
        status = b;
      }
      const type = b & 0xf0;
      const ch = b & 0x0f;
      if (b === 0xff) {
        const meta = chunk.u8();
        const data = chunk.bytes(chunk.vlq());
        if (meta === 0x03 && !track.name) track.name = new TextDecoder().decode(data).trim();
        else if (meta === 0x51 && data.length === 3) {
          const us = (data[0]! << 16) | (data[1]! << 8) | data[2]!;
          if (us > 0) tempos.push({ tick, bpm: 60_000_000 / us });
        } else if (meta === 0x58 && data.length >= 2) {
          timeSignatures.push({ tick, numerator: data[0]!, denominator: 2 ** data[1]! });
        } else if (meta === 0x2f) break;
      } else if (b === 0xf0 || b === 0xf7) {
        chunk.bytes(chunk.vlq());
      } else if (type === 0x90 || type === 0x80) {
        const midi = chunk.u8() & 0x7f;
        const vel = chunk.u8() & 0x7f;
        const key = ch * 128 + midi;
        if (type === 0x90 && vel > 0) {
          const list = open.get(key) ?? [];
          list.push({ startTick: tick, velocity: vel });
          open.set(key, list);
        } else {
          const on = open.get(key)?.shift();
          if (on && tick > on.startTick) {
            track.notes.push({ channel: ch, midi, startTick: on.startTick, endTick: tick, velocity: on.velocity / 127 });
          }
        }
      } else if (type === 0xc0) {
        const program = chunk.u8() & 0x7f;
        if (!track.notes.some((n) => n.channel === ch)) track.programs[ch] = program;
      } else if (type === 0xd0) {
        chunk.u8();
      } else if (type === 0xa0 || type === 0xb0 || type === 0xe0) {
        chunk.u8();
        chunk.u8();
      } else {
        throw new MidiParseError(`Unknown MIDI event 0x${b.toString(16)}`);
      }
    }
    // Notes never switched off end at the last event of the track.
    for (const [key, list] of open) {
      for (const on of list) {
        if (tick > on.startTick) {
          track.notes.push({ channel: Math.floor(key / 128), midi: key % 128, startTick: on.startTick, endTick: tick, velocity: on.velocity / 127 });
        }
      }
    }
    track.notes.sort((a, b) => a.startTick - b.startTick || a.midi - b.midi);
    tracks.push(track);
  }
  return { format, ppq: division, tracks, tempos, timeSignatures };
}

// ── writer (used for original test fixtures; could back a future MIDI export) ─────────

export interface MidiWriteTrack {
  name: string;
  channel?: number;
  program?: number;
  notes: { midi: number; startTick: number; endTick: number; velocity?: number }[];
}

export function writeMidi(opts: {
  ppq: number;
  tempos?: { tick: number; bpm: number }[];
  timeSignatures?: { tick: number; numerator: number; denominator: number }[];
  tracks: MidiWriteTrack[];
}): Uint8Array {
  const out: number[] = [];
  const u32 = (v: number) => out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const vlq = (arr: number[], v: number) => {
    const bytes = [v & 0x7f];
    while ((v >>= 7)) bytes.unshift((v & 0x7f) | 0x80);
    arr.push(...bytes);
  };
  const chunk = (id: string, body: number[]) => {
    for (const c of id) out.push(c.charCodeAt(0));
    u32(body.length);
    out.push(...body);
  };
  chunk("MThd", [0, 1, 0, opts.tracks.length + 1, (opts.ppq >> 8) & 255, opts.ppq & 255]);

  type Ev = { tick: number; order: number; bytes: number[] };
  const encode = (events: Ev[], runningStatus: boolean) => {
    events.sort((a, b) => a.tick - b.tick || a.order - b.order);
    const body: number[] = [];
    let last = 0;
    let status = -1;
    for (const e of events) {
      vlq(body, e.tick - last);
      last = e.tick;
      const s = e.bytes[0]!;
      if (runningStatus && s < 0xf0 && s === status) body.push(...e.bytes.slice(1));
      else body.push(...e.bytes);
      status = s < 0xf0 ? s : -1;
    }
    vlq(body, 0);
    body.push(0xff, 0x2f, 0);
    return body;
  };

  const conductor: Ev[] = [];
  for (const t of opts.tempos ?? []) {
    const us = Math.round(60_000_000 / t.bpm);
    conductor.push({ tick: t.tick, order: 0, bytes: [0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255] });
  }
  for (const ts of opts.timeSignatures ?? []) {
    conductor.push({ tick: ts.tick, order: 0, bytes: [0xff, 0x58, 4, ts.numerator, Math.log2(ts.denominator), 24, 8] });
  }
  chunk("MTrk", encode(conductor, false));

  for (const t of opts.tracks) {
    const ch = t.channel ?? 0;
    const name = [...new TextEncoder().encode(t.name)];
    const evs: Ev[] = [{ tick: 0, order: 0, bytes: [0xff, 0x03, name.length, ...name] }];
    if (t.program !== undefined) evs.push({ tick: 0, order: 1, bytes: [0xc0 | ch, t.program] });
    for (const n of t.notes) {
      const vel = Math.max(1, Math.min(127, Math.round((n.velocity ?? 0.8) * 127)));
      // Note-off as note-on with velocity 0 (exercises running status in readers).
      evs.push({ tick: n.endTick, order: 2, bytes: [0x90 | ch, n.midi, 0] });
      evs.push({ tick: n.startTick, order: 3, bytes: [0x90 | ch, n.midi, vel] });
    }
    chunk("MTrk", encode(evs, true));
  }
  return new Uint8Array(out);
}
