// Pixel sprites for 3Y3R1E, drawn in code and rendered to data URLs.
// Each sprite is a 16×24 grid of palette characters; frames are derived from
// a few hand-drawn poses. An outline is added on render so that black figures
// read against a black page.

const W = 16;
const H = 24;
export const SPRITE_W = W + 2;
export const SPRITE_H = H + 2;

type Grid = string[];
type Palette = Record<string, string>;

const DOMINA_PALETTE: Palette = {
  K: "#0c0b10", // hair, darkest
  H: "#272b24", // hair
  G: "#e2b24c", // gold chain
  R: "#d12a45", // gem, red silk
  r: "#7d1730",
  S: "#dba27c", // skin
  s: "#b67a5b",
  E: "#2a1a1c", // closed eyes
  B: "#17151f", // black cloth, boots
  W: "#d9d9ea", // white chain
};
const DOMINA_OUTLINE = "#4a3d5e";

const SHADOW_PALETTE: Palette = {
  X: "#0b0911",
  W: "#d9d9ea",
  R: "#d12a45",
};
const SHADOW_OUTLINE = "#6a59a0";

const DOMINA: Grid = [
  "................",
  ".....KKKKKK.....",
  "....KHHHHHHK....",
  "...KHGHGRGHGK...",
  "..KHHHHHHHHHHK..",
  "..KHHSSSSSSHHK..",
  "..KHSSSSSSSSHK..",
  "..KHSEESSEESHK..",
  "..KHSSSSSSSSHK..",
  "..KHHSSssSSHHK..",
  "....KKSSSSKK....",
  "....SSBBBBSS....",
  "...SSSBRRBSSS...",
  "...S.sBWWBs.S...",
  "...S..SSSS..S...",
  "...S.WBrrBW.S...",
  "...S.BBrrBB.S...",
  ".....BBBBBB.....",
  ".....SS..SS.....",
  ".....BB..BB.....",
  ".....BB..BB.....",
  ".....BB..BB.....",
  ".....BB..BB.....",
  "....BBB..BBB....",
];

// One arm out, the chain hanging from her hand.
const DOMINA_COMMAND_ARMS: Grid = [
  "....SSBBBBSSSS..",
  "...SSSBRRBS..SW.",
  "...S.sBWWBs...W.",
  "...SS.SSSS....W.",
  ".....WBrrBW..W..",
  ".....BBrrBB..W..",
];

const STEP_A: Grid = [
  ".....SS..SS.....",
  ".....BB..BB.....",
  ".....BB..BB.....",
  ".....BB..BBB....",
  ".....BB.........",
  "....BBB.........",
];
const STEP_B: Grid = [
  ".....SS..SS.....",
  ".....BB..BB.....",
  ".....BB..BB.....",
  "....BBB..BB.....",
  ".........BB.....",
  ".........BBB....",
];

const SHADE: Grid = [
  "................",
  "................",
  ".....XXXXXX.....",
  "....XXXXXXXX....",
  "....XXXXXXXX....",
  "....XXXXXXXX....",
  "....XXXXXXXX....",
  ".....XXXXXX.....",
  "......XXXX......",
  "...XXXXXXXXXX...",
  "..XXXXXXXXXXXX..",
  "..XXXXXXXXXXXX..",
  "..XXXXXXXXXXXX..",
  "..XXXXXXXXXXXX..",
  "..XXXXXXXXXXXX..",
  "..XX.XXXXXX.XX..",
  "..XX.XXXXXX.XX..",
  ".....XXXXXX.....",
  ".....XXXXXX.....",
  ".....XXX.XXX....",
  ".....XXX.XXX....",
  ".....XXX.XXX....",
  ".....XXX.XXX....",
  "....XXXX.XXXX...",
];

// The big one: round ears, shoulders the width of the frame.
const KEEPER: Grid = [
  "................",
  "...XXX....XXX...",
  "...XXXXXXXXXX...",
  "...XXXXXXXXXX...",
  "...XXXXXXXXXX...",
  "...XXXXXXXXXX...",
  "...XXXXXXXXXX...",
  "....XXXXXXXX....",
  ".....XXXXXX.....",
  ".XXXXXXXXXXXXXX.",
  "XXXXXXXXXXXXXXXX",
  "XXXXXXXXXXXXXXXX",
  "XXXXXXXXXXXXXXXX",
  "XXXXXXXXXXXXXXXX",
  "XXXXXXXXXXXXXXXX",
  "XXX.XXXXXXXX.XXX",
  "XXX.XXXXXXXX.XXX",
  "....XXXXXXXX....",
  "....XXXXXXXX....",
  "....XXX..XXX....",
  "....XXX..XXX....",
  "....XXX..XXX....",
  "....XXX..XXX....",
  "...XXXX..XXXX...",
];

const put = (grid: Grid, marks: [number, number, string][]): Grid => {
  const rows = grid.map((r) => r.split(""));
  for (const [y, x, c] of marks) rows[y][x] = c;
  return rows.map((r) => r.join(""));
};

// The jacket with the white chain along its collar, lapels and hem.
const PATRON = put(SHADE, [
  [9, 4, "W"],
  [9, 5, "W"],
  [9, 10, "W"],
  [9, 11, "W"],
  [10, 6, "W"],
  [10, 9, "W"],
  [11, 7, "W"],
  [11, 8, "W"],
  [11, 2, "W"],
  [13, 2, "W"],
  [11, 13, "W"],
  [13, 13, "W"],
  [18, 5, "W"],
  [18, 7, "W"],
  [18, 9, "W"],
]);

// Eyes, and nothing where the chest should be.
const HOLLOW = put(SHADE, [
  [5, 6, "W"],
  [5, 9, "W"],
  [11, 7, "."],
  [11, 8, "."],
  [12, 7, "."],
  [12, 8, "."],
  [12, 6, "."],
  [12, 9, "."],
  [13, 7, "."],
  [13, 8, "."],
]);

const BLANK = ".".repeat(W);

const withRows = (grid: Grid, from: number, rows: Grid): Grid => [
  ...grid.slice(0, from),
  ...rows,
  ...grid.slice(from + rows.length),
];

/** The upper body sinks a pixel: a breath. */
const dip = (grid: Grid): Grid => [
  BLANK,
  ...grid.slice(0, 18),
  ...grid.slice(19),
];

/** Rows drift sideways in a slow wave, so a shadow never quite holds still. */
const waver = (grid: Grid, phase: number): Grid =>
  grid.map((row, y) => {
    const shift = Math.round(Math.sin(y / 3 + (phase * Math.PI) / 2) * 0.7);
    if (shift > 0) return (BLANK + row).slice(W - shift, 2 * W - shift);
    if (shift < 0) return (row + BLANK).slice(-shift, W - shift);
    return row;
  });

/** Down on its knees: the figure loses its legs and a third of its height. */
const kneel = (grid: Grid): Grid => [
  ...Array<string>(8).fill(BLANK),
  ...grid.slice(0, 16),
];

/** Pixels fall away as the figure rises off the floor. */
const dissolve = (grid: Grid, step: number, steps: number): Grid => {
  const out = grid.map((row, y) =>
    row
      .split("")
      .map((c, x) => {
        // a fixed scatter, so each pixel goes at its own moment
        const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        return n - Math.floor(n) < step / steps ? "." : c;
      })
      .join(""),
  );
  return [...out.slice(step), ...Array<string>(step).fill(BLANK)].slice(0, H);
};

const render = (grid: Grid, palette: Palette, outline: string): string => {
  if (grid.length !== H || grid.some((r) => r.length !== W))
    throw new Error("sprite grid must be 16×24");
  const canvas = document.createElement("canvas");
  canvas.width = SPRITE_W;
  canvas.height = SPRITE_H;
  const ctx = canvas.getContext("2d")!;
  const solid = (x: number, y: number) =>
    y >= 0 && y < H && x >= 0 && x < W && grid[y][x] !== ".";
  for (let y = -1; y <= H; y++)
    for (let x = -1; x <= W; x++) {
      if (solid(x, y)) ctx.fillStyle = palette[grid[y][x]] ?? "#f0f";
      else if (
        solid(x - 1, y) ||
        solid(x + 1, y) ||
        solid(x, y - 1) ||
        solid(x, y + 1)
      )
        ctx.fillStyle = outline;
      else continue;
      ctx.fillRect(x + 1, y + 1, 1, 1);
    }
  return canvas.toDataURL();
};

/** A named set of animations, each a list of frames as data URLs. */
export type SpriteSet = Record<string, string[]>;

const DISSOLVE_STEPS = 8;

const shadow = (grid: Grid): SpriteSet => {
  const draw = (g: Grid) => render(g, SHADOW_PALETTE, SHADOW_OUTLINE);
  return {
    idle: [0, 1, 2, 3].map((p) => draw(waver(grid, p))),
    kneel: [0, 2].map((p) => draw(kneel(waver(grid, p)))),
    dissolve: Array.from({ length: DISSOLVE_STEPS }, (_, i) =>
      draw(dissolve(grid, i + 1, DISSOLVE_STEPS + 1)),
    ),
  };
};

export const buildSprites = (): Record<string, SpriteSet> => {
  const draw = (g: Grid) => render(g, DOMINA_PALETTE, DOMINA_OUTLINE);
  const stand = draw(DOMINA);
  const command = withRows(DOMINA, 11, DOMINA_COMMAND_ARMS);
  return {
    domina: {
      idle: [stand, stand, stand, draw(dip(DOMINA))],
      walk: [
        draw(withRows(DOMINA, 18, STEP_A)),
        draw(withRows(DOMINA, 18, STEP_B)),
      ],
      command: [draw(command), draw(command), draw(dip(command))],
    },
    shade: shadow(SHADE),
    patron: shadow(PATRON),
    keeper: shadow(KEEPER),
    hollow: shadow(HOLLOW),
  };
};
