// Turns a patch into files: the bytes of a .wav or a .mid. DOM-free; the page
// renders the audio and does the downloading.

import {
  CHORDS,
  Motion,
  NOTES,
  OCTAVES,
  type Params,
  mod,
} from "./shepard-core.js";
import { MidiOut, type MidiSettings } from "./shepard-midi.js";

export const EXPORT_RATE = 48000;

const ascii = (text: string): number[] =>
  [...text].map((c) => c.charCodeAt(0) & 127);

/** e.g. the-metabasis-Csharp-minor-9-30s */
export const exportName = (params: Params, seconds: number): string => {
  const chord = CHORDS.find(([, mask]) => mask === params.chord)?.[0];
  const root = NOTES[params.root].replace("♯", "sharp");
  return ["the-metabasis", root, chord ?? "custom", `${seconds}s`]
    .join("-")
    .replace(/ /g, "-");
};

// --- wav -----------------------------------------------------------------------

/** The gain that brings the loudest sample to -1 dBFS. */
export const peakGain = (channels: Float32Array[]): number => {
  let peak = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      const size = Math.abs(channel[i]);
      if (size > peak) peak = size;
    }
  }
  return peak > 1e-6 ? 10 ** (-1 / 20) / peak : 1;
};

/** 24-bit PCM. */
export const encodeWav = (
  channels: Float32Array[],
  rate: number,
  gain = 1,
): Uint8Array<ArrayBuffer> => {
  const frames = channels[0].length;
  const frameSize = channels.length * 3;
  const size = frames * frameSize;
  // chunks are padded to an even length
  const bytes = new Uint8Array(44 + size + (size % 2));
  const view = new DataView(bytes.buffer);
  bytes.set(ascii("RIFF"), 0);
  view.setUint32(4, bytes.length - 8, true);
  bytes.set(ascii("WAVEfmt "), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * frameSize, true);
  view.setUint16(32, frameSize, true);
  view.setUint16(34, 24, true);
  bytes.set(ascii("data"), 36);
  view.setUint32(40, size, true);

  let at = 44;
  for (let i = 0; i < frames; i++) {
    for (const channel of channels) {
      const x = Math.max(-1, Math.min(1, channel[i] * gain));
      const value = Math.round(x * 8388607);
      bytes[at++] = value;
      bytes[at++] = value >> 8;
      bytes[at++] = value >> 16;
    }
  }
  return bytes;
};

// --- midi ----------------------------------------------------------------------

/** At 120 bpm a second is two beats. */
const TICKS_PER_BEAT = 960;
const TICKS_PER_SECOND = TICKS_PER_BEAT * 2;

type Event = [tick: number, bytes: number[]];

const variableLength = (value: number): number[] => {
  const bytes = [value & 127];
  while ((value >>= 7)) bytes.unshift((value & 127) | 128);
  return bytes;
};

const uint32 = (n: number): number[] => [n >>> 24, n >>> 16, n >>> 8, n];

const track = (name: string, events: Event[], end: number): number[] => {
  const body = [0, 0xff, 0x03, name.length, ...ascii(name)];
  let last = 0;
  for (const [tick, bytes] of [...events, [end, [0xff, 0x2f, 0]] as Event]) {
    body.push(...variableLength(tick - last), ...bytes);
    last = tick;
  }
  return [...ascii("MTrk"), ...uint32(body.length), ...body];
};

/** The same notes the live output would send, starting from the root. */
export const encodeMidi = (
  params: Params,
  settings: MidiSettings,
  seconds: number,
): Uint8Array<ArrayBuffer> => {
  const end = Math.round(seconds * TICKS_PER_SECOND);
  const events = new Map<number, Event[]>();
  let tick = 0;
  const out = new MidiOut((bytes) => {
    const channel = bytes[0] & 15;
    if (!events.has(channel)) events.set(channel, []);
    events.get(channel)!.push([tick, bytes]);
  }, settings);

  // step exactly as the synth does, so the .mid lines up with the .wav
  const block = 128 / EXPORT_RATE;
  const motion = new Motion(params.root);
  let step = NaN;
  for (let i = 0; i * block < seconds; i++) {
    tick = Math.round(i * block * TICKS_PER_SECOND);
    motion.advance(block, params);
    const next = mod(Math.round(motion.goal * 12), OCTAVES * 12);
    // notes land on time; bends need no more than about 100 a second
    if (next !== step || (settings.mode === "bend" && i % 4 === 0)) {
      out.update(motion.goal, params);
      step = next;
    }
  }
  tick = end;
  out.silence();

  // one track per channel: a DAW track carries a single stream of bends
  const tempo: Event[] = [
    [0, [0xff, 0x51, 3, 0x07, 0xa1, 0x20]],
    [0, [0xff, 0x58, 4, 4, 2, 24, 8]],
  ];
  const tracks = [...events.values()].map((list, i) =>
    track(
      i ? `The Metabasis ${i + 1}` : "The Metabasis",
      i ? list : [...tempo, ...list],
      end,
    ),
  );
  return Uint8Array.from([
    ...ascii("MThd"),
    ...uint32(6),
    ...[0, tracks.length > 1 ? 1 : 0],
    ...[0, tracks.length],
    ...[TICKS_PER_BEAT >> 8, TICKS_PER_BEAT & 255],
    ...tracks.flat(),
  ]);
};
