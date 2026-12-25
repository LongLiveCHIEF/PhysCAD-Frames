// Run with: node --test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const context = vm.createContext({});
for (const file of ["custom.js", "build.js"]) vm.runInContext(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), context);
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

test("sketch points come along; construction curves don't", () => {
  const p = profile([...rect(0, 0, 10, 10), { kind: "point", p: [0, 5] }, { ...line([0, 0], [10, 10]), construction: true }]);
  assert.deepEqual(p.points, [[-5, 0]]);
  assert.equal(p.loops.length, 1);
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

test("a file gives one profile or a list, and anything else is refused", () => {
  const one = JSON.stringify(context.sectionFromSketch([circle([0, 0], 5), { kind: "point", p: [0, 5] }], { name: "Bar", material: "" }));
  assert.equal(context.sectionsInFile(one)[0].name, "Bar");
  assert.equal(JSON.parse(one).points[0].label, "Sketch point 1");
  assert.ok(!("material" in JSON.parse(one)));
  assert.equal(context.sectionsInFile(`[${one},${one}]`).length, 2);
  for (const text of ["not JSON", "[]", "{}", "null", "[null]"]) assert.throws(() => context.sectionsInFile(text), /no frame profiles/);
  assert.throws(() => context.sectionsInFile('[{"loops":[[{}]]}]'), /damaged/);
  assert.throws(() => context.sectionsInFile(JSON.stringify({ loops: [[{ circle: [0, 0, 5] }], [{ circle: [5, 0, 2] }]] })), /cross or touch/);
});
