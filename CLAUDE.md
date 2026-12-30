# vaporwavemall.com

Gallery of interactive streaming assets.

## Build

```sh
npm install
npm run build        # TypeScript + Tailwind CSS + Eleventy → dist/
npm run dev          # Eleventy dev server
npm run dev:css      # Tailwind CSS watch (separate terminal)
npm run dev:ts       # TypeScript watch (separate terminal)
npm run pretty       # Format with Prettier
```

## Structure

```
src/
  includes/
    layouts/         # Liquid layout templates
    head.liquid      # Shared <head> partial
  data/
    site.json        # Global site data (title, description, url)
  pages/             # Content pages (markdown)
    pages.json       # Default layout for all pages
  assets/
    stylesheets/
      style.css      # Tailwind 4 source CSS
    javascript/      # Compiled JS (build artifact, gitignored)
    images/
  index.md           # Home page
  404.html           # Error page
  ts/                # TypeScript source files
    lib/             # Shared modules (e.g. game-of-life.ts)
eleventy.config.js   # Eleventy config (ES module)
tsconfig.json        # TypeScript config
package.json
```

## Conventions

- Templates use Liquid (`.liquid`)
- Tailwind 4 CSS-first config (no `tailwind.config.js`); custom properties defined in `@theme` block in `style.css`
- Tailwind input: `src/assets/stylesheets/style.css` → output: `src/assets/stylesheets/style.built.css`
- Eleventy input: `src/` → output: `dist/`
- ES module syntax throughout (`"type": "module"` in package.json, `export default` in eleventy config, `type="module"` on script tags)
- TypeScript source in `src/ts/` compiles to `src/assets/javascript/` (build artifact, gitignored)
- Shared TS modules in `src/ts/lib/` (e.g. `GameOfLife` class)
- Each interactive page has its own layout and TS file
- Front matter `layout:` references are relative to `src/includes/layouts/`
- No jQuery, no Bootstrap — vanilla JS and Tailwind only
- Prettier with `@shopify/prettier-plugin-liquid` and `prettier-plugin-tailwindcss`
- Deployed via Cloudflare Pages (build command: `npm run build`, output dir: `dist`)

## Workers

Besides the site Worker (root `wrangler.jsonc`), the repo ships a standalone generalized CORS proxy Worker in `workers/cors-proxy/`:

- **What:** fetches a target URL server-side and re-serves it with CORS headers so browser apps can read cross-origin content the origin doesn't allow (`GET`/`HEAD`, `?url=` param, SSRF guards, optional `ALLOWED_ORIGINS`). Served at `cors-proxy.vaporwavemall.com`. First consumer: CxR at forgotten-industries.net/cxr.
- **TypeScript, self-contained:** `worker.ts` + its own `tsconfig.json`. The site's `build:ts` only compiles `src/ts`, so the worker is untouched by the site build; wrangler bundles `worker.ts` directly.
- **Tests:** `worker.test.ts` (Vitest). Run `npm test`.
- **Deploy:** `.github/workflows/deploy.yml` runs `npm test`, then deploys the site, then deploys the proxy as a second `cloudflare/wrangler-action` step (`deploy --config workers/cors-proxy/wrangler.jsonc`). A failing test blocks both deploys.
- **When changing it:** update `workers/cors-proxy/README.md` too, and keep it framework-agnostic (it's a generalized proxy, not vaporwavemall-specific).

`workers/moodboarding-2026/` is a password gate for a private page at `/moodboarding-2026/`. Its content lives in KV and its password is a Worker secret, because this repo is public: never commit either. `deploy.yml` deploys it as a third step; tests are in `worker.test.ts`. See its README for updating files or the password.

## 3Y3R1E

`/3y3r1e/` is a route-choosing game. Each iteration is a `Ruleset` in `src/ts/lib/3y3r1e-engine.ts` (DOM-free, injectable rng, tested in `tests/3y3r1e.test.ts`); `src/ts/3y3r1e.ts` renders whichever one `?v=N` selects, defaulting to `LATEST`. To iterate, add a new ruleset and bump `LATEST` rather than editing an old one: earlier versions stay playable at `?v=N`.

v5 ("the ascent") is a different game on the same page: a canvas action roguelike, and the default. `src/ts/3y3r1e.ts` is only a router: `?v=1…4` loads the map game (`src/ts/lib/3y3r1e-graph.ts`, engine `LATEST` is still 4), anything else loads `src/ts/lib/3y3r1e-ascent.ts`. Its DOM-free parts (chakra floors, seeded tower generation, reach rules, boon maths) live in `src/ts/lib/3y3r1e-ascent-core.ts` and are tested in the same test file; sprites for both games are grids in `src/ts/lib/3y3r1e-sprites.ts`. The ascent exposes `window.__ascent` for driving it from a headless browser.

## Shepard tone

`/shepard-tone/` is an endless-glissando synth, shown to visitors as **The Metabasis** (the URL and code names stay `shepard-tone`). It wears the Circular Ruin look: the colour values are declared on `.vm-shepard-tone`, labels are in headline case, and the brand's licensed font must not be added here because this repo is public. `src/ts/lib/shepard-core.ts` holds the parameter table, motion and DSP; it has no DOM and must keep having no imports, because the same compiled file is also loaded as the AudioWorklet module (it registers its processor when `registerProcessor` exists). It is tested in `tests/shepard-tone.test.ts`. `src/ts/lib/shepard-spiral.ts` draws the visualizer and `src/ts/shepard-tone.ts` wires audio, controls and the shareable URL hash. MIDI output is `src/ts/lib/shepard-midi.ts` (notes and bend, DOM-free, tested) plus `src/ts/lib/shepard-midi-panel.ts` (Web MIDI ports and settings, kept in localStorage rather than the hash because they belong to a machine, not a patch). `src/ts/lib/shepard-export.ts` encodes the .wav and .mid downloads (DOM-free, tested); the page renders the audio through an `OfflineAudioContext` with the same `buildVoice` graph as playback. To add a control, add it to `SPECS` and give it a `knob(...)` line; renaming a key breaks saved links.
