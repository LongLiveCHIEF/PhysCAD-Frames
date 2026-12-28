// Builds one frame member: a T-slot or V-slot extrusion, or any other profile run along Z (runs in PhysCAD's engine sandbox: pure, no `physcad`).
/// <reference path="../physcad-plugin.d.ts" />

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

// Runs a blank along Z, less its cutters, with the reference point on the body's own origin, so a joint made
// there holds when sizes change.
function assemble(name, blank, cutters, { length, reference = [0, 0], along = "start" }) {
  const at = [reference[0], reference[1], { start: 0, middle: length / 2, end: length }[along]];
  for (const s of [blank, ...cutters]) s.move = s.move.map((v, i) => v - at[i]);
  return {
    name: `${name}${Math.round(length * 100) / 100}`,
    solid: cutters.length ? { op: "cut", solids: [blank, ...cutters] } : blank,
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
  return assemble(`${section.name} x `, loopSolid(outline, length, 0), holes.map((h) => loopSolid(h, length + 2, -1)), params);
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
  return assemble(`${profile === "v" ? "V-slot" : "T-slot"} extrusion ${W}x${H}x`, blank, cutters, params);
}

// poses: where to put it, as { o, x, y, z } (its origin and axes in the document); none: at the origin.
// The panel's preview (draft) is one feature with a body for each thing picked, each with its own length, along and reference.
// A preview of changes to several extrusions has the others in it as well, each with a whole profile of its own (shape).
function build(params, api) {
  // A draft with nowhere to go is hidden. A feature must have a body, so it's one too small to see.
  if (params.draft && !params.poses.length) {
    return { bodies: [{ id: "extrusion", name: "Preview", solid: { op: "cylinder", r: 0.005, h: 0.01, move: [0, 0, 0] } }] };
  }
  const poses = params.poses?.length ? params.poses : [null];
  return {
    bodies: poses.map((pose, i) => {
      const own = pose?.shape ?? { ...params, length: pose?.length ?? params.length, along: pose?.along ?? params.along, reference: pose?.reference ?? params.reference };
      const { name, solid } = (own.section ? member : extrusion)(own, api), draft = params.draft || !!pose?.shape;
      return {
        id: i ? `extrusion${i + 1}` : "extrusion",
        name: draft ? "Preview" : name,
        ...(params.draft ? { color: "#4f9cff" } : {}),
        solid: pose ? { op: "union", solids: [solid], matrix: [...pose.x, 0, ...pose.y, 0, ...pose.z, 0, ...pose.o, 1] } : solid,
      };
    }),
  };
}
