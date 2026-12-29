// Frames trimmed by each other, and to faces, edges and planes, by the rules of Onshape's Frame trim: what main.js makes of them, built by build.js, checked by where they end.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

// A stand-in for PhysCAD with a block whose faces and edges are given, and a construction plane "p".
let commands, features, toasts, previews, next, fails, faces, edges, plane;
const answers = {
  "material.set": () => {},
  "document.getJson": () => ({ json: JSON.stringify({ features, components: [] }) }),
  "inspect.body": ({ body }) => { if (body !== "block") throw new Error("no such body"); return { name: "Block", faces, edges }; },
  "edit.applyOps": ({ ops: [{ feature }] }) => { const id = `f${next++}`; features.push({ ...feature, id }); return { results: [{ id }] }; },
  "sketch.get": () => ({ frame: plane }),
  "timeline.delete": ({ id }) => { features = features.filter((f) => f.id !== id); },
};
beforeEach(async () => {
  commands = {}; toasts = []; previews = []; next = 1; fails = () => false;
  features = [{ id: "p", type: "plane", name: "Offset Plane 1" }];
  faces = [
    { name: "low", surface: "plane", centroid: [50, 0, 80], normal: [0, 0, 1] },
    { name: "side", surface: "plane", centroid: [40, 0, 100], normal: [-1, 0, 0] },
    { name: "round", surface: "cylinder", centroid: [40, 0, 100], normal: [0, 0, 1] },
  ];
  edges = [
    { key: "across", curve: "line", midpoint: [40, 0, 150], endpoints: [[40, -20, 150], [40, 20, 150]] },
    { key: "slanted", curve: "line", midpoint: [0, 0, 150], endpoints: [[-10, 0, 140], [10, 0, 160]] },
    { key: "up", curve: "line", midpoint: [40, 0, 100], endpoints: [[40, 0, 80], [40, 0, 120]] },
    { key: "arc", curve: "circle", midpoint: [40, 0, 100] },
    ...[[-15, -15], [15, -15], [15, 15], [-15, 15]].map(([x, y], i, all) => ({ key: `rim${i}`, curve: "line", faces: ["low"], endpoints: [[x, y, 80], [...all[(i + 1) % 4], 80]] })),
  ];
  plane = { origin: [0, 0, 150], xDir: [1, 0, 0], normal: [0, 0.5, -Math.sqrt(3) / 2] };
  const find = (id) => features.find((f) => f.id === id);
  load("src/main.js", {
    setInterval: () => 1, clearInterval() {},
    physcad: {
      tx: (text, ...args) => text.replace(/\{(\d+)\}/g, (_, i) => args[i]),
      commands: { register: (def) => { commands[def.id] = def; }, run: async (id, args) => plain((await answers[id](plain(args))) ?? null) },
      model: { document: async () => ({ bodies: [], components: [], timeline: features }) },
      features: {
        add: async (kind, params) => { const id = `f${next++}`; features.push(plain({ id, name: `Frame ${id}`, type: "plugin", params })); return id; },
        update: async (id, params, opts) => { if (opts?.preview) previews.push(plain({ id, params })); else Object.assign(find(id), { params: plain(params), out: JSON.stringify(params) }); return id; },
        get: async (id) => ({ ...find(id), error: fails(find(id).params) ? "no" : null }),
        endPreview: async () => true, list: async () => features.filter((f) => f.type === "plugin"),
      },
      document: { current: async () => ({ id: "d" }) }, storage: { get: async () => null, set: async () => {} },
      events: { on() {} }, ui: { addToolbarButton() {}, toast: async (text) => { toasts.push(text); } },
    },
  });
  await new Promise((done) => setTimeout(done));
});
const run = async (id, args) => plain(await commands[id].run(args));
const paramsOf = (id) => features.find((f) => f.id === id).params;
const block = { format: 1, id: "bar", name: "Bar", loops: [[[-10, -10], [10, -10], [10, 10], [-10, 10]].map((p, i, all) => ({ line: [p, all[(i + 1) % 4]] }))] };
/** A 20x20 bar along +Z from the origin. */
const bar = async (more) => (await run("aluminumExtrusionGenerator", { section: block, length: 200, picks: [{ type: "plane", plane: "XY" }], ...more })).ids[0];
const face = (name) => ({ type: "face", body: "block", face: name }), edge = (key) => ({ type: "edge", body: "block", edge: key }), onPlane = (id) => ({ type: "plane", plane: id });
const trim = (id, ...cuts) => run("framesTrim", { items: [{ id, cuts: cuts.map((c) => (c.target || c.by ? c : { target: c })) }] });
/** A 20x20 bar along +X through (0, 0, z), from x = -at. */
const crossbar = async (z, { at = 100, ...more } = {}) => {
  const id = await bar(more), f = features.find((x) => x.id === id);
  f.params.poses = [{ o: [-at, 0, z], x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] }];
  return id;
};

const { build } = load("src/build.js");
const api = { line: (a, b) => ({ line: [a, b] }), arc: (a, m, b) => ({ arc: [a, m, b] }), circle: (...circle) => ({ circle }), polygon: (all) => all.map((p, i) => ({ line: [p, all[(i + 1) % all.length]] })) };
function inside(s, point) {
  let p = s.move ? point.map((v, i) => v - s.move[i]) : point;
  if (s.matrix) { const m = s.matrix, d = p.map((v, i) => v - m[12 + i]); p = [0, 4, 8].map((k) => d[0] * m[k] + d[1] * m[k + 1] + d[2] * m[k + 2]); }
  if (s.op === "box") return p.every((v, i) => v > 0 && v < s.size[i]);
  if (s.op === "cylinder") return p[2] > 0 && p[2] < s.h && Math.hypot(p[0], p[1]) < s.r;
  if (s.op === "extrude") {
    const [x, y] = p, ends = s.profile.map((c) => (c.line ?? c.arc)[0]);
    return p[2] > 0 && p[2] < s.h && ends.filter((a, i) => { const b = ends[(i + 1) % ends.length]; return (a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]); }).length % 2 === 1;
  }
  const [first, ...rest] = s.solids;
  return s.op === "cut" ? inside(first, p) && !rest.some((r) => inside(r, p)) : s.solids.some((r) => inside(r, p));
}
const built = (params) => plain(build(plain(params), api)).bodies[0];
/** From where to where a bar is, along Z at [x, y]. */
function span(params, x = 0.1, y = 0.1) {
  const { solid } = built(params), at = [];
  for (let z = -299.95; z < 500; z += 0.1) if (inside(solid, [x, y, z])) at.push(z);
  return [Math.round(at[0] - 0.05) + 0, Math.round(at.at(-1) + 0.05)];
}

test("a frame keeps the side a face looks at, or with flip the other one", async () => {
  const id = await bar();
  await trim(id, face("low"));
  assert.deepEqual(span(paramsOf(id)), [80, 200]);
  assert.equal(built(paramsOf(id)).name, "Bar x 120");
  assert.equal(paramsOf(id).length, 200); // as it was set
  await trim(id, { target: face("low"), flip: true });
  assert.deepEqual(span(paramsOf(id)), [0, 80]);
});

test("all frames keep the same side of a face, whichever way they run", async () => {
  const up = await bar(), down = await bar();
  features.find((f) => f.id === down).params.poses = [{ o: [0, 0, 200], x: [1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] }];
  for (const id of [up, down]) await trim(id, face("low"));
  assert.deepEqual([span(paramsOf(up)), span(paramsOf(down))], [[80, 200], [80, 200]]);
});

test("a trim only takes away: a frame that stops short isn't extended", async () => {
  const id = await bar();
  faces[0].centroid = [50, 0, -30];
  await assert.rejects(trim(id, face("low")), /doesn't reach/);
  await assert.rejects(trim(id, { target: face("low"), flip: true }), /nothing of it would be left/);
  // One end only partly behind a slanted plane loses just that corner.
  plane.origin = [0, 0, 200];
  await trim(id, onPlane("p"));
  assert.deepEqual([span(paramsOf(id), 0.1, 9), span(paramsOf(id), 0.1, -9)[1] < 196], [[0, 200], true]);
  assert.equal(built(paramsOf(id)).name, "Bar x 200");
});

test("a construction plane cuts at its slant, and no sketch is left behind", async () => {
  const id = await bar();
  await trim(id, onPlane("p"));
  // The plane goes through y = 0 at 150, and rises by tan 30 with y.
  for (const y of [-9, 0.1, 9]) assert.ok(Math.abs(span(paramsOf(id), 0.1, y)[1] - (150 + y * Math.tan(Math.PI / 6))) <= 1);
  assert.deepEqual(features.map((f) => f.id), ["p", id]);
});

test("an edge cuts along the plane through it that is most square to the frame, and the longer side stays", async () => {
  const id = await bar();
  await trim(id, edge("across"));
  assert.deepEqual([span(paramsOf(id), -9, -9), span(paramsOf(id), 9, 9)], [[0, 150], [0, 150]]);
  await trim(id, { target: edge("across"), flip: true });
  assert.deepEqual(span(paramsOf(id)), [150, 200]);
  await trim(id, edge("slanted"));
  assert.deepEqual([span(paramsOf(id), -9, 5)[1], span(paramsOf(id), 9, -5)[1]], [141, 159]);
});

test("with face boundaries, a face only trims if it goes all the way through the frame", async () => {
  const id = await bar();
  await trim(id, { target: face("low"), bounds: true }); // 30x30
  assert.deepEqual(span(paramsOf(id)), [80, 200]);
  await trim(id);
  edges = edges.map((e) => (e.faces ? { ...e, endpoints: e.endpoints.map(([x, y, z]) => [x / 3, y, z]) } : e)); // 10x30
  await assert.rejects(trim(id, { target: face("low"), bounds: true }), /all the way through/);
  await trim(id, face("low"));
});

test("both ends can be trimmed", async () => {
  const id = await bar();
  await trim(id, face("low"), onPlane("p"), edge("across"));
  assert.deepEqual(span(paramsOf(id), 0.1, 9), [80, 150]);
  assert.ok(span(paramsOf(id), 0.1, -9)[1] < 146);
});

test("what can't be trimmed to is refused, and nothing is changed", async () => {
  const id = await bar(), other = await bar(), was = plain(paramsOf(other));
  for (const [cut, why] of [[face("round"), /curved face/], [edge("arc"), /curved edge/], [face("side"), /runs along/], [edge("up"), /runs along/], [onPlane("XZ"), /runs along/],
    [face("gone"), /isn't in the model/], [{ type: "vertex", body: "block" }, /flat face, a straight edge or a plane/], [{ type: "face", body: id, face: "x" }, /to itself/]]) {
    await assert.rejects(run("framesTrim", { items: [{ id: other, cuts: [{ target: face("low") }] }, { id, cuts: [{ target: cut }] }] }), why);
  }
  await assert.rejects(trim(id, { by: [id] }), /by itself/);
  assert.deepEqual([paramsOf(id).cuts, paramsOf(other)], [undefined, was]);
});

test("a frame is cut by another's shape, and only the biggest piece stays", async () => {
  const id = await bar(), across = await crossbar(140);
  await trim(id, { by: [across] });
  assert.deepEqual([span(paramsOf(id)), span(paramsOf(id), 9, 9)], [[0, 130], [0, 130]]);
  assert.equal(built(paramsOf(id)).name, "Bar x 130");
  assert.deepEqual(span(paramsOf(across).poses ? { ...paramsOf(across), poses: undefined } : {}), [0, 200]); // the one it's cut by stays whole
  // Another below: the piece in between is now the smallest.
  await trim(id, { by: [across, await crossbar(100)] });
  assert.deepEqual(span(paramsOf(id)), [0, 90]);
  await trim(id, { by: [await crossbar(20)] });
  assert.deepEqual(span(paramsOf(id)), [30, 200]);
});

test("it's cut at a slant by one that runs at a slant", async () => {
  const id = await bar(), other = await crossbar(140), c = Math.SQRT1_2;
  features.find((f) => f.id === other).params.poses = [{ o: [-100 * c, 0, 140 - 100 * c], x: [0, 1, 0], y: [-c, 0, c], z: [c, 0, c] }];
  await trim(id, { by: [other] });
  // Its lower side goes through x = 0 at 140 - 10 * sqrt 2.
  for (const x of [-9, 0.1, 9]) assert.ok(Math.abs(span(paramsOf(id), x)[1] - (140 - 10 * Math.SQRT2 + x)) <= 1, String(span(paramsOf(id), x)));
  assert.ok(Math.abs(Number(built(paramsOf(id)).name.split("x ")[1]) - (150 - 10 * Math.SQRT2)) < 0.05);
});

test("a frame cut partway through stays in one piece", async () => {
  const id = await bar(), other = await crossbar(100);
  features.find((f) => f.id === other).params.poses[0].o[1] = 12; // over y = 2 to 22
  await trim(id, { by: [other] });
  assert.deepEqual(span(paramsOf(id), 0, -5), [0, 200]);
  const { solid } = built(paramsOf(id));
  assert.deepEqual([50, 100, 150].map((z) => inside(solid, [0.1, 5, z])), [true, false, true]);
  assert.equal(built(paramsOf(id)).name, "Bar x 200");
});

test("what is loose in the other's slots goes, and what still hangs on through a slot stays", async () => {
  const slotted = { section: undefined, profile: "t", series: "20", columns: 1, rows: 1, bore: 0 };
  const id = await bar(), other = await crossbar(140, slotted);
  await trim(id, { by: [other] });
  const { solid, name } = built(paramsOf(id)), at = (y, z) => inside(solid, [0.1, y, z]);
  assert.deepEqual([at(0.1, 133), at(4.5, 134), at(9, 131)], [true, true, false]); // through the slot that faces it, to its floor at 6.1
  assert.equal(name, "Bar x 136.1");
  for (const p of [[9, 140.1], [-9, 140.1], [0.1, 148], [0.1, 170], [5, 170]]) assert.equal(at(...p), false, String(p));
});

test("a frame that others don't reach isn't trimmed by them, nor one with equal pieces left", async () => {
  const id = await bar(), touching = await crossbar(210), middle = await crossbar(100), short = await crossbar(100, { at: 300 });
  for (const by of [touching, short]) await assert.rejects(trim(id, { by: [by] }), /doesn't reach/);
  await trim(id, { by: [middle] }).then(() => assert.throws(() => built(paramsOf(id)), /equal pieces/));
});

test("Refresh follows the frames it's trimmed by, and one that's deleted leaves the trim where it was", async () => {
  const id = await bar(), other = await crossbar(140), list = async () => (await run("frameTrims", { ids: [id] })).frames[0].cuts.map((c) => [c.text, c.state]);
  await trim(id, { by: [other] });
  assert.deepEqual(await list(), [[`Frame ${other}`, "ok"]]);
  features.find((f) => f.id === other).params.poses[0].o[2] = 160;
  assert.deepEqual((await run("frameTrimsRefresh", {})).ids, [id]);
  assert.deepEqual(span(paramsOf(id)), [0, 150]);
  features = features.filter((f) => f.id !== other);
  assert.deepEqual((await run("frameTrimsRefresh", {})).ids, []);
  assert.deepEqual([span(paramsOf(id)), await list()], [[0, 150], [["a deleted frame", "gone"]]]);
  // Still there when this one is moved.
  await run("framesUpdate", { items: [{ id, section: block, length: 200, picks: [{ type: "vertex", at: [0, 0, 30] }] }] });
  assert.deepEqual(span(paramsOf(id)), [30, 150]);
});

test("ordered groups: which frames are trimmed by those before them", async () => {
  const [a, b, c] = [await crossbar(140), await bar(), await crossbar(300)];
  const { fits, misses } = await run("frameTrimAt", { ids: [b, c], by: [a] });
  assert.deepEqual([fits, misses], [[b], [{ id: c, why: "that doesn't reach it" }]]);
});

test("a trim that PhysCAD can't build is taken back", async () => {
  const id = await bar(), was = plain(paramsOf(id));
  fails = (params) => !!params.cuts;
  await assert.rejects(trim(id, face("low")), /no/);
  assert.deepEqual(paramsOf(id), was);
});

test("trims are listed, and leaving one out takes it off", async () => {
  const id = await bar();
  await trim(id, face("low"), onPlane("p"));
  const list = async () => (await run("frameTrims", { ids: [id] })).frames[0].cuts.map((c) => [c.text, c.state]);
  assert.deepEqual(await list(), [["Face \u00b7 Block", "ok"], ["Offset Plane 1", "ok"]]);
  faces = [];
  assert.deepEqual((await list())[0], ["Deleted face", "gone"]);
  const [, kept] = (await run("frameTrims", { ids: [id] })).frames[0].cuts;
  await trim(id, kept);
  assert.deepEqual(await list(), [["Offset Plane 1", "ok"]]);
  await trim(id);
  assert.equal("cuts" in paramsOf(id), false);
});

test("Refresh trims again to where the target is, and leaves it where a deleted one was", async () => {
  const id = await bar();
  await trim(id, face("low"));
  assert.deepEqual((await run("frameTrimsRefresh", {})).ids, []);
  faces[0].centroid = [50, 0, 60];
  assert.deepEqual((await run("frameTrimsRefresh", {})).ids, [id]);
  assert.deepEqual(span(paramsOf(id)), [60, 200]);
  faces = [];
  assert.deepEqual((await run("frameTrimsRefresh", {})).ids, []);
  assert.deepEqual(span(paramsOf(id)), [60, 200]);
});

test("a frame keeps its trims when it's changed in the Frames panel, also in its preview", async () => {
  const id = await bar(), item = { id, section: block, length: 300 };
  await trim(id, face("low"));
  await run("framesPreview", { host: id, items: [item] });
  const { shared, ...shown } = previews.at(-1).params;
  assert.deepEqual(span({ ...shown, shared }), [80, 300]);
  await run("framesUpdate", { items: [item] });
  assert.deepEqual(span(paramsOf(id)), [80, 300]);
  // Moved, it's cut where the face is, not where it was cut before.
  plane = null;
  await run("framesUpdate", { items: [{ ...item, picks: [{ type: "vertex", at: [0, 0, 30] }] }] });
  assert.deepEqual(span(paramsOf(id)), [80, 330]);
});

test("a trim that no longer fits is kept but off, and comes back", async () => {
  const id = await bar();
  await trim(id, face("low"));
  await run("framesUpdate", { items: [{ id, section: block, length: 50 }] });
  assert.deepEqual([paramsOf(id).cuts[0].trim, span(paramsOf(id))], [null, [0, 50]]);
  assert.equal((await run("frameTrims", { ids: [id] })).frames[0].cuts[0].state, "off");
  await run("framesUpdate", { items: [{ id, section: block, length: 200 }] });
  assert.deepEqual(span(paramsOf(id)), [80, 200]);
});

test("where a target would trim several frames, and which it can't", async () => {
  const [a, b] = [await bar(), await bar({ picks: [{ type: "plane", plane: "YZ" }] })];
  const { fits, misses, text } = await run("frameTrimAt", { ids: [a, b], target: face("low") });
  assert.deepEqual([fits, misses, text], [[a], [{ id: b, why: "it runs along that" }], "Face \u00b7 Block"]);
});

/** Undo as PhysCAD's: each of `steps` is what the features were before it. */
let undone;
const undoes = (steps) => {
  undone = 0;
  const redos = [];
  answers["edit.undo"] = () => { undone++; if (steps.length) { redos.push(features); features = steps.pop(); } return { canUndo: steps.length > 0 }; };
  answers["edit.redo"] = () => { if (redos.length) { steps.push(features); features = redos.pop(); } return {}; };
};
test("trims of several frames are shown by really making them, and undone again", async () => {
  const ids = [await bar(), await bar()], was = plain(features), items = ids.map((id) => ({ id, cuts: [{ target: face("low") }] }));
  await run("framesTrim", { items, trial: true });
  assert.deepEqual(ids.map((id) => span(paramsOf(id))), [[80, 200], [80, 200]]);
  assert.deepEqual((await run("frameTrims", { ids })).frames.map((f) => f.cuts), [[], []]); // they aren't kept
  undoes([[], was, plain(features)]); // something was picked since
  await run("framesTrimBack", {});
  await run("framesTrimBack", {}); // nothing more is undone
  assert.deepEqual([features, undone], [was, 2]);
});

test("tried trims that can't be undone are taken off, and the trims from before stay", async () => {
  const ids = [await bar(), await bar()];
  await trim(ids[0], edge("across"));
  const was = plain(features);
  await run("framesTrim", { items: ids.map((id) => ({ id, cuts: [{ target: face("low") }] })), trial: true });
  undoes([]);
  await run("framesTrimBack", {});
  const settings = (all) => all.map((f) => f.params);
  assert.deepEqual(settings(features), settings(was));
});

test("trimming while trims are tried keeps nothing of the trial", async () => {
  const ids = [await bar(), await bar()], items = ids.map((id) => ({ id, cuts: [{ target: face("low") }] }));
  await run("framesTrim", { items, trial: true });
  await run("framesTrim", { items });
  for (const id of ids) assert.deepEqual([paramsOf(id).tried, paramsOf(id).cuts.length, span(paramsOf(id))], [undefined, 1, [80, 200]]);
});

test("a C-beam trims others by its own outline", async () => {
  const size = { series: "20", columns: 4, cBeam: true }, id = await bar(), other = await crossbar(140, { section: undefined, profile: "t", bore: 0, ...size });
  await trim(id, { by: [other] });
  const [tool] = paramsOf(id).cuts[0].trim.tools;
  assert.deepEqual(Object.fromEntries(Object.keys(size).map((k) => [k, tool[k]])), size);
  assert.ok(!("rows" in tool));
  const a = built(paramsOf(id)).solid, b = built(paramsOf(other)).solid;
  // Nowhere in both.
  let left = 0;
  for (let x = -9.7; x < 10; x += 1.9) for (let y = -9.7; y < 10; y += 1.9) for (let z = 80.3; z < 200; z += 1.3) {
    if (inside(a, [x, y, z])) { left++; assert.ok(!inside(b, [x, y, z]), `${[x, y, z]} is in both`); }
  }
  assert.ok(left > 0);
});
