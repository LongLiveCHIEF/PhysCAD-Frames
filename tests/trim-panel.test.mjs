// Runs the Trim frames panel's script with a stand-in for its page and for PhysCAD.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

class Element {
  constructor(tag = "div") { Object.assign(this, { tag, children: [], on: {}, textContent: "" }); }
  append(...all) { this.children.push(...all); }
  replaceChildren(...all) { this.children = all; }
  addEventListener(name, fn) { (this.on[name] ??= []).push(fn); }
  fire(name, event = {}) { for (const fn of this.on[name] ?? []) fn({ stopPropagation() {}, ...event }); }
  setAttribute(name, value) { this[name] = value; }
}
let $, ran, toasts, events, ended, doc, selection, misses, stored, closed;
// As in tests/basic.physcad: "Triangle" is drawn on the top face of Body 1, f25.
const sketches = [
  { id: "f1", type: "sketch", plane: { type: "origin", plane: "XY" } },
  { id: "f26", type: "sketch", plane: { type: "face", face: { body: "f25", face: "f25:end", hint: { at: [30.25, -29.75, 8] } }, upright: true } },
  { id: "f30", type: "sketch", plane: { type: "face", face: { body: "a", face: "a:end" } } },
  { id: "f31", type: "sketch", plane: { type: "origin", plane: "XY", offset: 5 } },
];
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise(setImmediate); };
const answers = {
  frameTrims: ({ ids }) => ({ frames: ids.map((id) => ({ id, name: `Frame ${id}`, cuts: id === "c" ? [{ target: { type: "plane", plane: "XY" }, seen: {}, text: "XY plane", state: "ok" }] : [] })) }),
  frameTrimAt: ({ ids, target, by }) => ({ ...(by ? {} : { target, seen: { at: [0, 0, 0] }, text: target.face ?? target.plane }), fits: ids.filter((id) => !misses.includes(id)), misses: ids.filter((id) => misses.includes(id)).map((id) => ({ id, why: "it runs along that" })) }),
  framesTrimBack: () => true, "selection.set": ({ items }) => { selection = items; events.selectionChanged({ picks: items }); return { selection }; },
  framesTrim: ({ items }) => ({ ids: items.map((i) => i.id) }),
  sketchFrame: () => ({ origin: [0, 0, 5], normal: [0, 0, 1] }),
  frameTrimsRefresh: () => ({ ids: ["a"] }),
};
async function open() {
  const elements = {};
  $ = (id) => (elements[id] ??= new Element());
  ran = []; toasts = []; events = {}; ended = 0;
  load("src/panels/trim.js", {
    document: { getElementById: $, createElement: (tag) => new Element(tag), documentElement: $("page") },
    physcad: {
      ui: { toast: async (text) => { toasts.push(text); } }, events: { on: (name, fn) => { events[name] = fn; } },
      features: { list: async () => ["a", "b", "c", "d"].map((id) => ({ id, params: {} })), endPreview: async () => { ended++; } },
      storage: { get: async () => stored, set: async (_, value) => { stored = value; } }, panel: { close: async () => { closed = true; } },
      document: { current: async () => ({ id: doc }) }, model: { selection: async () => ({ selection }), document: async () => ({ timeline: sketches }) },
      commands: { run: async (id, args) => { ran.push([id, plain(args)]); return plain(answers[id](plain(args))); } },
    },
  });
  await settle();
}
beforeEach(async () => { doc = "d1"; selection = []; misses = []; stored = null; closed = false; await open(); });
const click = async (...picks) => { selection = picks; events.selectionChanged({ picks }); await settle(); };
const body = (id) => ({ type: "face", body: id, face: `${id}:side` }), top = { type: "face", body: "box", face: "box:+z" };
const rows = (id) => $(id).children, textOf = (row) => row.children[0].textContent, notes = (row) => row.children[0].children.slice(1).map((s) => s.textContent);
/** The groups as they're listed: what a closed one says, or the frames of an open one. */
const listed = () => rows("groups").map((g) => (g.children[1] ? g.children[1].children[1].children.map(textOf) : textOf(g.children[0]).slice(2)));
const cutText = (c) => (c.by ? c.by.join("+") : `${c.target.face ?? c.target.plane}${c.flip ? " flipped" : ""}${c.bounds ? " bounds" : ""}`);
const trims = (preview) => ran.filter(([id, args]) => id === "framesTrim" && !!(args.preview || args.trial) === preview).map(([, { items }]) => Object.fromEntries(items.map((i) => [i.id, i.cuts.map(cutText)])));
const press = async (row, text) => { row.children.find((b) => b.textContent === text).fire("click"); await settle(); };
const tap = async (id) => { $(id).fire("click"); await settle(); };
const type = async (mode) => { $("mode").value = mode; $("mode").fire("change"); await settle(); };
const openGroup = async (i) => { rows("groups")[i].children[0].children[0].fire("click"); await settle(); };

test("in ordered groups, each frame clicked is a group, and trims all after it", async () => {
  assert.deepEqual([$("mode").value, $("byGroups").hidden, $("toFace").hidden, $("groupsField").className, $("trim").disabled], ["groups", false, true, "field picking", true]);
  await click(body("a"));
  assert.equal($("trim").disabled, true); // the first is never trimmed
  await click(body("b"));
  assert.deepEqual(trims(true), [{ b: ["a"] }]);
  await click(body("c"));
  assert.deepEqual([listed(), $("trim").textContent], [["Frame a", "Frame b", "Frame c"], "Trim 2 frames"]);
  await tap("trim");
  assert.deepEqual(trims(false), [{ b: ["a"], c: ["XY", "a+b"] }]); // c keeps the trim it had
  assert.deepEqual([listed(), $("trim").disabled, $("groupsField").className], [[], true, "field picking"]);
});

test("frames are added to a group that's open, and aren't in two", async () => {
  await click(body("a"));
  await openGroup(0);
  await click(body("b"));
  assert.deepEqual(listed(), [["Frame a", "Frame b"]]);
  await tap("groupsField");
  await click(body("d"));
  await openGroup(1);
  await click(body("a"));
  assert.match(toasts[0], /another group/);
  await openGroup(0); // closes it
  assert.deepEqual(listed(), ["2 selections", ["Frame d"]]);
  await tap("trim");
  assert.deepEqual(trims(false), [{ d: ["a+b"] }]);
});

test("groups can change places, and frames and groups be taken away", async () => {
  await click(body("a"));
  await click(body("b"));
  await press(rows("groups")[1].children[0], "\u2191");
  assert.deepEqual([listed(), trims(true).at(-1)], [["Frame b", "Frame a"], { a: ["b"] }]);
  await press(rows("groups")[0].children[0], "\u00d7");
  assert.deepEqual([listed(), $("trim").disabled], [["Frame a"], true]);
  await openGroup(0);
  await press(rows("groups")[0].children[1].children[1].children[0], "\u00d7");
  assert.deepEqual([listed(), $("groupsField").className], [[], "field picking"]);
});

test("to a face: two pickers, the one clicked last takes what's clicked in the model", async () => {
  await type("face");
  assert.deepEqual([$("toFace").hidden, $("partsField").className, $("faceField").className], [false, "field picking", "field"]);
  await click(body("a"));
  await click(body("a"), body("b")); // Ctrl-click
  await tap("faceField");
  assert.deepEqual([$("partsField").className, $("faceField").className], ["field", "field picking"]);
  await click(top);
  assert.deepEqual([rows("parts").map(textOf), rows("face").map(textOf), $("trim").textContent], [["Frame a", "Frame b"], ["box:+z"], "Trim 2 frames"]);
  await tap("trim");
  assert.deepEqual(trims(false), [{ a: ["box:+z"], b: ["box:+z"] }]);
  assert.deepEqual([rows("parts").length, rows("face").length, $("partsField").className], [0, 0, "field picking"]);
});

test("the face can be picked first, is one at a time, and may be another frame's", async () => {
  await type("face");
  await tap("faceField");
  await click(top);
  await click(body("b"));
  assert.deepEqual([rows("face").map(textOf), $("trim").disabled], [["b:side"], true]);
  await tap("partsField");
  await click(body("a"));
  assert.deepEqual(trims(true), [{ a: ["b:side"] }]);
});

test("the opposite side and the face's boundaries", async () => {
  await type("face");
  await click(body("a"));
  await tap("faceField");
  await click(top);
  await tap("opposite");
  assert.deepEqual([trims(true).at(-1), $("opposite")["aria-pressed"]], [{ a: ["box:+z flipped"] }, "true"]);
  $("bounds").checked = true;
  $("bounds").fire("change");
  await settle();
  assert.deepEqual(trims(true).at(-1), { a: ["box:+z flipped bounds"] });
  await click({ type: "plane", plane: "XY" }); // has none
  assert.deepEqual([trims(true).at(-1), $("bounds").disabled], [{ a: ["XY flipped"] }, true]);
});

test("the trims that listed frames have can be changed, taken off and put in place of", async () => {
  await click(body("a"));
  assert.equal($("made").hidden, true);
  await type("face");
  await click(body("c")); // to trim to: it's what comes next once there are frames
  assert.deepEqual(rows("face").map(textOf), ["c:side"]);
  await tap("partsField");
  await press(rows("face")[0], "\u00d7");
  await tap("partsField");
  await click(body("c"));
  assert.deepEqual([$("made").hidden, rows("saved").map(textOf), $("trim").disabled], [false, ["Frame c: to XY plane"], true]);
  await press(rows("saved")[0], "\u21c5");
  assert.deepEqual([trims(true).at(-1), $("trim").disabled], [{ c: ["XY flipped"] }, false]);
  await press(rows("saved")[0], "\u21c5");
  assert.equal($("trim").disabled, true); // as it was
  await press(rows("saved")[0], "\u00d7");
  await tap("trim");
  assert.deepEqual(trims(false), [{ c: [] }]);
});

test("frames that can't be trimmed say so in the list, and the others are trimmed", async () => {
  misses = ["b"];
  await type("face");
  await click(body("a"), body("b"));
  await tap("faceField");
  await click(top);
  assert.deepEqual([rows("parts").map(notes), rows("parts")[1].children[0].title], [[[], ["not trimmed"]], "Frame b isn't trimmed: it runs along that"]);
  assert.deepEqual(trims(true).at(-1), { a: ["box:+z"] }); // the one to see
  await tap("trim");
  assert.deepEqual(trims(false), [{ a: ["box:+z"] }]);
});

test("a construction plane is looked up by a command of its own first", async () => {
  await type("face");
  await tap("faceField");
  await click({ type: "plane", plane: "f2" });
  assert.deepEqual(ran.find(([id]) => id === "frameTrimAt")[1].seen, { at: [0, 0, 5], normal: [0, 0, 1] });
  assert.deepEqual(rows("face").map(textOf), ["f2"]);
});

test("nothing is added while a PhysCAD tool is in use, and the wrong things are refused", async () => {
  await click(top);
  assert.match(toasts[0], /Only frames/);
  events.toolChanged({ tool: "extrude" });
  await click(body("b"));
  assert.deepEqual(listed(), []);
  events.toolChanged({ tool: null });
  await type("face");
  await tap("faceField");
  await click({ type: "vertex", body: "box", at: [0, 0, 0] });
  assert.match(toasts[1], /flat face/);
});

test("it opens with the type used last and the frames that are selected, and another document starts afresh", async () => {
  selection = [body("a"), top];
  await type("face");
  await open();
  assert.deepEqual([$("mode").value, rows("parts").map(textOf), toasts], ["face", ["Frame a"], []]);
  doc = "d2";
  $("page").fire("pointerenter");
  await settle();
  assert.equal(rows("parts").length, 0);
  await tap("cancel");
  assert.equal(closed, true);
});

test("with frames picked, a face that isn't a frame's is what to trim to, whichever field is active", async () => {
  await type("face");
  await click(body("a"));
  await click(top);
  assert.deepEqual([rows("parts").map(textOf), rows("face").map(textOf), $("trim").disabled, toasts], [["Frame a"], ["box:+z"], false, []]);
});

test("the same face can be clicked again once the other field is active", async () => {
  await type("face");
  await click(body("a"));
  await click(body("b")); // meant to be trimmed to, but the frames were being picked
  await press(rows("parts")[1], "\u00d7");
  await tap("faceField");
  assert.deepEqual(selection, []); // or PhysCAD wouldn't say it's clicked
  await click(body("b"));
  assert.deepEqual([rows("parts").map(textOf), rows("face").map(textOf)], [["Frame a"], ["b:side"]]);
});

test("the preview has all frames, and is taken back before anything else is done", async () => {
  await type("face");
  await click(body("a"), body("b"), body("d"));
  await click({ type: "edge", body: "box", edge: "e" });
  const shown = ran.filter(([id]) => id.startsWith("framesTrim")).slice(-1)[0];
  assert.deepEqual([shown[0], shown[1].trial, shown[1].items.map((i) => i.id)], ["framesTrim", true, ["a", "b", "d"]]);
  const from = ran.length;
  await tap("trim");
  const after = ran.slice(from).filter(([id]) => id.startsWith("framesTrim")).map(([id, args]) => [id, !!args.trial]);
  assert.deepEqual(after.slice(0, 2), [["framesTrimBack", false], ["framesTrim", false]]);
});

test("what's selected again when a preview is taken back isn't picked", async () => {
  await type("face");
  await click(body("a"), body("b"));
  await tap("faceField");
  await click(top);
  const back = answers.framesTrimBack;
  answers.framesTrimBack = () => { selection = [body("c")]; events.selectionChanged({ picks: selection }); return true; };
  try { await tap("opposite"); } finally { answers.framesTrimBack = back; }
  assert.deepEqual([rows("parts").map(textOf), rows("face").map(textOf)], [["Frame a", "Frame b"], ["box:+z"]]);
});

test("a face under a sketch: a click on it picks the sketch's area, and trims to the face", async () => {
  for (const field of ["partsField", "faceField"]) {
    selection = [];
    await open();
    await type("face");
    await click(body("a"));
    await click(body("b"));
    await tap(field);
    await click({ type: "region", sketch: "f26", region: "face" });
    assert.deepEqual([rows("face").map(textOf), $("trim").disabled, $("trim").textContent, toasts], [["f25:end"], false, "Trim 2 frames", []]);
    assert.deepEqual(trims(true).at(-1), { a: ["f25:end"], b: ["f25:end"] });
  }
});

test("a sketch's area stands for what it's drawn on: a plane, or a frame", async () => {
  await type("face");
  await click({ type: "region", sketch: "f30", region: "face" });
  assert.deepEqual(rows("parts").map(textOf), ["Frame a"]);
  await click({ type: "region", sketch: "f1", region: "e1+e2" });
  assert.deepEqual(rows("face").map(textOf), ["XY"]);
  await click({ type: "region", sketch: "f31", region: "e1+e2" }); // beside its plane: nothing to trim to
  assert.match(toasts[0], /flat face/);
});
