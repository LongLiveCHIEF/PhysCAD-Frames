import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

// A stand-in for PhysCAD with a timeline: a sketch of two lines, a plate, and what the plugin adds.
let commands, events, features, previews, steps, opened, broken, next, toasts, ran;
const change = (id, patch) => { features = features.map((f) => (f.id === id ? { ...f, ...plain(patch) } : f)); };
const add = (f) => { const id = `f${next++}`; features.push({ ...plain(f), id }); return id; };
const answers = {
  "material.set": () => {},
  "selection.set": ({ items }) => select(...items),
  "document.getJson": () => ({ json: JSON.stringify({ features, components: [] }) }),
  "sketch.get": ({ sketch }) => { const s = features.find((f) => f.id === sketch); return { entities: s.entities, frame: { origin: [0, 0, 0], xDir: [1, 0, 0], normal: [0, 0, 1] } }; },
  "inspect.body": () => ({ id: "plate", faces: [{ name: "top", surface: "plane", centroid: [5, 5, 10], normal: [0, 0, 1], xDir: [1, 0, 0] }], edges: [] }),
  "edit.applyOps": ({ ops: [{ feature, index }] }) => {
    const id = add(feature);
    if (index !== undefined) features.splice(index, 0, features.pop());
    return { results: [{ id }] };
  },
  "timeline.suppress": ({ id, suppressed }) => { change(id, { suppressed }); steps.push([suppressed ? "let go" : "hold", id]); },
  "timeline.move": ({ id, index }) => { const [f] = features.splice(features.findIndex((x) => x.id === id), 1); features.splice(index, 0, f); },
  "assembly.editRigidGroup": ({ id, bodies }) => { steps.push(["record", ...bodies, ...joints().filter((j) => !j.group).map((j) => j.id)]); },
  "timeline.edit": ({ id, patch }) => change(id, patch),
  "timeline.delete": ({ id }) => { features = features.filter((f) => f.id !== id); },
};
beforeEach(async () => {
  commands = {}; events = {}; toasts = []; ran = []; previews = []; steps = []; opened = 0; broken = false; next = 1;
  features = [
    { id: "s", type: "sketch", entities: [{ id: "a", kind: "line", a: [0, 0], b: [300, 0] }, { id: "b", kind: "line", a: [300, 0], b: [300, 200] }] },
    { id: "plate", type: "box" },
  ];
  load("src/main.js", {
    setInterval: () => 1, clearInterval() {},
    physcad: {
      tx: (text) => text,
      commands: { register: (def) => { commands[def.id] = def; }, run: async (id, args) => { ran.push(id); return plain((await (commands[id] ? commands[id].run(args) : answers[id](plain(args)))) ?? null); } },
      model: { document: async () => ({ bodies: features.filter((f) => f.type !== "joint"), components: [], timeline: features.map((f) => ({ ...f, state: broken && f.type === "joint" && !f.group ? "error" : "ok", message: "no" })) }) },
      features: {
        add: async (kind, params) => add({ type: "plugin", params }),
        update: async (id, params, opts) => { if (opts?.preview) previews.push(plain(params)); else change(id, { params }); return id; },
        get: async (id) => ({ ...features.find((f) => f.id === id), error: null }),
        endPreview: async () => true,
        list: async () => features.filter((f) => f.type === "plugin"),
      },
      document: { current: async () => ({ id: "d" }) },
      storage: { get: async () => null, set: async () => {} },
      events: { on: (name, fn) => { (events[name] ??= []).push(fn); } },
      ui: { addToolbarButton() {}, openPanel: async () => { opened++; }, toast: async (text) => { toasts.push(text); }, workspace: async () => "model" },
    },
  });
  await new Promise((done) => setTimeout(done));
});
const run = async (id, args = {}) => plain(await commands[id].run(args));
const generate = (args) => run("aluminumExtrusionGenerator", args);
const placedOn = async (id) => (await run("framePlacements", { ids: [id] })).frames[0].placed;
const line = (id) => ({ type: "entity", sketch: "s", id }), top = { type: "face", body: "plate", face: "top" };
const paramsOf = (id) => features.find((f) => f.id === id).params, joints = () => features.filter((f) => f.type === "joint");
const select = async (...picks) => { for (const fn of events.selectionChanged ?? []) await fn({ picks }); };

test("what an extrusion is placed on is kept with it", async () => {
  const { ids: [id] } = await generate({ picks: [line("a")], direction: "flat", turn: 90, matchLength: true });
  assert.deepEqual(await placedOn(id), { picks: [line("a")], direction: "flat", turn: 90, matchLength: true });
});

test("one made before that was kept is found on its line, however it lies there", async () => {
  for (const direction of ["flat", "out", "in"]) for (const turn of [0, 90, -30]) for (const along of ["start", "middle", "end"]) {
    const { ids: [id] } = await generate({ picks: [line("b")], direction, turn, along, length: 55 });
    delete paramsOf(id).placed;
    const found = await placedOn(id), where = `${direction} ${turn} ${along}`;
    assert.deepEqual(found, { picks: [line("b")], direction, turn, matchLength: false }, where);
  }
});

test("one on the origin is on the XY plane, and one in a place of its own isn't known", async () => {
  const { id } = await generate({});
  assert.deepEqual(await placedOn(id), { picks: [{ type: "plane", plane: "XY" }], direction: "out", turn: 0 });
  change(id, { params: { ...paramsOf(id), poses: [{ o: [1, 2, 3], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }] } });
  assert.equal(await placedOn(id), null);
});

test("changing only the profile leaves it where it is", async () => {
  const { ids: [id] } = await generate({ picks: [line("a")], direction: "flat", matchLength: true }), { poses, placed } = paramsOf(id);
  await generate({ id, series: "40", length: 300 });
  assert.deepEqual([paramsOf(id).poses, paramsOf(id).placed, paramsOf(id).series], [poses, placed, "40"]);
});

test("it can be turned, and put on another line at that one's length", async () => {
  const { ids: [id] } = await generate({ picks: [line("a")], direction: "flat", matchLength: true });
  await generate({ id, picks: [line("b")], direction: "flat", turn: 90, matchLength: true, preview: true });
  assert.deepEqual([previews.length, previews[0].length, previews[0].poses[0].o, paramsOf(id).length], [1, 200, [300, 0, 0], 300]);
  await generate({ id, picks: [line("b")], direction: "flat", turn: 90, matchLength: true });
  assert.deepEqual([paramsOf(id).length, paramsOf(id).poses[0].o, paramsOf(id).placed.turn], [200, [300, 0, 0], 90]);
});

const close = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} is not ${b}`));

test("revolved, it keeps running along its line, and standing it turns as before", async () => {
  const { ids: [id] } = await generate({ picks: [line("a")], direction: "flat", revolve: 90, matchLength: true });
  const [pose] = paramsOf(id).poses;
  close([...pose.o, ...pose.z, ...pose.x, ...pose.y], [0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0]);
  assert.equal((await placedOn(id)).revolve, 90);
  assert.deepEqual((await run("framesRefresh")).ids, []);
  for (const direction of ["out", "in"]) {
    const [a, b] = await Promise.all([{ turn: 30 }, { revolve: 30 }].map(async (by) => paramsOf((await generate({ picks: [line("a")], direction, ...by })).ids[0]).poses[0]));
    for (const k of ["x", "y", "z"]) close(a[k], b[k]);
  }
});

test("revolved on a body, its joint holds it by axes revolved about its length", async () => {
  const { ids: [id] } = await generate({ picks: [top], direction: "flat", revolve: 90 }), [{ a: { frame }, turn }] = joints();
  close([...frame.z, ...frame.x, ...frame.y], [1, 0, 0, 0, 0, 1, 0, -1, 0]);
  assert.equal(turn, undefined);
  assert.deepEqual(await placedOn(id), { picks: [top], direction: "flat", turn: 0, revolve: 90 });
});

test("moved onto a body it gets a joint, changed there, and gone once it's off it", async () => {
  const { ids: [id] } = await generate({ picks: [line("a")] });
  await generate({ id, picks: [top] });
  assert.equal(paramsOf(id).poses, undefined);
  const [joint] = joints();
  assert.deepEqual([joint.a.body, joint.b.face], [id, { body: "plate", face: "top" }]);
  await generate({ id, picks: [top], direction: "flat", turn: 45 });
  assert.deepEqual([joints().length, joints()[0].id, joints()[0].turn], [1, joint.id, 45]);
  delete paramsOf(id).placed;
  assert.deepEqual(await placedOn(id), { picks: [top], direction: "flat", turn: 45 });
  await generate({ id, picks: [line("a")] });
  assert.deepEqual([joints().length, paramsOf(id).poses.length], [0, 1]);
});

const grouped = async () => {
  const { ids: [one, two] } = await generate({ picks: [line("a"), line("b")] });
  const group = add({ type: "joint", group: true, a: { body: one }, b: { body: two }, members: { bodies: [one, two] } });
  return { one, two, group };
};
const order = () => features.map((f) => f.id);

test("one in a group is moved onto a body without the others, and the group then holds them as they are", async () => {
  const { one, two, group } = await grouped();
  await generate({ id: two, picks: [top] });
  const joint = joints().find((j) => !j.group).id;
  assert.deepEqual(steps, [["let go", group], ["record", one, two, joint], ["hold", group]]);
  assert.ok(order().indexOf(joint) < order().indexOf(group));
  // Off it again, the joint that moved it goes: the group has to be told then too.
  steps = [];
  await generate({ id: two, picks: [line("b")] });
  assert.deepEqual(steps, [["let go", group], ["record", one, two], ["hold", group]]);
});

test("placed on something made after its group, the group goes behind the joint", async () => {
  const { two, group } = await grouped();
  add({ type: "box" });
  const box = features.at(-1).id, inspect = answers["inspect.body"];
  answers["inspect.body"] = () => ({ ...inspect(), id: box });
  try { await generate({ id: two, picks: [{ ...top, body: box }] }); } finally { answers["inspect.body"] = inspect; }
  assert.deepEqual(order().slice(-3), [box, joints().find((j) => !j.group).id, group]);
});

test("a change that fails in a group leaves the group holding", async () => {
  const { two } = await grouped(), before = plain(features);
  broken = true;
  await assert.rejects(generate({ id: two, picks: [top] }));
  assert.deepEqual(plain(features).map(({ suppressed, ...f }) => f), before);
  assert.ok(!features.some((f) => f.suppressed));
});

test("a preview of several shows the others in the one it's on, placed from where its joint has it", async () => {
  const { ids: [one, two] } = await generate({ picks: [line("a"), line("b")] });
  const items = [{ id: two, series: "40", length: 200 }, { picks: [line("a")], direction: "flat", matchLength: true }];
  assert.equal((await run("framesPreview", { host: one, items })).unseen, 0);
  let [{ series, poses }] = previews;
  assert.deepEqual([series, poses.length, poses[1].shape.series, poses[1].o, poses[2].shape.length], ["20", 3, "40", [300, 100, 0], 300]);
  await generate({ id: one, picks: [top] }); // its place is now the joint's: 5, 5, 10
  previews = [];
  await run("framesPreview", { host: one, items });
  [{ poses }] = previews;
  assert.deepEqual([poses[0].o, poses[1].o], [[0, 0, 0], [300, 100, 0]]);
  await run("framesPreview", { host: one, items: [{ id: one, picks: [line("a")] }] });
  assert.deepEqual(previews[1].poses.map((p) => p.o), [[145, -5, -10]]);
  assert.equal(features.filter((f) => f.type === "plugin").length, 2);
});

test("several are changed at once, and nothing is if one of them is wrong", async () => {
  const { ids: [one, two] } = await generate({ picks: [line("a"), line("b")] }), before = plain(features);
  await assert.rejects(run("framesUpdate", { items: [{ id: one, series: "40" }, { id: two, length: 0 }] }), /length/);
  assert.deepEqual(plain(features), before);
  await run("framesUpdate", { items: [{ id: one, series: "40" }, { id: two, picks: [line("a")], direction: "flat", matchLength: true }] });
  assert.deepEqual([paramsOf(one).series, paramsOf(one).poses, paramsOf(two).length], ["40", before.find((f) => f.id === one).params.poses, 300]);
});

test("nothing changes when one can't be placed, and new ones aren't left behind when one after them can't be made", async () => {
  const { ids: [one] } = await generate({ picks: [line("a")] }), before = plain(features);
  await assert.rejects(run("framesUpdate", { items: [{ id: one, series: "40" }, { picks: [{ ...top, face: "gone" }] }] }), /isn't in the model/);
  assert.deepEqual(plain(features), before);
  broken = true;
  await assert.rejects(run("framesUpdate", { items: [{ picks: [line("b")] }, { id: one, picks: [top] }] }));
  assert.deepEqual(plain(features), before);
});

test("a frame changed to a sketch's profile, or to another material for it, is given that material, and otherwise keeps its own", async () => {
  const given = [], set = answers["material.set"];
  answers["material.set"] = ({ material }) => { given.push(material); };
  try {
    const section = { format: 1, id: "sketch:s", name: "Bar", loops: [[{ circle: [0, 0, 5] }]], material: "oak" };
    const { ids: [id] } = await generate({ picks: [line("a")] });
    given.length = 0;
    await run("framesUpdate", { items: [{ id, section }] });
    assert.deepEqual(given, ["oak"]);
    await run("framesUpdate", { items: [{ id, section, length: 50 }] });
    assert.deepEqual(given, ["oak"]);
    await run("framesUpdate", { items: [{ id, section: { ...section, material: "pvc" }, picks: [line("b")] }] });
    assert.deepEqual(given, ["oak", "pvc"]);
    await run("framesUpdate", { items: [{ id, series: "30" }] });
    assert.deepEqual(given, ["oak", "pvc"]);
  } finally { answers["material.set"] = set; }
});

test("a change that fails leaves it as it was", async () => {
  const { ids: [id] } = await generate({ picks: [line("a")] }), before = plain(features);
  broken = true;
  await assert.rejects(generate({ id, picks: [top] }));
  assert.deepEqual(plain(features), before);
  await assert.rejects(generate({ id, picks: [{ type: "face", body: id, face: "x" }] }), /on itself/);
  await assert.rejects(generate({ id, picks: [line("a"), line("b")] }), /one thing/);
});

test("selecting an extrusion doesn't open the panel", async () => {
  const { id } = await generate({});
  await select({ type: "face", body: id, face: "x" });
  await select({ type: "feature", id });
  assert.equal(opened, 0);
});

// ---- Following sketches.
const settle = () => new Promise((done) => setTimeout(done, 20));
const enter = async (workspace) => { for (const fn of events.workspaceChanged) fn({ workspace }); await settle(); };
/** Changes the sketch while it's open. */
const redraw = async (change) => { await enter("sketch"); change(features.find((f) => f.id === "s").entities); await enter("model"); };
const widen = ([a, b]) => { a.b = [500, 0]; b.a = [500, 0]; b.b = [500, 200]; };

test("closing a sketch puts the frames on its lines where those are now, at their length", async () => {
  const { ids: [one, two] } = await generate({ picks: [line("a"), line("b")], direction: "flat", matchLength: true, corner: "miter" }), trims = paramsOf(one).trims;
  const { ids: [set] } = await generate({ picks: [line("b")], direction: "flat", length: 55 });
  await redraw(widen);
  assert.deepEqual([one, two, set].map((id) => [paramsOf(id).length, paramsOf(id).poses[0].o]), [[500, [0, 0, 0]], [200, [500, 0, 0]], [55, [500, 0, 0]]]);
  assert.deepEqual([paramsOf(one).corners.type, paramsOf(one).trims.length], ["miter", trims.length]);
  assert.deepEqual([ran.filter((id) => id === "framesRefresh").length, toasts], [1, []]);
});

test("a sketch closed as it was, or opened and never closed, changes nothing", async () => {
  const { ids: [id] } = await generate({ picks: [line("a")], direction: "flat", matchLength: true });
  widen(features[0].entities); // while it's closed: nothing says so
  await enter("model");
  await redraw(() => {});
  assert.deepEqual([paramsOf(id).length, ran.includes("framesRefresh")], [300, false]);
  const { ids, missed } = await run("framesRefresh");
  assert.deepEqual([ids, missed, paramsOf(id).length], [[id], [], 500]);
  assert.deepEqual(await run("framesRefresh"), { ids: [], missed: [] });
});

test("a frame whose line is deleted stays as it was, which is said once, and the others follow", async () => {
  const { ids: [one, two] } = await generate({ picks: [line("a"), line("b")], direction: "flat", matchLength: true });
  features.find((f) => f.id === one).name = "Frame 1";
  await redraw((all) => { widen(all); all.shift(); });
  assert.deepEqual([paramsOf(one).length, paramsOf(two).poses[0].o], [300, [500, 0, 0]]);
  assert.deepEqual(toasts.length, 1);
  await redraw(([b]) => { b.b = [500, 250]; });
  assert.deepEqual([toasts.length, paramsOf(two).length], [1, 250]);
});

test("frames on a body's face follow by their joint, and one whose joint was deleted is left alone", async () => {
  const { ids: [one] } = await generate({ picks: [top] }), inspect = answers["inspect.body"];
  answers["inspect.body"] = () => ({ id: "plate", faces: [{ ...inspect().faces[0], centroid: [50, 5, 10] }], edges: [] });
  try { assert.deepEqual((await run("framesRefresh")).ids, []); } finally { answers["inspect.body"] = inspect; }
  assert.equal(joints().length, 1);
  features = features.filter((f) => f.type !== "joint");
  assert.deepEqual((await run("framesRefresh")).ids, []);
  assert.ok(paramsOf(one));
});

/** Runs a test with the sketch lying on top of the plate, whose center is at `center`. */
async function onPlate(test) {
  const get = answers["sketch.get"], inspect = answers["inspect.body"], plate = { center: [5, 5, 10] };
  answers["sketch.get"] = (args) => ({ ...get(args), plane: { type: "face", face: { body: "plate", face: "top" } }, frame: { origin: [0, 0, 10], xDir: [1, 0, 0], normal: [0, 0, 1] } });
  answers["inspect.body"] = () => ({ id: "plate", faces: [{ ...inspect().faces[0], centroid: plate.center }], edges: [] });
  try { await test(plate); } finally { answers["sketch.get"] = get; answers["inspect.body"] = inspect; }
}
const byHand = (offset, turn) => change(joints()[0].id, { offset, ...(turn === undefined ? {} : { turn }) });

test("an offset and a turn set by hand in the joint stay: the frame moves by as much as its line", () => onPlate(async (plate) => {
  const { ids: [id] } = await generate({ picks: [line("b")], direction: "flat", matchLength: true }), { id: joint, offset: [x, y], turn } = joints()[0];
  byHand([x + 7, y - 3, 30], turn + 15);
  assert.deepEqual((await run("framesRefresh")).ids, []); // it's no reason to move it
  await redraw(widen);
  const now = () => { const [j] = joints(); return [j.id, j.offset, j.turn]; };
  assert.deepEqual(now(), [joint, [x + 207, y - 3, 30], turn + 15]);
  // Again, and when the plate is what changes.
  await redraw(([, b]) => { b.a = [600, 0]; b.b = [600, 200]; });
  assert.deepEqual(now(), [joint, [x + 307, y - 3, 30], turn + 15]);
  plate.center = [105, 5, 10];
  assert.deepEqual((await run("framesRefresh")).ids, [id]);
  assert.deepEqual(now(), [joint, [x + 207, y - 3, 30], turn + 15]);
  assert.deepEqual((await run("framesRefresh")).ids, []);
}));

test("of a frame made by version 1.0, the height over its line stays", () => onPlate(async () => {
  const { ids: [id] } = await generate({ picks: [line("b")], direction: "flat", matchLength: true }), [x, y] = joints()[0].offset;
  const { joint: _, ...placed } = paramsOf(id).placed;
  change(id, { params: { ...paramsOf(id), placed } });
  byHand([x, y, 30]);
  assert.deepEqual((await run("framesRefresh")).ids, []);
  await redraw(widen);
  assert.deepEqual(joints()[0].offset, [x + 200, y, 30]);
}));

test("placing a frame again puts its joint where that says", () => onPlate(async () => {
  const { ids: [id] } = await generate({ picks: [line("b")], direction: "flat", matchLength: true }), { offset } = joints()[0];
  byHand([0, 0, 30]);
  await run("framesUpdate", { items: [{ id, picks: [line("b")], direction: "flat", matchLength: true }] });
  assert.deepEqual(joints()[0].offset, offset);
}));

test("on a sketch that lies on a body's face, the joint is moved to where the line is now", async () => {
  const get = answers["sketch.get"];
  answers["sketch.get"] = (args) => ({ ...get(args), plane: { type: "face", face: { body: "plate", face: "top" } }, frame: { origin: [0, 0, 10], xDir: [1, 0, 0], normal: [0, 0, 1] } });
  try {
    const { ids: [id] } = await generate({ picks: [line("b")], direction: "flat", matchLength: true }), was = joints()[0];
    assert.deepEqual((await run("framesRefresh")).ids, []);
    await redraw(widen);
    assert.deepEqual([joints().length, joints()[0].id, joints()[0].offset[0] - was.offset[0], paramsOf(id).length], [1, was.id, 200, 200]);
  } finally { answers["sketch.get"] = get; }
});
