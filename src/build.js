// Builds one frame member: a T-slot or V-slot extrusion, or any other profile run along Z (runs in PhysCAD's engine sandbox: pure, no `physcad`).
/// <reference path="../physcad-plugin.d.ts" />

// Nominal dimensions per series, mm. Makers differ slightly: check yours before relying on a fit.
//   open: slot opening    lip: thickness of the slot's lips   inner: pocket width behind the lips
//   depth: slot depth from the face   web: diagonal web thickness   radius: outer corners
//   mouth: V-slot only, the V's width at the face; its 45-degree sides narrow to `open`. 20 follows
//   the usual 2020 V-slot figures; the others are scaled guesses, as makers have no common size.
//   inches: the cell's size, for the fractional 10 and 15 series; the others' name is their size in mm
// 10 and 15 follow MakerBeam's drawings of MakerBeam (inner measured off it) and
// MakerBeamXL, 25 Elega's of its 25x25 slot 6 (inner, depth and radius measured off it), and 45 Bosch Rexroth's of 45x45 with a 10 mm slot.
// Their webs are drawn at 45 degrees here, so where the maker's aren't, or give no size (10, 15 and 45), web is what comes nearest.
// 10in and 15in are 80/20's 1010-S and 1515-S (radius from the outline in its PDF), T-slot only.
const SERIES = {
  10: { open: 3, lip: 1, inner: 6, depth: 3, web: 1.2, radius: 0.25, mouth: 4.4 },
  15: { open: 3, lip: 1.1, inner: 5.7, depth: 5, web: 1.4, radius: 0.25, mouth: 4.5 },
  20: { open: 6.2, lip: 1.8, inner: 11, depth: 6.1, web: 1.5, radius: 1.5, mouth: 9.16 },
  25: { open: 6.4, lip: 1.4, inner: 17.3, depth: 7.7, web: 1.4, radius: 1.3, mouth: 8.4 },
  30: { open: 8.2, lip: 2.2, inner: 16.5, depth: 9, web: 2, radius: 2, mouth: 11.6 },
  40: { open: 8.2, lip: 4.5, inner: 20, depth: 12.3, web: 2.5, radius: 2.5, mouth: 14 },
  45: { open: 10, lip: 6, inner: 20.1, depth: 12.5, web: 2.5, radius: 3, mouth: 17 },
  "10in": { inches: 1, open: 6.502, lip: 2.21, inner: 14.834, depth: 8.204, web: 2.21, radius: 2.108 },
  "15in": { inches: 1.5, open: 8.128, lip: 4.064, inner: 20.574, depth: 12.294, web: 4.064, radius: 3.175 },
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
// Those that the person made (`cuts`, each with its trim: see main.js) are cut the same way, but only ever make it shorter (cut: true).
// Returns where the blank starts and ends along Z, what to cut off it, where the frame itself then starts and ends (lo, hi), and the planes
// it doesn't pass (limits).
function trimmed({ length, trims = [] }) {
  const past = { start: 0, end: 0 }, reach = { start: 0, end: 0 }, cutters = [], limits = [];
  for (const end of ["start", "end"]) {
    const own = trims.filter((t) => t.end === end), z = end === "end" ? length : 0;
    if (!own.length) continue;
    const slanted = ({ normal: n }) => Math.hypot(n[0], n[1]) > 1e-6, most = own.every((t) => t.cut) ? 0 : Infinity;
    reach[end] = Math.min(most, ...own.map((t) => t.to));
    // A slanted cut takes the blank's own end off, so that is 1 mm further out; a square one is where the blank ends.
    past[end] = Math.min(most, ...own.map((t) => t.to + (slanted(t) ? 1 : 0)));
    for (const t of own) {
      const at = [t.at[0], t.at[1], t.at[2] + z];
      limits.push({ at, normal: t.normal });
      if (t.cope) {
        const { loop, x, y, z: dir, o, h } = t.cope;
        cutters.push({ op: "union", solids: [loopSolid(loop, h, 0)], matrix: [...x, 0, ...y, 0, ...dir, 0, o[0], o[1], o[2] + z, 1], move: [0, 0, 0] });
      }
      if (!slanted(t) && past[end] <= t.to + 1e-9) continue;
      cutters.push(beyond(at, t.normal, t.size));
    }
  }
  const lo = 0 - reach.start, hi = length + reach.end;
  if (!(hi > lo)) throw new Error("The frame is too short for its corners and trims");
  return { from: 0 - past.start, h: length + past.start + past.end, cutters, lo, hi, limits };
}
/** A box that takes everything past a plane, for `size` round a point of it. */
function beyond(at, n, size) {
  const flat = Math.hypot(n[0], n[2]), u = flat > 1e-6 ? [n[2] / flat, 0, -n[0] / flat] : [1, 0, 0];
  const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const corner = at.map((c, i) => c - (u[i] + v[i]) * size / 2);
  return { op: "box", size: [size, size, size], matrix: [...u, 0, ...v, 0, ...n, 0, ...corner, 1], move: [0, 0, 0] };
}

// ---- Trimmed by other frames (`tools`): their shape is taken out of this one, and of what is left only the biggest piece stays. Each is
//   loop, or profile, series, columns, rows and cBeam    its outline. Its holes don't count: what would be left in them is loose
//   length, trims    where it ends, as for the frame itself, without copes
//   x, y, z, o       its axes and where its profile's origin starts, seen from this frame's
// PhysCAD can't be asked which pieces are left, so that is found on a grid: which cells the frame fills and the others don't, and which of
// those hang together. What isn't part of the biggest piece is cut away with boxes. The grid only decides what goes: the cuts themselves are exact.
function carved(loops, { from, h, lo, hi, limits }, tools, api) {
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], none = { cutters: [], lo, hi };
  const polygons = loops.map(polygonOf), xs = polygons[0].map((p) => p[0]), ys = polygons[0].map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), W = Math.max(...xs) - x0, H = Math.max(...ys) - y0, radius = Math.hypot(W, H) / 2, middle = [x0 + W / 2, y0 + H / 2];
  const others = tools.map((tool) => {
    const loop = tool.loop ?? outlineOfExtrusion(tool, api), blank = trimmed(tool), pts = polygonOf(loop), far = Math.max(...pts.map((p) => Math.hypot(...p)));
    const solid = { op: blank.cutters.length ? "cut" : "union", solids: [loopSolid(loop, blank.h, blank.from), ...blank.cutters], matrix: [...tool.x, 0, ...tool.y, 0, ...tool.z, 0, ...tool.o, 1], move: [0, 0, 0] };
    // Between which heights it can be in this frame: round where the two pass each other, and not past its own ends.
    const ends = [blank.lo, blank.hi].map((c) => tool.o[2] + c * tool.z[2]), sin2 = 1 - tool.z[2] ** 2;
    let [a, b] = [Math.min(...ends) - far, Math.max(...ends) + far];
    if (sin2 > 1e-4) {
      const c = ((middle[0] - tool.o[0]) * tool.z[0] + (middle[1] - tool.o[1]) * tool.z[1]) / sin2, reach = (far + radius) / Math.sqrt(sin2);
      const z = tool.o[2] + c * tool.z[2];
      [a, b] = [Math.max(a, z - reach), Math.min(b, z + reach)];
    }
    return { ...tool, ...blank, pts, solid, window: [Math.max(a, lo), Math.min(b, hi)], filled: raster([pts], 0.1) };
  }).filter((t) => t.window[1] > t.window[0]);
  if (!others.length) return none;

  // The grid: even cells where the others can be, and one layer for each stretch between those.
  const windows = [];
  for (const [a, b] of others.map((t) => t.window).sort((p, q) => p[0] - q[0])) {
    if (windows.length && a <= windows.at(-1)[1]) windows.at(-1)[1] = Math.max(windows.at(-1)[1], b); else windows.push([a, b]);
  }
  const deep = windows.reduce((sum, [a, b]) => sum + b - a, 0), cell = Math.max(0.5, Math.cbrt(W * H * deep / 3e6));
  const nx = Math.ceil(W / cell), ny = Math.ceil(H / cell), dx = W / nx, dy = H / ny, layers = [];
  let z = lo;
  for (const [a, b] of [...windows, [hi, hi]]) {
    if (a > z + 1e-9) layers.push({ z: (z + a) / 2, thick: a - z });
    const n = Math.ceil((b - a) / cell);
    for (let i = 0; i < n; i++) layers.push({ z: a + (i + 0.5) * (b - a) / n, thick: (b - a) / n, fine: true });
    z = b;
  }
  const X = (i) => x0 + (i + 0.5) * dx, Y = (j) => y0 + (j + 0.5) * dy, own = raster(polygons, 0.1), slab = nx * ny, all = slab * layers.length;
  const past = (planes, p) => planes.some(({ at, normal: n }) => (p[0] - at[0]) * n[0] + (p[1] - at[1]) * n[1] + (p[2] - at[2]) * n[2] > 0);
  // Asked for every cell, so without making arrays unless it has to.
  const inOther = (p, exact) => {
    for (const { o, x, y, z, lo: low, hi: high, limits: ends, pts, filled } of others) {
      const a = p[0] - o[0], b = p[1] - o[1], d = p[2] - o[2], c = a * z[0] + b * z[1] + d * z[2];
      if (c < low || c > high) continue;
      const u = a * x[0] + b * x[1] + d * x[2], v = a * y[0] + b * y[1] + d * y[2];
      if ((exact ? inPolygons([pts], u, v) : filled(u, v)) && !(ends.length && past(ends, [u, v, c]))) return true;
    }
    return false;
  };
  const piece = new Int32Array(all); // 0: empty, -1: filled, else the piece it's in
  let taken = false;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!own(X(i), Y(j))) continue;
    const p = [X(i), Y(j), 0];
    for (let k = 0; k < layers.length; k++) {
      p[2] = layers[k].z;
      if (limits.length && past(limits, p)) continue;
      if (layers[k].fine && inOther(p)) taken = true; else piece[k * slab + j * nx + i] = -1;
    }
  }
  if (!taken) return none;
  const pieces = [null], stack = [];
  for (let start = 0; start < all; start++) {
    if (piece[start] !== -1) continue;
    const label = pieces.length, found = { label, size: 0, min: [nx, ny, layers.length], max: [0, 0, 0] };
    pieces.push(found);
    piece[start] = label;
    stack.push(start);
    while (stack.length) {
      const c = stack.pop(), k = Math.floor(c / slab), j = Math.floor((c - k * slab) / nx), i = c - k * slab - j * nx;
      found.size += layers[k].thick;
      if (i < found.min[0]) found.min[0] = i;
      if (j < found.min[1]) found.min[1] = j;
      if (k < found.min[2]) found.min[2] = k;
      if (i > found.max[0]) found.max[0] = i;
      if (j > found.max[1]) found.max[1] = j;
      if (k > found.max[2]) found.max[2] = k;
      const reach = (next) => { if (piece[next] === -1) { piece[next] = label; stack.push(next); } };
      if (i > 0) reach(c - 1);
      if (i < nx - 1) reach(c + 1);
      if (j > 0) reach(c - nx);
      if (j < ny - 1) reach(c + nx);
      if (k > 0) reach(c - slab);
      if (k < layers.length - 1) reach(c + slab);
    }
  }
  const [main, second] = pieces.slice(1).sort((a, b) => b.size - a.size);
  if (!main) throw new Error("Nothing of the frame would be left");
  if (second && second.size > main.size * 0.999) throw new Error("The frame would be cut into equal pieces, so there's no telling which to keep");
  let loose = pieces.slice(1).filter((p) => p !== main);
  const cutters = others.map((t) => t.solid), size = 2 * (hi - lo + W + H) + 10;

  // What is on the far side of another frame goes with one cut, square to that frame.
  for (const t of others) for (const sign of [1, -1]) {
    const flat = Math.sqrt(1 - t.z[2] ** 2);
    if (!loose.length || flat < 0.05) continue;
    const e = [-t.z[0] * t.z[2], -t.z[1] * t.z[2], 1 - t.z[2] ** 2].map((v) => sign * v / flat), least = new Float64Array(pieces.length).fill(Infinity);
    let most = -Infinity;
    for (let c = 0; c < all; c++) {
      const label = piece[c];
      if (!label) continue;
      const k = Math.floor(c / slab), j = Math.floor((c - k * slab) / nx), i = c - k * slab - j * nx, { z, thick } = layers[k];
      const at = X(i) * e[0] + Y(j) * e[1] + z * e[2], half = Math.abs(e[2]) * thick / 2;
      if (label === main.label) { if (at + half > most) most = at + half; } else if (at - half < least[label]) least[label] = at - half;
    }
    const gone = loose.filter((p) => least[p.label] > most + cell);
    if (!gone.length) continue;
    const d = (most + Math.min(...gone.map((p) => least[p.label]))) / 2, on = [...middle, 0], off = d - dot(on, e);
    cutters.push(beyond(on.map((v, i) => v + e[i] * off), e, size));
    loose = loose.filter((p) => !gone.includes(p));
  }
  // The rest, such as what's left in a slot, in boxes: smaller ones wherever one would take some of the frame along.
  const clear = (label, min, max) => {
    const box = [[nx, ny, layers.length], [-1, -1, -1]];
    for (let k = min[2]; k <= max[2]; k++) for (let j = min[1]; j <= max[1]; j++) for (let i = min[0]; i <= max[0]; i++) {
      if (piece[k * slab + j * nx + i] === label) [i, j, k].forEach((v, axis) => { box[0][axis] = Math.min(box[0][axis], v); box[1][axis] = Math.max(box[1][axis], v); });
    }
    [min, max] = box;
    if (max[0] < 0 || cutters.length > 300) return;
    let hit = false;
    const n = [nx, ny, layers.length], a = min.map((v) => Math.max(0, v - 1)), b = max.map((v, axis) => Math.min(n[axis] - 1, v + 1));
    for (let k = a[2]; k <= b[2] && !hit; k++) for (let j = a[1]; j <= b[1] && !hit; j++) for (let i = a[0]; i <= b[0] && !hit; i++) hit = piece[k * slab + j * nx + i] === main.label;
    const wide = max.map((v, axis) => v - min[axis]), axis = wide.indexOf(Math.max(...wide));
    if (hit && wide[axis] > 0) {
      const half = min[axis] + Math.floor(wide[axis] / 2), put = (p, v) => p.map((w, i) => (i === axis ? v : w));
      clear(label, min, put(max, half));
      clear(label, put(min, half + 1), max);
      return;
    }
    // Up to a cell more, for what the grid just misses.
    const more = hit ? 0 : cell * 0.95, low = layers[min[2]], high = layers[max[2]];
    const p = [x0 + min[0] * dx - more, y0 + min[1] * dy - more, low.z - low.thick / 2 - more], q = [x0 + (max[0] + 1) * dx + more, y0 + (max[1] + 1) * dy + more, high.z + high.thick / 2 + more];
    cutters.push({ op: "box", size: q.map((v, i) => v - p[i]), move: p });
  };
  for (const { label, min, max } of loose) clear(label, min, max);

  // Where the piece ends, to the thousandth: at its cells there, and along the profile's corners.
  const edge = (out) => {
    const last = out > 0 ? layers.length - 1 : 0, top = out > 0 ? main.max[2] : main.min[2];
    if (top === last) return out > 0 ? hi : lo;
    let best = -Infinity;
    const grow = (x, y, k) => {
      let a = layers[k].z, b = a + out * 3 * cell;
      if (inOther([x, y, a], true) || !inOther([x, y, b], true)) return;
      for (let n = 0; n < 16; n++) { const m = (a + b) / 2; if (inOther([x, y, m], true)) b = m; else a = m; }
      best = Math.max(best, a * out);
    };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) for (let k = top; Math.abs(k - top) < 2; k -= out) if (piece[k * slab + j * nx + i] === main.label) { grow(X(i), Y(j), k); break; }
    for (const [x, y] of polygons[0]) {
      const i = Math.min(nx - 1, Math.max(0, Math.floor((x - x0) / dx))), j = Math.min(ny - 1, Math.max(0, Math.floor((y - y0) / dy)));
      for (let k = top; Math.abs(k - top) < 4; k -= out) if (piece[k * slab + j * nx + i] === main.label) { grow(x, y, k); break; }
    }
    return Number.isFinite(best) ? best * out : layers[top].z + out * layers[top].thick / 2;
  };
  return { cutters, lo: edge(-1), hi: edge(1) };
}
/** A loop of curves as points close together. */
function polygonOf(loop) {
  const turn = (x, y, r, from, sweep) => { const n = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 36))); return Array.from({ length: n }, (_, i) => [x + r * Math.cos(from + sweep * i / n), y + r * Math.sin(from + sweep * i / n)]); };
  return loop.flatMap(({ line, arc, circle }) => {
    if (line) return [line[0]];
    if (circle) return turn(...circle, 0, 2 * Math.PI);
    const [a, m, b] = arc, [mx, my, bx, by] = [m[0] - a[0], m[1] - a[1], b[0] - a[0], b[1] - a[1]], d = 2 * (mx * by - my * bx);
    if (Math.abs(d) < 1e-9) return [a]; // straight
    const x = a[0] + (by * (mx * mx + my * my) - my * (bx * bx + by * by)) / d, y = a[1] + (mx * (bx * bx + by * by) - bx * (mx * mx + my * my)) / d;
    const [from, by1, to] = arc.map((p) => Math.atan2(p[1] - y, p[0] - x)), ccw = (v) => (v - from + 4 * Math.PI) % (2 * Math.PI);
    return turn(x, y, Math.hypot(a[0] - x, a[1] - y), from, ccw(by1) < ccw(to) ? ccw(to) : ccw(to) - 2 * Math.PI);
  });
}
/** Where a level line enters and leaves polygons, left to right. */
function crossings(polygons, y) {
  const at = [];
  for (const pts of polygons) pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    if ((a[1] > y) !== (b[1] > y)) at.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
  });
  return at.sort((a, b) => a - b);
}
const inPolygons = (polygons, x, y) => crossings(polygons, y).filter((v) => v < x).length % 2 === 1;
/** The same, to within a cell, but quick to ask many times. */
function raster(polygons, cell) {
  const all = polygons.flat(), x0 = Math.min(...all.map((p) => p[0])), y0 = Math.min(...all.map((p) => p[1]));
  const nx = Math.ceil((Math.max(...all.map((p) => p[0])) - x0) / cell), ny = Math.ceil((Math.max(...all.map((p) => p[1])) - y0) / cell), filled = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const at = crossings(polygons, y0 + (j + 0.5) * cell);
    for (let n = 0; n + 1 < at.length; n += 2) for (let i = Math.max(0, Math.ceil((at[n] - x0) / cell - 0.5)); i < nx && x0 + (i + 0.5) * cell < at[n + 1]; i++) filled[j * nx + i] = 1;
  }
  return (x, y) => { const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell); return i >= 0 && j >= 0 && i < nx && j < ny && filled[j * nx + i] === 1; };
}
/** All that is cut off a frame, and its length over all. loops: its outline and holes. */
function shaped(params, loops, api) {
  const ends = trimmed(params), { cutters, lo, hi } = params.tools?.length ? carved(loops, ends, params.tools, api) : { ...ends, cutters: [] };
  return { from: ends.from, h: ends.h, cutters: [...ends.cutters, ...cutters], long: hi - lo };
}

// A profile given as closed loops of curves, the outline first and then its holes (`section`: see main.js).
function loopSolid(loop, h, z) {
  const [x, y, r] = loop[0]?.circle ?? [];
  return r ? { op: "cylinder", r, h, move: [x, y, z] } : { op: "extrude", profile: loop, h, move: [0, 0, z] };
}
function member({ section, ...params }, api) {
  const [outline, ...holes] = section.loops, { from, h, cutters, long } = shaped(params, section.loops, api);
  // Cutters run 1 mm past both ends so no cut ends flush with a face.
  // An extrusion's size goes on with its length, as in 40x40x100; but not one in inches, or with more after it.
  return assemble(`${section.name}${section.shell && /x[\d.]+$/.test(section.name) ? "x" : " x "}`, loopSolid(outline, h, from), [...holes.map((hole) => loopSolid(hole, h + 2, from - 1)), ...cutters], params, long);
}

// The cells of an extrusion, as big as its series. A C-beam (cBeam) has 2 rows, the upper one with only its ends.
//   sides    counter-clockwise from the bottom left, each with its first cell's corner as `from`, which way it runs, and its n cells
//   has      whether there's a cell in a column and row
function cellsOf({ profile, series, columns, rows, cBeam }) {
  const s = SERIES[series];
  if (!s) throw new Error("Unknown series: " + series);
  if (s.inches && (profile === "v" || cBeam)) throw new Error("A fractional series is a T-slot, and no C-beam");
  const size = s.inches ? s.inches * 25.4 : Number(series), high = cBeam ? 2 : rows, W = columns * size, H = high * size, x = W / 2, y = H / 2;
  const side = (n, from, dir) => ({ n, from, dir });
  return {
    s, size, W, H, rows: high, has: (c, q) => !cBeam || q === 0 || c === 0 || c === columns - 1,
    sides: [
      side(columns, [-x, -y], [1, 0]), side(high, [x, -y], [0, 1]),
      ...(cBeam ? [side(1, [x, y], [-1, 0]), side(1, [x - size, y], [0, -1]), side(columns - 2, [x - size, 0], [-1, 0]), side(1, [size - x, 0], [0, 1]), side(1, [size - x, y], [-1, 0])]
        : [side(columns, [x, y], [-1, 0])]),
      side(high, [-x, y], [0, -1]),
    ],
  };
}
/** A point of a side, given as [along, inward]. */
const onSide = ({ from: [x, y], dir: [u, v] }, a, d) => [x + u * a - v * d, y + v * a + u * d];
/** The middle of each slot's opening, level with the face. */
function slotCenters(params) {
  const { size, sides } = cellsOf(params);
  return sides.flatMap((side) => Array.from({ length: side.n }, (_, c) => onSide(side, (c + 0.5) * size, 0)));
}

// The outline of an extrusion, counter-clockwise. Those made before there was a choice have no profile: they're T-slot.
function outlineOfExtrusion(params, api) {
  const { s, size, sides } = cellsOf(params), r = s.radius, half = pocket(size, s);
  // Half of the slot's opening, face to lip, as in pocket().
  const o = s.open / 2, m = s.mouth / 2;
  const opening = params.profile === "v" ? [[m, 0], [o, m - o], [o, s.lip]] : [[o, 0], [o, s.lip]];
  const slot = [...opening, ...half], outline = [];
  // Whether the corner after a side points out, so it's rounded; the two in a C-beam's channel don't.
  const out = (i) => { const [a, b] = [sides[i].dir, sides[(i + 1) % sides.length].dir]; return a[0] * b[1] - a[1] * b[0] > 0; };
  sides.forEach((side, i) => {
    const pts = [[out((i || sides.length) - 1) ? r : 0, 0]], len = side.n * size;
    for (let c = 0; c < side.n; c++) {
      const mid = (c + 0.5) * size;
      for (const [x, d] of slot) pts.push([mid - x, d]);
      for (const [x, d] of [...slot].reverse()) pts.push([mid + x, d]);
    }
    pts.push([len - (out(i) ? r : 0), 0]);
    const world = pts.map(([a, d]) => onSide(side, a, d));
    for (let k = 1; k < world.length; k++) outline.push(api.line(world[k - 1], world[k]));
    if (!out(i)) return;
    const k = r * (1 - Math.SQRT1_2);
    outline.push(api.arc(world[world.length - 1], onSide(side, len - k, k), onSide(sides[(i + 1) % sides.length], r, 0)));
  });
  return outline;
}

function extrusion(params, api) {
  const { profile = "t", columns, bore, cBeam } = params, outline = outlineOfExtrusion(params, api);
  const { s, size, W, H, rows, has } = cellsOf(params), half = pocket(size, s), holes = [];
  const cx = (c) => (c + 0.5) * size - W / 2, cy = (q) => (q + 0.5) * size - H / 2;
  // Where two cells meet, their pockets join into one closed cavity.
  const [, shoulder, floor] = half;
  const cavity = [
    [floor[0], -floor[1]], [shoulder[0], -shoulder[1]], [shoulder[0], shoulder[1]],
    [floor[0], floor[1]], [-floor[0], floor[1]], [-shoulder[0], shoulder[1]],
    [-shoulder[0], -shoulder[1]], [-floor[0], -floor[1]],
  ];
  for (let c = 0; c < columns; c++) for (let q = 0; q < rows; q++) {
    if (!has(c, q)) continue;
    if (bore > 0) holes.push([{ circle: [cx(c), cy(q), bore / 2] }]);
    if (c > 0 && has(c - 1, q)) holes.push(api.polygon(cavity.map(([x, d]) => [cx(c) - size / 2 + d, cy(q) + x])));
    if (q > 0) holes.push(api.polygon(cavity.map(([x, d]) => [cx(c) + x, cy(q) - size / 2 + d])));
  }

  // Cutters run 1 mm past both ends so no cut ends flush with a face.
  const { from, h, cutters, long } = shaped(params, [outline, ...holes], api);
  const named = s.inches ? `${columns * s.inches}x${rows * s.inches} in x ` : `${W}x${H}x`;
  return assemble(`${profile === "v" ? "V-slot" : "T-slot"} ${cBeam ? "C-beam" : "extrusion"} ${named}`, loopSolid(outline, h, from), [...cutters, ...holes.map((hole) => loopSolid(hole, h + 2, from - 1))], params, long);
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
      const cuts = (given.cuts ?? []).flatMap(({ trim }) => trim ?? []);
      const own = {
        ...given, section: whole(given.section), tools: cuts.flatMap((t) => t.tools ?? []).map((t) => (t.loop === undefined ? t : { ...t, loop: whole(t.loop) })),
        trims: [...(given.trims ?? []).map((t) => (t.cope ? { ...t, cope: { ...t.cope, loop: whole(t.cope.loop) } } : t)), ...cuts.filter((t) => !t.tools).map((t) => ({ ...t, cut: true }))],
      };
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
