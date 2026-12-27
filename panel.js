// The panel: its own sandboxed page, styled like PhysCAD (<pc-number>'s .value is always mm).
// It makes a body or a sketch or, once an extrusion is selected (or opened from its timeline tile), changes that one.
// build.js is loaded before this, so a sketch gets exactly the outline a body would.
/// <reference path="./physcad-plugin.d.ts" />
const $ = (id) => /** @type {any} */ (document.getElementById(id));
const FIELDS = ["profile", "series", "columns", "rows", "length", "bore", "along"];
const DEFAULT_BORE = { 20: 4.2, 30: 6.8, 40: 6.8 };
const make = $("make");
let feature = null; // the extrusion being changed, as features.get gives it; null: making new ones
let making = false; // a new one is being set up: clicking an extrusion places it there, instead of changing that extrusion

let reference = { at: [0, 0], label: "Center" }; // the profile's point that is placed
// How each thing picked is oriented (key -> { direction, turn, along, reference }), and how new ones start.
const orients = new Map();
const starts = {
  line: { direction: "flat", turn: 0, along: "start", reference },
  other: { direction: "out", turn: 0, along: "start", reference },
};
let candidates = [];
let picks = []; // what is selected in PhysCAD now

const show = (params) => { for (const f of FIELDS) if (params?.[f] != null) $(f).value = params[f]; };
// ---- Which profile: the T-slot and V-slot extrusions, which have choices of their own, or a section (main.js
// says what one is) picked from the lists: a standard, a type and a size, then one section of that size. The panel
// starts without one, and hides what depends on it until it's chosen.
const EXTRUSION = "Aluminum extrusion";
const LEVELS = [0, 1, 2].map((i) => $(`group${i}`));
let sections = []; // every profile that can be picked, as { id, name, group }
let section = null; // the one in use, whole; null: an extrusion
let loading = Promise.resolve();
const unlisted = new Map(); // id -> those in use that this computer's lists don't have
const chosen = () => !!section || LEVELS[0].value === EXTRUSION;

/** Fills a list. Until something in it is chosen it asks for that, unless `only` and there's a single thing to choose. */
function fill(select, values, value, prompt, only = true) {
  select.replaceChildren(...values.map(([v, text]) => new Option(text, v)));
  if (values.some(([v]) => v === value)) select.value = value;
  else if (values.length > 1 || !only) {
    const ask = new Option(prompt, "", true, true);
    ask.disabled = true;
    select.prepend(ask);
  }
  select.closest("pc-row").hidden = !values.length;
}
/** Fills the lists to match a profile, or what is chosen in them (from the top down to the one just changed). */
function showSections(group = LEVELS.map((s) => s.value), id = $("section").value) {
  let within = sections;
  LEVELS.forEach((select, i) => {
    const names = [...new Set(within.map((s) => s.group[i]).filter(Boolean))];
    if (!i) names.unshift(EXTRUSION);
    fill(select, names.map((n) => [n, n]), group[i], ["Choose a profile", "Choose a type", "Choose a size"][i], i > 0);
    within = within.filter((s) => s.group[i] === (select.value || undefined));
  });
  fill($("section"), within.map((s) => [s.id, s.name]), id, "Choose a section");
}
async function useSection(id) {
  if (!id) section = null;
  else if (section?.id !== id) {
    const found = unlisted.get(id) ?? await physcad.commands.run("frameProfile", { id });
    if ($("section").value !== id) return; // another was picked meanwhile
    section = found;
  }
  await changed();
}
for (const select of [...LEVELS, $("section")]) {
  select.addEventListener("change", () => { making ||= !feature; showSections(); loading = useSection($("section").value).catch(fail); });
}

const read = () => (section ? { section, length: $("length").value, along: $("along").value, reference: reference.at } : {
  profile: $("profile").value,
  series: String($("series").value),
  columns: Math.round($("columns").value),
  rows: Math.round($("rows").value),
  length: $("length").value,
  bore: $("bore").value,
  along: $("along").value,
  reference: reference.at,
});
const run = (extra, opts) => physcad.commands.run("aluminumExtrusionGenerator", { ...read(), ...extra }, opts);
const sketching = () => !feature && $("output").value === "sketch";
const fail = (e) => physcad.ui.toast(e.message, "error");

// ---- The profile as 2D loops, and the points on it that can be the reference point.
const curveApi = {
  line: (a, b) => ({ line: [a, b] }),
  arc: (a, m, b) => ({ arc: [a, m, b] }),
  polygon: (p) => p.map((a, i) => ({ line: [a, p[(i + 1) % p.length]] })),
};
function profileLoops() {
  if (section) return section.loops;
  const { solid } = build({ ...read(), length: 1, reference: [0, 0], along: "start" }, curveApi).bodies[0];
  return (solid.op === "cut" ? solid.solids : [solid]).map((s) =>
    s.op === "cylinder" ? [{ circle: [s.move[0], s.move[1], s.r] }] : s.profile);
}
// An arc as points along it, its end left out: the next curve starts there. They include its furthest points each way.
function arcPoints([a, m, b]) {
  const [mx, my, bx, by] = [m[0] - a[0], m[1] - a[1], b[0] - a[0], b[1] - a[1]];
  const d = 2 * (mx * by - my * bx), mm = mx * mx + my * my, bb = bx * bx + by * by;
  if (Math.abs(d) < 1e-9) return [a];
  const x = (by * mm - my * bb) / d, y = (mx * bb - bx * mm) / d, r = Math.hypot(x, y), full = 2 * Math.PI;
  const angle = (p) => Math.atan2(p[1] - a[1] - y, p[0] - a[0] - x), from = angle(a);
  const ccw = (p) => ((angle(p) - from) % full + full) % full;
  const sweep = ccw(m) < ccw(b) ? ccw(b) : ccw(b) - full, end = from + sweep, steps = Math.ceil(Math.abs(sweep) / 0.1);
  const angles = Array.from({ length: steps - 1 }, (_, i) => from + sweep * (i + 1) / steps);
  for (let k = Math.ceil(Math.min(from, end) / (full / 4)); k * full / 4 < Math.max(from, end); k++) angles.push(k * full / 4);
  angles.sort((p, q) => (p - q) * Math.sign(sweep));
  return [a, ...angles.map((t) => [a[0] + x + r * Math.cos(t), a[1] + y + r * Math.sin(t)])];
}
const pointsAlong = (loop) => loop.flatMap((c) => c.line ? [c.line[0]] : arcPoints(c.arc));
// The box a loop just fits in: [[least x, greatest x], [least y, greatest y]].
function boxAround(loop) {
  const [x, y, r] = loop[0].circle ?? [], pts = r ? [[x - r, y - r], [x + r, y + r]] : pointsAlong(loop);
  return [0, 1].map((k) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))]);
}
const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
function referencePoints(loops) {
  const found = new Map();
  const add = (at, label) => {
    const key = at.map((v) => Math.round(v * 1e4)).join();
    if (!found.has(key)) found.set(key, { at, label });
  };
  const box = boxAround(loops[0]), [[x0, x1], [y0, y1]] = box;
  add(box.map(([min, max]) => (min + max) / 2), "Center");
  if (section) {
    for (const { at, label } of section.points ?? []) add(at, label);
    add([0, 0], "Origin");
    // Rounded corners and round profiles have no point of their own at these.
    for (const x of [x0, x1]) add([x, (y0 + y1) / 2], "Side");
    for (const y of [y0, y1]) add([(x0 + x1) / 2, y], "Side");
    for (const x of [x0, x1]) for (const y of [y0, y1]) add([x, y], "Outer corner");
  }
  for (const [first] of loops) if (first.circle) add(first.circle.slice(0, 2), "Hole center");
  // The middle of each channel's opening, level with the outer face: in the gap, so not on the outline.
  const { columns = 0, rows = 0, series } = read(), W = columns * series, H = rows * series;
  for (let c = 0; c < columns; c++) for (const y of [-H / 2, H / 2]) add([(c + 0.5) * series - W / 2, y], "Channel center");
  for (let r = 0; r < rows; r++) for (const x of [-W / 2, W / 2]) add([x, (r + 0.5) * series - H / 2], "Channel center");
  if (!section) for (const loop of loops.slice(1)) {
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
let middleOf = [0, 0]; // the profile's own middle, in the SVG
function draw() {
  if (!chosen()) return;
  const loops = profileLoops(), [[x0, x1], [y0, y1]] = boxAround(loops[0]), W = x1 - x0, H = y1 - y0;
  middleOf = [(x0 + x1) / 2, -(y0 + y1) / 2];
  candidates = referencePoints(loops);
  // A point that isn't on the profile any more goes back to its center, for each thing picked too.
  const onProfile = (r) => candidates.find((c) => samePoint(c.at, r.at) && (c.label === r.label || !r.label)) ?? candidates[0];
  reference = onProfile(reference);
  for (const o of [...orients.values(), ...Object.values(starts)]) o.reference = onProfile(o.reference);
  near = null;
  const box = svg.getBoundingClientRect();
  if (!box.width) return;
  const size = `${W}x${H} ${middleOf}`;
  if (shown !== size) { shown = size; zoom = 1; view = middleOf; }
  unit = Math.max(W / (box.width - 16), H / (box.height - 16)) / zoom;
  const w = box.width * unit, h = box.height * unit;
  svg.setAttribute("viewBox", `${view[0] - w / 2} ${view[1] - h / 2} ${w} ${h}`);
  const d = loops.map(([first, ...rest]) => {
    if (first.circle) {
      const [x, y, r] = first.circle;
      return `M${x - r} ${-y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
    }
    return "M" + pointsAlong([first, ...rest]).map(([x, y]) => `${x} ${-y}`).join("L") + "Z";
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
  view = zoom === 1 ? middleOf : [p.x + (view[0] - p.x) * before / zoom, p.y + (view[1] - p.y) * before / zoom];
  draw();
}, { passive: false });
svg.addEventListener("pointerleave", () => { near = null; marks(); });
svg.addEventListener("click", (e) => { const at = nearest(e); near = null; if (at) { reference = at; keepOrient(); changed(); } else marks(); });

// ---- What's picked in PhysCAD: sketch points to place at, or a face or plane to sketch on.
const pickedPoints = () => picks.filter((p) => p.type === "point" && p.sketch === picks.find((q) => q.type === "point").sketch);
const pickedPlane = () => {
  const p = picks.find((q) => q.type === "face" || q.type === "plane");
  return p && (p.type === "plane" ? p.plane : { body: p.body, face: p.face });
};
const pickedSketch = () => picks.find((p) => p.sketch)?.sketch;

// What a body can be jointed to. Faces picked with points or edges only say which way is out.
const isPlace = (p) => ["point", "vertex", "edge", "entity"].includes(p.type);
const isSurface = (p) => p.type === "face" || (p.type === "plane" && /^(XY|XZ|YZ)$/.test(p.plane));
const pickedPlaces = () => geometry.some(isPlace) ? geometry.filter(isPlace) : geometry;
const onPicked = () => !!feature || (!sketching() && $("on").value === "picked");

// ---- The Geometry list: what a body is placed on. As in PhysCAD's CAM jobs, each thing clicked is added
// while picking is on (+), and leaves by its x or Clear.
let geometry = [], home = null; // home: the document it was picked in
let picking = true, listed = true;
let active = null; // the key of the one whose orientation shows
const names = new Map(); // key -> { kind, text, straight }
const keyOf = (p) => JSON.stringify([p.type, p.sketch, p.id, p.ref?.e, p.ref?.p, p.body, p.face, p.edge, p.plane, p.type === "vertex" && p.at]);
const lengthText = (mm) => {
  const u = physcad.units(), v = mm / { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 }[u];
  return `${Number(v.toFixed(u === "mm" ? 2 : 4))} ${u}`;
};
const KINDS = { line: "Line", arc: "Arc", circle: "Circle" };

// What a pick is called in the list; null: a curve that can't be used.
async function describe(p) {
  if (p.type === "plane") return { kind: "plane", text: `${p.plane} plane` };
  if (p.sketch) {
    const s = await physcad.commands.run("sketch.get", { sketch: p.sketch });
    if (p.type === "point") return { kind: "sketch point", text: `Point \u00b7 ${s.name}` };
    const e = s.entities.find((x) => x.id === p.id);
    if (!KINDS[e?.kind]) return null;
    const size = e.kind === "line" ? ` ${lengthText(Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]))}` : e.kind === "circle" ? ` \u00d8${lengthText(2 * e.r)}` : "";
    return { kind: e.kind, straight: e.kind === "line", text: `${KINDS[e.kind]}${size} \u00b7 ${s.name}` };
  }
  if (!p.body) return { kind: "corner", text: "Point" };
  const body = await physcad.commands.run("inspect.body", { body: p.body }), on = ` \u00b7 ${body.name}`;
  if (p.type === "vertex") return { kind: "corner", text: `Corner${on}` };
  if (p.type === "face") return { kind: "face", text: `Face${on}` };
  const e = body.edges.find((x) => x.key === p.edge), rim = e?.curve === "circle" && !e.endpoints;
  return { kind: "edge", straight: e?.curve === "line", text: `${rim ? `Rim \u00d8${lengthText(e.length / Math.PI)}` : `Edge${e ? ` ${lengthText(e.length)}` : ""}`}${on}` };
}
// Taken off the list but still selected in PhysCAD (a plugin needs the "view" permission to deselect):
// Ctrl-clicking something else mustn't bring them back. Clicking one by itself does.
let dropped = new Set();

// What was selected in a document before switching to it wasn't picked for this: it's left alone until the
// selection changes, or + is pressed.
let already = null;
const pickSet = (list) => list.map(keyOf).sort().join();
// The list is for one document: in another it starts empty. True when it was switched while the panel was open.
async function follow() {
  const doc = (await physcad.document.current())?.id;
  if (!doc || doc === home) return false;
  const switched = home !== null;
  home = doc;
  if (feature) leave();
  geometry = [];
  names.clear();
  orients.clear();
  activate();
  draftId = "?"; // a preview may have been left here
  return switched;
}
// PhysCAD has no event for switching documents, and the selection needn't change with it. Nor for changes to the
// model, which put the draft back as it was first added: it's shown again then, once no tool is in use.
let tool = null;
physcad.events.on("toolChanged", (e) => { tool = e.tool; pickLines(); });

// Lines of a closed shape can only be picked with PhysCAD's filter set to lines: pickLines in main.js does that where it's
// needed. PhysCAD doesn't say when a sketch is shown, hidden or closed, so it's asked again every second while picking.
let lines = false, asking = null, again = false;
function pickLines() {
  again = true;
  return asking ??= (async () => {
    await null; // or, with nothing to do, it would be over before `asking` is set
    try {
      while (again) {
        again = false;
        const on = onPicked() && picking && !tool && await physcad.ui.workspace() === "model";
        const was = lines;
        if (on || lines) ({ lines } = await physcad.commands.run("pickLines", { on }));
        if (lines !== was) $("bodyHint").textContent = bodyHint();
      }
    } catch { /* no document is open, say: tried again */ }
    finally { asking = null; }
  })();
}
setInterval(() => { if (onPicked() && picking) pickLines(); }, 1000);
physcad.events.on("workspaceChanged", pickLines);
setInterval(async () => {
  const doc = (await physcad.document.current().catch(() => null))?.id;
  if (doc && home && doc !== home) return addPicked();
  if (feature) return checkEdited();
  const before = model;
  if (!before || tool || previewing || working) return;
  const now = await modelNow().catch(() => null);
  if (!now || now === before || model !== before || tool || previewing || working) return;
  if (now.includes('"draft":true')) preview(true);
  else { draftId = showing = model = null; layout(); } // undone or deleted: it stays away until the next change here
}, 500);

// A picked sketch line is what the extrusion runs along, at the line's length. *Length from* goes back to what it was
// once no line is left, unless it's been changed by hand meanwhile.
const isLine = (p) => p.type === "entity" && isStraight(p);
let before = null;
function followLines() {
  if (feature) return;
  const lines = geometry.some(isLine);
  if (lines && before === null) {
    before = $("lengthFrom").value;
    $("lengthFrom").value = "picked";
  } else if (!lines && before !== null) {
    if (before) $("lengthFrom").value = before;
    before = null;
  }
  if (!lines) Object.assign(starts.line, { direction: "flat", turn: 0 }); // turned, it would run across the line
}

// ---- Each thing picked has an orientation of its own. The controls under Orientation show that of the active one, and
// change only that. A new one starts as the last one of its sort was left: a sketch line, or anything else.
const activePick = () => geometry.find((p) => keyOf(p) === active);
const orientNow = () => ({ direction: $("direction").value, turn: $("turn").value, along: $("along").value, reference });
function showOrient(o) {
  for (const f of ["direction", "turn", "along"]) $(f).value = o[f];
  reference = o.reference;
}
/** Makes one of the list the active one; without one that can be, the last, or what the next pick starts with. */
function activate(key) {
  const places = onPicked() ? pickedPlaces() : [], p = places.find((q) => keyOf(q) === key) ?? places.at(-1);
  active = p ? keyOf(p) : null;
  if (onPicked() && (p || !feature)) showOrient(p ? orients.get(active) : starts.other);
}
/** Keeps what the controls say, for what they're showing. */
function keepOrient() {
  if (!onPicked()) return;
  const p = activePick(), now = orientNow();
  if (p) orients.set(active, now);
  if (feature) return;
  else Object.assign(starts.line, { along: now.along, reference });
  starts[p && isLine(p) ? "line" : "other"] = { ...now };
}
$("toAll").addEventListener("click", () => {
  for (const p of pickedPlaces()) orients.set(keyOf(p), orientNow());
  layout();
  preview();
});
/** What an item is called: its place in the list tells apart lines of the same length. */
const nameOf = (p) => feature ? names.get(keyOf(p)).text : `${pickedPlaces().indexOf(p) + 1}. ${names.get(keyOf(p)).text}`;
function subject() {
  if (feature) return feature.name;
  if (sketching()) return "";
  if (!onPicked()) return `Origin \u00b7 ${$("bodyPlane").value} plane`;
  const p = activePick();
  return p ? nameOf(p) : "The next thing picked";
}
/** Selects a listed item in the model too, to show which one it is. */
function choose(p) {
  activate(keyOf(p));
  layout();
  // A PhysCAD tool in use would take it as a pick of its own.
  if (!tool) physcad.commands.run("selection.set", { items: [p] }, { docId: home }).catch(fail);
}

// ---- Changing an extrusion. What it's placed on is then the one thing in the Geometry list: clicking something else in the model
// puts it there instead, and clicking another extrusion changes that one, unless + is on.
let creating = null; // the choices for new ones, put back after
let kept = ""; // its placement as it is in the model, to tell whether it was changed
const settings = new Set(); // its settings as read, and those of every preview since: features.get gives those while one shows
let anything = false; // whether + is on: other extrusions can be picked to place this one on
const placeKey = () => JSON.stringify([geometry.map((p) => [keyOf(p), { ...orients.get(keyOf(p)), reference: null }]), $("lengthFrom").value]);
const moved = () => geometry.length > 0 && placeKey() !== kept;
/** The extrusion that something selected belongs to, if it's one of this plugin's. */
async function frameOf(p) {
  const id = p.type === "feature" ? p.id : p.body?.split(/[:.]/)[0];
  return id && !isDraft(p) && (await physcad.features.list()).some((f) => f.id === id && !f.params.draft) ? id : null;
}
async function editFrame(id) {
  await previewing;
  if (feature) await physcad.features.endPreview();
  else {
    if (draftId) await endPreview();
    creating = { fields: Object.fromEntries(FIELDS.map((f) => [f, $(f).value])), lengthFrom: $("lengthFrom").value, group: LEVELS.map((s) => s.value), section, reference };
  }
  const info = await physcad.features.get(id), { params } = info;
  const placed = await physcad.commands.run("framePlacement", { id }), found = [];
  for (const p of placed?.picks ?? []) {
    const name = await describe(p).catch(() => null); // it may be gone from the model
    if (name) found.push([p, name]);
  }
  feature = info;
  settings.clear();
  settings.add(JSON.stringify(params));
  anything = false;
  useParams(params);
  geometry = []; names.clear(); orients.clear();
  if (found.length === placed?.picks.length) for (const [p, name] of found) {
    geometry.push(p);
    names.set(keyOf(p), name);
    orients.set(keyOf(p), { direction: placed.direction, turn: placed.turn, along: $("along").value, reference });
  }
  $("lengthFrom").value = placed?.matchLength ? "picked" : "set";
  activate();
  draw(); // puts the reference point on the profile
  kept = placeKey();
  previewed = JSON.stringify([read(), changes()]);
  unseen = 0;
  layout();
}
/** Shows a profile's settings in the controls. */
function useParams(params) {
  section = params.section ?? null;
  // One that isn't in the lists on this computer can still be kept.
  if (section && !sections.some((s) => s.id === section.id)) { sections.push(section); unlisted.set(section.id, section); }
  showSections(section?.group ?? [EXTRUSION], section?.id);
  show(params);
  reference = { at: params.reference ?? [0, 0] };
}
/** Back to making new ones. */
function leave() {
  feature = null;
  geometry = []; names.clear(); orients.clear();
  active = null;
  ({ section, reference } = creating);
  showSections(creating.group, section?.id);
  show(creating.fields);
  $("lengthFrom").value = creating.lengthFrom;
  before = null;
  activate();
}
// It may be deleted meanwhile, or changed by Undo.
async function checkEdited() {
  const { id } = feature, busyNow = () => working || previewing || feature?.id !== id;
  if (busyNow()) return;
  const now = await physcad.features.get(id).catch(() => null);
  if (busyNow() || (now && settings.has(JSON.stringify(now.params)))) return;
  adding = adding.then(async () => {
    if (busyNow()) return;
    if (now) await editFrame(id);
    else { await physcad.features.endPreview(); leave(); layout(); }
  }).catch(fail);
}
$("fresh").addEventListener("click", () => {
  adding = adding.then(async () => {
    await previewing;
    await physcad.features.endPreview();
    leave();
    making = held = true;
    already = null;
    layout();
  }).catch(fail);
  addPicked(); // what was clicked on the extrusion is where the new one goes
});
let updating = false; // whether another is wanted once the preview in hand is shown
let previewed = ""; // what shows in the model: to begin with, the extrusion as it is
const changes = () => ({ id: feature.id, ...(moved() ? placing() : {}) });
function previewEdit() {
  if (working || make.disabled) return;
  updating = true;
  previewing ??= (async () => {
    await null; // or it would be over before `previewing` is set
    try {
      while (updating && feature) {
        updating = false;
        const args = changes(), key = JSON.stringify([read(), args]);
        if (key === previewed) continue;
        const { shown, unseen: hidden } = await run({ ...args, preview: true }, { docId: home });
        settings.add(JSON.stringify(shown));
        unseen = hidden ? 1 : 0;
        previewed = key;
      }
    } catch (e) { await fail(e); }
    finally { previewing = null; layout(); }
  })();
}
// Something was clicked while an extrusion is being changed: put it there. A face beside a chosen edge or corner says which way is out.
async function replace(p) {
  if (p.body?.split(/[:.]/)[0] === feature.id || !(isPlace(p) || isSurface(p)) || geometry.some((q) => keyOf(q) === keyOf(p))) return;
  const name = await describe(p);
  if (!name) return physcad.ui.toast("Of a sketch's curves, only lines, arcs and circles can be picked", "warning");
  const beside = p.type === "face" && geometry.find((q) => ["edge", "vertex"].includes(q.type) && q.body === p.body);
  const last = activePick(), line = p.type === "entity" && !!name.straight;
  geometry = beside ? [beside, p] : [p];
  names.set(keyOf(p), name);
  // Along a line it starts flat, at the line's length; off one, it stands out of what it's on.
  const start = line ? { direction: "flat", turn: 0 } : last && !isLine(last) ? {} : { direction: "out", turn: 0 };
  if (!beside) orients.set(keyOf(p), { ...orientNow(), ...start });
  if (line) $("lengthFrom").value = "picked";
  else if (last && isLine(last)) $("lengthFrom").value = "set";
  anything = false;
  activate(keyOf(beside || p));
}

let adding = Promise.resolve(); // one at a time, in the order picked
function addPicked() {
  adding = adding.then(async () => {
    if (await follow()) {
      already = pickSet((await physcad.model.selection()).selection ?? []);
      held = true;
    }
    if (already !== null && pickSet(picks) === already) return;
    const frame = picks.length === 1 && !(feature ? anything : making || geometry.length) && await frameOf(picks[0]);
    if (frame) { already = null; if (frame !== feature?.id) await editFrame(frame); return; }
    if (!onPicked() || !(picking || feature)) return;
    already = null;
    if (feature) { for (const p of picks) await replace(p); return; }
    const now = picks.filter((p) => (isPlace(p) || isSurface(p)) && !isDraft(p));
    dropped = new Set(picks.length > 1 ? now.map(keyOf).filter((key) => dropped.has(key)) : []);
    const have = new Set([...geometry.map(keyOf), ...dropped]), fresh = now.filter((p) => !have.has(keyOf(p)));
    let refused = false, chosen = picks.length === 1 && have.has(keyOf(picks[0])) ? keyOf(picks[0]) : active;
    for (const p of fresh) {
      const name = await describe(p);
      if (!name) { refused = true; continue; }
      names.set(keyOf(p), name);
      geometry.push(p);
      orients.set(keyOf(p), { ...starts[isLine(p) ? "line" : "other"] });
      chosen = keyOf(p);
    }
    activate(chosen);
    if (refused) await physcad.ui.toast("Of a sketch's curves, only lines, arcs and circles can be picked", "warning");
  }).catch(fail).then(() => { followLines(); layout(); preview(); });
}
function remove(gone) {
  geometry = geometry.filter((p) => !gone.includes(p));
  for (const p of gone) { dropped.add(keyOf(p)); orients.delete(keyOf(p)); }
  followLines();
  activate(active);
  layout();
  preview();
}

// ---- The preview in the model: a draft of what Create would make, kept up with the list and the choices.
let model = null; // the timeline as it was when the draft was shown
const modelNow = async () => {
  const { timeline } = await physcad.commands.run("document.get", {}, { docId: home });
  return JSON.stringify(timeline.map(({ state, message, bodies, ...rest }) => rest));
};
let draftId = null, showing = null, stale = false, previewing = null, unseen = 0, working = false;
const isDraft = (p) => !!draftId && !!p.body && (p.body === draftId || p.body.startsWith(`${draftId}:`) || p.body.startsWith(`${draftId}.`));
const placing = () => ({
  picks: geometry.map((p) => { const o = orients.get(keyOf(p)); return { ...p, orient: { ...o, reference: o.reference.at } }; }),
  matchLength: $("lengthFrom").value === "picked",
});
// On the origin a body stands on the plane chosen, running out of it.
const onOrigin = () => ({ picks: [{ type: "plane", plane: $("bodyPlane").value }], direction: "out" });
// Where nothing has to be picked, there's no preview right on top of what was just made, nor in a document
// just switched to, until something is changed.
let held = false;
// Changes when a face or a construction plane is moved. Getting the axes again takes Redo away, so that's only done then.
async function whereIs(plane) {
  if (plane.face) {
    const { faces } = await physcad.commands.run("inspect.body", { body: plane.body, edges: false }, { docId: home });
    const face = faces.find((f) => f.name === plane.face);
    return face && [face.normal, face.centroid];
  }
  const { timeline } = await physcad.commands.run("document.get", {}, { docId: home });
  return timeline.find((f) => f.id === plane);
}
let framed = {}; // the axes of a sketch on the plane picked last: { key, frame }
async function wanted() {
  if (!chosen()) return null;
  if (!sketching()) return onPicked() ? geometry.length ? placing() : null : held ? null : onOrigin();
  const left = already !== null && pickSet(picks) === already; // selected since before switching here
  if ($("target").value === "existing") {
    const points = left ? [] : pickedPoints();
    return points.length ? { sketch: points[0].sketch, points: points.map((p) => p.ref) } : null;
  }
  const picking = $("plane").value === "pick", plane = picking ? !left && pickedPlane() : $("plane").value;
  if (!plane || (held && !picking)) return null;
  const key = JSON.stringify([home, plane, picking && await whereIs(plane)]);
  if (framed.key !== key) framed = { key, frame: await physcad.commands.run("sketchFrame", { plane }, { docId: home }) };
  return framed.frame && { frame: framed.frame };
}
// Taking the draft away undoes what was picked since, which mustn't be taken for picking it again.
let ending = false;
async function endPreview() {
  ending = true;
  try { await physcad.commands.run("extrusionPreview", {}, { docId: home }); }
  finally { setTimeout(() => { ending = false; if (sketching()) preview(); }, 150); }
  draftId = showing = model = null;
  unseen = 0;
}
function preview(again = false) {
  if (feature) return previewEdit();
  if (working) return;
  if (again) showing = null;
  stale = true;
  // One at a time; what changed meanwhile is shown next, all at once.
  previewing ??= (async () => {
    let doc;
    await null; // or, with nothing to do, it would be over before `previewing` is set
    try {
      while (stale) {
        stale = false;
        doc = home;
        let place = await wanted();
        if (!place && !draftId) continue;
        // Undoing the draft would select again what was just deselected, and a sketch goes on what is selected.
        if (!place && sketching() && !held) place = { hide: true };
        if (!place) { await endPreview(); continue; }
        const args = { ...read(), ...place }, key = JSON.stringify(args);
        // Selecting something else changes nothing here, unless it's what is placed on that changed.
        if (key === showing && draftId && !onPicked() && !place.sketch) continue;
        const { id, missing } = await physcad.commands.run("extrusionPreview", args, { docId: home });
        showing = key;
        draftId = id;
        unseen = missing;
        model = id && await modelNow();
      }
    } catch (e) {
      // Refused because another document is in front now: the list is about to start again for that one.
      if ((await physcad.document.current().catch(() => null))?.id === doc) await fail(e);
    }
    finally { previewing = null; layout(); }
  })();
}
function showGeometry() {
  $("geometry").hidden = !onPicked();
  $("pick").setAttribute("aria-pressed", String(feature ? anything : picking));
  $("pick").title = feature ? "Pick on another extrusion: the next thing clicked is what this one is placed on" : "Pick geometry: click it in the model to add it";
  $("clear").hidden = !!feature;
  $("clear").disabled = $("count").disabled = !geometry.length;
  const counts = new Map();
  for (const p of geometry) { const { kind } = names.get(keyOf(p)); counts.set(kind, (counts.get(kind) ?? 0) + 1); }
  const [text, toggle] = $("count").children;
  text.textContent = [...counts].map(([kind, n]) => `${n} ${kind}${n > 1 ? "s" : ""}`).join(", ") || (feature ? "Not known: click what to place it on" : picking ? "Nothing picked" : "Picking is off: press + to pick");
  toggle.textContent = geometry.length ? listed ? " \u00b7 hide the list" : " \u00b7 show the list" : "";
  $("count").setAttribute("aria-expanded", String(listed));
  $("picked").hidden = !listed || !geometry.length;
  const places = pickedPlaces(), focused = [...$("picked").querySelectorAll("button")].indexOf(document.activeElement);
  $("picked").replaceChildren(...geometry.map((p) => {
    // A face picked with points or edges gets no extrusion of its own, so there's nothing to orient.
    const own = places.includes(p), row = document.createElement("li"), label = document.createElement(own ? "button" : "span"), x = document.createElement("button");
    label.textContent = own ? nameOf(p) : names.get(keyOf(p)).text;
    label.title = own ? `Set the orientation of ${label.textContent}` : `${label.textContent}: says which way is out`;
    if (own) {
      const on = keyOf(p) === active;
      label.className = "item";
      label.setAttribute("aria-pressed", String(on));
      row.classList.toggle("active", on);
      label.addEventListener("click", () => choose(p));
    }
    x.textContent = "\u00d7";
    x.title = "Remove";
    x.setAttribute("aria-label", `Remove ${label.textContent}`);
    x.addEventListener("click", () => remove([p]));
    x.hidden = !!feature; // it's always on something: another pick takes its place
    row.append(label, x);
    return row;
  }));
  $("picked").querySelectorAll("button")[focused]?.focus(); // the rows are made anew, so the keyboard would lose its place
}
$("pick").addEventListener("click", () => { if (feature) { anything = !anything; return layout(); } picking = !picking; already = null; layout(); pickLines(); if (picking) addPicked(); });
$("clear").addEventListener("click", () => remove(geometry));
$("count").addEventListener("click", () => { listed = !listed; layout(); });
const isStraight = (p) => !!names.get(keyOf(p)).straight;
const RUNS = { XY: "+Z", XZ: "\u2212Y", YZ: "+X" }; // out of each origin plane
function bodyHint() {
  if (feature) return (anything ? "Click what to place it on. Other extrusions can be clicked too."
    : "Click a sketch line, edge, face or origin plane to place it there instead. To place it on another extrusion, press + first.")
    + (unseen ? " The new place can't be previewed, but Update puts it there." : "");
  if (!onPicked()) return `The profile is on the ${$("bodyPlane").value} plane with its reference point on the origin, the length along ${RUNS[$("bodyPlane").value]}.`;
  const n = pickedPlaces().length;
  if (!n && lines) return "Click a line of a sketch or an edge of a body. The sketch doesn't have to be open. To pick a face or a plane, set PhysCAD's selection filter to all.";
  if (!n) return `${picking ? "Click" : "Press +, then click"} a face, edge, hole rim, sketch line or point, or origin plane. For a corner, set PhysCAD's selection filter to points.`;
  return `${n > 1 ? "One extrusion is placed on each by its reference point, in the active component. Click one in the list to set its orientation." : "The extrusion is placed there by its reference point, in the active component."}`
    + (unseen ? " What's picked on a curved face can't be previewed, but Create places it." : "")
    + ($("lengthFrom").value === "picked" && !pickedPlaces().every(isStraight) ? " Only straight edges and lines have a length to match; the rest use the Length above." : "")
    + (geometry.some((p) => p.type === "vertex" || p.type === "edge") && !geometry.some(isSurface) ? " Pick a face beside it too to choose which way is out." : "");
}
function orientHint() {
  if (feature && !geometry.length) return "The reference point stays where it is; the extrusion moves around it.";
  const p = onPicked() && activePick();
  return p && isStraight(p) && $("direction").value !== "flat" ? "Choose Flat to run it along the line or edge." : "";
}

function layout() {
  for (const row of document.querySelectorAll(".slotted")) row.hidden = !!section;
  const sketch = sketching(), existing = $("target").value === "existing";
  $("outputRow").hidden = !!feature;
  $("details").hidden = $("orientation").hidden = !chosen();
  // With every length taken from what's picked, there's none to set; lying along it, no end to choose either.
  const matched = onPicked() && $("lengthFrom").value === "picked" && geometry.length > 0 && pickedPlaces().every(isStraight);
  const p = onPicked() ? activePick() : null;
  const spans = !!p && $("lengthFrom").value === "picked" && isStraight(p) && $("direction").value === "flat";
  $("lengthRow").hidden = sketch || matched;
  $("lengthFromRow").hidden = !onPicked() || (!!feature && !geometry.length);
  $("alongRow").hidden = sketch || spans;
  $("sketchOptions").hidden = !sketch;
  $("placement").hidden = sketch || !!feature;
  $("bodyOptions").hidden = sketch;
  $("editing").hidden = !feature;
  $("editing").firstElementChild.textContent = feature ? `Editing ${feature.name}` : "";
  $("groupNameRow").hidden = $("group").value !== "new";
  $("bodyPlaneRow").hidden = !!feature || onPicked();
  showGeometry();
  $("directionRow").hidden = $("turnRow").hidden = !onPicked() || (!!feature && !geometry.length);
  $("bodyHint").textContent = bodyHint();
  $("orientHint").textContent = orientHint();
  $("subject").textContent = $("subject").title = subject();
  $("toAll").hidden = !onPicked() || pickedPlaces().length < 2;
  $("planeRow").hidden = existing;
  const points = pickedPoints().length;
  $("openSketch").hidden = !(sketch && existing && !points && pickedSketch());
  make.textContent = feature ? "Update" : !sketch ? "Create" : existing ? "Insert" : "Create sketch";
  make.disabled = !chosen() || (feature ? false : onPicked() ? !pickedPlaces().length : sketch && (existing ? !points : $("plane").value === "pick" && !pickedPlane()));
  $("placeHint").textContent = existing
    ? points ? `${points} sketch point${points > 1 ? "s" : ""} picked: one profile goes on each.`
      : "In an open sketch, pick the points to place the profile on (Ctrl-click for more than one)."
    : $("plane").value === "pick"
      ? pickedPlane() ? "Sketches on the picked face or plane, at the sketch's origin." : "Pick a flat face or a plane."
      : "The reference point goes on the sketch's origin. To place it on points of your own, draw them in a sketch and choose Existing sketch.";
  draw();
}
function picked(list) {
  const own = (list ?? []).filter((p) => !isDraft(p));
  if (list?.length && !own.length) return; // only the preview was clicked
  picks = own;
  framed = {}; // a face may have moved since
  layout();
  if (!ending) addPicked();
}
physcad.events.on("selectionChanged", (e) => picked(e.picks));

// ---- The frame group new bodies go in. The groups can change elsewhere, so they're read again when the pointer comes here.
$("group").addEventListener("change", () => { layout(); if ($("group").value === "new") $("groupName").focus(); });
async function showGroups(chosen = $("group").value) {
  if (feature) return;
  const { groups } = await physcad.commands.run("frameGroups", {});
  const values = [["", "None"], ["new", "New group"], ...groups.map((g) => [g.id, g.name])];
  if (JSON.stringify(values) === showGroups.last && chosen === $("group").value) return; // it may be open
  showGroups.last = JSON.stringify(values);
  $("group").replaceChildren(...values.map(([value, text]) => new Option(text, value)));
  $("group").value = values.some(([value]) => value === chosen) ? chosen : "";
  let n = groups.length + 1; // the name it gets without one
  while (groups.some((g) => g.name === `Frame group ${n}`)) n++;
  $("groupName").placeholder = `Frame group ${n}`;
  $("groupNameRow").hidden = $("group").value !== "new";
}
document.documentElement.addEventListener("pointerenter", () => showGroups().catch(() => {})); // nobody asked for this
/** Makes bodies, in the group chosen. The next ones go in the same group. */
async function create(place, opts) {
  const group = $("group").value, groupName = $("groupName").value.trim();
  const made = await run({ ...place, ...(group ? { group } : {}), ...(group === "new" && groupName ? { groupName } : {}) }, opts);
  if (group === "new" && !made.group) await physcad.ui.toast("A group needs at least two frames, so this one isn't in a group", "warning");
  if (made.group) $("groupName").value = "";
  await showGroups(made.group ?? group);
}

async function insert() {
  const existing = $("target").value === "existing";
  // Read before the preview goes: undoing it can change what is selected.
  const args = {
    ...read(),
    curves: profileLoops().flat(),
    channels: referencePoints(profileLoops()).filter((p) => p.label === "Channel center").map((p) => p.at),
    reference: reference.at,
    ...(existing
      ? { sketch: pickedPoints()[0].sketch, points: pickedPoints().map((p) => p.ref) }
      : { plane: $("plane").value === "pick" ? pickedPlane() : $("plane").value }),
  };
  if (draftId) await endPreview(); // a step of its own, as for a body
  await physcad.commands.run("extrusionSketch", args);
  picks = []; // so a second click doesn't put another profile on the same points
  held = true;
}
async function busy(work) {
  await previewing;
  working = true;
  make.disabled = true;
  try { await work(); }
  catch (e) { await fail(e); }
  finally { make.disabled = false; working = false; layout(); preview(); }
}

async function changed() {
  held = false;
  layout();
  preview();
}
$("series").addEventListener("change", () => { $("bore").value = DEFAULT_BORE[$("series").value]; changed(); });
for (const f of FIELDS) if (f !== "series") $(f).addEventListener("change", () => { if (f === "along") keepOrient(); changed(); });
// Those of the next pick are kept for next time, but not a line's: that always starts flat.
for (const f of ["direction", "turn"]) $(f).addEventListener("change", () => {
  keepOrient();
  layout();
  preview();
  physcad.storage.set(f, starts.other[f]);
});
const CHOICES = ["output", "target", "plane", "on", "bodyPlane", "lengthFrom"];
for (const f of CHOICES) {
  $(f).addEventListener("change", () => { held = false; if (before && f === "lengthFrom") before = ""; if (f === "on" && onPicked()) picking = true; if (f === "on" || f === "output") activate(active); layout(); pickLines(); if (f === "on" || f === "output") addPicked(); else preview(); if (!feature) physcad.storage.set(f, $(f).value); });
}
make.addEventListener("click", () => busy(async () => {
  await adding;
  await loading;
  if (sketching()) return insert();
  if (feature) return update();
  if (onPicked() && (await physcad.document.current()).id !== home) { addPicked(); throw new Error("The geometry was picked in another document: pick it again"); }
  // The draft goes first, in a step of its own: undoing the extrusions mustn't bring it back.
  if (draftId) await endPreview();
  if (onPicked()) await create(placing(), { docId: home }); // the picks are that document's
  // XY is how an extrusion is built, so needs no placing.
  else { await create($("bodyPlane").value === "XY" ? {} : onOrigin()); held = true; }
  if (onPicked()) { picks = []; remove(geometry); } // so a second click doesn't put another in the same place
  making = false; // clicking one just made changes it
}));
async function update() {
  const { id } = feature;
  await run(changes(), { docId: home });
  if (id === physcad.panel.feature?.id) await physcad.panel.close(); // opened from its tile, only for this
  else await editFrame(id);
}
$("openSketch").addEventListener("click", () => physcad.commands.run("sketch.edit", { id: pickedSketch() }).catch(fail));

(async () => {
  const last = await physcad.storage.get("last");
  sections = await physcad.commands.run("frameProfiles").catch((e) => { fail(e); return []; });
  // The profile last used can be picked again, listed on this computer or not; it isn't chosen already.
  if (last?.section) { useParams(last); section = null; }
  showSections([], "");
  reference = { at: [0, 0], label: "Center" };
  show({ ...last, along: "start" }); // the reference point starts afresh
  for (const f of CHOICES) $(f).value = (await physcad.storage.get(f)) ?? $(f).value;
  for (const f of ["direction", "turn"]) starts.other[f] = (await physcad.storage.get(f)) ?? starts.other[f];
  activate();
  picks = (await physcad.model.selection()).selection ?? [];
  // Opened for an extrusion: from its timeline tile, or because it was selected.
  const id = physcad.panel.feature?.id ?? (await physcad.commands.run("frameToEdit", {}))?.id;
  if (id) {
    await follow();
    already = pickSet(picks);
    await (adding = adding.then(() => editFrame(id)));
  }
  layout();
  await showGroups();
  pickLines();
  addPicked();
})().catch(fail);
new ResizeObserver(() => requestAnimationFrame(draw)).observe(svg);
