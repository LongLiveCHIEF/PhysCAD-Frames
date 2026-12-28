import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

// A stand-in for PhysCAD's selection filter, and a document with sketches.
let commands, events, stored, filter, doc;
function start() {
  commands = {}; events = {};
  const answers = {
    "select.line": () => { filter = "line"; },
    "select.all": () => { filter = "all"; },
    "document.getJson": () => ({ json: JSON.stringify(doc) }),
    extrusionPreview: () => {},
  };
  load("src/main.js", {
    setInterval: () => 1, clearInterval() {},
    physcad: {
      tx: (text) => text,
      commands: { register: (def) => { commands[def.id] = def; }, run: async (id, args) => plain((await (answers[id] ?? commands[id].run)(args)) ?? null) },
      model: { document: async () => plain({ activeSketch: doc.activeSketch ?? null, timeline: doc.features }) },
      document: { current: async () => ({ id: "d1" }) },
      storage: { get: async (key) => stored[key], set: async (key, value) => { stored[key] = value; } },
      events: { on: (name, fn) => { (events[name] ??= []).push(fn); } }, ui: { addToolbarButton() {} },
    },
  });
}
const line = (a, b, more) => ({ kind: "line", a, b, ...more });
const path = (...points) => points.slice(1).map((p, i) => line(points[i], p));
const square = path([0, 0], [9, 0], [9, 9], [0, 9], [0, 0]);
const sketch = (entities, more) => ({ id: "f1", type: "sketch", component: "c1", entities, ...more });
const extrude = { id: "f2", type: "extrude", sketch: "f1", regions: [] };
beforeEach(() => {
  stored = {}; filter = "all";
  doc = { components: [{ id: "root", parent: null }, { id: "c1", parent: "root", visible: true }], features: [sketch(square)] };
  start();
});
const pick = async (on = true) => plain(await commands.pickLines.run({ on })).lines;

for (const [what, entities, lines] of [
  ["a rectangle", square, true],
  ["a circle", [{ kind: "circle", c: [0, 0], r: 5 }], true],
  ["a closed shape beside an open line", [...path([50, 0], [60, 0]), ...square], true],
  ["an open chain", path([0, 0], [9, 0], [9, 9]), false],
  ["a rectangle with a line running out of it", [...square, ...path([9, 9], [20, 20])], false],
  ["a construction rectangle", square.map((e) => ({ ...e, construction: true })), false],
]) test(`${what}: ${lines ? "the filter is set to lines" : "the usual filter does"}`, async () => {
  doc.features = [sketch(entities)];
  assert.equal(await pick(), lines);
  assert.equal(filter, lines ? "line" : "all");
  assert.equal(await pick(false), false);
  assert.equal(filter, "all");
});

test("only a sketch that shows and isn't open counts", async () => {
  const check = async (lines, change) => { const was = doc; doc = { ...doc, ...change }; assert.equal(await pick(), lines, JSON.stringify(change)); doc = was; await pick(false); };
  await check(false, { bodyProps: { f1: { visible: false } } });
  await check(true, { bodyProps: { f1: { visible: null } } });
  await check(false, { features: [sketch(square), extrude] }); // PhysCAD hides it by itself
  await check(true, { features: [sketch(square), extrude], bodyProps: { f1: { visible: true } } });
  await check(false, { features: [sketch(square, { suppressed: true })] });
  await check(false, { components: [{ id: "root", parent: null, visible: false }, { id: "c1", parent: "root" }] });
  await check(false, { activeSketch: "f1" });
});

test("a filter the person chooses while picking stays, and one set before is left alone if no sketch needs lines", async () => {
  await pick();
  filter = "all"; // to pick a face
  await pick();
  assert.equal(filter, "all");
  await pick(false);
  filter = "surface";
  doc.features = [];
  await pick();
  await pick(false);
  assert.equal(filter, "surface");
});

test("closing the panel, or starting again after a crash, puts the filter back", async () => {
  await pick();
  for (const fn of events.panelClosed) fn({ panel: "groups" });
  await new Promise(setImmediate);
  assert.equal(filter, "line");
  for (const fn of events.panelClosed) fn({ panel: "panel" });
  await new Promise(setImmediate);
  assert.equal(filter, "all");
  await pick();
  start();
  await new Promise(setImmediate);
  assert.equal(filter, "all");
});
