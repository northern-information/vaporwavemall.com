// 3Y3R1E v5, the ascent. An action roguelike on a canvas.
// She climbs a tower of seven chakras. What stands on the platforms is her.
// What rises under them is ego death.

import {
  Boons,
  FLOORS,
  MAX_DOWN,
  MAX_UP,
  Platform,
  VIEW_H,
  VIEW_W,
  gap,
  generate,
  lavaSpeed,
  leapGap,
  rng,
  whipDamage,
  whipReach,
} from "./3y3r1e-ascent-core.js";
import { buildAscentSprites } from "./3y3r1e-sprites.js";

const BEST_KEY = "3y3r1e-ascent-best";
const CROWN = FLOORS.length - 1;
const PAD_H = 84; // the strip along the bottom that a thumb drags in
const RUN_SPEED = 120;

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const canvas = $("as-canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const hudEl = $("as-hud");
const overlayEl = $("as-overlay");
const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

canvas.width = VIEW_W;
canvas.height = VIEW_H;
ctx.imageSmoothingEnabled = false;

const sprites = buildAscentSprites(FLOORS.map((f) => f.color));

type Mode = "title" | "play" | "shrine" | "dead" | "won";
type Facing = 1 | -1;

interface Enemy {
  kind: "double" | "wisp";
  x: number;
  alt: number;
  plat: Platform | null;
  face: Facing;
  hp: number;
  floor: number;
  big: boolean;
  state: "patrol" | "wind" | "strike" | "rest" | "dying";
  t: number;
  vx: number;
  baseAlt: number;
  phase: number;
  flash: number;
}

interface Particle {
  x: number;
  alt: number;
  vx: number;
  va: number;
  life: number;
  color: string;
}

interface Leap {
  x0: number;
  a0: number;
  x1: number;
  a1: number;
  t: number;
  dur: number;
  arc: number;
  to: Platform;
}

interface Player {
  x: number;
  alt: number;
  plat: Platform;
  face: Facing;
  hp: number;
  maxHp: number;
  inv: number;
  hurtT: number;
  whipCd: number;
  whipT: number;
  state: "stand" | "walk" | "crouch" | "leap";
  walkTo: number;
  then: Target | null; // leap queued behind a run-up
  crouchT: number;
  leap: Leap | null;
  rising: boolean;
}

let mode: Mode = "title";
let seed = 0;
let plats: Platform[] = [];
let enemies: Enemy[] = [];
let particles: Particle[] = [];
let boons: Boons = { love: 0, hate: 0, apathy: 0 };
let claimed = new Set<number>();
let boss: Enemy | null = null;
let lava = -80;
let lavaOn = false;
let cam = -90;
let clock = 0; // seconds of play
let wall = 0; // seconds since load, for animation
let kills = 0;
let shake = 0;
let cause = "";
let deadT = 0;
let P: Player;

const aim = { x: VIEW_W / 2, alt: 40, on: false, pad: false };
let touch = false;

// ---------- run ----------

const newRun = (withSeed?: number) => {
  seed = withSeed ?? Math.floor(Math.random() * 1e9);
  const rand = rng(seed ^ 0x9e3779b9);
  plats = generate(seed);
  enemies = [];
  particles = [];
  boons = { love: 0, hate: 0, apathy: 0 };
  claimed = new Set();
  boss = null;
  lava = -80;
  lavaOn = false;
  clock = 0;
  kills = 0;
  cause = "";
  deadT = 0;
  P = {
    x: VIEW_W / 2,
    alt: 0,
    plat: plats[0],
    face: 1,
    hp: 3,
    maxHp: 3,
    inv: 0,
    hurtT: 0,
    whipCd: 0,
    whipT: 0,
    state: "stand",
    walkTo: VIEW_W / 2,
    then: null,
    crouchT: 0,
    leap: null,
    rising: true,
  };
  cam = -90;
  aim.x = VIEW_W / 2;
  aim.alt = 36;

  for (const p of plats) {
    if (p.shrine || p.alt === 0 || p.w < 34) continue;
    if (rand() < 0.36 + 0.06 * p.floor) {
      const hp = 1 + (p.floor >= 2 ? 1 : 0) + (p.floor >= 5 ? 1 : 0);
      enemies.push(double(p, p.x + p.w / 2, hp, false, rand));
    }
  }
  for (let f = 3; f < FLOORS.length; f++) {
    const band = plats.filter((p) => p.floor === f && !p.shrine);
    const lo = Math.min(...band.map((p) => p.alt));
    const hi = Math.max(...band.map((p) => p.alt));
    for (let i = 0; i < f - 2; i++)
      enemies.push({
        kind: "wisp",
        x: 10 + rand() * (VIEW_W - 20),
        alt: lo + (hi - lo) / 2,
        plat: null,
        face: 1,
        hp: 1,
        floor: f,
        big: false,
        state: "patrol",
        t: 0,
        vx: (rand() < 0.5 ? -1 : 1) * (14 + 3 * f),
        baseAlt: lo + rand() * (hi - lo) + 14,
        phase: rand() * 6,
        flash: 0,
      });
  }
};

const double = (
  plat: Platform,
  x: number,
  hp: number,
  big: boolean,
  rand: () => number,
): Enemy => ({
  kind: "double",
  x,
  alt: plat.alt,
  plat,
  face: rand() < 0.5 ? 1 : -1,
  hp,
  floor: plat.floor,
  big,
  state: "patrol",
  t: 0,
  vx: (rand() < 0.5 ? -1 : 1) * (9 + 2 * plat.floor),
  baseAlt: plat.alt,
  phase: rand() * 6,
  flash: 0,
});

/** The floor she is climbing through, by where she last stood. */
const band = () =>
  Math.min(
    CROWN,
    P.plat.floor + (P.plat.shrine && claimed.has(P.plat.floor) ? 1 : 0),
  );

// ---------- aiming ----------

interface Target {
  plat: Platform;
  x: number;
}

const reachable = (p: Platform) => {
  if (p === P.plat) return true;
  const rise = p.alt - P.plat.alt;
  return (
    rise <= MAX_UP && rise >= -MAX_DOWN && gap(P.plat, p) <= leapGap(boons)
  );
};

const pickTarget = (): Target | null => {
  if (P.state === "leap" || P.state === "crouch") return null;
  let best: Target | null = null;
  let bestD = Infinity;
  for (const p of plats) {
    if (p.alt < lava - 2 || Math.abs(p.alt - P.alt) > MAX_DOWN) continue;
    if (!reachable(p)) continue;
    const x = Math.max(p.x + 4, Math.min(p.x + p.w - 4, aim.x));
    const stay = p === P.plat && aim.pad ? 26 : 0;
    const d = Math.hypot(aim.x - x, (aim.alt - p.alt) * 1.4) + stay;
    if (d < bestD) {
      bestD = d;
      best = { plat: p, x };
    }
  }
  return best;
};

const commit = () => {
  const t = pickTarget();
  if (!t) return;
  lavaOn = true;
  if (t.plat === P.plat) {
    P.state = "walk";
    P.walkTo = t.x;
    P.then = null;
    return;
  }
  // run to the nearest edge, then leap
  P.walkTo = Math.max(P.plat.x + 3, Math.min(P.plat.x + P.plat.w - 3, t.x));
  P.then = t;
  P.state = "walk";
};

const takeOff = (t: Target) => {
  const rise = t.plat.alt - P.alt;
  const dist = Math.hypot(t.x - P.x, rise);
  P.leap = {
    x0: P.x,
    a0: P.alt,
    x1: t.x,
    a1: t.plat.alt,
    t: 0,
    dur: 0.32 + dist * 0.0022,
    arc: 14 + Math.max(0, rise) * 0.35 + dist * 0.06,
    to: t.plat,
  };
  P.state = "leap";
  P.then = null;
  if (t.x !== P.x) P.face = t.x > P.x ? 1 : -1;
  puff(P.x, P.alt, "#8a8a9a", 4);
};

// ---------- fighting ----------

const puff = (x: number, alt: number, color: string, n: number) => {
  for (let i = 0; i < n; i++)
    particles.push({
      x,
      alt,
      vx: (Math.random() - 0.5) * 50,
      va: Math.random() * 40,
      life: 0.3 + Math.random() * 0.3,
      color,
    });
};

const whip = () => {
  if (P.whipCd > 0 || mode !== "play") return;
  const reach = whipReach(boons);
  const chest = P.alt + 12;
  const near = (e: Enemy) =>
    e.state !== "dying" &&
    Math.abs(e.x - P.x) <= reach + (e.big ? 8 : 0) &&
    Math.abs((e.kind === "wisp" ? e.alt : e.alt + 12) - chest) <
      (e.big ? 30 : 17);
  // turn to whoever is closest before striking
  const closest = enemies
    .filter(near)
    .sort((a, b) => Math.abs(a.x - P.x) - Math.abs(b.x - P.x))[0];
  if (closest && closest.x !== P.x) P.face = closest.x > P.x ? 1 : -1;
  P.whipCd = 0.3;
  P.whipT = 0.2;
  for (const e of enemies) {
    if (!near(e) || (e.x - P.x) * P.face < -5) continue;
    e.hp -= whipDamage(boons);
    e.flash = 0.12;
    shake = Math.max(shake, 2);
    puff(e.x, e.alt + 10, FLOORS[e.floor].color, 5);
    if (e.kind === "double" && e.plat) {
      const push = e.big ? 3 : 9;
      e.x = Math.max(
        e.plat.x + 3,
        Math.min(e.plat.x + e.plat.w - 3, e.x + P.face * push),
      );
      if (e.state !== "wind" || !e.big) {
        e.state = "rest";
        e.t = 0.35;
      }
    }
    if (e.hp <= 0) {
      e.state = "dying";
      e.t = 0;
      kills++;
      puff(e.x, e.alt + 10, "#ffffff", 8);
    }
  }
};

const hurt = (by: Enemy) => {
  if (P.inv > 0 || mode !== "play") return;
  P.hp--;
  P.inv = 1;
  P.hurtT = 0.22;
  shake = 5;
  if (P.state !== "leap") {
    const dir = P.x >= by.x ? 1 : -1;
    P.x = Math.max(
      P.plat.x + 3,
      Math.min(P.plat.x + P.plat.w - 3, P.x + dir * 12),
    );
    P.state = "stand";
    P.then = null;
  }
  if (P.hp <= 0) die(FLOORS[by.floor].demon);
};

const die = (why: string) => {
  if (mode !== "play") return;
  mode = "dead";
  cause = why;
  deadT = 0;
  shake = 8;
  saveBest();
  setTimeout(showOverlay, still ? 0 : 900);
};

const saveBest = () => {
  try {
    const best = JSON.parse(localStorage.getItem(BEST_KEY) ?? "{}");
    const reached = claimed.size;
    if (
      best.reached === undefined ||
      reached > best.reached ||
      (reached === best.reached &&
        mode === "won" &&
        clock < (best.time ?? Infinity))
    )
      localStorage.setItem(
        BEST_KEY,
        JSON.stringify({
          reached,
          time: Math.round(clock),
          won: mode === "won",
        }),
      );
  } catch {
    /* storage unavailable: no record kept */
  }
};

const readBest = (): { reached?: number; time?: number; won?: boolean } => {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) ?? "{}");
  } catch {
    return {};
  }
};

// ---------- update ----------

const land = (to: Platform) => {
  P.plat = to;
  P.alt = to.alt;
  P.state = "stand";
  P.leap = null;
  puff(P.x, P.alt, "#8a8a9a", 5);
  if (!to.shrine || claimed.has(to.floor)) return;
  claimed.add(to.floor);
  P.hp = Math.min(P.maxHp, P.hp + 1);
  puff(P.x, P.alt + 12, FLOORS[to.floor].color, 24);
  if (to.floor < CROWN) {
    mode = "shrine";
    showOverlay();
  } else {
    // the crown is not given. the last of her is standing on it.
    boss = double(
      to,
      P.x > VIEW_W / 2 ? 30 : VIEW_W - 30,
      9,
      true,
      Math.random,
    );
    enemies.push(boss);
  }
};

const updatePlayer = (dt: number) => {
  P.inv = Math.max(0, P.inv - dt);
  P.hurtT = Math.max(0, P.hurtT - dt);
  P.whipCd = Math.max(0, P.whipCd - dt);
  P.whipT = Math.max(0, P.whipT - dt);

  if (P.state === "walk") {
    const d = P.walkTo - P.x;
    if (Math.abs(d) > 0.5) P.face = d > 0 ? 1 : -1;
    const step = RUN_SPEED * dt;
    if (Math.abs(d) <= step) {
      P.x = P.walkTo;
      if (P.then) {
        P.state = "crouch";
        P.crouchT = 0.07;
      } else P.state = "stand";
    } else P.x += Math.sign(d) * step;
  } else if (P.state === "crouch") {
    P.crouchT -= dt;
    if (P.crouchT <= 0 && P.then) takeOff(P.then);
  } else if (P.state === "leap" && P.leap) {
    const l = P.leap;
    l.t += dt;
    const k = Math.min(1, l.t / l.dur);
    const before = P.alt;
    P.x = l.x0 + (l.x1 - l.x0) * k;
    P.alt = l.a0 + (l.a1 - l.a0) * k + l.arc * 4 * k * (1 - k);
    P.rising = P.alt >= before;
    if (k >= 1) land(l.to);
  }
  if (P.alt <= lava + 1) die("ego death");
};

const updateEnemy = (e: Enemy, dt: number) => {
  e.flash = Math.max(0, e.flash - dt);
  e.phase += dt * 2;
  if (e.state === "dying") {
    e.t += dt;
    return;
  }
  if (e.kind === "wisp") {
    e.x += e.vx * dt;
    if (e.x < 8 || e.x > VIEW_W - 8) e.vx = -e.vx;
    e.face = e.vx > 0 ? 1 : -1;
    e.alt = e.baseAlt + Math.sin(e.phase) * 12;
    if (Math.hypot(e.x - P.x, e.alt - (P.alt + 12)) < 11) hurt(e);
    return;
  }
  const plat = e.plat!;
  const speed = (e.big ? 34 : 20 + 4 * e.floor) * (e.big && e.hp < 5 ? 1.3 : 1);
  const reach = e.big ? 24 : 13;
  const same = P.plat === plat && P.state !== "leap";
  const dx = P.x - e.x;
  const clampX = () => {
    e.x = Math.max(plat.x + 3, Math.min(plat.x + plat.w - 3, e.x));
  };
  switch (e.state) {
    case "rest":
      e.t -= dt;
      if (e.t <= 0) e.state = "patrol";
      break;
    case "patrol":
      if (same) {
        if (dx !== 0) e.face = dx > 0 ? 1 : -1;
        if (Math.abs(dx) > reach - 2) e.x += e.face * speed * dt;
        else {
          e.state = "wind";
          e.t = e.big ? 0.42 : Math.max(0.3, 0.52 - 0.03 * e.floor);
        }
      } else {
        e.x += e.vx * dt;
        e.face = e.vx > 0 ? 1 : -1;
        if (e.x <= plat.x + 3 || e.x >= plat.x + plat.w - 3) e.vx = -e.vx;
      }
      clampX();
      break;
    case "wind":
      e.t -= dt;
      if (e.t <= 0) {
        e.state = "strike";
        e.t = 0.16;
        if (same && Math.abs(P.x - e.x) <= reach + 4) hurt(e);
      }
      break;
    case "strike":
      e.t -= dt;
      if (e.t <= 0) {
        e.state = "rest";
        e.t = e.big ? 0.35 : 0.55;
      }
      break;
  }
};

let bossWisp = 0;

const update = (dt: number) => {
  wall += dt;
  shake = Math.max(0, shake - dt * 24);
  for (const p of particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.alt += p.va * dt;
    p.va -= 120 * dt;
  }
  particles = particles.filter((p) => p.life > 0);

  if (mode === "dead") deadT += dt;
  if (mode === "play") {
    clock += dt;
    updatePlayer(dt);
    for (const e of enemies) updateEnemy(e, dt);
    if (boss && boss.state !== "dying") {
      bossWisp += dt;
      const wisps = enemies.filter(
        (e) => e.kind === "wisp" && e.floor === CROWN,
      );
      if (bossWisp > 4.5 && wisps.length < 6) {
        bossWisp = 0;
        enemies.push({
          ...boss,
          kind: "wisp",
          big: false,
          plat: null,
          hp: 1,
          state: "patrol",
          vx: (Math.random() < 0.5 ? -1 : 1) * 34,
          baseAlt: boss.alt + 26 + Math.random() * 20,
          flash: 0,
        });
      }
    }
    if (boss && boss.state === "dying" && boss.t > 0.6 && mode === "play") {
      mode = "won";
      saveBest();
      showOverlay();
    }
    enemies = enemies.filter(
      (e) => !(e.state === "dying" && e.t > 0.6) && e.alt > lava - 30,
    );
    if (lavaOn) {
      lava += lavaSpeed(band(), boons) * dt;
      // it is never far behind
      lava = Math.max(lava, P.alt - 165);
    }
  }
  const want = P.alt - 96;
  cam += (want - cam) * Math.min(1, dt * 7);
};

// ---------- draw ----------

const sy = (alt: number) => Math.round(VIEW_H - (alt - cam));

const blit = (
  img: HTMLCanvasElement,
  x: number,
  alt: number,
  face: Facing,
  scale = 1,
  alpha = 1,
) => {
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(Math.round(x), sy(alt) - h + scale);
  if (face < 0) ctx.scale(-1, 1);
  ctx.drawImage(img, -Math.round(w / 2), 0, w, h);
  ctx.restore();
};

const frame = (frames: HTMLCanvasElement[], rate: number, t = wall) =>
  frames[Math.floor(t * rate) % frames.length];

const mix = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const c = (s: number) => Math.round(((n >> s) & 255) * k);
  return `rgb(${c(16)},${c(8)},${c(0)})`;
};

const drawBackdrop = () => {
  ctx.fillStyle = "#050409";
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // each band is washed in its chakra's colour, with pillars drifting behind
  for (let f = 0; f < FLOORS.length; f++) {
    const rows = plats.filter((p) => p.floor === f);
    const lo = f === 0 ? -200 : Math.min(...rows.map((p) => p.alt)) - 34;
    const hi = Math.max(...rows.map((p) => p.alt)) + (f === CROWN ? 400 : 0);
    const top = sy(hi);
    const bottom = sy(lo);
    if (bottom < 0 || top > VIEW_H) continue;
    ctx.fillStyle = mix(FLOORS[f].color, 0.09);
    ctx.fillRect(0, top, VIEW_W, bottom - top);
    ctx.fillStyle = mix(FLOORS[f].color, 0.15);
    for (let i = 0; i < 5; i++) {
      const x = ((i * 47 + f * 19) % (VIEW_W + 20)) - 10;
      ctx.fillRect(x, top, 6 + ((i * 7) % 5), bottom - top);
    }
  }
};

const drawShrine = (p: Platform) => {
  const f = FLOORS[p.floor];
  const cx = VIEW_W / 2;
  const cy = sy(p.alt + 26);
  const lit = claimed.has(p.floor);
  const petals = [4, 6, 10, 12, 16, 2, 20][p.floor];
  const spin = lit ? wall * 0.6 : 0;
  ctx.strokeStyle = lit ? f.color : mix(f.color, 0.45);
  ctx.fillStyle = lit ? f.color : mix(f.color, 0.45);
  for (let i = 0; i < petals; i++) {
    const a = spin + (i / petals) * Math.PI * 2;
    ctx.fillRect(
      Math.round(cx + Math.cos(a) * 14),
      Math.round(cy + Math.sin(a) * 14),
      2,
      2,
    );
  }
  ctx.beginPath();
  ctx.arc(cx, cy, 8 + (lit ? Math.sin(wall * 3) : 0), 0, Math.PI * 2);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillRect(cx - 1, cy - 1, 3, 3);
  ctx.font = "8px monospace";
  ctx.textAlign = "center";
  ctx.fillText(f.name, cx, sy(p.alt) + 16);
};

const drawPlatforms = (target: Target | null) => {
  for (const p of plats) {
    const y = sy(p.alt);
    if (y < -60 || y > VIEW_H + 20) continue;
    const color = FLOORS[p.floor].color;
    if (p.shrine) drawShrine(p);
    const h = p.shrine || p.alt === 0 ? 7 : 5;
    ctx.fillStyle = "#1b1724";
    ctx.fillRect(p.x, y, p.w, h);
    ctx.fillStyle = "#0e0c14";
    ctx.fillRect(p.x + 1, y + h, p.w - 2, 1);
    ctx.fillStyle = p === P.plat || reachable(p) ? color : mix(color, 0.45);
    ctx.fillRect(p.x, y, p.w, 1);
    if (target && target.plat === p && mode === "play") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(p.x, y, p.w, 2);
    }
  }
};

const drawAim = (t: Target | null) => {
  if (!t || mode !== "play") return;
  const from = Math.max(P.plat.x + 3, Math.min(P.plat.x + P.plat.w - 3, t.x));
  ctx.fillStyle = "#ffffff";
  if (t.plat !== P.plat) {
    const rise = t.plat.alt - P.alt;
    const dist = Math.hypot(t.x - from, rise);
    const arc = 14 + Math.max(0, rise) * 0.35 + dist * 0.06;
    for (let i = 1; i < 12; i++) {
      const k = i / 12;
      const x = from + (t.x - from) * k;
      const a = P.alt + rise * k + arc * 4 * k * (1 - k);
      if ((i + Math.floor(wall * 10)) % 2)
        ctx.fillRect(Math.round(x), sy(a + 4), 1, 1);
    }
  }
  // where she will stand
  const y = sy(t.plat.alt);
  const bob = Math.round(Math.sin(wall * 8));
  ctx.fillRect(Math.round(t.x) - 2, y - 7 + bob, 5, 1);
  ctx.fillRect(Math.round(t.x) - 1, y - 6 + bob, 3, 1);
  ctx.fillRect(Math.round(t.x), y - 5 + bob, 1, 1);
};

const drawEnemy = (e: Enemy) => {
  if (sy(e.alt) < -60 || sy(e.alt) > VIEW_H + 40) return;
  // on the floor of illusion they are only sometimes there
  const veiled = e.floor === 5 && Math.sin(wall * 2.5 + e.phase) < -0.2;
  const alpha = e.state === "dying" ? 1 : veiled ? 0.18 : 1;
  if (e.kind === "wisp") {
    if (e.state === "dying") return;
    blit(frame(sprites.wisps[e.floor], 5), e.x, e.alt - 5, e.face, 1, alpha);
    return;
  }
  const set = sprites.doubles[e.floor];
  const scale = e.big ? 2 : 1;
  let img = frame(set.idle, 3);
  if (e.state === "dying")
    img = set.dissolve[Math.min(set.dissolve.length - 1, Math.floor(e.t * 14))];
  else if (e.flash > 0) img = set.hurt[0];
  else if (e.state === "wind") img = set.wind[0];
  else if (e.state === "strike") img = set.strike[0];
  else if (e.state === "patrol") img = frame(set.walk, 6);
  blit(img, e.x, e.alt, e.face, scale, alpha);
  if (e.state === "wind") {
    // the tell: you have this long
    ctx.fillStyle = "#ffffff";
    const top = sy(e.alt) - 28 * scale;
    ctx.fillRect(Math.round(e.x), top - 6, 1, 4);
    ctx.fillRect(Math.round(e.x), top - 1, 1, 1);
  }
  if (e.big && e.state !== "dying") {
    ctx.fillStyle = "#2a2233";
    ctx.fillRect(20, 30, VIEW_W - 40, 3);
    ctx.fillStyle = FLOORS[CROWN].color;
    ctx.fillRect(
      20,
      30,
      Math.round(((VIEW_W - 40) * Math.max(0, e.hp)) / 9),
      3,
    );
  }
};

const drawPlayer = () => {
  const set = sprites.hero;
  if (mode === "dead") {
    const i = Math.floor(deadT * 12);
    if (i < set.dissolve.length) blit(set.dissolve[i], P.x, P.alt, P.face);
    return;
  }
  if (P.inv > 0 && P.hurtT <= 0 && Math.floor(wall * 20) % 2) return;
  let img = frame(set.idle, 3);
  if (P.hurtT > 0) img = set.hurt[0];
  else if (P.whipT > 0.13) img = set.wind[0];
  else if (P.whipT > 0) img = set.strike[0];
  else if (P.state === "leap") img = P.rising ? set.leap[0] : set.fall[0];
  else if (P.state === "crouch") img = set.crouch[0];
  else if (P.state === "walk") img = frame(set.walk, 12);
  blit(img, P.x, P.alt, P.face);

  if (P.whipT > 0 && P.whipT <= 0.13) {
    // the chain, thrown out flat with a flick at the end
    const reach = whipReach(boons);
    ctx.fillStyle = "#e6e6f5";
    for (let d = 7; d <= reach; d++) {
      const lift = Math.round(Math.sin((d / reach) * Math.PI) * 2);
      ctx.fillRect(Math.round(P.x + P.face * d), sy(P.alt + 13 + lift), 1, 1);
    }
    ctx.fillRect(Math.round(P.x + P.face * reach) - 1, sy(P.alt + 14), 3, 3);
  }
};

const drawLava = () => {
  const top = sy(lava);
  if (top > VIEW_H + 4) return;
  for (let x = 0; x < VIEW_W; x++) {
    const wave = Math.round(
      Math.sin(x * 0.18 + wall * 3) * 1.5 + Math.sin(x * 0.07 - wall * 2) * 1.5,
    );
    const y = top + wave;
    ctx.fillStyle = "#fff6d8";
    ctx.fillRect(x, y, 1, 1);
    ctx.fillStyle = "#ffb03a";
    ctx.fillRect(x, y + 1, 1, 2);
    ctx.fillStyle = "#e2462c";
    ctx.fillRect(x, y + 3, 1, 5);
    ctx.fillStyle = "#7a1626";
    ctx.fillRect(x, y + 8, 1, VIEW_H - y);
  }
  ctx.fillStyle = "#ffb03a";
  for (let i = 0; i < 6; i++) {
    const x = (i * 37 + Math.floor(wall * 9) * 13) % VIEW_W;
    const rise = (wall * 20 + i * 11) % 26;
    ctx.fillRect(x, top - rise, 1, 1);
  }
};

const drawPad = () => {
  if (!touch || mode !== "play") return;
  const y = VIEW_H - PAD_H;
  ctx.fillStyle = "rgba(255,255,255,0.05)";
  ctx.fillRect(0, y, VIEW_W, PAD_H);
  ctx.fillStyle = "rgba(255,255,255,0.25)";
  ctx.fillRect(0, y, VIEW_W, 1);
  if (aim.on) {
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.fillRect(Math.round(aim.x), y, 1, PAD_H);
  }
};

const draw = () => {
  const target = aim.on || !touch ? pickTarget() : null;
  ctx.save();
  if (shake > 0 && !still)
    ctx.translate(
      Math.round((Math.random() - 0.5) * shake),
      Math.round((Math.random() - 0.5) * shake),
    );
  drawBackdrop();
  drawPlatforms(target);
  drawAim(target);
  for (const e of enemies) drawEnemy(e);
  drawPlayer();
  for (const p of particles) {
    ctx.fillStyle = p.color;
    ctx.fillRect(Math.round(p.x), sy(p.alt), 1, 1);
  }
  drawLava();
  ctx.restore();
  drawPad();
};

// ---------- hud and overlays ----------

let hudKey = "";
const renderHud = () => {
  const f = FLOORS[band()];
  const below = Math.max(0, Math.round(P.alt - lava));
  const key = [
    P.hp,
    P.maxHp,
    band(),
    boons.love,
    boons.hate,
    boons.apathy,
    kills,
    Math.round(below / 4),
    mode,
  ].join();
  if (key === hudKey) return;
  hudKey = key;
  hudEl.innerHTML = `
    <div class="as-hearts">${"♥".repeat(P.hp)}<span>${"♥".repeat(Math.max(0, P.maxHp - P.hp))}</span></div>
    <div class="as-floor" style="color:${f.color}">${f.name}<small>${f.demon}</small></div>
    <div class="as-boons"><i class="as-love">${boons.love}</i><i class="as-hate">${boons.hate}</i><i class="as-apathy">${boons.apathy}</i></div>
    <div class="as-lava${below < 50 ? " as-close" : ""}">ego death ${below}</div>`;
};

const fmt = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const showOverlay = () => {
  const best = readBest();
  const bestLine =
    best.reached === undefined
      ? ""
      : `<p class="as-dim">best: ${best.won ? `ascended in ${fmt(best.time ?? 0)}` : `${best.reached} of 7 opened`}</p>`;
  let html = "";
  if (mode === "title") {
    html = `
      <h2>3Y3R1E</h2>
      <p>ascend. seven chakras, each one closed by something that is you.</p>
      <p>the floor is <b class="as-hot">ego death</b>, and it is rising.</p>
      <ul class="as-how">
        <li><b>touch</b> drag along the bottom to choose a ledge. let go to leap. tap to strike.</li>
        <li><b>mouse</b> point to choose, click to leap, right-click or space to strike.</li>
        <li><b>keys</b> arrows aim, enter leaps, space strikes.</li>
      </ul>
      ${bestLine}
      <button class="as-btn as-primary" data-act="begin">begin</button>`;
  } else if (mode === "shrine") {
    const f = FLOORS[P.plat.floor];
    html = `
      <h2 style="color:${f.color}">${f.name}</h2>
      <p>the ${f.place} opens. ${f.demon} is behind you. take something up with you.</p>
      <button class="as-btn as-love" data-act="boon:love"><b>love</b> one more heart, and all of them filled</button>
      <button class="as-btn as-hate" data-act="boon:hate"><b>hate</b> a longer chain that cuts deeper</button>
      <button class="as-btn as-apathy" data-act="boon:apathy"><b>apathy</b> the floor slows. you leap farther</button>`;
  } else if (mode === "dead") {
    html = `
      <h2 class="as-hot">${cause === "ego death" ? "EGO DEATH" : `UNMADE BY ${cause.toUpperCase()}`}</h2>
      <p>${claimed.size} of 7 opened &nbsp;·&nbsp; ${fmt(clock)} &nbsp;·&nbsp; ${kills} put down</p>
      ${bestLine}
      <button class="as-btn as-primary" data-act="again">again</button>
      <button class="as-btn" data-act="same">same tower</button>`;
  } else if (mode === "won") {
    html = `
      <img class="as-art" src="/assets/images/3y3r1e/street.jpg" width="640" height="648"
        alt="The domina asleep in a shadowman's lap on a brick street.">
      <h2 style="color:${FLOORS[CROWN].color}">ASCENDED</h2>
      <p>there was no one up here but you.</p>
      <p>${fmt(clock)} &nbsp;·&nbsp; ${kills} put down</p>
      ${bestLine}
      <button class="as-btn as-primary" data-act="again">again</button>`;
  }
  overlayEl.innerHTML = html ? `<div class="as-card">${html}</div>` : "";
  overlayEl.hidden = !html;
  overlayEl.querySelector<HTMLElement>("button")?.focus();
};

const act = (name: string) => {
  const [what, arg] = name.split(":");
  if (what === "begin") mode = "play";
  else if (what === "again") {
    newRun();
    mode = "play";
  } else if (what === "same") {
    newRun(seed);
    mode = "play";
  } else if (what === "boon" && mode === "shrine") {
    boons[arg as keyof Boons]++;
    if (arg === "love") {
      P.maxHp++;
      P.hp = P.maxHp;
    }
    mode = "play";
  }
  showOverlay();
  hudKey = "";
};

overlayEl.addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (b) act(b.dataset.act!);
});

// ---------- input ----------

const toView = (ev: PointerEvent) => {
  const r = canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - r.left) / r.width) * VIEW_W,
    y: ((ev.clientY - r.top) / r.height) * VIEW_H,
  };
};

let down: {
  x: number;
  y: number;
  at: number;
  moved: number;
  pad: boolean;
} | null = null;

const aimAt = (x: number, y: number) => {
  aim.on = true;
  aim.x = Math.max(0, Math.min(VIEW_W, x));
  aim.pad = !!down?.pad;
  if (down?.pad) {
    // in the strip, side to side picks the ledge; the next row up is the
    // default, and pulling the thumb down reaches for lower ones
    const mid = VIEW_H - PAD_H / 2;
    aim.alt = P.alt + 38 + (mid - y) * 1.6;
  } else aim.alt = cam + (VIEW_H - y);
};

canvas.addEventListener("pointerdown", (ev) => {
  if (mode !== "play") return;
  ev.preventDefault();
  const v = toView(ev);
  if (ev.pointerType === "mouse") {
    if (ev.button === 2) return whip();
    aimAt(v.x, v.y);
    return commit();
  }
  touch = true;
  canvas.setPointerCapture(ev.pointerId);
  down = { ...v, at: performance.now(), moved: 0, pad: v.y > VIEW_H - PAD_H };
  aimAt(v.x, v.y);
});

canvas.addEventListener("pointermove", (ev) => {
  const v = toView(ev);
  if (ev.pointerType === "mouse") {
    touch = false;
    return aimAt(v.x, v.y);
  }
  if (!down) return;
  down.moved += Math.hypot(v.x - down.x, v.y - down.y);
  down.x = v.x;
  down.y = v.y;
  aimAt(v.x, v.y);
});

const release = () => {
  if (!down) return;
  const tap = down.moved < 5 && performance.now() - down.at < 260;
  down = null;
  if (mode !== "play") return;
  if (tap) whip();
  else commit();
  aim.on = false;
};
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", () => {
  down = null;
  aim.on = false;
});
canvas.addEventListener("contextmenu", (ev) => ev.preventDefault());

window.addEventListener("keydown", (ev) => {
  if (mode === "shrine") {
    const pick = ["1", "2", "3"].indexOf(ev.key);
    if (pick >= 0) act(`boon:${["love", "hate", "apathy"][pick]}`);
    return;
  }
  if (mode !== "play") return;
  const k = ev.key;
  const nudge = (dx: number, da: number) => {
    if (!aim.on || touch) {
      aim.x = P.x;
      aim.alt = P.alt + 34;
    }
    touch = false;
    aim.on = true;
    aim.pad = false;
    aim.x = Math.max(0, Math.min(VIEW_W, aim.x + dx));
    aim.alt += da;
  };
  if (k === " " || k === "x" || k === "j") whip();
  else if (k === "ArrowLeft" || k === "a") nudge(-16, 0);
  else if (k === "ArrowRight" || k === "d") nudge(16, 0);
  else if (k === "ArrowUp" || k === "w") nudge(0, 34);
  else if (k === "ArrowDown" || k === "s") nudge(0, -34);
  else if (k === "Enter") {
    commit();
    aim.alt = P.alt + 68;
  } else return;
  ev.preventDefault();
});

// ---------- loop ----------

let last = performance.now();
const tick = (now: number) => {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  update(dt);
  draw();
  renderHud();
  requestAnimationFrame(tick);
};

newRun();
showOverlay();
requestAnimationFrame(tick);

// For tests driven from a browser: read the state, and steer without a pointer.
(window as unknown as Record<string, unknown>).__ascent = {
  state: () => ({
    mode,
    seed,
    hp: P.hp,
    alt: P.alt,
    lava,
    claimed: [...claimed],
    kills,
    boons,
    band: band(),
  }),
  plats: () => plats,
  enemies: () => enemies,
  player: () => P,
  aim: (x: number, alt: number) => {
    aim.on = true;
    aim.x = x;
    aim.alt = alt;
  },
  commit,
  whip,
  act,
};
