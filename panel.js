// The panel: its own sandboxed page, styled like PhysCAD (<pc-number>'s .value is always mm).
// Opened from the toolbar it makes a body or a sketch; opened from a timeline tile it edits that body.
// build.js is loaded before this, so a sketch gets exactly the outline a body would.
/// <reference path="./physcad-plugin.d.ts" />
const $ = (id) => /** @type {any} */ (document.getElementById(id));
const FIELDS = ["profile", "series", "columns", "rows", "length", "bore", "along"];
const DEFAULT_BORE = { 20: 4.2, 30: 6.8, 40: 6.8 };
const make = $("make");
const feature = physcad.panel.feature;

let reference = { at: [0, 0], label: "Center" }; // the profile's point that is placed
let candidates = [];
let picks = [];

const show = (params) => { for (const f of FIELDS) if (params?.[f] != null) $(f).value = params[f]; };
const read = () => ({
  profile: $("profile").value,
  series: String($("series").value),
  columns: Math.round($("columns").value),
  rows: Math.round($("rows").value),
  length: $("length").value,
  bore: $("bore").value,
  along: $("along").value,
  reference: reference.at,
});
const run = (extra) => physcad.commands.run("aluminumExtrusionGenerator", { ...read(), ...extra });
const sketching = () => !feature && $("output").value === "sketch";
const fail = (e) => physcad.ui.toast(e.message, "error");

// ---- The profile as 2D loops, and the points on it that can be the reference point.
const curveApi = {
  line: (a, b) => ({ line: [a, b] }),
  arc: (a, m, b) => ({ arc: [a, m, b] }),
  polygon: (p) => p.map((a, i) => ({ line: [a, p[(i + 1) % p.length]] })),
};
function profileLoops() {
  const { solid } = build({ ...read(), length: 1, reference: [0, 0], along: "start" }, curveApi).bodies[0];
  return (solid.op === "cut" ? solid.solids : [solid]).map((s) =>
    s.op === "cylinder" ? [{ circle: [s.move[0], s.move[1], s.r] }] : s.profile);
}
const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
function referencePoints(loops) {
  const found = new Map();
  const add = (at, label) => {
    const key = at.map((v) => Math.round(v * 1e4)).join();
    if (!found.has(key)) found.set(key, { at, label });
  };
  add([0, 0], "Center");
  for (const [first] of loops) if (first.circle) add(first.circle.slice(0, 2), "Hole center");
  for (const loop of loops.slice(1)) {
    if (loop[0].line) add([0, 1].map((k) => loop.reduce((sum, c) => sum + c.line[0][k], 0) / loop.length), "Cavity center");
  }
  for (const c of loops.flat()) for (const at of c.line ?? (c.arc ? [c.arc[0], c.arc[2]] : [])) add(at, "Corner");
  for (const c of loops.flat()) {
    if (c.line) add(middle(...c.line), "Midpoint");
    if (c.arc) add(c.arc[1], "Arc midpoint");
  }
  return [...found.values()];
}

// ---- The preview: Y is up in the sketch, down in the SVG.
const svg = $("preview");
const samePoint = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3;
const dot = (at, r, cls) => `<circle class="${cls}" cx="${at[0]}" cy="${-at[1]}" r="${r}"/>`;
let near = null, unit = 1; // unit: mm per pixel
let zoom = 1, view = [0, 0], shown = ""; // view: the SVG point in the middle
function draw() {
  const { columns, rows, series } = read(), W = columns * series, H = rows * series;
  const loops = profileLoops();
  candidates = referencePoints(loops);
  reference = candidates.find((c) => samePoint(c.at, reference.at) && (c.label === reference.label || !reference.label)) ?? candidates[0];
  near = null;
  const box = svg.getBoundingClientRect();
  if (!box.width) return;
  if (shown !== `${W}x${H}`) { shown = `${W}x${H}`; zoom = 1; view = [0, 0]; }
  unit = Math.max(W / (box.width - 16), H / (box.height - 16)) / zoom;
  const w = box.width * unit, h = box.height * unit;
  svg.setAttribute("viewBox", `${view[0] - w / 2} ${view[1] - h / 2} ${w} ${h}`);
  const d = loops.map(([first, ...rest]) => {
    if (first.circle) {
      const [x, y, r] = first.circle;
      return `M${x - r} ${-y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
    }
    const pts = [first, ...rest].flatMap((c) => c.line ? [c.line[0]] : [c.arc[0], c.arc[1]]);
    return "M" + pts.map(([x, y]) => `${x} ${-y}`).join("L") + "Z";
  }).join("");
  svg.innerHTML = `<path class="profile" fill-rule="evenodd" d="${d}"/>`
    + candidates.map((c) => dot(c.at, 1.8 * unit, "dot")).join("") + `<g id="marks"></g>`;
  marks();
}
function marks() {
  $("marks").innerHTML = dot(reference.at, 4 * unit, "chosen") + (near ? dot(near.at, 6 * unit, "near") : "");
  const c = near ?? reference, [x, y] = c.at.map((v) => Math.round(v * 1000) / 1000);
  $("refHint").textContent = `${near ? "Click to use" : "Reference point"}: ${c.label} (${x}, ${y}) mm${near ? "" : ". Click another to change it; scroll to zoom."}`;
}
const under = (e) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
function nearest(e) {
  const p = under(e);
  let best = null, bestD = 14 * unit;
  for (const c of candidates) {
    const dist = Math.hypot(c.at[0] - p.x, -c.at[1] - p.y);
    if (dist < bestD) { best = c; bestD = dist; }
  }
  return best;
}
svg.addEventListener("pointermove", (e) => { near = nearest(e); marks(); });
svg.addEventListener("wheel", (e) => {
  e.preventDefault();
  const p = under(e), before = zoom;
  zoom = Math.min(Math.max(zoom * Math.exp(-e.deltaY / 400), 1), 16);
  // What's under the pointer stays there; all the way out, the profile is centered again.
  view = zoom === 1 ? [0, 0] : [p.x + (view[0] - p.x) * before / zoom, p.y + (view[1] - p.y) * before / zoom];
  draw();
}, { passive: false });
svg.addEventListener("pointerleave", () => { near = null; marks(); });
svg.addEventListener("click", (e) => { const at = nearest(e); near = null; if (at) { reference = at; changed(); } else marks(); });

// ---- What's picked in PhysCAD: sketch points to place at, or a face or plane to sketch on.
const pickedPoints = () => picks.filter((p) => p.type === "point" && p.sketch === picks.find((q) => q.type === "point").sketch);
const pickedPlane = () => {
  const p = picks.find((q) => q.type === "face" || q.type === "plane");
  return p && (p.type === "plane" ? p.plane : { body: p.body, face: p.face });
};
const pickedSketch = () => picks.find((p) => p.sketch)?.sketch;

// What a body can be jointed to. Faces picked with points or edges only say which way is out.
const isPlace = (p) => ["point", "vertex", "edge"].includes(p.type);
const isSurface = (p) => p.type === "face" || (p.type === "plane" && /^(XY|XZ|YZ)$/.test(p.plane));
const pickedPlaces = () => picks.some(isPlace) ? picks.filter(isPlace) : picks.filter(isSurface);
const onPicked = () => !feature && !sketching() && $("on").value === "picked";
function bodyHint() {
  if (feature) return "The reference point stays where it is; the extrusion moves around it.";
  if (!onPicked()) return "The reference point goes on the origin, the length along +Z.";
  const n = pickedPlaces().length;
  if (!n) return "Pick a face, edge, hole rim, sketch point or origin plane (Ctrl-click for more than one). For a corner, pick an edge that ends there.";
  return `${n} picked: ${n > 1 ? "one extrusion is jointed to each" : "the extrusion is jointed there"} by its reference point.`
    + (picks.some((p) => p.type === "vertex" || p.type === "edge") && !picks.some(isSurface) ? " Pick a face beside it too to choose which way is out." : "");
}

function layout() {
  const sketch = sketching(), existing = $("target").value === "existing";
  $("outputRow").hidden = !!feature;
  $("lengthRow").hidden = sketch;
  $("sketchOptions").hidden = !sketch;
  $("bodyOptions").hidden = sketch;
  $("onRow").hidden = !!feature;
  $("edgeRow").hidden = !onPicked() || !picks.some((p) => p.type === "edge");
  $("directionRow").hidden = $("turnRow").hidden = !onPicked();
  $("bodyHint").textContent = bodyHint();
  $("planeRow").hidden = existing;
  $("blank").hidden = !sketch || existing;
  const points = pickedPoints().length;
  $("openSketch").hidden = !(sketch && existing && !points && pickedSketch());
  make.textContent = feature ? "Update" : !sketch ? "Create" : existing ? "Insert" : "Create sketch";
  make.disabled = onPicked() ? !pickedPlaces().length : sketch && (existing ? !points : $("plane").value === "pick" && !pickedPlane());
  $("blank").disabled = make.disabled;
  $("placeHint").textContent = existing
    ? points ? `${points} sketch point${points > 1 ? "s" : ""} picked: one profile goes on each.`
      : "In an open sketch, pick the points to place the profile on (Ctrl-click for more than one)."
    : $("plane").value === "pick"
      ? pickedPlane() ? "Sketches on the picked face or plane, at the sketch's origin." : "Pick a flat face or a plane."
      : "The reference point goes on the sketch's origin. To place it on points of your own, start with a blank sketch.";
  draw();
}
const picked = (list) => { picks = list ?? []; if (!feature) layout(); };
physcad.events.on("selectionChanged", (e) => picked(e.picks));

async function insert(blank) {
  const existing = !blank && $("target").value === "existing";
  await physcad.commands.run("extrusionSketch", {
    ...read(),
    curves: blank ? [] : profileLoops().flat(),
    reference: reference.at,
    ...(existing
      ? { sketch: pickedPoints()[0].sketch, points: pickedPoints().map((p) => p.ref) }
      : { plane: $("plane").value === "pick" ? pickedPlane() : $("plane").value }),
  });
  picks = []; // so a second click doesn't put another profile on the same points
  if (blank) $("target").value = "existing";
}
async function busy(work) {
  make.disabled = $("blank").disabled = true;
  try { await work(); }
  catch (e) { await fail(e); }
  finally { make.disabled = $("blank").disabled = false; layout(); }
}

async function changed() {
  layout();
  if (!feature || make.disabled) return;
  try { await run({ id: feature.id, preview: true }); } catch (e) { await fail(e); }
}
$("series").addEventListener("change", () => { $("bore").value = DEFAULT_BORE[$("series").value]; changed(); });
for (const f of FIELDS) if (f !== "series") $(f).addEventListener("change", changed);
const CHOICES = ["output", "target", "plane", "on", "edgePoint", "direction", "turn"];
for (const f of CHOICES) {
  $(f).addEventListener("change", () => { layout(); physcad.storage.set(f, $(f).value); });
}
make.addEventListener("click", () => busy(async () => {
  if (sketching()) return insert(false);
  await run(feature ? { id: feature.id }
    : onPicked() ? { picks: picks.filter((p) => isPlace(p) || isSurface(p)), edgePoint: $("edgePoint").value, direction: $("direction").value, turn: $("turn").value } : {});
  if (onPicked()) picks = []; // so a second click doesn't put another in the same place
  if (feature) await physcad.panel.close();
}));
$("blank").addEventListener("click", () => busy(() => insert(true)));
$("openSketch").addEventListener("click", () => physcad.commands.run("sketch.edit", { id: pickedSketch() }).catch(fail));

(async () => {
  if (feature) {
    show(feature.params);
    if (feature.params.reference) reference = { at: feature.params.reference };
  }
  else {
    show({ ...(await physcad.storage.get("last")), along: "start" }); // the reference point starts afresh
    for (const f of CHOICES) $(f).value = (await physcad.storage.get(f)) ?? $(f).value;
    picks = (await physcad.model.selection()).selection ?? [];
  }
  layout();
})().catch(fail);
new ResizeObserver(() => requestAnimationFrame(draw)).observe(svg);
