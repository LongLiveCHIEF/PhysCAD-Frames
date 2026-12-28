import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

// A stand-in for PhysCAD's timeline and the tiles in it.
let commands, steps, tiles, ran, breaks, rollback, next;
const at = (id) => steps.findIndex((s) => s.id === id);
const ops = {
  moveFeature({ id, index }) { const [s] = steps.splice(at(id), 1); steps.splice(index, 0, s); for (const t of tiles) t.items = t.items.filter((x) => x !== id); },
  ungroupFeatures({ id }) { tiles = tiles.filter((t) => t.id !== id); },
  groupFeatures({ ids, name, plugin }) {
    const first = at(ids[0]);
    ids.forEach((id, i) => assert.equal(at(id), first + i, "side by side"));
    tiles.push({ id: `t${next++}`, name, items: ids, plugin: { ...plugin, id: "frames" } });
  },
};
const answers = {
  "document.getJson": () => ({ json: JSON.stringify({ features: steps, featureGroups: tiles, components: [{ id: "root", parent: null }, { id: "c0", parent: "root" }], rollback }) }),
  "edit.applyOps": ({ ops: given }) => { ran.push(given.map((o) => o.op)); for (const { op, ...o } of given) ops[op](o); },
  "assembly.dissolve": ({ id }) => { steps.splice(at(id), 1); for (const t of tiles) t.items = t.items.filter((x) => x !== id); },
  "timeline.ungroup": ops.ungroupFeatures,
  "feature.rename": ({ id, name }) => { steps[at(id)].name = name; },
};
const frame = (id, more) => ({ id, type: "plugin", component: "c0", name: id, params: {}, ...more });
const joint = (id, on, body) => ({ id, type: "joint", component: "c0", alone: "a", a: { body: on }, b: { face: { body, face: `${body}:+z` } } });
const box = (id, more) => ({ id, type: "box", component: "c0", operation: "new", ...more });
const group = (...bodies) => ({ id: "g", type: "joint", component: "c0", group: true, tag: "physcad-frames", name: "Table", members: { bodies, components: [] } });
beforeEach(() => {
  commands = {}; tiles = []; ran = []; breaks = () => false; rollback = null; next = 1;
  load("src/main.js", {
    setInterval: () => 1, clearInterval() {}, console: { warn: (text) => assert.fail(text) },
    physcad: {
      plugin: { id: "frames" }, tx: (text) => text,
      commands: { register: (def) => { commands[def.id] = def; }, run: async (id, args) => plain(answers[id](plain(args)) ?? null) },
      model: { document: async () => plain({
        bodies: steps.filter((s) => s.type !== "joint").map((s) => ({ id: s.id, name: s.id, component: "c0" })),
        components: [{ id: "root", parent: null }, { id: "c0", parent: "root" }],
        timeline: steps.map((s) => ({ ...s, state: breaks(s.id) ? "error" : "ok" })),
      }) },
      features: { list: async () => plain(steps.filter((s) => s.type === "plugin")) },
      timeline: { updateGroup: async (id, { name }) => { tiles.find((t) => t.id === id).name = name; } },
      document: { current: async () => ({ id: "d1" }) }, storage: { set: async () => {} }, events: { on() {} }, ui: { addToolbarButton() {} },
    },
  });
});
/** The order of the steps, with [the tile] in it, after a change to the group. */
async function tidied(given, change = {}) {
  if (given) steps = given;
  await commands.frameGroupChange.run({ id: "g", ...change });
  const tile = tiles.find((t) => t.plugin?.id === "frames")?.items ?? [];
  return steps.map(({ id }) => `${id === tile[0] ? "[" : ""}${id}${id === tile.at(-1) ? "]" : ""}`).join(" ");
}

test("a group gets one tile, which opens it in the panel", async () => {
  assert.equal(await tidied([box("s"), frame("a"), frame("b"), group("a", "b"), box("t")]), "s [a b g] t");
  assert.deepEqual([tiles[0].name, tiles[0].plugin], ["Table", { id: "frames", panel: "panel", data: { group: "g" } }]);
});

test("nothing is done again when the tile is right, but for its name", async () => {
  await tidied([frame("a"), frame("b"), group("a", "b")]);
  await tidied();
  assert.equal(ran.length, 1);
  await tidied(null, { name: "Bench" });
  assert.deepEqual([ran.length, tiles[0].name], [1, "Bench"]);
});

test("a frame made later is brought to the others, with the fewest moves", async () => {
  assert.equal(await tidied([frame("a"), frame("b"), box("s"), frame("c"), group("a", "b", "c")]), "[a b c g] s");
});

test("they all go behind what one of them stands on", async () => {
  assert.equal(await tidied([frame("a"), frame("b"), box("s"), joint("j", "b", "s"), group("a", "b")]), "s [a b j g]");
});

test("what can't be with the others stays beside the tile, and other steps stay where they are", async () => {
  const cut = box("cut", { operation: "cut", targets: ["a"] });
  assert.equal(await tidied([frame("a"), frame("b"), cut, box("s"), frame("c"), joint("j", "c", "s"), group("a", "b", "c")]), "a cut s [b c j g]");
});

test("no frame is moved past a cut that says no bodies, or something done to its component", async () => {
  for (const step of [box("x", { operation: "cut" }), { id: "x", type: "move", component: "c0", components: ["c0"] }]) {
    tiles = [];
    assert.equal(await tidied([frame("a"), step, frame("b"), frame("c"), group("a", "b", "c")]), "a x [b c g]");
  }
});

test("steps are left where the person locked or grouped them", async () => {
  tiles = [{ id: "own", name: "Mine", items: ["a", "s"] }];
  assert.equal(await tidied([frame("a"), box("s"), frame("b"), frame("c"), group("a", "b", "c")]), "a s [b c g]");
  assert.deepEqual(tiles[0].items, ["a", "s"]);
  tiles = [];
  assert.equal(await tidied([frame("a", { locked: true }), frame("b"), group("a", "b")]), "a [b g]");
});

test("another tile isn't split", async () => {
  tiles = [{ id: "own", name: "Mine", items: ["s", "t"] }];
  assert.equal(await tidied([frame("a"), box("s"), box("t"), frame("b"), group("a", "b")]), "s t [a b g]");
  tiles = [{ id: "own", name: "Mine", items: ["s", "t"] }];
  assert.equal(await tidied([frame("a"), box("s"), box("t"), frame("b"), joint("j", "b", "s"), group("a", "b")]), "s t [a b j g]");
});

test("moves that break a step are taken back", async () => {
  breaks = (id) => id === "s" && at("s") > at("c");
  assert.equal(await tidied([frame("a"), frame("b"), box("s"), frame("c"), group("a", "b", "c")]), "a b s c g");
  assert.equal(ran.length, 2);
});

test("ungrouping takes the tile away, and nothing is moved while the timeline is rolled back", async () => {
  await tidied([frame("a"), frame("b"), group("a", "b")]);
  await commands.frameGroupDissolve.run({ id: "g" });
  assert.deepEqual([tiles, steps.map((s) => s.id)], [[], ["a", "b"]]);
  rollback = 1;
  assert.equal(await tidied([frame("a"), frame("b"), group("a", "b")]), "a b g");
});
