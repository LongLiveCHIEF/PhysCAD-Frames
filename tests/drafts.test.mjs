import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

// A stand-in for PhysCAD's documents. A preview of a new feature shows in the timeline and in features.list, under the id it would get, but
// isn't in the document's own JSON. Any change to the model, another document in front, or features.endPreview takes it away.
let commands, events, docs, front, shown, made, supportsAddPreview;
const doc = () => docs[front];
const change = (features) => { shown = null; doc().features = features; };
const nextId = () => `f${doc().features.length + 1}`;
const showing = () => [...doc().features, ...(shown ? [{ ...shown, id: nextId() }] : [])];
const answers = {
  "document.getJson": () => ({ json: JSON.stringify({ features: doc().features, components: [] }) }),
  "timeline.delete": ({ id }) => change(doc().features.filter((f) => f.id !== id)),
  "material.set": () => {}, "select.all": () => {},
};
function start() {
  commands = {}; events = {}; shown = null;
  load("src/main.js", {
    setInterval: () => 1, clearInterval() {},
    physcad: {
      tx: (text) => text,
      commands: { register: (def) => { commands[def.id] = def; }, run: async (id, args) => plain((await (answers[id] ?? commands[id].run)(args)) ?? null) },
      document: { current: async () => ({ id: front }) },
      model: { document: async () => ({ timeline: showing() }) },
      features: {
        ...(supportsAddPreview ? { supportsAddPreview } : {}),
        add: async (kind, params, opts) => {
          await null;
          const feature = plain({ type: "plugin", params });
          if (opts?.preview && supportsAddPreview) { shown = feature; return `preview:${++made}`; }
          const id = nextId();
          change([...doc().features, { ...feature, id }]);
          return id;
        },
        get: async (id) => ({ ...showing().find((f) => f.id === id), error: null }),
        list: async () => showing().filter((f) => f.type === "plugin"),
        endPreview: async () => { shown = null; return true; },
      },
      storage: { get: async () => null, set: async () => {} },
      events: { on: (name, fn) => { (events[name] ??= []).push(fn); } }, ui: { addToolbarButton() {}, closePanel: async () => true },
    },
  });
}
const settle = () => new Promise((done) => setTimeout(done, 5));
const panel = async (what) => { for (const fn of events[what]) fn({ panel: "panel" }); await settle(); };
const picks = [{ type: "plane", plane: "XY" }];
const show = (more) => commands.extrusionPreview.run({ picks, ...more });
const ids = () => showing().map((f) => f.id + (f.params?.draft ? " draft" : ""));
const kept = (name = front) => docs[name].features.map((f) => f.id);
const box = () => ({ id: "f1", type: "box" });
beforeEach(async () => {
  docs = { one: { features: [box()] }, two: { features: [box()] } }; front = "one"; made = 0; supportsAddPreview = true;
  start();
  await settle();
});

test("a preview shows without being in the document, and goes by its feature's own id", async () => {
  await panel("panelOpened");
  assert.equal((await show()).id, "f2");
  assert.deepEqual([ids(), kept()], [["f1", "f2 draft"], ["f1"]]);
  await show({ length: 250 });
  assert.deepEqual([ids(), shown.params.length], [["f1", "f2 draft"], 250]); // in place of the first
  change([box(), { id: "f2", type: "box" }]);
  assert.equal((await show()).id, "f3"); // its id was taken meanwhile
});

test("with nothing to place on, the preview goes", async () => {
  await panel("panelOpened");
  await show();
  assert.equal((await commands.extrusionPreview.run({})).id, null);
  assert.deepEqual(ids(), ["f1"]);
});

test("a preview asked for just before the panel closes doesn't stay", async () => {
  await panel("panelOpened");
  const asked = show();
  panel("panelClosed");
  assert.equal((await asked).id, null);
  assert.deepEqual(ids(), ["f1"]);
});

test("a preview asked for while Create runs waits for it", async () => {
  await panel("panelOpened");
  const [{ ids: created }] = await Promise.all([commands.aluminumExtrusionGenerator.run({ picks: [{ type: "vertex", at: [0, 0, 0] }, { type: "vertex", at: [50, 0, 0] }] }), show()]);
  assert.deepEqual(plain(created), ["f2", "f3"]);
  assert.deepEqual([ids(), kept()], [["f1", "f2", "f3", "f4 draft"], ["f1", "f2", "f3"]]);
});

test("a preview that version 1.0 left in a saved document is deleted, and nothing else is", async () => {
  const left = { id: "f2", type: "plugin", params: { draft: true } }, frame = { id: "f3", type: "plugin", params: {} };
  for (const d of Object.values(docs)) d.features.push(left, frame);
  await panel("panelOpened");
  assert.deepEqual([kept("one"), kept("two")], [["f1", "f3"], ["f1", "f2", "f3"]]);
  front = "two"; // with the panel open
  await show();
  assert.deepEqual(kept(), ["f1", "f3"]);
});

test("a PhysCAD that can't preview new features gets none, rather than a real one", async () => {
  supportsAddPreview = false;
  start();
  await panel("panelOpened");
  assert.deepEqual(plain(await show()), { id: null, missing: 0 });
  assert.deepEqual(kept(), ["f1"]);
});
