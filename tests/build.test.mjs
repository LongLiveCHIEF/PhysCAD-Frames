import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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

for (const profile of ["t", "v"]) for (const series of ["10", "15", "20", "25", "30", "40", "45"]) {
  test(`${profile}-slot, ${series} series: every size is a closed outline that fills its cells`, () => {
    for (let columns = 1; columns <= 4; columns++) for (let rows = 1; rows <= 4; rows++) {
      const what = `${columns}x${rows}`, W = columns * series, H = rows * series;
      const solid = solidOf({ profile, series, columns, rows, bore: 2 }), outline = blankOf(solid).profile;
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
  assert.throws(() => bodies({ series: "35" }), /Unknown series: 35/);
});

test("the sizes there were before 0.10 build exactly as they did", () => {
  const hash = createHash("sha256");
  for (const profile of ["t", "v"]) for (const series of ["20", "30", "40"]) for (let columns = 1; columns <= 4; columns++) for (let rows = 1; rows <= 4; rows++) {
    hash.update(JSON.stringify(build({ profile, series, columns, rows, length: 100, bore: 4.2 }, api).bodies));
  }
  assert.equal(hash.digest("hex"), "f8bee87f2930ee18e38da21bbce6ffbbdec2a95328ae877446a129e1e2b81620"); // made with 0.9.0
});

const ALL = ["10", "15", "20", "25", "30", "40", "45"];
const inside = (loop, [x, y]) => {
  let odd = false;
  for (const [a, b] of loop.map((c) => [points(c)[0], points(c).at(-1)])) if ((a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])) odd = !odd;
  return odd;
};
/** Cavities and bores must be in the metal: a closed one that reaches a slot or another one would leave loose or no walls. */
function assertHoles(solid, outline, what) {
  const holes = solid.solids.slice(1).map((c) => (c.op === "cylinder"
    ? Array.from({ length: 24 }, (_, i) => [c.move[0] + c.r * Math.cos(i * Math.PI / 12), c.move[1] + c.r * Math.sin(i * Math.PI / 12)]) : c.profile.map((l) => points(l)[0])));
  const loops = holes.map((pts) => pts.map((p, i) => line(p, pts[(i + 1) % pts.length])));
  holes.forEach((pts, i) => pts.forEach((p) => {
    assert.ok(inside(outline, p), `${what}: hole ${i} is in the metal`);
    loops.forEach((other, j) => assert.ok(i === j || !inside(other, p), `${what}: holes ${i} and ${j} don't meet`));
  }));
}

test("the cavities and bores of every series are in the metal", () => {
  for (const profile of ["t", "v"]) for (const series of ALL) {
    const solid = solidOf({ profile, series, columns: 2, rows: 2, bore: 2 });
    assertHoles(solid, blankOf(solid).profile, `${profile} ${series}`);
  }
});

test("the fractional series have the drawings' size, and nearly their metal", () => {
  // The areas are 80/20's own, square inches; without its rounded inner corners and drop lock ours can't be the same.
  for (const [series, inches, metal] of [["10in", 1, 0.437], ["15in", 1.5, 1.138]]) {
    for (let columns = 1; columns <= 4; columns++) for (let rows = 1; rows <= 4; rows++) {
      const what = `${series} ${columns}x${rows}`, solid = solidOf({ series, columns, rows, bore: 5 }), outline = blankOf(solid).profile, all = outline.flatMap(points);
      assertLoop(outline, what);
      assertNoCrossing(outline, what);
      assertHoles(solid, outline, what);
      [columns, rows].forEach((n, k) => assert.ok(Math.abs(Math.max(...all.map((p) => p[k])) - n * inches * 12.7) < 1e-9, what));
    }
    const own = area(blankOf(solidOf({ series })).profile) / 25.4 ** 2 - Math.PI * ({ "10in": 0.205, "15in": 0.262 }[series] / 2) ** 2;
    assert.ok(Math.abs(own / metal - 1) < 0.06, `${series}: ${own} against ${metal}`);
  }
  assert.equal(bodies({ series: "15in", columns: 2 })[0].name, "T-slot extrusion 3x1.5 in x 100");
  assert.throws(() => bodies({ series: "10in", profile: "v" }), /T-slot/);
  assert.throws(() => bodies({ series: "10in", columns: 4, cBeam: true }), /C-beam/);
});

test("a C-beam is 2 cells high, with a slotted channel between its ends", () => {
  for (const profile of ["t", "v"]) for (const series of ALL) for (const columns of [3, 4]) {
    const what = `${profile} ${series}, ${columns} columns`, solid = solidOf({ profile, series, columns, rows: undefined, cBeam: true, bore: 2 }), outline = blankOf(solid).profile;
    const w = Number(series), all = outline.flatMap(points);
    assertLoop(outline, what);
    assertNoCrossing(outline, what);
    assertHoles(solid, outline, what);
    assert.ok(area(outline) > 0, `${what}: counter-clockwise`);
    assert.deepEqual([0, 1].map((k) => Math.max(...all.map((p) => p[k]))), [columns * w / 2, w], what);
    assert.ok(!all.some(([x, y]) => Math.abs(x) < columns * w / 2 - w - 1e-9 && y > 1e-9), `${what}: nothing is in the channel`);
    const cutters = solid.solids.slice(1);
    assert.equal(cutters.filter((c) => c.op === "cylinder").length, columns + 2, `${what}: a bore in each cell`);
    assert.equal(cutters.filter((c) => c.op === "extrude").length, columns + 1, `${what}: a cavity between neighbors`);
  }
  assert.equal(bodies({ profile: "v", columns: 4, rows: undefined, cBeam: true })[0].name, "V-slot C-beam 80x40x100");
});

test("a C-beam of the 20 series matches OpenBuilds' drawing", () => {
  const solid = solidOf({ profile: "v", columns: 4, rows: undefined, cBeam: true, bore: 4.2 });
  const bores = solid.solids.slice(1).filter((c) => c.op === "cylinder").map((c) => [c.move[0] + 40, c.move[1] + 20]);
  assert.deepEqual(bores.sort((a, b) => a[1] - b[1] || a[0] - b[0]), [[10, 10], [30, 10], [50, 10], [70, 10], [10, 30], [70, 30]]);
  const corners = blankOf(solid).profile.filter((c) => c.arc).length;
  assert.equal(corners, 8 - 2); // the two at the bottom of the channel are sharp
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
