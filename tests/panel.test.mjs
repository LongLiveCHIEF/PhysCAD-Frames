// Runs the Frames panel's scripts with a stand-in for its page and for PhysCAD, on the sketches of basic.physcad.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import vm from "node:vm";
import { load, plain, read, scriptsOf } from "./load.mjs";

const PROFILE = "+Provide from sketch";
const doc = JSON.parse(read("tests/basic.physcad"));
const triangle = doc.features.find((f) => f.name === "Triangle");
const materials = [
  { id: "aluminum-6061", name: "Aluminum 6061-T6", category: "Metal" }, { id: "oak", name: "Red Oak", category: "Wood" },
  { id: "custom-mine", name: "Mine", category: "Metal" },
];

/** As much of an element as the panel uses. */
class Element {
  constructor(tag = "div") { Object.assign(this, { tag, hidden: false, disabled: false, children: [], on: {}, textContent: "", own: "" }); }
  get options() { return this.children.flatMap((c) => (c.tag === "optgroup" ? c.children : [c])); }
  get value() { return this.tag === "select" ? this.options.find((o) => o.selected)?.value ?? this.options[0]?.value ?? "" : this.own; }
  set value(v) { if (this.tag === "select") for (const o of this.options) o.selected = o.value === v; else this.own = v; }
  replaceChildren(...all) { this.children = all; for (const c of all) c.parent = this; }
  append(...all) { this.children.push(...all); }
  prepend(...all) { this.children.unshift(...all); }
  addEventListener(name, fn) { (this.on[name] ??= []).push(fn); }
  fire(name, event = {}) { for (const fn of this.on[name] ?? []) fn(event); }
  closest() { return (this.row ??= new Element("pc-row")); }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return { width: 316, height: 216 }; }
  getScreenCTM() { return { inverse: () => null }; }
  setAttribute(name, value) { this[name] = value; }
  get firstElementChild() { return this.children[0]; }
  classList = { toggle() {}, add() {}, remove() {} };
  setPointerCapture() {}
  get nextElementSibling() { const all = this.parent.children; return all[all.indexOf(this) + 1] ?? null; }
  insertBefore(row, next) { this.children = this.children.filter((c) => c !== row); this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, row); }
  focus() {}
}

// main.js's own answers about 80/20's profiles and part numbers.
const main = {};
load("src/main.js", { TextDecoder, setInterval() {}, physcad: {
  tx: (text, ...args) => text.replace(/\{(\d+)\}/g, (_, i) => args[i]), plugin: { file: async (name) => new TextEncoder().encode(read(name)) },
  commands: { register: (def) => { main[def.id] = def.run; }, run: async () => null }, features: { list: async () => [] }, document: { current: async () => ({ id: "d1" }) },
  storage: { get: async () => null, set: async () => {} }, events: { on() {} }, ui: { addToolbarButton() {} },
} });

let $, ask, commands, sketches, stored, toasts, tick, timers, events, ended = 0;
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); };
async function open() {
  const elements = {};
  $ = (id) => (elements[id] ??= new Element());
  const html = read("src/panels/panel.html");
  for (const [, tag, id] of html.matchAll(/<([\w-]+)[^>]*? id="(\w+)"/g)) elements[id] = new Element(tag);
  for (const [, id, value] of html.matchAll(/ id="(\w+)"[^>]*? value="([^"]*)"/g)) $(id).value = /^[\d.]+$/.test(value) ? Number(value) : value;
  for (const [, id, options] of html.matchAll(/<select id="(\w+)"[^>]*>(<option.*?)<\/select>/g)) {
    for (const [, value, selected, text] of options.matchAll(/<option value="(\w+)"( selected)?>([^<]*)/g)) $(id).append(Object.assign(new Element("option"), { text, own: value, selected: !!selected }));
  }
  $("editing").append(new Element());
  $("count").append(new Element(), new Element());
  commands = []; timers = []; events = {};
  const answers = {
    "document.get": () => ({ timeline: [...sketches.map(({ id, name, suppressed }) => ({ id, name, suppressed, type: "sketch" })), { id: "f25", type: "extrude", name: "Extrude 1" }] }),
    "sketch.get": ({ sketch }) => sketches.find((s) => s.id === sketch),
    "material.list": () => ({ materials }),
    frameProfiles: () => [{ id: "p", name: "Pipe 2 Std", group: ["AISC", "Pipe", "2 in"] }],
    extrusionProfiles: main.extrusionProfiles, frameProfile: main.frameProfile, extrusionPart: main.extrusionPart,
    frameGroups: () => ({ groups: [] }),
    extrusionPreview: () => ({ id: null, missing: 0 }),
    aluminumExtrusionGenerator: () => ({ id: "f90" }),
    pickLines: () => ({ lines: false }),
    ...ask,
  };
  const context = vm.createContext({
    document: {
      getElementById: $, createElement: (tag) => new Element(tag), querySelectorAll: () => [], documentElement: $("page"), activeElement: null,
    },
    Option: class extends Element { constructor(text, value, _, selected = false) { super("option"); Object.assign(this, { text, own: value, selected }); } },
    DOMPoint: class { constructor(x, y) { this.x = x; this.y = y; } matrixTransform() { return this; } },
    ResizeObserver: class { observe() {} }, requestAnimationFrame() {}, setInterval: (fn, ms) => { timers.push(fn); if (ms === 500) tick = fn; }, setTimeout, console,
    physcad: {
      units: () => "mm", panel: {}, events: { on: (name, fn) => { (events[name] ??= []).push(fn); } },
      storage: { get: async (k) => stored[k], set: async (k, v) => { stored[k] = plain(v); } },
      ui: { toast: async (text) => { toasts.push(text); }, workspace: async () => ask.workspace ?? "model" },
      model: { selection: async () => ({ selection: plain(ask.selected ?? []) }) }, document: { current: async () => ({ id: "d1" }) },
      features: { list: async () => plain(ask.features?.() ?? []), endPreview: async () => { ended++; } },
      commands: { run: async (id, args = {}) => { commands.push([id, plain(args)]); return plain((await answers[id]?.(args)) ?? null); } },
    },
  });
  for (const src of scriptsOf("src/panels/panel.html")) vm.runInContext(read(src), context, { filename: src });
  await settle();
}
async function choose(id, value) { $(id).value = value; $(id).fire("change"); await settle(); }
const names = (id) => $(id).options.map((o) => o.text);
const made = () => commands.filter(([id]) => id === "aluminumExtrusionGenerator").map(([, args]) => args);

beforeEach(async () => {
  sketches = plain(doc.features.filter((f) => f.type === "sketch"));
  stored = {}; toasts = []; ask = {};
  await open();
});

test("the profile list ends with the choice to provide one from a sketch, and its lists show only then", async () => {
  assert.equal(names("group0").at(-1), PROFILE);
  assert.ok($("sketchRow").hidden && $("materialRow").hidden);
  await choose("group0", PROFILE);
  assert.ok(!$("sketchRow").hidden && !$("materialRow").hidden);
  assert.ok($("group1").row.hidden && $("section").row.hidden && $("orientation").hidden && $("make").disabled);
  await choose("group0", "Aluminum extrusion");
  assert.ok($("sketchRow").hidden && $("materialRow").hidden && !$("orientation").hidden);
});

test("every sketch of the document can be chosen, and every material of PhysCAD, by kind", async () => {
  sketches.push({ id: "f99", name: "Off", suppressed: true, entities: [] });
  await choose("group0", PROFILE);
  assert.deepEqual(names("sketch"), ["Choose a sketch", "Basic", "Triangle"]);
  assert.deepEqual($("material").children.map((g) => [g.label, g.children.map((o) => o.value)]), [["Metal", ["aluminum-6061", "custom-mine"]], ["Wood", ["oak"]]]);
  assert.equal($("material").value, "aluminum-6061");
});

test("Triangle becomes a frame of the material chosen, which is remembered", async () => {
  await choose("on", "origin");
  await choose("group0", PROFILE);
  await choose("sketch", triangle.id);
  assert.ok(!$("orientation").hidden && !$("make").disabled);
  await choose("material", "oak");
  $("make").fire("click");
  await settle();
  const [{ section }] = made();
  assert.deepEqual([section.id, section.name, section.material], [`sketch:${triangle.id}`, "Triangle", "oak"]);
  assert.equal(section.loops.flat().length, triangle.entities.length);
  assert.deepEqual(toasts, []);
  await open();
  await choose("group0", PROFILE);
  assert.equal($("material").value, "oak");
});

test("the preview shows all of the sketch, and any of its points can be the reference point", async () => {
  // Far from the profile, so it's only shown if everything is.
  const far = Math.max(...triangle.entities.flatMap((e) => [e.a[0], e.b[0]])) + 100;
  const sketch = sketches.find((s) => s.id === triangle.id), corner = triangle.entities[0].a;
  sketch.entities.push({ kind: "line", a: corner, b: [far, 0], construction: true }, { kind: "point", p: [far, 70] });
  await choose("group0", PROFILE);
  await choose("sketch", triangle.id);
  assert.match($("preview").innerHTML, /class="guide"/);
  const [x, y, w, h] = $("preview").viewBox.split(" ").map(Number);
  const ends = triangle.entities.flatMap((e) => [e.a, e.b]), mid = [0, 1].map((k) => (Math.min(...ends.map((p) => p[k])) + Math.max(...ends.map((p) => p[k]))) / 2);
  for (const at of [...ends, [far, 0], [far, 70]]) {
    const [u, v] = [at[0] - mid[0], at[1] - mid[1]];
    assert.ok(u >= x && u <= x + w && -v >= y && -v <= y + h, `${at} isn't in view`);
    $("preview").fire("click", { clientX: u, clientY: -v });
    await settle();
    $("make").fire("click");
    await settle();
    const { reference } = made().at(-1);
    assert.ok(Math.hypot(reference[0] - u, reference[1] - v) < 1e-5, `${at} can't be used: got ${reference}`);
  }
});

/** What pressing Create gives extrusionSketch, for a profile drawn in a new sketch. */
async function drawn() {
  await choose("output", "sketch");
  await choose("plane", "XY");
  $("make").fire("click");
  await settle();
  return commands.findLast(([id]) => id === "extrusionSketch")[1];
}
const sorted = (pts) => pts.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6 + 0)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

test("an extrusion's sketch has points at its outer corners, which are rounded", async () => {
  await choose("group0", "Aluminum extrusion");
  assert.deepEqual(sorted((await drawn()).corners), [[-10, -10], [-10, 10], [10, -10], [10, 10]]);
});

test("a sketch only gets points at the outer corners where no curve ends", async () => {
  // An L: nothing is at its top right.
  const pts = [[0, 0], [30, 0], [30, 10], [10, 10], [10, 40], [0, 40]];
  sketches.find((s) => s.id === triangle.id).entities = pts.map((a, i) => ({ kind: "line", a, b: pts[(i + 1) % pts.length] }));
  await choose("group0", PROFILE);
  await choose("sketch", triangle.id);
  $("preview").fire("click", { clientX: 15, clientY: -20 });
  await settle();
  const { corners, reference } = await drawn();
  assert.deepEqual(corners, [[15, 20]]);
  assert.deepEqual(reference, [15, 20]);
});

test("a round profile's sketch has points at all four corners of the box around it", async () => {
  sketches.find((s) => s.id === triangle.id).entities = [{ kind: "circle", c: [5, 5], r: 7 }];
  await choose("group0", PROFILE);
  await choose("sketch", triangle.id);
  assert.deepEqual(sorted((await drawn()).corners), [[-7, -7], [-7, 7], [7, -7], [7, 7]]);
});

test("a sketch that can't be a profile says why, and makes nothing", async () => {
  await choose("on", "origin");
  await choose("group0", PROFILE);
  await choose("sketch", sketches.find((s) => s.name === "Basic").id);
  assert.ok(!$("sketchHint").hidden && /gap at|More than two/.test($("sketchHint").textContent));
  assert.ok($("make").disabled && $("orientation").hidden);
  await choose("sketch", triangle.id);
  assert.ok($("sketchHint").hidden && !$("make").disabled);
});

test("a document without sketches says so", async () => {
  sketches = [];
  await choose("group0", PROFILE);
  assert.match($("sketchHint").textContent, /no sketches/);
});

test("a new frame is made from the sketch as it is then", async () => {
  await choose("group0", PROFILE);
  await choose("sketch", triangle.id);
  sketches.find((s) => s.id === triangle.id).entities = [{ kind: "circle", c: [5, 5], r: 7 }];
  $("make").fire("click");
  await settle();
  assert.deepEqual(made()[0].section.loops, [[{ circle: [0, 0, 7] }]]);
});

test("a frame being changed keeps its copy of the profile until the sketch is chosen again", async () => {
  const section = { format: 1, id: `sketch:${triangle.id}`, name: "Triangle", group: [], loops: [[{ circle: [0, 0, 3] }]], material: "oak" };
  ask = {
    selected: [{ type: "face", body: "f50", face: "x" }],
    framePlacements: () => ({ frames: [{ id: "f50", name: "Frame", params: { section, length: 100, along: "start", reference: [0, 0] }, placed: { picks: [{ type: "plane", plane: "XY" }], direction: "out", turn: 0 } }] }),
    framesPreview: () => ({ shown: {}, unseen: 0 }), framesUpdate: () => ({ ids: [] }),
    features: () => [{ id: "f50", name: "Frame", params: { section } }],
  };
  await open();
  assert.equal($("group0").value, PROFILE);
  assert.deepEqual([$("sketch").options.find((o) => o.selected).text, $("material").value], ["Triangle (as in this frame)", "oak"]);
  assert.equal($("make").textContent, "Update");
  assert.ok($("make").disabled); // nothing has changed
  await choose("sketch", triangle.id);
  assert.ok(!$("make").disabled);
  $("make").fire("click");
  await settle();
  const [, { items }] = commands.find(([id]) => id === "framesUpdate");
  assert.equal(items[0].section.loops.flat().length, triangle.entities.length);
  assert.equal(items[0].section.material, "oak");
});

const one = (name = "Frame 1", params = { profile: "t", series: "20", columns: 1, rows: 1, bore: 4.2, length: 100, along: "start", reference: [0, 0] }) => ({
  selected: [{ type: "face", body: "f50", face: "x" }],
  framePlacements: () => ({ frames: [{ id: "f50", name, params, placed: { picks: [{ type: "plane", plane: "XY" }], direction: "out", turn: 0 } }] }),
  framesPreview: () => ({ shown: {}, unseen: 0 }), framesUpdate: () => ({ ids: [] }),
  features: () => [{ id: "f50", name, params }],
});
const lying = (placed) => ({ ...one(), framePlacements: () => ({ frames: [{ id: "f50", name: "Frame 1", params: one().features()[0].params, placed: { picks: [{ type: "plane", plane: "XY" }], ...placed } }] }) });
const updated = async () => { $("make").fire("click"); await settle(); return commands.findLast(([id]) => id === "framesUpdate")[1].items[0]; };

test("one that lay turned before there was a revolve keeps that, until another direction is chosen", async () => {
  ask = lying({ direction: "flat", turn: 90 });
  await open();
  assert.equal($("revolve").value, 0);
  assert.ok($("make").disabled);
  $("revolve").value = 45;
  $("revolve").fire("change");
  let { direction, turn, revolve } = await updated();
  assert.deepEqual([direction, turn, revolve], ["flat", 90, 45]);
  await open();
  for (const value of ["out", "flat"]) { $("direction").value = value; $("direction").fire("change"); }
  ({ direction, turn, revolve } = await updated());
  assert.deepEqual([direction, turn, revolve], ["flat", 0, 0]);
});

test("the turn of one that stands shows as its revolve", async () => {
  ask = lying({ direction: "in", turn: 30 });
  await open();
  assert.equal($("revolve").value, 30);
  assert.ok($("make").disabled);
});

async function type(name) { $("name").fire("focus"); $("name").value = name; $("name").fire("blur"); await settle(); }
const renames = () => commands.filter(([id]) => id === "feature.rename").map(([, args]) => args);

test("one frame can be renamed, without Update", async () => {
  assert.ok($("nameRow").hidden); // nothing is being changed
  ask = one();
  await open();
  assert.ok(!$("nameRow").hidden);
  assert.equal($("name").value, "Frame 1");
  await type("  Left leg ");
  assert.deepEqual(renames(), [{ id: "f50", name: "Left leg" }]);
  assert.equal($("name").value, "Left leg");
  assert.equal($("editing").firstElementChild.textContent, "Editing Left leg");
  assert.ok($("make").disabled);
});

test("the panel opens on the frame that is selected, but not on one of several or on another body", async () => {
  const face = (body) => ({ type: "face", body, face: "x" });
  ask = one();
  await open();
  assert.equal($("make").textContent, "Update");
  for (const selected of [[], [face("f50"), face("f51")], [face("plate")]]) {
    ask = { ...one(), selected };
    await open();
    assert.equal($("make").textContent, "Create");
  }
});

test("an empty name, or the one it has, changes nothing", async () => {
  ask = one();
  await open();
  await type(" ");
  assert.equal($("name").value, "Frame 1");
  await type("Frame 1");
  assert.deepEqual(renames(), []);
});

test("a rename that fails says why, and the name goes back", async () => {
  ask = { ...one(), "feature.rename": () => { throw new Error("No"); } };
  await open();
  await type("Left leg");
  assert.deepEqual(toasts, ["No"]);
  assert.equal($("name").value, "Frame 1");
});

test("a rename comes before an update, and leaves its changes to be saved", async () => {
  ask = one();
  await open();
  await choose("length", 200);
  await type("Left leg");
  assert.ok(!$("make").disabled);
  assert.equal(commands.filter(([id]) => id === "framesUpdate").length, 0);
  assert.equal(commands.filter(([id]) => id === "framesPreview").length, 2); // shown again after it
  $("name").fire("focus"); $("name").value = "Right leg"; $("name").fire("blur"); $("make").fire("click");
  await settle();
  const order = commands.map(([id]) => id);
  assert.ok(order.lastIndexOf("feature.rename") < order.indexOf("framesUpdate"));
});

test("a name changed in the timeline shows, but not over one being typed", async () => {
  ask = one();
  await open();
  const { params } = ask.features()[0];
  ask.features = () => [{ id: "f50", name: "Post", params }];
  $("name").fire("focus"); $("name").value = "Le";
  await tick(); await settle();
  assert.equal($("name").value, "Le");
  $("name").value = ""; $("name").fire("blur");
  assert.equal($("name").value, "Post");
});

/** Two frames in a group: one on a plane, and one that it isn't known of what it's on. */
function group() {
  const base = one(), [{ params }] = base.features(), called = { f50: "Frame 1", f51: "Frame 2" };
  const frames = () => Object.entries(called).map(([id, name]) => ({ id, name, params }));
  return {
    ...base, features: frames,
    framePlacements: () => ({ frames: frames().map((f) => ({ ...f, placed: f.id === "f50" ? { picks: [{ type: "plane", plane: "XY" }], direction: "out", turn: 0 } : null })) }),
    frameGroups: () => ({ groups: [{ id: "g1", name: "Legs", frames: frames(), others: 0 }] }),
    "feature.rename": ({ id, name }) => { called[id] = name; },
  };
}
const items = () => $("picked").children.map((li) => li.children[0]);

test("in a group, the frame that's shown can be renamed", async () => {
  ask = group();
  await open();
  assert.ok(!$("nameRow").hidden);
  assert.equal($("name").value, "Frame 1");
  items()[1].fire("click");
  await settle();
  assert.equal($("name").value, "Frame 2");
  await type("Brace");
  assert.deepEqual(renames(), [{ id: "f51", name: "Brace" }]);
  assert.match($("subject").textContent, /^2\. Brace \u00b7 not known/);
  assert.equal($("editing").firstElementChild.textContent, "Editing Legs"); // still the group's
  items()[0].fire("click");
  await settle();
  assert.equal($("name").value, "Frame 1");
});

test("choosing another frame while a name is typed renames the one it was typed for", async () => {
  ask = group();
  await open();
  $("name").fire("focus"); $("name").value = "Post";
  items()[1].fire("click"); // before the box is left, as a click in the model can be
  await settle();
  assert.equal($("name").value, "Frame 2");
  $("name").fire("blur");
  await settle();
  assert.deepEqual(renames(), [{ id: "f50", name: "Post" }]);
  assert.equal($("name").value, "Frame 2");
});

/** Drags an item of the list to where another is: in this stand-in each row is 20 high. */
async function dragItem(from, to) {
  const list = $("picked");
  const place = () => list.children.forEach((li) => { li.getBoundingClientRect = () => ({ top: list.children.indexOf(li) * 20, height: 20 }); });
  place();
  items()[from].fire("pointerdown", { button: 0, clientY: from * 20 + 10 });
  list.fire("pointermove", { pointerId: 1, clientY: to * 20 + (to > from ? 19 : 1) });
  list.fire("pointerup");
  await settle();
}
const updates = () => commands.filter(([id]) => id === "framesUpdate").map(([, args]) => args);

test("a group's corner type and order can be changed, and are saved with Update", async () => {
  ask = group();
  await open();
  assert.ok(!$("cornerRow").hidden && $("cornerHint").hidden && $("make").disabled);
  assert.equal($("corner").value, "none");
  await choose("corner", "miter");
  assert.ok(!$("make").disabled && !$("cornerHint").hidden);
  const shown = commands.findLast(([id]) => id === "framesPreview")[1];
  assert.deepEqual([shown.items, shown.corner, shown.order], [[], "miter", ["f50", "f51"]]);
  await dragItem(1, 0);
  assert.match(items()[0].textContent, /^1\. Frame 2/);
  $("make").fire("click");
  await settle();
  assert.deepEqual(updates(), [{ items: [], corner: "miter", order: ["f51", "f50"], group: "g1" }]);
  assert.equal(stored.corner, undefined); // that's for new ones
});

test("a group opens in the order its corners go by, and only what isn't joined so is a change", async () => {
  const joined = (set, ranks) => {
    const base = group(), { frames } = base.framePlacements();
    frames.forEach((f, i) => { f.params = { ...f.params, corners: { type: "coped", set: set[i], rank: ranks[i] }, trims: [] }; });
    return { ...base, framePlacements: () => ({ frames }), features: () => frames };
  };
  ask = joined(["s", "s"], [1, 0]);
  await open();
  assert.equal($("corner").value, "coped");
  assert.match(items()[0].textContent, /^1\. Frame 2/);
  assert.ok($("make").disabled);
  await dragItem(0, 1);
  assert.ok(!$("make").disabled);
  await dragItem(1, 0);
  assert.ok($("make").disabled);
  ask = joined(["s", "t"], [0, 0]); // one came from somewhere else
  await open();
  assert.ok(!$("make").disabled);
});

test("one frame by itself has no corners, and a click isn't a drag", async () => {
  ask = one();
  await open();
  assert.ok($("cornerRow").hidden);
  ask = group();
  await open();
  items()[1].fire("pointerdown", { button: 0, clientY: 30 });
  $("picked").fire("pointermove", { pointerId: 1, clientY: 32 });
  $("picked").fire("pointerup");
  items()[1].fire("click");
  await settle();
  assert.equal($("name").value, "Frame 2");
  assert.match(items()[0].textContent, /Frame 1|plane/);
});

test("a reference point chosen is every frame's, the same place on a profile of another size", async () => {
  const base = group(), { frames } = base.framePlacements();
  frames[1].params = { ...frames[1].params, series: "40", bore: 6.8 };
  ask = { ...base, framePlacements: () => ({ frames }), features: () => frames };
  await open();
  $("preview").fire("click", { clientX: 10, clientY: -10 });
  await settle();
  $("make").fire("click");
  await settle();
  assert.deepEqual(updates()[0].items.map((i) => [i.id, i.reference]), [["f50", [10, 10]], ["f51", [20, 20]]]);
});

/** Has these selected in the model, once the list takes them. */
async function pick(...picks) {
  await new Promise((done) => setTimeout(done, 200)); // while a preview is being taken away, nothing is picked
  for (const fn of events.selectionChanged) fn({ picks });
  await settle();
}
const starting = () => ["on", "output", "lengthFrom"].map((id) => $(id).value);

test("a new frame always starts with the defaults, whatever was used last", async () => {
  assert.deepEqual(starting(), ["picked", "body", "picked"]);
  await choose("on", "origin");
  await choose("lengthFrom", "set");
  await choose("output", "sketch");
  await open();
  assert.deepEqual(starting(), ["picked", "body", "picked"]);
  stored = { on: "origin", output: "sketch", lengthFrom: "set" }; // as earlier versions kept them
  await open();
  assert.deepEqual(starting(), ["picked", "body", "picked"]);
});

test("the default comes first, except that dimensions go by size", async () => {
  const rows = [...read("src/panels/panel.html").matchAll(/<pc-segmented id="(\w+)" value="(\w+)"><button value="(\w+)"/g)];
  assert.equal(rows.length, read("src/panels/panel.html").match(/<pc-segmented/g).length);
  for (const [, id, value, first] of rows) assert.equal(first, value, id);
  assert.equal(names("corner")[0], "None");
  await choose("group0", "Aluminum extrusion");
  assert.deepEqual($("size").options.slice(0, 3).map((o) => o.value), ["10x10", "15x15", "20x20"]);
  assert.equal($("size").value, "20x20");
  assert.equal($("alloy").options[0].value, "6005A-T61");
  await choose("slot", "v");
  assert.equal($("alloy").options[0].value, "6063-T5");
});

test("Length shows only for Set length, and on the origin", async () => {
  await choose("group0", "Aluminum extrusion");
  const shown = () => ["lengthFromRow", "lengthRow"].map((id) => !$(id).hidden);
  assert.deepEqual(shown(), [true, false]); // before anything is picked
  await choose("lengthFrom", "set");
  assert.deepEqual(shown(), [true, true]);
  await choose("lengthFrom", "picked");
  await choose("on", "origin");
  assert.deepEqual(shown(), [false, true]);
});

test("something without a length can't be used with Picked edges", async () => {
  await choose("group0", "Aluminum extrusion");
  await pick({ type: "plane", plane: "XY" });
  assert.ok($("make").disabled && $("lengthRow").hidden);
  assert.match($("bodyHint").textContent, /choose Set length/);
  assert.equal(previews(), 0);
  await choose("lengthFrom", "set");
  assert.ok(!$("make").disabled && !$("lengthRow").hidden);
  assert.doesNotMatch($("bodyHint").textContent, /choose Set length/);
  assert.equal(previews(), 1);
  assert.equal((await create()).matchLength, false);
});

test("new frames share a reference point, and are joined in the list's order", async () => {
  const plane = (name) => ({ type: "plane", plane: name });
  await choose("group0", "Aluminum extrusion");
  await choose("lengthFrom", "set");
  await choose("corner", "butt");
  assert.equal(stored.corner, "butt");
  await new Promise((done) => setTimeout(done, 200)); // while a preview is being taken away, nothing is picked
  for (const fn of events.selectionChanged) fn({ picks: [plane("XY"), plane("XZ")] });
  await settle();
  $("preview").fire("click", { clientX: 10, clientY: -10 });
  await settle();
  await dragItem(1, 0);
  $("make").fire("click");
  await settle();
  const [{ picks, corner, reference }] = made();
  assert.deepEqual([picks.map((p) => p.plane), corner, reference, picks.some((p) => p.orient.reference)], [["XZ", "XY"], "butt", [10, 10], false]);
});

const previews = () => commands.filter(([id]) => id === "extrusionPreview").length;
const drafted = (length) => [{ id: "f9", name: "Preview", params: { length, draft: true } }];

test("while a preview shows and geometry is picked, no command runs on a timer: it would close PhysCAD's right-click menus", async () => {
  ask = { extrusionPreview: () => ({ id: "f9", missing: 0 }), features: () => drafted(100) };
  await open();
  await choose("on", "origin");
  await choose("group0", "Aluminum extrusion");
  assert.ok(previews());
  for (const on of ["origin", "picked"]) {
    await choose("on", on);
    commands = [];
    for (let i = 0; i < 3; i++) { for (const fn of timers) fn(); await settle(); }
    assert.deepEqual(commands, []);
  }
});

test("a preview is shown again once the model has changed under it", async () => {
  let list = drafted(100), timeline = "a";
  ask = { extrusionPreview: () => ({ id: "f9", missing: 0 }), features: () => list, "document.get": () => ({ timeline: [{ id: timeline }, ...list] }) };
  await open();
  await choose("on", "origin");
  await choose("group0", "Aluminum extrusion");
  let before = previews();
  list = []; // any change to the model takes it away
  await tick(); await settle();
  assert.equal(previews(), before + 1);
  list = drafted(100);
  await tick(); await settle();
  before = previews();
  timeline = "c"; // something else was changed, with a tool
  for (const fn of events.toolChanged) fn({ tool: null });
  await settle();
  assert.equal(previews(), before + 1);
});

test("a preview that's gone as soon as it shows is asked for again, but not for ever", async () => {
  let list = [];
  ask = { extrusionPreview: () => ({ id: null, missing: 0, lost: true }), features: () => list, "document.get": () => ({ timeline: [] }) };
  await open();
  await choose("on", "origin");
  await choose("group0", "Aluminum extrusion");
  const before = previews();
  for (let i = 0; i < 6; i++) { await tick(); await settle(); }
  assert.equal(previews(), before + 2);
  ask.extrusionPreview = () => { list = drafted(100); return { id: "f9", missing: 0 }; };
  await open();
  await choose("on", "origin");
  await choose("group0", "Aluminum extrusion");
  list = [];
  await tick(); await settle();
  assert.equal(list.length, 1);
});

test("a preview comes back in an open sketch too, as after dragging a point, but not in CAM or a drawing", async () => {
  let list = [];
  ask = { extrusionPreview: () => { list = drafted(100); return { id: "f9", missing: 0 }; }, features: () => list, "document.get": () => ({ timeline: [] }) };
  await open();
  await choose("on", "origin");
  await choose("group0", "Aluminum extrusion");
  for (const [workspace, shown] of [["sketch", 1], ["cam", 0], ["drawing", 0], ["model", 1]]) {
    ask.workspace = workspace;
    list = [];
    await tick(); await settle();
    assert.equal(list.length, shown, workspace);
  }
});

test("a preview that shows later than asked for is still taken away", async () => {
  let list = [];
  ask = { extrusionPreview: () => ({ id: null, missing: 0, lost: true }), features: () => list, "document.get": () => ({ timeline: [] }) };
  await open();
  await choose("group0", "Aluminum extrusion");
  list = drafted(100);
  const before = previews();
  await tick(); await settle();
  assert.equal(previews(), before); // it's the one asked for
  ended = 0;
  await choose("on", "picked"); // nothing is
  assert.equal(ended, 1);
});

test("no preview is asked for while a tool is in use, as it would take the tool's away: it shows once that's put down", async () => {
  ask = { extrusionPreview: () => ({ id: "f9", missing: 0 }), features: () => drafted(100) };
  await open();
  await choose("on", "origin");
  await choose("group0", "Aluminum extrusion");
  const before = previews();
  for (const fn of events.toolChanged) fn({ tool: "primitive" });
  await choose("bodyPlane", "XZ");
  assert.equal(previews(), before);
  for (const fn of events.toolChanged) fn({ tool: null });
  await settle();
  assert.equal(previews(), before + 1);
});

test("there's nothing left to save, import or export profiles with", () => {
  assert.doesNotMatch(read("src/panels/panel.html") + read("src/panels/panel.js"), /[Yy]our own profiles|FrameProfile"|physcad\.files|\b(Import|Export|Share)/);
});

/** Creates what the panel shows, and gives its settings. */
async function create() { $("make").fire("click"); await settle(); return made().at(-1); }

/** The rows of the picker that show, and what is chosen in them. */
const LISTS = ["size", "weight", "surface", "open", "bend", "alloy", "finish", "color"];
const picked = () => Object.fromEntries(LISTS.filter((id) => !$(id).row?.hidden && $(id).options.length).map((id) => [id, $(id).value]));
const number = () => $("partHint").textContent.match(/^Part number (\S+):/)?.[1];

test("a T-slot extrusion is a profile of 80/20's, with the default alloy and finish", async () => {
  await choose("group0", "Aluminum extrusion");
  const args = await create();
  assert.deepEqual([args.section.id, args.alloy, args.finish, args.color, "bore" in args], ["8020:20-2020", "6005A-T61", "anodized", "silver", false]);
  assert.deepEqual([$("slot").value, $("category").value, picked()], ["t", "Metric", { size: "20x20", open: "4", alloy: "6005A-T61", finish: "anodized", color: "silver" }]);
  assert.equal(number(), "20-2020");
});

test("the part number line says that a sketch gets only the shape", async () => {
  await choose("group0", "Aluminum extrusion");
  assert.doesNotMatch($("partHint").textContent, /sketch/);
  await choose("output", "sketch");
  assert.match($("partHint").textContent, /^Part number 20-2020: .* A sketch gets only the shape/);
});

test("each category has its own sizes, and finds the one chosen last again", async () => {
  await choose("group0", "Aluminum extrusion");
  await choose("size", "40x80");
  await choose("category", "Fractional");
  assert.deepEqual($("size").options.map((o) => o.value), ["1x.5", "1x1", "1x2", "1x3", "1.5x.75", "1.5x1.5", "1.5x3", "1.5x4.5", "2x.5", "2x2", "2x4", "3x.75", "3x3", "3x6"]);
  assert.equal(number(), "1010");
  await choose("size", "1.5x3");
  await choose("category", "Metric");
  assert.equal(number(), "40-4080");
  await choose("category", "Fractional");
  assert.equal(number(), "1530");
});

test("a choice that doesn't go with the others takes the nearest real profile, and its list says what else changes", async () => {
  await choose("group0", "Aluminum extrusion");
  await choose("category", "Fractional");
  await choose("size", "1.5x1.5");
  await choose("surface", "smooth");
  assert.equal(number(), "1515-S");
  assert.deepEqual(names("open"), ["4", "3 (lite)", "2 opposite (lite)", "2 adjacent (lite)", "1 (lite)"]);
  await choose("open", "3");
  assert.deepEqual([number(), $("weight").value, $("surface").value], ["1503-LS", "lite", "smooth"]);
  await choose("bend", "quarter round");
  assert.deepEqual([number(), $("open").value], ["1517-LS", "2 adjacent"]);
  await choose("bend", "45° cut");
  assert.deepEqual([number(), $("surface").value], ["1547", "grooved"]);
  await choose("weight", "standard");
  assert.deepEqual([number(), $("open").value, $("bend").value], ["1515", "4", "square"]);
});

test("every option in every list gives a profile that has it", async () => {
  await choose("group0", "Aluminum extrusion");
  for (const category of ["Fractional", "Metric"]) {
    await choose("category", category);
    for (const { value: size } of [...$("size").options]) {
      await choose("size", size);
      for (const key of ["weight", "surface", "open", "bend"]) for (const { value } of [...$(key).options]) {
        await choose(key, value);
        assert.deepEqual([$("size").value, $(key).value], [size, value]);
      }
    }
  }
  assert.deepEqual(toasts, []);
});

test("every profile of the catalog can be reached by choosing what it has", async () => {
  await choose("group0", "Aluminum extrusion");
  for (const p of plain(await main.extrusionProfiles({}))) {
    if (p.number.includes("FRP")) continue;
    await choose("category", p.category);
    await choose("size", p.number === "20-4040" ? "40x40 20 series" : p.size);
    for (const [key, value] of [["open", p.open], ["bend", p.corner ?? "square"], ["weight", p.weight], ["surface", p.surface]]) if (value && $(key).options.some((o) => o.value === value)) await choose(key, value);
    assert.match(number(), new RegExp(`^${p.number}$`));
  }
});

test("FRP is only for 1.5x1.5 in, has no finish, and goes with another choice", async () => {
  await choose("group0", "Aluminum extrusion");
  assert.ok(!$("alloy").options.some((o) => o.value === "FRP"));
  await choose("category", "Fractional");
  await choose("size", "1.5x1.5");
  await choose("alloy", "FRP");
  const { section, alloy, ...args } = await create();
  assert.deepEqual([section.id, alloy, "finish" in args, "color" in args], ["8020:1515FRP-Black", "FRP", false, false]);
  assert.ok($("finish").row.hidden && $("color").row.hidden);
  await choose("alloy", "6061-T6");
  assert.deepEqual([number(), $("alloy").value, $("finish").value], ["1515-S", "6061-T6", "anodized"]);
});

test("finishes: anodized in named colors or a color code, powder coat by code, the others without", async () => {
  await choose("group0", "Aluminum extrusion");
  await choose("color", "black");
  assert.equal(number(), "20-2020-Black-FB");
  await choose("color", "code");
  assert.ok(!$("colorCodeRow").hidden);
  await choose("colorCode", "FF8800");
  let args = await create();
  assert.deepEqual([args.finish, args.color, number()], ["anodized", "#ff8800", "20-2020"]);
  await choose("colorCode", "orange");
  assert.equal(toasts.length, 1);
  assert.equal($("colorCode").value, "#ff8800");
  await choose("finish", "powder coat");
  args = await create();
  assert.deepEqual([args.finish, args.color, $("color").row.hidden], ["powder coat", "#ff8800", true]);
  await choose("finish", "brushed");
  args = await create();
  assert.deepEqual([args.finish, "color" in args, $("colorCodeRow").hidden], ["brushed", false, true]);
});

test("V-slot has its own sizes with the C-beam, and MakerBeam is with the metric T-slots", async () => {
  await choose("group0", "Aluminum extrusion");
  await choose("slot", "v");
  assert.ok($("categoryRow").hidden && !$("boreRow").hidden);
  assert.deepEqual(names("size"), ["20x20 mm", "20x40 mm", "20x60 mm", "20x80 mm", "40x40 mm", "40x80 mm C-beam"]);
  assert.deepEqual([(await create()).alloy, number()], ["6063-T5", "V-SLOT-2020"]);
  await choose("size", "C-beam");
  let args = await create();
  assert.deepEqual([args.profile, args.series, args.columns, args.cBeam, "rows" in args, args.bore, number()], ["v", "20", 4, true, false, 4.2, "C-BEAM-4080"]);
  await choose("slot", "t");
  assert.deepEqual([(await create()).alloy, $("boreRow").hidden], ["6005A-T61", true]);
  await choose("size", "15x15");
  args = await create();
  assert.deepEqual([args.profile, args.series, args.columns, args.rows, args.bore, number()], ["t", "15", 1, 1, 2.55, "MAKERBEAM-XL-1515"]);
});

test("the options used last are there again, also from before there were these", async () => {
  await choose("group0", "Aluminum extrusion");
  stored.last = { section: await main.frameProfile({ id: "8020:1502-LS" }), alloy: "6061-T6", finish: "powder coat", color: "#123456", length: 100, along: "start", reference: [0, 0] };
  await open();
  await choose("group0", "Aluminum extrusion");
  assert.deepEqual([number(), $("alloy").value, $("finish").value, $("colorCode").value], ["1502-LS", "6061-T6", "powder coat", "#123456"]);
  stored.last = { profile: "t", series: "15in", columns: 1, rows: 2, bore: 6.655, length: 100, along: "start", reference: [0, 0] };
  await open();
  await choose("group0", "Aluminum extrusion");
  assert.deepEqual([number(), $("alloy").value], ["1530", "6005A-T61"]);
});

test("the reference points of a C-beam are in its own slots", async () => {
  await choose("group0", "Aluminum extrusion");
  await choose("slot", "v");
  await choose("size", "C-beam");
  const { channels, corners } = await drawn();
  assert.equal(channels.length, 14);
  assert.ok(channels.some(([x, y]) => x === -10 && y === 0) && channels.some(([x, y]) => x === 20 && y === 10));
  assert.deepEqual(sorted(corners), [[-40, -20], [-40, 20], [40, -20], [40, 20]]);
});

test("a catalog profile's reference points are its slots, and none are on its grooves", async () => {
  await choose("group0", "Aluminum extrusion");
  await choose("category", "Fractional");
  assert.deepEqual(sorted((await drawn()).channels), [[-12.7, 0], [0, -12.7], [0, 12.7], [12.7, 0]]);
  const dots = () => $("preview").innerHTML.match(/class="dot"/g).length, grooved = dots();
  await choose("surface", "smooth");
  assert.ok(grooved <= dots(), `${grooved} with grooves, ${dots()} without`);
});

const G = (frames) => ({ ...one(), selected: [], frameGroups: () => ({ groups: [{ id: "g", name: "G", frames: frames.map(({ id, name }) => ({ id, name })) }] }), framePlacements: () => ({ frames }), features: () => frames });
test("a frame made before shows as it is, also after others, and looking changes nothing", async () => {
  const old = one().framePlacements().frames[0], own = { length: 100, along: "start", reference: [0, 0], profile: "v" };
  const frames = [
    { ...old, id: "f51", name: "C", params: { ...own, series: "20", columns: 4, cBeam: true, bore: 4.2 } },
    { ...old, id: "f52", name: "Big", params: { ...own, series: "45", columns: 1, rows: 2, bore: 10 } },
    { ...old, id: "f53", name: "Fractional", params: { ...own, profile: "t", series: "15in", columns: 2, rows: 1, bore: 6.655 } },
    { ...old, id: "f54", name: "Real", params: { ...own, profile: undefined, section: await main.frameProfile({ id: "8020:1530-S" }), alloy: "6063-T6", finish: "polished" } },
    { ...old, name: "Old" },
  ].map(plain);
  ask = G(frames);
  await open();
  await choose("group", "g");
  const shows = () => [$("slot").value, $("size").options.find((o) => o.value === $("size").value).text, $("alloy").value, $("finish").value];
  assert.deepEqual(shows(), ["v", "40x80 mm C-beam", "", ""]);
  const expected = [["v", "45x90 mm (as in this frame)", "", ""], ["t", "3x1.5 in (as in this frame)", "", ""], ["t", "1.5x3 in", "6063-T6", "polished"], ["t", "20x20 mm (as in this frame)", "", ""]];
  for (const [i, want] of expected.entries()) {
    $("picked").children[i + 1].children[0].fire("click");
    await settle();
    assert.deepEqual(shows(), want);
  }
  assert.ok($("make").disabled);
});

test("for all frames, a new finish leaves their profiles, and a new profile their finishes", async () => {
  const old = one().framePlacements().frames[0], own = { length: 100, along: "start", reference: [0, 0] };
  const frames = [
    { ...old, id: "f51", name: "A", params: { section: await main.frameProfile({ id: "8020:1515" }), alloy: "6063-T6", finish: "anodized", color: "silver", ...own } },
    { ...old, id: "f52", name: "B", params: { section: await main.frameProfile({ id: "8020:1530" }), alloy: "6061-T6", finish: "brushed", ...own } },
  ].map(plain);
  ask = G(frames);
  await open();
  await choose("group", "g");
  $("scope").value = "all";
  await choose("color", "black");
  $("make").fire("click");
  await settle();
  const items = () => commands.findLast(([id]) => id === "framesUpdate")[1].items.map((i) => [i.section.part.number, i.alloy, i.finish, i.color]);
  assert.deepEqual(items(), [["1515", "6063-T6", "anodized", "black"], ["1530", "6061-T6", "anodized", "black"]]);
  $("scope").value = "all";
  await choose("surface", "smooth");
  $("make").fire("click");
  await settle();
  assert.deepEqual(items(), [["1515-S", "6063-T6", "anodized", "silver"], ["1515-S", "6061-T6", "brushed", undefined]]);
});

test("the length is below where it comes from", () => {
  const html = read("src/panels/panel.html");
  assert.ok(html.indexOf('id="lengthFromRow"') < html.indexOf('id="lengthRow"'));
});

test("Refresh places the frames again, and says how many changed or why one couldn't be", async () => {
  const answer = { ids: ["f1", "f2"], missed: [] };
  ask = { framesRefresh: () => answer };
  await open();
  assert.ok(!$("refresh").disabled);
  const press = async () => { toasts = []; $("refresh").fire("click"); await settle(); return toasts; };
  assert.deepEqual(await press(), ["2 frames were updated"]);
  answer.ids = [];
  assert.deepEqual(await press(), ["All frames are up to date"]);
  answer.missed = [{ id: "f3", name: "Frame 3", why: "gone" }];
  assert.deepEqual(await press(), ["Frame 3 stayed as it was: gone"]);
  assert.ok(!$("refresh").disabled);
});

test("a standard's profiles are each listed with a picture, and choosing one takes its first size", async () => {
  const all = (await main.frameProfiles({})).filter((p) => p.group[0] === "AISC");
  ask = { frameProfiles: () => all };
  await open();
  await choose("group0", "AISC");
  assert.deepEqual(names("group1").slice(0, 4), ["Choose a profile", "C-shape", "HP-shape", "L-angle"]);
  assert.ok($("section").row.hidden && $("orientation").hidden);
  $("shape").fire("click");
  await settle();
  assert.equal($("shapes").children.length, 14);
  assert.ok($("shapes").children.every((item) => /<path [^>]*d="M/.test(item.children[0].innerHTML)));
  await choose("group1", "W-shape");
  assert.deepEqual([$("shape").value, $("listedSize").value, $("section").value], ["W-shape", "W4x13", "aisc-w:W4x13"]);
  assert.ok(!$("orientation").hidden);
  await choose("section", "aisc-w:W8x31");
  $("make").fire("click");
  await settle();
  assert.equal(made().at(-1).section.name, "W8x31");
});

test("a frame made when a type had another name shows under the one it has now", async () => {
  const section = { ...plain(await main.frameProfile({ id: "aisc-hss-square:2x2:1/8" })), group: ["AISC", "Square tube (HSS)", "2 in x 2 in"] };
  stored = { last: { section, length: 100 } };
  ask = { frameProfiles: main.frameProfiles };
  await open();
  await choose("group0", "AISC");
  assert.ok(!names("group1").includes("Square tube (HSS)"));
});
