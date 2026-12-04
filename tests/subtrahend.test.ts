import { describe, expect, it } from "vitest";
import {
  EDGES,
  Game,
  NODES,
  node,
  odds,
} from "../src/ts/lib/subtrahend-engine";

/** rng that replays a fixed list, then repeats the last value. */
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
};

describe("subtrahend engine", () => {
  it("has a consistent map", () => {
    for (const e of EDGES) {
      expect(() => node(e.a)).not.toThrow();
      expect(() => node(e.b)).not.toThrow();
    }
    expect(NODES.filter((n) => n.kind === "terminal")).toHaveLength(3);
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
    expect(r).toEqual({ outcome: true, res: "a", amount: 4 }); // triple + Ψ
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
    w.res.c = 3;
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
