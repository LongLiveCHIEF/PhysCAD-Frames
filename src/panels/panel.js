// The panel: its own sandboxed page, styled like PhysCAD (<pc-number>'s .value is always mm).
// It makes a body or a sketch or, once a frame group is chosen or an extrusion selected, changes the group's extrusions or that one.
// build.js is loaded before this, so a sketch gets exactly the outline a body would, and sketch.js, which reads a profile out of one.
/// <reference path="../../physcad-plugin.d.ts" />
const $ = (id) => /** @type {any} */ (document.getElementById(id));
const FIELDS = ["length", "bore", "along"];
const DEFAULT_BORE = { 10: 2.5, 15: 2.55, 20: 4.2, 25: 5, 30: 6.8, 40: 6.8, 45: 10, "10in": 5.207, "15in": 6.655 }; // as in main.js
const DEFAULTS = { on: "picked", output: "body", lengthFrom: "picked" }; // what every new one starts with, as in panel.html
const make = $("make");
let editing = null; // what is being changed: { group, name, frames, called (id -> name) }, a frame group or (group: null) one extrusion; null: making new ones
let making = false; // a new one is being set up: clicking an extrusion places it there, instead of changing that extrusion

let reference = { at: [0, 0], label: "Center" }; // the profile's point that is placed
// How each thing picked is oriented (key -> { direction, turn, revolve, along }), and how new ones start. The reference point is the same for all of them.
// revolve is about its own length. turn, about the way out, has no control: only flat ones made before there was a revolve have it.
const orients = new Map();
const starts = {
  line: { direction: "flat", turn: 0, revolve: 0, along: "start" },
  other: { direction: "out", turn: 0, revolve: 0, along: "start" },
};
let turned = 0; // the turn of the one whose orientation shows
let candidates = [];
let picks = []; // what is selected in PhysCAD now

const show = (params) => { for (const f of FIELDS) if (params?.[f] != null) $(f).value = params[f]; };
// ---- Which profile: the T-slot and V-slot extrusions, which have choices of their own, or a section (main.js
// says what one is) picked from the lists: a standard, a type of profile and then its size, or a sketch
// of the document that it's drawn in and a material. The panel
// starts without one, and hides what depends on it until it's chosen.
const EXTRUSION = "Aluminum extrusion", FROM_SKETCH = "+Provide from sketch";
const LEVELS = [0, 1].map((i) => $(`group${i}`));
let sections = []; // every profile that can be picked, as { id, name, group }
let section = null; // the one in use, whole
let bar = null; // or, for an extrusion that isn't one of 80/20's, its { profile, series, columns, rows or cBeam }
let loading = Promise.resolve();
const unlisted = new Map(); // id -> those in use that this computer's lists don't have
const chosen = () => !!section || !!bar;
const isDrawn = (s) => !!s?.id.startsWith("sketch:"); // whether a section is one read out of a sketch
const isCatalog = (s) => !!s?.id.startsWith("8020:"); // one of 80/20's extrusions
// As it's listed now: a frame's own copy may have what an earlier version called its type.
const groupOf = (s) => (!s || isCatalog(s) ? [EXTRUSION] : isDrawn(s) ? [FROM_SKETCH] : sections.find((l) => l.id === s.id)?.group ?? s.group);

/** Loops as an svg path: Y is up in a profile, down in the SVG. */
const circlePath = ([x, y, r]) => `M${x - r} ${-y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const pointsPath = (pts) => "M" + pts.map(([x, y]) => `${x} ${-y}`).join("L");
const loopsPath = (loops) => loops.map((loop) => (loop[0].circle ? circlePath(loop[0].circle) : pointsPath(pointsAlong(loop)) + "Z")).join("");
const pictures = new Map(); // "standard|type" -> a promise of its svg
/** What a type of profile looks like: the one in the middle of its sizes. */
function pictureOf(type) {
  const key = `${LEVELS[0].value}|${type}`;
  if (!pictures.has(key)) {
    const all = sections.filter((s) => s.group[0] === LEVELS[0].value && s.group[1] === type), { id } = all[Math.floor(all.length / 2)];
    pictures.set(key, (async () => {
      const { loops } = unlisted.get(id) ?? await physcad.commands.run("frameProfile", { id }), [[x0, x1], [y0, y1]] = boxAround(loops[0]), edge = Math.max(x1 - x0, y1 - y0) / 20;
      return `<svg aria-hidden="true" viewBox="${x0 - edge} ${-y1 - edge} ${x1 - x0 + 2 * edge} ${y1 - y0 + 2 * edge}"><path fill-rule="evenodd" d="${loopsPath(loops)}"/></svg>`;
    })());
  }
  return pictures.get(key);
}
const pickers = [
  filterPicker({ input: $("shape"), list: $("shapes"), select: LEVELS[1], picture: pictureOf }),
  filterPicker({ input: $("listedSize"), list: $("listedSizes"), select: $("section") }),
];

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
    if (!i) { names.unshift(EXTRUSION); names.push(FROM_SKETCH); }
    fill(select, names.map((n) => [n, n]), group[i], ["Choose a standard", "Choose a profile"][i], i > 0);
    within = within.filter((s) => s.group[i] === (select.value || undefined));
  });
  // Another type starts with its first size, so there's something to see at once.
  fill($("section"), within.map((s) => [s.id, s.name]), within.some((s) => s.id === id) ? id : within[0]?.id, "Choose a size");
  for (const p of pickers) p.refresh();
  showSketches();
  showPicker();
}

// ---- An extrusion's options. T-slot ones are those of 80/20's catalog, so only what is really made can be chosen: a choice that
// doesn't go with the others takes the profile nearest to them that has it. V-slot ones and MakerBeam have a size, and are built from
// their cells. An extrusion made before, or by a command, may be neither: it can stay as it is.
let catalog = []; // 80/20's, as extrusionProfiles gives them
const AS_MADE = "as made";
const cells = (profile, series, columns, rows) => ({ profile, series, columns, ...(rows ? { rows } : { cBeam: true }) });
const OWN_SIZES = {
  t: { "10x10": cells("t", "10", 1, 1), "15x15": cells("t", "15", 1, 1) },
  v: { "20x20": cells("v", "20", 1, 1), "20x40": cells("v", "20", 1, 2), "20x60": cells("v", "20", 1, 3), "20x80": cells("v", "20", 1, 4), "40x40": cells("v", "20", 2, 2), "C-beam": cells("v", "20", 4) },
};
const SIZE_NAMES = { "10x10": "10x10 mm (MakerBeam)", "15x15": "15x15 mm (MakerBeam XL)", "C-beam": "40x80 mm C-beam" };
const DEFAULT_ALLOY = { t: "6005A-T61", v: "6063-T5" };
const TRAITS = ["weight", "surface", "open", "bend"];
const traitOf = (p, key) => (key === "bend" ? p.corner ?? "square" : p[key] ?? "");
const isFrp = (p) => p.id.startsWith("8020:1515FRP");
let choice = { slot: "t", category: "Metric", size: "20x20", weight: "standard", surface: "grooved", open: "4", bend: "square" };
let look = { alloy: DEFAULT_ALLOY.t, finish: "anodized", color: "silver" }; // without them: one made before there were any
const lastSize = { v: "20x20", Fractional: "1x1", Metric: "20x20" }; // the size chosen last for each
let colorCode = "#2f6fde";
const sizeList = () => (choice.slot === "v" ? "v" : choice.category);
const ownSize = () => (choice.slot === "v" || choice.category === "Metric" ? OWN_SIZES[choice.slot][choice.size] : undefined);
const sameBar = (a, b) => ["profile", "columns", "rows"].every((f) => a[f] === b[f]) && String(a.series) === String(b.series) && !!a.cBeam === !!b.cBeam;

/** 80/20's profile of the size chosen that has this trait, and is most like what is chosen otherwise. */
function nearestProfile(key, value = choice[key], from = choice) {
  const all = catalog.filter((p) => p.category === from.category && p.size === from.size && !isFrp(p)), with_ = TRAITS.includes(key) ? all.filter((p) => traitOf(p, key) === value) : all;
  const like = (p) => TRAITS.reduce((sum, t, i) => sum + (traitOf(p, t) === from[t] ? [4, 2, 16, 8][i] : 0), 0);
  return with_.reduce((best, p) => (!best || like(p) > like(best) ? p : best), null);
}
/** What is chosen, for the profile in use. */
function choiceNow() {
  const listed = section && catalog.find((p) => p.id === section.id), slot = bar?.profile ?? "t";
  if (listed) return { slot, category: listed.category, size: listed.size, ...Object.fromEntries(TRAITS.map((t) => [t, traitOf(listed, t) || choice[t]])) };
  const [size] = Object.entries(OWN_SIZES[slot]).find(([, own]) => bar && sameBar(own, bar)) ?? [AS_MADE];
  return { ...choice, slot, category: String(bar?.series).endsWith("in") ? "Fractional" : "Metric", size };
}
const inches = () => choice.category === "Fractional" && choice.slot === "t";
const sizeText = (size) => SIZE_NAMES[size] ?? (size.includes(" ") ? size.replace(" ", " mm, ") : `${size} ${inches() ? "in" : "mm"}`);
function barSize() {
  const { s, W, H } = cellsOf(bar);
  return [W, H].map((v) => Math.round(v / (s.inches ? 25.4 : 1) * 100) / 100).join("x");
}
function madeText() {
  if (section) return `${section.part?.number ?? section.name} (as in this frame)`;
  return `${barSize()} ${choice.category === "Fractional" ? "in" : "mm"}${bar.cBeam ? " C-beam" : ""} (as in this frame)`;
}
const capital = (text) => text[0].toUpperCase() + text.slice(1);
/** Shows what is chosen, and for each option what else it would change. */
function showPicker() {
  const on = LEVELS[0].value === EXTRUSION;
  $("extrusion").hidden = !on;
  if (!on) return;
  const made = choice.size === AS_MADE && chosen(), of = catalog.filter((p) => p.category === choice.category), frp = look.alloy === "FRP";
  $("slot").value = choice.slot;
  $("category").value = choice.category;
  $("categoryRow").hidden = choice.slot === "v"; // those are all metric
  const by = (size) => { const [w, h] = size.split("x"); return [parseFloat(w), size.includes("radius") ? 1000 : parseFloat(h)]; };
  const sizes = choice.slot === "v" ? Object.keys(OWN_SIZES.v)
    : [...new Set([...(choice.category === "Metric" ? Object.keys(OWN_SIZES.t) : []), ...of.map((p) => p.size)])].sort((a, b) => by(a)[0] - by(b)[0] || by(a)[1] - by(b)[1]);
  fill($("size"), [...(made ? [[AS_MADE, madeText()]] : []), ...sizes.map((s) => [s, sizeText(s)])], choice.size, "Choose a size", false);
  const real = choice.slot === "t" && !ownSize() && !made ? of.filter((p) => p.size === choice.size && !isFrp(p)) : [];
  const say = (trait, value) => (trait === "open" ? `${value} open` : value);
  for (const key of TRAITS) {
    const values = [...new Set(real.map((p) => traitOf(p, key)))].filter(Boolean);
    if (key === "open") values.sort((a, b) => b.localeCompare(a));
    fill($(key), values.length < 2 && key !== "open" ? [] : values.map((value) => {
      const p = nearestProfile(key, value), also = value === choice[key] ? [] : TRAITS.filter((t) => t !== key && traitOf(p, t) !== choice[t] && traitOf(p, t)).map((t) => say(t, traitOf(p, t)));
      return [value, capital(value) + (also.length ? ` (${also.join(", ")})` : "")];
    }), choice[key], "Choose");
  }
  $("boreRow").hidden = !bar;
  const asIs = (value) => (value ? [] : [["", "As it is now"]]);
  const alloys = [["6005A-T61", "Aluminum 6005A-T61"], ["6063-T6", "Aluminum 6063-T6"], ["6063-T5", "Aluminum 6063-T5 (architectural)"], ["6061-T6", "Aluminum 6061-T6 (structural)"]];
  const usual = ([alloy]) => alloy === DEFAULT_ALLOY[choice.slot]; // listed first
  fill($("alloy"), [...asIs(look.alloy), ...alloys.filter(usual), ...alloys.filter((a) => !usual(a)),
    ...(real.length && choice.category === "Fractional" && choice.size === "1.5x1.5" ? [["FRP", "FRP (1515FRP-Black)"]] : [])], look.alloy ?? "", "Choose");
  fill($("finish"), frp ? [] : [...asIs(look.finish), ["anodized", "Anodized"], ["powder coat", "Powder coat"], ["brushed", "Brushed"], ["polished", "Polished"]], look.finish ?? "", "Choose");
  const named = ["silver", "black", "blue"].includes(look.color);
  fill($("color"), !frp && look.finish === "anodized" ? [["silver", "Silver"], ["black", "Black"], ["blue", "Blue"], ["code", "Color code"]] : [], named ? look.color : "code", "Choose");
  $("colorCodeRow").hidden = frp || !look.color || named;
  $("colorCode").value = !look.color || named ? colorCode : look.color;
}
/** An extrusion's shape with its alloy and finish. */
const dressed = (shape, { alloy, finish, color }) => ({ ...shape, ...(alloy ? { alloy } : {}), ...(finish && alloy !== "FRP" ? { finish, ...(color ? { color } : {}) } : {}) });
/** Takes the profile that was chosen, by what was chosen last. */
let asked = 0;
async function useExtrusion(key) {
  const now = ++asked, own = ownSize();
  if (choice.size === AS_MADE && chosen() && key === "size") return;
  if (own) {
    if (!bar || !sameBar(own, bar)) $("bore").value = DEFAULT_BORE[own.series];
    [section, bar] = [null, own];
    if (look.alloy === "FRP") look = { alloy: DEFAULT_ALLOY[choice.slot], finish: "anodized", color: "silver" };
  } else {
    const frp = key === "alloy" && look.alloy === "FRP", p = frp ? catalog.find(isFrp) : nearestProfile(key);
    if (!p) return showPicker(); // the catalog couldn't be read
    if (!frp && look.alloy === "FRP") look = { alloy: DEFAULT_ALLOY.t, finish: "anodized", color: "silver" };
    if (section?.id !== p.id) {
      const found = await physcad.commands.run("frameProfile", { id: p.id });
      if (now !== asked || LEVELS[0].value !== EXTRUSION) return; // another was picked meanwhile
      [section, bar] = [found, null];
    }
    choice = choiceNow();
  }
  // Those from before get an alloy and a finish with a profile that is new to them.
  if (look.alloy !== "FRP") look = { alloy: look.alloy ?? DEFAULT_ALLOY[choice.slot], finish: look.finish ?? "anodized", ...(look.finish ? (look.color ? { color: look.color } : {}) : { color: "silver" }) };
  lastSize[sizeList()] = choice.size;
  showPicker();
  await changed();
}
function pickOption(key) {
  const was = { ...choice };
  if (key === "slot" || key === "category" || key === "size" || TRAITS.includes(key)) {
    choice[key] = $(key).value;
    if (key === "slot" || key === "category") choice.size = lastSize[sizeList()];
    if (key === "slot" && look.alloy === DEFAULT_ALLOY[was.slot]) look = { ...look, alloy: DEFAULT_ALLOY[choice.slot] };
  }
  if (key === "alloy") {
    const other = look.alloy === "FRP" || $("alloy").value === "FRP";
    look = other ? { alloy: $("alloy").value, ...($("alloy").value === "FRP" ? {} : { finish: "anodized", color: "silver" }) } : { ...look, alloy: $("alloy").value || undefined };
    if (!other) { showPicker(); return changed(); }
  }
  if (key === "finish") look = { alloy: look.alloy, finish: $("finish").value || undefined, ...({ anodized: { color: "silver" }, "powder coat": { color: colorCode } }[$("finish").value] ?? {}) };
  if (key === "color") look = { ...look, color: $("color").value === "code" ? colorCode : $("color").value };
  if (key === "colorCode") {
    const [, hex] = /^#?([0-9a-f]{6})$/i.exec($("colorCode").value.trim()) ?? [];
    if (hex) look = { ...look, color: colorCode = `#${hex.toLowerCase()}` };
    else physcad.ui.toast("A color code is # and six digits or letters a to f, such as #2f6fde", "warning");
  }
  if (["finish", "color", "colorCode"].includes(key)) { showPicker(); return changed(); }
  return useExtrusion(key);
}
for (const key of ["slot", "category", "size", ...TRAITS, "alloy", "finish", "color", "colorCode"]) {
  $(key).addEventListener("change", () => { making ||= !editing; loading = Promise.resolve(pickOption(key)).catch(fail); });
}
let numbered = ""; // what the part number shown is for
async function showPart() {
  const own = chosen() && LEVELS[0].value === EXTRUSION ? read() : null, sketch = sketching(), key = own ? JSON.stringify([own.section?.id, bar, look, sketch]) : "";
  if (key === numbered) return;
  numbered = key;
  const part = own && await physcad.commands.run("extrusionPart", own).catch(() => null);
  if (key !== numbered) return;
  $("partHint").hidden = !part;
  $("partHint").textContent = part ? `Part number ${part.number}: ${part.description}.${sketch ? " A sketch gets only the shape: the part number, material and finish are for a body." : ""}` : "";
}

// ---- A profile drawn in a sketch. A frame keeps a copy of it, so the frame stays as it is when the sketch changes: one being
// changed shows that copy, and choosing the sketch reads it again. For a new frame it's kept up with the sketch.
let sketches = []; // the document's, as { id, name }
let materials = []; // all that PhysCAD offers in this document, as { id, name, category }
let material = "aluminum-6061"; // what the next one is made of
let refused = ""; // why the sketch chosen can't be a profile
const current = new WeakSet(); // the sections read out of a sketch here; any other is the copy a frame keeps
const COPY = "copy";
const drawing = () => LEVELS[0].value === FROM_SKETCH;
function showSketches(id = $("sketch").value) {
  const on = drawing(), copy = isDrawn(section) && !current.has(section);
  if (isDrawn(section)) id = copy ? COPY : section.id.slice("sketch:".length);
  else if (id === COPY) id = "";
  fill($("sketch"), [...(copy ? [[COPY, `${section.name} (as in this frame)`]] : []), ...sketches.map((s) => [s.id, s.name])], id, "Choose a sketch", false);
  const made = isDrawn(section) ? section.material ?? "" : material, kinds = new Map();
  for (const m of materials) kinds.set(m.category, [...(kinds.get(m.category) ?? []), new Option(m.name, m.id)]);
  $("material").replaceChildren(...[...kinds].map(([label, options]) => {
    const group = document.createElement("optgroup");
    group.label = label;
    group.append(...options);
    return group;
  }));
  // One that this document doesn't have, or none.
  if (!materials.some((m) => m.id === made)) $("material").prepend(new Option(made || "None", made));
  $("material").value = made;
  $("sketchRow").hidden = $("materialRow").hidden = !on;
  $("sketchHint").textContent = !sketches.length && !copy ? "There are no sketches in this document: draw the profile in one first." : refused;
  $("sketchHint").hidden = !on || !$("sketchHint").textContent;
}
/** Reads what sketches and materials there are now: whether that has changed. */
async function listSketches() {
  const [{ timeline }, all] = await Promise.all([physcad.commands.run("document.get", {}), physcad.commands.run("material.list", {})]);
  const was = JSON.stringify([sketches, materials]);
  sketches = timeline.filter((f) => f.type === "sketch" && !f.suppressed).map(({ id, name }) => ({ id, name }));
  materials = all.materials.map(({ id, name, category }) => ({ id, name, category }));
  return JSON.stringify([sketches, materials]) !== was;
}
/** The profile in a sketch, or null: then `refused` says why. */
async function readSketch(id, of) {
  refused = "";
  try {
    const s = sectionFromSketch(await physcad.commands.run("sketch.get", { sketch: id }), of);
    current.add(s);
    return s;
  } catch (e) { refused = e.message; return null; }
}
async function useSketch() {
  const id = $("sketch").value;
  if (id === COPY) return;
  const found = id ? await readSketch(id, $("material").value) : null;
  if (!drawing() || $("sketch").value !== id) return; // another was chosen meanwhile
  section = found;
  showSketches(id);
  await changed();
}
/** Brings the lists up to date, and the profile of a new frame. */
async function refreshSketches() {
  const changes = await listSketches(); // without any the lists stay as they are: one may be open
  if (!drawing()) return;
  const id = $("sketch").value, was = section, why = refused;
  if (editing || !id || id === COPY) return changes && showSketches();
  const now = sketches.some((s) => s.id === id) ? await readSketch(id, $("material").value) : null;
  if (editing || !drawing() || $("sketch").value !== id || section !== was) return;
  if (JSON.stringify(now) === JSON.stringify(was) && refused === why) return changes && showSketches(id);
  section = now;
  showSketches(id);
  await changed();
}
$("sketch").addEventListener("change", () => { making ||= !editing; loading = useSketch().catch(fail); });
$("material").addEventListener("change", () => {
  material = $("material").value;
  physcad.storage.set("material", material);
  if (!section) return;
  const s = { ...section, material };
  if (current.has(section)) current.add(s);
  section = s;
  loading = changed().catch(fail);
});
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
  select.addEventListener("change", () => { making ||= !editing;
    refused = "";
    if (isDrawn(section) !== drawing() || isCatalog(section)) section = null;
    bar = null;
    if (choice.size === AS_MADE) choice.size = lastSize[sizeList()];
    showSections();
    loading = (LEVELS[0].value === EXTRUSION ? useExtrusion() : drawing() ? listSketches().then(() => { showSketches(); return useSketch(); }) : useSection($("section").value)).catch(fail);
  });
}

const read = () => ({
  ...(section && !isCatalog(section) ? { section } : dressed(section ? { section } : { ...bar, bore: $("bore").value }, look)),
  length: $("length").value,
  along: $("along").value,
  reference: reference.at,
});
const run = (extra, opts) => physcad.commands.run("aluminumExtrusionGenerator", { ...read(), ...extra }, opts);
const sketching = () => !editing && $("output").value === "sketch";
const fail = (e) => physcad.ui.toast(e.message, "error");

// ---- The profile as 2D loops, and the points on it that can be the reference point.
const curveApi = {
  line: (a, b) => ({ line: [a, b] }),
  arc: (a, m, b) => ({ arc: [a, m, b] }),
  polygon: (p) => p.map((a, i) => ({ line: [a, p[(i + 1) % p.length]] })),
};
function profileLoops(of = read()) {
  if (of.section) return of.section.loops;
  const { solid } = build({ ...of, length: 1, reference: [0, 0], along: "start" }, curveApi).bodies[0];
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
/** The four corners of the box a profile just fits in, whether its outline reaches them or not. */
function outerCorners(loops) {
  const [[x0, x1], [y0, y1]] = boxAround(loops[0]);
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}
const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
function referencePoints(loops, of = read()) {
  const found = new Map();
  const add = (at, label) => {
    const key = at.map((v) => Math.round(v * 1e4)).join();
    if (!found.has(key)) found.set(key, { at, label });
  };
  const box = boxAround(loops[0]), [[x0, x1], [y0, y1]] = box;
  add(box.map(([min, max]) => (min + max) / 2), "Center");
  if (isDrawn(of.section)) {
    // Every point of the sketch, whether the profile goes there or not; those of the loops themselves are added below.
    const { points = [], guides = [] } = of.section;
    for (const { at, label } of points) add(at, label);
    for (const c of [...loops.flat(), ...guides]) {
      if (c.circle) add(c.circle.slice(0, 2), guides.includes(c) ? "Construction circle center" : "Circle center");
      if (c.arc) add(arcCircle(c.arc).c, "Arc center");
    }
    for (const c of guides) if (c.line ?? c.arc) for (const at of [(c.line ?? c.arc)[0], (c.line ?? c.arc).at(-1)]) add(at, "Construction point");
    for (const c of guides) if (c.line) add(middle(...c.line), "Construction midpoint");
  } else if (of.section && !isCatalog(of.section)) {
    for (const { at, label } of of.section.points ?? []) add(at, label);
    add([0, 0], "Origin");
    // Round profiles have no point of their own at these.
    for (const x of [x0, x1]) add([x, (y0 + y1) / 2], "Side");
    for (const y of [y0, y1]) add([(x0 + x1) / 2, y], "Side");
  }
  for (const [first] of loops) if (first.circle) add(first.circle.slice(0, 2), "Hole center");
  // The middle of each channel's opening, level with the outer face: in the gap, so not on the outline.
  const extrusion = !of.section || isCatalog(of.section);
  if (extrusion) for (const at of of.section?.slots ?? slotCenters(of)) add(at, "Channel center");
  if (extrusion) for (const loop of loops.slice(1)) {
    if (!loop[0].circle) add([0, 1].map((k) => loop.reduce((sum, c) => sum + (c.line ?? c.arc)[0][k], 0) / loop.length), "Cavity center");
  }
  // Grooves have none: there would be too many to click.
  const small = !of.section?.part?.about.includes("grooved") ? [] : loops[0].flatMap(({ line }) => (line && Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1]) < 1.6 ? line : []));
  const plain = (at) => !small.some((p) => samePoint(p, at));
  for (const c of loops.flat()) for (const at of c.line ?? (c.arc ? [c.arc[0], c.arc[2]] : [])) if (plain(at)) add(at, "Corner");
  for (const c of loops.flat()) {
    if (c.line && c.line.every(plain)) add(middle(...c.line), "Midpoint");
    if (c.arc) add(c.arc[1], "Arc midpoint");
  }
  // Last, so only those that nothing else is at: rounded corners, say.
  for (const at of outerCorners(loops)) add(at, "Outer corner");
  // rel: where each is in the box around the profile, to find the same point of another one.
  return [...found.values()].map((c) => ({ ...c, rel: box.map(([min, max], k) => (c.at[k] - min) / (max - min)) }));
}
/** A reference point on a profile with these points: the same one or, on a profile of another size, the one in the same place of it; else its center. */
const onProfile = (r, all) => all.find((c) => samePoint(c.at, r.at) && (c.label === r.label || !r.label))
  ?? all.find((c) => r.rel && c.label === r.label && samePoint(c.rel, r.rel)) ?? all[0];
const referenceOn = (r, shape) => onProfile(r, referencePoints(profileLoops(shape), shape));
/** Has every extrusion being changed go by the same point as the one that shows. */
function shareReference() {
  if (editing) for (const o of orients.values()) o.reference = sameShape(o.shape, shapeNow()) ? reference : referenceOn(reference, o.shape);
}

// A curve as points along the whole of it, or what a circle just fits in.
const wholeCurve = ({ line, arc, circle, through }) => circle ? [-1, 1].map((k) => [circle[0] + k * circle[2], circle[1] + k * circle[2]])
  : arc ? [...arcPoints(arc), arc[2]] : line ?? smooth(through);
/** The box that all of a sketch fits in: what isn't part of the profile too. */
function boxOfSketch({ loops, points = [], guides = [] }) {
  const pts = [...[...loops.flat(), ...guides].flatMap(wholeCurve), ...points.map((p) => p.at)];
  return [0, 1].map((k) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))]);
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
  const loops = profileLoops(), [[x0, x1], [y0, y1]] = isDrawn(section) ? boxOfSketch(section) : boxAround(loops[0]), W = x1 - x0, H = y1 - y0;
  middleOf = [(x0 + x1) / 2, -(y0 + y1) / 2];
  candidates = referencePoints(loops);
  reference = onProfile(reference, candidates);
  // Those made before keep the point they have until another is chosen here.
  if (editing) for (const o of orients.values()) o.reference = sameShape(o.shape, shapeNow()) ? onProfile(o.reference, candidates) : referenceOn(o.reference, o.shape);
  near = null;
  const box = svg.getBoundingClientRect();
  if (!box.width) return;
  const size = `${W}x${H} ${middleOf}`;
  if (shown !== size) { shown = size; zoom = 1; view = middleOf; }
  unit = Math.max(W / (box.width - 16), H / (box.height - 16)) / zoom;
  const w = box.width * unit, h = box.height * unit;
  svg.setAttribute("viewBox", `${view[0] - w / 2} ${view[1] - h / 2} ${w} ${h}`);
  const guides = (section?.guides ?? []).map((c) => c.circle ? circlePath(c.circle) : pointsPath(wholeCurve(c))).join("");
  svg.innerHTML = `<path class="profile" fill-rule="evenodd" d="${loopsPath(loops)}"/>${guides && `<path class="guide" d="${guides}"/>`}`
    + candidates.map((c) => dot(c.at, 1.8 * unit, "dot")).join("") + `<g id="marks"></g>`;
  marks();
}
/** Points along a smooth curve through these. */
function smooth(pts) {
  return pts.flatMap((p, i) => {
    const q = pts[i + 1];
    if (!q) return [p];
    const before = pts[i - 1] ?? p, after = pts[i + 2] ?? q;
    return Array.from({ length: 8 }, (_, n) => n / 8).map((t) => [0, 1].map((k) =>
      0.5 * (2 * p[k] + (q[k] - before[k]) * t + (2 * before[k] - 5 * p[k] + 4 * q[k] - after[k]) * t ** 2 + (3 * p[k] - before[k] - 3 * q[k] + after[k]) * t ** 3)));
  });
}
function marks() {
  $("marks").innerHTML = dot(reference.at, 4 * unit, "chosen") + (near ? dot(near.at, 6 * unit, "near") : "");
  const c = near ?? reference, [x, y] = c.at.map((v) => Math.round(v * 1000) / 1000);
  const all = !sketching() && (editing ? geometry.length : onPicked() && pickedPlaces().length) > 1 ? " of every frame" : "";
  $("refHint").textContent = `${near ? "Click to use" : `Reference point${all}`}: ${c.label} (${x}, ${y}) mm${near ? "" : ". Click another to change it; scroll to zoom."}`;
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
svg.addEventListener("click", (e) => { const at = nearest(e); near = null; if (at) { reference = at; keepOrient(); shareReference(); changed(); } else marks(); });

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
const pickedPlaces = () => editing ? geometry : geometry.some(isPlace) ? geometry.filter(isPlace) : geometry;
const onPicked = () => !!editing || (!sketching() && $("on").value === "picked");

// ---- The Geometry list: what a body is placed on. As in PhysCAD's CAM jobs, each thing clicked is added
// while picking is on (+), and leaves by its x or Clear.
let geometry = [], home = null; // home: the document it was picked in
let picking = true, listed = true;
let active = null; // the key of the one whose orientation shows
const names = new Map(); // key -> { kind, text, straight }
const keyOf = (p) => JSON.stringify([p.type, p.sketch, p.id, p.ref?.e, p.ref?.p, p.body, p.face, p.edge, p.plane, p.type === "vertex" && p.at, p.frame]);
// While changing extrusions, each one listed is what it's on with its id as `frame`: two can be on the same thing.
const bare = ({ frame, ...p }) => p;
const listedAs = (p) => geometry.find((q) => keyOf(bare(q)) === keyOf(p));
const lengthText = (mm) => {
  const u = physcad.units(), v = mm / { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 }[u];
  return `${Number(v.toFixed(u === "mm" ? 2 : 4))} ${u}`;
};
const KINDS = { line: "Line", arc: "Arc", circle: "Circle" };

// What a pick is called in the list; null: a curve that can't be used.
async function describe(p) {
  if (p.type === "unknown") return { kind: "frame", text: `${p.name} \u00b7 not known what it's on` };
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
  if (editing) leave();
  if (switched && drawing()) { section = null; showSketches(""); loading = refreshSketches().catch(fail); } // its sketches are others
  geometry = [];
  names.clear();
  orients.clear();
  activate();
  forget(); // PhysCAD took it away with the document it was in
  return switched;
}
// PhysCAD closes an open right-click menu whenever one of its commands runs, also one that only reads, such as document.get (which
// physcad.model.document() runs too). So nothing here may run one on a timer: document.current() and features.list() aren't commands.
// PhysCAD has no event for switching documents, and the selection needn't change with it. Nor for changes to the
// model, which take the preview away: it's shown again then, once no tool is in use.
let tool = null;
physcad.events.on("toolChanged", (e) => { tool = e.tool; pickLines(); if (!tool) { if (stale) preview(true); else checkModel(); } });

// Lines of a closed shape can only be picked with PhysCAD's filter set to lines: pickLines in main.js does that where it's
// needed. PhysCAD doesn't say when a sketch is shown or hidden, so it's asked again with each click in the model, and when the pointer comes here.
let lines = false, asking = null, again = false;
function pickLines() {
  again = true;
  return asking ??= (async () => {
    await null; // or, with nothing to do, it would be over before `asking` is set
    try {
      while (again) {
        again = false;
        const on = pickable() && !tool && await physcad.ui.workspace() === "model";
        const was = lines;
        if (on || lines) ({ lines } = await physcad.commands.run("pickLines", { on }));
        if (lines !== was) $("bodyHint").textContent = bodyHint();
      }
    } catch { /* no document is open, say: tried again */ }
    finally { asking = null; }
  })();
}
const pickable = () => onPicked() && (editing ? !!placingFor || !editing.group || picking : picking); // whether a click in the model is used
let wasPickable = false;
function followPicking() { if (pickable() !== wasPickable) { wasPickable = !wasPickable; pickLines(); } }
physcad.events.on("workspaceChanged", pickLines);
setInterval(async () => {
  const doc = (await physcad.document.current().catch(() => null))?.id;
  if (doc && home && doc !== home) return addPicked();
  if (editing) return checkEdited();
  const before = own;
  if (!before || tool || previewing || working) return;
  const now = await ownNow().catch(() => null);
  if (now && own === before && (now !== before || (!hasDraft(now) && lost < 3))) await checkModel();
}, 500);
/** Shows the preview again if it's gone, or the model has changed since. */
async function checkModel() {
  const before = model, busyNow = () => editing || model !== before || tool || previewing || working;
  if (!before || busyNow() || !["model", "sketch"].includes(await physcad.ui.workspace())) return;
  const [now, list] = await Promise.all([modelNow(), physcad.features.list()]).catch(() => []);
  if (!now || busyNow()) return;
  const draft = list.find((f) => f.params.draft);
  if (now !== before || !draft) return preview(true);
  draftId = draft.id; // it can show later than asked for
  own = asOwn(list);
  lost = 0;
}

// A picked sketch line is what the extrusion runs along, at the line's length. *Length from* goes back to what it was
// once no line is left, unless it's been changed by hand meanwhile.
const isLine = (p) => p.type === "entity" && isStraight(p);
let before = null;
function followLines() {
  if (editing) return;
  const lines = geometry.some(isLine);
  if (lines && before === null) {
    before = $("lengthFrom").value;
    $("lengthFrom").value = "picked";
  } else if (!lines && before !== null) {
    if (before) $("lengthFrom").value = before;
    before = null;
  }
  if (!lines) Object.assign(starts.line, { direction: "flat", turn: 0, revolve: 0 }); // the next line starts afresh
}

// ---- Each thing picked has an orientation of its own. The controls under Orientation show that of the active one, and
// change only that. A new one starts as the last one of its sort was left: a sketch line, or anything else.
const activePick = () => geometry.find((p) => keyOf(p) === active);
const orientNow = () => ({
  direction: $("direction").value, turn: turned, revolve: $("revolve").value, along: $("along").value,
  // Extrusions being changed each have a profile and length of their own too, and the reference point they were made with.
  ...(editing ? { reference, shape: shapeNow(), length: $("length").value, lengthFrom: $("lengthFrom").value } : {}),
});
function shapeNow() {
  const { length, along, reference: _, ...shape } = read();
  return shape;
}
// A sketch may have changed since a profile was read out of it, so for those the id doesn't say enough.
const sameSection = (a, b) => (isDrawn(a) && isDrawn(b) ? JSON.stringify(a) === JSON.stringify(b) : a?.id === b?.id);
const sameShape = (a, b) => (a.section || b.section ? sameSection(a.section, b.section) : JSON.stringify(a) === JSON.stringify(b));
function showOrient(o) {
  for (const f of ["direction", "revolve", "along"]) $(f).value = o[f];
  turned = o.turn;
  if (o.shape) {
    useParams({ ...o.shape, length: o.length });
    $("lengthFrom").value = o.lengthFrom;
  }
  if (o.reference) reference = o.reference;
}
/** Makes one of the list the active one; without one that can be, the last, or what the next pick starts with. */
function activate(key) {
  const places = onPicked() ? pickedPlaces() : [], p = places.find((q) => keyOf(q) === key) ?? places.at(-1);
  active = p ? keyOf(p) : null;
  if (onPicked() && (p || !editing)) showOrient(p ? orients.get(active) : starts.other);
}
/** Keeps what the controls say, for what they're showing. */
function keepOrient() {
  if (!onPicked()) return;
  const p = activePick();
  if (editing && !(p && chosen())) return; // a profile is still being chosen
  const now = orientNow(), was = orients.get(active);
  if (p) orients.set(active, now);
  if (editing) { if (geometry.length > 1 && $("scope").value === "all") shareShape(was, now); return; }
  Object.assign(starts.line, { along: now.along });
  starts[p && isLine(p) ? "line" : "other"] = { ...now };
}
/** Gives the others what was just changed about one's profile, alloy, finish or length, and only that. */
function shareShape(was, now) {
  const isExtrusion = (s) => !s.section || isCatalog(s.section), bare = ({ alloy, finish, color, bore, ...shape }) => shape;
  const other = !sameShape(bare(now.shape), bare(was.shape)), differs = (f) => now.shape[f] !== was.shape[f];
  const frp = [now, was].some((o) => o.shape.alloy === "FRP") && differs("alloy");
  for (const [key, o] of orients) {
    if (key === active) continue;
    const next = { ...o }, mixed = o.shape.alloy === "FRP" || !isExtrusion(o.shape) || !isExtrusion(now.shape);
    if (frp || (other && mixed)) next.shape = now.shape;
    else if (!mixed) {
      const { alloy, finish, color, ...shape } = other ? { ...o.shape, ...now.shape } : o.shape;
      const kept = other ? { ...bare(now.shape), ...("bore" in now.shape ? { bore: now.shape.bore } : {}) } : "bore" in shape && differs("bore") ? { ...shape, bore: now.shape.bore } : shape;
      const coat = differs("finish") || differs("color") ? now.shape : o.shape;
      next.shape = dressed(kept, { alloy: differs("alloy") ? now.shape.alloy : o.shape.alloy, finish: coat.finish, color: coat.color });
    }
    for (const f of ["length", "lengthFrom"]) if (now[f] !== was[f]) next[f] = now[f];
    orients.set(key, next);
  }
}
$("toAll").addEventListener("click", () => {
  const { direction, turn, revolve, along } = orientNow();
  for (const p of pickedPlaces()) orients.set(keyOf(p), { ...orients.get(keyOf(p)), direction, turn, revolve, along });
  layout();
  preview();
});
/** What an item is called: its place in the list tells apart lines of the same length. */
const nameOf = (p) => editing && !editing.group ? names.get(keyOf(p)).text : `${pickedPlaces().indexOf(p) + 1}. ${names.get(keyOf(p)).text}`;
function subject() {
  if (editing && !editing.group) return editing.name;
  if (sketching()) return "";
  if (!onPicked()) return `Origin \u00b7 ${$("bodyPlane").value} plane`;
  const p = activePick();
  return p ? nameOf(p) : "The next thing picked";
}
/** Selects a listed item in the model too, to show which one it is. */
function choose(p) {
  placingFor = null;
  activate(keyOf(p));
  layout();
  // A PhysCAD tool in use would take it as a pick of its own.
  if (!tool) physcad.commands.run("selection.set", { items: [p.frame ? { type: "body", body: p.frame } : p] }, { docId: home }).catch(fail);
}

// ---- Changing the extrusions of a frame group, or one that's in none. The Geometry list has what each is on, as it had when they
// were made, and what new ones to add to the group go on. Nothing changes in the model until Update.
let creating = null; // the choices for new ones, put back after
let placingFor = null; // the key of the one that the next thing clicked is to be under, whatever that is
const kept = new Map(); // frame -> how it is in the model: { key, orient }
const settings = new Map(); // frame -> its settings as read and in every preview since, any of which features.list may give
const plainOrient = ({ reference: { at }, ...o }) => ({ ...o, reference: at });
const isMoved = (p) => {
  const was = kept.get(p.frame), now = orients.get(keyOf(p));
  return p.type !== "unknown" && (!was || was.key !== keyOf(p) || ["direction", "turn", "revolve", "along", "lengthFrom"].some((f) => was.orient[f] !== now[f]));
};
const isChanged = (p) => isMoved(p) || JSON.stringify(kept.get(p.frame).orient) !== JSON.stringify(plainOrient(orients.get(keyOf(p))));
/** How a group's extrusions are to be joined, in the list's order: ids, and for new ones their place among the changes. */
function cornersNow() {
  const changed = geometry.filter(isChanged);
  return editing.group ? { corner: $("corner").value, order: geometry.map((p) => p.frame ?? changed.indexOf(p)) } : {};
}
const isRejoined = () => !!editing.group && JSON.stringify([$("corner").value, geometry.filter((p) => p.frame).map((p) => p.frame)]) !== editing.corners;
const anyChange = () => geometry.some(isChanged) || isRejoined();
/** What to change, as framesUpdate takes it. */
const changes = () => geometry.filter(isChanged).map((p) => {
  const { shape, length, lengthFrom, along, reference: { at }, direction, turn, revolve } = orients.get(keyOf(p)), { beside, frame, ...pick } = p;
  return {
    ...shape, length, along, reference: at, ...(frame ? { id: frame } : {}),
    ...(isMoved(p) ? { picks: [pick, ...(beside ?? [])], direction, turn, revolve, matchLength: lengthFrom === "picked" } : {}),
  };
});
/** The extrusion that something selected belongs to, if it's one of this plugin's. */
async function frameOf(p) {
  const id = p.type === "feature" ? p.id : p.body?.split(/[:.]/)[0];
  return id && !isDraft(p) && (await physcad.features.list()).some((f) => f.id === id && !f.params.draft) ? id : null;
}
const readGroups = async () => (await physcad.commands.run("frameGroups", {})).groups;
/** Loads an extrusion, with the rest of its group. */
async function editFrame(id) {
  const group = (await readGroups()).find((g) => g.frames.some((f) => f.id === id));
  await load(group ?? { id: null, frames: [{ id }] }, id);
}
/** Loads a group (as frameGroups gives it), with `id` the active one. What was picked for new ones is added to it. */
async function load(group, id) {
  await previewing;
  const pending = editing || !onPicked() ? [] : pickedPlaces().map((p) => [p, names.get(keyOf(p)), orients.get(keyOf(p)), geometry.filter((q) => q.type === "face" && q !== p && q.body === p.body && isPlace(p))]);
  const shape = chosen() && pending.length ? { shape: shapeNow(), length: $("length").value, lengthFrom: $("lengthFrom").value } : null;
  if (editing) await physcad.features.endPreview();
  else await endPreview();
  const { frames } = await physcad.commands.run("framePlacements", { ids: group.frames.map((f) => f.id) });
  // In the order that their corners go by; those that aren't joined yet come last.
  const rank = (f) => f.params.corners?.rank ?? Infinity, joined = frames.find((f) => f.params.corners)?.params.corners;
  if (joined) frames.sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
  const asJoined = frames.every((f, i) => (joined ? f.params.corners?.set === joined.set && rank(f) === i : true));
  $("corner").value = joined?.type ?? "none";
  const found = [];
  for (const { id: frame, name, params, placed } of frames) {
    const [pick, ...beside] = placed?.picks ?? [];
    const about = pick && await describe(pick).catch(() => null); // it may be gone from the model
    const p = about ? { ...pick, frame, ...(beside.length ? { beside } : {}) } : { type: "unknown", frame, name };
    found.push([p, about || await describe(p), params, placed]);
  }
  if (!editing) creating = { corner: $("corner").value, fields: Object.fromEntries(FIELDS.map((f) => [f, $(f).value])), group: LEVELS.map((s) => s.value), section, bar, choice, look, reference };
  editing = { group: group.id, inGroup: group.frames.map((f) => f.id), name: group.id ? group.name : frames[0]?.name, frames: frames.map((f) => f.id), called: new Map(frames.map((f) => [f.id, f.name])),
    corners: asJoined ? JSON.stringify([$("corner").value, frames.map((f) => f.id)]) : "" }; // how they're joined now; "": not as listed, so Update has something to do
  geometry = []; names.clear(); orients.clear(); kept.clear(); settings.clear();
  placingFor = null;
  picking = true;
  for (const [p, about, params, placed] of found) {
    const { length, along, reference: at = [0, 0], poses, placed: _, corners, trims, cuts, ...rest } = params, key = keyOf(p);
    // Standing, a turn about the way out is one about its length.
    const { direction = "out", turn = 0, revolve = 0 } = placed ?? {}, angles = direction === "flat" ? { turn, revolve } : { turn: 0, revolve: turn + revolve };
    const orient = { direction, ...angles, along, reference: { at }, shape: rest, length, lengthFrom: placed?.matchLength ? "picked" : "set" };
    geometry.push(p);
    names.set(key, about);
    showOrient(orient);
    orients.set(key, orientNow()); // as the controls give it back, so it compares
    settings.set(p.frame, new Set([JSON.stringify(params)]));
  }
  const own = orients.get(keyOf(geometry.find((p) => p.frame === id) ?? geometry[0])), point = referenceOn(own.reference, own.shape);
  const alike = [...orients.values()].every((o) => sameShape(o.shape, own.shape));
  $("scope").value = alike ? "all" : "one";
  for (const [{ frame, ...p }, about, orient, beside] of pending) {
    const q = beside.length ? { ...p, beside } : p;
    if (listedAs(p)) continue;
    geometry.push(q);
    names.set(keyOf(q), about);
    const like = shape ?? { shape: own.shape, length: own.length, lengthFrom: about.straight ? "picked" : "set" };
    orients.set(keyOf(q), { ...orient, ...like, reference: referenceOn(point, like.shape) });
  }
  active = null;
  activate(keyOf(geometry.find((p) => p.frame === id) ?? geometry[0]));
  draw(); // puts the reference points on their profiles
  for (const p of geometry) if (p.frame) kept.set(p.frame, { key: keyOf(p), orient: plainOrient(orients.get(keyOf(p))) });
  previewed = "";
  unseen = 0;
  already = pickSet(picks);
  await showGroups(group.id ?? "");
  layout();
  preview();
}
/** Shows a profile's settings in the controls. */
function useParams(params) {
  section = params.section ?? null;
  // One that isn't in the lists on this computer can still be kept.
  if (section && !isDrawn(section) && !isCatalog(section) && !sections.some((s) => s.id === section.id)) { sections.push(section); unlisted.set(section.id, section); }
  bar = section ? null : cells(params.profile, params.series, params.columns, params.cBeam ? 0 : params.rows ?? 1);
  if (bar || isCatalog(section)) {
    choice = choiceNow();
    look = Object.fromEntries(["alloy", "finish", "color"].filter((f) => params[f]).map((f) => [f, params[f]]));
  }
  refused = "";
  showSections(groupOf(section), section?.id);
  show(params);
  reference = { at: params.reference ?? [0, 0] };
}
/** Back to making new ones. */
function leave() {
  editing = placingFor = null;
  geometry = []; names.clear(); orients.clear();
  active = null;
  ({ section, bar, choice, look, reference } = creating);
  showSections(creating.group, section?.id);
  show(creating.fields);
  for (const [f, value] of Object.entries(DEFAULTS)) $(f).value = value;
  $("corner").value = creating.corner;
  $("group").value = "";
  before = null;
  activate();
}
async function stopEditing() {
  await previewing;
  await physcad.features.endPreview();
  leave();
}
// They may be deleted meanwhile, or changed by Undo.
async function checkEdited() {
  const now = editing, busyNow = () => working || previewing || editing !== now;
  if (busyNow()) return;
  const all = await physcad.features.list().catch(() => null);
  const renamed = busyNow() ? [] : (all ?? []).filter((f) => now.called.has(f.id) && now.called.get(f.id) !== f.name);
  for (const f of renamed) setName(now, f.id, f.name); // in the timeline, or by Undo
  if (renamed.length) layout();
  const same = (id) => { const f = all.find((x) => x.id === id); return f && settings.get(id).has(JSON.stringify(f.params)); };
  if (!all || busyNow() || now.frames.every(same)) return;
  adding = adding.then(async () => { if (!busyNow()) await reload(); }).catch(fail);
}
/** Reads what is being changed again: what wasn't updated yet is lost. */
async function reload() {
  const { group, frames } = editing, on = activePick()?.frame, found = group && (await readGroups()).find((g) => g.id === group);
  const left = (await physcad.features.list()).filter((f) => frames.includes(f.id)).map((f) => f.id);
  if (found?.frames.length) return load(found, on);
  if (!group && left.length) return load({ id: null, frames: [{ id: left[0] }] }, left[0]);
  await stopEditing();
  layout();
  await showGroups("");
}
// The name in the timeline of the frame that's shown. It's saved on leaving the box, not with Update.
const namedFrame = () => (editing && activePick()?.frame) || null; // null: there's none, or it isn't made yet
function setName(now, id, name) {
  now.called.set(id, name);
  if (!now.group) now.name = name;
  if (editing !== now) return;
  const p = geometry.find((x) => x.frame === id);
  if (p?.type === "unknown") { p.name = name; names.get(keyOf(p)).text = names.get(keyOf(p)).text.replace(/^.*(?= \u00b7 )/, () => name); } // it's listed by its name
}
let typing = null; // whose name is being typed, as { id, now, doc }: another may be shown before the box is left
let renaming = Promise.resolve();
const startTyping = () => { const id = namedFrame(); typing = id && { id, now: editing, doc: home }; };
$("name").addEventListener("focus", () => { startTyping(); });
$("name").addEventListener("keydown", (e) => {
  if (e.key === "Escape") $("name").value = typing?.now.called.get(typing.id) ?? "";
  if (e.key === "Enter" || e.key === "Escape") $("name").blur();
});
$("name").addEventListener("blur", () => { saveName(); layout(); });
function saveName() {
  const was = typing, to = $("name").value.trim();
  typing = null;
  if (!was || !to || to === was.now.called.get(was.id)) return;
  was.before = was.now.called.get(was.id);
  setName(was.now, was.id, to); // at once, so the box doesn't show the old one meanwhile
  renaming = renaming.then(() => rename(was, to)).catch(fail);
}
async function rename({ id, now, doc, before }, to) {
  await previewing;
  // Only the name is to be kept, not the changes that show.
  if (editing === now && previewed) { await physcad.features.endPreview(); previewed = ""; }
  try { await physcad.commands.run("feature.rename", { id, name: to }, { docId: doc }); }
  catch (e) { setName(now, id, before); throw e; }
  finally { layout(); if (editing === now) preview(); }
}
$("fresh").addEventListener("click", () => {
  adding = adding.then(async () => {
    await stopEditing();
    making = held = true;
    layout();
  }).catch(fail);
});
let updating = false; // whether another is wanted once the preview in hand is shown
let previewed = ""; // what shows in the model; "": the extrusions as they are
function previewEdit() {
  if (working || !chosen()) return;
  updating = true;
  previewing ??= (async () => {
    await null; // or it would be over before `previewing` is set
    try {
      while (updating && editing) {
        updating = false;
        const items = changes(), corners = cornersNow(), host = activePick()?.frame ?? editing.frames[0], key = anyChange() ? JSON.stringify([host, items, corners]) : "";
        if (key === previewed) continue;
        if (!key) { await physcad.features.endPreview(); unseen = 0; }
        else {
          const { shown, unseen: hidden } = await physcad.commands.run("framesPreview", { host, items, ...corners }, { docId: home });
          settings.get(host)?.add(JSON.stringify(shown));
          unseen = hidden;
        }
        previewed = key;
      }
    } catch (e) { await fail(e); }
    finally { previewing = null; layout(); }
  })();
}
// Along a line one starts flat, at the line's length; off one, it stands out of what it's on.
const startOn = (p, about, last) => p.type === "entity" && about.straight ? { direction: "flat", turn: 0, revolve: 0, lengthFrom: "picked" }
  : last ? { direction: "out", turn: 0, revolve: 0, lengthFrom: "set" } : {};
const notCurve = () => physcad.ui.toast("Of a sketch's curves, only lines, arcs and circles can be picked", "warning");
/** Puts one that's listed on something else. A face beside the edge or corner it's on says which way is out instead. */
async function moveTo(old, p) {
  if (!old || !(isPlace(p) || isSurface(p))) return;
  if (old.frame && p.body?.split(/[:.]/)[0] === old.frame) return physcad.ui.toast("An extrusion can't be placed on itself", "warning");
  const about = await describe(p);
  if (!about) return notCurve();
  const beside = p.type === "face" && ["edge", "vertex"].includes(old.type) && old.body === p.body;
  const next = beside ? { ...old, beside: [p] } : { ...p, ...(old.frame ? { frame: old.frame } : {}) }, key = keyOf(old), was = orients.get(key);
  if (!beside && keyOf(bare(old)) === keyOf(p)) { placingFor = null; return; }
  const orient = beside ? was : { ...was, ...startOn(p, about, isLine(old)) }, name = beside ? names.get(key) : about;
  geometry[geometry.indexOf(old)] = next;
  names.delete(key); orients.delete(key);
  names.set(keyOf(next), name);
  orients.set(keyOf(next), orient);
  if (beside) kept.delete(old.frame); // the same place, another way out: that's a change
  placingFor = null;
  active = null;
  activate(keyOf(next));
}
/** Lists something for a new extrusion in the group, like the active one. */
async function addNew(p) {
  if (!(isPlace(p) || isSurface(p)) || isDraft(p) || dropped.has(keyOf(p))) return;
  const have = listedAs(p);
  if (have) return activate(keyOf(have));
  const about = await describe(p);
  if (!about) return notCurve();
  const like = orients.get(active);
  geometry.push(p);
  names.set(keyOf(p), about);
  orients.set(keyOf(p), { ...like, direction: "out", turn: 0, revolve: 0, lengthFrom: "set", ...startOn(p, about, false) });
  activate(keyOf(p));
}
/** What a click in the model does while extrusions are being changed; true: nothing here. */
async function pickedWhileEditing() {
  const one = picks.length === 1 ? picks[0] : null;
  if (placingFor) { if (one) await moveTo(geometry.find((p) => keyOf(p) === placingFor), one); return; }
  const frame = one && await frameOf(one);
  if (frame) {
    const own = geometry.find((p) => p.frame === frame);
    if (own) activate(keyOf(own));
    else await editFrame(frame);
  } else if (!editing.group) { if (one) await moveTo(geometry[0], one); }
  else if (picking) for (const p of picks) if (!await frameOf(p)) await addNew(p);
}

let adding = Promise.resolve(); // one at a time, in the order picked
function addPicked() {
  adding = adding.then(async () => {
    if (await follow()) {
      pickLines();
      already = pickSet((await physcad.model.selection()).selection ?? []);
      held = true;
    }
    if (already !== null && pickSet(picks) === already) return;
    if (editing) {
      already = null;
      if (picks.length < 2) dropped = new Set();
      return pickedWhileEditing();
    }
    // A whole one, picked under Bodies, is nothing to place another on: it's always to be changed.
    const frame = picks.length === 1 && !geometry.length && (!making || ["body", "feature"].includes(picks[0].type)) && await frameOf(picks[0]);
    if (frame) return editFrame(frame);
    if (!onPicked() || !picking) return;
    already = null;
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
let model = null; // the timeline as it was when the draft was shown, without the draft
let own = null; // and this plugin's features, with it: a change to the model takes it away
const asOwn = (list) => JSON.stringify(list.map(({ id, params, suppressed }) => [id, params, !!suppressed]));
const ownNow = async () => asOwn(await physcad.features.list());
const hasDraft = (features) => features.includes('"draft":true');
// How often in a row it was gone as soon as it showed, as when Undo changes what's picked before it's done. It's tried again, but not for ever.
let lost = 0;
const modelNow = async () => {
  const { timeline } = await physcad.commands.run("document.get", {}, { docId: home });
  return JSON.stringify(timeline.filter((f) => !f.params?.draft).map(({ state, message, bodies, ...rest }) => rest));
};
let draftId = null, showing = null, stale = false, previewing = null, unseen = 0, working = false;
const isDraft = (p) => !!draftId && !!p.body && (p.body === draftId || p.body.startsWith(`${draftId}:`) || p.body.startsWith(`${draftId}.`));
const placing = () => ({
  picks: geometry.map((p) => { const o = orients.get(keyOf(p)); return { ...p, orient: { ...o } }; }),
  corner: $("corner").value,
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
let framed = {}; // the axes of a sketch on the plane picked last: { key, frame }. Getting them takes the preview away
async function wanted() {
  if (!chosen()) return null;
  if (!sketching()) return onPicked() ? geometry.length && !lengthless().length ? placing() : null : held ? null : onOrigin();
  const left = already !== null && pickSet(picks) === already; // selected since before switching here
  if ($("target").value === "existing") {
    const points = left ? [] : pickedPoints();
    return points.length ? { sketch: points[0].sketch, points: points.map((p) => p.ref) } : null;
  }
  const picking = $("plane").value === "pick", plane = picking ? !left && pickedPlane() : $("plane").value;
  if (!plane || (held && !picking)) return null;
  const key = JSON.stringify([home, plane, picking && await whereIs(plane)]);
  if (framed.key !== key) showing = null;
  if (framed.key !== key) framed = { key, frame: await physcad.commands.run("sketchFrame", { plane }, { docId: home }) };
  return framed.frame && { frame: framed.frame };
}
function forget() {
  draftId = showing = model = own = null;
  unseen = 0;
}
async function endPreview() {
  if (!tool) await physcad.features.endPreview(); // a tool took it away, and shows its own
  forget();
}
function preview(again = false) {
  if (editing) return previewEdit();
  if (working) return;
  if (again) showing = null;
  stale = true;
  if (tool) return; // PhysCAD shows one preview at a time, and this would take the tool's away: shown once it's put down
  // One at a time; what changed meanwhile is shown next, all at once.
  previewing ??= (async () => {
    let doc;
    await null; // or, with nothing to do, it would be over before `previewing` is set
    try {
      while (stale && !tool) {
        stale = false;
        doc = home;
        let place = await wanted();
        if (!place) { await endPreview(); continue; }
        const args = { ...read(), ...place }, key = JSON.stringify(args);
        // Selecting something else changes nothing here, unless it's what is placed on that changed.
        if (key === showing && draftId && !onPicked() && !place.sketch) continue;
        const { id, missing, lost: gone } = await physcad.commands.run("extrusionPreview", args, { docId: home });
        showing = key;
        draftId = id;
        unseen = missing;
        model = id || gone ? await modelNow() : null;
        own = id || gone ? await ownNow() : null;
        lost = own && !hasDraft(own) ? lost + 1 : 0;
      }
    } catch (e) {
      // Refused because another document is in front now: the list is about to start again for that one.
      if ((await physcad.document.current().catch(() => null))?.id === doc) await fail(e);
    }
    finally { previewing = null; layout(); }
  })();
}
// ---- The list's order says which extrusion a corner goes by. Rows are dragged with pointer events: a drag of the page's own kind
// may never reach a panel in PhysCAD's window. Alt with an arrow key does the same.
let drag = null; // { p, row, from: where it started, moved }
/** Puts one of the list where another is. */
function moveInList(p, to) {
  const from = geometry.indexOf(p);
  if (from < 0 || to < 0 || to >= geometry.length || to === from) return;
  geometry.splice(from, 1);
  geometry.splice(to, 0, p);
  held = false;
  layout();
  preview();
}
$("picked").addEventListener("pointermove", (e) => {
  if (!drag || (!drag.moved && Math.abs(e.clientY - drag.from) < 5)) return;
  const list = $("picked"), { row } = drag;
  if (!drag.moved) {
    drag.moved = true;
    list.setPointerCapture(e.pointerId); // only now: a click has to reach its row
    row.classList.add("dragged");
    list.classList.add("dragging");
  }
  const box = list.getBoundingClientRect();
  if (e.clientY < box.top + 12) list.scrollTop -= 8;
  else if (e.clientY > box.bottom - 12) list.scrollTop += 8;
  const next = [...list.children].find((li) => { const r = li.getBoundingClientRect(); return li !== row && e.clientY < r.top + r.height / 2; }) ?? null;
  if (next !== row.nextElementSibling) list.insertBefore(row, next);
});
function drop(keep) {
  if (!drag) return;
  const { p, row, moved } = drag, to = [...$("picked").children].indexOf(row);
  drag = null;
  if (!moved) return;
  $("picked").classList.remove("dragging");
  if (keep && to !== geometry.indexOf(p)) moveInList(p, to);
  else layout();
}
$("picked").addEventListener("pointerup", () => drop(true));
$("picked").addEventListener("pointercancel", () => drop(false));
document.documentElement.addEventListener("pointerup", () => drop(false)); // let go beside the list, before it moved
$("corner").addEventListener("change", () => { held = false; layout(); preview(); if (!editing) physcad.storage.set("corner", $("corner").value); });

function showGeometry() {
  $("geometry").hidden = !onPicked();
  $("pick").setAttribute("aria-pressed", String(picking));
  const single = !!editing && !editing.group, fresh = geometry.filter((p) => !p.frame);
  $("pick").hidden = single;
  $("clear").hidden = !!editing && !fresh.length;
  $("clear").title = editing ? "Take the new ones off the list" : "";
  $("count").disabled = !geometry.length;
  $("clear").disabled = !fresh.length;
  const counts = new Map();
  for (const p of geometry) { const { kind } = names.get(keyOf(p)); counts.set(kind, (counts.get(kind) ?? 0) + 1); }
  const [text, toggle] = $("count").children;
  text.textContent = [...counts].map(([kind, n]) => `${n} ${kind}${n > 1 ? "s" : ""}`).join(", ") || (picking ? "Nothing picked" : "Picking is off: press + to pick");
  toggle.textContent = geometry.length ? listed ? " \u00b7 hide the list" : " \u00b7 show the list" : "";
  $("count").setAttribute("aria-expanded", String(listed));
  $("picked").hidden = !listed || !geometry.length;
  if (drag?.moved) return; // the rows stay until it's dropped
  const places = pickedPlaces(), focused = [...$("picked").querySelectorAll("button")].indexOf(document.activeElement);
  $("picked").replaceChildren(...geometry.map((p) => {
    // A face picked with points or edges gets no extrusion of its own, so there's nothing to orient.
    const own = places.includes(p), row = document.createElement("li"), label = document.createElement(own ? "button" : "span"), x = document.createElement("button");
    label.textContent = own ? nameOf(p) : names.get(keyOf(p)).text;
    label.title = own ? `Set the orientation of ${label.textContent}${geometry.length > 1 ? ". Drag it up or down to change the order" : ""}` : `${label.textContent}: says which way is out`;
    if (own) {
      const on = keyOf(p) === active;
      label.className = "item";
      label.setAttribute("aria-pressed", String(on));
      row.classList.toggle("active", on);
      label.addEventListener("click", () => choose(p));
      label.addEventListener("pointerdown", (e) => { if (e.button === 0 && !single && geometry.length > 1) drag = { p, row, from: e.clientY, moved: false }; });
      label.addEventListener("keydown", (e) => {
        const by = e.altKey && { ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (!by || single) return;
        e.preventDefault();
        moveInList(p, geometry.indexOf(p) + by);
        [...$("picked").children][geometry.indexOf(p)]?.children[0].focus();
      });
    }
    x.textContent = "\u00d7";
    x.title = "Remove";
    x.setAttribute("aria-label", `Remove ${label.textContent}`);
    x.addEventListener("click", () => remove([p]));
    row.append(label);
    if (editing) {
      const move = document.createElement("button"), on = keyOf(p) === placingFor;
      move.textContent = "Move";
      move.title = on ? "Leave it where it is" : "Place it on something else: the next thing clicked, another extrusion too";
      move.setAttribute("aria-label", `Move ${label.textContent}`);
      move.setAttribute("aria-pressed", String(on));
      move.addEventListener("click", () => { placingFor = on ? null : keyOf(p); activate(keyOf(p)); already = pickSet(picks); layout(); pickLines(); });
      row.append(move);
    }
    if (!p.frame) row.append(x); // one in the model is deleted there, not here
    return row;
  }));
  $("picked").querySelectorAll("button")[focused]?.focus(); // the rows are made anew, so the keyboard would lose its place
}
$("pick").addEventListener("click", () => { picking = !picking; placingFor = null; already = editing ? pickSet(picks) : null; layout(); pickLines(); if (picking) addPicked(); });
$("clear").addEventListener("click", () => remove(geometry.filter((p) => !p.frame)));
$("count").addEventListener("click", () => { listed = !listed; layout(); });
const isStraight = (p) => !!names.get(keyOf(p)).straight;
/** Those that can't be made or moved: their length is to come from what they're on, which has none. */
const lengthless = () => (onPicked() ? pickedPlaces() : []).filter((p) => !isStraight(p) && (editing ? isMoved(p) && orients.get(keyOf(p)).lengthFrom : $("lengthFrom").value) === "picked");
const NO_LENGTH = " Only straight edges and lines have a length to match: pick those only, or choose Set length.";
const RUNS = { XY: "+Z", XZ: "\u2212Y", YZ: "+X" }; // out of each origin plane
function bodyHint() {
  if (editing) {
    const more = isRejoined() || changes().some((c) => c.id && c.id !== activePick()?.frame);
    return (placingFor ? `Click what to place ${nameOf(geometry.find((p) => keyOf(p) === placingFor))} on: a sketch line, edge, face or origin plane, another extrusion's too.`
      : !editing.group ? "Click a sketch line, edge, face or origin plane to place it there instead. To place it on another extrusion, press Move first."
        : `Click one in the list or the model to change it. ${picking ? "Click a sketch line, edge, face or origin plane to add a frame there to the group." : "Press + to add frames to the group."} Update saves it all.`)
      + (lengthless().length ? NO_LENGTH : "")
      + (more ? " Until then the others that change show over what they are now." : "")
      + (unseen ? " Not every new place can be previewed, but Update puts them there." : "");
  }
  if (!onPicked()) return `The profile is on the ${$("bodyPlane").value} plane with its reference point on the origin, the length along ${RUNS[$("bodyPlane").value]}.`;
  const n = pickedPlaces().length;
  if (!n && lines) return "Click a line of a sketch or an edge of a body. The sketch doesn't have to be open. To pick a face or a plane, set PhysCAD's selection filter to all.";
  if (!n) return `${picking ? "Click" : "Press +, then click"} a face, edge, hole rim, sketch line or point, or origin plane. For a corner, set PhysCAD's selection filter to points.`;
  return `${n > 1 ? "One extrusion is placed on each by its reference point, in the active component. Click one in the list to set its orientation." : "The extrusion is placed there by its reference point, in the active component."}`
    + (unseen ? " What's picked on a curved face can't be previewed, but Create places it." : "")
    + (lengthless().length ? NO_LENGTH : "")
    + (geometry.some((p) => p.type === "vertex" || p.type === "edge") && !geometry.some(isSurface) ? " Pick a face beside it too to choose which way is out." : "");
}
function cornerHint() {
  const runs = "the frame higher in the list runs through, and the lower one is cut";
  return { butt: `Where two meet, ${runs} flat against it.`, coped: `Where two meet, ${runs} to fit round it.`,
    miter: "Where two meet, both are cut at half the angle between them, measured from the frame higher in the list." }[$("corner").value] + " Drag the list to change the order.";
}
function orientHint() {
  if (editing && activePick()?.type === "unknown") return "The reference point stays where it is; the extrusion moves around it.";
  const p = onPicked() && activePick();
  return p && isStraight(p) && $("direction").value !== "flat" ? "Choose Flat to run it along the line or edge." : "";
}

function layout() {
  followPicking();
  showPart();
  const sketch = sketching(), existing = $("target").value === "existing";
  $("outputRow").hidden = !!editing;
  $("details").hidden = $("referencePoint").hidden = !chosen();
  $("orientation").hidden = !chosen() || sketch;
  const unknown = !!editing && activePick()?.type === "unknown";
  const choosing = onPicked() && !unknown; // where the length comes from; otherwise it can only be set
  const p = onPicked() ? activePick() : null;
  // Lying along what it takes its length from, there's no end to choose.
  const spans = !!p && $("lengthFrom").value === "picked" && isStraight(p) && $("direction").value === "flat";
  $("lengthRow").hidden = sketch || (choosing && $("lengthFrom").value !== "set");
  $("lengthFromRow").hidden = !choosing;
  $("alongRow").hidden = sketch || spans;
  $("sketchOptions").hidden = !sketch;
  $("placement").hidden = sketch || (!!editing && !editing.group);
  $("onRow").hidden = !!editing;
  $("scopeRow").hidden = !editing || geometry.length < 2;
  $("bodyOptions").hidden = sketch;
  $("editing").hidden = !editing;
  $("editing").firstElementChild.textContent = editing ? `Editing ${editing.name}` : "";
  const named = namedFrame();
  $("nameRow").hidden = !named;
  if (typing && (typing.id !== named || typing.now !== editing)) saveName(); // before the box shows another's
  if (!typing) {
    $("name").value = editing?.called.get(named) ?? "";
    if (document.activeElement === $("name")) startTyping();
  }
  $("groupNameRow").hidden = $("group").value !== "new";
  $("bodyPlaneRow").hidden = onPicked();
  $("cornerRow").hidden = !onPicked() || (!!editing && !editing.group);
  $("cornerHint").hidden = $("cornerRow").hidden || $("corner").value === "none";
  $("cornerHint").textContent = $("cornerHint").hidden ? "" : cornerHint();
  showGeometry();
  $("directionRow").hidden = $("revolveRow").hidden = !onPicked() || unknown;
  $("bodyHint").textContent = bodyHint();
  $("orientHint").textContent = orientHint();
  $("subject").textContent = $("subject").title = subject();
  $("toAll").hidden = !onPicked() || pickedPlaces().length < 2;
  $("planeRow").hidden = existing;
  const points = pickedPoints().length;
  $("openSketch").hidden = !(sketch && existing && !points && pickedSketch());
  make.textContent = editing ? "Update" : !sketch ? "Create" : existing ? "Insert" : "Create sketch";
  make.disabled = !chosen() || lengthless().length > 0 || (editing ? !anyChange() : onPicked() ? !pickedPlaces().length : sketch && (existing ? !points : $("plane").value === "pick" && !pickedPlane()));
  $("refresh").disabled = working || (!!editing && anyChange()); // it reads those being changed again, so changes would be lost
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
  if (pickable()) pickLines();
  framed = {}; // a face may have moved since
  layout();
  addPicked();
}
physcad.events.on("selectionChanged", (e) => picked(e.picks));

// ---- The frame group new bodies go in. The groups can change elsewhere, so they're read again when the pointer comes here.
$("group").addEventListener("change", () => {
  const value = $("group").value;
  adding = adding.then(async () => {
    if (value && value !== "new") {
      await follow(); // in this document
      const group = (await readGroups()).find((g) => g.id === value);
      if (group?.frames.length) return load(group);
      await physcad.ui.toast("That frame group has no frames any more", "warning");
      return showGroups("");
    }
    if (editing) { await stopEditing(); making = held = true; $("group").value = value; }
    layout();
    if (value === "new") $("groupName").focus();
  }).catch(fail);
});
async function showGroups(chosen = $("group").value) {
  const { groups } = await physcad.commands.run("frameGroups", {});
  const values = [["", "None"], ["new", "New group"], ...groups.map((g) => [g.id, g.name])];
  // Changed in the Frame groups panel, say: read again, unless that would lose changes not saved yet.
  const now = editing?.group && chosen === editing.group && !working && groups.find((g) => g.id === chosen);
  if (now && String(now.frames.map((f) => f.id)) !== String(editing.inGroup) && !anyChange()) adding = adding.then(reload).catch(fail);
  if (JSON.stringify(values) === showGroups.last && chosen === $("group").value) return; // it may be open
  showGroups.last = JSON.stringify(values);
  $("group").replaceChildren(...values.map(([value, text]) => new Option(text, value)));
  $("group").value = values.some(([value]) => value === chosen) ? chosen : "";
  let n = groups.length + 1; // the name it gets without one
  while (groups.some((g) => g.name === `Frame group ${n}`)) n++;
  $("groupName").placeholder = `Frame group ${n}`;
  $("groupNameRow").hidden = $("group").value !== "new";
}
document.documentElement.addEventListener("pointerenter", () => { showGroups().catch(() => {}); refreshSketches().catch(() => {}); if (pickable()) pickLines(); checkModel(); }); // nobody asked for this
/** Makes bodies, in the group chosen. The next ones go in the same group. */
async function create(place, opts) {
  const group = $("group").value, groupName = $("groupName").value.trim();
  const made = await run({ ...place, ...(group ? { group } : {}), ...(group === "new" && groupName ? { groupName } : {}) }, opts);
  if (group === "new" && !made.group) await physcad.ui.toast("A group needs at least two frames, so this one isn't in a group", "warning");
  if (made.group) $("groupName").value = "";
  await showGroups("");
  return made.group;
}

async function insert() {
  const existing = $("target").value === "existing", loops = profileLoops();
  const ends = loops.flat().flatMap((c) => c.line ?? (c.arc ? [c.arc[0], c.arc[2]] : []));
  const args = {
    ...read(),
    curves: loops.flat(),
    channels: referencePoints(loops).filter((p) => p.label === "Channel center").map((p) => p.at),
    corners: outerCorners(loops).filter((at) => !ends.some((p) => samePoint(p, at))), // a curve's end is a point already
    reference: reference.at,
    ...(existing
      ? { sketch: pickedPoints()[0].sketch, points: pickedPoints().map((p) => p.ref) }
      : { plane: $("plane").value === "pick" ? pickedPlane() : $("plane").value }),
  };
  await endPreview();
  await physcad.commands.run("extrusionSketch", args);
  picks = []; // so a second click doesn't put another profile on the same points
  held = true;
}
async function busy(work) {
  await previewing;
  working = true;
  make.disabled = $("refresh").disabled = true;
  try { await work(); }
  catch (e) { await fail(e); }
  finally { make.disabled = false; working = false; layout(); preview(); }
}

async function changed() {
  held = false;
  if (editing) keepOrient();
  layout();
  preview();
}
for (const f of FIELDS) $(f).addEventListener("change", () => { if (f === "along") keepOrient(); changed(); });
// Those of the next pick are kept for next time, but not a line's: that always starts flat.
for (const f of ["direction", "revolve"]) $(f).addEventListener("change", () => {
  if ($("direction").value !== "flat") turned = 0;
  keepOrient();
  layout();
  preview();
  if (!editing) physcad.storage.set(f, starts.other[f]);
});
const REMEMBERED = ["target", "plane", "bodyPlane"];
for (const f of [...Object.keys(DEFAULTS), ...REMEMBERED]) {
  $(f).addEventListener("change", () => { held = false; if (before && f === "lengthFrom") before = ""; if (f === "on" && onPicked()) picking = true; if (f === "on" || f === "output") activate(active); if (editing) keepOrient(); layout(); pickLines(); if (f === "on" || f === "output") addPicked(); else preview(); if (!editing && REMEMBERED.includes(f)) physcad.storage.set(f, $(f).value); });
}
make.addEventListener("click", () => busy(async () => {
  await adding;
  await loading;
  if (!editing && drawing()) { // as the sketch is now
    await refreshSketches();
    if (!section) throw new Error(refused || "Choose a sketch to make the profile from");
  }
  if (sketching()) return insert();
  if (editing) return update();
  if (onPicked() && (await physcad.document.current()).id !== home) { addPicked(); throw new Error("The geometry was picked in another document: pick it again"); }
  await endPreview();
  let group;
  if (onPicked()) group = await create(placing(), { docId: home }); // the picks are that document's
  // XY is how an extrusion is built, so needs no placing.
  else { group = await create($("bodyPlane").value === "XY" ? {} : onOrigin()); held = true; }
  if (onPicked()) { picks = []; remove(geometry); } // so a second click doesn't put another in the same place
  making = false; // clicking one just made changes it
  const made = group && (await readGroups()).find((g) => g.id === group);
  if (made) await load(made); // its frames stay listed, to be changed or added to
}));
async function update() {
  await renaming; // the panel may close after this
  const on = activePick(), { group } = editing;
  const { ids } = await physcad.commands.run("framesUpdate", { items: changes(), ...cornersNow(), ...(group ? { group } : {}) }, { docId: home }).catch((e) => { previewed = "?"; throw e; }); // it took the preview away
  if (!group && editing.frames[0] === physcad.panel.feature?.id) return physcad.panel.close(); // opened from its tile, only for this
  const fresh = geometry.filter((p) => !p.frame).indexOf(on);
  await load(group ? (await readGroups()).find((g) => g.id === group) : { id: null, frames: [{ id: editing.frames[0] }] }, on?.frame ?? ids[fresh]);
}
$("refresh").addEventListener("click", () => busy(async () => {
  await adding;
  if (!editing) await endPreview();
  const { ids, missed } = await physcad.commands.run("framesRefresh", {}, { docId: (await physcad.document.current()).id });
  if (missed.length) await physcad.ui.toast(`${missed.map((f) => f.name).join(", ")} stayed as ${missed.length === 1 ? "it was" : "they were"}: ${missed[0].why}`, "warning");
  if (ids.length || !missed.length) await physcad.ui.toast(ids.length ? `${ids.length} frame${ids.length === 1 ? " was" : "s were"} updated` : "All frames are up to date", "success");
}));
$("openSketch").addEventListener("click", () => physcad.commands.run("sketch.edit", { id: pickedSketch() }).catch(fail));

(async () => {
  const last = await physcad.storage.get("last");
  sections = await physcad.commands.run("frameProfiles").catch((e) => { fail(e); return []; });
  // Two are 40x40 alike: the one of four 20 mm cells is told apart by its series.
  catalog = (await physcad.commands.run("extrusionProfiles", {}).catch((e) => { fail(e); return []; })).map((p) => (p.number === "20-4040" ? { ...p, size: "40x40 20 series" } : p));
  material = (await physcad.storage.get("material")) ?? material;
  await listSketches().catch(() => {}); // no document is open, say
  // The profile last used can be picked again, listed on this computer or not; it isn't chosen already.
  // An extrusion's options are as they were, once that's chosen; one from before they were these gets 80/20's of its size.
  if (last && !isDrawn(last.section)) useParams(last);
  if (bar && choice.size === AS_MADE) {
    const size = bar.series === "20" && barSize() === "40x40" ? "40x40 20 series" : barSize();
    choice.size = catalog.some((p) => p.category === choice.category && p.size === size) ? size : lastSize[choice.category];
  }
  if (choice.size === AS_MADE) choice.size = lastSize[sizeList()];
  look = { ...(look.alloy ? look : { ...look, alloy: DEFAULT_ALLOY[choice.slot] }), ...(look.finish || look.alloy === "FRP" ? {} : { finish: "anodized", color: "silver" }) };
  if (/^#/.test(look.color)) colorCode = look.color;
  section = bar = null;
  showSections([], "");
  reference = { at: [0, 0], label: "Center" };
  show({ ...last, along: "start" }); // the reference point starts afresh
  for (const f of REMEMBERED) $(f).value = (await physcad.storage.get(f)) ?? $(f).value;
  $("corner").value = (await physcad.storage.get("corner")) ?? "none";
  for (const f of ["direction", "revolve"]) starts.other[f] = (await physcad.storage.get(f)) ?? starts.other[f];
  activate();
  picks = (await physcad.model.selection()).selection ?? [];
  // Opened for an extrusion: from its timeline tile, or with it selected. Selecting one doesn't open the panel: that would also
  // happen on a right-click, and what the panel runs as it opens closes PhysCAD's menu.
  // Or for a group, from its tile.
  const tile = physcad.panel.group, group = tile && (await readGroups()).find((g) => g.id === tile.data?.group && g.frames.length);
  if (group) {
    await follow();
    await (adding = adding.then(() => load(group)));
  }
  const id = !group && (physcad.panel.feature?.id ?? (picks.length === 1 ? await frameOf(picks[0]) : null));
  if (id) {
    await follow();
    await (adding = adding.then(() => editFrame(id)));
  }
  layout();
  if (!editing) await showGroups();
  pickLines();
  addPicked();
})().catch(fail);
new ResizeObserver(() => requestAnimationFrame(draw)).observe(svg);
