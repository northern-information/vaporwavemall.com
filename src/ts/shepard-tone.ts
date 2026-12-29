import {
  CHORDS,
  FILTERS,
  INTERVALS,
  Motion,
  NOTES,
  PROCESSOR,
  type ParamKey,
  type SynthOptions,
  type Telemetry,
  decodeParams,
  encodeParams,
  fromUnit,
  mod,
  sanitize,
  spec,
  toUnit,
} from "./lib/shepard-core.js";
import {
  EXPORT_RATE,
  encodeMidi,
  encodeWav,
  exportName,
  peakGain,
} from "./lib/shepard-export.js";
import { MidiPanel } from "./lib/shepard-midi-panel.js";
import { Spiral } from "./lib/shepard-spiral.js";

const $ = <T extends HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

const params = decodeParams(location.hash.slice(1));
const refreshers: (() => void)[] = [];
const midi = new MidiPanel();

// --- audio ---------------------------------------------------------------------

/** Everything ahead of the volume knob, shared by playback and export. */
interface Voice {
  synth: AudioWorkletNode;
  dry: GainNode;
  wet: GainNode;
  /** opens and closes on play and stop */
  gate: GainNode;
}

interface Rig extends Voice {
  ctx: AudioContext;
  volume: GainNode;
  analyser: AnalyserNode;
}

let rig: Rig | null = null;
let starting = false;
let playing = false;
let stopTimer = 0;

/** What the picture shows. The worklet drives it while there is sound. */
let motion = new Motion(params.root);
let cutoffShown = params.cutoff;

const roomImpulse = (ctx: BaseAudioContext): AudioBuffer => {
  const length = Math.floor(ctx.sampleRate * 4.5);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // an empty concourse: the tail gets darker as it dies away
      low += (Math.random() * 2 - 1 - low) * (0.6 - 0.52 * t);
      data[i] = low * Math.min(1, i / 600) * (1 - t) ** 2 * Math.exp(-4 * t);
    }
  }
  return buffer;
};

const dryLevel = (space: number): number => Math.cos((space * Math.PI) / 2);
const wetLevel = (space: number): number =>
  Math.sin((space * Math.PI) / 2) * 1.6;

const buildVoice = async (
  ctx: BaseAudioContext,
  options: SynthOptions,
): Promise<Voice> => {
  if (!ctx.audioWorklet) throw new Error("no AudioWorklet");
  await ctx.audioWorklet.addModule(
    new URL("./lib/shepard-core.js", import.meta.url).href,
  );
  const synth = new AudioWorkletNode(ctx, PROCESSOR, {
    numberOfInputs: 0,
    outputChannelCount: [2],
    processorOptions: options,
  });
  const { space } = options.params;
  const room = new ConvolverNode(ctx, { buffer: roomImpulse(ctx) });
  const dry = new GainNode(ctx, { gain: dryLevel(space) });
  const wet = new GainNode(ctx, { gain: wetLevel(space) });
  const gate = new GainNode(ctx, { gain: 0 });
  synth.connect(dry).connect(gate);
  synth.connect(room).connect(wet).connect(gate);
  return { synth, dry, wet, gate };
};

const buildRig = async (): Promise<Rig> => {
  // lets iPhones play this with the ringer switch off
  const session = (navigator as { audioSession?: { type: string } })
    .audioSession;
  if (session) session.type = "playback";

  const ctx = new AudioContext({ latencyHint: "playback" });
  try {
    // resume inside the click, before anything is awaited
    void ctx.resume();
    const voice = await buildVoice(ctx, {
      params: { ...params },
      position: motion.position,
    });
    voice.synth.port.onmessage = (e: MessageEvent<Telemetry>) => {
      if (!playing) return;
      motion.position = e.data.position;
      cutoffShown = e.data.cutoff;
      // paced by the audio thread, so notes keep time in a background tab
      midi.update(e.data.goal, params);
    };

    const volume = new GainNode(ctx);
    const limiter = new DynamicsCompressorNode(ctx, {
      threshold: -3,
      knee: 0,
      ratio: 20,
      attack: 0.002,
      release: 0.15,
    });
    const analyser = new AnalyserNode(ctx, {
      fftSize: 16384,
      smoothingTimeConstant: 0.72,
    });
    // the picture taps in ahead of the volume knob
    voice.gate.connect(analyser);
    voice.gate.connect(volume).connect(limiter).connect(ctx.destination);

    const built = { ctx, ...voice, volume, analyser };
    ctx.onstatechange = () => {
      // a phone call or another app can take the audio away
      if (playing && ctx.state !== "running") setPlaying(false);
    };
    return built;
  } catch (error) {
    void ctx.close();
    throw error;
  }
};

const syncRig = (jump = false): void => {
  if (!rig) return;
  rig.synth.port.postMessage(params);
  const { currentTime } = rig.ctx;
  const set = (node: GainNode, value: number) =>
    jump
      ? node.gain.setValueAtTime(value, currentTime)
      : node.gain.setTargetAtTime(value, currentTime, 0.03);
  set(rig.dry, dryLevel(params.space));
  set(rig.wet, wetLevel(params.space));
  // full volume runs into the limiter; the default sits a few dB below it
  set(rig.volume, 1.9 * params.volume ** 2);
};

const setPlaying = (on: boolean): void => {
  playing = on;
  // the picture takes over from wherever the sound left off
  if (!on) {
    motion = new Motion(params.root, motion.position);
    midi.silence();
  }
  const button = $("sh-play");
  button.setAttribute("aria-label", on ? "Stop" : "Play");
  button.classList.toggle("sh-on", on);
};

const start = async (): Promise<void> => {
  if (starting) return;
  starting = true;
  clearTimeout(stopTimer);
  $("sh-error").hidden = true;
  try {
    if (!rig) {
      rig = await buildRig();
      syncRig(true);
    }
    // a blocked context can leave resume() pending forever: say so instead
    await Promise.race([
      rig.ctx.resume(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("audio did not start")), 3000),
      ),
    ]);
    rig.gate.gain.setTargetAtTime(1, rig.ctx.currentTime, 0.12);
    setPlaying(true);
  } catch (error) {
    console.error(error);
    $("sh-error").hidden = false;
  } finally {
    starting = false;
  }
};

const stop = (): void => {
  if (!rig) return;
  const { ctx, gate } = rig;
  setPlaying(false);
  gate.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
  stopTimer = window.setTimeout(() => void ctx.suspend(), 900);
};

const toggle = (): void => void (playing ? stop() : start());

// --- export ----------------------------------------------------------------------

const exportNote = (text: string): void => {
  $("sh-export-status").textContent = text;
};

const exportSeconds = (): number =>
  Number($<HTMLSelectElement>("sh-export-length").value);

const download = (
  bytes: Uint8Array<ArrayBuffer>,
  type: string,
  name: string,
): void => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes], { type }));
  link.download = name;
  link.click();
  // give a slow save dialog time to read it
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  exportNote(`Saved ${name}`);
};

/** Renders the patch from its root, faster than real time and out of earshot. */
const exportWav = async (): Promise<void> => {
  const button = $<HTMLButtonElement>("sh-export-wav");
  const seconds = exportSeconds();
  const patch = { ...params };
  button.disabled = true;
  exportNote("Rendering…");
  let progress = 0;
  try {
    const ctx = new OfflineAudioContext(2, seconds * EXPORT_RATE, EXPORT_RATE);
    const { gate } = await buildVoice(ctx, {
      params: patch,
      position: patch.root / 12,
      quiet: true,
    });
    // just enough fade at each end not to click
    gate.gain.setValueAtTime(0, 0);
    gate.gain.linearRampToValueAtTime(1, 0.01);
    gate.gain.setValueAtTime(1, seconds - 0.02);
    gate.gain.linearRampToValueAtTime(0, seconds);
    // no volume knob or limiter here: the file is levelled by its peak instead
    gate.connect(ctx.destination);
    progress = window.setInterval(() => {
      const done = Math.floor((100 * ctx.currentTime) / seconds);
      exportNote(`Rendering… ${done}%`);
    }, 200);
    const audio = await ctx.startRendering();
    const channels = [audio.getChannelData(0), audio.getChannelData(1)];
    download(
      encodeWav(channels, EXPORT_RATE, peakGain(channels)),
      "audio/wav",
      `${exportName(patch, seconds)}.wav`,
    );
  } catch (error) {
    console.error(error);
    exportNote("The export failed. A shorter length may work.");
  } finally {
    clearInterval(progress);
    button.disabled = false;
  }
};

const exportMidi = (): void => {
  const seconds = exportSeconds();
  download(
    encodeMidi(params, midi.settings(), seconds),
    "audio/midi",
    `${exportName(params, seconds)}.mid`,
  );
};

$("sh-export-wav").addEventListener("click", () => void exportWav());
$("sh-export-midi").addEventListener("click", exportMidi);

// --- controls --------------------------------------------------------------------

let hashTimer = 0;

const change = (key: ParamKey, value: number): void => {
  params[key] = sanitize(key, value);
  syncRig();
  refreshers.forEach((refresh) => refresh());
  clearTimeout(hashTimer);
  hashTimer = window.setTimeout(() => {
    const hash = encodeParams(params);
    history.replaceState(
      null,
      "",
      hash ? `#${hash}` : location.pathname + location.search,
    );
  }, 250);
};

const headline = (text: string): string =>
  text.replace(/\b[a-z]/g, (c) => c.toUpperCase());

const percent = (v: number): string => `${Math.round(v * 100)}%`;
const hertz = (v: number): string =>
  v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`;
const octaves = (v: number): string => `${v.toFixed(1)} oct`;

const SVG = "http://www.w3.org/2000/svg";
/** The painted size of a knob, and its travel, from 7:30 round to 4:30. */
const KNOB = 54;
const KNOB_START = 135;
const KNOB_SWEEP = 270;
/** Pixels of drag from one end to the other; shift makes it finer. */
const KNOB_DRAG = 180;

/** A knob drawn over a real range input, which handles keys and focus. */
const knob = (
  parent: string,
  key: ParamKey,
  label: string,
  format: (v: number) => string = percent,
  name = label,
): void => {
  const row = document.createElement("label");
  row.className = "sh-knob";
  const text = document.createElement("span");
  text.className = "sh-label";
  text.textContent = label;

  const face = document.createElement("span");
  face.className = "sh-knob-face";
  const input = document.createElement("input");
  input.type = "range";
  input.min = "0";
  input.max = "1";
  input.step = "0.01";
  input.setAttribute("aria-label", name);
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${KNOB} ${KNOB}`);
  const arc = document.createElementNS(SVG, "circle");
  arc.setAttribute("cx", String(KNOB / 2));
  arc.setAttribute("cy", String(KNOB / 2));
  arc.setAttribute("r", String(KNOB / 2 - 3));
  arc.setAttribute("pathLength", "360");
  arc.setAttribute(
    "transform",
    `rotate(${KNOB_START} ${KNOB / 2} ${KNOB / 2})`,
  );
  svg.append(arc);
  const cap = document.createElement("span");
  cap.className = "sh-knob-cap";
  const divot = document.createElement("span");
  divot.className = "sh-knob-divot";
  cap.append(divot);
  face.append(input, svg, cap);

  const output = document.createElement("output");
  row.append(text, face, output);
  $(parent).append(row);

  input.addEventListener("input", () =>
    change(key, fromUnit(key, Number(input.value))),
  );

  let unit = 0;
  let lastY = 0;
  face.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    face.setPointerCapture(e.pointerId);
    unit = toUnit(key, params[key]);
    lastY = e.clientY;
  });
  face.addEventListener("pointermove", (e) => {
    if (!face.hasPointerCapture(e.pointerId)) return;
    const travel = ((lastY - e.clientY) / KNOB_DRAG) * (e.shiftKey ? 0.2 : 1);
    lastY = e.clientY;
    unit = Math.max(0, Math.min(1, unit + travel));
    change(key, fromUnit(key, unit));
  });
  face.addEventListener("dblclick", () => change(key, spec(key).value));

  refreshers.push(() => {
    const at = toUnit(key, params[key]);
    input.value = String(at);
    arc.setAttribute("stroke-dasharray", `${at * KNOB_SWEEP} 360`);
    arc.style.visibility = at > 0.002 ? "" : "hidden";
    const angle = ((KNOB_START + at * KNOB_SWEEP) * Math.PI) / 180;
    const reach = KNOB / 4 - 2;
    divot.style.translate = `${reach * Math.cos(angle)}px ${reach * Math.sin(angle)}px`;
    const readout = format(params[key]);
    input.setAttribute("aria-valuetext", readout);
    output.textContent = readout;
  });
};

const buttons = (
  parent: string,
  labels: string[],
  pressed: (i: number) => boolean,
  press: (i: number) => void,
): HTMLButtonElement[] =>
  labels.map((label, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sh-tab";
    button.textContent = label;
    button.addEventListener("click", () => press(i));
    $(parent).append(button);
    refreshers.push(() =>
      button.setAttribute("aria-pressed", String(pressed(i))),
    );
    return button;
  });

const DIRECTIONS = [-1, 0, 1];
buttons(
  "sh-dir",
  ["Fall", "Hold", "Rise"],
  (i) => params.dir === DIRECTIONS[i],
  (i) => change("dir", DIRECTIONS[i]),
);
knob("sh-motion-knobs", "speed", "Speed", (v) => `${v.toFixed(2)} st/s`);
buttons(
  "sh-stride",
  ["Glide", "1", "2", "3", "4", "5", "6"],
  (i) => params.stride === i,
  (i) => change("stride", i),
).forEach((button, i) => {
  if (i) button.setAttribute("aria-label", `Jump ${i} semitones at a time`);
});

const rootKeys = buttons(
  "sh-root",
  NOTES,
  (i) => params.root === i,
  (i) => change("root", i),
);

buttons(
  "sh-chord",
  INTERVALS,
  (i) => ((params.chord >> i) & 1) === 1,
  (i) => {
    const next = params.chord ^ (1 << i);
    if (next) change("chord", next);
  },
);
const chordSelect = $<HTMLSelectElement>("sh-chord-name");
for (const [name, mask] of CHORDS) {
  chordSelect.add(new Option(headline(name), String(mask)));
}
const custom = new Option("Custom", "");
custom.disabled = true;
chordSelect.add(custom);
chordSelect.addEventListener("change", () =>
  change("chord", Number(chordSelect.value)),
);
refreshers.push(() => {
  const known = CHORDS.some(([, mask]) => mask === params.chord);
  chordSelect.value = known ? String(params.chord) : "";
});

knob("sh-waves", "sine", "Sine");
knob("sh-waves", "triangle", "Triangle");
knob("sh-waves", "saw", "Saw");
knob("sh-waves", "pulse", "Pulse");
knob("sh-waves", "pulseWidth", "Width", percent, "Pulse width");
knob("sh-waves", "noise", "Noise");
knob("sh-waves", "detune", "Detune", (v) => `${v.toFixed(1)} ct`);

buttons(
  "sh-filter-type",
  FILTERS.map(headline),
  (i) => params.filter === i,
  (i) => change("filter", i),
);
knob("sh-filter", "cutoff", "Cutoff", hertz);
knob("sh-filter", "resonance", "Reso", percent, "Resonance");
knob("sh-filter", "lfoDepth", "Sweep", octaves);
knob("sh-filter", "lfoRate", "Rate", (v) => `${v.toFixed(2)} Hz`, "Sweep rate");

knob("sh-tone", "center", "Register", hertz);
knob("sh-tone", "width", "Bell", octaves, "Bell width");
knob("sh-tone", "drive", "Drive");
knob("sh-tone", "wow", "Wow", percent, "Tape wow");
knob("sh-tone", "spread", "Stereo");
knob("sh-tone", "space", "Space");
knob("sh-tone", "volume", "Volume");

$("sh-play").addEventListener("click", toggle);

const root = $("sh-root-layout");
const togglePanel = (): void => {
  const bare = root.classList.toggle("sh-bare");
  $("sh-hide").textContent = bare ? "Show Controls" : "Hide Controls";
};
$("sh-hide").addEventListener("click", togglePanel);

window.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  const target = e.target as HTMLElement;
  // space already presses a focused button, and letters search a select
  if (target.closest("button, select")) {
    if (e.key === " " || target.closest("select")) return;
  }
  if (e.key === " ") {
    e.preventDefault();
    toggle();
  } else if (e.key === "h") {
    togglePanel();
  }
});

window.addEventListener("hashchange", () => {
  Object.assign(params, decodeParams(location.hash.slice(1)));
  syncRig();
  refreshers.forEach((refresh) => refresh());
});

// --- picture ---------------------------------------------------------------------

const canvas = $<HTMLCanvasElement>("sh-canvas");
const spiral = new Spiral(canvas);

const steer = (e: PointerEvent): void => {
  const box = canvas.getBoundingClientRect();
  const hit = spiral.pick(e.clientX - box.left, e.clientY - box.top);
  if (hit.root !== params.root) change("root", hit.root);
  change("cutoff", hit.hz);
};
canvas.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  steer(e);
});
// touching the spiral is asking to hear it (click, because a browser may not
// count a touch's pointerdown as permission to play)
canvas.addEventListener("click", () => {
  if (!playing) void start();
});
canvas.addEventListener("pointermove", (e) => {
  if (canvas.hasPointerCapture(e.pointerId)) steer(e);
});

let before = performance.now();
let sounding = -1;

const tick = (time: number): void => {
  const seconds = Math.min(0.1, Math.max(0, (time - before) / 1000));
  before = time;
  if (!playing) {
    // no turning without sound: it only settles onto the root and waits
    motion.advance(seconds, { ...params, dir: 0 });
    cutoffShown = params.cutoff;
  }
  spiral.draw({
    params,
    position: motion.position,
    cutoff: cutoffShown,
    velocity: playing && !params.stride ? (params.dir * params.speed) / 12 : 0,
    analyser: playing && rig ? rig.analyser : null,
  });
  // mark the key the root is passing through right now
  const key = mod(Math.round(motion.position * 12), 12);
  if (key !== sounding) {
    rootKeys[sounding]?.classList.remove("sh-now");
    rootKeys[key].classList.add("sh-now");
    sounding = key;
  }
  requestAnimationFrame(tick);
};

refreshers.forEach((refresh) => refresh());
requestAnimationFrame(tick);
