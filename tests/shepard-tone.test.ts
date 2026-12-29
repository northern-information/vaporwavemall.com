import { describe, expect, it } from "vitest";
import {
  BASE_HZ,
  Motion,
  OCTAVES,
  type Params,
  ShepardSynth,
  bell,
  chordMask,
  decodeParams,
  defaults,
  encodeParams,
  fromUnit,
  mod,
  toUnit,
} from "../src/ts/lib/shepard-core";
import {
  EXPORT_RATE,
  encodeMidi,
  encodeWav,
  exportName,
  peakGain,
} from "../src/ts/lib/shepard-export";
import {
  MidiOut,
  type MidiSettings,
  chordNotes,
} from "../src/ts/lib/shepard-midi";

const RATE = 48000;

const patch = (changes: Partial<Params>): Params => ({
  ...defaults(),
  ...changes,
});

/** one bare sine partial per octave, nothing moving */
const plain: Partial<Params> = {
  chord: chordMask(0),
  dir: 0,
  sine: 1,
  saw: 0,
  detune: 0,
  drive: 0,
  wow: 0,
  lfoDepth: 0,
  resonance: 0,
  cutoff: 16000,
};

const seeded = (): (() => number) => {
  let s = 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

const render = (synth: ShepardSynth, seconds: number): Float32Array => {
  const blocks = Math.ceil((seconds * RATE) / 128);
  const out = new Float32Array(blocks * 128);
  const right = new Float32Array(128);
  for (let b = 0; b < blocks; b++) {
    synth.render(out.subarray(b * 128, (b + 1) * 128), right);
  }
  return out;
};

const rms = (x: Float32Array): number =>
  Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

/** Hann-windowed amplitude at one frequency */
const amplitude = (x: Float32Array, hz: number): number => {
  let re = 0;
  let im = 0;
  for (let i = 0; i < x.length; i++) {
    const w = 1 - Math.cos((2 * Math.PI * i) / x.length);
    re += w * x[i] * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += w * x[i] * Math.sin((2 * Math.PI * hz * i) / RATE);
  }
  return (2 * Math.hypot(re, im)) / x.length;
};

const run = (motion: Motion, params: Params, seconds: number): void => {
  for (let i = 0; i < seconds * 375; i++) motion.advance(1 / 375, params);
};

const apart = (a: number, b: number): number =>
  Math.abs(mod(a - b + 0.5, 1) - 0.5);

describe("shepard tone parameters", () => {
  it("round-trips through the url hash", () => {
    const p = patch({ root: 3, chord: chordMask(0, 5, 10), dir: -1, saw: 0 });
    expect(decodeParams(encodeParams(p))).toEqual(p);
    expect(encodeParams(defaults())).toBe("");
  });

  it("survives a hostile hash", () => {
    const p = decodeParams("root=99&chord=0&cutoff=NaN&speed=&dir=0.4&x=1");
    expect(p.root).toBe(11);
    expect(p.chord).toBe(1);
    expect(p.cutoff).toBe(defaults().cutoff);
    expect(p.speed).toBe(defaults().speed);
    expect(p.dir).toBe(0);
  });

  it("maps log sliders both ways", () => {
    expect(fromUnit("cutoff", toUnit("cutoff", 440))).toBeCloseTo(440);
    expect(fromUnit("cutoff", 0)).toBe(40);
    expect(fromUnit("cutoff", 1)).toBeCloseTo(16000);
  });
});

describe("shepard tone motion", () => {
  it("is silent at both ends of the window, where partials wrap", () => {
    expect(bell(0, 0, 3)).toBe(0);
    expect(bell(OCTAVES, OCTAVES, 3)).toBeCloseTo(0);
  });

  it("rises at the set speed and never leaves the window", () => {
    const motion = new Motion(0);
    const p = patch({ root: 0, dir: 1, speed: 12 });
    run(motion, p, 1);
    const from = motion.position;
    run(motion, p, 1);
    expect(motion.position - from).toBeCloseTo(1, 2);
    run(motion, p, 30);
    expect(motion.position).toBeGreaterThanOrEqual(0);
    expect(motion.position).toBeLessThan(OCTAVES);
  });

  it("falls through zero without a jump", () => {
    const motion = new Motion(0);
    const p = patch({ root: 0, dir: -1, speed: 24 });
    let last = motion.position;
    for (let i = 0; i < 4000; i++) {
      motion.advance(1 / 375, p);
      const moved = mod(last - motion.position + 1, OCTAVES) - 1;
      expect(Math.abs(moved)).toBeLessThan(0.01);
      last = motion.position;
    }
  });

  it("goes the short way round to a new root, and holds there", () => {
    const motion = new Motion(0);
    run(motion, patch({ root: 11, dir: 0 }), 1);
    expect(mod(motion.position, 1)).toBeCloseTo(11 / 12, 4);
    expect(motion.position).toBeGreaterThan(OCTAVES - 1);
  });

  it("settles back onto the root when held", () => {
    const motion = new Motion(4);
    run(motion, patch({ root: 4, dir: 1, speed: 2 }), 3.3);
    run(motion, patch({ root: 4, dir: 0 }), 1);
    expect(apart(motion.position, 4 / 12)).toBeLessThan(1e-4);
  });

  it("jumps by whole strides", () => {
    const motion = new Motion(0);
    const p = patch({ root: 0, dir: 1, speed: 6, stride: 3 });
    const seen = new Set<number>();
    for (let i = 0; i < 375 * 3.1; i++) {
      const last = motion.position;
      motion.advance(1 / 375, p);
      if (Math.abs(motion.position - last) < 1e-6) {
        seen.add(Math.round(motion.position * 12 * 100) / 100);
      }
    }
    expect([...seen]).toEqual([0, 3, 6, 9, 12, 15]);
  });

  it("picks up mid-glide where it left off", () => {
    const motion = new Motion(0, 3.3);
    motion.advance(1 / 375, patch({ root: 0, dir: 1, speed: 0.05 }));
    expect(motion.position).toBeCloseTo(3.3, 3);
  });
});

describe("shepard tone synth", () => {
  it("plays the root in every octave, and nothing between", () => {
    const synth = new ShepardSynth(RATE, patch({ ...plain, root: 9 }));
    render(synth, 0.3);
    const x = render(synth, 1);
    for (const hz of [110, 220, 440, 880]) {
      expect(amplitude(x, hz)).toBeGreaterThan(0.02);
      expect(amplitude(x, hz * 1.5)).toBeLessThan(0.001);
    }
  });

  it("plays every chord tone", () => {
    const chord = chordMask(0, 4, 7);
    const synth = new ShepardSynth(RATE, patch({ ...plain, root: 0, chord }));
    render(synth, 0.5);
    const x = render(synth, 1);
    for (const semitone of [0, 4, 7]) {
      const hz = BASE_HZ * 2 ** (4 + semitone / 12);
      expect(amplitude(x, hz)).toBeGreaterThan(0.02);
    }
    expect(amplitude(x, BASE_HZ * 2 ** (4 + 2 / 12))).toBeLessThan(0.002);
  });

  it("keeps an even loudness through a whole octave of glide", () => {
    const p = patch({ ...plain, dir: 1, speed: 6 });
    const synth = new ShepardSynth(RATE, p, 0, seeded());
    render(synth, 0.5);
    const levels = Array.from({ length: 8 }, () => rms(render(synth, 0.25)));
    expect(Math.max(...levels) / Math.min(...levels)).toBeLessThan(1.25);
  });

  it("does not click when the root, chord or filter changes", () => {
    const p = patch({ ...plain, root: 0, cutoff: 2000 });
    const synth = new ShepardSynth(RATE, p, 0, seeded());
    const jolt = (x: Float32Array): number => {
      let most = 0;
      for (let i = 2; i < x.length; i++) {
        most = Math.max(most, Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]));
      }
      return most;
    };
    render(synth, 0.5);
    const calm = jolt(render(synth, 0.5));
    synth.set({ ...p, root: 6, chord: chordMask(0, 4, 7), cutoff: 1500 });
    expect(jolt(render(synth, 0.5))).toBeLessThan(calm * 3);
  });

  it("stays finite and in range at the extremes", () => {
    const loud = patch({
      chord: 4095,
      speed: 24,
      sine: 1,
      triangle: 1,
      saw: 1,
      pulse: 1,
      noise: 1,
      pulseWidth: 0.05,
      detune: 100,
      resonance: 1,
      lfoRate: 12,
      lfoDepth: 4,
      width: 3,
      drive: 1,
      wow: 1,
      spread: 1,
    });
    for (const filter of [0, 1, 2, 3]) {
      const synth = new ShepardSynth(RATE, { ...loud, filter });
      const x = render(synth, 0.4);
      expect(x.every((v) => Math.abs(v) <= 1)).toBe(true);
      expect(rms(x)).toBeGreaterThan(0.01);
    }
  });

  it("is silent with every wave turned down", () => {
    const synth = new ShepardSynth(RATE, patch({ sine: 0, saw: 0 }));
    expect(rms(render(synth, 0.2))).toBe(0);
  });
});

describe("shepard tone midi", () => {
  /** a pretend synth: which notes are sounding, and every message sent */
  const listen = (settings: Partial<MidiSettings> = {}) => {
    const sounding = new Set<string>();
    const log: number[][] = [];
    const out = new MidiOut(
      (bytes) => {
        log.push(bytes);
        const key = `${bytes[0] & 15}:${bytes[1]}`;
        if (bytes[0] >> 4 === 9) {
          expect(sounding.has(key)).toBe(false);
          sounding.add(key);
        }
        if (bytes[0] >> 4 === 8) expect(sounding.delete(key)).toBe(true);
      },
      { mode: "steps", channel: 0, voices: 64, ...settings },
    );
    return { out, sounding, log };
  };
  const pitches = (sounding: Set<string>): number[] =>
    [...sounding].map((key) => Number(key.split(":")[1])).sort((a, b) => a - b);

  it("puts A at 440 Hz on note 69, loudest by the bell's centre", () => {
    const p = patch({ chord: chordMask(0), center: 440 });
    const notes = chordNotes(9, p, 64);
    expect([...notes.keys()].every((n) => n % 12 === 9)).toBe(true);
    expect([...notes][0]).toEqual([69, 127]);
  });

  it("keeps the loudest notes when voices are limited", () => {
    const p = patch({ chord: chordMask(0, 4, 7), center: 440 });
    const few = [...chordNotes(0, p, 4).values()];
    const all = [...chordNotes(0, p, 64).values()];
    expect(few).toEqual(all.slice(0, 4));
  });

  it("moves the whole chord by a semitone per step, across the wrap", () => {
    const { out, sounding } = listen();
    const p = patch({ chord: chordMask(0, 4, 7) });
    for (const step of [118, 119, 120, 1, 0, -1]) {
      out.update(step / 12, p);
      const root = mod(step, 12);
      const heard = new Set(pitches(sounding).map((n) => mod(n - root, 12)));
      expect(heard).toEqual(new Set([0, 4, 7]));
    }
  });

  it("only sends when something changes", () => {
    const { out, log } = listen();
    out.update(1, patch({}));
    const sent = log.length;
    out.update(1.001, patch({}));
    expect(log.length).toBe(sent);
  });

  it("adds and drops single notes when the chord is edited", () => {
    const { out, sounding, log } = listen();
    out.update(1, patch({ chord: chordMask(0, 7) }));
    const before = log.length;
    out.update(1, patch({ chord: chordMask(0, 4) }));
    const changed = log.slice(before).map((bytes) => bytes[1] % 12);
    expect(new Set(changed)).toEqual(new Set([4, 7]));
    expect(new Set(pitches(sounding).map((n) => n % 12))).toEqual(
      new Set([0, 4]),
    );
  });

  it("bends smoothly, alternating two channels", () => {
    const { out, log } = listen({ mode: "bend", channel: 15 });
    const p = patch({ chord: chordMask(0) });
    const bend = new Map<number, number>();
    const heard: number[] = [];
    let read = 0;
    const channels = new Set<number>();
    for (let i = 0; i <= 240; i++) {
      out.update(4 + i / 960, p);
      let note = NaN;
      for (; read < log.length; read++) {
        const [status, a, b] = log[read];
        if (status >> 4 === 14) bend.set(status & 15, a + b * 128);
        if (status >> 4 === 9 && a >= 60 && a < 72) {
          note = a;
          channels.add(status & 15);
          expect(bend.has(status & 15)).toBe(true);
          heard.push(note + ((bend.get(status & 15)! - 8192) / 8192) * 2);
        }
      }
      if (!Number.isNaN(note)) {
        expect(heard[heard.length - 1]).toBeCloseTo(60 + i / 80, 2);
      }
    }
    expect(heard.length).toBe(4);
    expect(channels).toEqual(new Set([15, 0]));
  });

  it("leaves nothing sounding after silence", () => {
    for (const mode of ["steps", "bend"] as const) {
      const { out, sounding } = listen({ mode });
      for (let i = 0; i < 300; i++) out.update(i / 50, patch({}));
      expect(sounding.size).toBeGreaterThan(0);
      out.silence();
      expect(sounding.size).toBe(0);
    }
  });

  it("jumps a whole stride at once, with no notes in between", () => {
    const motion = new Motion(0);
    const p = patch({ root: 0, dir: 1, speed: 6, stride: 3 });
    const steps = new Set<number>();
    for (let i = 0; i < 375 * 3.1; i++) {
      motion.advance(1 / 375, p);
      steps.add(Math.round(motion.goal * 1200) / 100);
    }
    expect([...steps]).toEqual([0, 3, 6, 9, 12, 15, 18].slice(0, steps.size));
    expect(steps.size).toBeGreaterThan(5);
  });
});

describe("shepard tone export", () => {
  const text = (bytes: Uint8Array, at: number, n = 4): string =>
    String.fromCharCode(...bytes.subarray(at, at + n));

  /** a small, strict .mid reader */
  const readMidi = (bytes: Uint8Array) => {
    const view = new DataView(bytes.buffer);
    expect(text(bytes, 0)).toBe("MThd");
    const [format, count, ppq] = [8, 10, 12].map((at) => view.getUint16(at));
    const tracks = [];
    let at = 14;
    for (let t = 0; t < count; t++) {
      expect(text(bytes, at)).toBe("MTrk");
      const end = at + 8 + view.getUint32(at + 4);
      at += 8;
      const events: { tick: number; bytes: number[] }[] = [];
      let tick = 0;
      const variable = (): number => {
        let value = 0;
        for (;;) {
          const byte = bytes[at++];
          value = value * 128 + (byte & 127);
          if (byte < 128) return value;
        }
      };
      while (at < end) {
        tick += variable();
        const status = bytes[at];
        expect(status).toBeGreaterThan(127);
        const from = at;
        if (status === 0xff) {
          at += 2;
          const length = variable();
          at += length;
        } else {
          at += 3;
        }
        events.push({ tick, bytes: [...bytes.subarray(from, at)] });
      }
      expect(at).toBe(end);
      expect(events[events.length - 1].bytes).toEqual([0xff, 0x2f, 0]);
      tracks.push(events);
    }
    expect(at).toBe(bytes.length);
    return { format, ppq, tracks };
  };
  const settings: MidiSettings = { mode: "steps", channel: 2, voices: 16 };

  it("writes a 24-bit wav that reads back", () => {
    const left = Float32Array.of(0, 0.5, -0.5, 1, -1);
    const right = Float32Array.of(0.25, 0, 0, 2, -2);
    const bytes = encodeWav([left, right], EXPORT_RATE);
    const view = new DataView(bytes.buffer);
    expect(text(bytes, 0) + text(bytes, 8, 8)).toBe("RIFFWAVEfmt ");
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint32(28, true)).toBe(48000 * 6);
    expect(view.getUint16(34, true)).toBe(24);
    expect(view.getUint32(40, true)).toBe(30);
    const sample = (i: number): number =>
      ((bytes[44 + i * 3] << 8) |
        (bytes[45 + i * 3] << 16) |
        (bytes[46 + i * 3] << 24)) /
      2 ** 31;
    [0, 0.25, 0.5, 0, -0.5, 0, 1, 1, -1, -1].forEach((x, i) =>
      expect(sample(i)).toBeCloseTo(x, 5),
    );
  });

  it("levels the peak to -1 dBFS and leaves silence alone", () => {
    expect(peakGain([Float32Array.of(0.1, -0.2)]) * 0.2).toBeCloseTo(0.891, 3);
    expect(peakGain([new Float32Array(4)])).toBe(1);
  });

  it("writes a one-track midi file of the right length", () => {
    const p = patch({ root: 0, dir: 1, speed: 2, chord: chordMask(0, 7) });
    const { format, ppq, tracks } = readMidi(encodeMidi(p, settings, 10));
    expect([format, ppq, tracks.length]).toEqual([0, 960, 1]);
    const [events] = tracks;
    // 120 bpm: two beats a second
    expect(events[events.length - 1].tick).toBe(10 * 2 * 960);
    const held = new Set<number>();
    const attacks = new Set<number>();
    for (const { tick, bytes } of events) {
      if (bytes[0] === 0x92) {
        expect(held.has(bytes[1])).toBe(false);
        held.add(bytes[1]);
        attacks.add(tick);
      }
      if (bytes[0] === 0x82) expect(held.delete(bytes[1])).toBe(true);
    }
    expect(held.size).toBe(0);
    // two semitones a second for ten seconds, plus the first chord
    expect(attacks.size).toBeGreaterThanOrEqual(20);
    expect(attacks.size).toBeLessThanOrEqual(21);
  });

  it("gives each bend channel its own track", () => {
    const p = patch({ root: 0, dir: -1, speed: 3 });
    const file = encodeMidi(p, { ...settings, mode: "bend" }, 5);
    const { format, tracks } = readMidi(file);
    expect([format, tracks.length]).toEqual([1, 2]);
    tracks.forEach((events, i) => {
      const played = events.filter(({ bytes }) => bytes[0] < 0xf0);
      expect(played.every(({ bytes }) => (bytes[0] & 15) === 2 + i)).toBe(true);
      expect(played.some(({ bytes }) => bytes[0] >> 4 === 14)).toBe(true);
      expect(played.some(({ bytes }) => bytes[0] >> 4 === 9)).toBe(true);
    });
  });

  it("manages a very busy file", () => {
    const p = patch({ speed: 24, chord: 4095, width: 3 });
    const busy: MidiSettings = { mode: "bend", channel: 0, voices: 64 };
    expect(readMidi(encodeMidi(p, busy, 30)).tracks.length).toBe(2);
  });

  it("names files after the patch", () => {
    const p = patch({ root: 1 });
    expect(exportName(p, 30)).toBe("the-metabasis-Csharp-minor-9-30s");
  });
});
