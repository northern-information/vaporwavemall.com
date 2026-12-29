// The "midi out" controls: asks for access, picks a port, remembers choices.

import type { Params } from "./shepard-core.js";
import { MidiOut, type MidiSettings } from "./shepard-midi.js";

const STORE = "shepard-tone-midi";

const el = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

export class MidiPanel {
  private access: MIDIAccess | null = null;
  private port: MIDIOutput | null = null;
  private out: MidiOut | null = null;

  private readonly connect = el<HTMLButtonElement>("sh-midi-connect");
  private readonly output = el("sh-midi-output");
  private readonly status = el("sh-midi-status");
  private readonly ports = el<HTMLSelectElement>("sh-midi-port");
  private readonly mode = el<HTMLSelectElement>("sh-midi-mode");
  private readonly channel = el<HTMLSelectElement>("sh-midi-channel");
  private readonly voices = el<HTMLSelectElement>("sh-midi-voices");

  constructor() {
    for (let i = 0; i < 16; i++) {
      this.channel.add(new Option(String(i + 1), String(i)));
    }
    this.restore();
    this.connect.addEventListener("click", () => void this.open());
    this.ports.addEventListener("change", () => this.choose(this.ports.value));
    for (const select of [this.mode, this.channel, this.voices]) {
      select.addEventListener("change", () => this.choose(this.ports.value));
    }
    // never leave a synth droning after the page has gone
    window.addEventListener("pagehide", () => this.silence());
  }

  update(position: number, params: Params): void {
    this.out?.update(position, params);
  }

  silence(): void {
    this.out?.silence();
  }

  private async open(): Promise<void> {
    if (!navigator.requestMIDIAccess) {
      this.say(
        "This browser can't send MIDI. Use Chrome, Edge or Firefox on a computer.",
      );
      return;
    }
    this.connect.disabled = true;
    try {
      this.access = await navigator.requestMIDIAccess();
    } catch {
      this.say(
        "MIDI access was blocked. Allow it in this site's settings, then try again.",
      );
      return;
    } finally {
      this.connect.disabled = false;
    }
    this.connect.hidden = true;
    this.output.hidden = false;
    this.access.onstatechange = () => this.list();
    this.list(true);
  }

  /** Redraws the port list, which changes as gear is plugged in and out. */
  private list(first = false): void {
    const outputs = [...this.access!.outputs.values()].filter(
      (port) => port.state === "connected",
    );
    const wanted = first ? this.saved().port : this.port?.id;
    this.ports.replaceChildren(
      new Option("off", ""),
      ...outputs.map((port) => new Option(port.name ?? port.id, port.id)),
    );
    const found = outputs.find((port) => port.id === wanted);
    const id = found?.id ?? (first ? (outputs[0]?.id ?? "") : "");
    this.ports.value = id;
    this.say(
      outputs.length
        ? "For MIDI alone, turn the volume down to 0."
        : "No MIDI outputs found. Plug one in, or on a Mac switch on the IAC Driver in Audio MIDI Setup.",
    );
    // opening a port reports a state change too: only act on a real one
    if (id !== (this.port?.id ?? "")) this.choose(id, first);
  }

  private choose(id: string, automatic = false): void {
    this.silence();
    this.out = null;
    const port = this.access?.outputs.get(id) ?? null;
    this.port = port;
    if (port) {
      this.out = new MidiOut((bytes) => {
        // sending to a port that has just been unplugged throws
        if (port.state === "connected") port.send(bytes);
      }, this.settings());
    }
    if (!automatic) this.store();
  }

  /** also used by the .mid export, so they work without a connection */
  settings(): MidiSettings {
    return {
      mode: this.mode.value === "bend" ? "bend" : "steps",
      channel: Number(this.channel.value),
      voices: Number(this.voices.value),
    };
  }

  private say(text: string): void {
    this.status.textContent = text;
  }

  private saved(): Partial<MidiSettings & { port: string }> {
    try {
      return JSON.parse(localStorage.getItem(STORE) ?? "{}") ?? {};
    } catch {
      return {};
    }
  }

  private store(): void {
    try {
      localStorage.setItem(
        STORE,
        JSON.stringify({ ...this.settings(), port: this.port?.id }),
      );
    } catch {
      // private windows may refuse; the choice just isn't remembered
    }
  }

  private restore(): void {
    const saved = this.saved();
    for (const key of ["mode", "channel", "voices"] as const) {
      const value = String(saved[key]);
      const select = this[key];
      if ([...select.options].some((option) => option.value === value)) {
        select.value = value;
      }
    }
  }
}
