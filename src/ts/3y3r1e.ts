// 3Y3R1E entry. v1–v4 are the map game; v5, the default, is the ascent.
export {};

const GRAPH = [1, 2, 3, 4];
const LATEST = 5;

const asked = Number(new URLSearchParams(location.search).get("v"));
const version = GRAPH.includes(asked) ? asked : LATEST;
const graph = version !== LATEST;

const nav = [...GRAPH, LATEST]
  .map((v) =>
    v === version
      ? `<b aria-current="page">v${v}</b>`
      : `<a href="${v === LATEST ? "./" : `?v=${v}`}">v${v}</a>`,
  )
  .join(" ");
for (const id of ["ey-versions", "as-versions"]) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = nav;
}

document.getElementById(graph ? "ey-root" : "as-root")!.hidden = false;
document.body.classList.toggle("vm-ascent", !graph);
void (graph
  ? import("./lib/3y3r1e-graph.js")
  : import("./lib/3y3r1e-ascent.js"));
