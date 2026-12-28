// Runs the Frame groups panel's script with a stand-in for its page and for PhysCAD.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

/** As much of an element as the panel uses. */
class Element {
  constructor(tag = "div") { Object.assign(this, { tag, tagName: tag.toUpperCase(), children: [], on: {}, textContent: "", parent: null }); }
  append(...all) { for (const e of all) { if (e instanceof Element) e.parent = this; this.children.push(e); } }
  replaceChildren(...all) { const gone = this.children; this.children = []; this.append(...all); gone.forEach(left); }
  replaceWith(e) { const { parent } = this; parent.children[parent.children.indexOf(this)] = e; e.parent = parent; left(this); }
  addEventListener(name, fn) { (this.on[name] ??= []).push(fn); }
  fire(name, event = {}) { for (const fn of this.on[name] ?? []) fn(event); }
  setAttribute(name, value) { this[name] = value; }
  querySelector(what) { return (this.found ??= {})[what] ??= new Element(what); }
  focus() { document.activeElement = this; }
  select() {}
}
/** A box that is taken away while it has the focus loses it. */
function left(e) {
  if (!(e instanceof Element)) return;
  if (document.activeElement === e) { document.activeElement = null; e.fire("blur"); }
  e.children.forEach(left);
}

let $, document, names, commands, toasts, refuse, events;
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); };
const frame = (id) => ({ id, name: names[id], profile: "T-slot" });
const answers = {
  frameGroups: () => ({ groups: [{ id: "g1", name: "Legs", frames: [frame("a"), frame("b")], others: 0, missing: 0 }], single: [frame("c")] }),
  "feature.rename": ({ id, name }) => { if (refuse) throw new Error(refuse); names[id] = name; },
  framesSelect: () => {},
};
beforeEach(async () => {
  const elements = {};
  $ = (id) => (elements[id] ??= new Element());
  document = { getElementById: $, createElement: (tag) => new Element(tag), documentElement: $("page"), activeElement: null };
  names = { a: "Frame 1", b: "Frame 2", c: "Frame 3" }; commands = []; toasts = []; refuse = ""; events = {};
  load("src/panels/groups.js", {
    document,
    physcad: {
      ui: { toast: async (text) => { toasts.push(text); } }, events: { on: (name, fn) => { events[name] = fn; } },
      features: { list: async () => Object.entries(names).map(([id, name]) => ({ id, name, params: {} })) },
      document: { current: async () => ({ id: "d1" }) }, model: { selection: async () => ({ selection: [] }) },
      commands: { run: async (id, args) => { commands.push([id, plain(args)]); return plain(answers[id](args) ?? null); } },
    },
  });
  await settle();
});
const rows = () => $("groups").children[0].children[1].children, alone = () => $("single").querySelector("ul").children;
const nameIn = (row) => row.children[0].children[0];
const press = (row, text) => row.children.find((b) => b.textContent === text).fire("click");
const ran = (id) => commands.filter(([x]) => x === id).map(([, args]) => args);

test("a frame is renamed in its row, in a group or not", async () => {
  press(rows()[1], "Rename");
  const [box] = rows()[1].children;
  assert.deepEqual([box.tag, box.value, document.activeElement === box], ["input", "Frame 2", true]);
  box.value = " Brace ";
  box.fire("keydown", { key: "Enter" });
  assert.equal(nameIn(rows()[1]), "Brace"); // at once
  await settle();
  press(alone()[0], "Rename");
  alone()[0].children[0].value = "Post";
  alone()[0].children[0].fire("blur");
  await settle();
  assert.deepEqual(ran("feature.rename"), [{ id: "b", name: "Brace" }, { id: "c", name: "Post" }]); // each once
  assert.deepEqual([...rows(), ...alone()].map(nameIn), ["Frame 1", "Brace", "Post"]);
  assert.deepEqual(ran("framesSelect"), []);
});

test("Escape, an empty name or the same one changes nothing", async () => {
  for (const [value, name, event] of [["X", "keydown", { key: "Escape" }], [" ", "blur"], ["Frame 1", "keydown", { key: "Enter" }]]) {
    press(rows()[0], "Rename");
    rows()[0].children[0].value = value;
    rows()[0].children[0].fire(name, event);
    await settle();
    assert.equal(nameIn(rows()[0]), "Frame 1");
  }
  assert.deepEqual(ran("feature.rename"), []);
});

test("a name that is refused goes back, and says why", async () => {
  refuse = "No";
  press(rows()[0], "Rename");
  rows()[0].children[0].value = "X";
  rows()[0].children[0].fire("blur");
  await settle();
  assert.deepEqual(toasts, ["No"]);
  assert.equal(nameIn(rows()[0]), "Frame 1");
});

test("pressing another frame's Rename while typing saves the first and goes on to that one", async () => {
  press(rows()[0], "Rename");
  rows()[0].children[0].value = "Left";
  const next = rows()[1];
  rows()[0].children[0].fire("blur"); // as the pointer goes down
  await settle();
  assert.equal(rows()[1], next); // still there when it comes up
  press(next, "Rename");
  assert.equal(rows()[1].children[0].tag, "input");
  assert.deepEqual(names, { a: "Left", b: "Frame 2", c: "Frame 3" });
});

test("picking something in the model runs no command, which would close a menu there, unless the frames changed", async () => {
  commands = [];
  events.selectionChanged({ picks: [{ type: "face", body: "b", face: "x" }] });
  await settle();
  assert.deepEqual(commands, []);
  assert.deepEqual(rows().map((r) => r.className), ["", "picked"]);
  names.b = "Brace"; // in the timeline
  events.selectionChanged({ picks: [] });
  await settle();
  assert.deepEqual(rows().map(nameIn), ["Frame 1", "Brace"]);
});

test("clicking a frame selects it by the command that doesn't open the Frames panel", async () => {
  rows()[0].children[0].fire("click");
  await settle();
  assert.deepEqual(ran("framesSelect"), [{ frames: ["a"] }]);
});
