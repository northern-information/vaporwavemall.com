// subtrahend: an rpg with everything subtracted.
// Pure game logic. No DOM. The rng is injectable so it can be tested.

export type Res = "a" | "b" | "c";
export const RESOURCES: Res[] = ["a", "b", "c"];
export type Cost = Partial<Record<Res, number>>;

export const MAJORS = ["Σ", "Λ", "Φ", "Ψ", "Ω"] as const;
export type Major = (typeof MAJORS)[number];

export const MAJOR_NOTES: Record<Major, string> = {
  Σ: "alive: every toll costs 1 less. holds G1–8.",
  Λ: "alive: +1 to every 2d6.",
  Φ: "holds 6–D3.",
  Ψ: "alive: every event pays +1.",
  Ω: "inert. X2 wants it dead. X3 wants it alive.",
};

interface NodeBase {
  id: string;
  x: number;
  y: number;
}
export interface EventNode extends NodeBase {
  kind: "event";
  res: Res | "cycle";
  p: number; // probability a reel lands true
  charges: number;
}
export interface DecisionNode extends NodeBase {
  kind: "decision";
  stakes: [Major, Major];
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
  alive: Major[];
  dead: Major[];
}
export type MapNode = EventNode | DecisionNode | GateNode | TerminalNode;

export interface Edge {
  a: string;
  b: string;
  ticks: number;
  toll?: Cost;
  heldBy?: Major;
}

const ev = (
  id: string,
  x: number,
  y: number,
  res: Res | "cycle",
  p: number,
  charges = 3,
): EventNode => ({ kind: "event", id, x, y, res, p, charges });

// The map. It is stable. There is only one.
export const NODES: MapNode[] = [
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
  { kind: "decision", id: "D1", x: 340, y: 240, stakes: ["Σ", "Λ"], target: 6 },
  { kind: "decision", id: "D2", x: 480, y: 520, stakes: ["Φ", "Ψ"], target: 7 },
  { kind: "decision", id: "D3", x: 760, y: 320, stakes: ["Ω", "Λ"], target: 8 },
  { kind: "gate", id: "G1", x: 480, y: 120, needT: 4, needF: 0, key: { a: 2 } },
  { kind: "gate", id: "G2", x: 620, y: 320, needT: 0, needF: 4, key: { b: 2 } },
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
];

export const EDGES: Edge[] = [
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

export const RESPIN_COST = 1; // a
export const MAX_BEND = 3; // b, one per point
export const WARD_COST = 3; // c
export const LINGER_TICKS = 1;

const NODE_BY_ID = new Map(NODES.map((n) => [n.id, n]));
export const node = (id: string): MapNode => {
  const n = NODE_BY_ID.get(id);
  if (!n) throw new Error(`no node ${id}`);
  return n;
};

export const edgeBetween = (a: string, b: string): Edge | undefined =>
  EDGES.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));

export const formatCost = (cost: Cost): string =>
  RESOURCES.filter((r) => (cost[r] ?? 0) > 0)
    .map((r) => `${cost[r]}${r}`)
    .join(" ");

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
  | { kind: "decision"; candidates: Major[]; target: number };

export interface EventResult {
  outcome: boolean;
  res: Res;
  amount: number;
}
export interface RollResult {
  stake: Major;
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
  res: Record<Res, number> = { a: 2, b: 1, c: 0 };
  alive: Record<Major, boolean> = {
    Σ: true,
    Λ: true,
    Φ: true,
    Ψ: true,
    Ω: true,
  };
  charges: Record<string, number> = {};
  opened = new Set<string>();
  resolved = new Set<string>();
  pending: Pending | null = null;
  done: string | null = null;
  log: string[] = [];
  private cycle = 0;

  constructor(private rng: () => number = Math.random) {
    for (const n of NODES)
      if (n.kind === "event") this.charges[n.id] = n.charges;
  }

  get aliveCount(): number {
    return MAJORS.filter((m) => this.alive[m]).length;
  }

  canPay(cost: Cost): boolean {
    return RESOURCES.every((r) => this.res[r] >= (cost[r] ?? 0));
  }

  private pay(cost: Cost): void {
    for (const r of RESOURCES) this.res[r] -= cost[r] ?? 0;
  }

  /** Toll after Σ's discount. */
  toll(edge: Edge): Cost {
    const out: Cost = {};
    for (const r of RESOURCES) {
      const v = (edge.toll?.[r] ?? 0) - (this.alive["Σ"] ? 1 : 0);
      if (v > 0) out[r] = v;
    }
    return out;
  }

  /** What the next event at this node pays in. */
  eventRes(n: EventNode): Res {
    return n.res === "cycle" ? RESOURCES[this.cycle % 3] : n.res;
  }

  moveInfo(to: string): MoveInfo {
    const no = (reason: string): MoveInfo => ({
      ok: false,
      reason,
      ticks: 0,
      cost: {},
    });
    if (this.done) return no("the run is over");
    if (this.pending) return no("something is unresolved here");
    const edge = edgeBetween(this.at, to);
    if (!edge) return no("not adjacent");
    if (edge.heldBy && !this.alive[edge.heldBy])
      return no(`${edge.heldBy} held this. ${edge.heldBy} is dead`);

    const dest = node(to);
    const cost: Cost = { ...this.toll(edge) };
    const addKey = (key: Cost) => {
      for (const r of RESOURCES) if (key[r]) cost[r] = (cost[r] ?? 0) + key[r]!;
    };
    if (
      (dest.kind === "gate" && !this.opened.has(dest.id)) ||
      dest.kind === "terminal"
    ) {
      if (this.t < dest.needT)
        return no(`needs T≥${dest.needT} (have ${this.t})`);
      if (this.f < dest.needF)
        return no(`needs F≥${dest.needF} (have ${this.f})`);
      addKey(dest.key);
    }
    if (dest.kind === "terminal") {
      for (const m of dest.alive)
        if (!this.alive[m]) return no(`needs ${m} alive`);
      for (const m of dest.dead)
        if (this.alive[m]) return no(`needs ${m} dead`);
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
    this.say(`→ ${to}  +${info.ticks}t${paid ? `  −${paid}` : ""}`);
    this.at = to;

    const n = node(to);
    if (n.kind === "event") {
      if (this.charges[n.id] > 0) this.spin(n);
    } else if (n.kind === "decision") {
      if (!this.resolved.has(n.id)) {
        const candidates = n.stakes.filter((m) => this.alive[m]);
        if (candidates.length === 0) {
          this.resolved.add(n.id);
          this.say(`${n.id}: nothing left to stake`);
        } else {
          this.pending = { kind: "decision", candidates, target: n.target };
        }
      }
    } else if (n.kind === "gate") {
      if (!this.opened.has(n.id)) {
        this.opened.add(n.id);
        this.say(`${n.id} opens`);
      }
    } else {
      this.done = n.id;
      this.say(`${n.id} reached. ${this.ticks}t. ${this.aliveCount}/5 alive`);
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
    const n = node(this.at);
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
    this.spin(node(this.at) as EventNode);
    return true;
  }

  /** Spend a to re-spin one reel of the pending event. */
  respin(i: number): boolean {
    const p = this.pending;
    if (p?.kind !== "event" || i < 0 || i > 2 || this.res.a < RESPIN_COST)
      return false;
    this.res.a -= RESPIN_COST;
    p.reels[i] = this.rng() < (node(this.at) as EventNode).p;
    return true;
  }

  accept(): EventResult | null {
    const p = this.pending;
    if (p?.kind !== "event") return null;
    const n = node(this.at) as EventNode;
    const trues = p.reels.filter(Boolean).length;
    const outcome = trues >= 2;
    const res = this.eventRes(n);
    const amount =
      (trues === 3 || trues === 0 ? 3 : 1) + (this.alive["Ψ"] ? 1 : 0);
    if (outcome) this.t++;
    else this.f++;
    this.res[res] += amount;
    this.charges[n.id]--;
    if (n.res === "cycle") this.cycle++;
    this.pending = null;
    this.say(
      `${n.id}: ${p.reels.map((r) => (r ? "T" : "F")).join("")} → ${outcome ? "T" : "F"}  +${amount}${res}`,
    );
    return { outcome, res, amount };
  }

  /** Total modifier a roll would get for a given bend. */
  rollMod(bend: number): number {
    return bend + (this.alive["Λ"] ? 1 : 0);
  }

  /** Stake a major on 2d6. bend costs |bend| b. Irrevocable. */
  roll(stake: Major, bend = 0): RollResult | null {
    const p = this.pending;
    if (p?.kind !== "decision" || !p.candidates.includes(stake)) return null;
    if (!Number.isInteger(bend) || Math.abs(bend) > MAX_BEND) return null;
    if (this.res.b < Math.abs(bend)) return null;
    this.res.b -= Math.abs(bend);
    const die = () => 1 + Math.floor(this.rng() * 6);
    const dice: [number, number] = [die(), die()];
    const mod = this.rollMod(bend);
    const total = dice[0] + dice[1] + mod;
    const survived = total >= p.target;
    if (survived) for (const r of RESOURCES) this.res[r]++;
    else this.alive[stake] = false;
    this.resolved.add(this.at);
    this.pending = null;
    this.say(
      `${this.at}: ${stake} staked. ${dice[0]}+${dice[1]}${mod ? (mod > 0 ? `+${mod}` : mod) : ""}=${total} vs ${p.target}. ` +
        (survived ? `${stake} lives. +1a +1b +1c` : `${stake} is dead`),
    );
    return { stake, dice, mod, total, target: p.target, survived };
  }

  /** Pay c to not roll at all. */
  ward(): boolean {
    if (this.pending?.kind !== "decision" || this.res.c < WARD_COST)
      return false;
    this.res.c -= WARD_COST;
    this.resolved.add(this.at);
    this.pending = null;
    this.say(`${this.at}: warded. −${WARD_COST}c. no one is staked`);
    return true;
  }

  private say(line: string): void {
    this.log.push(line);
  }
}
