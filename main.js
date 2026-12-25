// Aluminum Extrusion Generator: the plugin's main script. It runs in its own sandbox (a Worker: no
// page, no internet), talking to PhysCAD through the global `physcad` (see ./physcad-plugin.d.ts).
// The geometry itself is in build.js.
/// <reference path="./physcad-plugin.d.ts" />

// Per series: the default centre bore (tap drill for M5 / M8) and the largest that leaves a sound core.
const SERIES = { 20: { bore: 4.2, maxBore: 6 }, 30: { bore: 6.8, maxBore: 10 }, 40: { bore: 6.8, maxBore: 13 } };

// ---- Profiles other than the extrusions above: a feature keeps the whole profile as its `section`, so it
// rebuilds the same on any computer, whatever that has in its lists. A section is plain data, mm:
//   format    1
//   id        a stable id, unique among all profiles: "aisc-pipe:2:Std"
//   name      what it's called: "Pipe 2 Std". The body is named after it
//   group     where the panel lists it, up to 3 levels: [standard, type, size]
//   loops     closed loops of curves ({ line }, { arc: [start, through, end] } or { circle }), each curve
//             starting where the one before ends: the outline first, then any holes in it
//   points    optional, more reference points: [{ at: [x, y], label }]
//   material  optional, material.list's id for new bodies; without it they're given none
const SECTION_FORMAT = 1;

function checkedSection(section) {
  const bad = (why) => new Error(physcad.tx("The profile can't be used: {0}", why));
  const point = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  const meets = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3;
  if (!section || typeof section !== "object") throw bad(physcad.tx("it isn't a profile"));
  if (section.format !== SECTION_FORMAT) throw bad(physcad.tx("it's in a format this version doesn't know"));
  const { id, name, group = [], loops, points = [], material } = section;
  const text = (t) => typeof t === "string" && t.length > 0 && t.length <= 200;
  if (!text(id) || !text(name) || !Array.isArray(group) || group.length > 3 || !group.every(text)) throw bad(physcad.tx("its id, name or group is missing or wrong"));
  if (material !== undefined && !text(material)) throw bad(physcad.tx("its material must be a material's id"));
  if (!Array.isArray(points) || !points.every((p) => point(p?.at) && text(p.label))) throw bad(physcad.tx("its reference points are wrong"));
  if (!Array.isArray(loops) || !loops.length) throw bad(physcad.tx("it has no outline"));
  for (const loop of loops) {
    if (!Array.isArray(loop) || !loop.length) throw bad(physcad.tx("one of its loops is empty"));
    if (loop[0]?.circle) {
      const { circle } = loop[0];
      if (loop.length > 1 || !(Array.isArray(circle) && circle.length === 3 && circle.every(Number.isFinite) && circle[2] > 0)) throw bad(physcad.tx("one of its circles is wrong"));
      continue;
    }
    const curves = loop.map((c) => c?.line ?? c?.arc);
    if (!loop.every((c, i) => Array.isArray(curves[i]) && curves[i].length === (c.line ? 2 : 3) && curves[i].every(point))) throw bad(physcad.tx("one of its lines or arcs is wrong"));
    if (!curves.every((c, i) => meets(c[c.length - 1], curves[(i + 1) % curves.length][0]))) throw bad(physcad.tx("one of its loops isn't closed"));
  }
  const checkedOne = { format: SECTION_FORMAT, id, name, group, loops, ...(points.length ? { points } : {}), ...(material ? { material } : {}) };
  // A feature's settings can be 64 KB in all.
  if (JSON.stringify(checkedOne).length > 48000) throw bad(physcad.tx("it has too many curves"));
  return checkedOne;
}

// A box that holds the outline: its curves' ends and the whole of any circle an arc is part of.
function sectionBox({ loops: [outline] }) {
  const pts = outline.flatMap((c) => {
    if (c.line) return c.line;
    const [a, m, b] = c.arc ?? [], [x, y] = c.circle ?? arcCenter({ a, m, b }), r = c.circle?.[2] ?? Math.hypot(a[0] - x, a[1] - y);
    return Number.isFinite(r) ? [[x - r, y - r], [x + r, y + r]] : c.arc;
  });
  return [0, 1].map((k) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))]);
}

// ---- The standard profiles, from profiles.json. Its families each have their sizes with the walls those come
// in, in the family's unit: "1-1/2 x 1" is width x height or, for round ones, a diameter, unless `od` gives that.
// corner: the outside corner radius in wall thicknesses, as [up to this wall, radius], the first that fits.
const MM = { mm: 1, in: 25.4 };
const amount = (text) => text.split("-").reduce((sum, part) => { const [n, d = 1] = part.split("/"); return sum + n / d; }, 0);
const amounts = (size) => size.split(" x ").map(amount);

function tube(w, h, wall, radius) {
  const loop = (x, y, r) => {
    if (!(r > 0)) return [[-x, -y], [x, -y], [x, y], [-x, y]].map((p, i, all) => ({ line: [p, all[(i + 1) % 4]] }));
    // Counter-clockwise from the bottom side: each side, then the corner after it.
    const k = r * (1 - Math.SQRT1_2), at = (sx, sy, dx, dy) => [sx * (x - dx), sy * (y - dy)];
    return [
      { line: [at(-1, -1, r, 0), at(1, -1, r, 0)] }, { arc: [at(1, -1, r, 0), at(1, -1, k, k), at(1, -1, 0, r)] },
      { line: [at(1, -1, 0, r), at(1, 1, 0, r)] }, { arc: [at(1, 1, 0, r), at(1, 1, k, k), at(1, 1, r, 0)] },
      { line: [at(1, 1, r, 0), at(-1, 1, r, 0)] }, { arc: [at(-1, 1, r, 0), at(-1, 1, k, k), at(-1, 1, 0, r)] },
      { line: [at(-1, 1, 0, r), at(-1, -1, 0, r)] }, { arc: [at(-1, -1, 0, r), at(-1, -1, k, k), at(-1, -1, r, 0)] },
    ].filter((c) => c.arc || Math.hypot(c.line[0][0] - c.line[1][0], c.line[0][1] - c.line[1][1]) > 1e-6); // thick ones have no flat left
  };
  const r = Math.min(radius, w / 2, h / 2);
  return [loop(w / 2, h / 2, r), loop(w / 2 - wall, h / 2 - wall, r - wall)];
}

let standards = null; // a promise of every standard profile, as { id, name, group, section() }
const standardProfiles = () => (standards ??= readStandards().catch((e) => { standards = null; throw e; }));
async function readStandards() {
  const { families } = JSON.parse(new TextDecoder().decode(await physcad.plugin.file("profiles.json")));
  return families.flatMap(({ id: family, standard, type, unit, material, name: pattern, corner, sizes }) => {
    const mm = (v) => Math.round(v * MM[unit] * 1e6) / 1e6;
    // JSON puts whole-number sizes before the rest.
    const inOrder = Object.entries(sizes).sort(([a], [b]) => amounts(a)[0] - amounts(b)[0] || (amounts(a)[1] ?? 0) - (amounts(b)[1] ?? 0));
    return inOrder.flatMap(([size, given]) => {
      const walls = Array.isArray(given) ? given.map((w) => [w, amount(w)]) : Object.entries(given.walls);
      return walls.map(([label, wall]) => {
        const about = {
          id: `${family}:${size.replaceAll(" ", "")}:${label}`,
          name: pattern.replace("{size}", size).replace("{wall}", label),
          group: [standard, type, unit === "in" ? size.split(" x ").map((s) => `${s} in`).join(" x ") : `${size} mm`],
        };
        const section = () => {
          const t = mm(wall), [w, h] = amounts(size);
          const loops = corner ? tube(mm(w), mm(h), t, t * corner.find(([upTo]) => upTo === null || wall <= upTo)[1])
            : [mm(given.od ?? w) / 2, mm(given.od ?? w) / 2 - t].map((r) => [{ circle: [0, 0, r] }]);
          return { format: SECTION_FORMAT, ...about, material, loops };
        };
        return { ...about, section };
      });
    });
  });
}

// ---- The person's own profiles: sections kept in the plugin's storage, each under its id ("custom:...").
const CUSTOM = "custom:";
async function customProfiles() {
  const ids = (await physcad.storage.keys()).filter((k) => k.startsWith(CUSTOM));
  const all = await Promise.all(ids.map((id) => physcad.storage.get(id)));
  return all.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

physcad.commands.register({
  id: "saveFrameProfile",
  title: "Save Frame Profile",
  description: "Keep a profile of your own, to be listed by frameProfiles under Custom. One with the same id or name is only replaced with replace: true; otherwise nothing is saved and { exists: its name } is returned. Frames already made don't change.",
  params: {
    type: "object",
    properties: {
      section: { type: "object", description: "The profile: { format: 1, id, name, loops, points?, material? } as frameProfile gives it. It gets a new id unless its own starts with custom:" },
      replace: { type: "boolean", description: "Replace the one that has its id or name (default false)" },
    },
    required: ["section"],
  },
  async run({ section, replace = false }) {
    // Listed under one group, so an imported one is found where the others are.
    const own = checkedSection({ ...section, group: ["Custom"] }), saved = await customProfiles();
    const same = saved.find((p) => p.id === own.id) ?? saved.find((p) => p.name === own.name);
    if (same && !replace) return { exists: same.name };
    const known = own.id.startsWith(CUSTOM) && own.id !== `${CUSTOM}new`;
    const id = same?.id ?? (known ? own.id : `${CUSTOM}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
    await physcad.storage.set(id, { ...own, id });
    return { id, name: own.name };
  },
});
physcad.commands.register({
  id: "removeFrameProfile",
  title: "Remove Frame Profile",
  description: "Take one of your own profiles off the list, by its id. Frames already made keep theirs.",
  params: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  async run({ id }) {
    if (!(await customProfiles()).some((p) => p.id === id)) throw new Error(physcad.tx("There's no profile {0}", id));
    await physcad.storage.remove(id);
    return { id };
  },
});

async function profileById(id) {
  if (id.startsWith(CUSTOM)) {
    const own = (await customProfiles()).find((p) => p.id === id);
    if (own) return own;
  }
  const found = (await standardProfiles()).find((p) => p.id === id);
  if (!found) throw new Error(physcad.tx("There's no profile {0}", id));
  return found.section();
}
// A command can be given a listed profile's id in place of the section itself.
const withSection = async (args) => (typeof args.section === "string" ? { ...args, section: await profileById(args.section) } : args);

physcad.commands.register({
  id: "frameProfiles",
  title: "Frame Profiles",
  description: "List the standard tube and pipe profiles, and your own under Custom, as { id, name, group: [standard, type, size] }. Give group to list only part of them: the standards are AISC, ANSI / ASTM, ISO / EN and AS/NZS, and all of them together are over 1400 profiles.",
  params: { type: "object", properties: { group: { type: "array", items: { type: "string" }, description: "Only those in this group, such as [\"AISC\", \"Pipe\"]" } } },
  run: async ({ group = [] }) => [...await customProfiles(), ...await standardProfiles()].filter((p) => group.every((g, i) => p.group[i] === g)).map(({ id, name, group: g }) => ({ id, name, group: g })),
});
physcad.commands.register({
  id: "frameProfile",
  title: "Frame Profile",
  description: "One profile by its id, with its outline and holes as curves in mm: aluminumExtrusionGenerator's section.",
  params: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  run: ({ id }) => profileById(id),
});

function checkedPlace({ length = 100, reference = [0, 0], along = "start" }, [[x0, x1], [y0, y1]]) {
  if (!(length > 0 && length <= 6000)) throw new Error(physcad.tx("The length must be more than 0 and at most 6000 mm"));
  if (!(Array.isArray(reference) && reference.length === 2 && reference.every(Number.isFinite)
    && reference[0] >= x0 - 1e-6 && reference[0] <= x1 + 1e-6 && reference[1] >= y0 - 1e-6 && reference[1] <= y1 + 1e-6)) {
    throw new Error(physcad.tx("The reference point must be on the profile"));
  }
  if (!["start", "middle", "end"].includes(along)) throw new Error(physcad.tx("The reference must be at the start, middle or end of the length"));
  return { length, reference, along };
}

function checked(args) {
  if (args.section) {
    const section = checkedSection(args.section), { points = [] } = section;
    // The profile's own origin and points may be off it.
    const box = sectionBox(section).map(([min, max], k) => [Math.min(min, 0, ...points.map((p) => p.at[k])), Math.max(max, 0, ...points.map((p) => p.at[k]))]);
    return { section, ...checkedPlace(args, box) };
  }
  const { profile = "t" } = args;
  if (profile !== "t" && profile !== "v") throw new Error(physcad.tx("The profile must be t (T-slot) or v (V-slot)"));
  const series = String(args.series ?? 20), s = SERIES[series];
  if (!s) throw new Error(physcad.tx("The series must be 20, 30 or 40"));
  const { columns = 1, rows = 1, bore = s.bore } = args;
  for (const n of [columns, rows]) {
    if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error(physcad.tx("Columns and rows must be whole numbers from 1 to 4"));
  }
  if (!(bore >= 0 && bore <= s.maxBore)) throw new Error(physcad.tx("The bore must be from 0 to {0} mm for this series", s.maxBore));
  const box = [columns, rows].map((n) => [-n * series / 2, n * series / 2]);
  return { profile, series, columns, rows, bore, ...checkedPlace(args, box) };
}

// New bodies are given this material (material.list's id for Aluminum 6061-T6), or their section's own if it has
// one. Not when one is edited: it may have been given another since.
const MATERIAL = "aluminum-6061";
async function setMaterial(body, { section }) {
  if (!section) return physcad.commands.run("material.set", { bodies: [body], material: MATERIAL });
  // A profile from elsewhere may name a material this PhysCAD doesn't have: that's no reason not to make the body.
  const { material } = section;
  if (material) await physcad.commands.run("material.set", { bodies: [body], material })
    .catch(() => physcad.ui.toast(physcad.tx("The material {0} wasn't found, so none was set", material), "warning"));
}

// ---- Placing on picked geometry: each pick becomes a target { at, x, z, b?, offset?, turn?, length? }.
// at, x and z: the place, which way x runs there and which way is out, in the document. b: the joint
// origin (with its offset and turn) that holds it to a body; without one it's a fixed place.
// length: a straight edge's or line's own. x and z are as PhysCAD has them for that joint origin.
const minus = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const near = (a, b) => Math.hypot(...minus(a, b)) < 1e-4;
const unit = (a) => a.map((v) => v / Math.hypot(...a));
const fixedAt = (at, x, z) => ({ at, x, z });
const PLANES = { XY: [[1, 0, 0], [0, 0, 1]], XZ: [[1, 0, 0], [0, -1, 0]], YZ: [[0, 1, 0], [1, 0, 0]] };

// The flat face an edge or corner is seated on: a picked one if it's beside it, else the one facing up most.
function seat(body, names, picks) {
  const flat = body.faces.filter((f) => f.surface === "plane" && names.includes(f.name));
  return flat.find((f) => picks.some((p) => p.type === "face" && p.body === body.id && p.face === f.name))
    ?? flat.sort((a, b) => b.normal[2] - a.normal[2])[0];
}

// A picked curve of a sketch: where on it to place, and which way it runs there (both [x, y]).
function curvePlace(entities, id, pointOn) {
  const e = entities.find((x) => x.id === id);
  if (!e) throw new Error(physcad.tx("Something picked isn't in the model any more: pick it again"));
  if (e.kind === "circle") return { at: e.c, dir: [1, 0] };
  if (e.kind !== "line" && e.kind !== "arc") throw new Error(physcad.tx("Of a sketch's curves, only lines, arcs and circles can be picked"));
  const line = e.kind === "line", edgePoint = pointOn(line);
  return {
    length: line ? Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) : undefined,
    at: edgePoint !== "middle" ? e[edgePoint === "start" ? "a" : "b"] : line ? e.a.map((v, i) => (v + e.b[i]) / 2) : arcCenter(e),
    dir: line ? e.b.map((v, i) => (v - e.a[i]) / Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1])) : [1, 0],
  };
}

// The center of a round edge, from three points on it.
async function roundCenter(body, edge) {
  const { points } = await physcad.commands.run("inspect.edgePoints", { body, edge, count: 4 });
  const [p, q, r] = points.map((v) => v.point), a = minus(q, p), b = minus(r, p), n = cross(a, b);
  const v = cross(n, a).map((c, i) => c * dot(b, b) + cross(b, n)[i] * dot(a, a));
  return p.map((c, i) => c + v[i] / (2 * dot(n, n)));
}

// pointOn(straight): which point of an edge or sketch line to place on.
async function findTargets(picks, pointOn, direction) {
  // Faces picked along with points or edges only say which way is out.
  const places = picks.filter((p) => ["point", "vertex", "edge", "entity"].includes(p.type));
  const used = places.length ? places : picks.filter((p) => p.type === "face" || (p.type === "plane" && PLANES[p.plane]));
  if (!used.length) throw new Error(physcad.tx("Pick a face, an edge, a corner, a sketch line or point, or an origin plane to place it on"));
  const seen = {}, once = (id, args) => (seen[id + JSON.stringify(args)] ??= physcad.commands.run(id, args));
  const gone = () => new Error(physcad.tx("Something picked isn't in the model any more: pick it again"));
  const found = [];
  for (const p of used) {
    if (p.type === "plane") { found.push(fixedAt([0, 0, 0], ...PLANES[p.plane])); continue; }
    if (p.type === "vertex" && !p.body) { found.push(fixedAt(p.at, ...PLANES.XY)); continue; }
    if (p.type === "point" || p.type === "entity") {
      const s = await once("sketch.get", { sketch: p.sketch });
      const { at: [x, y], dir, length } = p.type === "entity" ? curvePlace(s.entities, p.id, pointOn)
        : { at: pointAt(s.entities, p.ref), dir: [1, 0] };
      const { origin, xDir, normal } = s.frame, yDir = cross(normal, xDir);
      const at = origin.map((o, i) => o + x * xDir[i] + y * yDir[i]);
      const along = xDir.map((v, i) => dir[0] * v + dir[1] * yDir[i]), id = p.type === "entity" ? p.id : null;
      const on = s.plane?.type === "face" && s.plane.face;
      const face = on && (await once("inspect.body", { body: on.body })).faces.find((f) => f.name === on.face);
      if (!face) { found.push({ ...fixedAt(at, along, normal), id, length }); continue; }
      // On a body's face: held to that face, so it follows the body.
      const d = minus(at, face.centroid), faceY = cross(face.normal, face.xDir);
      found.push({
        at, x: along, z: face.normal, id, length, b: { face: { body: on.body, face: on.face }, at: "face" },
        offset: [face.xDir, faceY, face.normal].map((axis) => Math.round(dot(d, axis) * 1e6) / 1e6),
        turn: p.type === "entity" ? Math.atan2(dot(along, faceY), dot(along, face.xDir)) * 180 / Math.PI : 0,
      });
      continue;
    }
    const body = await once("inspect.body", { body: p.body });
    if (p.type === "face") {
      const face = body.faces.find((f) => f.name === p.face);
      if (!face) throw gone();
      found.push({ at: face.centroid, x: face.surface === "plane" && face.xDir, z: face.normal, b: { face: { body: p.body, face: p.face }, at: "face" } });
      continue;
    }
    const ends = (e) => (e.endpoints ?? []).findIndex((q) => near(q, p.at));
    const touching = p.type === "edge" ? body.edges.filter((e) => e.key === p.edge) : body.edges.filter((e) => ends(e) >= 0);
    if (!touching.length) throw gone();
    const face = seat(body, touching.flatMap((e) => e.faces), picks);
    const edge = touching.find((e) => face && e.faces.includes(face.name)) ?? touching[0];
    const at = p.type === "vertex" ? ["start", "end"][ends(edge)]
      : pointOn(edge.curve === "line") !== "middle" && edge.endpoints ? pointOn(edge.curve === "line") : edge.curve === "circle" ? "center" : "mid";
    const place = at === "center" ? await roundCenter(p.body, edge.key) : at === "mid" ? edge.midpoint : edge.endpoints[at === "start" ? 0 : 1];
    const straight = edge.curve === "line";
    found.push({
      at: place, x: straight ? unit(minus(edge.endpoints[1], edge.endpoints[0])) : at === "center" && face?.xDir, z: face?.normal,
      length: p.type === "edge" && straight ? edge.length : undefined,
      id: p.type === "edge" ? edge.key : null,
      b: { ...(face ? { face: { body: p.body, face: face.name } } : {}), edge: { body: p.body, edge: edge.key }, at },
    });
  }
  // Two picks in one place (ends of two lines, say) get one extrusion, unless it's to lie along each.
  return found.filter((t, i) => found.findIndex((u) => (direction !== "flat" || u.id === t.id) && near(u.at, t.at)) === i);
}

// How the extrusion lies on what it's joined to: its axes there, as the joint's x, y and z (z: out).
const DIRECTIONS = {
  out: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] },
  in: { x: [1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] },
  flat: { x: [0, 0, 1], y: [1, 0, 0], z: [0, 1, 0] },
};

// Checks the choices of where to place, and works out each target and the params for it.
async function placements(params, { picks, edgePoint, direction = "out", turn = 0, matchLength = false }) {
  if (!DIRECTIONS[direction]) throw new Error(physcad.tx("The direction must be out, in or flat"));
  if (!Number.isFinite(turn)) throw new Error(physcad.tx("The turn must be an angle in degrees"));
  if (edgePoint !== undefined && !["start", "middle", "end"].includes(edgePoint)) throw new Error(physcad.tx("The point on an edge must be start, middle or end"));
  // Lying along something straight, the extrusion's start, middle or end is at the same point of that.
  const pointOn = (straight) => edgePoint ?? (direction === "flat" && straight ? params.along : "middle");
  return (await findTargets(picks, pointOn, direction)).map((target) => {
    if (!matchLength || !target.length) return { target, own: params };
    // Lying along what it matches, it runs from one end to the other.
    return { target, own: checked({ ...params, length: target.length, along: direction === "flat" ? pointOn(true) : params.along }) };
  });
}

// Where the extrusion's own origin and axes end up on a target; null: PhysCAD alone knows (curved faces).
function poseOn({ at, x, z }, direction, turn) {
  if (!x || !z) return null;
  const y = cross(z, x), a = turn * Math.PI / 180, axes = DIRECTIONS[direction];
  const on = { x: x.map((v, i) => v * Math.cos(a) + y[i] * Math.sin(a)), y: y.map((v, i) => v * Math.cos(a) - x[i] * Math.sin(a)), z };
  const axis = (k) => at.map((_, i) => axes.x[k] * on.x[i] + axes.y[k] * on.y[i] + axes.z[k] * on.z[i]);
  return { o: at, x: axis(0), y: axis(1), z: axis(2) };
}

async function place(params, args) {
  const { direction = "out", turn = 0 } = args, made = [], ids = [];
  try {
    for (const { target, own } of await placements(params, args)) {
      const { b, offset, turn: extra = 0 } = target;
      const id = await physcad.features.add("extrusion", b ? own : { ...own, poses: [poseOn(target, direction, turn)] });
      made.push(id);
      ids.push(id);
      const { error } = await physcad.features.get(id);
      if (error) throw new Error(error);
      await setMaterial(id, own);
      if (!b) continue;
      const joint = {
        type: "joint", kind: "rigid", name: "Extrusion joint", flip: true, b,
        alone: "a", // or the active component's other bodies would move along with it
        a: { at: "fixed", body: id, local: true, frame: { o: [0, 0, 0], ...DIRECTIONS[direction] } },
        ...(offset?.some(Boolean) ? { offset } : {}), ...(turn + extra ? { turn: turn + extra } : {}),
      };
      const { results } = await physcad.commands.run("edit.applyOps", { ops: [{ op: "addFeature", feature: joint }] });
      made.push(results[0].id);
      const { state, message } = (await physcad.model.document()).timeline.find((f) => f.id === results[0].id);
      if (state === "error") throw new Error(message);
    }
  } catch (e) {
    // Leave nothing half placed.
    for (const id of made.reverse()) await physcad.commands.run("timeline.delete", { id }).catch(() => {});
    throw e;
  }
  return ids;
}

// ---- The panel's preview: a draft feature, changed with previews that Undo doesn't see, and undone when
// it's no longer wanted. (PhysCAD can only preview changes to a feature that is in the document.)
const drafts = async () => (await physcad.features.list()).filter((f) => f.params.draft).map((f) => f.id);
const wholeDocument = async () => JSON.stringify(await physcad.commands.run("document.getJson", {}));
let tool = null; // PhysCAD's tool in use
physcad.events.on("toolChanged", (e) => { tool = e.tool; });
async function endDraft() {
  if (!(await drafts()).length) return;
  await physcad.features.endPreview();
  // Undo would put a tool in use down, or take back a step of it.
  if (tool) { for (const id of await drafts()) await physcad.commands.run("timeline.delete", { id }); return; }
  // Picking things is undone a step at a time too: go back past that, but not past a change to the model.
  const before = await wholeDocument();
  let steps = 0;
  while (steps < 200) {
    const { canUndo } = await physcad.commands.run("edit.undo", {}).catch(() => ({ canUndo: false }));
    steps++;
    if (!(await drafts()).length) return;
    if (!canUndo || (await wholeDocument()) !== before) break;
  }
  // Something else was done since, or it was left from before: put all that back, and delete it instead.
  while (steps--) await physcad.commands.run("edit.redo", {}).catch(() => {});
  for (const id of await drafts()) await physcad.commands.run("timeline.delete", { id });
}
let drafting = Promise.resolve(); // one at a time: the panel may close while one is being shown
physcad.commands.register({
  id: "extrusionPreview",
  title: "Aluminum Extrusion Preview",
  description: "Used by the panel: show what aluminumExtrusionGenerator would place on these picks, or the profile extrusionSketch would draw (frame, or sketch and points). With neither, take that away.",
  params: {
    type: "object",
    properties: {
      picks: { type: "array", items: { type: "object" } },
      frame: { type: "object", description: "A new sketch's axes, as sketchFrame gives them" },
      sketch: { type: "string" },
      points: { type: "array", items: { type: "object" } },
      hide: { type: "boolean", description: "Show nothing for now, without the undo that taking it away takes" },
    },
  },
  run: (args) => (drafting = drafting.catch(() => {}).then(() => showDraft(args))),
});
// The axes a new sketch gets on a face or construction plane: only PhysCAD knows, so one is made and undone.
// It's a command of its own because a change made after an undo in one command joins the person's last step.
physcad.commands.register({
  id: "sketchFrame",
  title: "Aluminum Extrusion Sketch Axes",
  description: "Used by the panel: a new sketch's origin, xDir and normal on a plane, or null.",
  params: { type: "object", properties: { plane: { description: "As for extrusionSketch" } } },
  run: ({ plane }) => (drafting = drafting.catch(() => {}).then(() => sketchFrame(plane))),
});
async function sketchFrame(plane) {
  if (PLANES[plane]) return { origin: [0, 0, 0], xDir: PLANES[plane][0], normal: PLANES[plane][1] };
  if (tool) return null;
  if (plane.face) {
    const { faces } = await physcad.commands.run("inspect.body", { body: plane.body });
    if (faces.find((f) => f.name === plane.face)?.surface !== "plane") return null;
  }
  const on = plane.face ? { type: "face", face: plane, upright: true } : { type: "plane", plane };
  const { results } = await physcad.commands.run("edit.applyOps", { ops: [{ op: "addFeature", feature: { type: "sketch", name: "Preview", plane: on } }] });
  try { return (await physcad.commands.run("sketch.get", { sketch: results[0].id })).frame ?? null; }
  finally { await physcad.commands.run("edit.undo", {}); }
}

// A sketch is shown as a thin plate of its profile, half on each side of the sketch's plane.
const PLATE = 0.2;
async function sketchPoses({ frame, sketch, points }) {
  let at = [[0, 0]];
  if (sketch) {
    const s = await physcad.commands.run("sketch.get", { sketch });
    frame = s.frame;
    at = pointsAt(s.entities, points);
  }
  if (!frame) return [];
  const { origin, xDir: x, normal: z } = frame, y = cross(z, x);
  return at.map(([u, v]) => ({ o: origin.map((c, i) => c + u * x[i] + v * y[i]), x, y, z, length: PLATE, along: "middle" }));
}
async function bodyPoses(params, args) {
  const { direction = "out", turn = 0 } = args;
  return (await placements(params, args)).map(({ target, own }) => {
    const pose = poseOn(target, direction, turn);
    return pose && { ...pose, length: own.length, along: own.along };
  });
}
async function showDraft(given) {
  const args = await withSection(given);
  if (args.hide) {
    const [id = null] = await drafts();
    if (id) await physcad.features.update(id, { ...checked(args), poses: [], draft: true }, { preview: true });
    return { id, missing: 0 };
  }
  const sketched = args.frame || args.sketch;
  if (!sketched && !args.picks?.length) { await endDraft(); return { id: null, missing: 0 }; }
  const params = checked(args), all = sketched ? await sketchPoses(args) : await bodyPoses(params, args);
  const poses = all.filter(Boolean).slice(0, 100);
  if (!poses.length) { await endDraft(); return { id: null, missing: all.length }; }
  const draft = { ...params, poses, draft: true };
  let [id] = await drafts();
  if (id) await physcad.features.update(id, draft, { preview: true });
  else id = await physcad.features.add("extrusion", draft);
  return { id, missing: all.length - poses.length };
}
physcad.events.on("panelClosed", () => physcad.commands.run("extrusionPreview", {}).catch(() => {}));

// Adds an extrusion at the origin along +Z, or one jointed to each thing picked (`picks`) or, given
// `id`, changes one. `preview` shows a change without keeping it.
physcad.commands.register({
  id: "aluminumExtrusionGenerator",
  title: "Aluminum Extrusion Generator",
  description: "Generate a T-slot or V-slot aluminum extrusion running along +Z, its reference point on the origin; or, with picks, one placed by that point on each thing picked, rigidly jointed if that is on a body. With section, it's a standard steel tube, pipe or PVC pipe, or a profile of your own, instead. They go in the active component. New extrusions are Aluminum 6061-T6; others get their section's material.",
  params: {
    type: "object",
    properties: {
      profile: { type: "string", enum: ["t", "v"], description: "Slot type: t for T-slot, v for V-slot (default t)" },
      series: { type: "string", enum: ["20", "30", "40"], description: "Cell size, mm (default 20)" },
      columns: { type: "integer", minimum: 1, maximum: 4, description: "Cells along X (default 1)" },
      rows: { type: "integer", minimum: 1, maximum: 4, description: "Cells along Y (default 1)" },
      section: { description: "Another profile instead of profile, series, columns, rows and bore: the id of one from frameProfiles, or a whole one as frameProfile gives it" },
      length: { type: "number", description: "Length, mm (default 100)" },
      bore: { type: "number", description: "Center bore diameter, mm; 0 for none (default: the series' own)" },
      reference: { type: "array", items: { type: "number" }, description: "The profile's point [x, y] that is placed, mm from its center (default [0, 0])" },
      along: { type: "string", enum: ["start", "middle", "end"], description: "Where along the length that point is (default start)" },
      picks: { type: "array", items: { type: "object" }, description: "Place on these, as selection.get gives them: faces, edges, corners (vertex), sketch lines, arcs and circles (entity), sketch points, origin planes. A face given with edges or corners says which way is out" },
      edgePoint: { type: "string", enum: ["start", "middle", "end"], description: "With edges or sketch lines in picks: which point of it the extrusion is placed on (default: with direction flat on a straight one, the same as along; otherwise the middle, or the center of a round one)" },
      direction: { type: "string", enum: ["out", "in", "flat"], description: "With picks: runs out of the face, into it, or flat along it, and along a picked edge or sketch line, with its +Y side out (default out)" },
      turn: { type: "number", description: "With picks: turn about the way out, degrees (default 0)" },
      matchLength: { type: "boolean", description: "With picks: on straight edges and sketch lines, use their own length instead of length; with direction flat it runs end to end (default false)" },
      id: { type: "string", description: "An extrusion feature to change, instead of adding one" },
      preview: { type: "boolean", description: "With id: show the change without keeping it" },
    },
    additionalProperties: false,
  },
  async run(given) {
    const args = await withSection(given), params = checked(args);
    if (args.id) {
      const { poses } = (await physcad.features.get(args.id)).params;
      if (poses) params.poses = poses; // it stays where it was placed
    }
    if (args.id && args.preview) {
      await physcad.features.update(args.id, params, { preview: true });
      return { id: args.id, ...params };
    }
    if (args.picks && !args.id) {
      await endDraft();
      const ids = await place(params, args);
      await physcad.storage.set("last", params);
      return { ids, ...params };
    }
    const id = args.id
      ? await physcad.features.update(args.id, params)
      : await physcad.features.add("extrusion", params);
    const { error } = await physcad.features.get(id);
    if (error) throw new Error(error);
    if (!args.id) await setMaterial(id, params);
    const { poses, ...last } = params;
    await physcad.storage.set("last", last);
    return { id, ...params };
  },
});

// An arc is kept as three points on it: its center is as far from each.
function arcCenter({ a, m, b }) {
  const [mx, my, bx, by] = [m[0] - a[0], m[1] - a[1], b[0] - a[0], b[1] - a[1]];
  const d = 2 * (mx * by - my * bx), mm = mx * mx + my * my, bb = bx * bx + by * by;
  return [a[0] + (by * mm - my * bb) / d, a[1] + (mx * bb - bx * mm) / d];
}

// A point ref of a sketch ({ e: entity id, p: "a" | "b" | "c" | "p" | "v0"... }) as [x, y].
function pointAt(entities, { e, p }) {
  if (e === "origin") return [0, 0];
  const entity = entities.find((x) => x.id === e);
  const at = entity?.[p] ?? (/^v\d+$/.test(p) ? entity?.via?.[Number(p.slice(1))] : null);
  if (!at && p === "c" && entity?.kind === "arc") return arcCenter(entity);
  if (!at) throw new Error(physcad.tx("A picked point isn't in the sketch any more: pick it again"));
  return at;
}

// Where the points picked in a sketch are, as [x, y]. Ends of different curves can share a place: one profile there is enough.
function pointsAt(entities, points) {
  const all = points.map((ref) => pointAt(entities, ref));
  return all.filter((t, i) => all.findIndex((u) => Math.hypot(t[0] - u[0], t[1] - u[1]) < 1e-6) === i);
}

// Draws the profile's outline and its channels' center points in a sketch, its reference point on the sketch's origin or on each of
// the points given. The panel works out the curves (with build.js, which this script can't load).
physcad.commands.register({
  id: "extrusionSketch",
  title: "Aluminum Extrusion Sketch",
  description: "Used by the panel: draw an extrusion profile's curves and channel centers in a new sketch (plane) or at points of an existing one (sketch, points).",
  params: {
    type: "object",
    properties: {
      curves: { type: "array", items: { type: "object" }, description: "{line:[a,b]}, {arc:[start,through,end]} or {circle:[x,y,r]}, mm" },
      channels: { type: "array", items: { type: "array", items: { type: "number" } }, description: "Sketch points to draw with the curves: the channels' centers [x, y], mm" },
      reference: { type: "array", items: { type: "number" }, description: "The profile's point [x, y] put on each target (default [0, 0])" },
      plane: { description: "New sketch: XY, XZ, YZ, a construction plane's id or {body, face}" },
      sketch: { type: "string", description: "Existing sketch's id, instead of plane" },
      points: { type: "array", items: { type: "object" }, description: "With sketch: point refs {e, p} to place at" },
    },
  },
  async run(given) {
    const args = await withSection(given), params = checked(args), { profile, series, columns, rows, section } = params;
    const { curves = [], channels = [], reference: [rx, ry] = [0, 0], plane = "XY", points = [] } = args;
    let id = args.sketch, targets = [[0, 0]];
    if (id) {
      if (!points.length) throw new Error(physcad.tx("Pick at least one point in the sketch"));
      const { entities } = await physcad.commands.run("sketch.get", { sketch: id });
      targets = pointsAt(entities, points);
    } else {
      ({ id } = await physcad.commands.run("sketch.create", { plane }));
      const name = `${section ? section.name : `${profile === "v" ? "V-slot" : "T-slot"} ${columns * series}x${rows * series}`} sketch`;
      await physcad.commands.run("feature.rename", { id, name });
    }
    if (curves.length) {
      const entities = targets.flatMap(([x, y]) => {
        const move = (p) => [p[0] + x - rx, p[1] + y - ry];
        return curves.map((c) => c.line ? { kind: "line", a: move(c.line[0]), b: move(c.line[1]) }
          : c.arc ? { kind: "arc", a: move(c.arc[0]), m: move(c.arc[1]), b: move(c.arc[2]) }
          : { kind: "circle", c: move(c.circle), r: c.circle[2] });
      });
      // Not where there's a point already: one picked, or a channel of the profile next to it.
      const taken = args.sketch ? [...targets] : [];
      for (const [x, y] of targets) for (const c of channels) {
        const p = [c[0] + x - rx, c[1] + y - ry];
        if (taken.some((t) => Math.hypot(t[0] - p[0], t[1] - p[1]) < 1e-6)) continue;
        taken.push(p);
        entities.push({ kind: "point", p });
      }
      await physcad.commands.run("edit.applyOps", { ops: [{ op: "addSketchEntities", sketch: id, entities }] });
    }
    await physcad.storage.set("last", params);
    return { sketch: id, profiles: curves.length ? targets.length : 0 };
  },
});

// A command for the toolbar button: opens the panel.
physcad.commands.register({ id: "open", title: "Aluminum Extrusion Generator", description: "Open the Aluminum Extrusion Generator panel.", run: () => physcad.ui.openPanel("panel") });
physcad.ui.addToolbarButton({ command: "open", tip: physcad.tx("Aluminum Extrusion Generator") });
