// Builds one frame member: a T-slot or V-slot extrusion, or any other profile run along Z (runs in PhysCAD's engine sandbox: pure, no `physcad`).
/// <reference path="./physcad-plugin.d.ts" />

// Nominal dimensions per series, mm. Makers differ slightly: check yours before relying on a fit.
//   open: slot opening    lip: thickness of the slot's lips   inner: pocket width behind the lips
//   depth: slot depth from the face   web: diagonal web thickness   radius: outer corners
//   mouth: V-slot only, the V's width at the face; its 45-degree sides narrow to `open`. 20 follows
//   the usual 2020 V-slot figures; 30 and 40 are scaled guesses, as makers have no common size.
const SERIES = {
  20: { open: 6.2, lip: 1.8, inner: 11, depth: 6.1, web: 1.5, radius: 1.5, mouth: 9.16 },
  30: { open: 8.2, lip: 2.2, inner: 16.5, depth: 9, web: 2, radius: 2, mouth: 11.6 },
  40: { open: 8.2, lip: 4.5, inner: 20, depth: 12.3, web: 2.5, radius: 2.5, mouth: 14 },
};

// Half of a slot pocket as [distance from the slot's centreline, depth from the face], lip to floor.
// The slanted part runs parallel to the cell's diagonal, leaving a web of constant thickness.
function pocket(size, s) {
  const half = size / 2, inset = s.web / Math.SQRT2;
  return [
    [s.inner / 2, s.lip],
    [s.inner / 2, half - (s.inner / 2 + inset)],
    [half - s.depth - inset, s.depth],
  ];
}

// Trims cut an end to a joint. Each is { end, offset, normal, cope? }: a plane across the center line of the profile's
// overall size, offset mm past that end (less than 0: short of it), its normal pointing out of what is kept. cope is a
// round frame to fit against as well: { r, at, dir }, a point on its center line and which way that runs. All are
// measured from the profile's center and that end, so they hold when the reference point or the length is changed.
// Returns how far past each end the blank has to run, the solids to cut from it, and the length from tip to tip.
function trimmed(trims, [[x0, x1], [y0, y1]], length) {
  const past = { start: 0, end: 0 }, cutters = [], W = x1 - x0, H = y1 - y0, center = [(x0 + x1) / 2, (y0 + y1) / 2];
  // A solid's axes, given one: any two square to it, for the matrix that turns it that way.
  const facing = (n) => {
    const flat = Math.hypot(n[0], n[2]), u = flat > 1e-6 ? [n[2] / flat, 0, -n[0] / flat] : [1, 0, 0];
    return [u, [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], n];
  };
  const placed = (solid, [u, v, n], at) => cutters.push({ ...solid, matrix: [...u, 0, ...v, 0, ...n, 0, ...at, 1], move: [...center, 0] });
  let long = length;
  for (const end of ["start", "end"]) {
    const own = trims.filter((t) => t.end === end), z = end === "end" ? length : 0;
    if (!own.length) continue;
    // A slanted plane reaches furthest at a corner of the profile; the blank runs 1 mm past that, to cut cleanly.
    const slants = own.map(({ normal: n }) => (Math.abs(n[0]) * W + Math.abs(n[1]) * H) / 2 / Math.abs(n[2]));
    past[end] = Math.min(...own.map(({ offset }, i) => offset + (slants[i] > 1e-6 ? slants[i] + 1 : 0)));
    long += Math.min(...own.map(({ offset }, i) => offset + slants[i]));
    for (const { offset, normal: n, cope } of own) {
      const size = 4 * (W + H) / Math.abs(n[2]) + 10;
      if (cope) {
        const h = size + 4 * cope.r, axes = facing(cope.dir);
        // Its middle is where it passes closest to the center line.
        const [dx, dy] = cope.dir, k = (cope.at[0] * dx + cope.at[1] * dy) / (dx * dx + dy * dy) + h / 2;
        placed({ op: "cylinder", r: cope.r, h }, axes, cope.at.map((c, i) => c - k * cope.dir[i] + (i === 2 ? z : 0)));
      }
      if (Math.hypot(n[0], n[1]) < 1e-6 && past[end] <= offset + 1e-9) continue; // the blank ends there, or before
      // A box standing on the plane, big enough to take all that is past it.
      const axes = facing(n), [u, v] = axes;
      placed({ op: "box", size: [size, size, size] }, axes, [0, 0, end === "end" ? z + offset : -offset].map((c, i) => c - (u[i] + v[i]) * size / 2));
    }
  }
  if (length + past.start + past.end <= 0) throw new Error("The trims leave nothing of this frame");
  return { past, cutters, long };
}

// An outline's overall size, as [[least x, most x], [least y, most y]].
function outlineBox(outline) {
  const pts = outline.flatMap((c) => {
    if (c.line) return c.line;
    let [x, y, r] = c.circle ?? [];
    if (c.arc) {
      const [a, m, b] = c.arc, [mx, my, bx, by] = [m[0] - a[0], m[1] - a[1], b[0] - a[0], b[1] - a[1]];
      const d = 2 * (mx * by - my * bx), mm = mx * mx + my * my, bb = bx * bx + by * by;
      if (Math.abs(d) < 1e-9) return c.arc; // straight
      [x, y] = [(by * mm - my * bb) / d, (mx * bb - bx * mm) / d];
      r = Math.hypot(x, y);
      [x, y] = [x + a[0], y + a[1]];
      const side = (p) => bx * (p[1] - a[1]) - by * (p[0] - a[0]);
      return [a, b, ...[[x + r, y], [x, y + r], [x - r, y], [x, y - r]].filter((p) => side(p) * side(m) > 0)];
    }
    return [[x - r, y - r], [x + r, y + r]];
  });
  return [0, 1].map((k) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))]);
}

// Runs a blank along Z, less its cutters and what its trims take off, with the reference point on the body's own
// origin, so a joint made there holds when sizes change. The blank and the cutters are given at the whole length.
function assemble(name, blank, cutters, { length, reference = [0, 0], along = "start", trims = [] }, box) {
  const { past, cutters: ends, long } = trimmed(trims, box, length);
  for (const s of [blank, ...cutters]) {
    s.h += past.start + past.end;
    s.move[2] -= past.start;
  }
  const at = [reference[0], reference[1], { start: 0, middle: length / 2, end: length }[along]], all = [...cutters, ...ends];
  for (const s of [blank, ...all]) s.move = s.move.map((v, i) => v - at[i]);
  return {
    name: `${name}${Math.round(long * 100) / 100}`,
    solid: all.length ? { op: "cut", solids: [blank, ...all] } : blank,
  };
}

// A profile given as closed loops of curves, the outline first and then its holes (`section`: see main.js).
function loopSolid(loop, h, z) {
  const [x, y, r] = loop[0].circle ?? [];
  return r ? { op: "cylinder", r, h, move: [x, y, z] } : { op: "extrude", profile: loop, h, move: [0, 0, z] };
}
function member({ section, ...params }) {
  const [outline, ...holes] = section.loops, { length } = params;
  // Cutters run 1 mm past both ends so no cut ends flush with a face.
  return assemble(`${section.name} x `, loopSolid(outline, length, 0), holes.map((h) => loopSolid(h, length + 2, -1)), params, outlineBox(outline));
}

function extrusion(params, api) {
  // Extrusions made before there was a choice have no profile: they're T-slot.
  const { profile = "t", series, columns, rows, length, bore } = params;
  const s = SERIES[series];
  if (!s) throw new Error("Unknown series: " + series);
  const size = Number(series), W = columns * size, H = rows * size, r = s.radius;
  const half = pocket(size, s);
  // Half of the slot's opening, face to lip, as in pocket().
  const o = s.open / 2, m = s.mouth / 2;
  const opening = profile === "v" ? [[m, 0], [o, m - o], [o, s.lip]] : [[o, 0], [o, s.lip]];
  const slot = [...opening, ...half];

  // The outline, counter-clockwise. Each side is drawn as [along, inward] and mapped into place.
  const sides = [
    { n: columns, len: W, at: (a, d) => [a - W / 2, d - H / 2] },
    { n: rows, len: H, at: (a, d) => [W / 2 - d, a - H / 2] },
    { n: columns, len: W, at: (a, d) => [W / 2 - a, H / 2 - d] },
    { n: rows, len: H, at: (a, d) => [d - W / 2, H / 2 - a] },
  ];
  const outline = [];
  sides.forEach((side, i) => {
    const pts = [[r, 0]];
    for (let c = 0; c < side.n; c++) {
      const mid = (c + 0.5) * size;
      for (const [x, d] of slot) pts.push([mid - x, d]);
      for (const [x, d] of [...slot].reverse()) pts.push([mid + x, d]);
    }
    pts.push([side.len - r, 0]);
    const world = pts.map(([a, d]) => side.at(a, d));
    for (let k = 1; k < world.length; k++) outline.push(api.line(world[k - 1], world[k]));
    const k = r * (1 - Math.SQRT1_2);
    outline.push(api.arc(world[world.length - 1], side.at(side.len - k, k), sides[(i + 1) % 4].at(r, 0)));
  });

  // Cutters run 1 mm past both ends so no cut ends flush with a face.
  const cutters = [];
  const cx = (c) => (c + 0.5) * size - W / 2, cy = (q) => (q + 0.5) * size - H / 2;
  const through = (profile) => cutters.push({ op: "extrude", profile, h: length + 2, move: [0, 0, -1] });
  // Where two cells meet, their pockets join into one closed cavity.
  const [, shoulder, floor] = half;
  const cavity = [
    [floor[0], -floor[1]], [shoulder[0], -shoulder[1]], [shoulder[0], shoulder[1]],
    [floor[0], floor[1]], [-floor[0], floor[1]], [-shoulder[0], shoulder[1]],
    [-shoulder[0], -shoulder[1]], [-floor[0], -floor[1]],
  ];
  for (let c = 0; c < columns; c++) for (let q = 0; q < rows; q++) {
    if (bore > 0) cutters.push({ op: "cylinder", r: bore / 2, h: length + 2, move: [cx(c), cy(q), -1] });
    if (c > 0) through(api.polygon(cavity.map(([x, d]) => [cx(c) - size / 2 + d, cy(q) + x])));
    if (q > 0) through(api.polygon(cavity.map(([x, d]) => [cx(c) + x, cy(q) - size / 2 + d])));
  }

  const blank = { op: "extrude", profile: outline, h: length, move: [0, 0, 0] };
  return assemble(`${profile === "v" ? "V-slot" : "T-slot"} extrusion ${W}x${H}x`, blank, cutters, params, [[-W / 2, W / 2], [-H / 2, H / 2]]);
}

// poses: where to put it, as { o, x, y, z } (its origin and axes in the document); none: at the origin.
// The panel's preview (draft) is one feature with a body for each thing picked, each with its own length and along.
function build(params, api) {
  // A draft with nowhere to go is hidden. A feature must have a body, so it's one too small to see.
  if (params.draft && !params.poses.length) {
    return { bodies: [{ id: "extrusion", name: "Preview", solid: { op: "cylinder", r: 0.005, h: 0.01, move: [0, 0, 0] } }] };
  }
  const poses = params.poses?.length ? params.poses : [null];
  return {
    bodies: poses.map((pose, i) => {
      const { name, solid } = (params.section ? member : extrusion)({ ...params, length: pose?.length ?? params.length, along: pose?.along ?? params.along }, api);
      return {
        id: i ? `extrusion${i + 1}` : "extrusion",
        name: params.draft ? "Preview" : name,
        ...(params.draft ? { color: "#4f9cff" } : {}),
        solid: pose ? { op: "union", solids: [solid], matrix: [...pose.x, 0, ...pose.y, 0, ...pose.z, 0, ...pose.o, 1] } : solid,
      };
    }),
  };
}
