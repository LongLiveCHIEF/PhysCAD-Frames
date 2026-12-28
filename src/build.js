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
// long: its length over all, once its ends are cut.
function assemble(name, blank, cutters, { length, reference = [0, 0], along = "start" }, long) {
  const at = [reference[0], reference[1], { start: 0, middle: length / 2, end: length }[along]];
  for (const s of [blank, ...cutters]) s.move = s.move.map((v, i) => v - at[i]);
  return {
    name: `${name}${Math.round(long * 100) / 100}`,
    solid: cutters.length ? { op: "cut", solids: [blank, ...cutters] } : blank,
  };
}

// The ends of a frame that's joined to others (`trims`, worked out by main.js). Each trim is a plane that nothing at that end passes:
//   end     "start" or "end"
//   at      a point of the plane, [x, y] on the profile and z from that end; normal: the way out of the frame
//   to      how far past that end the frame then reaches at most; less than 0: it's shorter
//   size    how big a box takes everything past the plane
//   cope    optional, the outline of the frame it's fitted round, as { loop, x, y, z, o, h }: its axes, where it starts and its length
// Returns where the blank starts and ends along Z, what to cut off it, and its length over all.
function trimmed({ length, trims = [] }) {
  const past = { start: 0, end: 0 }, cutters = [];
  let long = length;
  for (const end of ["start", "end"]) {
    const own = trims.filter((t) => t.end === end), z = end === "end" ? length : 0;
    if (!own.length) continue;
    const slanted = ({ normal: n }) => Math.hypot(n[0], n[1]) > 1e-6;
    long += Math.min(...own.map((t) => t.to));
    // A slanted cut takes the blank's own end off, so that is 1 mm further out; a square one is where the blank ends.
    past[end] = Math.min(...own.map((t) => t.to + (slanted(t) ? 1 : 0)));
    for (const t of own) {
      if (t.cope) {
        const { loop, x, y, z: dir, o, h } = t.cope;
        cutters.push({ op: "union", solids: [loopSolid(loop, h, 0)], matrix: [...x, 0, ...y, 0, ...dir, 0, o[0], o[1], o[2] + z, 1], move: [0, 0, 0] });
      }
      if (!slanted(t) && past[end] <= t.to + 1e-9) continue;
      const n = t.normal, flat = Math.hypot(n[0], n[2]), u = flat > 1e-6 ? [n[2] / flat, 0, -n[0] / flat] : [1, 0, 0];
      const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      const corner = [t.at[0], t.at[1], t.at[2] + z].map((c, i) => c - (u[i] + v[i]) * t.size / 2);
      cutters.push({ op: "box", size: [t.size, t.size, t.size], matrix: [...u, 0, ...v, 0, ...n, 0, ...corner, 1], move: [0, 0, 0] });
    }
  }
  if (!(long > 0)) throw new Error("The frame is too short for its corners");
  return { from: 0 - past.start, h: length + past.start + past.end, cutters, long };
}

// A profile given as closed loops of curves, the outline first and then its holes (`section`: see main.js).
function loopSolid(loop, h, z) {
  const [x, y, r] = loop[0].circle ?? [];
  return r ? { op: "cylinder", r, h, move: [x, y, z] } : { op: "extrude", profile: loop, h, move: [0, 0, z] };
}
function member({ section, ...params }) {
  const [outline, ...holes] = section.loops, { from, h, cutters, long } = trimmed(params);
  // Cutters run 1 mm past both ends so no cut ends flush with a face.
  return assemble(`${section.name} x `, loopSolid(outline, h, from), [...holes.map((hole) => loopSolid(hole, h + 2, from - 1)), ...cutters], params, long);
}

function extrusion(params, api) {
  // Extrusions made before there was a choice have no profile: they're T-slot.
  const { profile = "t", series, columns, rows, bore } = params;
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
  const { from, h, cutters, long } = trimmed(params);
  const cx = (c) => (c + 0.5) * size - W / 2, cy = (q) => (q + 0.5) * size - H / 2;
  const through = (profile) => cutters.push({ op: "extrude", profile, h: h + 2, move: [0, 0, from - 1] });
  // Where two cells meet, their pockets join into one closed cavity.
  const [, shoulder, floor] = half;
  const cavity = [
    [floor[0], -floor[1]], [shoulder[0], -shoulder[1]], [shoulder[0], shoulder[1]],
    [floor[0], floor[1]], [-floor[0], floor[1]], [-shoulder[0], shoulder[1]],
    [-shoulder[0], -shoulder[1]], [-floor[0], -floor[1]],
  ];
  for (let c = 0; c < columns; c++) for (let q = 0; q < rows; q++) {
    if (bore > 0) cutters.push({ op: "cylinder", r: bore / 2, h: h + 2, move: [cx(c), cy(q), from - 1] });
    if (c > 0) through(api.polygon(cavity.map(([x, d]) => [cx(c) - size / 2 + d, cy(q) + x])));
    if (q > 0) through(api.polygon(cavity.map(([x, d]) => [cx(c) + x, cy(q) - size / 2 + d])));
  }

  const blank = { op: "extrude", profile: outline, h, move: [0, 0, from] };
  return assemble(`${profile === "v" ? "V-slot" : "T-slot"} extrusion ${W}x${H}x`, blank, cutters, params, long);
}

// poses: where to put it, as { o, x, y, z } (its origin and axes in the document); none: at the origin.
// The panel's preview (draft) is one feature with a body for each thing picked, each with its own length, along, reference and trims.
// A preview of changes to several extrusions has the others in it as well, each with a whole profile of its own (shape).
// Previews have the profiles in them once, in `shared`, and its index wherever one is used.
function build(params, api) {
  const whole = (v) => (typeof v === "number" ? params.shared[v] : v);
  // A draft with nowhere to go is hidden. A feature must have a body, so it's one too small to see.
  if (params.draft && !params.poses.length) {
    return { bodies: [{ id: "extrusion", name: "Preview", solid: { op: "cylinder", r: 0.005, h: 0.01, move: [0, 0, 0] } }] };
  }
  const poses = params.poses?.length ? params.poses : [null];
  return {
    bodies: poses.map((pose, i) => {
      const given = pose?.shape ?? { ...params, ...Object.fromEntries(["length", "along", "reference", "trims"].map((k) => [k, pose?.[k] ?? params[k]])) };
      const own = { ...given, section: whole(given.section), trims: (given.trims ?? []).map((t) => (t.cope ? { ...t, cope: { ...t.cope, loop: whole(t.cope.loop) } } : t)) };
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
