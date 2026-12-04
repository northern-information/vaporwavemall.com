// 3Y3R1E: an rpg with everything subtracted.
// Pure game logic. No DOM. The rng is injectable so it can be tested.
// Each iteration of the game is a Ruleset; the Game class plays any of them.

export type Cost = Record<string, number>;

interface NodeBase {
  id: string;
  x: number;
  y: number;
  /** Display name. The id is used where there is none. */
  name?: string;
  /** Short mark drawn inside the node. */
  glyph?: string;
}

/** The words and marks a ruleset uses for the things every ruleset has. */
export interface Lexicon {
  tick: string; // unit suffix, as in "+1t"
  ticks: string; // heading for the tick count
  T: string; // mark for a true outcome
  F: string;
  tName: string;
  fName: string;
  linger: string;
  /** How the three levers are offered. Defaults suit the plain rulesets. */
  respin?: string; // hint beside the reels
  bend?: string; // word for shifting a 2d6
  ward?: string; // button for skipping a 2d6
  warded?: string; // past tense, for the log
}

export interface MajorDef {
  id: string;
  glyph?: string;
  name?: string;
  note: string;
}
export interface EventNode extends NodeBase {
  kind: "event";
  res: string; // a resource, or "cycle" to pay each in turn
  p: number; // probability a reel lands true
  charges: number;
}
export interface DecisionNode extends NodeBase {
  kind: "decision";
  stakes: string[];
  target: number;
}
export interface GateNode extends NodeBase {
  kind: "gate";
  needT: number;
  needF: number;
  key: Cost;
}
export interface TerminalNode extends NodeBase {
  kind: "terminal";
  needT: number;
  needF: number;
  key: Cost;
  alive: string[];
  dead: string[];
}
export type MapNode = EventNode | DecisionNode | GateNode | TerminalNode;

export interface Edge {
  a: string;
  b: string;
  ticks: number;
  toll?: Cost;
  heldBy?: string;
}

export interface Ruleset {
  version: number;
  viewBox: string;
  portrait: boolean;
  resources: string[];
  lex: Lexicon;
  majors: MajorDef[];
  nodes: MapNode[];
  edges: Edge[];
  start: Cost;
  /** Re-spin one reel of a small event. */
  respin: { res: string; cost: number };
  /** Shift a 2d6 by ±1 per unit, up to max. */
  bend: { res: string; max: number };
  /** Skip a 2d6 entirely. */
  ward: { res: string; cost: number } | null;
  /** What an event pays when all three reels agree. Otherwise it pays 1. */
  triple: number;
  /** Paid out when a staked major survives. */
  boon: Cost;
  /** Majors with passive effects while alive. */
  /** Lines shown under an event's verdict, by outcome. */
  flavor?: { T: string[]; F: string[] };
  /** Scene art, as site paths. */
  art?: { banner: string; decision: string; endings: Record<string, string> };
  /** Which sprite plays whom: the player, a passing foe, and each major. */
  cast?: { player: string; minor: string; majors: Record<string, string> };
  /** CSS custom properties that recolour the page. */
  theme?: Record<string, string>;
  tollDiscount?: string;
  rollBonus?: string;
  payoutBonus?: string;
  rules: string[];
}

export const LINGER_TICKS = 1;

const ev = (
  id: string,
  x: number,
  y: number,
  res: string,
  p: number,
  charges = 3,
): EventNode => ({ kind: "event", id, x, y, res, p, charges });

const PLAIN: Lexicon = {
  tick: "t",
  ticks: "t",
  T: "T",
  F: "F",
  tName: "T",
  fName: "F",
  linger: "linger",
};

// ---------- v1 ----------

const V1_EDGES: Edge[] = [
  { a: "0", b: "1", ticks: 2 },
  { a: "0", b: "2", ticks: 1 },
  { a: "0", b: "3", ticks: 2 },
  { a: "1", b: "2", ticks: 1 },
  { a: "2", b: "3", ticks: 1 },
  { a: "1", b: "D1", ticks: 1 },
  { a: "2", b: "D1", ticks: 1 },
  { a: "2", b: "4", ticks: 1 },
  { a: "3", b: "4", ticks: 1 },
  { a: "1", b: "G1", ticks: 2 },
  { a: "2", b: "5", ticks: 1, toll: { b: 2 } },
  { a: "D1", b: "5", ticks: 1 },
  { a: "4", b: "5", ticks: 1 },
  { a: "4", b: "D2", ticks: 1 },
  { a: "3", b: "D2", ticks: 2, toll: { c: 1 } },
  { a: "G1", b: "6", ticks: 1 },
  { a: "G1", b: "8", ticks: 2, heldBy: "Σ" },
  { a: "5", b: "6", ticks: 1 },
  { a: "5", b: "G2", ticks: 1 },
  { a: "5", b: "7", ticks: 1 },
  { a: "D2", b: "7", ticks: 1 },
  { a: "D2", b: "9", ticks: 2, toll: { a: 2 } },
  { a: "6", b: "8", ticks: 1 },
  { a: "6", b: "D3", ticks: 1, heldBy: "Φ" },
  { a: "G2", b: "D3", ticks: 1 },
  { a: "7", b: "D3", ticks: 1 },
  { a: "7", b: "9", ticks: 1 },
  { a: "8", b: "X1", ticks: 1 },
  { a: "D3", b: "X3", ticks: 1 },
  { a: "9", b: "X2", ticks: 1 },
];

export const V1: Ruleset = {
  version: 1,
  viewBox: "0 0 960 640",
  portrait: false,
  resources: ["a", "b", "c"],
  lex: PLAIN,
  majors: [
    { id: "Σ", note: "alive: every toll costs 1 less. holds G1–8." },
    { id: "Λ", note: "alive: +1 to every 2d6." },
    { id: "Φ", note: "holds 6–D3." },
    { id: "Ψ", note: "alive: every event pays +1." },
    { id: "Ω", note: "inert. X2 wants it dead. X3 wants it alive." },
  ],
  nodes: [
    ev("0", 60, 320, "cycle", 0.5, Infinity),
    ev("1", 200, 160, "b", 0.7),
    ev("2", 200, 320, "a", 0.5),
    ev("3", 200, 480, "c", 0.3),
    ev("4", 340, 400, "a", 0.3),
    ev("5", 480, 320, "b", 0.5, 4),
    ev("6", 620, 200, "c", 0.7),
    ev("7", 620, 440, "b", 0.3),
    ev("8", 760, 120, "a", 0.7),
    ev("9", 760, 520, "c", 0.5),
    {
      kind: "decision",
      id: "D1",
      x: 340,
      y: 240,
      stakes: ["Σ", "Λ"],
      target: 6,
    },
    {
      kind: "decision",
      id: "D2",
      x: 480,
      y: 520,
      stakes: ["Φ", "Ψ"],
      target: 7,
    },
    {
      kind: "decision",
      id: "D3",
      x: 760,
      y: 320,
      stakes: ["Ω", "Λ"],
      target: 8,
    },
    {
      kind: "gate",
      id: "G1",
      x: 480,
      y: 120,
      needT: 4,
      needF: 0,
      key: { a: 2 },
    },
    {
      kind: "gate",
      id: "G2",
      x: 620,
      y: 320,
      needT: 0,
      needF: 4,
      key: { b: 2 },
    },
    {
      kind: "terminal",
      id: "X1",
      x: 900,
      y: 120,
      needT: 10,
      needF: 0,
      key: { a: 3, c: 2 },
      alive: [],
      dead: [],
    },
    {
      kind: "terminal",
      id: "X2",
      x: 900,
      y: 520,
      needT: 0,
      needF: 9,
      key: { c: 4 },
      alive: [],
      dead: ["Ω"],
    },
    {
      kind: "terminal",
      id: "X3",
      x: 900,
      y: 320,
      needT: 6,
      needF: 6,
      key: { a: 2, b: 2, c: 2 },
      alive: ["Σ", "Λ", "Φ", "Ψ", "Ω"],
      dead: [],
    },
  ],
  edges: V1_EDGES,
  start: { a: 2, b: 1, c: 0 },
  respin: { res: "a", cost: 1 },
  bend: { res: "b", max: 3 },
  ward: { res: "c", cost: 3 },
  triple: 3,
  boon: { a: 1, b: 1, c: 1 },
  tollDiscount: "Σ",
  rollBonus: "Λ",
  payoutBonus: "Ψ",
  rules: [
    "choose routes. arrive at a terminal: X1, X2 or X3. fewer ticks (t) is better.",
    "○ events resolve on a three-reel roller. majority decides T or F. each pays 1 of the node's resource, 3 on a triple. T and F accumulate. gates and terminals need critical masses of them. nodes hold a few events. lingering for another costs 1t. node 0 never runs out.",
    "◇ decisions stake a major on 2d6. roll under the target and the major is dead. this is not undone.",
    "<b>a</b> re-spins one reel (1a). <b>b</b> bends a 2d6 by ±1 each, up to ±3, before the roll. <b>c</b> wards a decision (3c): no roll, no stake. all three pay tolls on edges and keys at gates and terminals.",
  ],
};

// ---------- v2 ----------
// The same map, turned 90° counter-clockwise, with most of the rules removed:
// two resources, two levers, three majors, no tolls, no wards, no passives.
//
// Balance notes. Keys are cross-wired against the map: the T-leaning nodes
// mostly pay photon but X1 (the T terminal) wants opsin, and the F-leaning
// side is opsin-rich but X2 wants photon. So the key is always a detour, and
// it competes with the lever that resource also pays for.

const V2_RES: Record<string, string> = {
  "0": "cycle",
  "1": "opsin",
  "2": "photon",
  "3": "opsin",
  "4": "photon",
  "5": "opsin",
  "6": "photon",
  "7": "opsin",
  "8": "photon",
  "9": "opsin",
};
const V2_STAKE: Record<string, string> = { D1: "Σ", D2: "Φ", D3: "Ω" };
const V2_TERMINAL: Record<
  string,
  Pick<TerminalNode, "needT" | "needF" | "key">
> = {
  X1: { needT: 10, needF: 0, key: { opsin: 5 } },
  X2: { needT: 0, needF: 8, key: { photon: 5 } },
  X3: { needT: 7, needF: 7, key: { photon: 6, opsin: 6 } },
};

export const V2: Ruleset = {
  version: 2,
  viewBox: "40 0 560 960",
  portrait: true,
  resources: ["photon", "opsin"],
  lex: PLAIN,
  majors: [
    { id: "Σ", note: "holds G1–8." },
    { id: "Φ", note: "holds 6–D3." },
    { id: "Ω", note: "X2 wants it dead." },
  ],
  nodes: V1.nodes.map((n): MapNode => {
    const at = { x: n.y, y: 960 - n.x };
    switch (n.kind) {
      case "event":
        return { ...n, ...at, res: V2_RES[n.id] };
      case "decision":
        return { ...n, ...at, stakes: [V2_STAKE[n.id]] };
      case "gate":
        return { ...n, ...at, key: {} };
      case "terminal":
        return {
          ...n,
          ...at,
          ...V2_TERMINAL[n.id],
          alive: n.id === "X3" ? ["Σ", "Φ", "Ω"] : [],
        };
    }
  }),
  edges: V1_EDGES.map(({ toll: _toll, ...e }) => e),
  start: { photon: 1, opsin: 1 },
  respin: { res: "photon", cost: 1 },
  bend: { res: "opsin", max: 3 },
  ward: null,
  triple: 2,
  boon: { photon: 2, opsin: 2 },
  rules: [
    "choose routes upward. arrive at a terminal: X1, X2 or X3. fewer ticks (t) is better.",
    "○ events resolve on three reels. majority decides T or F. each pays 1 of the node's resource, 2 when all three agree. gates and terminals need enough T or F. lingering for another event costs 1t.",
    "◇ entering a decision stakes its major on 2d6. roll under the target and the major is dead. this is not undone. survive and it pays 2 of each.",
    "<b>photon</b> re-spins one reel. <b>opsin</b> bends a 2d6 by ±1 each, up to ±3. terminals take a key, and it is never the resource their own route pays most.",
  ],
};

// ---------- v3 ----------
// v2's rules exactly, renamed after the eye and what it does with light.
//
// ☉ lux and ☾ umbra are the two outcomes. A move is a saccade, the jump the
// eye makes between fixations. The three majors are structures light passes:
// the iris (an aperture), the optic chiasm (named for the letter χ, where the
// two nerves cross), and the pineal, the light-sensing gland long called the
// third eye. Gates are the pupil's two reflexes. Terminals are places on the
// retina: the fovea sees sharpest, a scotoma is a blind spot, and the Purkinje
// shift is the eye at dusk, between its day and night vision.

const V3_NAMES: Record<string, { name: string; glyph?: string }> = {
  "0": { name: "retina" },
  D1: { name: "iris", glyph: "◎" },
  D2: { name: "chiasm", glyph: "χ" },
  D3: { name: "pineal", glyph: "△" },
  G1: { name: "miosis", glyph: "•" },
  G2: { name: "mydriasis", glyph: "○" },
  X1: { name: "fovea", glyph: "⊙" },
  X2: { name: "scotoma", glyph: "●" },
  X3: { name: "purkinje", glyph: "◐" },
};

export const V3: Ruleset = {
  ...V2,
  version: 3,
  lex: {
    tick: "s",
    ticks: "saccades",
    T: "☉",
    F: "☾",
    tName: "lux",
    fName: "umbra",
    linger: "fixate",
  },
  majors: [
    { id: "Σ", glyph: "◎", name: "iris", note: "holds miosis–8 open." },
    {
      id: "Φ",
      glyph: "χ",
      name: "chiasm",
      note: "holds the crossing, 6–pineal.",
    },
    {
      id: "Ω",
      glyph: "△",
      name: "pineal",
      note: "the third eye. scotoma wants it dead.",
    },
  ],
  nodes: V2.nodes.map((n) => ({ ...n, ...V3_NAMES[n.id] })),
  rules: [
    "choose routes upward. each move is a saccade. arrive at the fovea, the scotoma or purkinje in as few as you can.",
    "○ events turn three reels. the majority is ☉ lux or ☾ umbra. each pays 1 of the node's resource, 2 when all three agree. gates and terminals need enough lux or umbra. fixating for another event costs 1 saccade.",
    "◇ entering a decision puts its major under 2d6. roll under the target and the major is dead. this is not undone. survive and it pays 2 of each.",
    "<b>photon</b> re-spins one reel. <b>opsin</b> bends a 2d6 by ±1 each, up to ±3. terminals take a key, and it is never the resource their own route pays most.",
  ],
};

// ---------- v4 ----------
// The same map and thresholds, retold. You are a domina who works the night
// and fights the shadowmen who come with it. Three of them matter: a patron,
// a keeper, and the hollow one who follows you.
//
// The resources are the three things you can feel about a situation, and
// spending one is answering with it. Apathy shrugs a reel off and spins it
// again. Hate forces the dice, either way. Love spares: no roll, no one
// staked. Each ending wants a key in the feeling it is about, and as in v2
// that feeling is the one its own route pays least.

const V4_NODES: Record<
  string,
  { name?: string; glyph?: string; res?: string }
> = {
  "0": { name: "dusk" },
  "1": { res: "hate" },
  "2": { res: "apathy" },
  "3": { res: "apathy" },
  "4": { res: "love" },
  "5": { res: "hate" },
  "6": { res: "love" },
  "7": { res: "apathy" },
  "8": { res: "hate" },
  "9": { res: "love" },
  D1: { name: "parlor", glyph: "♦" },
  D2: { name: "alley", glyph: "♣" },
  D3: { name: "cellar", glyph: "♠" },
  G1: { name: "rope", glyph: "≡" },
  G2: { name: "backdoor", glyph: "∩" },
  X1: { name: "dawn", glyph: "☼" },
  X2: { name: "grave", glyph: "†" },
  X3: { name: "embrace", glyph: "∞" },
};
const V4_KEY: Record<string, Cost> = {
  X1: { apathy: 5 },
  X2: { hate: 5 },
  X3: { love: 5 },
};
const ART = "/assets/images/3y3r1e";

export const V4: Ruleset = {
  ...V2,
  version: 4,
  resources: ["love", "hate", "apathy"],
  lex: {
    tick: "h",
    ticks: "hours",
    T: "♛",
    F: "○",
    tName: "command",
    fName: "yield",
    linger: "stay",
    respin: "or answer with apathy: press a reel to spin it again",
    bend: "force",
    ward: "spare, with love",
    warded: "spared",
  },
  majors: [
    { id: "Σ", glyph: "♦", name: "patron", note: "keeps the rope–8 way open." },
    {
      id: "Φ",
      glyph: "♣",
      name: "keeper",
      note: "keeps the way from 6 to the cellar.",
    },
    {
      id: "Ω",
      glyph: "♠",
      name: "hollow",
      note: "the one who follows you. the grave wants it dead.",
    },
  ],
  nodes: V2.nodes.map((n): MapNode => {
    const v = V4_NODES[n.id];
    const named = { ...n, name: v.name, glyph: v.glyph };
    if (named.kind === "event") return { ...named, res: v.res ?? "cycle" };
    if (named.kind === "terminal") return { ...named, key: V4_KEY[n.id] };
    return named;
  }),
  start: { love: 1, hate: 1, apathy: 1 },
  respin: { res: "apathy", cost: 1 },
  bend: { res: "hate", max: 3 },
  ward: { res: "love", cost: 3 },
  boon: { love: 1, hate: 1, apathy: 1 },
  flavor: {
    T: [
      "a shadowman on the stairs. you put him on his knees.",
      "a client forgets the rules. you remind him.",
      "you say one word. the room obeys.",
      "the chain goes taut in your hand.",
      "he asks permission. you make him wait.",
      "a shadow reaches for you. you take its wrist.",
      "you do not raise your voice. you never have to.",
    ],
    F: [
      "a shadowman slips past you into the dark.",
      "you let this one have the last word.",
      "a heel catches on the brick. you give ground.",
      "you are tired. the shadow is not.",
      "the candle gutters and you step back.",
      "you let this one go.",
      "for a moment you are the one being watched.",
    ],
  },
  art: {
    banner: `${ART}/street.jpg`,
    decision: `${ART}/parlor.jpg`,
    endings: { X3: `${ART}/street.jpg` },
  },
  cast: {
    player: "domina",
    minor: "shade",
    majors: { Σ: "patron", Φ: "keeper", Ω: "hollow" },
  },
  theme: {
    "--ey-lux": "#e2b24c",
    "--ey-umbra": "#9d92c4",
    "--ey-dire": "#efe6d8",
    "--ey-r0": "#ff4d6d",
    "--ey-r1": "#b574ff",
    "--ey-r2": "#8fb27e",
  },
  rules: [
    "you work the night. choose routes upward, hour by hour, and end it at dawn, at the grave or in an embrace, in as few hours as you can.",
    "○ each stop is a small situation, settled on three reels. the majority is ♛ command or ○ yield. it pays 1 of the feeling that place gives, 2 when all three agree. the rope, the backdoor and the endings need enough command or yield. staying for another costs an hour.",
    "◇ the parlor, the alley and the cellar each hold a shadowman who matters. entering puts him under 2d6. roll under the number and he is dead. this is not undone. if he lives he gives 1 of each.",
    "your feelings are your answers. <b>apathy</b> shrugs a reel off and spins it again. <b>hate</b> forces the dice by ±1 each, up to ±3, either way. <b>love</b> spares him: 3 love, no roll.",
    "dawn asks 5 apathy. the grave asks 5 hate and the hollow one dead. the embrace asks 5 love and all three alive.",
  ],
};

export const RULESETS: Record<number, Ruleset> = {
  1: V1,
  2: V2,
  3: V3,
  4: V4,
};
export const LATEST = 4;

// ---------- helpers ----------

export const formatCost = (cost: Cost): string =>
  Object.entries(cost)
    .filter(([, v]) => v > 0)
    .map(([r, v]) => (r.length === 1 ? `${v}${r}` : `${v} ${r}`))
    .join(r1(cost) ? " " : ", ");

function r1(cost: Cost): boolean {
  return Object.keys(cost).every((r) => r.length === 1);
}

/** Probability that 2d6 + mod >= target. */
export const odds = (target: number, mod: number): number => {
  let hits = 0;
  for (let i = 1; i <= 6; i++)
    for (let j = 1; j <= 6; j++) if (i + j + mod >= target) hits++;
  return hits / 36;
};

export interface MoveInfo {
  ok: boolean;
  reason?: string;
  ticks: number;
  cost: Cost;
}

export type Pending =
  | { kind: "event"; reels: boolean[] }
  | { kind: "decision"; candidates: string[]; target: number };

export interface EventResult {
  outcome: boolean;
  triple: boolean;
  res: string;
  amount: number;
}
export interface RollResult {
  stake: string;
  dice: [number, number];
  mod: number;
  total: number;
  target: number;
  survived: boolean;
}

export class Game {
  at = "0";
  ticks = 0;
  t = 0;
  f = 0;
  res: Cost = {};
  alive: Record<string, boolean> = {};
  charges: Record<string, number> = {};
  opened = new Set<string>();
  resolved = new Set<string>();
  pending: Pending | null = null;
  done: string | null = null;
  log: string[] = [];
  private cycle = 0;
  private byId: Map<string, MapNode>;

  constructor(
    readonly rules: Ruleset,
    private rng: () => number = Math.random,
  ) {
    this.byId = new Map(rules.nodes.map((n) => [n.id, n]));
    for (const r of rules.resources) this.res[r] = rules.start[r] ?? 0;
    for (const m of rules.majors) this.alive[m.id] = true;
    for (const n of rules.nodes)
      if (n.kind === "event") this.charges[n.id] = n.charges;
  }

  node(id: string): MapNode {
    const n = this.byId.get(id);
    if (!n) throw new Error(`no node ${id}`);
    return n;
  }

  edgeBetween(a: string, b: string): Edge | undefined {
    return this.rules.edges.find(
      (e) => (e.a === a && e.b === b) || (e.a === b && e.b === a),
    );
  }

  /** Display name of a node. */
  label(id: string): string {
    return this.node(id).name ?? id;
  }

  /** Display name of a major. */
  major(id: string): string {
    return this.rules.majors.find((m) => m.id === id)?.name ?? id;
  }

  get aliveCount(): number {
    return this.rules.majors.filter((m) => this.alive[m.id]).length;
  }

  private has(major: string | undefined): boolean {
    return !!major && this.alive[major];
  }

  canPay(cost: Cost): boolean {
    return Object.entries(cost).every(([r, v]) => (this.res[r] ?? 0) >= v);
  }

  private pay(cost: Cost): void {
    for (const [r, v] of Object.entries(cost)) this.res[r] -= v;
  }

  private gain(cost: Cost): void {
    for (const [r, v] of Object.entries(cost)) this.res[r] += v;
  }

  /** Toll after any discount. */
  toll(edge: Edge): Cost {
    const out: Cost = {};
    for (const [r, v] of Object.entries(edge.toll ?? {})) {
      const left = v - (this.has(this.rules.tollDiscount) ? 1 : 0);
      if (left > 0) out[r] = left;
    }
    return out;
  }

  /** What the next event at this node pays in. */
  eventRes(n: EventNode): string {
    const all = this.rules.resources;
    return n.res === "cycle" ? all[this.cycle % all.length] : n.res;
  }

  moveInfo(to: string): MoveInfo {
    const no = (reason: string): MoveInfo => ({
      ok: false,
      reason,
      ticks: 0,
      cost: {},
    });
    const lex = this.rules.lex;
    if (this.done) return no("the run is over");
    if (this.pending) return no("something is unresolved here");
    const edge = this.edgeBetween(this.at, to);
    if (!edge) return no("not adjacent");
    if (edge.heldBy && !this.alive[edge.heldBy])
      return no(
        `${this.major(edge.heldBy)} held this. ${this.major(edge.heldBy)} is dead`,
      );

    const dest = this.node(to);
    const cost: Cost = { ...this.toll(edge) };
    if (
      (dest.kind === "gate" && !this.opened.has(dest.id)) ||
      dest.kind === "terminal"
    ) {
      if (this.t < dest.needT)
        return no(`needs ${lex.T}≥${dest.needT} (have ${this.t})`);
      if (this.f < dest.needF)
        return no(`needs ${lex.F}≥${dest.needF} (have ${this.f})`);
      for (const [r, v] of Object.entries(dest.key))
        cost[r] = (cost[r] ?? 0) + v;
    }
    if (dest.kind === "terminal") {
      for (const m of dest.alive)
        if (!this.alive[m]) return no(`needs ${this.major(m)} alive`);
      for (const m of dest.dead)
        if (this.alive[m]) return no(`needs ${this.major(m)} dead`);
    }
    if (!this.canPay(cost))
      return {
        ok: false,
        reason: `cannot pay ${formatCost(cost)}`,
        ticks: edge.ticks,
        cost,
      };
    return { ok: true, ticks: edge.ticks, cost };
  }

  move(to: string): MoveInfo {
    const info = this.moveInfo(to);
    if (!info.ok) return info;
    this.pay(info.cost);
    this.ticks += info.ticks;
    const paid = formatCost(info.cost);
    this.say(
      `→ ${this.label(to)}  +${info.ticks}${this.rules.lex.tick}${paid ? `  −${paid}` : ""}`,
    );
    this.at = to;

    const n = this.node(to);
    if (n.kind === "event") {
      if (this.charges[n.id] > 0) this.spin(n);
    } else if (n.kind === "decision") {
      if (!this.resolved.has(n.id)) {
        const candidates = n.stakes.filter((m) => this.alive[m]);
        if (candidates.length === 0) {
          this.resolved.add(n.id);
          this.say(`${this.label(n.id)}: nothing left to stake`);
        } else {
          this.pending = { kind: "decision", candidates, target: n.target };
        }
      }
    } else if (n.kind === "gate") {
      if (!this.opened.has(n.id)) {
        this.opened.add(n.id);
        this.say(`${this.label(n.id)} opens`);
      }
    } else {
      this.done = n.id;
      this.say(
        `${this.label(n.id)} reached. ${this.ticks}${this.rules.lex.tick}. ${this.aliveCount}/${this.rules.majors.length} alive`,
      );
    }
    return info;
  }

  private spin(n: EventNode): void {
    this.pending = {
      kind: "event",
      reels: [0, 1, 2].map(() => this.rng() < n.p),
    };
  }

  canLinger(): boolean {
    const n = this.node(this.at);
    return (
      !this.done &&
      !this.pending &&
      n.kind === "event" &&
      this.charges[n.id] > 0
    );
  }

  /** Stay put and trigger another event. Costs time. */
  linger(): boolean {
    if (!this.canLinger()) return false;
    this.ticks += LINGER_TICKS;
    this.spin(this.node(this.at) as EventNode);
    return true;
  }

  canRespin(): boolean {
    const { res, cost } = this.rules.respin;
    return this.pending?.kind === "event" && this.res[res] >= cost;
  }

  /** Spend to re-spin one reel of the pending event. */
  respin(i: number): boolean {
    const p = this.pending;
    if (p?.kind !== "event" || i < 0 || i > 2 || !this.canRespin())
      return false;
    this.res[this.rules.respin.res] -= this.rules.respin.cost;
    p.reels[i] = this.rng() < (this.node(this.at) as EventNode).p;
    return true;
  }

  /** What accepting the pending event would give. */
  peek(): EventResult | null {
    const p = this.pending;
    if (p?.kind !== "event") return null;
    const trues = p.reels.filter(Boolean).length;
    const triple = trues === 3 || trues === 0;
    return {
      outcome: trues >= 2,
      triple,
      res: this.eventRes(this.node(this.at) as EventNode),
      amount:
        (triple ? this.rules.triple : 1) +
        (this.has(this.rules.payoutBonus) ? 1 : 0),
    };
  }

  accept(): EventResult | null {
    const p = this.pending;
    const r = this.peek();
    if (p?.kind !== "event" || !r) return null;
    const n = this.node(this.at) as EventNode;
    const { T, F } = this.rules.lex;
    if (r.outcome) this.t++;
    else this.f++;
    this.res[r.res] += r.amount;
    this.charges[n.id]--;
    if (n.res === "cycle") this.cycle++;
    this.pending = null;
    this.say(
      `${this.label(n.id)}: ${p.reels.map((x) => (x ? T : F)).join("")} → ${r.outcome ? T : F}  +${formatCost({ [r.res]: r.amount })}`,
    );
    return r;
  }

  /** Total modifier a roll would get for a given bend. */
  rollMod(bend: number): number {
    return bend + (this.has(this.rules.rollBonus) ? 1 : 0);
  }

  /** Stake a major on 2d6. Each point of bend costs one. Irrevocable. */
  roll(stake: string, bend = 0): RollResult | null {
    const p = this.pending;
    const { res, max } = this.rules.bend;
    if (p?.kind !== "decision" || !p.candidates.includes(stake)) return null;
    if (!Number.isInteger(bend) || Math.abs(bend) > max) return null;
    if (this.res[res] < Math.abs(bend)) return null;
    this.res[res] -= Math.abs(bend);
    const die = () => 1 + Math.floor(this.rng() * 6);
    const dice: [number, number] = [die(), die()];
    const mod = this.rollMod(bend);
    const total = dice[0] + dice[1] + mod;
    const survived = total >= p.target;
    if (survived) this.gain(this.rules.boon);
    else this.alive[stake] = false;
    this.resolved.add(this.at);
    this.pending = null;
    const who = this.major(stake);
    const here = this.label(this.at);
    this.say(
      `${here === who ? "" : `${here}: `}${who} staked. ${dice[0]}+${dice[1]}${mod ? (mod > 0 ? `+${mod}` : mod) : ""}=${total} vs ${p.target}. ` +
        (survived
          ? `${who} lives. +${formatCost(this.rules.boon)}`
          : `${who} is dead`),
    );
    return { stake, dice, mod, total, target: p.target, survived };
  }

  /** Pay to not roll at all, where the ruleset allows it. */
  ward(): boolean {
    const w = this.rules.ward;
    if (!w || this.pending?.kind !== "decision" || this.res[w.res] < w.cost)
      return false;
    this.res[w.res] -= w.cost;
    this.resolved.add(this.at);
    this.pending = null;
    this.say(
      `${this.label(this.at)}: ${this.rules.lex.warded ?? "warded"}. −${formatCost({ [w.res]: w.cost })}. no one is staked`,
    );
    return true;
  }

  private say(line: string): void {
    this.log.push(line);
  }
}
