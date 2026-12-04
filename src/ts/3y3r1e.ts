import {
  Cost,
  Edge,
  Game,
  LATEST,
  MapNode,
  RULESETS,
  RollResult,
  odds,
} from "./lib/3y3r1e-engine.js";
import { SPRITE_H, SPRITE_W, buildSprites } from "./lib/3y3r1e-sprites.js";

// ?v=N plays a preserved iteration. No parameter plays the latest.
const asked = Number(new URLSearchParams(location.search).get("v"));
const rules = RULESETS[asked] ?? RULESETS[LATEST];
const { lex, majors: MAJORS, nodes: NODES, edges: EDGES } = rules;

const SVG_NS = "http://www.w3.org/2000/svg";
const BEST_KEY = `3y3r1e-best-v${rules.version}`;
const DICE = ["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
const REEL_H = 72; // px, matches .ey-sym height
const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const stacked = window.matchMedia("(max-width: 900px)");

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const svg = document.getElementById("ey-map") as unknown as SVGSVGElement;
const actionEl = $("ey-action");
const inspectEl = $("ey-inspect");
const logEl = $("ey-log");
const majorsEl = $("ey-majors");
const toastEl = $("ey-toast");

type Tone = "good" | "bad";

// Rulesets with a cast get sprites: a token that walks the map, the majors
// standing by their nodes, and a small stage above the action panel.
const cast = rules.cast;
const sprites = cast ? buildSprites() : null;
const MAP_SCALE = 2;
const TOKEN_W = SPRITE_W * MAP_SCALE;
const TOKEN_H = SPRITE_H * MAP_SCALE;

let game = new Game(rules);
let busy = false;
let spinning = false;
let hover: string | null = null;
let stake: string | null = null;
let bend = 0;
let lastRoll: RollResult | null = null;
let newBest = false;
let shown: Record<string, number> = {};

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

// ---------- sprites ----------

interface Actor {
  set: (src: string) => void;
  frames: string[];
  i: number;
  every: number;
  loop: boolean;
  done?: () => void;
}
const actors = new Map<string, Actor>();

/** Put an animation on something that shows one frame at a time. */
const play = (
  key: string,
  set: (src: string) => void,
  frames: string[],
  opts: { every?: number; loop?: boolean; done?: () => void } = {},
) => {
  set(frames[0]);
  if (still) {
    // no motion: show where the animation ends up
    if (opts.loop === false) set(frames[frames.length - 1]);
    actors.delete(key);
    return opts.loop === false ? opts.done?.() : undefined;
  }
  actors.set(key, {
    set,
    frames,
    i: 0,
    every: opts.every ?? 2,
    loop: opts.loop ?? true,
    done: opts.done,
  });
};

let beat = 0;
if (sprites && !still)
  setInterval(() => {
    beat++;
    for (const [key, a] of actors) {
      if (beat % a.every) continue;
      if (a.i + 1 >= a.frames.length) {
        if (!a.loop) {
          actors.delete(key);
          a.done?.();
          continue;
        }
        a.i = 0;
      } else a.i++;
      a.set(a.frames[a.i]);
    }
  }, 130);

let tokenEl: SVGImageElement | null = null;
const foeEls = new Map<string, SVGImageElement>();
const tokenAt = (id: string) => {
  const n = game.node(id);
  return { x: n.x - 26 - TOKEN_W, y: n.y - TOKEN_H + 24 };
};
const placeToken = (x: number, y: number) => {
  tokenEl?.setAttribute("x", String(x));
  tokenEl?.setAttribute("y", String(y));
};

/** Walk the token along an edge, then carry on. */
const walk = (from: string, to: string, ticks: number, done: () => void) => {
  if (!sprites || !tokenEl || still) return done();
  busy = true;
  const a = tokenAt(from);
  const b = tokenAt(to);
  const setToken = (src: string) => tokenEl!.setAttribute("href", src);
  play("token", setToken, sprites.domina.walk, { every: 1 });
  const duration = Math.min(800, 360 * ticks);
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / duration);
    placeToken(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
    if (k < 1) return requestAnimationFrame(step);
    play("token", setToken, sprites.domina.idle, { every: 3 });
    busy = false;
    done();
  };
  requestAnimationFrame(step);
};

const stageEl = $("ey-stage");
const heroEl = $("ey-hero") as HTMLImageElement;
const foeEl = $("ey-foe") as HTMLImageElement;
let sceneKey = "";

/** Stage the current moment: who is here, and what just happened to them. */
const renderScene = () => {
  if (!sprites || !cast) return;
  const p = game.pending;
  let backdrop = rules.art?.banner;
  let hero = "idle";
  let foe: string | null = null;
  let foeAnim = "idle";
  let flee = false;
  if (lastRoll) {
    backdrop = rules.art?.decision;
    foe = cast.majors[lastRoll.stake];
    if (!lastRoll.survived) {
      hero = "command";
      foeAnim = "dissolve";
    }
  } else if (p?.kind === "decision") {
    backdrop = rules.art?.decision;
    foe = cast.majors[stake ?? p.candidates[0]];
  } else if (p?.kind === "event") {
    foe = cast.minor;
    if (!spinning) {
      if (game.peek()!.outcome) {
        hero = "command";
        foeAnim = "kneel";
      } else flee = true;
    }
  }
  const key = [backdrop, hero, foe, foeAnim, flee, game.log.length].join("|");
  if (key === sceneKey) return;
  sceneKey = key;

  stageEl.style.backgroundImage = backdrop ? `url(${backdrop})` : "";
  play("hero", (src) => (heroEl.src = src), sprites[cast.player][hero], {
    every: 3,
  });
  foeEl.hidden = !foe;
  foeEl.classList.toggle("ey-flee", flee);
  if (!foe) return void actors.delete("foe");
  const once = foeAnim === "dissolve";
  play("foe", (src) => (foeEl.src = src), sprites[foe][foeAnim], {
    every: once ? 1 : 2,
    loop: !once,
    done: () => (foeEl.hidden = true),
  });
};

// ---------- words ----------

const node = (id: string) => game.node(id);
const edgeBetween = (a: string, b: string) => game.edgeBetween(a, b);
const pct = (n: number) => `${Math.round(n * 100)}%`;
const sym = (v: boolean) => (v ? lex.T : lex.F);
const nodeName = (id: string) => game.label(id);
const majorMark = (id: string) => MAJORS.find((m) => m.id === id)?.glyph ?? id;
const majorName = (id: string) => game.major(id);
const resClass = (res: string) => `ey-r${rules.resources.indexOf(res)}`;
const amount = (res: string, n: number) =>
  res.length === 1 ? `${n}${res}` : `${n} ${res}`;
/** A cost with each resource in its own colour. */
const costHtml = (cost: Cost) =>
  Object.entries(cost)
    .filter(([, v]) => v > 0)
    .map(([r, v]) => `<span class="${resClass(r)}">${amount(r, v)}</span>`)
    .join(" ");
const costText = (cost: Cost) =>
  Object.entries(cost)
    .filter(([, v]) => v > 0)
    .map(([r, v]) => amount(r, v))
    .join(" ");
const allAlive =
  MAJORS.length === 5 ? "all five alive" : `all ${MAJORS.length} alive`;

const needs = (n: { needT: number; needF: number }) =>
  [n.needT ? `${lex.T}≥${n.needT}` : "", n.needF ? `${lex.F}≥${n.needF}` : ""]
    .filter(Boolean)
    .join(" ");

// ---------- map ----------

const buildMap = () => {
  svg.setAttribute("viewBox", rules.viewBox);
  svg.classList.toggle("ey-portrait", rules.portrait);
  const edgesG = el("g", {}, svg);
  const labelsG = el("g", {}, svg);
  const nodesG = el("g", {}, svg);

  for (const e of EDGES) {
    const a = node(e.a);
    const b = node(e.b);
    const line = el(
      "line",
      { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "ey-edge" },
      edgesG,
    );
    const label = el(
      "text",
      { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 4, class: "ey-edge-label" },
      labelsG,
    );
    edgeEls.set(e, { line, label });
  }

  for (const n of NODES) {
    const g = el(
      "g",
      { transform: `translate(${n.x} ${n.y})`, tabindex: 0, role: "button" },
      nodesG,
    );
    // The shape sits in its own group so it can pulse without moving the node.
    const shape = el("g", { class: "ey-shape" }, g);
    if (n.kind === "event") el("circle", { r: 18 }, shape);
    else if (n.kind === "decision")
      el("polygon", { points: "0,-24 24,0 0,24 -24,0" }, shape);
    else el("rect", { x: -19, y: -19, width: 38, height: 38 }, shape);
    if (n.kind === "terminal")
      el(
        "rect",
        { x: -13, y: -13, width: 26, height: 26, class: "ey-inner" },
        shape,
      );
    el(
      "text",
      { y: n.glyph ? 6 : 5, class: `ey-node-id${n.glyph ? " ey-glyph" : ""}` },
      shape,
    ).textContent = n.glyph ?? n.id;
    if (n.name)
      el("text", { y: -30, class: "ey-node-name" }, g).textContent = n.name;
    subEls.set(n.id, el("text", { y: 40, class: "ey-node-sub" }, g));
    if (n.kind === "terminal")
      el("text", { y: 56, class: "ey-node-sub" }, g).textContent =
        n.alive.length === MAJORS.length
          ? "all alive"
          : [
              ...n.alive.map((m) => `${majorMark(m)} alive`),
              ...n.dead.map((m) => `${majorMark(m)} dead`),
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

  if (!sprites || !cast) return;
  const actorsG = el("g", { class: "ey-actors" }, svg);
  for (const n of NODES) {
    if (n.kind !== "decision" || n.stakes.length !== 1) continue;
    const who = cast.majors[n.stakes[0]];
    const img = el(
      "image",
      {
        x: n.x + 28,
        y: n.y - TOKEN_H + 24,
        width: TOKEN_W,
        height: TOKEN_H,
        class: "ey-sprite",
      },
      actorsG,
    );
    foeEls.set(n.id, img);
    play(
      `map:${n.id}`,
      (src) => img.setAttribute("href", src),
      sprites[who].idle,
      {
        every: 2,
      },
    );
  }
  tokenEl = el(
    "image",
    { width: TOKEN_W, height: TOKEN_H, class: "ey-sprite" },
    actorsG,
  );
  play(
    "token",
    (src) => tokenEl!.setAttribute("href", src),
    sprites[cast.player].idle,
    { every: 3 },
  );
};

const subLabel = (n: MapNode): string => {
  switch (n.kind) {
    case "event": {
      const left = game.charges[n.id];
      return `${game.eventRes(n)} ${lex.T}${pct(n.p)} ×${left === Infinity ? "∞" : left}`;
    }
    case "decision":
      return game.resolved.has(n.id)
        ? "spent"
        : `${n.stakes.map(majorMark).join("/")} ≥${n.target}`;
    case "gate":
      return game.opened.has(n.id)
        ? "open"
        : `${needs(n)} ${costText(n.key)}`.trim();
    case "terminal":
      return `${needs(n)} ${costText(n.key)}`;
  }
};

const renderMap = () => {
  for (const [e, { line, label }] of edgeEls) {
    const closed = !!e.heldBy && !game.alive[e.heldBy];
    const other = e.a === game.at ? e.b : e.b === game.at ? e.a : null;
    const open = !!other && game.moveInfo(other).ok;
    line.setAttribute(
      "class",
      `ey-edge${e.heldBy ? " ey-held" : ""}${closed ? " ey-closed" : ""}${open ? " ey-near" : ""}`,
    );
    const toll = costText(game.toll(e));
    label.textContent = closed
      ? "×"
      : `${e.ticks}${toll ? `·${toll}` : ""}${e.heldBy ? `·${majorMark(e.heldBy)}` : ""}`;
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
        "ey-node",
        `ey-${n.kind}`,
        n.kind === "event" && n.res !== "cycle" ? resClass(n.res) : "",
        n.id === game.at ? "ey-here" : "",
        info.ok ? "ey-go" : "",
        adjacent && !info.ok ? "ey-blocked" : "",
        spent ? "ey-spent" : "",
        n.kind === "gate" && game.opened.has(n.id) ? "ey-open" : "",
      ].join(" "),
    );
    g.setAttribute("aria-label", `${nodeName(n.id)} ${subLabel(n)}`);
    subEls.get(n.id)!.textContent = subLabel(n);
  }
  const here = tokenAt(game.at);
  placeToken(here.x, here.y);
  for (const [id, img] of foeEls) {
    const n = node(id);
    const who = n.kind === "decision" ? n.stakes[0] : "";
    // a dead major leaves the map; one already faced fades back
    img.style.display = game.alive[who] ? "" : "none";
    img.style.opacity = game.resolved.has(id) ? "0.4" : "";
  }
};

// ---------- panels ----------

/** A HUD cell that flashes when its number moved since the last render. */
const cell = (key: string, label: string, value: number, cls = "") => {
  const was = shown[key];
  shown[key] = value;
  const moved =
    was === undefined || was === value ? "" : value > was ? "ey-up" : "ey-down";
  const delta =
    moved && was !== undefined
      ? `<i class="ey-delta">${value > was ? "+" : "−"}${Math.abs(value - was)}</i>`
      : "";
  return `<div class="${cls} ${moved}"><span class="ey-k">${label}</span><span class="ey-v">${value}</span>${delta}</div>`;
};

const renderHud = () => {
  const named = (name: string, mark: string) =>
    name === mark ? name : `${name} ${mark}`;
  $("ey-hud").innerHTML =
    cell("ticks", lex.ticks, game.ticks) +
    cell("t", named(lex.tName, lex.T), game.t, "ey-t") +
    cell("f", named(lex.fName, lex.F), game.f, "ey-f");
  $("ey-res").innerHTML = rules.resources
    .map((r) => cell(`res:${r}`, r, game.res[r], resClass(r)))
    .join("");
  majorsEl.innerHTML = MAJORS.map((m) => {
    const head = m.name ? `${m.glyph ?? ""} ${m.name}` : m.id;
    return `<li class="${game.alive[m.id] ? "" : "ey-dead"}"><b>${head}</b> <span>${game.alive[m.id] ? m.note : "dead."}</span></li>`;
  }).join("");
  logEl.innerHTML = game.log
    .slice(-7)
    .reverse()
    .map((l) => `<li>${l}</li>`)
    .join("");
};

const btn = (act: string, label: string, disabled = false, cls = "") =>
  `<button class="ey-btn ${cls}" data-act="${act}"${disabled ? " disabled" : ""}>${label}</button>`;

const big = (text: string, tone: string) =>
  `<p class="ey-big ${tone}">${text}</p>`;

const readBest = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? "{}");
  } catch {
    return {};
  }
};

/** What a roll's outcome did to the map, in words. */
const consequences = (r: RollResult): string[] => {
  const out: string[] = [];
  const terminals = NODES.filter((n) => n.kind === "terminal");
  if (!r.survived) {
    for (const e of EDGES)
      if (e.heldBy === r.stake)
        out.push(`${nodeName(e.a)}–${nodeName(e.b)} closes.`);
    for (const t of terminals) {
      if (t.alive.includes(r.stake)) out.push(`${nodeName(t.id)} is lost.`);
      if (t.dead.includes(r.stake))
        out.push(`${nodeName(t.id)} will admit you.`);
    }
  } else {
    for (const t of terminals)
      if (t.dead.includes(r.stake)) out.push(`${nodeName(t.id)} is lost.`);
  }
  return out;
};

/** A line of scene-setting for the pending event, stable across re-renders. */
const flavorLine = (outcome: boolean): string => {
  const lines = rules.flavor?.[outcome ? "T" : "F"];
  if (!lines?.length) return "";
  const pick = (game.ticks * 7 + game.t * 3 + game.f * 5) % lines.length;
  return `<p class="ey-flavor">${lines[pick]}</p>`;
};

const art = (src: string | undefined, alt: string) =>
  src ? `<img class="ey-art" src="${src}" alt="${alt}">` : "";

const reelHtml = (v: boolean) =>
  `<span class="ey-sym ${v ? "ey-t" : "ey-f"}">${sym(v)}</span>`;

const renderAction = () => {
  const p = game.pending;
  let html = "";

  if (lastRoll) {
    const r = lastRoll;
    const who = majorName(r.stake).toUpperCase();
    const mod = r.mod ? (r.mod > 0 ? ` +${r.mod}` : ` −${-r.mod}`) : "";
    html = `
      <div class="ey-dice">${DICE[r.dice[0] - 1]}${DICE[r.dice[1] - 1]}</div>
      <p>${r.dice[0]} + ${r.dice[1]}${mod} = <b>${r.total}</b> against ${r.target}</p>
      ${big(r.survived ? `${who} LIVES` : `${who} IS DEAD`, r.survived ? "ey-good" : "ey-bad")}
      ${r.survived ? `<p>+${costHtml(rules.boon)}</p>` : ""}
      ${consequences(r)
        .map((c) => `<p class="ey-dim">${c}</p>`)
        .join("")}
      ${btn("continue", "continue", false, "ey-primary")}`;
  } else if (game.done) {
    const best = readBest();
    html = `
      ${art(rules.art?.endings[game.done], "")}
      ${big(nodeName(game.done).toUpperCase(), "ey-good ey-arrive")}
      <p><b>${game.ticks}</b> ${lex.ticks} &nbsp;·&nbsp; ${game.aliveCount}/${MAJORS.length} alive &nbsp;·&nbsp; <span class="ey-t">${lex.T}${game.t}</span> <span class="ey-f">${lex.F}${game.f}</span></p>
      ${newBest ? `<p class="ey-best">NEW BEST</p>` : ""}
      <p class="ey-dim">best: ${NODES.filter((n) => n.kind === "terminal")
        .map((n) => `${nodeName(n.id)} ${best[n.id] ?? "–"}`)
        .join(" &nbsp; ")}</p>
      ${btn("restart", "again", false, "ey-primary")}`;
  } else if (p?.kind === "event") {
    const canRespin = game.canRespin() && !spinning;
    const price = amount(rules.respin.res, rules.respin.cost);
    const r = game.peek()!;
    const name = r.outcome ? lex.tName : lex.fName;
    const mark = name === sym(r.outcome) ? "" : ` ${sym(r.outcome)}`;
    html = `
      <div class="ey-reels">${p.reels
        .map(
          (v, i) =>
            `<button class="ey-reel" data-act="respin" data-i="${i}"${canRespin ? "" : " disabled"} aria-label="reel ${i + 1}: ${v ? lex.tName : lex.fName}. re-spin for ${price}"><span class="ey-strip">${reelHtml(v)}</span></button>`,
        )
        .join("")}</div>
      ${
        spinning
          ? `<p class="ey-big ey-wait">&nbsp;</p><p>&nbsp;</p>`
          : `${big(`${r.triple ? "TRIPLE " : ""}${name.toUpperCase()}${mark}`, `${r.outcome ? "ey-t" : "ey-f"}${r.triple ? " ey-triple" : ""}`)}
             ${flavorLine(r.outcome)}
             <p>+<span class="${resClass(r.res)}">${amount(r.res, r.amount)}</span></p>`
      }
      <div class="ey-row">
        ${btn("accept", "take", spinning, "ey-primary")}
        <span class="ey-dim">${lex.respin ?? "or press a reel to re-spin it"} (<span class="${resClass(rules.respin.res)}">${price}</span>)</span>
      </div>`;
  } else if (p?.kind === "decision") {
    if (!stake || !p.candidates.includes(stake)) stake = p.candidates[0];
    const maxBend = Math.min(rules.bend.max, game.res[rules.bend.res]);
    bend = Math.max(-maxBend, Math.min(maxBend, bend));
    const bonus = rules.rollBonus;
    const ward = rules.ward;
    const chance = odds(p.target, game.rollMod(bend));
    const who = majorName(stake);
    html = `
      <h2>${nodeName(game.at)}: ${p.candidates.length > 1 ? "one of these stands" : `${who} stands`} under the dice</h2>
      ${
        p.candidates.length > 1
          ? `<div class="ey-stakes">${p.candidates
              .map((m) =>
                btn(
                  `stake:${m}`,
                  majorMark(m),
                  false,
                  m === stake ? "ey-on" : "",
                ),
              )
              .join("")}</div>`
          : ""
      }
      <p>2d6${bonus && game.alive[bonus] ? ` +1 (${majorMark(bonus)})` : ""} ≥ ${p.target} or ${who} is <span class="ey-dire">dead</span>.</p>
      <div class="ey-bend">
        ${btn("bend:-1", "−", bend <= -maxBend)}
        <span>${lex.bend ?? "bend"} ${bend > 0 ? "+" : ""}${bend} &nbsp;(<span class="${resClass(rules.bend.res)}">${amount(rules.bend.res, Math.abs(bend))}</span>)</span>
        ${btn("bend:1", "+", bend >= maxBend)}
      </div>
      <div class="ey-odds"><i style="width:${pct(chance)}"></i></div>
      <p>${who} survives: <b>${pct(chance)}</b></p>
      <div class="ey-row">
        ${btn("roll", "roll 2d6", false, "ey-primary ey-danger")}
        ${ward ? btn("ward", `${lex.ward ?? "ward"} (${amount(ward.res, ward.cost)})`, game.res[ward.res] < ward.cost) : ""}
      </div>`;
  } else {
    html = `<h2>at ${nodeName(game.at)}</h2><p class="ey-dim">choose a route on the map. bright nodes are open to you.</p>`;
    if (game.canLinger())
      html += btn("linger", `${lex.linger}: another event (+1${lex.tick})`);
  }
  actionEl.innerHTML = html;
};

const describe = (n: MapNode): string => {
  switch (n.kind) {
    case "event":
      return `event. each reel is ${lex.T} ${pct(n.p)} of the time. pays ${n.res === "cycle" ? `${rules.resources.join(", ")} in turn` : n.res}. ${game.charges[n.id] === Infinity ? "never runs out" : `${game.charges[n.id]} left`}.`;
    case "decision":
      return game.resolved.has(n.id)
        ? "decision. spent."
        : `decision. stake ${n.stakes.map(majorName).join(" or ")} on 2d6 ≥ ${n.target} (${pct(odds(n.target, game.rollMod(0)))} unbent).`;
    case "gate": {
      const key = costText(n.key);
      return game.opened.has(n.id)
        ? "gate. open."
        : `gate. needs ${needs(n)}.${key ? ` key ${key}.` : ""} stays open.`;
    }
    case "terminal":
      return `terminal. needs ${[
        needs(n),
        ...(n.alive.length === MAJORS.length
          ? [allAlive]
          : n.alive.map((m) => `${majorName(m)} alive`)),
        ...n.dead.map((m) => `${majorName(m)} dead`),
      ].join(", ")}. key ${costText(n.key)}.`;
  }
};

const renderInspect = () => {
  const id = hover ?? game.at;
  const n = node(id);
  let html = `<b>${nodeName(id)}</b> ${describe(n)}`;
  if (id !== game.at && edgeBetween(game.at, id)) {
    const info = game.moveInfo(id);
    const cost = costHtml(info.cost);
    html += info.ok
      ? `<br><span class="ey-yes">go: +${info.ticks}${lex.tick}${cost ? `, −${cost}` : ""}</span>`
      : `<br><span class="ey-no">no: ${info.reason}</span>`;
  }
  inspectEl.innerHTML = html;
};

const render = () => {
  renderMap();
  renderHud();
  renderAction();
  renderInspect();
  renderScene();
};

let toastTimer: ReturnType<typeof setTimeout> | undefined;
const toast = (text: string, tone: Tone) => {
  toastEl.textContent = text;
  toastEl.className = `ey-toast ey-show ey-${tone}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("ey-show"), 2200);
};

// On a narrow screen the map and the panel stack, so follow the action:
// down to the event when one starts, back up to the map when it is over.
const follow = () => {
  if (!stacked.matches) return;
  const behavior: ScrollBehavior = still ? "auto" : "smooth";
  if (game.pending || game.done || lastRoll)
    $("ey-hud").scrollIntoView({ behavior, block: "start" });
  else nodeEls.get(game.at)!.scrollIntoView({ behavior, block: "center" });
};

// ---------- animation ----------

/** Run the reels like a slot machine: strips fall, then stop left to right. */
const spinReels = (only?: number) => {
  const p = game.pending;
  if (p?.kind !== "event" || still) return render();
  spinning = busy = true;
  render();
  const reels = Array.from(actionEl.querySelectorAll<HTMLElement>(".ey-reel"));
  let live = 0;
  reels.forEach((reel, i) => {
    if (only !== undefined && i !== only) return;
    const order = only === undefined ? i : 0;
    const strip = reel.querySelector<HTMLElement>(".ey-strip")!;
    // The result sits at the top of the strip; filler below it falls past.
    const filler = 14 + order * 7;
    strip.innerHTML =
      reelHtml(p.reels[i]) +
      Array.from({ length: filler }, () => reelHtml(Math.random() < 0.5)).join(
        "",
      );
    live++;
    const anim = strip.animate(
      [
        { transform: `translateY(${-filler * REEL_H}px)`, filter: "blur(3px)" },
        { transform: "translateY(-40px)", filter: "blur(1px)", offset: 0.82 },
        { transform: "translateY(7px)", filter: "none", offset: 0.93 },
        { transform: "translateY(0)", filter: "none" },
      ],
      { duration: 700 + order * 380, easing: "cubic-bezier(.3,.6,.4,1)" },
    );
    anim.onfinish = () => {
      reel.classList.add("ey-landed");
      if (--live === 0) {
        spinning = busy = false;
        render();
        actionEl.querySelector<HTMLElement>(".ey-primary")?.focus();
      }
    };
  });
};

const flicker = (
  els: HTMLElement[],
  faces: string[],
  settle: (i: number) => string,
  done: () => void,
) => {
  if (still) return done();
  busy = true;
  const live = new Set(els.keys());
  const tick = setInterval(() => {
    for (const i of live)
      els[i].textContent = faces[Math.floor(Math.random() * faces.length)];
  }, 60);
  els.forEach((e, i) => {
    setTimeout(
      () => {
        live.delete(i);
        e.textContent = settle(i);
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

const rollDice = () => {
  if (!stake) return;
  const result = game.roll(stake, bend);
  if (!result) return;
  actionEl.innerHTML = `<div class="ey-dice"><span>⚀</span><span>⚀</span></div><p class="ey-dim">${majorName(result.stake)} stands under the dice.</p>`;
  flicker(
    Array.from(actionEl.querySelectorAll<HTMLElement>(".ey-dice span")),
    DICE,
    (i) => DICE[result.dice[i] - 1],
    () => {
      lastRoll = result;
      bend = 0;
      stake = null;
      if (!result.survived && !still) {
        document.body.classList.add("ey-death");
        setTimeout(() => document.body.classList.remove("ey-death"), 900);
      }
      render();
      actionEl.querySelector<HTMLElement>(".ey-primary")?.focus();
    },
  );
};

// ---------- input ----------

const tryMove = (id: string) => {
  if (busy || lastRoll || id === game.at || game.done) return;
  const from = game.at;
  const wasOpen = game.opened.has(id);
  const info = game.move(id);
  if (!info.ok) {
    hover = id;
    renderInspect();
    toast(`${nodeName(id)}: ${info.reason}`, "bad");
    const g = nodeEls.get(id)!;
    g.classList.add("ey-shake");
    setTimeout(() => g.classList.remove("ey-shake"), 400);
    return;
  }
  if (node(id).kind === "gate" && !wasOpen)
    toast(`${nodeName(id).toUpperCase()} OPENS`, "good");
  if (game.done) {
    const best = readBest();
    newBest = best[game.done] === undefined || game.ticks < best[game.done];
    if (newBest) {
      best[game.done] = game.ticks;
      try {
        localStorage.setItem(BEST_KEY, JSON.stringify(best));
      } catch {
        /* storage unavailable: no record kept */
      }
    }
  }
  walk(from, id, info.ticks, () => {
    if (game.pending?.kind === "event") spinReels();
    else render();
    follow();
  });
};

const restart = () => {
  if (busy) return;
  game = new Game(rules);
  lastRoll = null;
  stake = null;
  bend = 0;
  newBest = false;
  shown = {};
  sceneKey = "";
  render();
  follow();
};

actionEl.addEventListener("click", (ev) => {
  const target = (ev.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (!target || busy || (target as HTMLButtonElement).disabled) return;
  const [act, arg] = target.dataset.act!.split(":");
  switch (act) {
    case "accept":
      game.accept();
      render();
      follow();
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
      stake = arg;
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
      if (game.ward()) {
        render();
        follow();
      }
      break;
    case "continue":
      lastRoll = null;
      render();
      follow();
      break;
    case "restart":
      restart();
      break;
  }
  // Re-rendering replaces the pressed button; keep keyboard focus in the panel.
  if (!actionEl.contains(document.activeElement))
    actionEl.querySelector<HTMLElement>(".ey-primary")?.focus();
});

$("ey-restart").addEventListener("click", restart);

$("ey-rules").innerHTML = rules.rules.map((r) => `<p>${r}</p>`).join("");
$("ey-legend").innerHTML =
  `○ event &nbsp; ◇ decision &nbsp; □ gate &nbsp; ▣ terminal &nbsp;·&nbsp; ` +
  `edge labels: ${lex.ticks}${EDGES.some((e) => e.toll) ? ", then toll" : ""} &nbsp;·&nbsp; dashed: held by a major`;
$("ey-versions").innerHTML = Object.keys(RULESETS)
  .map(Number)
  .map((v) =>
    v === rules.version
      ? `<b aria-current="page">v${v}</b>`
      : `<a href="${v === LATEST ? "./" : `?v=${v}`}">v${v}</a>`,
  )
  .join(" ");

for (const [k, v] of Object.entries(rules.theme ?? {}))
  document.body.style.setProperty(k, v);
stageEl.hidden = !sprites;
if (rules.art) {
  const banner = $("ey-banner") as HTMLImageElement;
  banner.src = rules.art.banner;
  banner.hidden = false;
}

buildMap();
render();
