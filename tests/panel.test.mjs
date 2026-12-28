// Runs the Frames panel's scripts with a stand-in for its page and for PhysCAD, on the sketches of basic.physcad.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import vm from "node:vm";
import { plain, read, scriptsOf } from "./load.mjs";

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

let $, ask, commands, sketches, stored, toasts, tick, timers, events;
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
      ui: { toast: async (text) => { toasts.push(text); }, workspace: async () => "model" },
      model: { selection: async () => ({ selection: plain(ask.selected ?? []) }) }, document: { current: async () => ({ id: "d1" }) },
      features: { list: async () => plain(ask.features?.() ?? []), endPreview: async () => {} },
      commands: { run: async (id, args = {}) => { commands.push([id, plain(args)]); return plain(answers[id]?.(args) ?? null); } },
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

test("new frames share a reference point, and are joined in the list's order", async () => {
  const plane = (name) => ({ type: "plane", plane: name });
  await choose("group0", "Aluminum extrusion");
  await choose("on", "picked");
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
  ask = { extrusionPreview: () => ({ id: "f9", missing: 0 }), features: () => list, "document.get": () => ({ timeline: [{ id: timeline, params: { draft: true } }] }) };
  await open();
  await choose("group0", "Aluminum extrusion");
  let before = previews();
  list = drafted(50); timeline = "b"; // back to its first settings
  await tick(); await settle();
  assert.equal(previews(), before + 1);
  before = previews();
  timeline = "c"; // something else was changed, with a tool
  for (const fn of events.toolChanged) fn({ tool: null });
  await settle();
  assert.equal(previews(), before + 1);
});

test("there's nothing left to save, import or export profiles with", () => {
  assert.doesNotMatch(read("src/panels/panel.html") + read("src/panels/panel.js"), /[Yy]our own profiles|FrameProfile"|physcad\.files|\b(Import|Export|Share)/);
});
