// Shepard tone synth: parameters, endless motion and DSP. No DOM and no
// imports, because this one compiled file is loaded three ways: by the page, by
// the tests, and as an AudioWorklet module (it registers itself at the bottom).

/** Partials live in a fixed window of this many octaves, starting at C0. */
export const OCTAVES = 10;
export const BASE_HZ = 16.351597831287414;

export const NOTES = "C C♯ D D♯ E F F♯ G G♯ A A♯ B".split(" ");
export const INTERVALS = "R ♭2 2 ♭3 3 4 ♭5 5 ♯5 6 ♭7 7".split(" ");
export const FILTERS = ["low", "band", "high", "notch"];

/** Chords are sets of pitch classes, stored as 12-bit masks. A Shepard chord
 * sounds in every octave at once, so it has no inversions and no voicing. */
export const chordMask = (...semitones: number[]): number =>
  semitones.reduce((mask, s) => mask | (1 << (s % 12)), 0);

export const CHORDS: [name: string, mask: number][] = [
  ["single note", chordMask(0)],
  ["fifth", chordMask(0, 7)],
  ["major", chordMask(0, 4, 7)],
  ["minor", chordMask(0, 3, 7)],
  ["sus 4", chordMask(0, 5, 7)],
  ["diminished", chordMask(0, 3, 6)],
  ["augmented", chordMask(0, 4, 8)],
  ["major 7", chordMask(0, 4, 7, 11)],
  ["minor 7", chordMask(0, 3, 7, 10)],
  ["dominant 7", chordMask(0, 4, 7, 10)],
  ["major 9", chordMask(0, 2, 4, 7, 11)],
  ["minor 9", chordMask(0, 2, 3, 7, 10)],
  ["quartal", chordMask(0, 5, 10)],
  ["whole tone", chordMask(0, 2, 4, 6, 8, 10)],
  ["cluster", chordMask(0, 1, 2, 3)],
];

interface Spec {
  min: number;
  max: number;
  value: number;
  /** whole numbers only */
  int?: boolean;
  /** slider travel is logarithmic */
  log?: boolean;
}

export const SPECS = {
  root: { min: 0, max: 11, value: 9, int: true },
  chord: { min: 1, max: 4095, value: chordMask(0, 2, 3, 7, 10), int: true },
  dir: { min: -1, max: 1, value: 1, int: true },
  /** semitones per second */
  speed: { min: 0.05, max: 24, value: 0.6, log: true },
  /** 0 glides; otherwise the size of each jump in semitones */
  stride: { min: 0, max: 6, value: 0, int: true },
  sine: { min: 0, max: 1, value: 0.5 },
  triangle: { min: 0, max: 1, value: 0 },
  saw: { min: 0, max: 1, value: 0.6 },
  pulse: { min: 0, max: 1, value: 0 },
  noise: { min: 0, max: 1, value: 0 },
  pulseWidth: { min: 0.05, max: 0.5, value: 0.5 },
  /** cents between the centre voice and each side voice */
  detune: { min: 0, max: 100, value: 9 },
  filter: { min: 0, max: 3, value: 0, int: true },
  cutoff: { min: 40, max: 16000, value: 1800, log: true },
  resonance: { min: 0, max: 1, value: 0.2 },
  lfoRate: { min: 0.02, max: 12, value: 0.12, log: true },
  /** octaves either side of the cutoff */
  lfoDepth: { min: 0, max: 4, value: 0.6 },
  /** the loudness bell the partials pass through */
  center: { min: 60, max: 4000, value: 330, log: true },
  width: { min: 0.4, max: 3, value: 1.6 },
  drive: { min: 0, max: 1, value: 0.15 },
  wow: { min: 0, max: 1, value: 0.15 },
  spread: { min: 0, max: 1, value: 0.7 },
  space: { min: 0, max: 1, value: 0.35 },
  volume: { min: 0, max: 1, value: 0.75 },
} satisfies Record<string, Spec>;

export type ParamKey = keyof typeof SPECS;
export type Params = Record<ParamKey, number>;

export const PARAM_KEYS = Object.keys(SPECS) as ParamKey[];

export const spec = (key: ParamKey): Spec => SPECS[key];

export const defaults = (): Params =>
  Object.fromEntries(PARAM_KEYS.map((k) => [k, spec(k).value])) as Params;

const clamp = (x: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, x));

export const sanitize = (key: ParamKey, value: number): number => {
  const { min, max, value: fallback, int } = spec(key);
  if (!Number.isFinite(value)) return fallback;
  return clamp(int ? Math.round(value) : value, min, max);
};

/** Only what differs from the defaults, so a fresh patch has an empty hash. */
export const encodeParams = (params: Params): string =>
  PARAM_KEYS.filter((k) => params[k] !== spec(k).value)
    .map((k) => `${k}=${Number(params[k].toPrecision(4))}`)
    .join("&");

export const decodeParams = (text: string): Params => {
  const params = defaults();
  const query = new URLSearchParams(text);
  for (const key of PARAM_KEYS) {
    const raw = query.get(key);
    if (raw) params[key] = sanitize(key, Number(raw));
  }
  return params;
};

/** Slider position (0…1) ↔ parameter value. */
export const toUnit = (key: ParamKey, value: number): number => {
  const { min, max, log } = spec(key);
  return log
    ? Math.log(value / min) / Math.log(max / min)
    : (value - min) / (max - min);
};

export const fromUnit = (key: ParamKey, unit: number): number => {
  const { min, max, log } = spec(key);
  return sanitize(
    key,
    log ? min * (max / min) ** unit : min + (max - min) * unit,
  );
};

export const mod = (x: number, n: number): number => ((x % n) + n) % n;

export const hzToOctave = (hz: number): number => Math.log2(hz / BASE_HZ);

/** Loudness of a partial `p` octaves up the window. It is zero at both ends,
 * which is where partials wrap around, so nobody hears one leave or arrive. */
export const bell = (p: number, center: number, width: number): number => {
  const edge = clamp(Math.min(p, OCTAVES - p), 0, 1);
  const taper = Math.sin((edge * Math.PI) / 2) ** 2;
  return taper * Math.exp(-0.5 * ((p - center) / width) ** 2);
};

/** Where the chord's root is, in octaves above C0. It always takes the short
 * way round to a new root, and "hold" settles back onto the root note. */
export class Motion {
  position: number;
  /** where position is heading: already there when position is still easing */
  goal: number;
  private anchor: number;
  private travel = 0;
  private velocity = 0;
  private root: number;

  constructor(root: number, position = root / 12) {
    this.root = root;
    this.position = position;
    this.anchor = this.nearest(root);
    // picking up mid-glide: carry on from here, don't snap to the root
    this.travel = position - this.anchor;
    this.goal = position;
  }

  private nearest(root: number): number {
    return root / 12 + Math.round(this.position - root / 12);
  }

  advance(seconds: number, params: Params): void {
    if (params.root !== this.root) {
      this.root = params.root;
      this.anchor = this.nearest(this.root);
      this.travel = 0;
    }
    const target = (params.dir * params.speed) / 12;
    this.velocity += (target - this.velocity) * (1 - Math.exp(-seconds / 0.15));
    if (params.dir === 0) {
      if (this.travel !== 0) {
        this.anchor = this.nearest(this.root);
        this.travel = 0;
      }
    } else {
      this.travel += this.velocity * seconds;
    }
    const step = params.stride / 12;
    // the nudge keeps a jump on time when the sum lands a hair short
    const moved = step
      ? Math.trunc(this.travel / step + Math.sign(this.travel) * 1e-9) * step
      : this.travel;
    this.goal = this.anchor + moved;
    this.position +=
      (this.goal - this.position) * (1 - Math.exp(-seconds / 0.04));
    // shift everything together by a whole window: no partial notices
    const lap = Math.floor(this.position / OCTAVES) * OCTAVES;
    this.position -= lap;
    this.anchor -= lap;
    this.goal -= lap;
  }
}

// --- wavetables ---------------------------------------------------------------

const TABLE = 2048;
const MAX_HARMONIC = 640;
/** Three tables an octave: each drops only harmonics already above ~19 kHz. */
const LEVELS = 29;

const harmonicsAt = (level: number): number =>
  Math.max(1, Math.floor(MAX_HARMONIC / 2 ** (level / 3)));

const buildTables = (amplitude: (n: number) => number): Float32Array[] => {
  const tables: Float32Array[] = new Array(LEVELS);
  const sum = new Float64Array(TABLE);
  let done = 0;
  for (let level = LEVELS - 1; level >= 0; level--) {
    for (const top = harmonicsAt(level); done < top;) {
      done++;
      const a = amplitude(done);
      if (a === 0) continue;
      for (let i = 0; i < TABLE; i++) {
        sum[i] += a * Math.sin((2 * Math.PI * ((i * done) % TABLE)) / TABLE);
      }
    }
    tables[level] = Float32Array.from(sum);
  }
  return tables;
};

/** Leaves quiet signals untouched and bends loud ones to stay inside ±1. */
const ceiling = (x: number): number => {
  const size = Math.abs(x);
  return size < 0.6
    ? x
    : Math.sign(x) * (0.6 + 0.4 * Math.tanh((size - 0.6) / 0.4));
};

// --- synth ----------------------------------------------------------------------

/** Each partial is three voices: centre, flat and sharp. */
const VOICES = [0, -1, 1];
const SMOOTHED: ParamKey[] = [
  "sine",
  "triangle",
  "saw",
  "pulse",
  "noise",
  "pulseWidth",
  "detune",
  "cutoff",
  "resonance",
  "lfoRate",
  "lfoDepth",
  "center",
  "width",
  "drive",
  "wow",
  "spread",
];
const TABLE_KEYS: ParamKey[] = [
  "sine",
  "triangle",
  "saw",
  "pulse",
  "pulseWidth",
];

export class ShepardSynth {
  readonly motion: Motion;
  /** cutoff after the LFO, in Hz */
  cutoffNow: number;

  private target: Params;
  private now: Params;
  private readonly triangle = buildTables((n) =>
    n % 2 ? ((n % 4 === 1 ? 1 : -1) * 8) / (Math.PI * n) ** 2 : 0,
  );
  private readonly saw = buildTables((n) => 2 / (Math.PI * n));
  private readonly sine = buildTables((n) => (n === 1 ? 1 : 0))[0];
  // one extra sample so interpolation never has to wrap
  private readonly mix = Array.from(
    { length: LEVELS },
    () => new Float32Array(TABLE + 1),
  );
  private mixed: number[] = [];

  private readonly phase = new Float64Array(12 * OCTAVES * VOICES.length);
  private readonly increment = new Float64Array(this.phase.length);
  private readonly gainL = new Float64Array(this.phase.length);
  private readonly gainR = new Float64Array(this.phase.length);
  private readonly toneGain = new Float64Array(12);
  private readonly filterMix = [0, 0, 1];
  private readonly filterState = new Float64Array(4);
  private g = 0;
  private lfo = 0;
  private wowPhase = 0;
  private flutterPhase = 0;

  constructor(
    private readonly rate: number,
    params: Params,
    position?: number,
    private readonly random: () => number = Math.random,
  ) {
    this.target = { ...params };
    this.now = { ...params };
    this.motion = new Motion(params.root, position);
    this.cutoffNow = params.cutoff;
    for (let i = 0; i < this.phase.length; i++) this.phase[i] = random();
    this.mixTables();
  }

  set(params: Params): void {
    this.target = { ...params };
  }

  private mixTables(): void {
    const { now } = this;
    const key = TABLE_KEYS.map((k) => now[k]);
    if (key.every((v, i) => v === this.mixed[i])) return;
    this.mixed = key;
    // past a total of 1 the faders set balance, not loudness
    const total = now.sine + now.triangle + now.saw + now.pulse;
    const scale = 1 / Math.max(1, total);
    const a = now.sine * scale;
    const b = now.triangle * scale;
    const c = now.saw * scale;
    const d = now.pulse * scale * 0.7;
    const offset = Math.round(now.pulseWidth * TABLE);
    for (let level = 0; level < LEVELS; level++) {
      const out = this.mix[level];
      const tri = this.triangle[level];
      const saw = this.saw[level];
      for (let i = 0; i < TABLE; i++) {
        // a pulse is a saw minus the same saw, shifted by the pulse width
        const pulse = saw[i] - saw[(i + offset) & (TABLE - 1)];
        out[i] = a * this.sine[i] + b * tri[i] + c * saw[i] + d * pulse;
      }
      out[TABLE] = out[0];
    }
  }

  render(left: Float32Array, right: Float32Array): void {
    const frames = left.length;
    const seconds = frames / this.rate;
    const { now, target } = this;

    const ease = 1 - Math.exp(-seconds / 0.025);
    for (const key of SMOOTHED) {
      const gap = target[key] - now[key];
      const { min, max } = SPECS[key];
      now[key] =
        Math.abs(gap) < (max - min) * 1e-5
          ? target[key]
          : now[key] + gap * ease;
    }
    this.mixTables();
    this.motion.advance(seconds, target);

    this.wowPhase = (this.wowPhase + 0.55 * seconds) % 1;
    this.flutterPhase = (this.flutterPhase + 6.3 * seconds) % 1;
    const wobble =
      (now.wow *
        (35 * Math.sin(2 * Math.PI * this.wowPhase) +
          5 * Math.sin(2 * Math.PI * this.flutterPhase))) /
      1200;

    left.fill(0);
    right.fill(0);
    this.renderPartials(left, right, wobble);
    this.shape(left, right, seconds);
  }

  private renderPartials(
    left: Float32Array,
    right: Float32Array,
    wobble: number,
  ): void {
    const { now, target, motion } = this;
    const frames = left.length;
    const center = hzToOctave(now.center);
    let notes = 0;
    for (let tone = 0; tone < 12; tone++) notes += (target.chord >> tone) & 1;
    // constant power whatever the number of notes or the width of the bell
    const level = 0.32 / Math.sqrt(notes * now.width * Math.sqrt(Math.PI));
    const fade = 1 - Math.exp(-frames / this.rate / 0.04);
    // side voices fade in with detune, so at zero there is one clean voice
    const sides = Math.min(1, now.detune / 4) * 0.8;
    const trim = 1 / Math.sqrt(1 + 2 * sides * sides);

    for (let tone = 0; tone < 12; tone++) {
      const wanted = (target.chord >> tone) & 1 ? level : 0;
      this.toneGain[tone] += (wanted - this.toneGain[tone]) * fade;
      if (this.toneGain[tone] < 1e-6) this.toneGain[tone] = 0;

      for (let layer = 0; layer < OCTAVES; layer++) {
        const p = mod(motion.position + tone / 12 + layer, OCTAVES);
        const loud = this.toneGain[tone] * bell(p, center, now.width) * trim;

        for (let v = 0; v < VOICES.length; v++) {
          const i = (tone * OCTAVES + layer) * VOICES.length + v;
          const side = VOICES[v];
          const gain = loud * (side ? sides : 1);
          const pan = side * now.spread * (tone % 2 ? -1 : 1);
          const toL = gain * Math.sqrt((1 - pan) / 2);
          const toR = gain * Math.sqrt((1 + pan) / 2);
          const hz = BASE_HZ * 2 ** (p + wobble + (side * now.detune) / 1200);
          const goal = hz / this.rate;

          if (toL + toR + this.gainL[i] + this.gainR[i] < 2e-5 || goal >= 0.5) {
            this.gainL[i] = this.gainR[i] = 0;
            this.increment[i] = goal;
            continue;
          }
          // a silent voice starts at its own pitch, not where it last was
          let step =
            this.gainL[i] + this.gainR[i] === 0 ? goal : this.increment[i];
          let gl = this.gainL[i];
          let gr = this.gainR[i];
          const dStep = (goal - step) / frames;
          const dl = (toL - gl) / frames;
          const dr = (toR - gr) / frames;
          const top = 0.5 / Math.max(goal, step);
          const table =
            this.mix[
              clamp(Math.ceil(3 * Math.log2(MAX_HARMONIC / top)), 0, LEVELS - 1)
            ];
          let phase = this.phase[i];
          for (let n = 0; n < frames; n++) {
            step += dStep;
            gl += dl;
            gr += dr;
            phase += step;
            if (phase >= 1) phase -= 1;
            const at = phase * TABLE;
            const j = at | 0;
            const s = table[j] + (table[j + 1] - table[j]) * (at - j);
            left[n] += s * gl;
            right[n] += s * gr;
          }
          this.phase[i] = phase;
          this.increment[i] = goal;
          this.gainL[i] = toL;
          this.gainR[i] = toR;
        }
      }
    }
  }

  /** noise → drive → filter → soft ceiling */
  private shape(left: Float32Array, right: Float32Array, seconds: number) {
    const { now, target, filterMix: m, filterState: z } = this;
    const frames = left.length;

    this.lfo = (this.lfo + now.lfoRate * seconds) % 1;
    this.cutoffNow = clamp(
      now.cutoff * 2 ** (now.lfoDepth * Math.sin(2 * Math.PI * this.lfo)),
      20,
      Math.min(20000, this.rate * 0.45),
    );
    const goal = Math.tan((Math.PI * this.cutoffNow) / this.rate);
    let g = this.g || goal;
    const dg = (goal - g) / frames;
    this.g = goal;

    const k = 2 - 1.93 * now.resonance;
    const shapes = [
      [0, 0, 1],
      [0, k, 0],
      [1, -k, -1],
      [1, -k, 0],
    ];
    const ease = 1 - Math.exp(-seconds / 0.02);
    for (let i = 0; i < 3; i++) {
      m[i] += (shapes[target.filter][i] - m[i]) * ease;
    }

    const push = 1 + 14 * now.drive ** 2;
    const makeup = 1 / push ** 0.65;
    // fully clean at zero
    const dirt = Math.min(1, now.drive * 10);
    const hiss = now.noise * 0.16;

    for (let n = 0; n < frames; n++) {
      g += dg;
      const a1 = 1 / (1 + g * (g + k));
      const a2 = g * a1;
      const a3 = g * a2;
      for (let ch = 0; ch < 2; ch++) {
        const out = ch ? right : left;
        const dry = out[n] + hiss * (this.random() * 2 - 1);
        const x = dry + (Math.tanh(dry * push) * makeup - dry) * dirt;
        const z1 = z[ch * 2];
        const z2 = z[ch * 2 + 1];
        const v3 = x - z2;
        const v1 = a1 * z1 + a2 * v3;
        const v2 = z2 + a2 * z1 + a3 * v3;
        z[ch * 2] = 2 * v1 - z1;
        z[ch * 2 + 1] = 2 * v2 - z2;
        out[n] = ceiling(m[0] * x + m[1] * v1 + m[2] * v2);
      }
    }
  }
}

// --- audio worklet ----------------------------------------------------------------

/** What the worklet reports back, so the picture follows the sound. */
export interface Telemetry {
  position: number;
  goal: number;
  cutoff: number;
}

export interface SynthOptions {
  params: Params;
  position: number;
  /** no telemetry: nobody is watching an export */
  quiet?: boolean;
}

export const PROCESSOR = "shepard-tone";

declare const sampleRate: number;
declare const registerProcessor:
  ((name: string, processor: unknown) => void) | undefined;
declare const AudioWorkletProcessor: { new (): { readonly port: MessagePort } };

if (typeof registerProcessor === "function") {
  registerProcessor(
    PROCESSOR,
    class extends AudioWorkletProcessor {
      private readonly synth: ShepardSynth;
      private readonly quiet: boolean;
      private blocks = 0;

      constructor(options: { processorOptions: SynthOptions }) {
        super();
        const { params, position, quiet } = options.processorOptions;
        this.quiet = quiet ?? false;
        this.synth = new ShepardSynth(sampleRate, params, position);
        this.port.onmessage = (e: MessageEvent<Params>) =>
          this.synth.set(e.data);
      }

      process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
        const [left, right] = outputs[0];
        this.synth.render(left, right);
        if (!this.quiet && this.blocks++ % 4 === 0) {
          const report: Telemetry = {
            position: this.synth.motion.position,
            goal: this.synth.motion.goal,
            cutoff: this.synth.cutoffNow,
          };
          this.port.postMessage(report);
        }
        return true;
      }
    },
  );
}
