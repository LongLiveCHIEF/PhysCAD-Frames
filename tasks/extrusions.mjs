#!/usr/bin/env node
//MISE description="Write src/extrusions.json: the shape and part number of every 80/20 T-slot profile"
// The sizes are those printed on the drawings in 80/20's Catalog 26, pages 3-14 to 3-103, https://catalogs.8020.net. What isn't printed (thin walls,
// outer corners, the cavities between cells, where grooves are) was measured off the same drawings. Corners inside are sharp and lips are flat.
// tests/extrusions.test.mjs compares every profile's area with the weight in the catalog.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// size: a cell's  radius: outer corners  open, lip, inner, depth, web, bore: as SERIES in src/build.js has them
// A cavity where two cells meet reaches `wide` from the cells' middle, level for `flat` to either side; without flat its sides just slant.
// behind: from this far from the slot's middle its lips are only so thick
// centre: how far the cavities round the middle of 2 x 4 cells reach towards it, those to its sides and those above and below, where not as far as elsewhere
// box: a hollow in each outer corner, from and to so far from the cell's middle; wall: what a closed face leaves outside its hollow
const BODIES = {
  10: { size: 25.4, radius: 2.108, open: 6.502, lip: 2.21, inner: 14.834, depth: 8.204, web: 2.21, bore: 5.207, wide: 9.95, wall: 2.21, grooves: { at: [5.82, 10.07], width: 1.04, floor: 0.6, deep: 0.5 } },
  15: { size: 38.1, radius: 3.175, open: 8.128, lip: 4.064, inner: 20.574, depth: 12.294, web: 4.064, bore: 6.655, wide: 15.25, wall: 4.064, grooves: { at: [8.73, 15.1], middle: true, width: 1.5, floor: 1.3, deep: 0.8 } },
  20: { size: 20, radius: 1.5, open: 5.26, lip: 1.5, inner: 11.99, depth: 6.34, web: 1.5, bore: 4.19, wide: 8.55, flat: 2.57, wall: 1.5 },
  25: { size: 25, radius: 2, open: 6.5, lip: 2.13, inner: 14.69, depth: 8.12, web: 2.13, bore: 5, wide: 10.35, wall: 2.13, centre: { cavity: 8.28, wide: 11.48, flat: 2.2 } },
  30: { size: 30, radius: 2.1, open: 8.13, lip: 2.21, inner: 16.51, depth: 9.18, web: 2.54, bore: 6.65, wide: 12.7, flat: 4.5, wall: 1.3, box: [9.5, 13.7] },
  40: { size: 40, radius: 3.1, open: 8.13, lip: 4.32, inner: 20.57, depth: 12.575, web: 4.32, bore: 6.81, wide: 15.6, flat: 5.4, wall: 4.32, centre: { cavity: 10.5, wide: 17.86, flat: 5.4 } },
  45: { size: 45, radius: 3.3, open: 10.13, lip: 6, inner: 20.09, depth: 13, web: 3.25, bore: 10, cavity: [[8.65, 13], [11.05, 10.6], [18.45, 10.6], [18.45, 15.53], [20.44, 15.53]], hook: [12.03, 18.54, 20.48] },
};
BODIES["15-lite"] = { ...BODIES[15], web: 3.048, wide: 15.64, wall: 1.778, behind: [6.87, 3.38], box: [11.87, 17.27] };
BODIES["15-ultra"] = { ...BODIES["15-lite"], web: 2.21, wide: 17.25, flat: 7.2, behind: [6.87, 2.39] };
BODIES["40-lite"] = { ...BODIES[40], lip: 4.06, depth: 12.32, web: 3.3, wide: 16.6, wall: 1.67, behind: [6.87, 3.48], box: [11.95, 18.33] };
BODIES["40-ultra"] = { ...BODIES["40-lite"], web: 2.21, wide: 18.31, flat: 8.1, behind: [6.87, 2.62], box: [11.87, 18.31] };
BODIES["40-closed"] = { ...BODIES["40-lite"], wide: 18.33, flat: 8.1 };
BODIES["45-lite"] = { ...BODIES[45], depth: 14.53, web: 2.29, cavity: [[6.83, 14.53], [10.45, 10.91], [18, 10.91], [18, 15.5], [21.1, 15.5]], hook: [11.1, 17.95, 21.42] };

// ---- Shapes are polygons whose corners are [x, y] or, rounded, [x, y, radius]. An edge that is an arc has a point it goes through with
// the corner it starts at: [x, y, 0, [x, y]]. A polygon with a single corner is a circle.
const DIAG = Math.SQRT1_2;
/** Half a slot's pocket behind the lips, as [distance from its middle, depth]. */
function pocket({ size, inner, depth, web }) {
  const half = size / 2, floor = half - depth - web * DIAG;
  return [[inner / 2, half - inner / 2 - web * DIAG], [floor, depth]];
}
const both = (half) => [...half.map(([a, d]) => [-a, d]), ...[...half].reverse()];
const slot = (b) => both([[b.open / 2, 0], [b.open / 2, b.lip], ...(b.behind ? [[b.behind[0], b.lip], [b.behind[0], b.behind[1]]] : []), [b.inner / 2, b.behind?.[1] ?? b.lip], ...pocket(b)]);
const groove = ({ width, floor, deep }) => both([[width / 2, 0], [floor / 2, deep]]);

/** What a face has in it, one cell after the other: slots where it's open, and grooves. */
function face(b, cells, open, grooved) {
  return Array.from({ length: cells }, (_, c) => {
    const g = b.grooves, mid = (c - (cells - 1) / 2) * b.size, shapes = [];
    if (open(c)) shapes.push([0, slot(b)]); else if (grooved && g.middle) shapes.push([0, groove(g)]);
    if (grooved) for (const at of g.at) shapes.push([-at, groove(g)], [at, groove(g)]);
    return shapes.sort((p, q) => p[0] - q[0]).flatMap(([at, points]) => points.map(([a, d]) => [mid + at + a, d]));
  }).flat();
}
// The four sides of a w x h rectangle, counter-clockwise from the bottom, each as a function from [along from its middle, inward] to [x, y].
const SIDES = ["bottom", "right", "top", "left"];
const onSide = (w, h, side) => ([a, d]) => ({ bottom: [a, d - h / 2], right: [w / 2 - d, a], top: [-a, h / 2 - d], left: [d - w / 2, -a] })[side];

/** A rectangle with these faces. corners: from the bottom left, each a radius, or the points it has instead. */
function outline(w, h, faces, corners) {
  const at = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [x * w / 2, y * h / 2]);
  return SIDES.flatMap((side, i) => [...(Array.isArray(corners[i]) ? corners[i] : [[...at[i], corners[i]]]), ...(faces[side] ?? []).map(onSide(w, h, side))]);
}

/** Half of the cavity where two cells meet, as [from the cells' middle, from where they meet], from their floor. */
function cavity(b) {
  if (b.cavity) return b.cavity;
  const [, [floor, depth]] = pocket(b), sum = floor + depth, flat = b.flat ?? sum - b.wide;
  return [[floor, depth], [sum - flat, flat], ...(b.flat ? [[b.wide, flat]] : [])];
}
const boxes = (b, w, h, corners) => corners.map(([sx, sy]) => {
  const at = (from) => [w / 2 - b.size / 2 + from, h / 2 - b.size / 2 + from], turn = (points) => points.map(([x, y, r]) => [x * sx, y * sy, ...(r ? [r] : [])]);
  if (b.hook) {
    const [near, arm, far] = b.hook.map(at), start = at(8);
    return turn([[far[0], far[1], b.radius - (b.size / 2 - b.hook[2])], [start[0], far[1]], [start[0], arm[1]], [near[0], arm[1]], near, [arm[0], near[1]], [arm[0], start[1]], [far[0], start[1]]]);
  }
  const [near, far] = b.box.map(at);
  return turn([[...far, b.radius - (b.size / 2 - b.box[1])], [near[0], far[1]], near, [far[0], near[1]]]);
});
const ALL = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

// A closed face's hollow. A single light cell's reaches into the corners: its boxes at that face are part of it.
function hollow(b, cells, cell, single, closed, i) {
  const [shoulder, floor] = pocket(b), mid = (cell - (cells - 1) / 2) * b.size, half = b.size / 2;
  if (!b.box || !single) return both([[shoulder[0], b.wall], shoulder, floor]).map(([a, d]) => [mid + a, d]);
  const [near, far] = b.box, wall = half - far, deep = half - near, thin = wall * DIAG;
  const end = (next) => (closed[next] ? [[far - thin, wall], [near - thin, deep]] : [[far, wall, b.radius - wall], [far, deep]]);
  const rest = [[near - b.web * DIAG, deep], floor], left = [...end((i + 3) % 4), ...rest], right = [...end((i + 1) % 4), ...rest];
  return [...left.map(([a, d, r]) => [-a, d, ...(r ? [r] : [])]), ...right.reverse()];
}

/** Any number of square cells. closed: the names of its closed faces. */
function cells(b, columns, rows, { closed = [], grooved = false } = {}) {
  const w = columns * b.size, h = rows * b.size, holes = [], single = columns * rows === 1;
  const isClosed = SIDES.map((s) => closed.includes(s)), count = (side) => (side === "bottom" || side === "top" ? columns : rows);
  const faces = Object.fromEntries(SIDES.map((s) => [s, face(b, count(s), () => !closed.includes(s), grooved)]));
  const X = (c) => (c - (columns - 1) / 2) * b.size, Y = (r) => (r - (rows - 1) / 2) * b.size;
  for (let c = 0; c < columns; c++) for (let r = 0; r < rows; r++) holes.push([[X(c), Y(r), b.bore / 2]]);
  SIDES.forEach((side, i) => { if (isClosed[i]) for (let c = 0; c < count(side); c++) holes.push(hollow(b, count(side), c, single, isClosed, i).map(([a, d, r]) => [...onSide(w, h, side)([a, d]), ...(r ? [r] : [])])); });
  if (b.box || b.hook) holes.push(...boxes(b, w, h, ALL.filter(([x, y]) => !single || !(closed.includes(x < 0 ? "left" : "right") || closed.includes(y < 0 ? "bottom" : "top")))));
  const around = (half) => [...half.map(([u, v]) => [u, -v]), ...[...half].reverse()], whole = around(cavity(b)), s = b.size / 2, d = b.depth;
  const between = (x, y, right = whole, left = whole) => holes.push([...right, ...left.map(([u, v]) => [-u, -v])].map(([u, v]) => [x + u, y + v]));
  const inward = (own) => (b.centre && rows > 2 ? around(cavity({ ...b, ...own })) : whole), side = inward({ wide: b.centre?.cavity, flat: undefined }), end = inward({ wide: b.centre?.wide, flat: b.centre?.flat });
  if (columns === 2) {
    // Four cells round a point have one cavity between them.
    for (let r = 0; r < rows; r += 2) {
      const y = (Y(r) + Y(r + 1)) / 2;
      holes.push([[1, 0], [0, 1], [-1, 0], [0, -1]].flatMap(([dx, dy]) => [...(dy === (r ? -1 : 1) ? end : whole).map(([u, v]) => [s + u, v]), [d, d]].map(([u, v]) => [u * dx - v * dy, y + u * dy + v * dx])));
      if (r) for (const c of [0, 1]) between(X(c), (Y(r) + Y(r - 1)) / 2, ...(c ? [whole, side] : [side, whole]));
    }
  } else for (let r = 1; r < rows; r++) between(X(0), (Y(r) + Y(r - 1)) / 2);
  const slots = SIDES.flatMap((side, i) => (isClosed[i] ? [] : Array.from({ length: count(side) }, (_, c) => onSide(w, h, side)([(c - (count(side) - 1) / 2) * b.size, 0]))));
  return { loops: [outline(w, h, faces, [b.radius, b.radius, b.radius, b.radius]), ...holes], shell: outline(w, h, {}, [b.radius, b.radius, b.radius, b.radius]), slots };
}

/** Half as deep, with slots in its upper face only. ends: circles near its ends; back: from which depth its cavities start, lean: how far they reach. */
function flat(b, columns, { thick, bores, extra = [], hole, grooved = false, back = false }) {
  const w = columns * b.size, up = onSide(w, thick, "top"), g = { ...b, grooves: b.grooves && { ...b.grooves, middle: false } };
  const faces = { top: face(b, columns, () => true, grooved), bottom: face(g, columns, () => false, grooved && back) }, holes = [];
  for (const s of [-1, 1]) holes.push([[s * bores[0], bores[1] - thick / 2, bores[2]]], ...extra.map(([a, d, r]) => [[s * a, thick / 2 - d, r]]));
  if (b.box) holes.push(...boxes(b, w, thick, [[1, 1], [-1, 1]]).map((p) => p.map(([x, y, r]) => [x, y - b.size / 2 + thick / 2 + (b.size - thick) / 2, ...(r ? [r] : [])])));
  for (let c = 1; c < columns; c++) holes.push(both(hole).map(([a, d]) => up([(c - columns / 2) * b.size + a, d])));
  const r = b.radius;
  return { loops: [outline(w, thick, faces, [r, r, r, r]), ...holes], shell: outline(w, thick, {}, [r, r, r, r]), slots: Array.from({ length: columns }, (_, c) => up([(c - (columns - 1) / 2) * b.size, 0])) };
}

/** One cell whose bottom left corner is round or cut off, with the hollows there. Its top and right faces are open. */
function corner(b, at, hollows, grooved, extra = {}) {
  const s = b.size, faces = { right: face(b, 1, () => true, grooved), top: face(b, 1, () => true, grooved), ...extra };
  const own = b.box || b.hook ? boxes(b, s, s, ALL.slice(1)) : [], r = b.radius;
  // Where the corner is rounded, only the grooves clear of it.
  if (grooved) Object.assign(faces, { bottom: groove(b.grooves).map(([a, d]) => [b.grooves.at[1] + a, d]), left: groove(b.grooves).map(([a, d]) => [a - b.grooves.at[1], d]) });
  return { loops: [outline(s, s, faces, [at, r, r, r]), [[0, 0, b.bore / 2]], ...own, ...hollows], shell: outline(s, s, {}, [at, r, r, r]), slots: [[s / 2, 0], [0, s / 2]] };
}
const swap = (points) => points.map(([x, y, r, m]) => [y, x, ...(r || m ? [r] : []), ...(m ? [[m[1], m[0]]] : [])]);
/** The hollow behind a rounded corner. wall: outside it; top: where it stops; cut: the core's corner is cut off from here. */
function behind(b, round, wall, top, cut) {
  const c = b.size / 2 - b.depth, [, [f]] = pocket(b), e = wall - b.size / 2, upper = [[-c, f], [-(top + b.web * DIAG), top], [e, top]];
  return [...upper, [e, e, round - wall], ...swap(upper).reverse(), ...(cut ? [[cut, -c], [-c, cut]] : [[-c, -c]])];
}
/** The same in two halves, with a web between them. */
function behindHalf(b, round, wall, top, core) {
  const c = b.size / 2 - b.depth, [, [f]] = pocket(b), o = round - b.size / 2, r = round - wall, off = 1.13;
  // Where the web, y = x + off, meets the arc, and the middle of the arc from there.
  const t = (-off - Math.sqrt(2 * r * r - off * off)) / 2, end = [o + t, o + t + off], low = Math.min(top, o), x = o - Math.sqrt(r * r - (o - low) ** 2), mid = (Math.atan2(t + off, t) + Math.atan2(low - o, x - o) - (low === o ? 2 * Math.PI : 0)) / 2;
  const half = [[-c, f], [-(top + b.web * DIAG), top], ...(top > low ? [[x, top]] : []), [x, low, 0, [o + r * Math.cos(mid), o + r * Math.sin(mid)]], end, ...core];
  return [half, swap(half)];
}

/** The 40 mm profiles that turn a corner: between arcs of 40 and 80 mm, with a slot in each end. hollows: measured off the drawing. */
function radius(angle, hollows) {
  const b = BODIES["40-lite"], r = 3, t = angle * Math.PI / 180, mid = 60;
  // Round the arcs' centre, the first end along x: [out, up from that end] and the same from the other end.
  const first = ([x, y]) => [x, y], second = ([x, y]) => [x * Math.cos(t) + y * Math.sin(t), x * Math.sin(t) - y * Math.cos(t)];
  const round = (R, out) => { const o = R - out * r, a = Math.asin(r / o); return { on: [Math.sqrt(o * o - r * r), 0], to: [R * Math.cos(a), R * Math.sin(a)], o: [Math.sqrt(o * o - r * r), r], out }; };
  const outer = round(80, 1), inner = round(40, -1), via = ({ o, out }) => { const a = out > 0 ? -Math.PI / 4 : -Math.PI * 3 / 4; return [o[0] + r * Math.cos(a), o[1] + r * Math.sin(a)]; };
  const arc = (R) => [R * Math.cos(t / 2), R * Math.sin(t / 2)], ends = slot(b).map(([a, d]) => [mid + a, d]);
  const loop = (points) => [
    [...inner.on], ...points.map(first), [...outer.on, 0, via(outer)], [...outer.to, 0, arc(80)],
    [...second(outer.to), 0, second(via(outer))], second(outer.on), ...[...points].reverse().map(second), [...second(inner.on), 0, second(via(inner))], [...second(inner.to), 0, arc(40)], [...inner.to, 0, via(inner)],
  ];
  // Its origin is the middle of its core.
  const o = [mid * Math.cos(t / 2), mid * Math.sin(t / 2)], move = (points) => points.map(([x, y, q, m]) => [x - o[0], y - o[1], ...(q || m ? [q] : []), ...(m ? [[m[0] - o[0], m[1] - o[1]]] : [])]);
  return { loops: [loop(ends), ...hollows(first, second)].map(move), shell: move(loop([])), slots: move([first([mid, 0]), second([mid, 0])]) };
}

// ---- The catalog: [part number, size, body, shape, weight in the catalog, what else sets it apart]. Weights are lb/in for fractional ones and kg/m for metric.
const L = "lite", U = "ultra lite", bend = (kind) => ({ corner: kind });
// Those whose black ones come in whole bars, as -Black. All others have only -Black-FB, cut to length.
const BLACK = new Set(`1010 1010-S 1020 1020-S 2020 2020-S 1515 1515-S 1515-LS 1515-Lite 1515-UL 1515-ULS 1503-LS 1530 1530-S 1530-Lite 1530-LS 1530-ULS 3030 3030-S 3030-Lite 3034-Lite
  25-2525 25-2502 25-2503 25-2504 25-2550 25-5050 30-3030 40-4040 40-4040-Lite 40-4040-UL 40-4002 40-4003 40-4094 40-4080 40-4080-Lite 40-4084-Lite 40-8080`.split(/\s+/));
export const profiles = [];
const add = (id, size, body, shape, weight, more = {}) => {
  const fractional = !id.includes("-") || /^\d{4}/.test(id), grooved = fractional && more.surface !== "smooth";
  profiles.push({
    id, category: fractional ? "Fractional" : "Metric", size, weight: more.weight ?? "standard", ...(fractional ? { surface: more.surface ?? "grooved" } : {}), open: more.open ?? "4", ...(more.corner ? { corner: more.corner } : {}),
    ...(id.startsWith("1515FRP") ? {} : { black: BLACK.has(id) ? "Black" : "Black-FB" }), mass: weight, ...shape(BODIES[body], grooved && !more.plain),
  });
};
const FACES = { 1: ["bottom", "left", "right"], "2 adjacent": ["bottom", "left"], 3: ["left"], "2 opposite": ["left", "right"], 4: [] };
const grid = (columns, rows, open = "4") => (b, grooved) => cells(b, columns, rows, { closed: FACES[open], grooved });

// 10 series
for (const [open, no, g, s] of [["4", 1010, 0.0424, 0.0424], ["1", 1001, 0.0493, 0.0493], ["2 adjacent", 1002, 0.0470, 0.0470], ["3", 1003, 0.0448, 0.0447], ["2 opposite", 1004, 0.0470, 0.0470]]) {
  add(`${no}`, "1x1", 10, grid(1, 1, open), g, { open }), add(`${no}-S`, "1x1", 10, grid(1, 1, open), s, { open, surface: "smooth" });
}
const round10 = (b, grooved) => corner(b, 19.05, [behind(b, 19.05, 2.21, 7.34, -1.65)], grooved);
add("1012", "1x1", 10, round10, 0.0413, { open: "2 adjacent", ...bend("quarter round") }), add("1012-S", "1x1", 10, round10, 0.0411, { open: "2 adjacent", surface: "smooth", ...bend("quarter round") });
for (const [no, size, c, r, g, s] of [[1020, "1x2", 1, 2, 0.0768, 0.0763], [1030, "1x3", 1, 3, 0.1112, 0.1101], [2020, "2x2", 2, 2, 0.1198, 0.1179], [2040, "2x4", 2, 4, 0.2233, 0.2186]]) {
  add(`${no}`, size, 10, grid(c, r), g), add(`${no}-S`, size, 10, grid(c, r), s, { surface: "smooth" });
}
const thin10 = { thick: 12.7, hole: [[0.64, 2.21], [8.92, 10.49]], back: true };
add("1050", "1x.5", 10, (b, grooved) => flat(b, 1, { ...thin10, bores: [8.725, 3.962, 2.032], grooved }), 0.0312, { open: "1" });
add("2012", "2x.5", 10, (b, grooved) => flat(b, 2, { ...thin10, bores: [21.425, 3.962, 2.032], grooved }), 0.0550, { open: "1" });

// 15 series
for (const [suffix, body, surface, weight, mass] of [["", 15, "grooved", "standard", 0.1123], ["-S", 15, "smooth", "standard", 0.1109], ["-Lite", "15-lite", "grooved", L, 0.0873], ["-LS", "15-lite", "smooth", L, 0.0860],
  ["-UL", "15-ultra", "grooved", U, 0.0768], ["-ULS", "15-ultra", "smooth", U, 0.0790]]) add(`1515${suffix}`, "1.5x1.5", body, grid(1, 1), mass, { surface, weight });
for (const [open, no, g, s] of [["1", 1501, 0.0805, 0.0788], ["2 adjacent", 1502, 0.0823, 0.0811], ["3", 1503, 0.0840, 0.0827], ["2 opposite", 1504, 0.0807, 0.0795]]) {
  add(`${no}`, "1.5x1.5", "15-lite", grid(1, 1, open), g, { open, weight: L }), add(`${no}-LS`, "1.5x1.5", "15-lite", grid(1, 1, open), s, { open, weight: L, surface: "smooth" });
}
const round15 = (b, grooved) => corner(b, 28.575, [behind(b, 28.575, 1.778, 10.2, -2.75)], grooved);
add("1517", "1.5x1.5", "15-lite", round15, 0.0746, { open: "2 adjacent", weight: L, ...bend("quarter round") }), add("1517-LS", "1.5x1.5", "15-lite", round15, 0.0729, { open: "2 adjacent", weight: L, surface: "smooth", ...bend("quarter round") });
const cut15 = [[-19.05, 7.7, 1.5], [7.7, -19.05, 1.5]], in15 = [[-6.756, -2.35], [-6.756, 4.601], [-12.355, 10.2], [-17.27, 10.2], [-17.27, 8.165], [-6.756, -2.35]].slice(0, 5);
add("1547", "1.5x1.5", "15-lite", (b, grooved) => corner(b, cut15, [in15, swap(in15)], grooved), 0.0723, { open: "2 adjacent", weight: L, ...bend("45° cut") });
const thin15 = { thick: 19.05, back: true };
add("1575", "1.5x.75", 15, (b) => flat(b, 1, { ...thin15, bores: [12.7, 6.35, 3.327], extra: [[14.95, 4.265, 2.58]] }), 0.0669, { open: "1", plain: true, surface: "smooth" });
add("1534-Lite", "1.5x.75", "15-lite", (b, grooved) => flat(b, 1, { ...thin15, bores: [12.7, 6.35, 3.327], grooved }), 0.0618, { open: "1", weight: L });
add("3075", "3x.75", 15, (b) => flat(b, 2, { ...thin15, bores: [31.75, 6.35, 3.327], extra: [[33, 4.225, 2.58]], hole: [[1.1, 3.985], [10.07, 12.95], [10.07, 14.985]] }), 0.1267, { open: "1", plain: true, surface: "smooth" });
add("3034-Lite", "3x.75", "15-lite", (b, grooved) => flat(b, 2, { ...thin15, bores: [31.75, 6.35, 3.327], hole: [[1, 3.2], [13.77, 15.97]], grooved }), 0.1157, { open: "1", weight: L });
for (const [suffix, body, surface, weight, mass] of [["", 15, "grooved", "standard", 0.2025], ["-S", 15, "smooth", "standard", 0.1985], ["-Lite", "15-lite", "grooved", L, 0.1679], ["-LS", "15-lite", "smooth", L, 0.1640],
  ["-UL", "15-ultra", "grooved", U, 0.1320], ["-ULS", "15-ultra", "smooth", U, 0.1350]]) add(`1530${suffix}`, "1.5x3", body, grid(1, 2), mass, { surface, weight });
for (const [suffix, body, surface, weight, mass] of [["", 15, "grooved", "standard", 0.2927], ["-S", 15, "smooth", "standard", 0.2862], ["-LS", "15-lite", "smooth", L, 0.242]]) add(`1545${suffix}`, "1.5x4.5", body, grid(1, 3), mass, { surface, weight });
for (const [suffix, body, surface, weight, mass] of [["", 15, "grooved", "standard", 0.3132], ["-S", 15, "smooth", "standard", 0.3032], ["-Lite", "15-lite", "grooved", L, 0.2786], ["-LS", "15-lite", "smooth", L, 0.2593]]) add(`3030${suffix}`, "3x3", body, grid(2, 2), mass, { surface, weight });
add("3060", "3x6", 15, grid(2, 4), 0.5815);

// 20, 25 and 30 series
add("20-2020", "20x20", 20, grid(1, 1), 0.4420), add("20-2040", "20x40", 20, grid(1, 2), 0.7426), add("20-4040", "40x40", 20, grid(2, 2), 1.1721);
for (const [open, no, mass] of [["4", 2525, 0.7426], ["1", 2501, 0.8607], ["2 adjacent", 2502, 0.8214], ["3", 2503, 0.7820], ["2 opposite", 2504, 0.8214]]) add(`25-${no}`, "25x25", 25, grid(1, 1, open), mass, { open });
add("25-2527", "25x25", 25, (b) => corner(b, 18.75, [behind(b, 18.75, 1.65, 7.87, -1.7)]), 0.6567, { open: "2 adjacent", ...bend("quarter round") });
add("25-2514", "25x12.5", 25, (b) => flat(b, 1, { thick: 12.5, bores: [8.5, 4, 2] }), 0.5458, { open: "1" });
add("25-5013", "50x12.5", 25, (b) => flat(b, 2, { thick: 12.5, bores: [21, 4, 2.095], hole: [[0.6, 2.13], [8.8, 10.33]] }), 0.9627, { open: "1" });
add("25-2550", "25x50", 25, grid(1, 2), 1.3135), add("25-2576", "25x75", 25, grid(1, 3), 1.8664), add("25-5050", "50x50", 25, grid(2, 2), 2.0239), add("25-5010", "50x100", 25, grid(2, 4), 3.7133);
for (const [open, no, mass] of [["4", 3030, 0.8715], ["1", 3001, 0.8220], ["2 adjacent", 3002, 0.8217], ["3", 3003, 0.8214], ["2 opposite", 3004, 0.8002]]) add(`30-${no}`, "30x30", 30, grid(1, 1, open), mass, { open });
add("30-3022", "30x30", 30, (b) => corner(b, 22, [behind(b, 22, 1.3, 8.14)]), 0.7612, { open: "2 adjacent", ...bend("quarter round") });
add("30-3060", "30x60", 30, grid(1, 2), 1.6426), add("30-6060", "60x60", 30, grid(2, 2), 2.5787);

// 40 series
add("40-4040", "40x40", 40, grid(1, 1), 2.3640), add("40-4040-Lite", "40x40", "40-lite", grid(1, 1), 1.7860, { weight: L }), add("40-4040-UL", "40x40", "40-ultra", grid(1, 1), 1.5533, { weight: U });
for (const [open, no, mass] of [["1", 4001, 1.6142], ["2 adjacent", 4002, 1.6535], ["3", 4003, 1.6947], ["2 opposite", 4004, 1.6106]]) add(`40-${no}`, "40x40", "40-lite", grid(1, 1, open), mass, { open, weight: L });
add("40-4030-Lite", "40x40", "40-lite", (b) => corner(b, 30, behindHalf(b, 30, 1.67, 10.25, [[-6.22, -5.09], [-7.68, -1.4]])), 1.5497, { open: "2 adjacent", weight: L, ...bend("quarter round") });
const cut40 = [[-20, 8.3, 1.5], [8.3, -20, 1.5]], in40 = [[-7.68, -0.27], [-7.68, 5.347], [-12.58, 10.25], [-18.33, 10.25], [-18.33, 8.9], [-9.16, -0.27]];
add("40-4045-Lite", "40x40", "40-lite", (b) => corner(b, cut40, [in40, swap(in40)]), 1.4996, { open: "2 adjacent", weight: L, ...bend("45° cut") });
add("40-4020", "40x20", "40-lite", (b) => flat(b, 1, { thick: 20, bores: [14, 6, 3.405] }), 1.2312, { open: "1" });
add("40-8020", "80x20", "40-lite", (b) => flat(b, 2, { thick: 20, bores: [34, 6, 3.405], hole: [[1.4, 4.1], [14.3, 17]] }), 2.2960, { open: "1" });
add("40-1620", "160x20", "40-lite", (b) => {
  // Two more slots in its back, where the outer cavities would be.
  const own = flat({ ...b, box: undefined }, 4, { thick: 20, bores: [74, 6, 3.405], hole: [[0.8, 3.45], [13.9, 16.6]] }), down = onSide(160, 20, "bottom"), back = [-40, 40].flatMap((at) => slot(b).map(([a, d]) => [at + a, d]));
  const middle = own.loops.slice(1).filter((p) => !(p.length === 4 && Math.abs(p[0][0]) > 20 && Math.abs(p[0][0]) < 60));
  return { ...own, loops: [outline(160, 20, { bottom: back, top: face(b, 4, () => true) }, [b.radius, b.radius, b.radius, b.radius]), ...middle], slots: [...own.slots, ...[-40, 40].map((a) => down([a, 0]))] };
}, 5.0017, { open: "2 opposite" });
add("40-4080", "40x80", 40, grid(1, 2), 4.1464), add("40-4080-Lite", "40x80", "40-lite", grid(1, 2), 3.3876, { weight: L }), add("40-4080-UL", "40x80", "40-ultra", grid(1, 2), 2.6465, { weight: U });
for (const [open, no, closed, mass] of [["1", 4082, ["left", "top", "bottom"], 2.9689], ["2 adjacent", 4083, ["left", "bottom"], 2.9957], ["3", 4084, ["left"], 3.0208], ["2 opposite", 4085, ["left", "right"], 2.9760]]) {
  add(`40-${no}-Lite`, "40x80", "40-closed", (b) => cells(b, 1, 2, { closed }), mass, { open, weight: L });
}
// Their hollows are measured: [from the arcs' centre, degrees from the middle], an arc where two in a row are as far out; bore: its distance.
const TURNS = {
  30: { bore: 70, middle: [[[41.6, 9.5], [42.3, 12.5], [43.4, 13.1], [47.6, 13.2], [48.7, 4.5], [51.3, 3.8], [52.3, 2.3]], [[55.6, 0.7], [62.5, 2.4], [63.4, 1.8]]],
    sides: [[[72.1, 11.1], [72, 13.5], [75.8, 14], [77.5, 13.6], [78.4, 11.8], [78.4, 1.6], [76.5, 1.4], [74.4, 4.2], [70.8, 5.8], [72.2, 8.6]]] },
  45: { bore: 60, middle: [], sides: [[[67.4, 1], [62.1, 7], [63.3, 9.4], [67.3, 10.4], [72.6, 15.6], [72.2, 21.2], [77, 21.4], [78.4, 20.2], [78.4, 0.8]],
    [[52, 1.2], [42.3, 1.2], [41.6, 2.1], [41.6, 19.2], [43, 20.7], [47.9, 20.8], [48.6, 12.5], [56.3, 7], [56.2, 6.1]]] },
  60: { bore: 60, middle: [[[66.2, 3.2], [71.9, 7.4], [77.6, 10.7], [78.4, 10]]], sides: [[[70.2, 9], [64.3, 5.3], [60.6, 6.6], [60.1, 15.9], [68, 17.7], [72.5, 23], [72.1, 28.5], [76.5, 28.8], [78.4, 26.8], [78.4, 13.6], [77.2, 12.7]],
    [[52.8, 1.3], [42.3, 1.5], [41.6, 2.5], [41.6, 26], [43.1, 28], [47.6, 28.1], [48.3, 27.6], [49, 20], [55.5, 15.3], [57.4, 15.3], [57.6, 6.8], [54.4, 4.3]]] },
};
for (const [no, angle, mass] of [[4093, 30, 1.2742], [4094, 45, 1.7054], [4096, 60, 2.1170]]) add(`40-${no}`, `40 ${angle}° radius`, "40-lite", (b) => radius(angle, () => {
  const { bore, middle, sides } = TURNS[angle], turn = (a) => (a + angle / 2) * Math.PI / 180, at = ([R, a]) => [R * Math.cos(turn(a)), R * Math.sin(turn(a))], flip = (p) => p.map(([R, a]) => [R, -a]);
  const drawn = (p) => p.map(([R, a], i) => { const [Q, e] = p[(i + 1) % p.length]; return R === Q && (R === 78.4 || R === 41.6) ? [...at([R, a]), 0, at([R, (a + e) / 2])] : at([R, a]); });
  return [[[...at([bore, 0]), b.bore / 2]], ...middle.map((p) => drawn([...p, ...flip(p).reverse()])), ...sides.flatMap((p) => [drawn(p), drawn(flip(p))])];
}), mass, { open: "2 adjacent" });
add("40-4012", "40x120", 40, grid(1, 3), 5.9306), add("40-8080", "80x80", 40, grid(2, 2), 6.3762), add("40-8080-Lite", "80x80", "40-lite", grid(2, 2), 5.4675, { weight: L }), add("40-8016", "80x160", 40, grid(2, 4), 11.7627);
// Closed ones of 80x80: a cross of one cavity in the middle, and a hollow along each closed face.
const cross = (left, bottom) => {
  const open = [[13.25, 13.25], [13.25, 24.4], [8.05, 29.6], [8.05, 36.6]], shut = [[13.25, 13.25], [13.25, 37.75]], arm = (points) => [...points.map(([v, u]) => [-v, u]), ...[...points].reverse()];
  // Each arm up from the middle, turned to its side: top, left, bottom, right.
  return [[open, ([v, u]) => [-v, u]], [left ? shut : open, ([v, u]) => [-u, -v]], [bottom ? shut : open, ([v, u]) => [v, -u]], [open, ([v, u]) => [u, v]]].flatMap(([points, turn]) => arm(points).map(turn));
};
const beside = [[-37.75, 15.45], [-27.65, 15.45], [-27.65, 25.3], [-31.93, 29.6], [-31.93, 37.75], [-37.75, 37.75, 1.4]];
const large = (closed, hollows, boxesAt) => (b) => {
  const own = cells(b, 2, 2), faces = Object.fromEntries(SIDES.map((s) => [s, closed.includes(s) ? [] : face(b, 2, () => true)])), r = [b.radius, b.radius, b.radius, b.radius];
  return { loops: [outline(80, 80, faces, r), ...own.loops.slice(1, 5), ...boxes(b, 80, 80, boxesAt), cross(closed.includes("left"), closed.includes("bottom")), ...hollows], shell: own.shell,
    slots: SIDES.flatMap((s) => (closed.includes(s) ? [] : [-20, 20].map((a) => onSide(80, 80, s)([a, 0])))) };
};
const inCorner = [[-37.75, -37.75, 1.4], [-15.45, -37.75], [-15.45, -27.65], [-27.65, -27.65], [-27.65, -15.45], [-37.75, -15.45]];
add("40-8084-Lite", "80x80", "40-lite", large(["left", "bottom"], [beside, swap(beside), inCorner], [[1, 1]]), 4.5776, { open: "2 adjacent", weight: L });
add("40-8086-Lite", "80x80", "40-lite", large(["left"], [beside, beside.map(([x, y, ...r]) => [x, -y, ...r])], [[1, 1], [1, -1]]), 4.7612, { open: "3", weight: L });

// 45 series
add("45-4545", "45x45", 45, grid(1, 1), 2.0455), add("45-4545-Lite", "45x45", "45-lite", grid(1, 1), 1.3976, { weight: L });
add("45-4538-Lite", "45x45", "45-lite", (b) => {
  const own = corner(b, 37.5, behindHalf(b, 37.5, 1.65, 9.95, [[-6.53, -5.4], [-7.965, -1.1]])), arm = [[-20.95, 11.5], [-11.55, 11.5], [-11.55, 18], [-8, 18], [-8, 20.9], [-20.95, 20.9, 1.6]];
  return { ...own, loops: [own.loops[0], own.loops[1], own.loops[3], arm, swap(arm), ...own.loops.slice(5)] };
}, 1.3100, { open: "2 adjacent", weight: L, ...bend("quarter round") });
add("45-4590", "45x90", 45, grid(1, 2), 3.4109), add("45-4590-Lite", "45x90", "45-lite", grid(1, 2), 2.3900, { weight: L }), add("45-9090", "90x90", 45, grid(2, 2), 5.4118);
add("1515FRP-Black", "1.5x1.5", 15, (b) => { const own = grid(1, 1)(b); return { ...own, loops: own.loops.slice(0, 1) }; }, 0.0880, { surface: "smooth" });

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) write();
function write() {
  const short = (v) => (Array.isArray(v) ? v.map(short) : typeof v === "number" ? Math.round(v * 1000) / 1000 : v);
  writeFileSync(new URL("../src/extrusions.json", import.meta.url), `{\n  "format": 1,\n  "profiles": [\n${profiles.map((p) => `    ${JSON.stringify({ ...p, loops: short(p.loops), shell: short(p.shell), slots: short(p.slots) })}`).join(",\n")}\n  ]\n}\n`);
}
