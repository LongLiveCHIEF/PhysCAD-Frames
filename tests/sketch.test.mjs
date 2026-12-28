// Run with: node --test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const context = vm.createContext({});
for (const file of ["src/sketch.js", "src/build.js"]) vm.runInContext(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), context);
// Copied out of the context, or deepEqual sees another realm's arrays.
const profile = (entities) => JSON.parse(JSON.stringify(context.profileFromSketch(entities)));
const refused = (entities, message) => assert.throws(() => context.profileFromSketch(entities), (e) => message.test(e.message));

const line = (a, b) => ({ kind: "line", a, b });
const arc = (a, m, b) => ({ kind: "arc", a, m, b });
const circle = (c, r) => ({ kind: "circle", c, r });
const loop = (...p) => p.map((a, i) => line(a, p[(i + 1) % p.length]));
const rect = (x0, y0, x1, y1) => loop([x0, y0], [x1, y0], [x1, y1], [x0, y1]);
const joined = (curves) => curves.every((c, i) => {
  const ends = (k) => k.line ?? k.arc, next = ends(curves[(i + 1) % curves.length]);
  return JSON.stringify(ends(c).at(-1)) === JSON.stringify(next[0]);
});

test("a tube: the outline first, then its hole, centered", () => {
  const p = profile([...rect(12, 12, 48, 28), ...rect(10, 10, 50, 30)]);
  assert.equal(p.width, 40);
  assert.equal(p.height, 20);
  assert.equal(p.loops.length, 2);
  assert.deepEqual(p.loops[0][0], { line: [[-20, -10], [20, -10]] });
  assert.ok(p.loops.every(joined));
});

test("lines in any order and direction are chained counter-clockwise", () => {
  const [a, b, c, d] = rect(0, 0, 10, 10), flip = (l) => line(l.b, l.a);
  const p = profile([flip(c), a, flip(d), b]);
  assert.equal(p.loops[0].length, 4);
  assert.ok(joined(p.loops[0]));
  assert.ok(context.area2(context.outlineOf(p.loops[0])) > 0);
});

test("small gaps between ends are closed", () => {
  const p = profile([line([0, 0], [10, 0]), line([10.0004, 0], [10, 10]), line([10, 10.0004], [0, 0.0003])]);
  assert.ok(joined(p.loops[0]));
});

test("a pipe of two circles", () => {
  const p = profile([circle([5, 5], 8), circle([5, 5], 10)]);
  assert.deepEqual(p.loops, [[{ circle: [0, 0, 10] }], [{ circle: [0, 0, 8] }]]);
});

test("an arc's bulge counts in the size", () => {
  const p = profile([line([0, 10], [0, 0]), line([0, 0], [20, 0]), line([20, 0], [20, 10]), arc([20, 10], [10, 20], [0, 10])]);
  assert.equal(p.width, 20);
  assert.equal(p.height, 20);
});

test("sketch points come along, and construction curves as guides, not as part of the profile", () => {
  const p = profile([...rect(0, 0, 10, 10), { kind: "point", p: [0, 5] }, { ...line([0, 0], [10, 10]), construction: true }]);
  assert.deepEqual(p.points, [[-5, 0]]);
  assert.equal(p.loops.length, 1);
  assert.deepEqual(p.guides, [{ line: [[-5, -5], [5, 5]] }]);
});

test("the plugin's own V-slot outline survives the round trip", () => {
  const api = { line: (a, b) => ({ line: [a, b] }), arc: (a, m, b) => ({ arc: [a, m, b] }), polygon: () => [] };
  const { solid } = context.build({ profile: "v", series: "20", columns: 2, rows: 1, length: 1, bore: 0 }, api).bodies[0];
  const outline = solid.op === "cut" ? solid.solids[0].profile : solid.profile;
  const p = profile(outline.map((c) => (c.line ? line(...c.line) : arc(...c.arc))));
  assert.equal(p.loops[0].length, outline.length);
  assert.deepEqual([p.width, p.height], [40, 20]);
});

test("what can't be a profile is refused, saying why", () => {
  refused([], /no lines/);
  refused(rect(0, 0, 10, 10).slice(1), /gap at/);
  refused([...rect(0, 0, 10, 10), ...rect(10, 10, 20, 20)], /More than two/);
  refused([...rect(0, 0, 10, 10), ...rect(20, 0, 30, 10)], /more than one piece/);
  refused([...rect(0, 0, 10, 10), circle([10, 5], 2)], /cross or touch/);
  refused(loop([0, 0], [10, 10], [10, 0], [0, 10]), /cross or touch/);
  refused([...rect(0, 0, 30, 30), ...rect(5, 5, 25, 25), ...rect(10, 10, 20, 20)], /inside a hole/);
  refused([{ kind: "spline", via: [] }], /another kind/);
});

test("the biggest sketch allowed is read quickly", () => {
  const n = 400, ring = Array.from({ length: n }, (_, i) => [100 * Math.cos(2 * Math.PI * i / n), 100 * Math.sin(2 * Math.PI * i / n)]);
  const from = performance.now();
  assert.equal(profile(loop(...ring)).loops[0].length, n);
  assert.ok(performance.now() - from < 1000);
});

test("any construction curve comes along to be shown, with its points", () => {
  const guide = (e) => { const { guides, points } = profile([...rect(-5, -5, 5, 5), { ...e, construction: true }]); return [guides, points]; };
  assert.deepEqual(guide(circle([20, 0], 3)), [[{ circle: [20, 0, 3] }], []]);
  assert.deepEqual(guide(arc([0, 0], [1, 1], [2, 0])), [[{ arc: [[0, 0], [1, 1], [2, 0]] }], []]);
  assert.deepEqual(guide({ kind: "spline", a: [0, 0], via: [[1, 2]], b: [3, 0] }), [[{ through: [[0, 0], [1, 2], [3, 0]] }], [[0, 0], [1, 2], [3, 0]]]);
  const [[ellipse], points] = guide({ kind: "ellipse", c: [0, 0], m: [10, 0], n: [0, 4] });
  assert.deepEqual(points, [[0, 0], [10, 0], [0, 4]]);
  for (const [x, y] of ellipse.through) assert.ok(Math.abs((x / 10) ** 2 + (y / 4) ** 2 - 1) < 1e-5);
  const [[half]] = guide({ kind: "ellipse", c: [0, 0], m: [10, 0], n: [0, 4], a: [10, 0], b: [-10, 0] });
  assert.ok(half.through.every(([, y]) => y >= 0) && half.through.at(-1)[0] === -10);
  const [[conic]] = guide({ kind: "conic", a: [0, 0], b: [2, 0], apex: [1, 2], rho: 0.5 });
  assert.deepEqual(conic.through[4], [1, 1]); // rho of the way from the chord to the apex
  assert.deepEqual(guide({ kind: "text", text: "A" }), [[], []]);
});

// ---- The sketches of tests/basic.physcad, a document saved by PhysCAD.
const saved = JSON.parse(readFileSync(new URL("basic.physcad", import.meta.url), "utf8")).features.filter((f) => f.type === "sketch");
const triangle = saved.find((s) => s.name === "Triangle");
const sectionOf = (sketch, material = "pvc") => JSON.parse(JSON.stringify(context.sectionFromSketch(sketch, material)));

test("the Triangle sketch is a profile of its own shape, name and material", () => {
  const section = sectionOf(triangle), corners = triangle.entities.flatMap((e) => [e.a, e.b]);
  assert.deepEqual([section.id, section.name, section.material], [`sketch:${triangle.id}`, "Triangle", "pvc"]);
  assert.equal(section.loops.flat().length, triangle.entities.length);
  for (const loop of section.loops) {
    assert.equal(loop.length, 3);
    assert.ok(joined([...loop]) && context.area2(context.outlineOf(loop)) > 0);
  }
  // Centered on its middle, with every corner of the sketch where it was drawn.
  const mid = [0, 1].map((k) => (Math.min(...corners.map((p) => p[k])) + Math.max(...corners.map((p) => p[k]))) / 2);
  const at = section.loops.flat().map((c) => c.line[0]);
  for (const p of corners) assert.ok(at.some((q) => Math.hypot(q[0] + mid[0] - p[0], q[1] + mid[1] - p[1]) < 1e-5), `${p} is missing`);
});

test("the Triangle sketch is one triangle inside another: a tube, with the area PhysCAD gives it", () => {
  const { loops } = sectionOf(triangle), [outside, hole] = loops.map((loop) => context.area2(context.outlineOf(loop)) / 2);
  assert.equal(loops.length, 2);
  assert.ok(Math.abs(outside - hole - 795.2) < 1e-3);
});

test("the Triangle sketch builds a body with straight sides", () => {
  const section = sectionOf(triangle), reference = section.loops[0][0].line[0];
  const [body] = context.build({ section, length: 250, reference, along: "start" }, {}).bodies;
  assert.equal(body.name, "Triangle x 250");
  const blank = body.solid.op === "cut" ? body.solid.solids[0] : body.solid;
  assert.equal(blank.h, 250);
  assert.deepEqual([...blank.move], [-reference[0], -reference[1], 0]);
});

test("the Basic sketch, whose two shapes share a side, is refused", () => {
  assert.throws(() => sectionOf(saved.find((s) => s.name === "Basic")), /gap at|More than two/);
});
