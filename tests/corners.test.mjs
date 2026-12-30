// Frames joined at their corners: what main.js makes of their ends, built by build.js, checked as solids.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

// A stand-in for PhysCAD with one sketch, whose lines are given as [a, b].
let commands, features, toasts, previews, next, fails;
const answers = {
  "material.set": () => {},
  "document.getJson": () => ({ json: JSON.stringify({ features, components: [] }) }),
  "sketch.get": () => ({ entities: features[0].entities, frame: { origin: [0, 0, 0], xDir: [1, 0, 0], normal: [0, 0, 1] } }),
  "timeline.delete": ({ id }) => { features = features.filter((f) => f.id !== id); },
};
beforeEach(async () => {
  commands = {}; toasts = []; previews = []; next = 1; fails = () => false;
  features = [{ id: "s", type: "sketch", entities: [] }];
  const find = (id) => features.find((f) => f.id === id);
  load("src/main.js", {
    setInterval: () => 1, clearInterval() {},
    physcad: {
      tx: (text, ...args) => text.replace(/\{(\d+)\}/g, (_, i) => args[i]),
      commands: { register: (def) => { commands[def.id] = def; }, run: async (id, args) => plain((await answers[id](plain(args))) ?? null) },
      model: { document: async () => ({ bodies: [], components: [], timeline: features }) },
      features: {
        add: async (kind, params) => { const id = `f${next++}`; features.push(plain({ id, type: "plugin", params })); return id; },
        update: async (id, params, opts) => { if (opts?.preview) previews.push(plain(params)); else find(id).params = plain(params); return id; },
        get: async (id) => ({ ...find(id), error: fails(find(id).params) ? "no" : null }),
        supportsAddPreview: true, endPreview: async () => true, list: async () => features.filter((f) => f.type === "plugin"),
      },
      document: { current: async () => ({ id: "d" }) }, storage: { get: async () => null, set: async () => {} },
      events: { on() {} }, ui: { addToolbarButton() {}, toast: async (text) => { toasts.push(text); } },
    },
  });
  await new Promise((done) => setTimeout(done));
});
const run = async (id, args) => plain(await commands[id].run(args));
const draw = (...lines) => { features[0].entities = lines.map(([a, b], i) => ({ id: `l${i}`, kind: "line", a, b })); };
const picks = (...order) => order.map((i) => ({ type: "entity", sketch: "s", id: `l${i}` }));
const generate = async (order, corner, more) => (await run("aluminumExtrusionGenerator", { picks: picks(...order), direction: "flat", matchLength: true, corner, ...more })).ids;
const paramsOf = (id) => features.find((f) => f.id === id).params;

// ---- The solids, as "is this point in it".
const { build } = load("src/build.js"), api = {
  line: (a, b) => ({ line: [a, b] }), arc: (a, m, b) => ({ arc: [a, m, b] }), polygon: (p) => p.map((a, i) => ({ line: [a, p[(i + 1) % p.length]] })),
};
function inLoop(loop, [x, y]) {
  if (loop[0].circle) { const [cx, cy, r] = loop[0].circle; return Math.hypot(x - cx, y - cy) < r; }
  const pts = loop.flatMap((c) => (c.line ? [c.line[0]] : [c.arc[0], c.arc[1]]));
  return pts.reduce((odd, [x0, y0], i) => { const [x1, y1] = pts[(i + 1) % pts.length]; return (y0 > y) !== (y1 > y) && x < x0 + (x1 - x0) * (y - y0) / (y1 - y0) ? !odd : odd; }, false);
}
function inside(s, point) {
  let p = s.move ? point.map((v, i) => v - s.move[i]) : point;
  if (s.matrix) { const m = s.matrix, d = p.map((v, i) => v - m[12 + i]); p = [0, 4, 8].map((k) => d[0] * m[k] + d[1] * m[k + 1] + d[2] * m[k + 2]); }
  if (s.op === "box") return p.every((v, i) => v > 0 && v < s.size[i]);
  if (s.op === "cylinder") return Math.hypot(p[0], p[1]) < s.r && p[2] > 0 && p[2] < s.h;
  if (s.op === "extrude") return p[2] > 0 && p[2] < s.h && inLoop(s.profile, p);
  const [first, ...rest] = s.solids;
  return s.op === "cut" ? inside(first, p) && !rest.some((r) => inside(r, p)) : s.solids.some((r) => inside(r, p));
}
const bodies = (params) => plain(build(plain(params), api)).bodies;
const solid = (id) => bodies(paramsOf(id))[0].solid;
const nameOf = (id) => bodies(paramsOf(id))[0].name;
// A solid bar, so that every point of its outline is in it.
const bar = (w, h, id = "bar") => ({ format: 1, id: `${id}${w}x${h}`, name: "Bar", loops: [[[-w, -h], [w, -h], [w, h], [-w, h]].map((p, i, all) => ({ line: [p, all[(i + 1) % 4]].map((q) => q.map((v) => v / 2)) }))] });
const rod = (r) => ({ format: 1, id: `rod${r}`, name: "Rod", loops: [[{ circle: [0, 0, r] }]] });
/** Over a grid round a place: how many points are in none of the frames, and in more than one. */
function filled(ids, [cx, cy, cz], [w, h, d], step = 1.7) {
  const solids = ids.map(solid), count = { none: 0, more: 0, all: 0 };
  for (let x = cx - w / 2 + 0.31; x < cx + w / 2; x += step) for (let y = cy - h / 2 + 0.23; y < cy + h / 2; y += step) for (let z = cz - d / 2 + 0.17; z < cz + d / 2; z += step) {
    const n = solids.filter((s) => inside(s, [x, y, z])).length;
    count.all++;
    if (!n) count.none++;
    if (n > 1) count.more++;
  }
  return count;
}
const L = () => draw([[0, 0], [300, 0]], [[0, 0], [0, 200]]);

test("without a corner type nothing changes", async () => {
  L();
  for (const corner of [undefined, "none"]) for (const id of await generate([0, 1], corner)) {
    assert.deepEqual([paramsOf(id).trims, paramsOf(id).corners], [undefined, undefined]);
  }
  await assert.rejects(generate([0, 1], "weld"), /corner type/);
});

for (const corner of ["butt", "coped", "miter"]) {
  test(`${corner}: two bars fill their corner, whichever way their lines run and whichever point is the reference`, async () => {
    const a = [[0, 0], [300, 0]], b = [[0, 0], [0, 200]];
    for (const lines of [[a, b], [[...a].reverse(), b], [a, [...b].reverse()], [[...a].reverse(), [...b].reverse()]]) for (const reference of [[0, 0], [10, 10], [-10, 0]]) {
      draw(...lines);
      const ids = await generate([0, 1], corner, { section: bar(20, 20), reference });
      // Where the middles of both end up, from the frames themselves: their corner is a 20 mm cube there.
      const mid = ids.map((id) => { const { poses: [p] } = paramsOf(id); return p.o.map((v, i) => v - reference[0] * p.x[i] - reference[1] * p.y[i]); });
      const { none, more } = filled(ids, [mid[1][0], mid[0][1], mid[0][2]], [20, 20, 20]);
      assert.deepEqual([none, more], [0, 0], `${JSON.stringify(lines)} ${reference}`);
    }
  });
}

test("butt: the higher one runs through, and the lower one is cut", async () => {
  L();
  let [a, b] = await generate([0, 1], "butt");
  assert.deepEqual([nameOf(a), nameOf(b)], ["T-slot extrusion 20x20x310", "T-slot extrusion 20x20x190"]);
  [b, a] = await generate([1, 0], "butt");
  assert.deepEqual([nameOf(a), nameOf(b)], ["T-slot extrusion 20x20x290", "T-slot extrusion 20x20x210"]);
  assert.deepEqual([paramsOf(a).length, paramsOf(b).length], [300, 200]); // as they were set
});

test("a rectangle is joined at all four corners", async () => {
  draw([[0, 0], [300, 0]], [[300, 0], [300, 200]], [[300, 200], [0, 200]], [[0, 200], [0, 0]]);
  const lengths = async (corner) => (await generate([0, 1, 2, 3], corner)).map((id) => Number(nameOf(id).split("x").at(-1)));
  assert.deepEqual(await lengths("butt"), [320, 200, 300, 180]);
  assert.deepEqual(await lengths("miter"), [320, 220, 320, 220]);
});

test("miter: both are cut at half the angle, also when it isn't square", async () => {
  for (const angle of [40, 60, 120, 150]) {
    const t = angle * Math.PI / 180;
    draw([[0, 0], [300, 0]], [[0, 0], [300 * Math.cos(t), 300 * Math.sin(t)]]);
    const ids = await generate([0, 1], "miter", { section: bar(20, 20) });
    for (const id of ids) {
      const [{ normal }] = paramsOf(id).trims;
      assert.ok(Math.abs(Math.asin(Math.abs(normal[2])) * 180 / Math.PI - angle / 2) < 1e-4);
    }
    assert.equal(filled(ids, [0, 0, 0], [80, 80, 20]).more, 0);
  }
});

test("butt and coped at other angles: they don't overlap, and all of the lower one's end is against the higher one", async () => {
  for (const corner of ["butt", "coped"]) for (const section of [bar(20, 20), rod(10)]) for (const angle of [45, 70, 110, 135]) {
    const t = angle * Math.PI / 180;
    draw([[0, 0], [300, 0]], [[0, 0], [300 * Math.cos(t), 300 * Math.sin(t)]]);
    const ids = await generate([0, 1], corner, { section });
    assert.equal(filled(ids, [0, 0, 0], [80, 80, 20]).more, 0, `${corner} ${angle}`);
    // Just inside the higher one, along where the lower one's edges come in.
    const high = solid(ids[0]);
    for (const side of [-9.9, 9.9]) assert.ok(inside(high, [9.9 / Math.tan(t) - side / Math.sin(t), 9.85, 0]), `${corner} ${angle} ${side}`);
  }
});

test("coped: a rod is cut to fit round the other, and a flat side needs no more than a butt", async () => {
  L();
  const [high, low] = await generate([0, 1], "coped", { section: rod(10) });
  const [{ cope }] = paramsOf(low).trims, solids = [high, low].map(solid);
  assert.ok(cope && !paramsOf(high).trims.some((t) => t.cope));
  for (const z of [-9.5, -7, 0, 7, 9.5]) { // just off the higher one's surface
    const y = Math.sqrt(100 - z * z);
    assert.deepEqual(solids.map((s) => inside(s, [0, y + 0.05, z])), [false, true], `at ${z}`);
    assert.deepEqual(solids.map((s) => inside(s, [0, y - 0.05, z])), [true, false], `at ${z}`);
  }
  const [, flat] = await generate([0, 1], "coped", { section: bar(20, 20) });
  assert.equal(paramsOf(flat).trims[0].cope, undefined);
  const [, butt] = await generate([0, 1], "butt", { section: rod(10) });
  assert.deepEqual([paramsOf(butt).trims[0].cope, paramsOf(butt).trims[0].to], [undefined, -10]);
});

test("one that ends partway along another stops against it, whichever is higher", async () => {
  draw([[0, 0], [300, 0]], [[100, 0], [100, 200]]);
  for (const corner of ["butt", "coped", "miter"]) for (const order of [[0, 1], [1, 0]]) {
    const ids = await generate(order, corner, { section: bar(20, 20) }), [through, stops] = order[0] ? [...ids].reverse() : ids;
    assert.deepEqual([paramsOf(through).trims, nameOf(stops)], [undefined, "Bar x 190"]);
  }
});

test("frames that cross, run side by side or don't reach each other aren't joined", async () => {
  draw([[0, 0], [300, 0]], [[100, -100], [100, 100]], [[0, 50], [300, 50]], [[500, 0], [500, 100]]);
  for (const id of await generate([0, 1, 2, 3], "butt")) assert.equal(paramsOf(id).trims, undefined);
});

test("three that meet don't overlap: two in line with one between them, and the corner of a box", async () => {
  draw([[-100, 0], [0, 0]], [[0, 0], [100, 0]], [[0, 0], [0, 100]]);
  for (const corner of ["butt", "coped", "miter"]) for (const order of [[0, 1, 2], [2, 1, 0], [0, 2, 1], [1, 2, 0]]) {
    const { more, none } = filled(await generate(order, corner, { section: bar(20, 20) }), [0, 0, 0], [40, 20, 20]);
    assert.deepEqual([more, none], [0, 0], `${corner} ${order}`);
  }
  L();
  for (const corner of ["butt", "coped", "miter"]) for (const k of [0, 1, 2]) {
    const all = picks(0, 1), post = { type: "vertex", at: [0, 0, 0], orient: { direction: "out" } };
    all.splice(k, 0, post);
    const { ids } = await run("aluminumExtrusionGenerator", { picks: all, direction: "flat", matchLength: true, length: 100, corner, section: bar(20, 20) });
    assert.deepEqual(filled(ids, [0, 0, 0], [20, 20, 20]), { none: 0, more: 0, all: 1728 }, `${corner} ${k}`);
  }
});

test("a wide and a narrow one: the miter's cut starts at the outer corner of both", async () => {
  L();
  const [a, b] = await generate([0, 1], "butt", { section: bar(20, 40) }); // 20 across, 40 up from the sketch or the other way round
  assert.equal(filled([a, b], [0, 0, 0], [60, 60, 40]).more, 0);
  await run("framesUpdate", { items: [{ id: b, section: bar(40, 40) }], corner: "miter", order: [a, b] });
  assert.equal(filled([a, b], [0, 0, 0], [60, 60, 40]).more, 0);
  assert.ok(paramsOf(a).trims.every((t) => Math.abs(Math.abs(t.normal[2]) - Math.SQRT1_2) < 1e-6));
});

test("the preview shows the corners, with each profile in it once", async () => {
  L();
  await run("extrusionPreview", { picks: picks(0, 1), direction: "flat", matchLength: true, corner: "coped", section: rod(10) });
  const draft = features.at(-1).params;
  assert.deepEqual([draft.shared.length, draft.poses[1].trims[0].cope.loop], [1, 0]);
  const shown = bodies(draft).map((b) => b.solid), ids = await generate([0, 1], "coped", { section: rod(10) }), made = ids.map(solid);
  for (const p of [[-9, 0, 0], [0, 9.9, 0], [0, 10.1, 0], [0, 7, 8], [0, 100, 0], [5, 5, 5]]) assert.deepEqual(shown.map((s) => inside(s, p)), made.map((s) => inside(s, p)), `${p}`);
});

test("frames already made can be joined, put in another order, and let go again", async () => {
  L();
  const ids = await generate([0, 1], "none"), [a, b] = ids, before = plain(features);
  await run("framesPreview", { host: a, items: [], corner: "butt", order: [b, a] });
  assert.deepEqual(plain(features), before);
  assert.deepEqual(bodies(previews[0]).map((x) => x.solid && x.name), ["T-slot extrusion 20x20x290", "Preview"]);
  await run("framesUpdate", { items: [], corner: "butt", order: [b, a] });
  assert.deepEqual([nameOf(a), nameOf(b)], ["T-slot extrusion 20x20x290", "T-slot extrusion 20x20x210"]);
  assert.deepEqual([paramsOf(b).corners.rank, paramsOf(a).corners.rank, paramsOf(a).corners.set === paramsOf(b).corners.set], [0, 1, true]);
  await run("framesUpdate", { items: [], corner: "butt", order: [a, b] });
  assert.deepEqual([nameOf(a), nameOf(b)], ["T-slot extrusion 20x20x310", "T-slot extrusion 20x20x190"]);
  await run("framesUpdate", { items: [], corner: "none", order: [a, b] });
  assert.deepEqual(ids.map((id) => paramsOf(id).trims), [undefined, undefined]);
  await assert.rejects(run("framesUpdate", { items: [], corner: "butt", order: [a, "gone"] }), /isn't in the model/);
});

test("changing one that is joined cuts the others to match, also when it's changed by itself", async () => {
  L();
  const [a, b] = await generate([0, 1], "butt");
  await run("framesPreview", { host: a, items: [{ id: a, series: "40", length: 300 }] });
  assert.equal(previews[0].poses.length, 2); // b shows shorter
  await run("aluminumExtrusionGenerator", { id: a, series: "40", length: 300 });
  assert.deepEqual([nameOf(a), nameOf(b)], ["T-slot extrusion 40x40x310", "T-slot extrusion 20x20x180"]);
  await run("framesUpdate", { items: [{ id: a, picks: [{ type: "vertex", at: [0, 0, 900] }], length: 50 }] });
  assert.deepEqual([paramsOf(a).trims, paramsOf(b).trims], [undefined, undefined]);
  assert.equal(paramsOf(a).corners.type, "butt"); // and joined again once it's back
});

test("a new one is joined with the rest of the group", async () => {
  L();
  const [a] = await generate([0], "none");
  const line = { picks: picks(1), direction: "flat", matchLength: true };
  const { ids: [b] } = await run("framesUpdate", { items: [line], corner: "butt", order: [0, a] });
  assert.deepEqual([nameOf(a), nameOf(b)], ["T-slot extrusion 20x20x290", "T-slot extrusion 20x20x210"]);
});

test("one that can't be cut keeps its length, and that is said", async () => {
  L();
  fails = (params) => params.trims?.some((t) => t.to < 0);
  const [a, b] = await generate([0, 1], "butt");
  assert.deepEqual([nameOf(a), nameOf(b)], ["T-slot extrusion 20x20x310", "T-slot extrusion 20x20x200"]);
  assert.match(toasts[0], /^1 of the frames/);
});

test("C-beams are joined by the size they have", async () => {
  draw([[0, 0], [200, 0]], [[0, 0], [0, 200]]);
  const ids = await generate([0, 1], "butt", { series: "20", cBeam: true });
  assert.deepEqual(ids.map(nameOf), ["T-slot C-beam 80x40x240", "T-slot C-beam 80x40x160"]);
  assert.equal(filled(ids, [0, 0, 0], [90, 90, 50]).more, 0);
});

test("fractional frames are joined by their size in mm", async () => {
  draw([[0, 0], [200, 0]], [[0, 0], [0, 200]]);
  const ids = await generate([0, 1], "butt", { series: "10in" });
  assert.deepEqual(ids.map(nameOf), ["T-slot extrusion 1x1 in x 212.7", "T-slot extrusion 1x1 in x 187.3"]);
  assert.equal(filled(ids, [0, 0, 0], [60, 60, 50]).more, 0);
});

test("a frame coped to a C-beam goes into its channel, not its slots", async () => {
  draw([[0, 0], [200, 0]], [[0, 0], [0, 200]]);
  const cBeam = { profile: "t", series: "20", columns: 4, cBeam: true, bore: 0, length: 200 };
  // Its channel towards the other frame, then away from it; 1 cell fits in the channel, 4 go round it as well.
  for (const [y, x, deep] of [[[0, 1, 0], [0, 0, -1], 200], [[0, -1, 0], [0, 0, 1], 180]]) for (const rows of [1, 4]) for (const corner of ["butt", "coped"]) {
    const what = `${corner}, ${rows} rows, channel along ${y}`, ids = await generate([0, 1], "none", { series: "20" });
    Object.assign(paramsOf(ids[0]).poses[0], { x, y });
    await run("framesUpdate", { items: [{ id: ids[0], ...cBeam }, { id: ids[1], profile: "t", series: "20", columns: 1, rows, bore: 0, length: 200 }], order: ids, corner });
    assert.equal(filled(ids, [0, 0, 0], [60, 60, 90], 2.9).more, 0, `${what}: they don't overlap`);
    const long = Number(nameOf(ids[1]).split("x").at(-1));
    assert.ok(Math.abs(long - (corner === "coped" ? deep : 180)) < 1, `${what}: ${long}`);
  }
});
