// Builds one T-slot extrusion (runs in PhysCAD's engine sandbox: pure, no `physcad`).
/// <reference path="./physcad-plugin.d.ts" />

// Nominal dimensions per series, mm. Makers differ slightly: check yours before relying on a fit.
//   open: slot opening    lip: thickness of the slot's lips   inner: pocket width behind the lips
//   depth: slot depth from the face   web: diagonal web thickness   radius: outer corners
const SERIES = {
  20: { open: 6.2, lip: 1.8, inner: 11, depth: 6.1, web: 1.5, radius: 1.5 },
  30: { open: 8.2, lip: 2.2, inner: 16.5, depth: 9, web: 2, radius: 2 },
  40: { open: 8.2, lip: 4.5, inner: 20, depth: 12.3, web: 2.5, radius: 2.5 },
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

function build(params, api) {
  const { series, columns, rows, length, bore } = params;
  const s = SERIES[series];
  if (!s) throw new Error("Unknown series: " + series);
  const size = Number(series), W = columns * size, H = rows * size, r = s.radius;
  const half = pocket(size, s);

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
      const mid = (c + 0.5) * size, o = s.open / 2;
      pts.push([mid - o, 0], [mid - o, s.lip]);
      for (const [x, d] of half) pts.push([mid - x, d]);
      for (const [x, d] of [...half].reverse()) pts.push([mid + x, d]);
      pts.push([mid + o, s.lip], [mid + o, 0]);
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

  const blank = { op: "extrude", profile: outline, h: length };
  return {
    bodies: [{
      id: "extrusion",
      name: `Extrusion ${W}x${H}x${Math.round(length * 100) / 100}`,
      solid: cutters.length ? { op: "cut", solids: [blank, ...cutters] } : blank,
    }],
  };
}
