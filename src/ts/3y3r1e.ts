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

function start() {
  document.getElementById(graph ? "ey-root" : "as-root")!.hidden = false;
  document.body.classList.toggle("vm-ascent", !graph);
  void (graph
    ? import("./lib/3y3r1e-graph.js")
    : import("./lib/3y3r1e-ascent.js"));
}

// The key image shows once per tab, so switching versions goes straight in.
// The game loads only after it is dismissed, so the dismissing key or click
// never reaches the game's own listeners.
const SEEN = "3y3r1e-splash-seen";
function seen(): boolean {
  try {
    return sessionStorage.getItem(SEEN) === "1";
  } catch {
    return false;
  }
}

const splash = document.getElementById("ey-splash") as HTMLButtonElement;
if (seen()) {
  start();
} else {
  splash.hidden = false;
  splash.focus();
  splash.addEventListener(
    "click",
    () => {
      try {
        sessionStorage.setItem(SEEN, "1");
      } catch {
        // Storage blocked: the splash just shows again next load.
      }
      splash.remove();
      start();
    },
    { once: true },
  );
}
