// 3Y3R1E v5, the ascent: the parts with no DOM in them.
// A tower of seven floors, one per chakra. Each floor is a band of platforms
// generated from a seed and ends at a shrine that spans the tower.

export const VIEW_W = 180;
export const VIEW_H = 320;

/** How far one leap carries: up, down, and across a gap. */
export const MAX_UP = 46;
export const MAX_DOWN = 150;
export const MAX_GAP = 92;

export interface Floor {
  name: string; // the chakra
  place: string; // where on the body
  demon: string; // what blocks it
  color: string;
}

// Each chakra is closed by its own demon. They are all her.
export const FLOORS: Floor[] = [
  { name: "muladhara", place: "root", demon: "fear", color: "#e23a44" },
  { name: "svadhisthana", place: "sacral", demon: "guilt", color: "#f08a3c" },
  { name: "manipura", place: "solar plexus", demon: "shame", color: "#f2cf45" },
  { name: "anahata", place: "heart", demon: "grief", color: "#5fcf7a" },
  { name: "vishuddha", place: "throat", demon: "lies", color: "#4fb6ff" },
  { name: "ajna", place: "third eye", demon: "illusion", color: "#7b6cff" },
  { name: "sahasrara", place: "crown", demon: "attachment", color: "#d9a8ff" },
];

export interface Platform {
  x: number;
  w: number;
  alt: number; // altitude of its top surface; up is positive
  floor: number;
  shrine: boolean;
}

/** mulberry32: a small seeded generator, so a run can be replayed. */
export const rng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Horizontal gap between two platforms; 0 if they overlap. */
export const gap = (a: Platform, b: Platform): number =>
  Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));

/** Can a leap from somewhere on `from` land somewhere on `to`? */
export const canReach = (
  from: Platform,
  to: Platform,
  maxGap = MAX_GAP,
): boolean => {
  const rise = to.alt - from.alt;
  return rise <= MAX_UP && rise >= -MAX_DOWN && gap(from, to) <= maxGap;
};

export const ROWS_PER_FLOOR = 7;

/**
 * Build the tower. Index 0 is the ground. Every platform can reach at least
 * one platform in the row above it, so no run is ever walled off.
 */
export const generate = (seed: number): Platform[] => {
  const rand = rng(seed);
  const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
  const out: Platform[] = [
    { x: 0, w: VIEW_W, alt: 0, floor: 0, shrine: false },
  ];
  let below = [out[0]];
  let alt = 0;

  const row = (floor: number): Platform[] => {
    for (;;) {
      const n = rand() < 0.45 ? 3 : 2;
      const slot = VIEW_W / n;
      const made: Platform[] = [];
      for (let i = 0; i < n; i++) {
        const w = Math.round(between(30, Math.min(56, slot - 8)));
        const x = Math.round(i * slot + between(2, slot - w - 2));
        made.push({ x, w, alt, floor, shrine: false });
      }
      if (below.every((b) => made.some((m) => canReach(b, m)))) return made;
    }
  };

  for (let floor = 0; floor < FLOORS.length; floor++) {
    for (let r = 0; r < ROWS_PER_FLOOR; r++) {
      alt += Math.round(between(30, 40));
      below = row(floor);
      out.push(...below);
    }
    alt += Math.round(between(32, 40));
    below = [{ x: 0, w: VIEW_W, alt, floor, shrine: true }];
    out.push(...below);
  }
  return out;
};

/** What a shrine offers. Each is one of the three things she can feel. */
export interface Boons {
  love: number;
  hate: number;
  apathy: number;
}

export const whipReach = (b: Boons) => 26 + 5 * b.hate;
export const whipDamage = (b: Boons) => 1 + Math.floor(b.hate / 2);
export const leapGap = (b: Boons) => MAX_GAP + 8 * b.apathy;
/** Altitude per second that the floor of the tower rises. */
export const lavaSpeed = (floor: number, b: Boons) =>
  (10 + 2.4 * floor) * Math.pow(0.86, b.apathy);
