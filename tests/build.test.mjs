import assert from "node:assert/strict";
import { test } from "node:test";
import { load, plain } from "./load.mjs";

const line = (a, b) => ({ line: [a, b] });
const api = {
  kind: "extrusion",
  line,
  arc: (start, through, end) => ({ arc: [start, through, end] }),
  circle: (x, y, r) => ({ circle: [x, y, r] }),
  polygon: (points) => points.map((p, i) => line(p, points[(i + 1) % points.length])),
};
const { build } = load("src/build.js");
const bodies = (params) => plain(build({ profile: "t", series: "20", columns: 1, rows: 1, length: 100, bore: 0, ...params }, api).bodies);
const solidOf = (params) => bodies(params)[0].solid;
const blankOf = (solid) => (solid.op === "cut" ? solid.solids[0] : solid);

const points = (curve) => curve.line ?? curve.arc;
const close = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
const area = (loop) => loop.map((c) => points(c)[0])
  .reduce((sum, [x, y], i, all) => { const [u, v] = all[(i + 1) % all.length]; return sum + x * v - u * y; }, 0) / 2;

function assertLoop(profile, what) {
  profile.forEach((curve, i) => {
    assert.ok(points(curve).flat().every(Number.isFinite), `${what}: curve ${i} has a coordinate that isn't a number`);
    assert.ok(close(points(curve).at(-1), points(profile[(i + 1) % profile.length])[0]), `${what}: open after curve ${i}`);
  });
}

function assertNoCrossing(profile, what) {
  const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const chords = profile.map((c) => [points(c)[0], points(c).at(-1)]);
  chords.forEach(([a, b], i) => chords.slice(i + 1).forEach(([c, d], j) => {
    const crosses = side(a, b, c) * side(a, b, d) < -1e-9 && side(c, d, a) * side(c, d, b) < -1e-9;
    assert.ok(!crosses, `${what}: curves ${i} and ${i + 1 + j} cross`);
  }));
}

for (const profile of ["t", "v"]) for (const series of ["20", "30", "40"]) {
  test(`${profile}-slot, ${series} series: every size is a closed outline that fills its cells`, () => {
    for (let columns = 1; columns <= 4; columns++) for (let rows = 1; rows <= 4; rows++) {
      const what = `${columns}x${rows}`, W = columns * series, H = rows * series;
      const solid = solidOf({ profile, series, columns, rows, bore: 4 }), outline = blankOf(solid).profile;
      assertLoop(outline, what);
      assertNoCrossing(outline, what);
      const all = outline.flatMap(points);
      for (const [axis, size] of [[0, W], [1, H]]) {
        assert.ok(Math.abs(Math.min(...all.map((p) => p[axis])) + size / 2) < 1e-9, `${what}: starts at its edge`);
        assert.ok(Math.abs(Math.max(...all.map((p) => p[axis])) - size / 2) < 1e-9, `${what}: ends at its edge`);
      }
      assert.ok(!all.some(([x, y]) => Math.abs(x) > W / 2 - 1e-9 && Math.abs(y) > H / 2 - 1e-9), `${what}: its corners are rounded`);
      assert.ok(area(outline) > 0 && area(outline) < W * H, `${what}: counter-clockwise, and less than a full block`);

      const cutters = solid.solids.slice(1), cavities = cutters.filter((c) => c.op === "extrude");
      assert.equal(cutters.length - cavities.length, columns * rows, `${what}: a bore in each cell`);
      assert.equal(cavities.length, (columns - 1) * rows + columns * (rows - 1), `${what}: a cavity between neighbors`);
      cavities.forEach((c, i) => { assertLoop(c.profile, `${what} cavity ${i}`); assertNoCrossing(c.profile, `${what} cavity ${i}`); });
      for (const c of cutters) assert.ok(c.move[2] < 0 && c.move[2] + c.h > 100, `${what}: cuts run past both ends`);
    }
  });
}

test("a single cell without a bore needs no cuts", () => {
  assert.equal(solidOf({}).op, "extrude");
});

test("a V-slot opens wider at the face than a T-slot", () => {
  assert.ok(area(blankOf(solidOf({ profile: "v" })).profile) < area(blankOf(solidOf({ profile: "t" })).profile));
});

test("features saved before there were profiles, references and poses still build, as T-slot", () => {
  const params = { series: "20", columns: 1, rows: 1, length: 100, bore: 4.2 };
  const old = plain(build(params, api).bodies);
  assert.deepEqual(old, bodies({ bore: 4.2, reference: [0, 0], along: "start" }));
  assert.equal(old[0].name, "T-slot extrusion 20x20x100");
});

test("an unknown series is refused", () => {
  assert.throws(() => bodies({ series: "25" }), /Unknown series: 25/);
});

test("the reference point is put on the origin", () => {
  for (const [along, z] of [["start", 0], ["middle", -50], ["end", -100]]) {
    assert.deepEqual(blankOf(solidOf({ reference: [10, -5], along })).move, [-10, 5, z]);
  }
});

test("each pose gives a body with its own id, place and length", () => {
  const pose = { o: [1, 2, 3], x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0] };
  const made = bodies({ poses: [pose, { ...pose, length: 250, along: "middle" }] });
  assert.deepEqual(made.map((b) => b.id), ["extrusion", "extrusion2"]);
  assert.deepEqual(made.map((b) => b.name), ["T-slot extrusion 20x20x100", "T-slot extrusion 20x20x250"]);
  assert.deepEqual(made[0].solid.matrix, [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 2, 3, 1]);
  assert.equal(blankOf(made[1].solid.solids[0]).move[2], -125);
});

test("a preview with nowhere to go is still a body, as a feature must have one", () => {
  const made = bodies({ draft: true, poses: [] });
  assert.equal(made.length, 1);
  assert.equal(made[0].name, "Preview");
});

test("each of the preview's bodies has a reference point of its own", () => {
  const pose = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  const [own, shared] = bodies({ draft: true, reference: [10, 0], poses: [{ ...pose, reference: [-10, 10] }, pose] });
  const alone = (reference) => bodies({ draft: true, reference, poses: [pose] })[0].solid;
  assert.deepEqual(own.solid, alone([-10, 10]));
  assert.deepEqual(shared.solid, alone([10, 0]));
});
