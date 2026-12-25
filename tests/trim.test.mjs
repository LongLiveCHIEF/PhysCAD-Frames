import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

// Frames are built by build.js, trimmed by main.js's frameTrim, and looked at as points in space: a joint is right when no
// point is in two frames, and none that was in a frame before is missing where they meet.
const api = {
  line: (a, b) => ({ line: [a, b] }),
  arc: (start, through, end) => ({ arc: [start, through, end] }),
  polygon: (points) => points.map((p, i) => ({ line: [p, points[(i + 1) % points.length]] })),
};
const { build } = load("build.js");
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((v) => v / Math.hypot(...a));
const [X, Y, Z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const SAME = { o: [0, 0, 0], axes: [X, Y, Z] };
const turnBy = (axes, v) => v.map((_, i) => axes.reduce((sum, axis, k) => sum + axis[i] * v[k], 0));
const moveBy = ({ o, axes }, p) => turnBy(axes, p).map((v, i) => v + o[i]);

// Its history is a list of whole documents, one more for each command that changes something, as in PhysCAD; `extra` is anything else in the document.
let commands, features, moved, buildError, events, history, at, front, extra, dirty;
const snapshot = () => JSON.stringify({ features: [...features], extra });
const record = () => { dirty = false; history.splice(++at, Infinity, snapshot()); };
const go = (step) => {
  if (!history[at + step]) return { canUndo: at > 0 };
  const state = JSON.parse(history[at += step]);
  features = new Map(state.features);
  extra = state.extra;
  return { canUndo: at > 0 };
};
const answers = {
  "inspect.body": ({ body }) => ({ faces: facesOf(body) }),
  "document.getJson": () => snapshot(),
  "edit.undo": () => go(-1),
  "edit.redo": () => go(1),
};
beforeEach(() => {
  commands = {}; features = new Map(); moved = {}; buildError = null; events = {}; history = []; at = -1; front = "d1"; extra = 0; dirty = false;
  load("main.js", {
    setTimeout() {},
    physcad: {
      tx: (text, ...args) => text.replace(/\{(\d+)\}/g, (_, i) => args[i]),
      commands: { register: (def) => { commands[def.id] = { run: async (args) => { try { return await def.run(args); } finally { if (dirty) record(); } } }; }, run: async (id, args) => commands[id] ? commands[id].run(args) : answers[id]?.(args) },
      document: { current: async () => ({ id: front }) },
      features: {
        update: async (id, params) => { features.get(id).params = plain(params); dirty = true; return id; },
        list: async () => [...features.values()],
        get: async (id) => ({ ...plain(features.get(id)), error: features.get(id).params.trims ? buildError : null }),
      },
      storage: { set: async () => {} }, events: { on: (name, fn) => { (events[name] ??= []).push(fn); } }, ui: { addToolbarButton() {} },
    },
  });
});

// A frame along a line, with the profile's +Y toward `up`. motion: where a joint or a move has taken it since.
function frame(id, o, along, { up = Z, length = 200, series = "20", motion = SAME, ...rest } = {}) {
  const z = unit(along), x = cross(up, z);
  features.set(id, { id, name: id, params: { profile: "t", series, columns: 1, rows: 1, length, bore: 0, poses: [{ o, x, y: up, z }], ...rest } });
  moved[id] = motion;
}
// A tube or pipe, whose section can be drawn anywhere about its own origin.
const tube = (w, h, x = 0, y = 0) => ({ section: { format: 1, id: "tube", name: "Tube", loops: [api.polygon([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])] } });
const pipe = (r) => ({ section: { format: 1, id: "pipe", name: "Pipe", loops: [[{ circle: [0, 0, r] }], [{ circle: [0, 0, r - 2] }]] } });
const trim = async (joint, ...frames) => plain(await commands.frameTrim.run({ frames, joint }));

// What build.js describes, for a point in the document: in the blank's outer shape and in nothing cut from its ends.
function solidAt(id) {
  const { params } = features.get(id), pose = params.poses?.[0] ?? { o: [0, 0, 0], x: X, y: Y, z: Z };
  let solid = build(params, api).bodies[0].solid;
  if (params.poses) [solid] = solid.solids;
  const [blank, ...cutters] = solid.op === "cut" ? solid.solids : [solid];
  const cuts = cutters.filter((c) => c.matrix), ends = blank.profile?.flatMap((c) => c.line ?? c.arc) ?? [[-blank.r, -blank.r], [blank.r, blank.r]];
  const box = [0, 1].map((k) => [Math.min, Math.max].map((most) => most(...ends.map((p) => p[k])) + blank.move[k]));
  const local = (p, o, axes) => { const d = p.map((v, i) => v - o[i]); return axes.map((axis) => dot(d, axis)); };
  return {
    pose, blank, cuts,
    has(p) {
      const q = local(local(p, moved[id].o, moved[id].axes), pose.o, [pose.x, pose.y, pose.z]);
      if (box.some(([least, most], k) => q[k] < least || q[k] > most) || q[2] < blank.move[2] || q[2] > blank.move[2] + blank.h) return false;
      if (blank.op === "cylinder" && Math.hypot(q[0] - blank.move[0], q[1] - blank.move[1]) > blank.r) return false;
      return !cuts.some(({ op, matrix: m, move, size, r, h }) => {
        const c = local(q, [12, 13, 14].map((k, i) => m[k] + move[i]), [m.slice(0, 3), m.slice(4, 7), m.slice(8, 11)]);
        return op === "cylinder" ? Math.hypot(c[0], c[1]) < r && c[2] > 0 && c[2] < h : c.every((v, i) => v > 0 && v < size[i]);
      });
    },
  };
}

// The faces inspect.body would give: the profile's sides, and the ends with the planes that cut them.
function facesOf(id) {
  const { pose, blank, cuts } = solidAt(id), axes = [pose.x, pose.y, pose.z], found = [];
  const place = (c) => moveBy(moved[id], moveBy({ o: pose.o, axes }, c));
  const add = (n, c) => {
    const normal = turnBy(axes, n), k = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
    found.push({
      name: `${id}:${normal[k] < 0 ? "-" : "+"}${"xyz"[k]}#~${found.length}`, surface: "plane",
      normal: turnBy(moved[id].axes, normal), centroid: place(c),
    });
  };
  if (blank.op === "cylinder") found.push({ name: `${id}:cylinder`, surface: "cylinder", radius: blank.r, axis: { origin: place(blank.move), dir: turnBy(moved[id].axes, pose.z) } });
  for (const { line } of blank.profile ?? []) if (line) {
    const [a, b] = line, d = unit([b[0] - a[0], b[1] - a[1]]);
    add([d[1], -d[0], 0], [(a[0] + b[0]) / 2 + blank.move[0], (a[1] + b[1]) / 2 + blank.move[1], blank.move[2] + blank.h / 3]);
  }
  for (const [n, sign, at] of [[[0, 0, -1], -1, blank.move[2]], [Z, 1, blank.move[2] + blank.h]]) {
    const slanted = cuts.filter((b) => b.op === "box" && b.matrix[10] * sign > 0);
    // The end of the blank itself is cut away by a slanted cut.
    if (!slanted.length) add(n, [blank.move[0], blank.move[1], at]);
    for (const { matrix: m, size, move } of slanted) add(m.slice(8, 11), [0, 1, 2].map((i) => m[12 + i] + move[i] + (m[i] * size[0] + m[4 + i] * size[1]) / 2));
  }
  return found;
}

// Points around a joint: how many are in more than one frame, and which are in any.
function around(at, ids, r = 24) {
  const solids = ids.map(solidAt), filled = new Set();
  let shared = 0;
  for (let i = -r; i <= r; i += 3) for (let j = -r; j <= r; j += 3) for (let k = -r; k <= r; k += 3) {
    const p = [at[0] + i + 0.13, at[1] + j + 0.29, at[2] + k + 0.41], n = solids.filter((s) => s.has(p)).length;
    if (n > 1) shared++;
    if (n) filled.add([i, j, k].join());
  }
  return { shared, filled };
}
const trimsOf = (id) => features.get(id).params.trims ?? [];
const joinsCleanly = async (joint, at, ids) => {
  const before = around(at, ids);
  assert.ok(before.shared > 0, "they overlap to begin with");
  const result = await trim(joint, ...ids), after = around(at, ids);
  assert.equal(after.shared, 0, "no overlap is left");
  for (const p of before.filled) assert.ok(after.filled.has(p), `nothing is missing at ${p}`);
  return result;
};

for (const joint of ["miter", "butt"]) {
  test(`${joint}: a square corner`, async () => {
    frame("a", [0, 0, 0], X); frame("b", [0, 0, 0], Y);
    assert.deepEqual(await joinsCleanly(joint, [0, 0, 0], ["a", "b"]), { joints: 1, changed: ["a", "b"] });
  });
  for (const degrees of [35, 60, 130, 160]) test(`${joint}: a corner of ${degrees} degrees, end to start`, async () => {
    const r = degrees * Math.PI / 180;
    frame("a", [200, 0, 0], [-1, 0, 0]); frame("b", [0, 0, 0], [Math.cos(r), Math.sin(r), 0]);
    await joinsCleanly(joint, [0, 0, 0], ["a", "b"]);
  });
  test(`${joint}: frames of different sizes`, async () => {
    frame("a", [0, 0, 0], X, { series: "40" }); frame("b", [0, 0, 0], Y, { rows: 2 });
    await joinsCleanly(joint, [0, 0, 0], ["a", "b"]);
  });
  test(`${joint}: three frames in one corner`, async () => {
    frame("a", [0, 0, 0], X); frame("b", [0, 0, 0], Y); frame("c", [0, 0, 0], Z, { up: Y });
    assert.equal((await joinsCleanly(joint, [0, 0, 0], ["a", "b", "c"])).joints, 3);
  });
  test(`${joint}: placed by a corner of the profile instead of its center`, async () => {
    // Both on the outside of their lines, as a frame drawn by its inner edges is.
    frame("a", [0, 0, 0], X, { reference: [-10, 0] }); frame("b", [0, 0, 0], Y, { reference: [10, 0] });
    const [a, b] = ["a", "b"].map((id) => solidAt(id).pose);
    const at = a.x.map((v, i) => 10 * v - 10 * b.x[i]);
    await trim(joint, "a", "b");
    assert.equal(around(at, ["a", "b"]).shared, 0);
    assert.ok(around(at, ["a", "b"], 6).filled.size > 100, "the corner is filled");
  });
  test(`${joint}: one ending partway along another is cut against its side, and the other is left whole`, async () => {
    frame("a", [0, 0, 0], X); frame("b", [100, 0, 0], Y);
    assert.deepEqual(await joinsCleanly(joint, [100, 0, 0], ["a", "b"]), { joints: 1, changed: ["b"] });
    assert.deepEqual(trimsOf("b"), [{ end: "start", with: "a", offset: -10, normal: [0, 0, -1] }]);
  });
  test(`${joint}: a whole rectangle at once, and again without a change`, async () => {
    frame("a", [0, 0, 0], X); frame("b", [200, 0, 0], Y); frame("c", [200, 200, 0], [-1, 0, 0]); frame("d", [0, 200, 0], [0, -1, 0]);
    const ids = ["a", "b", "c", "d"];
    assert.deepEqual(await trim(joint, ...ids), { joints: 4, changed: ids });
    for (const at of [[0, 0, 0], [200, 0, 0], [200, 200, 0], [0, 200, 0]]) assert.equal(around(at, ids).shared, 0);
    assert.deepEqual(await trim(joint, ...ids), { joints: 4, changed: [] });
  });
  test(`${joint}: frames moved since they were built, by a joint or by hand`, async () => {
    // Built on the origin and taken to a corner far away, turned every which way.
    const x = unit([1, 2, 2]), y = unit(cross(Z, x)), z = cross(x, y), o = [50, -30, 80];
    frame("a", [0, 0, 0], X, { motion: { o, axes: [x, y, z] } });
    frame("b", [0, 0, 0], Z, { up: Y, poses: undefined, motion: { o, axes: [z, x, y] } });
    await joinsCleanly(joint, o, ["a", "b"]);
    assert.deepEqual((await trim(joint, "a", "b")).changed, [], "found again where it is once trimmed");
  });
}

test("a miter cuts both alike, and a butt lets the first given run through", async () => {
  frame("a", [0, 0, 0], X); frame("b", [0, 0, 0], Y);
  const names = () => ["a", "b"].map((id) => plain(build(features.get(id).params, api).bodies[0].name).split("x").at(-1));
  await trim("miter", "a", "b");
  assert.deepEqual(names(), ["210", "210"]);
  await trim("butt", "a", "b");
  assert.deepEqual(names(), ["210", "190"]);
  await trim("butt", "b", "a");
  assert.deepEqual(names(), ["190", "210"]);
});

test("none takes off the trims between the frames given, or all of one frame's", async () => {
  frame("a", [0, 0, 0], X); frame("b", [0, 0, 0], Y); frame("c", [200, 0, 0], Y);
  await trim("miter", "a", "b", "c");
  await trim("none", "a", "b");
  assert.deepEqual([trimsOf("a").map((t) => t.with), trimsOf("b"), trimsOf("c").length], [["c"], [], 1]);
  await trim("none", "a");
  assert.deepEqual(trimsOf("a"), []);
});

test("trims stay when a frame is edited", async () => {
  frame("a", [0, 0, 0], X); frame("b", [0, 0, 0], Y);
  await trim("miter", "a", "b");
  const before = trimsOf("a");
  await commands.aluminumExtrusionGenerator.run({ id: "a", length: 300 });
  assert.deepEqual(trimsOf("a"), before);
});

test("frames that don't meet, or run the same way, are refused", async () => {
  frame("a", [0, 0, 0], X); frame("b", [0, 0, 50], Y); frame("c", [200, 0, 0], X); frame("d", [100, -100, 0], Y);
  await assert.rejects(trim("miter", "a", "b"), /None of these frames meet/);
  await assert.rejects(trim("miter", "a", "c"), /None of these frames meet/);
  await assert.rejects(trim("butt", "a", "d"), /None of these frames meet/); // they cross, each running on
  await assert.rejects(trim("miter", "a"), /at least two/);
});

test("when a trimmed frame can't be built, all are put back", async () => {
  frame("a", [0, 0, 0], X); frame("b", [0, 0, 0], Y);
  buildError = "It broke";
  await assert.rejects(trim("miter", "a", "b"), /It broke/);
  assert.deepEqual([trimsOf("a"), trimsOf("b")], [[], []]);
});

for (const joint of ["miter", "butt"]) {
  test(`${joint}: tubes drawn from a corner of their section`, async () => {
    frame("a", [0, 0, 0], X, tube(30, 20)); frame("b", [0, 0, 0], Y, tube(30, 20, -30, 0));
    await trim(joint, "a", "b");
    // Each center line is 15 along the other and 10 up.
    const [a, b] = ["a", "b"].map((id) => solidAt(id).pose), at = a.x.map((v, i) => 15 * v - 15 * b.x[i] + 10 * Z[i]);
    assert.equal(around(at, ["a", "b"]).shared, 0);
    assert.ok(around(at, ["a", "b"], 9).filled.size >= 7 ** 3, "the corner is filled");
    assert.equal((await trim(joint, "a", "b")).changed.length, 0);
  });
}

test("miter: two pipes meet on one plane", async () => {
  frame("a", [0, 0, 0], X, pipe(12)); frame("b", [0, 0, 0], Y, pipe(12));
  await trim("miter", "a", "b");
  assert.equal(around([0, 0, 0], ["a", "b"]).shared, 0);
  assert.ok(solidAt("a").has([-10, -10.5, 0]) || solidAt("b").has([-10, -10.5, 0]), "out to the corner");
});

for (const [what, make] of [["a pipe", pipe(12)], ["a thinner pipe", pipe(8)], ["an extrusion", {}]]) {
  test(`butt: ${what} is shaped to fit round the pipe it stops against`, async () => {
    frame("a", [-100, 0, 0], X, pipe(12)); frame("b", [0, 0, 0], [0.5, 1, 0], make);
    await trim("butt", "a", "b");
    const has = (id, p) => solidAt(id).has(p);
    assert.equal(around([0, 0, 0], ["a", "b"]).shared, 0);
    assert.ok(!has("b", [5.9, 11.8, 0]) && has("b", [6.2, 12.4, 0]), "it reaches the pipe in the middle");
    const side = [4, 8, 7.5]; // beside the middle it reaches further in
    assert.ok(Math.hypot(8.95, 7.5) < 12 && !has("b", side) && has("b", [4.9, 9.8, 7.5]), "and round it at the sides");
  });
}

test("a pipe that was moved is refused, as nothing tells how it is turned", async () => {
  frame("a", [0, 0, 0], X, pipe(12)); frame("b", [0, 0, 0], Y, { ...pipe(12), motion: { o: [5, 0, 0], axes: [X, Y, Z] } });
  await assert.rejects(trim("miter", "a", "b"), /b is round and has been moved/);
});

// ---- The panel's preview.
const preview = async (joint, ...frames) => plain(await commands.trimPreview.run({ frames, joint }));
const closePanel = async () => { for (const fn of events.panelClosed) fn({ panel: "trim" }); await commands.trimPreview.run({}); };
const corner = () => { frame("a", [0, 0, 0], X); frame("b", [0, 0, 0], Y); frame("c", [200, 0, 0], Y); record(); };
const allTrims = () => ["a", "b", "c"].map((id) => trimsOf(id));

test("closing the panel without Trim puts every frame back, and leaves nothing to undo", async () => {
  corner();
  await trim("butt", "a", "c"); // there before the panel was opened
  const before = snapshot(), step = at;
  await preview("miter", "a", "b");
  assert.equal(trimsOf("b").length, 1);
  await preview("miter", "a", "b", "c");
  await preview("butt", "b", "a", "c");
  await preview("none", "a", "b", "c");
  await closePanel();
  assert.equal(snapshot(), before);
  assert.equal(at, step);
});

test("the preview follows the order: whichever is higher runs through", async () => {
  corner();
  const offsets = () => ["a", "b"].map((id) => trimsOf(id)[0].offset);
  await preview("butt", "a", "b");
  assert.deepEqual(offsets(), [10, -10]);
  await preview("butt", "b", "a");
  assert.deepEqual(offsets(), [-10, 10]);
});

test("a frame taken off the list goes back to how it was", async () => {
  corner();
  await preview("miter", "a", "b", "c");
  await preview("miter", "a", "b");
  assert.deepEqual([trimsOf("a").map((t) => t.with), trimsOf("c")], [["b"], []]);
  assert.match((await preview("miter", "a")).problem, /at least two/);
  assert.deepEqual(allTrims(), [[], [], []]);
  assert.match((await preview("miter", "b", "c")).problem, /None of these frames meet/);
});

test("what was done to the model meanwhile stays when the preview goes", async () => {
  corner();
  await preview("miter", "a", "b");
  extra = "something drawn"; record();
  await closePanel();
  assert.deepEqual(allTrims(), [[], [], []]);
  assert.equal(extra, "something drawn");
});

test("a tool in use isn't put down by undoing the preview", async () => {
  corner();
  await preview("miter", "a", "b");
  const step = at;
  for (const fn of events.toolChanged) fn({ tool: "extrude" });
  await closePanel();
  assert.deepEqual(allTrims(), [[], [], []]);
  assert.ok(at > step, "put back as a change, not by undo");
});

test("closed while another document is in front, it is put back once its own is", async () => {
  corner();
  await preview("miter", "a", "b");
  front = "d2";
  await closePanel();
  assert.equal(trimsOf("a").length, 1);
  front = "d1";
  await commands.trimPreview.run({}); // as its timer does
  assert.deepEqual(allTrims(), [[], [], []]);
});
