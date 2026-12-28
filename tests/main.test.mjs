import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

// A stand-in for PhysCAD, with only what these tests reach: features, storage and the commands in `answers`.
let commands, features, ran, stored, answers, buildError;
beforeEach(async () => {
  commands = {}; features = new Map(); ran = []; stored = {}; buildError = null;
  answers = {
    "timeline.delete": ({ id }) => { features.delete(id); },
    "document.getJson": () => ({ json: JSON.stringify({ features: [...features.values()] }) }),
  };
  load("src/main.js", {
    setInterval: () => 1, clearInterval() {},
    physcad: {
      tx: (text, ...args) => text.replace(/\{(\d+)\}/g, (_, i) => args[i]),
      commands: {
        register: (def) => { commands[def.id] = def; },
        run: async (id, args) => { ran.push(plain({ id, args })); return answers[id]?.(args); },
      },
      features: {
        add: async (kind, params) => { const id = `f${features.size + 1}`; features.set(id, plain({ id, kind, params })); return id; },
        update: async (id, params) => { features.get(id).params = plain(params); return id; },
        get: async (id) => ({ ...features.get(id), error: buildError }),
        list: async () => [...features.values()],
      },
      document: { current: async () => ({ id: "d1" }) },
      storage: { set: async (key, value) => { stored[key] = plain(value); } },
      events: { on() {} },
      ui: { addToolbarButton() {}, openPanel() {} },
    },
  });
  await new Promise((done) => setTimeout(done)); // what it does as it starts
  ran = [];
});
const generate = async (args) => plain(await commands.aluminumExtrusionGenerator.run(args));

test("with no choices it makes a 100 mm 2020 T-slot in aluminum and remembers it", async () => {
  const { id, ...params } = await generate({});
  assert.deepEqual(params, { profile: "t", series: "20", columns: 1, rows: 1, length: 100, bore: 4.2, reference: [0, 0], along: "start" });
  assert.deepEqual(features.get(id), { id, kind: "extrusion", params });
  assert.deepEqual(ran, [{ id: "material.set", args: { bodies: [id], material: "aluminum-6061" } }]);
  assert.deepEqual(stored.last, params);
});

for (const [args, message] of [
  [{ profile: "x" }, /profile must be/],
  [{ series: "25" }, /series must be/],
  [{ columns: 5 }, /whole numbers from 1 to 4/],
  [{ rows: 1.5 }, /whole numbers from 1 to 4/],
  [{ length: 0 }, /length must be/],
  [{ length: 6001 }, /length must be/],
  [{ bore: 7 }, /from 0 to 6 mm/],
  [{ reference: [11, 0] }, /on the profile/],
  [{ along: "top" }, /start, middle or end/],
]) {
  test(`refuses ${JSON.stringify(args)} and adds nothing`, async () => {
    await assert.rejects(generate(args), message);
    assert.equal(features.size, 0);
  });
}

test("a sketch gets the profile's outer corners as points, once where two profiles share one", async () => {
  answers["sketch.get"] = () => ({ entities: [{ id: "p1", kind: "point", p: [0, 0] }, { id: "p2", kind: "point", p: [20, 0] }] });
  const curves = [{ line: [[-8, -10], [8, -10]] }], corners = [[-10, -10], [10, -10], [10, 10], [-10, 10]];
  await commands.extrusionSketch.run({ sketch: "s1", points: [{ e: "p1", p: "p" }, { e: "p2", p: "p" }], curves, corners, reference: [-10, -10] });
  const { ops: [{ entities }] } = ran.find(({ id }) => id === "edit.applyOps").args;
  // The picked points are there already.
  assert.deepEqual(entities.filter((e) => e.kind === "point").map((e) => e.p), [[20, 20], [0, 20], [40, 0], [40, 20]]);
});

test("each origin plane runs the length straight out of it", async () => {
  for (const [plane, out] of [["XY", [0, 0, 1]], ["XZ", [0, -1, 0]], ["YZ", [1, 0, 0]]]) {
    const { ids } = await generate({ picks: [{ type: "plane", plane }] });
    const [pose] = features.get(ids[0]).params.poses;
    assert.deepEqual(pose.z.map((v) => v + 0), out, plane);
    assert.deepEqual(pose.o, [0, 0, 0]);
  }
});

test("flat on a sketch line with its length, it runs from one end to the other", async () => {
  answers["sketch.get"] = () => ({
    entities: [{ id: "l1", kind: "line", a: [10, 0], b: [10, 300] }],
    frame: { origin: [0, 0, 5], xDir: [1, 0, 0], normal: [0, 0, 1] },
  });
  const { ids } = await generate({ picks: [{ type: "entity", sketch: "s1", id: "l1" }], direction: "flat", matchLength: true });
  const { length, along, poses: [pose] } = features.get(ids[0]).params;
  assert.equal(length, 300);
  assert.equal(along, "start");
  assert.deepEqual(pose.o, [10, 0, 5]);
  assert.deepEqual(pose.z.map((v) => Math.round(v * 1e9) / 1e9 + 0), [0, 1, 0]);
});

test("editing keeps where it was placed, and its material", async () => {
  const { ids: [id] } = await generate({ picks: [{ type: "plane", plane: "YZ" }] });
  const { poses } = features.get(id).params;
  ran = [];
  await generate({ id, length: 250 });
  assert.equal(features.get(id).params.length, 250);
  assert.deepEqual(features.get(id).params.poses, poses);
  assert.deepEqual(ran.map((r) => r.id), ["document.getJson"]); // it only reads
});

test("when one can't be built, nothing is left half placed", async () => {
  buildError = "It broke";
  await assert.rejects(generate({ picks: [{ type: "plane", plane: "XY" }] }), /It broke/);
  assert.equal(features.size, 0);
});

test("each pick can have an orientation of its own, in the preview too", async () => {
  answers["sketch.get"] = () => ({
    entities: [{ id: "l1", kind: "line", a: [0, 0], b: [300, 0] }, { id: "l2", kind: "line", a: [0, 50], b: [200, 50] }],
    frame: { origin: [0, 0, 0], xDir: [1, 0, 0], normal: [0, 0, 1] },
  });
  const line = (id, orient) => ({ type: "entity", sketch: "s1", id, orient });
  const args = {
    picks: [line("l1", { direction: "flat", turn: 0, reference: [10, 10], along: "end" }), line("l2", { direction: "out", turn: 90 })],
    direction: "in", reference: [0, -10], matchLength: true,
  };
  const check = (own) => {
    assert.deepEqual(own.map((p) => [p.length, p.along, p.reference]), [[300, "end", [10, 10]], [200, "start", [0, -10]]]);
    const rounded = (v) => v.map((c) => Math.round(c * 1e9) / 1e9 + 0);
    assert.deepEqual(own.map((p) => [rounded(p.o), rounded(p.z), rounded(p.x)]), [[[300, 0, 0], [1, 0, 0], [0, 1, 0]], [[100, 50, 0], [0, 0, 1], [0, 1, 0]]]);
  };
  const { id } = plain(await commands.extrusionPreview.run(args));
  check(features.get(id).params.poses);
  features.clear();
  const { ids } = await generate(args);
  check(ids.map((made) => { const { poses: [pose], ...own } = features.get(made).params; return { ...pose, ...own }; }));
});

for (const [orient, message] of [[{ direction: "up" }, /direction must be/], [{ turn: "x" }, /turn must be/], [{ reference: [99, 0] }, /on the profile/], [{ along: "top" }, /start, middle or end/]]) {
  test(`refuses a pick with ${JSON.stringify(orient)} and adds nothing`, async () => {
    await assert.rejects(generate({ picks: [{ type: "plane", plane: "XY" }, { type: "vertex", at: [50, 0, 0], orient }] }), message);
    assert.equal(features.size, 0);
  });
}
