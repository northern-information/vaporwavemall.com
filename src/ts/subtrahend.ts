import {
  EDGES,
  Edge,
  Game,
  MAJORS,
  MAJOR_NOTES,
  MAX_BEND,
  Major,
  MapNode,
  NODES,
  RESPIN_COST,
  RollResult,
  WARD_COST,
  edgeBetween,
  formatCost,
  node,
  odds,
} from "./lib/subtrahend-engine.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const BEST_KEY = "subtrahend-best";
const DICE = ["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const svg = document.getElementById("sb-map") as unknown as SVGSVGElement;
const actionEl = $("sb-action");
const inspectEl = $("sb-inspect");
const logEl = $("sb-log");
const majorsEl = $("sb-majors");

let game = new Game();
let busy = false;
let hover: string | null = null;
let stake: Major | null = null;
let bend = 0;
let lastRoll: RollResult | null = null;

const nodeEls = new Map<string, SVGGElement>();
const subEls = new Map<string, SVGTextElement>();
const edgeEls = new Map<
  Edge,
  { line: SVGLineElement; label: SVGTextElement }
>();

const el = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent: Element,
): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent.appendChild(e);
  return e;
};

const pct = (n: number) => `${Math.round(n * 100)}%`;

// ---------- map ----------

const buildMap = () => {
  const edgesG = el("g", {}, svg);
  const labelsG = el("g", {}, svg);
  const nodesG = el("g", {}, svg);

  for (const e of EDGES) {
    const a = node(e.a);
    const b = node(e.b);
    const line = el(
      "line",
      { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "sb-edge" },
      edgesG,
    );
    const label = el(
      "text",
      { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 4, class: "sb-edge-label" },
      labelsG,
    );
    edgeEls.set(e, { line, label });
  }

  for (const n of NODES) {
    const g = el(
      "g",
      {
        class: `sb-node sb-${n.kind}`,
        transform: `translate(${n.x} ${n.y})`,
        tabindex: 0,
        role: "button",
      },
      nodesG,
    );
    if (n.kind === "event") el("circle", { r: 18 }, g);
    else if (n.kind === "decision")
      el("polygon", { points: "0,-24 24,0 0,24 -24,0" }, g);
    else el("rect", { x: -19, y: -19, width: 38, height: 38 }, g);
    if (n.kind === "terminal")
      el(
        "rect",
        { x: -13, y: -13, width: 26, height: 26, class: "sb-inner" },
        g,
      );
    el("text", { y: 5, class: "sb-node-id" }, g).textContent = n.id;
    subEls.set(n.id, el("text", { y: 40, class: "sb-node-sub" }, g));
    if (n.kind === "terminal")
      el("text", { y: 56, class: "sb-node-sub" }, g).textContent =
        n.alive.length === MAJORS.length
          ? "all alive"
          : [
              ...n.alive.map((m) => `${m} alive`),
              ...n.dead.map((m) => `${m} dead`),
            ].join(" ");

    g.addEventListener("click", () => tryMove(n.id));
    g.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        tryMove(n.id);
      }
    });
    const setHover = (id: string | null) => () => {
      hover = id;
      renderInspect();
    };
    g.addEventListener("mouseenter", setHover(n.id));
    g.addEventListener("mouseleave", setHover(null));
    g.addEventListener("focus", setHover(n.id));
    g.addEventListener("blur", setHover(null));
    nodeEls.set(n.id, g);
  }
};

const needs = (n: { needT: number; needF: number }) =>
  [n.needT ? `T≥${n.needT}` : "", n.needF ? `F≥${n.needF}` : ""]
    .filter(Boolean)
    .join(" ");

const subLabel = (n: MapNode): string => {
  switch (n.kind) {
    case "event": {
      const left = game.charges[n.id];
      return `${game.eventRes(n)} ${pct(n.p)} ×${left === Infinity ? "∞" : left}`;
    }
    case "decision":
      return game.resolved.has(n.id)
        ? "spent"
        : `${n.stakes.join("/")} ≥${n.target}`;
    case "gate":
      return game.opened.has(n.id)
        ? "open"
        : `${needs(n)} ${formatCost(n.key)}`;
    case "terminal":
      return `${needs(n)} ${formatCost(n.key)}`;
  }
};

const renderMap = () => {
  for (const [e, { line, label }] of edgeEls) {
    const closed = !!e.heldBy && !game.alive[e.heldBy];
    const touches = e.a === game.at || e.b === game.at;
    line.setAttribute(
      "class",
      `sb-edge${e.heldBy ? " sb-held" : ""}${closed ? " sb-closed" : ""}${touches && !closed ? " sb-near" : ""}`,
    );
    const toll = formatCost(game.toll(e));
    label.textContent = closed
      ? "×"
      : `${e.ticks}${toll ? `·${toll}` : ""}${e.heldBy ? `·${e.heldBy}` : ""}`;
  }
  for (const n of NODES) {
    const g = nodeEls.get(n.id)!;
    const info = game.moveInfo(n.id);
    const adjacent = !!edgeBetween(game.at, n.id);
    const spent =
      (n.kind === "event" && game.charges[n.id] <= 0) ||
      (n.kind === "decision" && game.resolved.has(n.id));
    g.setAttribute(
      "class",
      [
        "sb-node",
        `sb-${n.kind}`,
        n.id === game.at ? "sb-here" : "",
        info.ok ? "sb-go" : "",
        adjacent && !info.ok ? "sb-blocked" : "",
        spent ? "sb-spent" : "",
      ].join(" "),
    );
    g.setAttribute("aria-label", `${n.id} ${subLabel(n)}`);
    subEls.get(n.id)!.textContent = subLabel(n);
  }
};

// ---------- panels ----------

const renderHud = () => {
  $("sb-ticks").textContent = String(game.ticks);
  $("sb-t").textContent = String(game.t);
  $("sb-f").textContent = String(game.f);
  $("sb-a").textContent = String(game.res.a);
  $("sb-b").textContent = String(game.res.b);
  $("sb-c").textContent = String(game.res.c);
  majorsEl.innerHTML = MAJORS.map(
    (m) =>
      `<li class="${game.alive[m] ? "" : "sb-dead"}"><b>${m}</b> <span>${game.alive[m] ? MAJOR_NOTES[m] : "dead."}</span></li>`,
  ).join("");
  logEl.innerHTML = game.log
    .slice(-7)
    .reverse()
    .map((l) => `<li>${l}</li>`)
    .join("");
};

const btn = (act: string, label: string, disabled = false, cls = "") =>
  `<button class="sb-btn ${cls}" data-act="${act}"${disabled ? " disabled" : ""}>${label}</button>`;

const readBest = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? "{}");
  } catch {
    return {};
  }
};

const renderAction = () => {
  const p = game.pending;
  let html = "";

  if (lastRoll) {
    const r = lastRoll;
    const mod = r.mod ? (r.mod > 0 ? ` +${r.mod}` : ` −${-r.mod}`) : "";
    html = `
      <div class="sb-dice">${DICE[r.dice[0] - 1]}${DICE[r.dice[1] - 1]}</div>
      <p>${r.dice[0]} + ${r.dice[1]}${mod} = <b>${r.total}</b> against ${r.target}</p>
      <p class="${r.survived ? "" : "sb-verdict"}">${r.survived ? `${r.stake} lives. +1a +1b +1c` : `${r.stake} is dead.`}</p>
      ${btn("continue", "continue", false, "sb-primary")}`;
  } else if (game.done) {
    const best = readBest();
    html = `
      <h2>${game.done}</h2>
      <p>${game.ticks}t &nbsp;·&nbsp; ${game.aliveCount}/5 alive &nbsp;·&nbsp; T${game.t} F${game.f}</p>
      <p class="sb-dim">best: ${["X1", "X2", "X3"].map((x) => `${x} ${best[x] ?? "–"}`).join(" &nbsp; ")}</p>
      ${btn("restart", "again", false, "sb-primary")}`;
  } else if (p?.kind === "event") {
    const canRespin = game.res.a >= RESPIN_COST;
    html = `
      <div class="sb-reels">${p.reels
        .map(
          (r, i) =>
            `<button class="sb-reel" data-act="respin" data-i="${i}"${canRespin ? "" : " disabled"} aria-label="reel ${i + 1}: ${r ? "T" : "F"}. re-spin for ${RESPIN_COST}a">${r ? "T" : "F"}</button>`,
        )
        .join("")}</div>
      <p class="sb-dim">press a reel to re-spin it (${RESPIN_COST}a)</p>
      ${btn("accept", "accept", false, "sb-primary")}`;
  } else if (p?.kind === "decision") {
    if (!stake || !p.candidates.includes(stake)) stake = p.candidates[0];
    const maxBend = Math.min(MAX_BEND, game.res.b);
    bend = Math.max(-maxBend, Math.min(maxBend, bend));
    const chance = odds(p.target, game.rollMod(bend));
    html = `
      <h2>${game.at}: one of these stands under the dice</h2>
      <div class="sb-stakes">${p.candidates
        .map((m) => btn(`stake:${m}`, m, false, m === stake ? "sb-on" : ""))
        .join("")}</div>
      <p>2d6${game.alive["Λ"] ? " +1 (Λ)" : ""} ≥ ${p.target} or ${stake} is dead.</p>
      <div class="sb-bend">
        ${btn("bend:-1", "−", bend <= -maxBend)}
        <span>bend ${bend > 0 ? "+" : ""}${bend} &nbsp;(${Math.abs(bend)}b)</span>
        ${btn("bend:1", "+", bend >= maxBend)}
      </div>
      <p>${stake} survives: <b>${pct(chance)}</b></p>
      <div class="sb-row">
        ${btn("roll", "roll 2d6", false, "sb-primary")}
        ${btn("ward", `ward (${WARD_COST}c)`, game.res.c < WARD_COST)}
      </div>`;
  } else {
    const n = node(game.at);
    html = `<h2>at ${n.id}</h2><p class="sb-dim">choose a route on the map.</p>`;
    if (game.canLinger()) html += btn("linger", "linger: another event (+1t)");
  }
  actionEl.innerHTML = html;
};

const describe = (n: MapNode): string => {
  switch (n.kind) {
    case "event":
      return `event. each reel is T ${pct(n.p)} of the time. pays ${n.res === "cycle" ? "a, b, c in turn" : n.res}. ${game.charges[n.id] === Infinity ? "never runs out" : `${game.charges[n.id]} left`}.`;
    case "decision":
      return game.resolved.has(n.id)
        ? "decision. spent."
        : `decision. stake ${n.stakes.join(" or ")} on 2d6 ≥ ${n.target} (${pct(odds(n.target, game.rollMod(0)))} unbent).`;
    case "gate":
      return game.opened.has(n.id)
        ? "gate. open."
        : `gate. needs ${needs(n)}. key ${formatCost(n.key)}. stays open.`;
    case "terminal":
      return `terminal. needs ${[
        needs(n),
        ...(n.alive.length === MAJORS.length
          ? ["all five alive"]
          : n.alive.map((m) => `${m} alive`)),
        ...n.dead.map((m) => `${m} dead`),
      ].join(", ")}. key ${formatCost(n.key)}.`;
  }
};

const renderInspect = () => {
  const id = hover ?? game.at;
  const n = node(id);
  let html = `<b>${id}</b> ${describe(n)}`;
  if (id !== game.at && edgeBetween(game.at, id)) {
    const info = game.moveInfo(id);
    const cost = formatCost(info.cost);
    html += info.ok
      ? `<br>go: +${info.ticks}t${cost ? `, −${cost}` : ""}`
      : `<br><span class="sb-no">no: ${info.reason}</span>`;
  }
  inspectEl.innerHTML = html;
};

const render = () => {
  renderMap();
  renderHud();
  renderAction();
  renderInspect();
};

// ---------- animation ----------

const flicker = (
  targets: () => HTMLElement[],
  faces: string[],
  settle: (i: number) => string,
  done: () => void,
) => {
  if (still) return done();
  busy = true;
  const els = targets();
  const live = new Set(els.keys());
  const tick = setInterval(() => {
    for (const i of live)
      els[i].textContent = faces[Math.floor(Math.random() * faces.length)];
  }, 60);
  els.forEach((e, i) => {
    e.classList.add("sb-spinning");
    setTimeout(
      () => {
        live.delete(i);
        e.textContent = settle(i);
        e.classList.remove("sb-spinning");
        if (live.size === 0) {
          clearInterval(tick);
          busy = false;
          done();
        }
      },
      350 + i * 220,
    );
  });
};

const spinReels = (only?: number) => {
  render();
  const p = game.pending;
  if (p?.kind !== "event") return;
  const reels = p.reels.slice();
  flicker(
    () =>
      Array.from(actionEl.querySelectorAll<HTMLElement>(".sb-reel")).filter(
        (_, i) => only === undefined || i === only,
      ),
    ["T", "F"],
    (i) => (reels[only ?? i] ? "T" : "F"),
    render,
  );
};

const rollDice = () => {
  if (!stake) return;
  const result = game.roll(stake, bend);
  if (!result) return;
  actionEl.innerHTML = `<div class="sb-dice"><span>⚀</span><span>⚀</span></div><p class="sb-dim">${result.stake} stands under the dice.</p>`;
  flicker(
    () => Array.from(actionEl.querySelectorAll<HTMLElement>(".sb-dice span")),
    DICE,
    (i) => DICE[result.dice[i] - 1],
    () => {
      lastRoll = result;
      bend = 0;
      stake = null;
      if (!result.survived && !still) {
        document.body.classList.add("sb-death");
        setTimeout(() => document.body.classList.remove("sb-death"), 900);
      }
      render();
    },
  );
};

// ---------- input ----------

const tryMove = (id: string) => {
  if (busy || lastRoll || id === game.at) return;
  const info = game.move(id);
  if (!info.ok) {
    hover = id;
    renderInspect();
    return;
  }
  if (game.done) {
    const best = readBest();
    if (best[game.done] === undefined || game.ticks < best[game.done]) {
      best[game.done] = game.ticks;
      try {
        localStorage.setItem(BEST_KEY, JSON.stringify(best));
      } catch {
        /* storage unavailable: no record kept */
      }
    }
  }
  if (game.pending?.kind === "event") spinReels();
  else render();
};

const restart = () => {
  if (busy) return;
  game = new Game();
  lastRoll = null;
  stake = null;
  bend = 0;
  render();
};

actionEl.addEventListener("click", (ev) => {
  const target = (ev.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (!target || busy) return;
  const [act, arg] = target.dataset.act!.split(":");
  switch (act) {
    case "accept":
      game.accept();
      render();
      break;
    case "respin": {
      const i = Number(target.dataset.i);
      if (game.respin(i)) spinReels(i);
      break;
    }
    case "linger":
      if (game.linger()) spinReels();
      break;
    case "stake":
      stake = arg as Major;
      render();
      break;
    case "bend":
      bend += Number(arg);
      render();
      break;
    case "roll":
      rollDice();
      break;
    case "ward":
      if (game.ward()) render();
      break;
    case "continue":
      lastRoll = null;
      render();
      break;
    case "restart":
      restart();
      break;
  }
  // Re-rendering replaces the pressed button; keep keyboard focus in the panel.
  if (!actionEl.contains(document.activeElement))
    actionEl.querySelector<HTMLElement>(".sb-primary")?.focus();
});

$("sb-restart").addEventListener("click", restart);

buildMap();
render();
