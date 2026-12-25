import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

// A stand-in for PhysCAD, with only what these tests reach: features, storage and the commands in `answers`.
let commands, features, ran, stored, answers, buildError;
beforeEach(() => {
  commands = {}; features = new Map(); ran = []; stored = {}; buildError = null;
  answers = { "timeline.delete": ({ id }) => { features.delete(id); } };
  load("main.js", {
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
      storage: { set: async (key, value) => { stored[key] = plain(value); } },
      events: { on() {} },
      ui: { addToolbarButton() {}, openPanel() {} },
    },
  });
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
  assert.deepEqual(ran, []);
});

test("when one can't be built, nothing is left half placed", async () => {
  buildError = "It broke";
  await assert.rejects(generate({ picks: [{ type: "plane", plane: "XY" }] }), /It broke/);
  assert.equal(features.size, 0);
});
