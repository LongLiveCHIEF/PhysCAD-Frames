import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

// A stand-in for PhysCAD's documents, each with an Undo history: every change is a step, or part of the one before if `joined`.
let commands, events, docs, front, joined, timers;
const doc = () => docs[front];
const step = (features) => { const d = doc(); if (!joined) d.undo.push(d.features); d.redo = []; d.features = features; };
const answers = {
  "document.getJson": () => ({ json: JSON.stringify({ features: doc().features, components: [] }) }),
  "timeline.delete": ({ id }) => step(doc().features.filter((f) => f.id !== id)),
  "edit.undo": () => { const d = doc(); if (d.undo.length) { d.redo.push(d.features); d.features = d.undo.pop(); } return { canUndo: d.undo.length > 0 }; },
  "edit.redo": () => { const d = doc(); if (d.redo.length) { d.undo.push(d.features); d.features = d.redo.pop(); } },
  "material.set": () => {}, "select.all": () => {},
};
function start() {
  commands = {}; events = {}; timers = new Set();
  load("src/main.js", {
    setInterval: (fn) => { timers.add(fn); return fn; }, clearInterval: (fn) => timers.delete(fn),
    physcad: {
      tx: (text) => text,
      commands: { register: (def) => { commands[def.id] = def; }, run: async (id, args) => plain((await (answers[id] ?? commands[id].run)(args)) ?? null) },
      document: { current: async () => ({ id: front }) },
      model: { document: async () => ({ timeline: doc().features }) },
      features: {
        add: async (kind, params) => { await null; const id = `f${doc().next++}`; step([...doc().features, plain({ id, type: "plugin", params })]); return id; },
        update: async (id, params) => { doc().features = doc().features.map((f) => (f.id === id ? { ...f, params: plain(params) } : f)); return id; },
        get: async (id) => ({ ...doc().features.find((f) => f.id === id), error: null }),
        list: async () => doc().features.filter((f) => f.type === "plugin"),
        endPreview: async () => true,
      },
      storage: { get: async () => null, set: async () => {} },
      events: { on: (name, fn) => { (events[name] ??= []).push(fn); } }, ui: { addToolbarButton() {}, closePanel: async () => true },
    },
  });
}
const settle = () => new Promise((done) => setTimeout(done, 5));
const tick = async () => { for (const fn of [...timers]) fn(); await settle(); };
const panel = (what) => { for (const fn of events[what]) fn({ panel: "panel" }); };
const picks = [{ type: "plane", plane: "XY" }];
const show = () => commands.extrusionPreview.run({ picks });
const ids = (name = front) => docs[name].features.map((f) => f.id + (f.params?.draft ? " draft" : ""));
const newDoc = () => ({ features: [{ id: "box", type: "box" }], undo: [], redo: [], next: 1 });
beforeEach(async () => {
  docs = { one: newDoc(), two: newDoc() }; front = "one"; joined = false;
  start();
  await settle(); await tick();
});

test("closing the panel takes the preview away, and then nothing more is checked", async () => {
  panel("panelOpened");
  await show();
  await tick();
  assert.deepEqual(ids(), ["box", "f1 draft"]);
  panel("panelClosed");
  await settle(); await tick();
  assert.deepEqual(ids(), ["box"]);
  assert.equal(timers.size, 0);
});

test("a preview asked for just before the panel closes doesn't stay either", async () => {
  panel("panelOpened");
  const shown = show();
  panel("panelClosed");
  await shown;
  await settle(); await tick();
  assert.deepEqual(ids(), ["box"]);
});

test("a preview left when the plugin was loaded again goes as it starts", async () => {
  panel("panelOpened");
  await show();
  start();
  await settle();
  assert.deepEqual(ids(), ["box"]);
});

test("a preview in a document that isn't in front goes once it's back", async () => {
  panel("panelOpened");
  await show();
  front = "two";
  panel("panelClosed");
  await settle(); await tick();
  assert.deepEqual(ids("one"), ["box", "f1 draft"]);
  front = "one";
  await tick();
  assert.deepEqual([ids("one"), ids("two")], [["box"], ["box"]]);
  await tick();
  assert.equal(timers.size, 0);
});

test("a preview asked for while Create runs waits for it", async () => {
  panel("panelOpened");
  const [made] = await Promise.all([commands.aluminumExtrusionGenerator.run({ picks: [{ type: "vertex", at: [0, 0, 0] }, { type: "vertex", at: [50, 0, 0] }] }), show()]);
  assert.deepEqual(plain(made.ids), ["f1", "f2"]);
  assert.deepEqual(ids(), ["box", "f1", "f2", "f3 draft"]);
});

test("frames in the same Undo step as a preview are kept", async () => {
  panel("panelOpened");
  await show();
  joined = true;
  await commands.aluminumExtrusionGenerator.run({});
  joined = false;
  assert.deepEqual(ids(), ["box", "f1 draft", "f2"]);
  await commands.extrusionPreview.run({});
  assert.deepEqual(ids(), ["box", "f2"]);
});
