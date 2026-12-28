// Profiles drawn in a sketch: reads one out of it, as closed loops of curves build.js can extrude.
// Loaded by the panel. Pure geometry: nothing here talks to PhysCAD.
/// <reference path="../physcad-plugin.d.ts" />

const CLOSE = 1e-3; // mm: ends nearer than this are one corner
const MAX_CURVES = 400;
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const tidy = (p) => p.map((v) => Math.round(v * 1e6) / 1e6 + 0); // + 0: no -0

// The center and radius of the arc through three points; null when they're in line.
function arcCircle([a, m, b]) {
  const [mx, my, bx, by] = [m[0] - a[0], m[1] - a[1], b[0] - a[0], b[1] - a[1]];
  const d = 2 * (mx * by - my * bx), mm = mx * mx + my * my, bb = bx * bx + by * by;
  if (Math.abs(d) < 1e-9) return null;
  const x = (by * mm - my * bb) / d, y = (mx * bb - bx * mm) / d;
  return { c: [a[0] + x, a[1] + y], r: Math.hypot(x, y) };
}

// A curve as points along it, its last left out: the next curve starts there.
function curvePoints(curve) {
  if (curve.line) return [curve.line[0]];
  const turn = 2 * Math.PI, step = Math.PI / 36;
  if (curve.circle) {
    const [x, y, r] = curve.circle;
    return Array.from({ length: 72 }, (_, i) => [x + r * Math.cos(i * step), y + r * Math.sin(i * step)]);
  }
  const circle = arcCircle(curve.arc);
  if (!circle) return [curve.arc[0]];
  const { c, r } = circle;
  const [from, through, to] = curve.arc.map((p) => Math.atan2(p[1] - c[1], p[0] - c[0]));
  const ccw = (a) => ((a - from) % turn + turn) % turn;
  const sweep = ccw(through) < ccw(to) ? ccw(to) : ccw(to) - turn;
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / step));
  return Array.from({ length: n }, (_, i) => [c[0] + r * Math.cos(from + sweep * i / n), c[1] + r * Math.sin(from + sweep * i / n)]);
}
function outlineOf(loop) { return loop.flatMap(curvePoints); }

// Twice the area inside: positive when it runs counter-clockwise.
function area2(pts) {
  return pts.reduce((sum, p, i) => { const q = pts[(i + 1) % pts.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0);
}

function boxOf(pts) {
  const x = pts.map((p) => p[0]), y = pts.map((p) => p[1]);
  return { min: [Math.min(...x), Math.min(...y)], max: [Math.max(...x), Math.max(...y)] };
}

function inside([x, y], pts) {
  let within = false;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    if ((a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])) within = !within;
  });
  return within;
}

// Whether two straight pieces cross or touch.
function meet([a, b], [c, d]) {
  const side = (p, q, r) => { const s = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return Math.abs(s) < 1e-9 ? 0 : Math.sign(s); };
  const on = (p, q, r) => Math.min(p[0], q[0]) - 1e-9 <= r[0] && r[0] <= Math.max(p[0], q[0]) + 1e-9
    && Math.min(p[1], q[1]) - 1e-9 <= r[1] && r[1] <= Math.max(p[1], q[1]) + 1e-9;
  const s = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)];
  if (s[0] !== s[1] && s[2] !== s[3]) return true;
  return (!s[0] && on(a, b, c)) || (!s[1] && on(a, b, d)) || (!s[2] && on(c, d, a)) || (!s[3] && on(c, d, b));
}

/** Throws, saying what is wrong, unless the loops are an outline with any holes inside it. */
function checkLoops(loops) {
  const outlines = loops.map(outlineOf);
  const pieces = outlines.flatMap((pts, loop) => pts.map((p, i) => ({ loop, i, n: pts.length, ends: [p, pts[(i + 1) % pts.length]] })));
  // Left to right, so each is only compared with those it could reach.
  const left = (s) => Math.min(s.ends[0][0], s.ends[1][0]), right = (s) => Math.max(s.ends[0][0], s.ends[1][0]);
  pieces.sort((a, b) => left(a) - left(b));
  pieces.forEach((a, k) => {
    const end = right(a) + 1e-9;
    for (let j = k + 1; j < pieces.length && left(pieces[j]) <= end; j++) {
      const b = pieces[j], gap = Math.abs(a.i - b.i);
      if (a.loop === b.loop && (gap === 1 || gap === a.n - 1)) continue; // neighbours share a corner
      if (meet(a.ends, b.ends)) throw new Error("The profile's lines cross or touch each other: each loop must be clear of the others");
    }
  });
  outlines.slice(1).forEach((pts, i) => {
    if (!inside(pts[0], outlines[0])) throw new Error("The profile is in more than one piece: it needs one outline, with any holes inside it");
    if (outlines.some((other, j) => j && j !== i + 1 && inside(pts[0], other))) throw new Error("The profile has a shape inside a hole: only one outline with holes can be used");
  });
}

/**
 * Construction geometry, which is shown with the profile: { guide: a curve, points: those on it that a guide doesn't say itself }.
 * What isn't a line, arc or circle becomes a row of points to draw a smooth curve through.
 */
function guideOf(e) {
  if (e.kind === "line") return { guide: { line: [e.a, e.b] } };
  if (e.kind === "arc") return { guide: arcCircle([e.a, e.m, e.b]) ? { arc: [e.a, e.m, e.b] } : { line: [e.a, e.b] } };
  if (e.kind === "circle") return { guide: { circle: [...e.c, e.r] } };
  if (e.kind === "ellipse") {
    // From its center, m and n are the ends of its axes; a and b, if it's only part of one, where it starts and ends.
    const [m, n] = [e.m, e.n].map((p) => [p[0] - e.c[0], p[1] - e.c[1]]);
    const angle = (p) => { const d = [p[0] - e.c[0], p[1] - e.c[1]], along = (v) => (d[0] * v[0] + d[1] * v[1]) / (v[0] ** 2 + v[1] ** 2); return Math.atan2(along(n), along(m)); };
    const part = e.a && e.b && apart(e.a, e.b) > CLOSE, from = part ? angle(e.a) : 0, turn = 2 * Math.PI;
    const sweep = part ? ((angle(e.b) - from) % turn + turn) % turn : turn;
    const through = Array.from({ length: 25 }, (_, i) => { const t = from + sweep * i / 24; return [0, 1].map((k) => e.c[k] + m[k] * Math.cos(t) + n[k] * Math.sin(t)); });
    return { guide: { through }, points: [e.c, e.m, e.n, ...(part ? [e.a, e.b] : [])] };
  }
  if (e.kind === "conic") {
    const through = Array.from({ length: 9 }, (_, i) => {
      const t = i / 8, w = [(1 - t) ** 2, 2 * t * (1 - t) * e.rho / (1 - e.rho), t ** 2], all = w[0] + w[1] + w[2];
      return [0, 1].map((k) => (w[0] * e.a[k] + w[1] * e.apex[k] + w[2] * e.b[k]) / all);
    });
    return { guide: { through }, points: [e.a, e.b, e.apex] };
  }
  const through = [e.a, ...(e.via ?? []), e.b].filter(Boolean); // a spline; anything else has no points to go by
  return through.length > 1 ? { guide: { through }, points: through } : {};
}

/**
 * The profile a sketch's entities draw: { loops, points, guides, width, height }, mm, centered on its middle.
 * loops: the outline (counter-clockwise), then its holes. points: the sketch's own points, [x, y]. guides: its construction curves.
 */
function profileFromSketch(entities) {
  const open = [], loops = [], points = [], guides = [];
  for (const e of entities) {
    if (e.kind === "point") points.push(e.p);
    else if (e.construction) {
      const { guide, points: more = [] } = guideOf(e);
      if (guide) guides.push(guide);
      points.push(...more);
    }
    else if (e.kind === "circle") loops.push([{ circle: [...e.c, e.r] }]);
    else if (e.kind === "line") { if (apart(e.a, e.b) > CLOSE) open.push({ line: [e.a, e.b] }); }
    else if (e.kind === "arc") { if (apart(e.a, e.b) > CLOSE) open.push(arcCircle([e.a, e.m, e.b]) ? { arc: [e.a, e.m, e.b] } : { line: [e.a, e.b] }); }
    else throw new Error("Only lines, arcs and circles can make a profile: the sketch has another kind of curve");
  }
  if (!open.length && !loops.length) throw new Error("The sketch has no lines, arcs or circles to make a profile from");
  if (open.length + loops.length > MAX_CURVES) throw new Error(`The sketch has too many curves for a profile (${MAX_CURVES} at most)`);

  const endsOf = (c) => { const p = c.line ?? c.arc; return [p[0], p[p.length - 1]]; };
  const at = ([x, y]) => `(${Math.round(x * 100) / 100}, ${Math.round(y * 100) / 100})`;
  for (const p of open.flatMap(endsOf)) {
    const n = open.flatMap(endsOf).filter((q) => apart(p, q) < CLOSE).length;
    if (n < 2) throw new Error(`The profile isn't closed: there's a gap at ${at(p)} mm in the sketch`);
    if (n > 2) throw new Error(`More than two lines meet at ${at(p)} mm in the sketch: a profile's loops can't share a corner`);
  }
  while (open.length) {
    const loop = [open.shift()], start = endsOf(loop[0])[0];
    for (let end = endsOf(loop[0])[1]; apart(end, start) >= CLOSE;) {
      const i = open.findIndex((c) => endsOf(c).some((p) => apart(p, end) < CLOSE));
      const [next] = open.splice(i, 1), kind = next.line ? "line" : "arc", pts = [...next[kind]];
      if (apart(pts[0], end) >= CLOSE) pts.reverse();
      pts[0] = end; // exactly, so nothing is left open
      loop.push({ [kind]: pts });
      end = pts[pts.length - 1];
    }
    const last = loop[loop.length - 1], pts = last.line ?? last.arc;
    pts[pts.length - 1] = start;
    loops.push(loop);
  }

  // The outline is the biggest; it runs counter-clockwise, and so do the holes.
  const size = (loop) => Math.abs(area2(outlineOf(loop)));
  loops.sort((a, b) => size(b) - size(a));
  const wound = loops.map((loop) => loop[0].circle || area2(outlineOf(loop)) > 0 ? loop
    : [...loop].reverse().map((c) => (c.line ? { line: [...c.line].reverse() } : { arc: [...c.arc].reverse() })));
  checkLoops(wound);

  const { min, max } = extentOf(wound[0]);
  const mid = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2], move = (p) => tidy([p[0] - mid[0], p[1] - mid[1]]);
  const moved = (c) => (c.circle ? { circle: [...move(c.circle), ...tidy([c.circle[2]])] } : Object.fromEntries(Object.entries(c).map(([kind, pts]) => [kind, pts.map(move)])));
  return {
    loops: wound.map((loop) => loop.map(moved)),
    points: points.map(move),
    guides: guides.map(moved),
    ...Object.fromEntries([["width", max[0] - min[0]], ["height", max[1] - min[1]]].map(([k, v]) => [k, tidy([v])[0]])),
  };
}

/** The box round a loop, exactly: an arc's furthest points count, not only its ends. */
function extentOf(loop) {
  return boxOf(loop.flatMap((c) => {
    if (c.line) return c.line;
    const round = c.circle ? { c: c.circle.slice(0, 2), r: c.circle[2] } : arcCircle(c.arc);
    const tips = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([x, y]) => [round.c[0] + x * round.r, round.c[1] + y * round.r]);
    if (c.circle) return tips;
    // A tip is on the arc when it's on the same side of the line between its ends as the point it goes through.
    const [a, m, b] = c.arc, side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    return [a, b, ...tips.filter((p) => side(p) * side(m) > 0)];
  }));
}

/** A sketch (as sketch.get gives it) as a section made of `material`: main.js says what one is. */
function sectionFromSketch({ id, name, entities }, material) {
  const { loops, points, guides } = profileFromSketch(entities);
  return {
    format: 1, id: `sketch:${id}`, name: name.slice(0, 200), group: [], loops,
    ...(points.length ? { points: points.map((at, i) => ({ at, label: `Sketch point ${i + 1}` })) } : {}),
    ...(guides.length ? { guides } : {}),
    material,
  };
}
