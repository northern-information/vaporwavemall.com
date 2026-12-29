// The picture: pitch wound into a spiral, one turn per octave, C at the top.
// The same note in every octave lines up on one spoke, so a chord is a set of
// spokes and an endless glide is a wheel that never gets anywhere.

import {
  BASE_HZ,
  NOTES,
  OCTAVES,
  type Params,
  bell,
  hzToOctave,
  mod,
} from "./shepard-core.js";

/** quiet to loud, for the spectrum */
const EMBER: [number, number, number][] = [
  [245, 23, 0],
  [253, 101, 63],
  [255, 137, 82],
];
const RED = "253, 101, 63";
const AMBER = "255, 185, 22";
const BONE = "233, 230, 226";

const ember = (level: number): string => {
  const at = Math.min(0.999, level) * (EMBER.length - 1);
  const from = EMBER[Math.floor(at)];
  const to = EMBER[Math.floor(at) + 1];
  return from.map((c, i) => c + (to[i] - c) * (at % 1)).join(", ");
};

const PER_TURN = 120;
const POINTS = OCTAVES * PER_TURN;
const SHADES = 12;

export interface Frame {
  params: Params;
  position: number;
  cutoff: number;
  /** signed octaves per second, for the tails */
  velocity: number;
  analyser: AnalyserNode | null;
}

export class Spiral {
  private readonly ctx: CanvasRenderingContext2D;
  private size = 0;
  private spectrum = new Float32Array(0);
  private wave = new Float32Array(0);
  private readonly levels = new Float32Array(POINTS + 1);

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  private resize(): void {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.size = this.canvas.clientWidth;
    this.canvas.width = this.canvas.height = Math.round(this.size * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  private radius(p: number): number {
    return this.size * (0.095 + (0.335 * p) / OCTAVES);
  }

  private at(p: number, radius = this.radius(p)): [number, number] {
    const angle = 2 * Math.PI * p - Math.PI / 2;
    const c = this.size / 2;
    return [c + radius * Math.cos(angle), c + radius * Math.sin(angle)];
  }

  /** The note and frequency under a point on the canvas, in CSS pixels. */
  pick(x: number, y: number): { root: number; hz: number } {
    const dx = x - this.size / 2;
    const dy = y - this.size / 2;
    const turn = Math.atan2(dy, dx) / (2 * Math.PI) + 0.25;
    const r = Math.hypot(dx, dy) / this.size;
    return {
      root: mod(Math.round(turn * 12), 12),
      hz: BASE_HZ * 2 ** (((r - 0.095) / 0.335) * OCTAVES),
    };
  }

  draw(frame: Frame): void {
    const { ctx, size } = this;
    // the screen behind shows through
    ctx.clearRect(0, 0, size, size);
    if (!size) return;
    ctx.lineCap = "butt";
    ctx.lineJoin = "round";
    this.drawRim(frame);
    this.drawSpectrum(frame.analyser);
    this.drawCutoff(frame.cutoff);
    this.drawPartials(frame);
    this.drawWave(frame.analyser);
  }

  private tones({ params }: Frame): number[] {
    return NOTES.map((_, i) => i).filter((i) => (params.chord >> i) & 1);
  }

  /** note names, and the chord as a polygon that turns inside them */
  private drawRim(frame: Frame): void {
    const { ctx, size } = this;
    const rim = size * 0.445;
    const heads = this.tones(frame).map((t) => frame.position + t / 12);

    ctx.beginPath();
    for (const p of heads) ctx.lineTo(...this.at(p, rim));
    ctx.closePath();
    ctx.strokeStyle = `rgba(${AMBER}, 0.4)`;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.fillStyle = `rgba(${AMBER}, 0.025)`;
    ctx.fill();

    ctx.font = `${Math.max(11, size * 0.02)}px 'Fragment Mono', ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    NOTES.forEach((name, i) => {
      const gap = Math.min(
        ...heads.map((p) => Math.abs(mod(p - i / 12 + 0.5, 1) - 0.5) * 12),
      );
      const lit = Math.max(0, 1 - gap);
      ctx.fillStyle = `rgba(${BONE}, ${0.5 + 0.5 * lit})`;
      ctx.fillText(name, ...this.at(i / 12, size * 0.474));
    });
  }

  /** the spiral itself: thick and bright where there is sound */
  private drawSpectrum(analyser: AnalyserNode | null): void {
    const { ctx, levels, size } = this;
    if (analyser) {
      const bins = analyser.frequencyBinCount;
      if (this.spectrum.length !== bins) this.spectrum = new Float32Array(bins);
      analyser.getFloatFrequencyData(this.spectrum);
      const perHz = analyser.fftSize / analyser.context.sampleRate;
      for (let i = 0; i <= POINTS; i++) {
        const from = BASE_HZ * 2 ** ((i - 0.5) / PER_TURN) * perHz;
        const to = from * 2 ** (1 / PER_TURN);
        const lo = Math.min(bins - 2, Math.floor(from));
        const blend = from - lo;
        let db =
          this.spectrum[lo] * (1 - blend) + this.spectrum[lo + 1] * blend;
        for (let b = lo + 1; b < to && b < bins; b++) {
          db = Math.max(db, this.spectrum[b]);
        }
        const level = (db + 92) / 62;
        levels[i] = level > 0 ? Math.min(1, level) : 0;
      }
    } else {
      levels.fill(0);
    }

    // one path per shade keeps this to a dozen strokes
    const shades = Array.from({ length: SHADES + 1 }, () => new Path2D());
    let last = -1;
    for (let i = 0; i < POINTS; i++) {
      const shade = Math.round(SHADES * Math.max(levels[i], levels[i + 1]));
      if (shade !== last) shades[shade].moveTo(...this.at(i / PER_TURN));
      shades[shade].lineTo(...this.at((i + 1) / PER_TURN));
      last = shade;
    }
    shades.forEach((path, shade) => {
      const level = shade / SHADES;
      ctx.strokeStyle = shade
        ? `rgba(${ember(level)}, ${0.25 + 0.75 * level ** 1.5})`
        : `rgba(${BONE}, 0.12)`;
      ctx.lineWidth = 0.75 + size * 0.016 * level ** 2;
      ctx.stroke(path);
    });
  }

  /** one dashed turn, centred on the cutoff frequency */
  private drawCutoff(hz: number): void {
    const { ctx } = this;
    const p = hzToOctave(hz);
    ctx.beginPath();
    for (let i = -30; i <= 30; i++) ctx.lineTo(...this.at(p + i / 60));
    ctx.setLineDash([2, 6]);
    ctx.strokeStyle = `rgba(${BONE}, 0.55)`;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawPartials(frame: Frame): void {
    const { ctx, size } = this;
    const { params, position, velocity } = frame;
    const center = hzToOctave(params.center);
    const tail = Math.max(-0.3, Math.min(0.3, velocity * 0.9));

    for (const tone of this.tones(frame)) {
      const color = tone === 0 ? AMBER : BONE;
      for (let layer = 0; layer < OCTAVES; layer++) {
        const p = mod(position + tone / 12 + layer, OCTAVES);
        const loud = bell(p, center, params.width);
        if (loud < 0.01) continue;
        const dot = size * (0.0025 + 0.009 * loud);
        for (let i = 0; i < 6; i++) {
          const from = p - (tail * i) / 6;
          const to = p - (tail * (i + 1)) / 6;
          if (Math.min(from, to) < 0 || Math.max(from, to) > OCTAVES) break;
          ctx.beginPath();
          ctx.moveTo(...this.at(from));
          ctx.lineTo(...this.at((from + to) / 2));
          ctx.lineTo(...this.at(to));
          ctx.strokeStyle = `rgba(${color}, ${0.6 * loud * (1 - i / 6)})`;
          ctx.lineWidth = dot * 1.5 * (1 - i / 7);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(...this.at(p), dot, 0, 2 * Math.PI);
        ctx.fillStyle = `rgba(${color}, ${0.25 + 0.75 * loud})`;
        ctx.fill();
      }
    }
  }

  /** the waveform, bent into a ring around the play button */
  private drawWave(analyser: AnalyserNode | null): void {
    const { ctx, size } = this;
    const c = size / 2;
    const r = size * 0.076;
    const n = 256;
    if (analyser) {
      if (this.wave.length !== analyser.fftSize) {
        this.wave = new Float32Array(analyser.fftSize);
      }
      analyser.getFloatTimeDomainData(this.wave);
    }
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      // fade both ends so the ring closes without a notch
      const fade = Math.sin((Math.PI * i) / n) ** 0.5;
      const y = analyser ? this.wave[i * 4] * fade : 0;
      const angle = (2 * Math.PI * i) / n + Math.PI / 2;
      const d = r + Math.max(-1, Math.min(1, y * 1.6)) * size * 0.016;
      ctx.lineTo(c + d * Math.cos(angle), c + d * Math.sin(angle));
    }
    ctx.closePath();
    ctx.strokeStyle = `rgba(${RED}, 0.95)`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}
