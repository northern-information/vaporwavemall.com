// Turns the moving chord into MIDI notes: one per chord tone per octave, with
// the bell as velocity. DOM-free; the page supplies the function that sends.

import { OCTAVES, type Params, bell, hzToOctave, mod } from "./shepard-core.js";

export interface MidiSettings {
  /**
   * steps: a fresh chord on every semitone, all on one channel.
   * bend: the same, plus pitch bend to fill in the glide between semitones.
   */
  mode: "steps" | "bend";
  /** 0…15. Bend mode also uses the next one up. */
  channel: number;
  /** most notes at once; the loudest win */
  voices: number;
}

/** Semitones either way, sent to the synth as its bend range. */
const BEND_RANGE = 2;
/** Partials quieter than this are left out. */
const FLOOR = 0.05;
/** C0, the bottom of the window. */
const BASE_NOTE = 12;

/** Note number → velocity, for a root `step` semitones above C0. */
export const chordNotes = (
  step: number,
  params: Params,
  voices: number,
): Map<number, number> => {
  const center = hzToOctave(params.center);
  const notes: [note: number, velocity: number][] = [];
  for (let tone = 0; tone < 12; tone++) {
    if (!((params.chord >> tone) & 1)) continue;
    for (let layer = 0; layer < OCTAVES; layer++) {
      const semitone = mod(step + tone + layer * 12, OCTAVES * 12);
      const loud = bell(semitone / 12, center, params.width);
      const note = BASE_NOTE + semitone;
      // synths tend to square velocity into loudness, so undo that
      if (loud >= FLOOR && note < 128) {
        notes.push([note, Math.max(1, Math.round(127 * Math.sqrt(loud)))]);
      }
    }
  }
  return new Map(notes.sort((a, b) => b[1] - a[1]).slice(0, voices));
};

export class MidiOut {
  private readonly held = new Map<number, number>();
  private step: number | null = null;
  private channel: number;
  private bend = 8192;

  constructor(
    private readonly send: (bytes: number[]) => void,
    private readonly settings: MidiSettings,
  ) {
    this.channel = settings.channel;
    for (const channel of this.channels()) {
      if (settings.mode === "bend") {
        // registered parameter 0 is bend range; then deselect it
        for (const [cc, value] of [
          [101, 0],
          [100, 0],
          [6, BEND_RANGE],
          [38, 0],
          [101, 127],
          [100, 127],
        ]) {
          send([0xb0 | channel, cc, value]);
        }
      }
      send([0xe0 | channel, 0, 64]);
    }
  }

  private channels(): number[] {
    const { channel, mode } = this.settings;
    return mode === "bend" ? [channel, (channel + 1) % 16] : [channel];
  }

  /** `position` is the root in octaves above C0. */
  update(position: number, params: Params): void {
    const semitones = position * 12;
    const nearest = Math.round(semitones);
    const step = mod(nearest, OCTAVES * 12);
    const next = chordNotes(step, params, this.settings.voices);
    const bending = this.settings.mode === "bend";

    if (step !== this.step) {
      const old = [...this.held];
      this.held.clear();
      this.step = step;
      if (bending) {
        // take turns between two channels, so the notes fading out keep their
        // own bend while the new ones start on theirs
        const channels = this.channels();
        this.channel = channels[channels.indexOf(this.channel) ? 0 : 1];
        this.bend = -1;
        this.sendBend(semitones - nearest);
        this.start(next);
        this.release(old);
      } else {
        this.release(old);
        this.start(next);
      }
      return;
    }

    if (bending) this.sendBend(semitones - nearest);
    // same step, but the chord or the bell may have been edited
    const gone = [...this.held].filter(([note]) => !next.has(note));
    this.release(gone);
    for (const [note] of gone) this.held.delete(note);
    for (const note of this.held.keys()) next.delete(note);
    this.start(next);
  }

  /** Lets go of everything; the next update starts afresh. */
  silence(): void {
    this.release([...this.held]);
    this.held.clear();
    this.step = null;
  }

  private start(notes: Map<number, number>): void {
    for (const [note, velocity] of notes) {
      this.send([0x90 | this.channel, note, velocity]);
      this.held.set(note, this.channel);
    }
  }

  private release(notes: [note: number, channel: number][]): void {
    for (const [note, channel] of notes) this.send([0x80 | channel, note, 0]);
  }

  private sendBend(semitones: number): void {
    const value = Math.min(
      16383,
      Math.max(0, Math.round(8192 + (semitones / BEND_RANGE) * 8192)),
    );
    if (value === this.bend) return;
    this.bend = value;
    this.send([0xe0 | this.channel, value & 127, value >> 7]);
  }
}
