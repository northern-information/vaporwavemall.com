import {
  FLOORS,
  VIEW_W,
  canReach,
  generate,
  lavaSpeed,
  leapGap,
  whipDamage,
  whipReach,
} from "../src/ts/lib/3y3r1e-ascent-core";
import { describe, expect, it } from "vitest";
import {
  Game as Engine,
  LATEST,
  RULESETS,
  Ruleset,
  V1,
  V2,
  V3,
  V4,
  odds,
} from "../src/ts/lib/3y3r1e-engine";

class Game extends Engine {
  constructor(rng?: () => number, rules: Ruleset = V1) {
    super(rules, rng);
  }
}

/** rng that replays a fixed list, then repeats the last value. */
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
};

describe("3y3r1e engine, v1", () => {
  it("has a consistent map", () => {
    for (const rules of Object.values(RULESETS)) {
      const g = new Engine(rules);
      for (const e of rules.edges) {
        expect(() => g.node(e.a)).not.toThrow();
        expect(() => g.node(e.b)).not.toThrow();
        if (e.heldBy) expect(g.alive[e.heldBy]).toBe(true);
      }
      expect(rules.nodes.filter((n) => n.kind === "terminal")).toHaveLength(3);
      const known = (cost: Record<string, number>) =>
        Object.keys(cost).every((r) => rules.resources.includes(r));
      for (const n of rules.nodes) {
        if (n.kind === "gate" || n.kind === "terminal")
          expect(known(n.key)).toBe(true);
        if (n.kind === "event" && n.res !== "cycle")
          expect(rules.resources).toContain(n.res);
        if (n.kind === "decision")
          for (const m of n.stakes) expect(g.alive[m]).toBe(true);
      }
    }
    expect(RULESETS[LATEST]).toBe(V4);
  });

  it("computes 2d6 odds", () => {
    expect(odds(2, 0)).toBe(1);
    expect(odds(7, 0)).toBeCloseTo(21 / 36);
    expect(odds(13, 0)).toBe(0);
    expect(odds(8, 1)).toBeCloseTo(21 / 36);
  });

  it("resolves an event on arrival and pays out", () => {
    const g = new Game(seq(0)); // every reel true
    expect(g.move("2").ok).toBe(true);
    expect(g.pending?.kind).toBe("event");
    expect(g.moveInfo("0").ok).toBe(false); // must resolve first
    const r = g.accept()!;
    expect(r).toEqual({ outcome: true, triple: true, res: "a", amount: 4 }); // triple + Ψ
    expect(g.t).toBe(1);
    expect(g.ticks).toBe(1);
    expect(g.charges["2"]).toBe(2);
  });

  it("re-spins a reel for a", () => {
    const g = new Game(seq(0.9, 0.9, 0.9, 0));
    g.move("2");
    expect(g.respin(1)).toBe(true);
    expect(g.res.a).toBe(1);
    expect(g.pending).toEqual({ kind: "event", reels: [false, true, false] });
  });

  it("blocks gates below critical mass and tolls the express edge", () => {
    const g = new Game(seq(0.99));
    g.move("1");
    g.accept();
    expect(g.moveInfo("G1").reason).toMatch(/T≥4/);
    g.move("2");
    g.accept();
    // toll 2b, minus 1 while Σ lives
    expect(g.moveInfo("5").cost).toEqual({ b: 1 });
  });

  it("kills a major irrevocably on a failed roll", () => {
    const g = new Game(seq(0.99, 0.99, 0.99, 0, 0)); // FFF at 2, then snake eyes
    g.move("2");
    g.accept();
    g.move("D1");
    expect(g.pending?.kind).toBe("decision");
    const r = g.roll("Σ", 0)!;
    expect(r.total).toBe(3); // 1 + 1 + Λ
    expect(r.survived).toBe(false);
    expect(g.alive["Σ"]).toBe(false);
    expect(g.resolved.has("D1")).toBe(true);
    // Σ held G1–8, and its toll discount is gone
    g.at = "G1";
    expect(g.moveInfo("8").ok).toBe(false);
    g.at = "2";
    expect(g.moveInfo("5").cost).toEqual({ b: 2 });
  });

  it("bends a roll with b and wards with c", () => {
    const g = new Game(seq(0));
    g.at = "2";
    g.res = { a: 0, b: 3, c: 3 };
    g.move("D1");
    expect(g.roll("Σ", 4)).toBeNull();
    const r = g.roll("Σ", 3)!; // 1+1+3+Λ = 6 vs 6
    expect(r.survived).toBe(true);
    expect(g.res.b).toBe(1); // 3 spent, 1 boon

    const w = new Game(seq(0));
    w.at = "2";
    w.res = { a: 0, b: 0, c: 3 };
    w.move("D1");
    expect(w.ward()).toBe(true);
    expect(w.res.c).toBe(0);
    expect(w.aliveCount).toBe(5);
  });

  it("ends at a terminal only when its conditions hold", () => {
    const g = new Game(seq(0));
    g.at = "9";
    g.f = 9;
    g.res.c = 4;
    expect(g.moveInfo("X2").reason).toMatch(/Ω dead/);
    g.alive["Ω"] = false;
    expect(g.move("X2").ok).toBe(true);
    expect(g.done).toBe("X2");
    expect(g.moveInfo("9").ok).toBe(false);
  });
});

describe("3y3r1e engine, v2", () => {
  it("is the v1 map turned 90° counter-clockwise", () => {
    const at = (rules: Ruleset, id: string) =>
      rules.nodes.find((n) => n.id === id)!;
    // v1 runs left to right; v2 runs bottom to top
    expect(at(V2, "0").y).toBeGreaterThan(at(V2, "X3").y);
    expect(at(V2, "X1").x).toBeLessThan(at(V2, "X2").x); // old top is now left
    expect(V2.edges).toHaveLength(V1.edges.length);
  });

  it("has two resources, no tolls and no wards", () => {
    const g = new Game(seq(0), V2);
    expect(Object.keys(g.res)).toEqual(["photon", "opsin"]);
    expect(V2.edges.every((e) => !e.toll)).toBe(true);
    g.at = "2";
    g.move("D1");
    expect(g.ward()).toBe(false);
    expect(g.pending).toEqual({
      kind: "decision",
      candidates: ["Σ"],
      target: 6,
    });
  });

  it("spends photon on reels and opsin on dice", () => {
    const g = new Game(seq(0.99, 0.99, 0.99, 0, 0, 0), V2);
    g.move("2"); // FFF
    expect(g.respin(0)).toBe(true);
    expect(g.res.photon).toBe(0);
    expect(g.respin(1)).toBe(false);
    g.accept(); // TFF → F, +1 photon
    expect(g.f).toBe(1);
    g.move("D1");
    const r = g.roll("Σ", 1)!; // 1+1+1 vs 6
    expect(r.survived).toBe(false);
    expect(g.res.opsin).toBe(0);
    expect(g.alive["Σ"]).toBe(false);
  });

  it("opens gates on critical mass alone and pays a boon for survival", () => {
    const g = new Game(seq(0.99), V2);
    g.at = "1";
    g.t = 4;
    expect(g.moveInfo("G1")).toEqual({ ok: true, ticks: 2, cost: {} });
    g.at = "2";
    g.move("D1");
    expect(g.roll("Σ", 0)!.survived).toBe(true);
    expect(g.res).toEqual({ photon: 3, opsin: 3 });
  });

  it("pays 2 on a triple and keys terminals against their own route", () => {
    const g = new Game(seq(0), V2);
    g.move("2"); // TTT
    expect(g.accept()).toEqual({
      outcome: true,
      triple: true,
      res: "photon",
      amount: 2,
    });
    g.at = "8";
    g.t = 10;
    g.res = { photon: 9, opsin: 4 };
    expect(g.moveInfo("X1").reason).toMatch(/cannot pay 5 opsin/);
    g.at = "9";
    g.f = 8;
    g.alive["Ω"] = false;
    g.res = { photon: 4, opsin: 9 };
    expect(g.moveInfo("X2").reason).toMatch(/cannot pay 5 photon/);
  });

  it("needs every major alive for X3", () => {
    const g = new Game(seq(0), V2);
    g.at = "D3";
    g.t = 7;
    g.f = 7;
    g.res = { photon: 6, opsin: 6 };
    g.alive["Φ"] = false;
    expect(g.moveInfo("X3").reason).toMatch(/Φ alive/);
    g.alive["Φ"] = true;
    expect(g.move("X3").ok).toBe(true);
    expect(g.done).toBe("X3");
  });
});

describe("3y3r1e engine, v3", () => {
  it("plays by v2's rules under other names", () => {
    const strip = (r: Ruleset) => ({
      ...r,
      version: 0,
      lex: null,
      rules: null,
      majors: r.majors.map((m) => m.id),
      nodes: r.nodes.map(({ name: _n, glyph: _g, ...n }) => n),
    });
    expect(strip(V3)).toEqual(strip(V2));
  });

  it("speaks in its own lexicon", () => {
    const g = new Game(seq(0), V3);
    g.move("2");
    expect(g.peek()).toMatchObject({ outcome: true, triple: true });
    g.accept();
    expect(g.log.at(-1)).toBe("2: ☉☉☉ → ☉  +2 photon");
    expect(g.moveInfo("5").ok).toBe(true);
    g.at = "1";
    expect(g.moveInfo("G1").reason).toBe("needs ☉≥4 (have 1)");
    g.at = "2";
    g.move("D1");
    expect(g.log.at(-1)).toBe("→ iris  +1s");
    g.roll("Σ", 0); // 1+1 vs 6
    expect(g.log.at(-1)).toMatch(/iris staked.*iris is dead/);
    g.at = "G1";
    expect(g.moveInfo("8").reason).toBe("iris held this. iris is dead");
  });
});

describe("3y3r1e engine, v4", () => {
  it("keeps v2's map, thresholds and majors", () => {
    const shape = (r: Ruleset) => ({
      edges: r.edges,
      majors: r.majors.map((m) => m.id),
      nodes: r.nodes.map((n) => ({
        id: n.id,
        x: n.x,
        y: n.y,
        kind: n.kind,
        needT: "needT" in n ? n.needT : null,
        needF: "needF" in n ? n.needF : null,
        target: n.kind === "decision" ? n.target : null,
      })),
    });
    expect(shape(V4)).toEqual(shape(V2));
  });

  it("answers a situation with apathy", () => {
    const g = new Game(seq(0.99, 0.99, 0.99, 0), V4);
    expect(g.res).toEqual({ love: 1, hate: 1, apathy: 1 });
    g.move("2"); // ○○○
    expect(g.respin(0)).toBe(true);
    expect(g.res.apathy).toBe(0);
    g.accept();
    expect(g.log.at(-1)).toBe("2: ♛○○ → ○  +1 apathy");
  });

  it("answers a shadowman with hate or with love", () => {
    const hate = new Game(seq(0), V4);
    hate.at = "7";
    hate.res = { love: 0, hate: 3, apathy: 0 };
    hate.move("D3");
    expect(hate.roll("Ω", -3)!.survived).toBe(false);
    expect(hate.log.at(-1)).toMatch(/cellar: hollow staked.*hollow is dead/);

    const love = new Game(seq(0), V4);
    love.at = "7";
    love.res = { love: 3, hate: 0, apathy: 0 };
    love.move("D3");
    expect(love.ward()).toBe(true);
    expect(love.alive["Ω"]).toBe(true);
    expect(love.res.love).toBe(0);
    expect(love.log.at(-1)).toBe("cellar: spared. −3 love. no one is staked");
  });

  it("keys each ending in its own feeling", () => {
    const g = new Game(seq(0), V4);
    g.t = 10;
    g.f = 8;
    g.res = { love: 5, hate: 5, apathy: 5 };
    g.at = "8";
    expect(g.moveInfo("X1").cost).toEqual({ apathy: 5 });
    g.at = "D3";
    expect(g.moveInfo("X3").cost).toEqual({ love: 5 });
    g.at = "9";
    expect(g.moveInfo("X2").reason).toBe("needs hollow dead");
    g.alive["Ω"] = false;
    expect(g.moveInfo("X2").cost).toEqual({ hate: 5 });
  });
});

describe("v5 ascent tower", () => {
  const towers = Array.from({ length: 200 }, (_, i) => generate(i * 7919 + 1));

  it("is the same tower for the same seed", () => {
    expect(generate(42)).toEqual(generate(42));
    expect(generate(42)).not.toEqual(generate(43));
  });

  it("has a ground, and one shrine per chakra with the crown on top", () => {
    for (const t of towers) {
      expect(t[0]).toMatchObject({ alt: 0, w: VIEW_W });
      const shrines = t.filter((p) => p.shrine);
      expect(shrines.map((p) => p.floor)).toEqual(FLOORS.map((_, i) => i));
      expect(t[t.length - 1]).toBe(shrines[shrines.length - 1]);
    }
  });

  it("keeps every platform inside the tower", () => {
    for (const t of towers)
      for (const p of t) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x + p.w).toBeLessThanOrEqual(VIEW_W);
      }
  });

  it("never walls a run off: every platform can climb to the crown", () => {
    for (const t of towers) {
      const top = t[t.length - 1];
      const ok = new Set([top]);
      // platforms are in ascending order, so one pass from the top settles it
      for (let i = t.length - 2; i >= 0; i--)
        if (
          t
            .slice(i + 1)
            .some((q) => q.alt > t[i].alt && ok.has(q) && canReach(t[i], q))
        )
          ok.add(t[i]);
      expect(ok.size).toBe(t.length);
    }
  });

  it("boons bend the numbers the way they say", () => {
    const none = { love: 0, hate: 0, apathy: 0 };
    expect(whipReach({ ...none, hate: 2 })).toBeGreaterThan(whipReach(none));
    expect(whipDamage({ ...none, hate: 2 })).toBeGreaterThan(whipDamage(none));
    expect(leapGap({ ...none, apathy: 1 })).toBeGreaterThan(leapGap(none));
    expect(lavaSpeed(3, { ...none, apathy: 1 })).toBeLessThan(
      lavaSpeed(3, none),
    );
    expect(lavaSpeed(6, none)).toBeGreaterThan(lavaSpeed(0, none));
  });
});
