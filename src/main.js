// Frames: the plugin's main script. It runs in its own sandbox (a Worker: no
// page, no internet), talking to PhysCAD through the global `physcad` (see ./physcad-plugin.d.ts).
// The geometry itself is in build.js.
/// <reference path="../physcad-plugin.d.ts" />

// Per series: the default centre bore (the maker's own, or the tap drill for M5 / M8), the largest that leaves a sound core, and the radius of
// the outer corners, as in build.js. 10in and 15in are the fractional 10 and 15 series, with their cell's size in inches; the others' name is their size in mm.
const SERIES = {
  10: { bore: 2.5, maxBore: 3, radius: 0.25 }, 15: { bore: 2.55, maxBore: 3.8, radius: 0.25 }, 20: { bore: 4.2, maxBore: 6, radius: 1.5 }, 25: { bore: 5, maxBore: 7, radius: 1.3 },
  30: { bore: 6.8, maxBore: 10, radius: 2 }, 40: { bore: 6.8, maxBore: 13, radius: 2.5 }, 45: { bore: 10, maxBore: 15, radius: 3 },
  "10in": { inches: 1, bore: 5.207, maxBore: 7, radius: 2.108 }, "15in": { inches: 1.5, bore: 6.655, maxBore: 10.5, radius: 3.175 },
};
// A C-beam has cBeam instead of rows: it's 2 cells high.
const cellCounts = ({ columns, rows, cBeam }) => [columns, cBeam ? 2 : rows];
const cellSize = (series) => (SERIES[series].inches ? SERIES[series].inches * 25.4 : Number(series));
const extrusionSize = (own) => cellCounts(own).map((n) => n * cellSize(own.series));
/** Its size as names have it: 40x20, or 2x1 in. */
const sizeName = (own) => { const { inches } = SERIES[own.series]; return inches ? `${cellCounts(own).map((n) => n * inches).join("x")} in` : extrusionSize(own).join("x"); };

// ---- Profiles other than the extrusions above: a feature keeps the whole profile as its `section`, so it
// rebuilds the same on any computer, whatever that has in its lists. A section is plain data, mm:
//   format    1
//   id        a stable id, unique among all profiles: "aisc-pipe:2:Std". One read out of a sketch has the sketch's: "sketch:f26"
//   name      what it's called: "Pipe 2 Std". The body is named after it
//   group     where the panel lists it, up to 3 levels: [standard, type, size]. An open shape has no size there: its name says it
//   loops     closed loops of curves ({ line }, { arc: [start, through, end] } or { circle }), each curve
//             starting where the one before ends: the outline first, then any holes in it
//   points    optional, more reference points: [{ at: [x, y], label }]
//   guides    optional, curves that are only shown with it, a sketch's construction geometry: as in loops, or { through: points }
//   material  optional, material.list's id for new bodies; without it they're given none
// and those from 80/20's catalog, further down, also have:
//   shell     the outline without its slots and grooves: what other frames are cut to fit round
//   slots     the middle of each slot's opening: [[x, y]]
//   part      { number, black, about }: its part number, what is added to that for a black one, and what sets it apart in words
const SECTION_FORMAT = 1;

function checkedSection(section) {
  const bad = (why) => new Error(physcad.tx("The profile can't be used: {0}", why));
  const point = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  const meets = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3;
  if (!section || typeof section !== "object") throw bad(physcad.tx("it isn't a profile"));
  if (section.format !== SECTION_FORMAT) throw bad(physcad.tx("it's in a format this version doesn't know"));
  const { id, name, group = [], loops, points = [], guides = [], material, shell, slots, part } = section;
  const text = (t) => typeof t === "string" && t.length > 0 && t.length <= 200;
  if (!text(id) || !text(name) || !Array.isArray(group) || group.length > 3 || !group.every(text)) throw bad(physcad.tx("its id, name or group is missing or wrong"));
  if (material !== undefined && !text(material)) throw bad(physcad.tx("its material must be a material's id"));
  if (!Array.isArray(points) || !points.every((p) => point(p?.at) && text(p.label))) throw bad(physcad.tx("its reference points are wrong"));
  if (!Array.isArray(loops) || !loops.length) throw bad(physcad.tx("it has no outline"));
  if (slots !== undefined && !(Array.isArray(slots) && slots.every(point))) throw bad(physcad.tx("its slots are wrong"));
  if (part !== undefined && !(text(part?.number) && text(part.about) && (part.black === undefined || text(part.black)))) throw bad(physcad.tx("its part number is wrong"));
  for (const loop of [...loops, ...(shell === undefined ? [] : [shell])]) {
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
  const guide = ({ line, arc, circle, through } = {}) => (circle ? circle.length === 3 && circle.every(Number.isFinite)
    : [[line, 2], [arc, 3], [through, through?.length]].some(([p, n]) => Array.isArray(p) && p.length > 1 && p.length === n && p.every(point)));
  if (!Array.isArray(guides) || !guides.every((g) => guide(g ?? undefined))) throw bad(physcad.tx("one of its construction curves is wrong"));
  const checkedOne = { format: SECTION_FORMAT, id, name, group, loops, ...(points.length ? { points } : {}), ...(guides.length ? { guides } : {}), ...(material ? { material } : {}), ...(shell ? { shell } : {}), ...(slots ? { slots } : {}), ...(part ? { part } : {}) };
  // A feature's settings can be 64 KB in all.
  if (JSON.stringify(checkedOne).length > 48000) throw bad(physcad.tx("it has too many curves"));
  return checkedOne;
}

// A box that holds all of it: its curves' ends, the whole of any circle an arc is part of, and its points.
function sectionBox({ loops, guides = [], points = [] }) {
  const pts = [...loops.flat(), ...guides].flatMap((c) => {
    if (c.line ?? c.through) return c.line ?? c.through;
    const [a, m, b] = c.arc ?? [], [x, y] = c.circle ?? arcCenter({ a, m, b }), r = c.circle?.[2] ?? Math.hypot(a[0] - x, a[1] - y);
    return Number.isFinite(r) ? [[x - r, y - r], [x + r, y + r]] : c.arc;
  });
  pts.push(...points.map((p) => p.at));
  return [0, 1].map((k) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))]);
}

// ---- The standard profiles, from src/profiles.json. Its families each have their sizes with the walls those come
// in, in the family's unit: "1-1/2 x 1" is width x height or, for round ones, a diameter, unless `od` gives that.
// corner: the outside corner radius in wall thicknesses, as [up to this wall, radius], the first that fits.
// Those with a `shape` are open: I, C (its web to the left), T (its flange on top) or L (its long leg up, on the left). Their sizes are names, each with
// its depth, flange width, web, flange and k, the distance from a flange's outer face to where the web's straight part starts; an L's are its short leg,
// long leg, thickness and k. slope: 6 for flanges whose inner faces slope 1 in 6, which are as thick as given halfway out. A size can have its own, last.
// The sharp toes are a simplification: those of rolled steel are rounded a little, by radii that aren't published.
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

/** The outline of an open shape, as corners (see curvesOf), centered on the box around it. */
function openShape(shape, [depth, width, web, flange, k], slope) {
  const y = depth / 2, x = width / 2;
  if (shape === "L") {
    const [short, long, t, toWeb] = [depth, width, web, flange], [a, b] = [short / 2, long / 2];
    return [[-a, -b], [a, -b], [a, t - b], [t - a, t - b, toWeb - t], [t - a, b], [-a, b]];
  }
  // How thick a flange is at the web and at its toe, and the fillet that meets the web at k.
  const rise = slope ? 1 / slope : 0, out = shape === "C" ? width - web : (width - web) / 2, root = flange + rise * out / 2, toe = flange - rise * out / 2;
  const r = (k - root) * Math.tan((Math.PI / 2 + Math.atan(rise)) / 2);
  const w = shape === "C" ? web - x : web / 2; // the web's right face
  const right = [[x, -y], [x, toe - y], [w, root - y, r], [w, y - root, r], [x, y - toe], [x, y]];
  if (shape === "C") return [[-x, -y], ...right, [-x, y]];
  const opposite = (corners) => corners.map(([a, b, radius]) => [-a, b, radius]).reverse();
  if (shape === "I") return [...right, ...opposite(right)];
  const half = [[w, -y], ...right.slice(3)];
  return [...half, ...opposite(half)];
}

let standards = null; // a promise of every standard profile, as { id, name, group, section() }
const standardProfiles = () => (standards ??= readStandards().catch((e) => { standards = null; throw e; }));
async function readStandards() {
  const { families } = JSON.parse(new TextDecoder().decode(await physcad.plugin.file("src/profiles.json")));
  return families.flatMap(({ id: family, standard, type, unit, material, name: pattern, corner, shape, slope, sizes }) => {
    const mm = (v) => Math.round(v * MM[unit] * 1e6) / 1e6;
    if (shape) return Object.entries(sizes).map(([name, size]) => {
      const about = { id: `${family}:${name}`, name, group: [standard, type] }, own = shape === "L" ? 4 : 5;
      const section = () => ({ format: SECTION_FORMAT, ...about, material, loops: [curvesOf(openShape(shape, size.slice(0, own).map(mm), size[own] ?? slope))] });
      return { ...about, section };
    });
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

// ---- 80/20's T-slot profiles, from src/extrusions.json, which tasks/extrusions.mjs writes. Each is one part number, with what it can be chosen by:
//   category  Fractional or Metric
//   size      width x height, in or mm: "1.5x3"
//   weight    standard, lite or ultra lite
//   surface   grooved or smooth; only for fractional ones
//   open      how many faces have slots, and for 2 whether they're adjacent or opposite: "2 adjacent"
//   corner    quarter round or 45° cut, if a corner isn't square
//   black     what the number of a black one ends in
//   mass      in the catalog, lb/in or kg/m
//   loops, shell, slots   as a section has them, but each loop as its corners: [x, y], [x, y, the radius it's rounded to] or, where an arc starts,
//             [x, y, 0, a point it goes through]. A single corner is a circle
const CATALOG = "8020:";
const fromCatalog = (section) => !!section?.id.startsWith(CATALOG);
let catalog = null; // a promise of it
const extrusionProfiles = () => (catalog ??= physcad.plugin.file("src/extrusions.json").then((file) => JSON.parse(new TextDecoder().decode(file)).profiles).catch((e) => { catalog = null; throw e; }));

/** A loop given as its corners, as curves. */
function curvesOf(corners) {
  if (corners.length === 1) return [{ circle: corners[0] }];
  const at = (i) => corners[(i + corners.length) % corners.length], curves = [];
  // Where each corner's rounding starts and ends, and its middle.
  const ends = corners.map(([x, y, r], i) => {
    const p = [x, y];
    if (!r) return { from: p, to: p };
    const [u, v] = [at(i - 1), at(i + 1)].map((q) => { const d = [q[0] - x, q[1] - y], l = Math.hypot(...d); return d.map((c) => c / l); });
    const half = Math.acos(u[0] * v[0] + u[1] * v[1]) / 2, w = [u[0] + v[0], u[1] + v[1]], l = Math.hypot(...w);
    const along = (dir, by) => [x + dir[0] * by, y + dir[1] * by], flat = r / Math.tan(half);
    return { from: along(u, flat), middle: along(w, (r / Math.sin(half) - r) / l), to: along(v, flat) };
  });
  ends.forEach(({ from, middle, to }, i) => {
    const next = ends[(i + 1) % ends.length].from, through = corners[i][3];
    if (middle) curves.push({ arc: [from, middle, to] });
    if (through) curves.push({ arc: [to, through, next] });
    else if (Math.hypot(to[0] - next[0], to[1] - next[1]) > 1e-6) curves.push({ line: [to, next] });
  });
  return curves;
}
function catalogSection({ id, category, size, weight, surface, open, corner, black, loops, shell, slots }) {
  const about = [`${size}${category === "Fractional" ? " in" : ""}`, ...(weight === "standard" ? [] : [weight]), ...(surface ? [surface] : []), ...(corner ? [corner] : []), ...(open === "4" ? [] : [`${open} open`])];
  return {
    format: SECTION_FORMAT, id: CATALOG + id, name: `T-slot extrusion ${about[0]}`, group: ["Aluminum extrusion"],
    loops: loops.map(curvesOf), shell: curvesOf(shell), slots, part: { number: id, ...(black ? { black: `${id}-${black}` } : {}), about: about.join(", ") },
  };
}

async function profileById(id) {
  if (id.startsWith(CATALOG)) {
    const own = (await extrusionProfiles()).find((p) => CATALOG + p.id === id);
    if (own) return catalogSection(own);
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
  description: "List the standard profiles (structural shapes, tube and pipe) as { id, name, group: [standard, type, size] }; structural shapes have no size there, their name says it: W8x31. Give group to list only part of them: the standards are AISC, ANSI / ASTM, ISO / EN and AS/NZS, and all of them together are over 2300 profiles. AISC's types are C-shape, HP-shape, L-angle, M-shape, MC-shape, MT-shape, Pipe, Rectangular, Round, S-shape, Square, ST-shape, W-shape and WT-shape.",
  params: { type: "object", properties: { group: { type: "array", items: { type: "string" }, description: "Only those in this group, such as [\"AISC\", \"Pipe\"]" } } },
  run: async ({ group = [] }) => (await standardProfiles()).filter((p) => group.every((g, i) => p.group[i] === g)).map(({ id, name, group: g }) => ({ id, name, group: g })),
});
physcad.commands.register({
  id: "extrusionProfiles",
  title: "T-slot Extrusion Profiles",
  description: "List 80/20's T-slot profiles as { id, category, size, weight, surface, open, corner, number }: open is how many faces have slots. Give any of those to list only the ones that have it. aluminumExtrusionGenerator's section takes the id.",
  params: { type: "object", properties: {
    category: { type: "string", enum: ["Fractional", "Metric"] }, size: { type: "string", description: "Width x height, in or mm: \"1.5x3\", \"40x80\"" }, weight: { type: "string", enum: ["standard", "lite", "ultra lite"] },
    surface: { type: "string", enum: ["grooved", "smooth"], description: "Fractional ones only" }, open: { type: "string", enum: ["1", "2 adjacent", "2 opposite", "3", "4"] }, corner: { type: "string", enum: ["quarter round", "45° cut"] },
  } },
  run: async (wanted) => (await extrusionProfiles()).filter((p) => Object.entries(wanted).every(([k, v]) => p[k] === v))
    .map(({ id, category, size, weight, surface, open, corner }) => ({ id: CATALOG + id, category, size, weight, ...(surface ? { surface } : {}), open, ...(corner ? { corner } : {}), number: id })),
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

// New bodies are given this material (material.list's id for Aluminum 6061-T6) unless they have an alloy, or their section's own if it has
// one. Not when one is edited: it may have been given another since. But an alloy, or the material a profile from a sketch has, is chosen
// with it, so that is given whenever it's a new choice.
const MATERIAL = "aluminum-6061";

// ---- What an extrusion is made of and its finish: settings of its own, beside its profile. Those made before there were any have none.
// The alloys that PhysCAD doesn't have are added to the document, as its own materials: density in g/cm3, strengths in MPa, stiffness in GPa,
// conductivity in W/(m K), expansion in um/(m K).
const METAL = { category: "Metal", density: 2.7, poissonRatio: 0.33, thermalExpansion: 23.4, color: "#c8cbcf", roughness: 0.4 };
const ALLOYS = {
  "6005A-T61": { id: "custom-frames-6005a-t61", name: "Aluminum 6005A-T61", ...METAL, yieldStrength: 240, tensileStrength: 260, youngsModulus: 69.5, thermalConductivity: 188 },
  "6063-T5": { id: "custom-frames-6063-t5", name: "Aluminum 6063-T5", ...METAL, yieldStrength: 145, tensileStrength: 186, youngsModulus: 68.9, thermalConductivity: 209 },
  "6063-T6": { id: "custom-frames-6063-t6", name: "Aluminum 6063-T6", ...METAL, yieldStrength: 214, tensileStrength: 241, youngsModulus: 68.9, thermalConductivity: 200 },
  "6061-T6": { id: MATERIAL },
  FRP: { id: "custom-frames-frp", name: "FRP (fiber reinforced polyurethane)", category: "Composite", density: 1.97, color: "#1d1e20", roughness: 0.6 },
};
const COLORS = { silver: "#c8cbcf", black: "#1d1e20", blue: "#2455a4" };
// Each as PhysCAD's appearance.edit has it. Brushed and polished ones are to look like stainless steel.
const FINISHES = {
  anodized: { finish: "anodized", roughness: 0.4 }, "powder coat": { finish: "powder", roughness: 0.6 },
  brushed: { finish: "brushed", roughness: 0.35, color: "#c4c6c8" }, polished: { finish: null, roughness: 0.08, color: "#d3d5d7" },
};
const isFrp = (section) => fromCatalog(section) && section.part?.number.startsWith("1515FRP");
/** { alloy, finish, color } as an extrusion keeps them: only those given, but one from the catalog always has them. */
function checkedLook(args) {
  const { section } = args, own = fromCatalog(section);
  if (isFrp(section)) return { alloy: "FRP" }; // it only comes as it is
  const { alloy = own ? "6005A-T61" : undefined, finish = own ? "anodized" : undefined } = args;
  if (alloy !== undefined && (!Object.hasOwn(ALLOYS, alloy) || alloy === "FRP")) throw new Error(physcad.tx("The alloy must be one of {0}; FRP is only for 1515FRP-Black", Object.keys(ALLOYS).filter((a) => a !== "FRP").join(", ")));
  if (finish !== undefined && !Object.hasOwn(FINISHES, finish)) throw new Error(physcad.tx("The finish must be one of {0}", Object.keys(FINISHES).join(", ")));
  const colored = finish === "anodized" || finish === "powder coat", { color = finish === "anodized" ? "silver" : undefined } = args;
  if (colored && !(/^#[0-9a-f]{6}$/i.test(color) || (finish === "anodized" && Object.hasOwn(COLORS, color)))) {
    throw new Error(finish === "anodized" ? physcad.tx("The color must be silver, black, blue or a color code such as #2f6fde") : physcad.tx("A powder coat needs a color code such as #2f6fde"));
  }
  return { ...(alloy ? { alloy } : {}), ...(finish ? { finish } : {}), ...(colored ? { color: color.toLowerCase() } : {}) };
}

function checked(args) {
  if (args.section) {
    const section = checkedSection(args.section);
    // The profile's own origin and points may be off it.
    const box = sectionBox(section).map(([min, max]) => [Math.min(min, 0), Math.max(max, 0)]);
    return { section, ...(fromCatalog(section) ? checkedLook({ ...args, section }) : {}), ...checkedPlace(args, box) };
  }
  const { profile = "t" } = args;
  if (profile !== "t" && profile !== "v") throw new Error(physcad.tx("The profile must be t (T-slot) or v (V-slot)"));
  const series = String(args.series ?? 20), s = SERIES[series];
  if (!s) throw new Error(physcad.tx("The series must be 10, 15, 20, 25, 30, 40 or 45, or 10in or 15in"));
  const cBeam = args.cBeam ?? false;
  if (typeof cBeam !== "boolean") throw new Error(physcad.tx("cBeam must be true or false"));
  if (s.inches && (profile === "v" || cBeam)) throw new Error(physcad.tx("The fractional series are T-slot only, and have no C-beam"));
  if (cBeam && args.rows != null) throw new Error(physcad.tx("A C-beam can't have rows: leave them out"));
  const { columns = cBeam ? 4 : 1, rows = 1, bore = s.bore } = args;
  for (const n of [columns, rows]) {
    if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error(physcad.tx("Columns and rows must be whole numbers from 1 to 4"));
  }
  if (cBeam && columns < 3) throw new Error(physcad.tx("A C-beam needs 3 or 4 columns"));
  if (!(bore >= 0 && bore <= s.maxBore)) throw new Error(physcad.tx("The bore must be from 0 to {0} mm for this series", s.maxBore));
  // Only what it has: those made before there were C-beams have no cBeam.
  const size = { series, columns, ...(cBeam ? { cBeam } : { rows }) };
  const box = extrusionSize(size).map((v) => [-v / 2, v / 2]);
  return { profile, ...size, bore, ...checkedLook(args), ...checkedPlace(args, box) };
}

async function setMaterial(body, { section, alloy }) {
  if (!section || alloy) return physcad.commands.run("material.set", { bodies: [body], material: alloy ? await alloyId(alloy) : MATERIAL });
  // A profile from elsewhere may name a material this PhysCAD doesn't have: that's no reason not to make the body.
  const { material } = section;
  if (material) await physcad.commands.run("material.set", { bodies: [body], material })
    .catch(() => physcad.ui.toast(physcad.tx("The material {0} wasn't found, so none was set", material), "warning"));
}
const fromSketch = (section) => !!section?.id.startsWith("sketch:");
const newMaterial = ({ section, alloy }, old) => (alloy ? alloy !== old.alloy : fromSketch(section) && !(fromSketch(old.section) && old.section.material === section.material));
/** An alloy's id in this document, which gets it if it doesn't have it. */
async function alloyId(alloy) {
  const { id, ...own } = ALLOYS[alloy], { materials } = await physcad.commands.run("material.list", {});
  if (materials.some((m) => m.id === id)) return id;
  const { machining } = materials.find((m) => m.id === MATERIAL) ?? {}; // the aluminum ones are cut alike
  await physcad.commands.run("material.add", { id, ...own, ...(own.category === "Metal" && machining ? { machining } : {}) });
  return id;
}

/** An extrusion's part number and description, or null if it has none. V-slot and MakerBeam ones have no maker's numbers, so theirs say what they are. */
function partOf(own) {
  const { section, alloy, finish, color } = own, black = finish === "anodized" && color === "black";
  const coated = !finish ? [] : [color ? `${color} ${finish}` : finish];
  if (section) {
    if (!section.part) return null;
    const { number, about } = section.part;
    return { number: (black && section.part.black) || number, description: [`80/20 T-slot extrusion ${about}`, alloy, ...coated].join(", ") };
  }
  const { profile, series, cBeam, columns, rows } = own, maker = { 10: "MakerBeam", 15: "MakerBeam XL" }[series], one = !cBeam && columns === 1 && rows === 1;
  if (profile !== "v" && !(maker && one)) return null;
  const [w, h] = extrusionSize(own).sort((a, b) => a - b), kind = profile !== "v" ? maker : cBeam ? "C-beam" : "V-slot";
  const code = [kind.toUpperCase().replaceAll(" ", "-"), `${w}${h}`, ...(!color || color === "silver" ? [] : [color.replace("#", "").toUpperCase()])].join("-");
  return { number: code, description: [`${kind} extrusion ${w}x${h}`, ...(alloy ? [alloy] : []), ...coated].join(", ") };
}
/** Gives extrusions their material, finish and part number: new ones (without old) all of it, others only what has changed. */
async function dress(bodies, own, old) {
  const run = physcad.commands.run, same = (a, b) => JSON.stringify(a) === JSON.stringify(b), lookOf = (p) => (p?.finish ? [p.finish, p.color ?? null] : null);
  // It's made and in place by now: that PhysCAD won't do one of these is no reason to undo it.
  const optional = (what, work) => work().catch((e) => physcad.ui.toast(physcad.tx("{0} couldn't be set: {1}", what, e.message), "warning"));
  const look = lookOf(own), was = lookOf(old), remade = !old || newMaterial(own, old), part = partOf(own);
  // An appearance is of one material, and all that share it change with it. So they leave the one they have first.
  if (was && (remade || !same(look, was))) await optional(physcad.tx("The finish"), () => run("appearance.use", { bodies, appearance: null }));
  if (remade) for (const body of bodies) await setMaterial(body, own);
  if (look && (remade || !same(look, was))) await optional(physcad.tx("The finish"), async () => {
    const [finish, color] = look, name = [...(color ? [color] : []), finish].join(" "), title = name[0].toUpperCase() + name.slice(1);
    const { appearances = [] } = await run("appearance.list", {}), material = ALLOYS[own.alloy]?.id ?? MATERIAL, wanted = { color: COLORS[color] ?? color, ...FINISHES[finish] };
    const have = appearances.find((a) => a.name === title && a.material === material && a.color === wanted.color && (a.finish ?? null) === wanted.finish);
    await (have ? run("appearance.use", { bodies, appearance: have.id }) : run("appearance.edit", { bodies, ...wanted, name: title }));
  });
  if (!same(part, old ? partOf(old) : null)) await optional(physcad.tx("The part number"), () => run("part.set", { bodies, number: part?.number ?? null, description: part?.description ?? null }));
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

// pointOn(straight, orient): which point of an edge or sketch line to place on. orientOf(pick): how the extrusion on it
// lies, { direction, turn, revolve, along, reference }, which its target gets as `orient`.
async function findTargets(picks, pointOn, orientOf) {
  // Faces picked along with points or edges only say which way is out.
  const places = picks.filter((p) => ["point", "vertex", "edge", "entity"].includes(p.type));
  const used = places.length ? places : picks.filter((p) => p.type === "face" || (p.type === "plane" && PLANES[p.plane]));
  if (!used.length) throw new Error(physcad.tx("Pick a face, an edge, a corner, a sketch line or point, or an origin plane to place it on"));
  const seen = {}, once = (id, args) => (seen[id + JSON.stringify(args)] ??= physcad.commands.run(id, args));
  const gone = () => new Error(physcad.tx("Something picked isn't in the model any more: pick it again"));
  const found = [];
  for (const p of used) {
    const orient = orientOf(p), add = (target) => found.push({ ...target, orient, pick: p });
    if (p.type === "plane") { add(fixedAt([0, 0, 0], ...PLANES[p.plane])); continue; }
    if (p.type === "vertex" && !p.body) { add(fixedAt(p.at, ...PLANES.XY)); continue; }
    if (p.type === "point" || p.type === "entity") {
      const s = await once("sketch.get", { sketch: p.sketch });
      const { at: [x, y], dir, length } = p.type === "entity" ? curvePlace(s.entities, p.id, (straight) => pointOn(straight, orient))
        : { at: pointAt(s.entities, p.ref), dir: [1, 0] };
      const { origin, xDir, normal } = s.frame, yDir = cross(normal, xDir);
      const at = origin.map((o, i) => o + x * xDir[i] + y * yDir[i]);
      const along = xDir.map((v, i) => dir[0] * v + dir[1] * yDir[i]), id = p.type === "entity" ? p.id : null;
      const on = s.plane?.type === "face" && s.plane.face;
      const face = on && (await once("inspect.body", { body: on.body })).faces.find((f) => f.name === on.face);
      if (!face) { add({ ...fixedAt(at, along, normal), id, length }); continue; }
      // On a body's face: held to that face, so it follows the body.
      const d = minus(at, face.centroid), faceY = cross(face.normal, face.xDir);
      add({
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
      add({ at: face.centroid, x: face.surface === "plane" && face.xDir, z: face.normal, b: { face: { body: p.body, face: p.face }, at: "face" } });
      continue;
    }
    const ends = (e) => (e.endpoints ?? []).findIndex((q) => near(q, p.at));
    const touching = p.type === "edge" ? body.edges.filter((e) => e.key === p.edge) : body.edges.filter((e) => ends(e) >= 0);
    if (!touching.length) throw gone();
    const face = seat(body, touching.flatMap((e) => e.faces), picks);
    const edge = touching.find((e) => face && e.faces.includes(face.name)) ?? touching[0];
    const at = p.type === "vertex" ? ["start", "end"][ends(edge)]
      : pointOn(edge.curve === "line", orient) !== "middle" && edge.endpoints ? pointOn(edge.curve === "line", orient) : edge.curve === "circle" ? "center" : "mid";
    const place = at === "center" ? await roundCenter(p.body, edge.key) : at === "mid" ? edge.midpoint : edge.endpoints[at === "start" ? 0 : 1];
    const straight = edge.curve === "line";
    add({
      at: place, x: straight ? unit(minus(edge.endpoints[1], edge.endpoints[0])) : at === "center" && face?.xDir, z: face?.normal,
      length: p.type === "edge" && straight ? edge.length : undefined,
      id: p.type === "edge" ? edge.key : null,
      b: { ...(face ? { face: { body: p.body, face: face.name } } : {}), edge: { body: p.body, edge: edge.key }, at },
    });
  }
  // Two picks in one place (ends of two lines, say) get one extrusion, unless it's to lie along each.
  const flat = (t) => t.orient.direction === "flat";
  return found.filter((t, i) => found.findIndex((u) => (u.id === t.id || (!flat(u) && !flat(t))) && near(u.at, t.at)) === i);
}

// How the extrusion lies on what it's joined to: its axes there, as the joint's x, y and z (z: out).
const DIRECTIONS = {
  out: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] },
  in: { x: [1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] },
  flat: { x: [0, 0, 1], y: [1, 0, 0], z: [0, 1, 0] },
};
/** Those axes with the extrusion revolved about its own length, its z. Going in, that counts about the way out, as turn does. */
function axesOf({ direction, revolve }) {
  const { x, y, z } = DIRECTIONS[direction], a = (direction === "in" ? -revolve : revolve) * Math.PI / 180;
  const seen = ([u, v, w]) => [u * Math.cos(a) + v * Math.sin(a), v * Math.cos(a) - u * Math.sin(a), w]; // from the revolved extrusion
  return revolve ? { x: seen(x), y: seen(y), z: seen(z) } : DIRECTIONS[direction];
}

// Checks the choices of where to place, and works out each target and the params for it.
async function placements(params, { picks, edgePoint, direction = "out", turn = 0, revolve = 0, matchLength = false }) {
  const orientOf = ({ orient }) => {
    const all = { direction, turn, revolve, along: params.along, ...orient, reference: params.reference }; // all go by the same point of the profile
    if (!Object.hasOwn(DIRECTIONS, all.direction)) throw new Error(physcad.tx("The direction must be out, in or flat"));
    if (!Number.isFinite(all.turn)) throw new Error(physcad.tx("The turn must be an angle in degrees"));
    if (!Number.isFinite(all.revolve)) throw new Error(physcad.tx("The revolve must be an angle in degrees"));
    return all;
  };
  if (edgePoint !== undefined && !["start", "middle", "end"].includes(edgePoint)) throw new Error(physcad.tx("The point on an edge must be start, middle or end"));
  // Lying along something straight, the extrusion's start, middle or end is at the same point of that.
  const pointOn = (straight, { direction, along }) => edgePoint ?? (direction === "flat" && straight ? along : "middle");
  return (await findTargets(picks, pointOn, orientOf)).map((target) => {
    const { orient, pick: { orient: _, ...pick } } = target, { reference } = orient;
    // Lying along what it matches, it runs from one end to the other.
    const matched = matchLength && target.length, along = matched && orient.direction === "flat" ? pointOn(true, orient) : orient.along;
    // What it was placed on is kept with it, so that can be changed later. A face beside an edge or corner says which way is out.
    const beside = ["edge", "vertex"].includes(pick.type) ? picks.filter((p) => p.type === "face" && p.body === pick.body).map(({ orient: _, ...p }) => p) : [];
    const placed = { picks: [pick, ...beside], direction: orient.direction, turn: orient.turn, ...(orient.revolve ? { revolve: orient.revolve } : {}), ...(matchLength ? { matchLength } : {}), ...(edgePoint ? { edgePoint } : {}) };
    // Where that puts its joint, to tell what is changed in the joint by hand from it: see followed().
    if (target.offset) placed.joint = { offset: target.offset, turn: orient.turn + target.turn };
    return { target, own: { ...checked({ ...params, reference, along, length: matched || params.length }), placed } };
  });
}

// Where the extrusion's own origin and axes end up on a target; null: PhysCAD alone knows (curved faces).
function poseOn({ at, x, z, orient }) {
  if (!x || !z) return null;
  const y = cross(z, x), a = orient.turn * Math.PI / 180, axes = axesOf(orient);
  const on = { x: x.map((v, i) => v * Math.cos(a) + y[i] * Math.sin(a)), y: y.map((v, i) => v * Math.cos(a) - x[i] * Math.sin(a)), z };
  const axis = (k) => at.map((_, i) => axes.x[k] * on.x[i] + axes.y[k] * on.y[i] + axes.z[k] * on.z[i]);
  return { o: at, x: axis(0), y: axis(1), z: axis(2) };
}

// The joint that holds an extrusion on a target. For a new one it goes at the end of the timeline.
const jointOn = (id, { b, offset, turn: extra = 0, orient }) => ({
  type: "joint", kind: "rigid", name: "Extrusion joint", flip: true, b,
  alone: "a", // or the active component's other bodies would move along with it
  a: { at: "fixed", body: id, local: true, frame: { o: [0, 0, 0], ...axesOf(orient) } },
  ...(offset?.some(Boolean) ? { offset } : {}), ...(orient.turn + extra ? { turn: orient.turn + extra } : {}),
});
/** The offset and turn of a frame's joint once it follows what it's on (target): moved by as much as that moved, so what was set by hand stays.
 * was: where the plugin put the joint before (placed.joint). On a face or an edge itself that is no offset at all. */
function followed(joint, target, was) {
  const { offset: at = [0, 0, 0], turn: to = 0 } = jointOn(null, target), { offset = [0, 0, 0], turn = 0 } = joint;
  // On a sketch, frames of version 1.0 don't have it. Its lines are in the face, so at least a height over that was set by hand.
  const from = was ?? (target.offset ? { offset: [offset[0], offset[1], 0], turn } : { offset: at, turn: target.orient.turn });
  return { offset: at.map((v, i) => Math.round((v + offset[i] - from.offset[i]) * 1e6) / 1e6 + 0), turn: to + turn - from.turn };
}
const addFeature = async (feature, index) => (await physcad.commands.run("edit.applyOps", { ops: [{ op: "addFeature", feature, ...(index === undefined ? {} : { index }) }] })).results[0].id;
async function checkFeature(id) {
  const { state, message } = (await physcad.model.document()).timeline.find((f) => f.id === id);
  if (state === "error") throw new Error(message);
}

// ---- Corners: frames made or changed together are extended or cut where they meet. Each keeps `corners`, { type, set, rank }: the
// corner type, a key that those joined with each other share, and its place in the list, 0 first. It also keeps `trims`, what the joints
// make of its ends (see trimmed() in build.js); its length stays the one it was given. The trims are worked out again whenever one of the set changes here.
const CORNERS = ["butt", "coped", "miter", "none"];
const plus = (a, b, k = 1) => a.map((v, i) => v + k * b[i]);
const rounded = (v) => Math.round(v * 1e8) / 1e8 + 0;
function checkedCorner(corner = "none") {
  if (!CORNERS.includes(corner)) throw new Error(physcad.tx("The corner type must be butt, coped, miter or none"));
  return corner;
}

// A loop as points close together along it.
function loopPoints(loop) {
  const turn = (x, y, r, from, sweep) => {
    const n = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 90)));
    return Array.from({ length: n }, (_, i) => [x + r * Math.cos(from + sweep * i / n), y + r * Math.sin(from + sweep * i / n)]);
  };
  return loop.flatMap(({ line, arc, circle }) => {
    if (line) return [line[0]];
    if (circle) return turn(...circle, 0, 2 * Math.PI);
    const [a, m, b] = arc, [x, y] = arcCenter({ a, m, b });
    if (!Number.isFinite(x) || !Number.isFinite(y)) return [a]; // straight
    const angle = (p) => Math.atan2(p[1] - y, p[0] - x), from = angle(a), ccw = (p) => (angle(p) - from + 4 * Math.PI) % (2 * Math.PI);
    return turn(x, y, Math.hypot(a[0] - x, a[1] - y), from, ccw(m) < ccw(b) ? ccw(b) : ccw(b) - 2 * Math.PI);
  });
}

/** An extrusion's outline without its slots, counter-clockwise. */
function outlineOf(own) {
  const [W, H] = extrusionSize(own), { radius } = SERIES[own.series], box = tube(W, H, 0, radius)[0];
  if (!own.cBeam) return box;
  // The top side has the channel in it, with sharp corners at the bottom.
  const x = W / 2, y = H / 2, r = radius, k = r * (1 - Math.SQRT1_2), a = x - cellSize(own.series), line = (...p) => ({ line: p });
  return [
    ...box.slice(0, 4), line([x - r, y], [a + r, y]), { arc: [[a + r, y], [a + k, y - k], [a, y - r]] }, line([a, y - r], [a, 0]), line([a, 0], [-a, 0]),
    line([-a, 0], [-a, y - r]), { arc: [[-a, y - r], [-a - k, y - k], [-a - r, y]] }, line([-a - r, y], [r - x, y]), ...box.slice(5),
  ];
}

/** A frame as its joints need it: o is where its profile's middle starts, `ref` where its reference point does; half is half its width and height. */
function jointFrame({ section, length, reference = [0, 0], along = "start", ...own }, { o, x, y, z }) {
  // An extrusion's slots don't count: what is fitted round it doesn't go into them.
  const loop = section ? section.shell ?? section.loops[0] : outlineOf(own);
  const points = loopPoints(loop), box = [0, 1].map((k) => [Math.min(...points.map((p) => p[k])), Math.max(...points.map((p) => p[k]))]);
  const center = box.map(([a, b]) => (a + b) / 2), half = box.map(([a, b]) => (b - a) / 2);
  const ref = plus(o, z, -{ start: 0, middle: length / 2, end: length }[along]);
  return { x, y, z, length, loop, points, center, half, round: !!loop[0].circle, ref, o: plus(plus(ref, x, center[0] - reference[0]), y, center[1] - reference[1]) };
}
/** How far a frame's profile reaches from its middle in a direction. */
const reach = (f, dir) => (f.round ? f.half[0] * Math.hypot(dot(f.x, dir), dot(f.y, dir)) : f.half[0] * Math.abs(dot(f.x, dir)) + f.half[1] * Math.abs(dot(f.y, dir)));
const across = (dir, axis) => unit(plus(dir, axis, -dot(dir, axis))); // the part of a direction that's square to an axis
/** The side of a frame that faces a direction most, as a plane. */
function sideFacing(f, dir) {
  const [normal, half] = f.round ? [across(dir, f.z), f.half[0]]
    : [[f.x, f.half[0]], [f.y, f.half[1]]].map(([axis, h]) => [axis.map((v) => v * (dot(axis, dir) < 0 ? -1 : 1)), h]).sort((a, b) => dot(b[0], dir) - dot(a[0], dir))[0];
  return { at: plus(f.o, normal, half), normal };
}

/** Where two frames meet: which end of each is there (null: it runs on past), and the way each runs from there. null: they don't. */
function meeting(a, b) {
  const c = dot(a.z, b.z), sin2 = 1 - c * c, away = (f, end) => (end === "end" ? f.z.map((v) => -v) : f.z);
  if (sin2 < 0.0025) { // in line, or within 3 degrees of it: they meet end to end
    for (const p of ["start", "end"]) for (const q of ["start", "end"]) {
      if (dot(away(a, p), away(b, q)) > 0) continue;
      const [e, f] = [[a, p], [b, q]].map(([g, end]) => plus(g.o, g.z, end === "end" ? g.length : 0)), d = minus(f, e), gap = dot(d, a.z), side = plus(d, a.z, -gap);
      const off = Math.hypot(...side), dir = side.map((v) => v / (off || 1));
      if (Math.abs(gap) <= 1 && off <= reach(a, dir) + reach(b, dir)) return { ends: [p, q], away: [away(a, p), away(b, q)], middle: plus(e, d, 0.5) };
    }
    return null;
  }
  const nearest = (p, q) => { const w = minus(q, p), wa = dot(w, a.z), wb = dot(w, b.z); return [(wa - c * wb) / sin2, (c * wa - wb) / sin2]; };
  // Those whose reference points run through one place, as on two lines of a sketch that share an end, meet there.
  const same = nearest(a.ref, b.ref), touch = near(plus(a.ref, a.z, same[0]), plus(b.ref, b.z, same[1]));
  const ends = (ts, slack) => {
    const found = [a, b].map((f, i) => {
      const t = ts[i], end = t < f.length / 2 ? "start" : "end";
      return t < -slack[i] || t > f.length + slack[i] ? undefined : Math.abs(end === "start" ? t : t - f.length) <= slack[i] ? end : null;
    });
    return found.includes(undefined) || !(found[0] || found[1]) ? null : found;
  };
  let found = touch && ends(same, [1e-3, 1e-3]);
  if (!found) {
    // Otherwise, those with an end no further from the other's middle than its sides.
    const n = unit(cross(a.z, b.z));
    if (Math.abs(dot(minus(b.o, a.o), n)) > reach(a, n) + reach(b, n) + 1e-3) return null;
    const wide = (f) => reach(f, cross(n, f.z)), slack = (f, other) => (wide(other) + wide(f) * Math.abs(c)) / Math.sqrt(sin2) + 1e-3;
    found = ends(nearest(a.o, b.o), [slack(a, b), slack(b, a)]);
  }
  return found && { ends: found, away: [away(a, found[0]), away(b, found[1])] };
}

/** A plane in the document as a trim of a frame's end; null: it's too much along the frame. */
function planeTrim(f, end, { at, normal }) {
  const n = [f.x, f.y, f.z].map((axis) => dot(axis, normal)), out = end === "end" ? 1 : -1;
  if (n[2] * out < 0.05) return null;
  const t = dot(minus(at, f.o), normal) / n[2] - (end === "end" ? f.length : 0); // where its middle goes through it
  const slant = (f.round ? f.half[0] * Math.hypot(n[0], n[1]) : f.half[0] * Math.abs(n[0]) + f.half[1] * Math.abs(n[1])) / Math.abs(n[2]);
  return { end, at: [...f.center, t].map(rounded), normal: n.map(rounded), to: rounded(t * out + slant), size: Math.ceil(8 * (f.half[0] + f.half[1]) / Math.abs(n[2]) + 10) };
}

/** What stops a frame against the side of another: planes that it reaches, and its trim. */
function stopAt(f, end, away, other, coped) {
  const side = sideFacing(other, away), back = ({ at, normal }) => ({ at, normal: normal.map((v) => -v) });
  const flat = { planes: [side], trim: planeTrim(f, end, back(side)) };
  if (!coped) return flat;
  // Seen along the other frame, with v towards this one: how far out the other's outline is over this one's width, u.
  const e = across(away, other.z), l = cross(other.z, e), own = ([x, y]) => plus(other.x.map((v) => v * (x - other.center[0])), other.y, y - other.center[1]);
  const seen = other.points.map((p) => [dot(own(p), l), dot(own(p), e)]), us = seen.map(([u]) => u), wide = reach(f, l), mid = dot(minus(f.o, other.o), l);
  // A little less than its full width: where that is also the other's, the edges would get as thin as nothing.
  const [low, high] = [Math.max(Math.min(...us), mid - wide), Math.min(Math.max(...us), mid + wide)], inset = (high - low) * 0.0025;
  if (!(high > low)) return flat;
  const outs = Array.from({ length: 101 }, (_, i) => low + inset + (high - low - 2 * inset) * i / 100).map((u) => Math.max(...seen.flatMap(([u0, v0], i) => {
    const [u1, v1] = seen[(i + 1) % seen.length];
    return (u0 - u) * (u1 - u) > 0 ? [] : u0 === u1 ? [v0, v1] : [v0 + (v1 - v0) * (u - u0) / (u1 - u0)];
  })));
  const deep = Math.min(...outs), plane = { at: plus(other.o, e, deep), normal: e };
  const trim = planeTrim(f, end, back(plane));
  if (!trim || Math.max(...outs) - deep < 1e-6) return { planes: [plane], trim }; // flat there
  // The other's outline runs right past this one.
  const h = trim.size + 4 * (other.half[0] + other.half[1]), w = minus(f.o, other.o), c = dot(f.z, other.z);
  const passes = (dot(w, other.z) - c * dot(w, f.z)) / (1 - c * c); // where along the other this one's middle is nearest
  const from = plus(plus(plus(other.o, other.x, -other.center[0]), other.y, -other.center[1]), other.z, passes - h / 2);
  const turned = (v) => [f.x, f.y, f.z].map((axis) => dot(axis, v)), [ox, oy, oz] = turned(minus(from, f.o));
  const o = [ox + f.center[0], oy + f.center[1], oz - (end === "end" ? f.length : 0)].map(rounded);
  return { planes: [plane, { at: plus(other.o, e, Math.max(...outs)), normal: e }], trim: { ...trim, cope: { loop: other.loop, x: turned(other.x).map(rounded), y: turned(other.y).map(rounded), z: turned(other.z).map(rounded), o, h } } };
}

/** What joining two frames makes of each: { cut } or { reach: how far past its end it has to go }, or null. a is the higher in the list, m where they meet. */
function joinTwo(a, b, m, type) {
  const { ends: [p, q], away: [da, db], middle } = m, both = (s, t) => (s && t ? [{ cut: s }, { cut: t }] : null);
  // End to end there's nothing to choose: each stops where the other starts.
  if (middle) return both(planeTrim(a, p, { at: middle, normal: da.map((v) => -v) }), planeTrim(b, q, { at: middle, normal: da }));
  // One that ends partway along the other stops against it, whichever is higher.
  const coped = type === "coped";
  if (!q) { const { trim } = stopAt(a, p, da, b, coped); return trim && [{ cut: trim }, null]; }
  if (!p) { const { trim } = stopAt(b, q, db, a, coped); return trim && [null, { cut: trim }]; }
  const ia = across(db, a.z), ib = across(da, b.z); // the inside of the corner, from each
  if (type === "miter") {
    // From the outer corner, at half the angle that the lower one makes with the higher.
    const ka = dot(a.o, ia) - reach(a, ia), kb = dot(b.o, ib) - reach(b, ib), g = dot(ia, ib), d = 1 - g * g;
    const at = plus(ia.map((v) => v * (ka - g * kb) / d), ib, (kb - g * ka) / d), normal = unit(minus(db, da));
    return both(planeTrim(a, p, { at, normal }), planeTrim(b, q, { at, normal: normal.map((v) => -v) }));
  }
  const { planes, trim } = stopAt(b, q, db, a, coped);
  if (!trim) return null;
  // The higher one goes on, square, until all of the lower one's end is against it.
  const outer = plus(b.o, ib, -reach(b, ib)), out = p === "end" ? 1 : -1;
  const far = planes.map(({ at, normal }) => {
    const t = dot(plus(minus(outer, a.o), b.z, dot(minus(at, outer), normal) / dot(b.z, normal)), a.z);
    return out * (t - (p === "end" ? a.length : 0));
  });
  return [{ reach: { end: p, to: Math.max(...far) } }, { cut: trim }];
}

/** The trims of frames, given in the list's order as { own: its settings, pose: null if that's not known }: one list for each. */
function joinAll(members, type) {
  const frames = members.map(({ own, pose }) => (pose && type !== "none" ? jointFrame(own, pose) : null)), made = frames.map(() => []);
  const joints = frames.flatMap((a, i) => frames.slice(i + 1).flatMap((b, k) => { const m = a && b && meeting(a, b); return m ? [{ i, j: i + 1 + k, m }] : []; }));
  // Two that meet end to end are as one to any others there, with the place of the higher: or one between them in the list would leave a gap.
  const places = new Map(), place = (i, end) => Math.min(i, places.get(`${i} ${end}`) ?? i);
  for (const { i, j, m } of joints) if (m.middle) places.set(`${j} ${m.ends[1]}`, place(i, m.ends[0]));
  for (const { i, j, m } of joints) {
    const turned = place(j, m.ends[1]) < place(i, m.ends[0]), [a, b] = turned ? [j, i] : [i, j];
    const as = turned ? { ...m, ends: [...m.ends].reverse(), away: [...m.away].reverse() } : m;
    joinTwo(frames[a], frames[b], as, type)?.forEach((one, k) => { if (one) made[k ? b : a].push(one); });
  }
  return made.map((all, i) => ["start", "end"].flatMap((end) => {
    const cuts = all.flatMap(({ cut }) => (cut?.end === end ? [cut] : []));
    if (cuts.length) return cuts;
    const tos = all.flatMap(({ reach: r }) => (r?.end === end ? [r.to] : []));
    if (!tos.length) return [];
    const to = rounded(Math.max(...tos)), out = end === "end" ? 1 : -1;
    return [{ end, at: [...frames[i].center, to * out].map(rounded), normal: [0, 0, out], to, size: 1 }];
  }));
}

/** A frame's settings without where it is, what its corners make of it and what it's trimmed to. */
const plainOwn = ({ poses, placed, corners, trims, cuts, ...own }) => own;
const withCorners = (own, corners, trims) => ({ ...own, ...(corners ? { corners } : {}), ...(trims.length ? { trims } : {}) });
const newSet = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const notTrimmed = (n) => physcad.ui.toast(physcad.tx("{0} of the frames couldn't be cut for their corners, so they're as long as they were set", n), "warning");
/** The sets that these frames are joined in, as { type, ids }, in order. */
function setsOf(ids, features) {
  const keys = new Set(ids.map((id) => features.find((f) => f.id === id)?.params?.corners?.set).filter(Boolean));
  return [...keys].map((key) => {
    const all = features.filter((f) => f.params?.corners?.set === key).sort((a, b) => a.params.corners.rank - b.params.corners.rank);
    return { type: all[0].params.corners.type, ids: all.map((f) => f.id) };
  });
}
/** Joins frames of the document, given in the list's order. What they were joined to before no longer counts. */
async function joinFrames(ids, type) {
  const { features } = await readDocument(), frames = ids.map((id) => features.find((f) => f.id === id)), was = frames.map((f) => f.params.corners);
  // Those that never had any stay as they are, unless their order isn't that of the timeline.
  const none = type === "none" && !was.some(Boolean) && frames.every((f, i) => !i || features.indexOf(f) > features.indexOf(frames[i - 1]));
  if (none) return;
  const same = was.every((c, i) => c?.type === type && c.set === was[0].set && c.rank === i) && setsOf([ids[0]], features)[0].ids.length === ids.length;
  const set = same ? was[0].set : newSet(), poses = await Promise.all(ids.map((id) => poseNow(id, features)));
  const trims = joinAll(frames.map((f, i) => ({ own: f.params, pose: poses[i] })), type);
  let failed = 0;
  for (const [i, { id, params }] of frames.entries()) {
    const { corners, trims: _, ...own } = params, next = (cut) => withCorners(own, { type, set, rank: i }, cut);
    if (JSON.stringify([corners, params.trims ?? []]) === JSON.stringify([{ type, set, rank: i }, trims[i]])) continue;
    await physcad.features.update(id, next(trims[i]));
    if (!trims[i].length || !(await physcad.features.get(id)).error) continue;
    failed++;
    await physcad.features.update(id, next([]));
  }
  if (failed) await notTrimmed(failed);
}
/** A preview's settings with each profile in them once: a feature's settings can be 64 KB in all (see build() in build.js). */
function compact(params) {
  const shared = [], keys = [];
  const index = (v) => { const key = JSON.stringify(v); if (!keys.includes(key)) { keys.push(key); shared.push(v); } return keys.indexOf(key); };
  const slim = (own) => ({
    ...own, ...(own.section ? { section: index(own.section) } : {}),
    ...(own.trims ? { trims: own.trims.map((t) => (t.cope ? { ...t, cope: { ...t.cope, loop: index(t.cope.loop) } } : t)) } : {}),
    ...(own.cuts ? { cuts: own.cuts.map((c) => (c.trim?.tools ? { ...c, trim: { ...c.trim, tools: c.trim.tools.map((t) => (t.loop ? { ...t, loop: index(t.loop) } : t)) } } : c)) } : {}),
  });
  const poses = params.poses?.map((p) => (p.shape ? { ...p, shape: slim(p.shape) } : slim(p)));
  return { ...params, ...(poses ? { poses } : {}), ...(shared.length ? { shared } : {}) };
}

async function place(params, args) {
  const made = [], ids = [], type = checkedCorner(args.corner), set = newSet();
  let failed = 0;
  try {
    const all = await placements(params, args), trims = joinAll(all.map(({ target, own }) => ({ own, pose: poseOn(target) })), type);
    for (const [i, { target, own }] of all.entries()) {
      const placed = target.b ? own : { ...own, poses: [poseOn(target)] }, corners = type !== "none" && all.length > 1 ? { type, set, rank: i } : null;
      const id = await physcad.features.add("extrusion", withCorners(placed, corners, trims[i]));
      made.push(id);
      ids.push(id);
      let { error } = await physcad.features.get(id);
      if (error && trims[i].length) {
        failed++;
        await physcad.features.update(id, withCorners(placed, corners, []));
        ({ error } = await physcad.features.get(id));
      }
      if (error) throw new Error(error);
      if (!target.b) continue;
      const joint = await addFeature(jointOn(id, target));
      made.push(joint);
      await checkFeature(joint);
    }
    if (ids.length) await dress(ids, params);
  } catch (e) {
    // Leave nothing half placed.
    for (const id of made.reverse()) await physcad.commands.run("timeline.delete", { id }).catch(() => {});
    throw e;
  }
  if (failed) await notTrimmed(failed);
  return ids;
}

// ---- Changing an extrusion: its profile, and what it's placed on. One placed on a body is held there by its joint,
// any other has its place in its own settings (poses).
// Each frame group shows as one tile in the timeline: see tidyTile, further down.
const readDocument = async () => {
  const doc = JSON.parse((await physcad.commands.run("document.getJson", {})).json);
  return { ...doc, features: doc.features.map((f) => (isTried(f) ? { ...f, params: untried(f.params) } : f)) };
};
const featureOf = (body) => body.split(/[:.]/)[0];
const jointOf = (features, id) => features.find((f) => f.type === "joint" && !f.group && f.alone === "a" && f.a?.body === id);

// A group holds its parts as they were when it was made, so moving one by its joint would take the others along. This lets the
// groups with a frame in them go while `change` moves it, and then has them hold everything where it is.
async function regrouped(id, features, back, change) {
  const run = physcad.commands.run, held = features.filter((f) => f.group && !f.suppressed && [f.a, f.b, ...(f.more ?? [])].some((part) => part?.body === id));
  for (const { id: group, a, b, more } of held) {
    back.push(() => run("timeline.edit", { id: group, patch: { a, b, ...(more ? { more } : {}), suppressed: false } }));
    await run("timeline.suppress", { id: group, suppressed: true });
  }
  await change(held.length ? features.indexOf(held[0]) : undefined);
  for (const { id: group } of held) {
    const { timeline, bodies, components } = await physcad.model.document(), at = (f) => timeline.findIndex((x) => x.id === f);
    const { features: now } = await readDocument(), joint = jointOf(now, id);
    if (joint && at(joint.id) > at(group)) {
      const from = at(group);
      back.push(() => run("timeline.move", { id: group, index: from }));
      await run("timeline.move", { id: group, index: timeline.length - 1 });
    }
    const { members = {} } = timeline[at(group)], left = (ids = [], all) => ids.filter((x) => all.some((y) => y.id === x));
    await run("assembly.editRigidGroup", { id: group, bodies: left(members.bodies, bodies), components: left(members.components, components) });
    await run("timeline.suppress", { id: group, suppressed: false });
    await checkFeature(group);
  }
}

async function deleteFrame(id) {
  const joint = jointOf((await readDocument()).features, id);
  for (const gone of joint ? [joint.id, id] : [id]) await physcad.commands.run("timeline.delete", { id: gone });
}
async function onlyPlace(params, args) {
  if (args.picks.some((p) => p.body && featureOf(p.body) === args.id)) throw new Error(physcad.tx("An extrusion can't be placed on itself"));
  const [place, more] = await placements(params, args);
  if (more) throw new Error(physcad.tx("One extrusion can only be placed on one thing"));
  return place;
}

// What its corners make of its ends is left out: joinFrames sees to that after, once all that changes is in place.
// following: it's only to follow what it's on, and keeps what was set by hand in its joint.
async function changeFrame(params, args, following = false) {
  const { id, picks } = args, { features } = await readDocument();
  // As it is in the document: features.get gives a preview's settings while one shows.
  const old = features.find((f) => f.id === id)?.params;
  if (!old) throw new Error(physcad.tx("That extrusion isn't in the model any more"));
  // Without anything new to place it on, it stays where it is.
  const stays = Object.fromEntries(["poses", "placed", "corners"].filter((k) => old[k]).map((k) => [k, old[k]]));
  if (!picks) {
    const cuts = old.cuts && await recut(old.cuts, { ...params, trims: old.trims }, await poseNow(id, features), features, id), kept = await updateCut(id, withCuts({ ...params, ...stays }, cuts));
    await dress([id], params, old);
    return kept;
  }
  const { target, own: placed } = await onlyPlace(params, args), joint = jointOf(features, id), pose = poseOn(target);
  const own = withCuts(withCorners(placed, old.corners, []), await recut(old.cuts, placed, pose, features, id));
  const on = target.b && { ...jointOn(id, target), ...(following && joint ? followed(joint, target, old.placed?.joint) : {}) };
  const back = [];
  const move = async (group) => { // group: where the first group it's in is in the timeline
    back.push(() => physcad.features.update(id, old));
    await updateCut(id, target.b ? own : { ...own, poses: [pose] });
    const { error } = await physcad.features.get(id);
    if (error) throw new Error(error);
    const at = (f) => features.findIndex((x) => x.id === f), body = target.b && (target.b.face ?? target.b.edge).body;
    if (joint && target.b && at(featureOf(body)) < at(joint.id)) {
      const { a, b, offset = [0, 0, 0], turn = 0 } = on;
      back.push(() => physcad.commands.run("timeline.edit", { id: joint.id, patch: { a: joint.a, b: joint.b, offset: joint.offset ?? [0, 0, 0], turn: joint.turn ?? 0 } }));
      await physcad.commands.run("timeline.edit", { id: joint.id, patch: { a, b, offset, turn } });
      await checkFeature(joint.id);
    } else {
      if (joint) {
        const { id: _, ...again } = joint;
        back.push(() => addFeature(again));
        await physcad.commands.run("timeline.delete", { id: joint.id });
      }
      if (target.b) {
        // Before its group, unless what it's placed on comes later.
        const { features: now } = await readDocument(), before = group === undefined ? undefined : now.findIndex((f) => f.id === features[group].id);
        const added = await addFeature(on, now.findIndex((f) => f.id === featureOf(body)) < before ? before : undefined);
        back.push(() => physcad.commands.run("timeline.delete", { id: added }));
        await checkFeature(added);
      }
    }
  };
  try {
    if (joint || target.b) await regrouped(id, features, back, move);
    else await move();
  } catch (e) {
    for (const undo of back.reverse()) await undo().catch(() => {});
    throw e;
  }
  await dress([id], params, old);
  return own;
}

// ---- Trims, which work as those of Onshape's Frame trim do: frames are trimmed by other frames, or to a face. They only take away. A frame keeps
// them as `cuts`, apart from what its corners make of it (`trims`), as those are worked out again without asking. Each is one of
//   { by, trim }: the frames, by id, whose shape is taken out of it; of what's left only the biggest piece stays
//   { target, flip, bounds, seen, trim }: cut off along what was picked
//     target  { type: "face", body, face }, { type: "edge", body, edge } or { type: "plane", plane }, an origin plane or a construction plane's id
//     flip    true: the side behind the face or plane stays, instead of the one it faces. Of an edge, which has no sides: the shorter one instead of the longer
//     bounds  true: only if the face itself goes all the way through the frame; otherwise it's as if it went on in all directions
//     seen    where the target was when last looked at: { at, normal, around? }, or { at, dir } for an edge. It's used while the target can't be found
// trim is what build.js cuts: { tools, on } by frames (see carved() there; on: where this frame was then), otherwise as in `trims`; null: nothing now.
// PhysCAD doesn't say when something moves, so they're brought up to date whenever frames are changed here, or with frameTrimsRefresh or framesRefresh.
const TARGETS = { face: ["body", "face"], edge: ["body", "edge"], plane: ["plane"] };
function checkedTarget(target) {
  const keys = Object.hasOwn(TARGETS, target?.type ?? "") && TARGETS[target.type];
  if (!keys || !keys.every((k) => typeof target[k] === "string" && target[k])) throw new Error(physcad.tx("Frames can be trimmed to a flat face, a straight edge or a plane"));
  return { type: target.type, ...Object.fromEntries(keys.map((k) => [k, target[k]])) };
}
const cutKey = ({ by, target }) => JSON.stringify(by ? [...by].sort() : ["type", "body", "face", "edge", "plane"].map((k) => target[k] ?? null));
const finely = (v) => v.map((c) => Math.round(c * 1e6) / 1e6 + 0);
/** Where a target is now, as `seen`. Finding a construction plane takes a change to the document, which is taken away again: only for commands that change it. */
async function seeTarget({ type, body, face, edge, plane }, bounds) {
  if (type === "plane") {
    if (PLANES[plane]) return { at: [0, 0, 0], normal: PLANES[plane][1] };
    const { origin, normal } = await planeFrame({ type: "plane", plane }, (id) => physcad.commands.run("timeline.delete", { id }));
    return { at: finely(origin), normal: finely(normal) };
  }
  const { faces, edges } = await physcad.commands.run("inspect.body", { body });
  const found = type === "face" ? faces.find((f) => f.name === face) : edges.find((e) => e.key === edge);
  if (!found) throw new Error(physcad.tx("Something picked isn't in the model any more: pick it again"));
  if (type === "face") {
    if (found.surface !== "plane") throw new Error(physcad.tx("Frames can't be trimmed to a curved face: pick a flat one"));
    const seen = { at: finely(found.centroid), normal: finely(found.normal) };
    if (!bounds) return seen;
    const around = []; // the face's edges, as short straight pieces
    for (const e of edges.filter((x) => x.faces?.includes(face))) {
      const points = e.curve === "line" ? e.endpoints : (await physcad.commands.run("inspect.edgePoints", { body, edge: e.key, count: 24 })).points.map((p) => p.point);
      points.slice(1).forEach((p, i) => around.push([points[i], p].map((q) => q.map((v) => Math.round(v * 1e3) / 1e3))));
    }
    return { ...seen, around };
  }
  if (found.curve !== "line") throw new Error(physcad.tx("Frames can't be trimmed to a curved edge: pick a straight one"));
  return { at: finely(found.midpoint), dir: finely(unit(minus(found.endpoints[1], found.endpoints[0]))) };
}
const WHY = {
  along: () => physcad.tx("it runs along that"),
  clear: () => physcad.tx("that doesn't reach it"),
  all: () => physcad.tx("nothing of it would be left"),
  bounds: () => physcad.tx("the face doesn't go all the way through it"),
};
/** Whether a face covers all of where a frame goes through its plane. */
function covers(f, { at, normal, around }) {
  const u = unit(cross(normal, Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), v = cross(normal, u), flat = (p) => [dot(minus(p, at), u), dot(minus(p, at), v)];
  const inLoop = ([x, y], pieces) => pieces.filter(([a, b]) => (a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])).length % 2 === 1;
  const face = around.map((piece) => piece.map(flat)), own = f.points.map(([x, y]) => {
    // A hair inside the profile, so a face just as big as it covers it.
    const p = plus(plus(f.o, f.x, (x - f.center[0]) * 0.999), f.y, (y - f.center[1]) * 0.999);
    return flat(plus(p, f.z, dot(minus(at, p), normal) / dot(f.z, normal)));
  });
  const section = own.map((p, i) => [p, own[(i + 1) % own.length]]);
  return own.every((p) => inLoop(p, face)) && !face.some(([a, b]) => inLoop([0, 1].map((k) => (a[k] + b[k]) / 2), section));
}
/** How far past its given length a frame goes at an end, by its corners. */
const extra = (own, end) => { const all = (own.trims ?? []).filter((t) => t.end === end); return all.length ? Math.min(...all.map((t) => t.to)) : 0; };
/** What a target cuts off a frame: { trim }, or { why } not. own: its settings. */
function cutTo(f, own, { flip, bounds, seen }) {
  const across = seen.normal ?? plus(f.z, seen.dir, -dot(f.z, seen.dir));
  if (Math.abs(dot(across, f.z)) < (seen.normal ? 0.05 : 0.0025)) return { why: "along" }; // within 3 degrees of it
  let keep = unit(across);
  if (seen.dir && dot(minus(seen.at, f.o), keep) / dot(keep, f.z) > f.length / 2) keep = keep.map((v) => -v);
  if (flip) keep = keep.map((v) => -v);
  const normal = keep.map((v) => -v), end = dot(normal, f.z) > 0 ? "end" : "start", trim = planeTrim(f, end, { at: seen.at, normal });
  if (!trim) return { why: "along" };
  const nearest = 2 * trim.at[2] * (end === "end" ? 1 : -1) - trim.to; // where it first meets the frame's sides, from that end
  if (nearest >= extra(own, end) - 1e-6) return { why: "clear" };
  if (trim.to <= 1e-6 - f.length - extra(own, end === "end" ? "start" : "end")) return { why: "all" };
  return bounds && seen.around && !covers(f, seen) ? { why: "bounds" } : { trim };
}

/** Where a frame's profile has its origin, at its start, and its axes. */
const baseOf = (f) => ({ o: plus(plus(f.o, f.x, -f.center[0]), f.y, -f.center[1]), x: f.x, y: f.y, z: f.z });
/** Whether the boxes round two frames, as long as they are now, share any space. */
function overlap(a, b) {
  const box = ({ f, own }) => {
    const ends = ["start", "end"].map((end) => Math.min(extra(own, end), ...(own.cuts ?? []).flatMap(({ trim }) => (trim?.end === end ? [trim.to] : []))));
    return { c: plus(f.o, f.z, (f.length + ends[1] - ends[0]) / 2), axes: [f.x, f.y, f.z], half: [...f.half, (f.length + ends[0] + ends[1]) / 2] };
  };
  const [p, q] = [box(a), box(b)], d = minus(q.c, p.c), axes = [...p.axes, ...q.axes, ...p.axes.flatMap((u) => q.axes.map((v) => cross(u, v)))];
  const wide = ({ axes: own, half }, n) => own.reduce((sum, axis, i) => sum + half[i] * Math.abs(dot(axis, n)), 0);
  return axes.filter((n) => Math.hypot(...n) > 1e-3).map(unit).every((n) => wide(p, n) + wide(q, n) - Math.abs(dot(d, n)) > 1e-3);
}
/** What other frames take out of a frame: { trim }, or { why } not. was: what they took before. */
async function cutBy(id, f, own, by, features, was) {
  const base = baseOf(f), tools = [], turned = (v) => [f.x, f.y, f.z].map((axis) => rounded(dot(axis, v)));
  const seenFrom = ({ o, x, y, z }) => ({ x: turned(x), y: turned(y), z: turned(z), o: turned(minus(o, base.o)) });
  for (const other of by) {
    const params = features.find((x) => x.id === other)?.params, pose = params && await poseNow(other, features);
    if (!pose) {
      // Deleted, or it isn't known where it is: it stays where it was.
      const old = was?.tools.find((t) => t.id === other), world = (v) => plus(plus(was.on.x.map((c) => c * v[0]), was.on.y, v[1]), was.on.z, v[2]);
      if (old) tools.push({ ...old, ...seenFrom({ x: world(old.x), y: world(old.y), z: world(old.z), o: plus(was.on.o, world(old.o)) }) });
      continue;
    }
    const g = jointFrame(params, pose);
    if (!overlap({ f, own: { trims: own.trims } }, { f: g, own: params })) continue;
    const { profile, series, columns, rows, cBeam, section, length, trims = [], cuts = [] } = params;
    const ends = [...trims.map(({ cope: _, ...t }) => t), ...cuts.flatMap(({ trim }) => (trim && !trim.tools ? [{ ...trim, cut: true }] : []))];
    tools.push({ id: other, ...(section ? { loop: section.shell ?? section.loops[0] } : { profile, series, columns, ...(cBeam ? { cBeam } : { rows }) }), length, ...(ends.length ? { trims: ends } : {}), ...seenFrom(baseOf(g)) });
  }
  return tools.length ? { trim: { tools, on: base } } : { why: "clear" };
}
/** A frame's cuts, for what it is or will be. Without a pose they stay as they are. */
async function recut(cuts, own, pose, features, id) {
  if (!cuts?.length || !pose) return cuts;
  const f = jointFrame(own, pose), made = [];
  for (const c of cuts) made.push({ ...c, trim: (c.by ? await cutBy(id, f, own, c.by, features, c.trim) : cutTo(f, own, c)).trim ?? null });
  return made;
}
const withCuts = ({ cuts: _, ...own }, cuts) => ({ ...own, ...(cuts?.length ? { cuts } : {}) });
/** Changes a frame. If it can't be built with its cuts they're kept, but not made. Returns the settings it has then. */
async function updateCut(id, params) {
  await physcad.features.update(id, params);
  if (!params.cuts?.some((c) => c.trim) || !(await physcad.features.get(id)).error) return params;
  const uncut = withCuts(params, params.cuts.map((c) => ({ ...c, trim: null })));
  await physcad.features.update(id, uncut);
  await physcad.ui.toast(physcad.tx("A frame couldn't be trimmed as it was, so its trims are off for now"), "warning");
  return uncut;
}
/** Whether two trims cut the same, but for rounding. */
function sameTrim(a, b) {
  if (!a || !b || !!a.tools !== !!b.tools) return a === b;
  const alike = (p, q) => (typeof p === "number" && typeof q === "number" ? Math.abs(p - q) < 1e-5 : p && q && typeof p === "object" && typeof q === "object"
    ? Object.keys({ ...p, ...q }).every((k) => alike(p[k], q[k])) : p === q);
  if (a.tools) return alike(a.tools, b.tools);
  return a.end === b.end && Math.abs(a.to - b.to) < 1e-5 && a.normal.every((v, i) => Math.abs(v - b.normal[i]) < 1e-6) && Math.abs(dot(minus(a.at, b.at), a.normal)) < 1e-5;
}
/** Brings every frame's cuts up to date with what they were made to. Returns the ids of those that changed. */
async function refreshCuts() {
  if (!(await physcad.features.list()).some((f) => f.params.cuts?.length)) return [];
  const changed = new Set(), planes = new Map();
  // A frame can be trimmed to another that is trimmed itself: again, until nothing changes.
  for (let turn = 0; turn < 4; turn++) {
    const { features } = await readDocument();
    const own = (await physcad.features.list()).map((f) => f.id);
    let any = false;
    for (const { id, params } of features.filter((f) => f.params?.cuts?.length && own.includes(f.id))) {
      const cuts = [];
      for (const c of params.cuts) {
        if (c.by) { cuts.push(c); continue; }
        const key = c.target.type === "plane" && c.target.plane;
        const seen = key && planes.has(key) ? planes.get(key) : await seeTarget(c.target, c.bounds).catch(() => null); // gone: it stays where it was
        if (key) planes.set(key, seen);
        cuts.push({ ...c, seen: seen ?? c.seen });
      }
      const next = await recut(cuts, params, await poseNow(id, features), features, id);
      if (next.every((c, i) => sameTrim(c.trim, params.cuts[i].trim))) continue;
      const made = await updateCut(id, withCuts(params, next));
      if (made.cuts.every((c, i) => sameTrim(c.trim, params.cuts[i].trim))) continue; // it still can't be
      any = true;
      changed.add(id);
    }
    if (!any) break;
  }
  return [...changed];
}

/** The settings and place of a frame to trim. */
async function toTrim(id, features) {
  const params = features.find((f) => f.id === id)?.params, pose = params && await poseNow(id, features);
  if (!params) throw new Error(physcad.tx("That extrusion isn't in the model any more"));
  if (!pose) throw new Error(physcad.tx("A frame can't be trimmed here, as it isn't known just where it is: place it again in the Frames panel"));
  return { params, f: jointFrame(params, pose) };
}
/** The frames given to trim another by, checked. */
function checkedBy(by, id, features) {
  if (!Array.isArray(by) || !by.length || new Set(by).size !== by.length || !by.every((x) => typeof x === "string")) throw new Error(physcad.tx("The frames to trim by must be a list of ids, each once"));
  if (by.includes(id)) throw new Error(physcad.tx("A frame can't be trimmed by itself"));
  return by;
}
/** The cuts asked for of a frame, checked. One it has already may be one that can't be made now. */
async function newCuts({ id, cuts = [] }, features, preview) {
  const { params, f } = await toTrim(id, features), made = [];
  for (const given of cuts) {
    const had = params.cuts?.find((c) => cutKey(c) === (given.by ? cutKey(given) : cutKey({ target: checkedTarget(given.target) })));
    let cut, found;
    if (given.by) {
      const by = checkedBy(given.by, id, features);
      if (!had && by.some((x) => !features.some((y) => y.id === x && y.params))) throw new Error(physcad.tx("That extrusion isn't in the model any more"));
      cut = { by };
      found = await cutBy(id, f, params, by, features, had?.trim);
    } else {
      const target = checkedTarget(given.target);
      if (target.body && featureOf(target.body) === id) throw new Error(physcad.tx("A frame can't be trimmed to itself"));
      const seen = preview && given.seen ? given.seen : await seeTarget(target, given.bounds).catch((e) => { if (given.seen) return given.seen; throw e; });
      cut = { target, ...(given.flip ? { flip: true } : {}), ...(given.bounds ? { bounds: true } : {}), seen };
      found = cutTo(f, params, cut);
    }
    if (made.some((c) => cutKey(c) === cutKey(cut))) continue;
    if (!found.trim && !had) throw new Error(physcad.tx("A frame can't be trimmed there: {0}", WHY[found.why]()));
    made.push({ ...cut, trim: found.trim ?? null });
  }
  return withCuts(params, made);
}
// Trims of several frames can't be previewed, as PhysCAD does that for one feature at a time. So they are tried: really made, as one step that
// is undone again. `tried` in a frame's settings has the cuts to go back to (null: none), so it can be put right in any case. Undoing is a command
// of its own because a change made after an undo in one command joins the person's last step.
const isTried = (f) => f.params?.tried !== undefined;
const untried = ({ tried, ...params }) => withCuts(params, tried);
const triedFrames = async () => (await physcad.features.list()).filter(isTried);
/** The document but for trims that are being tried, and what PhysCAD keeps with a frame of how it was built. */
const settled = (whole) => {
  const { features, components } = JSON.parse(JSON.parse(whole).json);
  return JSON.stringify([features.map((f) => {
    if (!f.params) return f;
    const { cuts, ...own } = isTried(f) ? untried(f.params) : f.params;
    const { version, hash, out, params, ...rest } = f;
    return [rest, own, cuts?.length ? cuts : null];
  }), components]);
};
async function endTrial() {
  if (!(await triedFrames()).length) return;
  await physcad.features.endPreview();
  // Picking things is undone a step at a time too: past the things picked since, but not past a change to the model, and not with a tool in use.
  if (!tool) {
    const before = await wholeDocument();
    let steps = 0;
    while (steps < 200) {
      const { canUndo } = await physcad.commands.run("edit.undo", {}).catch(() => ({ canUndo: false }));
      steps++;
      const now = await wholeDocument();
      if (!(await triedFrames()).length && settled(now) === settled(before)) return;
      if (!canUndo || now !== before) break;
    }
    while (steps--) await physcad.commands.run("edit.redo", {}).catch(() => {});
  }
  for (const { id, params } of await triedFrames()) await physcad.features.update(id, untried(params));
}
// Taken back when the panel closes. If another document is in front, or the plugin was stopped or the file saved meanwhile, once it can be.
let trimOpen = false, takingBack = null;
const trying = new Set(); // the documents that may have trims being tried
async function takeBack() {
  if (trimOpen || !trying.size) { clearInterval(takingBack); takingBack = null; return; }
  takingBack ??= setInterval(takeBack, 1000);
  try {
    const { id: doc } = await physcad.document.current();
    if (trying.has(doc)) await physcad.commands.run("framesTrimBack", {}, { docId: doc });
  } catch { /* no document is open, or another came in front: tried again */ }
}
physcad.commands.register({
  id: "framesTrimBack",
  title: "Take Tried Trims Back",
  description: "Used by the panel: take back what framesTrim showed with trial.",
  run: () => inTurn(async () => {
    const { id: doc } = await physcad.document.current();
    await endTrial();
    trying.delete(doc);
    return true;
  }),
});
const mayBeTried = async () => { trying.add((await physcad.document.current()).id); await takeBack(); };
physcad.events.on("panelOpened", ({ panel }) => { if (panel === "trim") trimOpen = true; });
physcad.events.on("panelClosed", ({ panel }) => { if (panel === "trim") { trimOpen = false; takeBack(); } });
physcad.events.on("documentOpened", () => { if (!trimOpen) mayBeTried().catch(() => {}); });

const CUTS = {
  type: "array",
  items: {
    type: "object",
    properties: {
      by: { type: "array", items: { type: "string" }, description: "Trim by these other frames (feature ids): their shape is taken out, and only the biggest piece that's left stays" },
      target: { type: "object", description: "Or trim to this, as selection.get gives it: a flat face, a straight edge or a plane (XY, XZ, YZ or a construction plane's id)" },
      flip: { type: "boolean", description: "With target: keep the other side. Without it, the side that the face or plane faces stays, and of an edge the longer one" },
      bounds: { type: "boolean", description: "With target, a face: trim to the face's boundaries, so only if it goes all the way through the frame (default: as if it went on in all directions)" },
      seen: { type: "object", description: "Used by the panel: where the target is" },
    },
  },
};
physcad.commands.register({
  id: "framesTrim",
  title: "Trim Frames",
  description: "Trim single frames by other frames, or to flat faces, straight edges or planes, as one undo step. It only takes away: a frame that stops short isn't extended. cuts is every trim the frame is to have: one left out is taken off, and none takes all off. frameTrims lists those it has. For ordered groups, where each group trims those after it, give each frame every frame of the groups before its own in by.",
  params: {
    type: "object",
    properties: {
      items: { type: "array", items: { type: "object", properties: { id: { type: "string", description: "The frame's feature id" }, cuts: CUTS }, required: ["id", "cuts"] } },
      preview: { type: "boolean", description: "Used by the panel: only show the first item, without keeping it" },
      trial: { type: "boolean", description: "Used by the panel: show all items, until framesTrimBack" },
    },
    required: ["items"],
    additionalProperties: false,
  },
  run: ({ items, preview, trial }) => inTurn(async () => {
    const { features } = await readDocument();
    if (preview) {
      await physcad.features.update(items[0].id, await newCuts(items[0], features, true), { preview: true });
      return { ids: [items[0].id] };
    }
    await physcad.features.endPreview();
    if (trial) trying.add((await physcad.document.current()).id); // before it's made, in case that fails halfway
    const next = [];
    for (const item of items) next.push(await newCuts(item, features, trial)); // all from how they are now, and nothing is changed if one is wrong
    const back = [];
    try {
      for (const [i, { id }] of items.entries()) {
        const old = features.find((f) => f.id === id).params;
        back.push(() => physcad.features.update(id, old));
        await physcad.features.update(id, trial ? { ...next[i], tried: old.cuts ?? null } : next[i]);
        const { error } = await physcad.features.get(id);
        if (error) throw new Error(error);
      }
    } catch (e) {
      for (const undo of back.reverse()) await undo().catch(() => {});
      throw e;
    }
    if (!trial) await refreshCuts(); // others may be trimmed to these
    return { ids: items.map((item) => item.id) };
  }),
});
physcad.commands.register({
  id: "frameTrims",
  title: "Frame Trims",
  description: "The trims of these frames, as framesTrim takes them: { id, name, cuts: [{ by } or { target, flip, bounds, seen }, each with text, state] }. state is ok, gone (what it was trimmed by or to was deleted: the trim stays where that was) or off (there's nothing to cut there now).",
  params: { type: "object", properties: { ids: { type: "array", items: { type: "string" }, description: "Feature ids" } }, required: ["ids"], additionalProperties: false },
  run: async ({ ids }) => {
    const { features } = await readDocument(), frames = [];
    for (const f of ids.map((id) => features.find((x) => x.id === id))) {
      if (!f?.params) continue;
      const cuts = [];
      for (const { trim, ...cut } of f.params.cuts ?? []) {
        const names = cut.by?.map((id) => features.find((x) => x.id === id)?.name), text = names ? names.every(Boolean) && names.join(", ") : await targetText(cut.target);
        cuts.push({ ...cut, text: text || (names ? names.map((name) => name ?? physcad.tx("a deleted frame")).join(", ") : physcad.tx("Deleted {0}", cut.target.type)), state: !text ? "gone" : trim ? "ok" : "off" });
      }
      frames.push({ id: f.id, name: f.name, cuts });
    }
    return { frames };
  },
});
/** What a target is called; null: it isn't in the model any more. */
async function targetText(target) {
  if (PLANES[target.plane]) return physcad.tx("{0} plane", target.plane);
  if (target.type === "plane") return (await physcad.model.document()).timeline.find((f) => f.id === target.plane)?.name ?? null;
  if (!(await seeTarget(target).catch(() => null))) return null;
  const { name } = await physcad.commands.run("inspect.body", { body: target.body });
  return target.type === "face" ? physcad.tx("Face \u00b7 {0}", name) : physcad.tx("Edge \u00b7 {0}", name);
}
physcad.commands.register({
  id: "frameTrimAt",
  title: "Where Frames Are Trimmed",
  description: "Used by the panel: which of these frames would be trimmed by others (by) or to a target: { target, seen, text, fits: ids, misses: [{ id, why }] }.",
  params: {
    type: "object",
    properties: {
      ids: { type: "array", items: { type: "string" } }, by: { type: "array", items: { type: "string" } }, target: { type: "object" },
      seen: { type: "object", description: "Where the target is, for a construction plane" }, flip: { type: "boolean" }, bounds: { type: "boolean" },
    },
    required: ["ids"],
  },
  run: async ({ ids, by, target: given, seen: known, flip, bounds }) => {
    const { features } = await readDocument(), fits = [], misses = [], sort = (id, { trim, why }) => (trim ? fits.push(id) : misses.push({ id, why: WHY[why]() }));
    if (by) {
      for (const id of ids) { const { params, f } = await toTrim(id, features); sort(id, await cutBy(id, f, params, checkedBy(by, id, features), features)); }
      return { fits, misses };
    }
    const target = checkedTarget(given), seen = target.type === "plane" && known ? known : await seeTarget(target, bounds);
    for (const id of ids) {
      const { params, f } = await toTrim(id, features);
      if (target.body && featureOf(target.body) === id) misses.push({ id, why: physcad.tx("that is on it") });
      else sort(id, cutTo(f, params, { flip, bounds, seen }));
    }
    return { target, seen, text: await targetText(target), fits, misses };
  },
});
physcad.commands.register({
  id: "frameTrimsRefresh",
  title: "Refresh Frame Trims",
  description: "Trim every trimmed frame again to where what it's trimmed by or to is now. PhysCAD doesn't do that by itself when something is moved.",
  run: async () => { await physcad.features.endPreview(); return { ids: await refreshCuts() }; },
});

// ---- Previewing changes to several at once. PhysCAD previews a change to one feature at a time, so that one, `host`, shows the
// others that change as bodies of its own, over what they are now. Its joint, if it has one, moves only its first body: that one's placed from there.
const HOME = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const within = ({ o, x, y, z }, pose) => {
  const turned = (v) => [x, y, z].map((axis) => dot(axis, v));
  return { o: turned(minus(pose.o, o)), x: turned(pose.x), y: turned(pose.y), z: turned(pose.z) };
};
/** Where an extrusion is now; null: not known. */
async function poseNow(id, features) {
  const f = features.find((x) => x.id === id);
  if (!f) throw new Error(physcad.tx("That extrusion isn't in the model any more"));
  if (!jointOf(features, id)) return f.params.poses?.[0] ?? HOME;
  const placed = await placementOf(id, features), [on] = placed ? await placements(checked(f.params), placed).catch(() => []) : [];
  return on ? poseOn(on.target) : null;
}
/** The frames of a list as framesPreview and framesUpdate are given them, by id, or by index in `items` for new ones: checked. */
function checkedOrder(order, items) {
  const fits = (k) => (typeof k === "number" ? !!items[k] && !items[k].id : typeof k === "string");
  if (!Array.isArray(order) || !order.every(fits) || new Set(order).size !== order.length) throw new Error(physcad.tx("The order must have each frame's id once, or a new one's index in items"));
  return order;
}
async function previewFrames(host, items, { corner, order }) {
  const { features } = await readDocument(), paramsOf = (id) => features.find((f) => f.id === id)?.params;
  const shapes = await Promise.all(items.map(async (item) => {
    const args = await withSection(item), params = checked(args);
    if (!args.picks) return { id: args.id, own: params, pose: await poseNow(args.id, features) };
    const { target, own } = await onlyPlace(params, args);
    return { id: args.id, own: plainOwn(own), pose: poseOn(target), moved: true };
  }));
  // The rest of those that are joined with them can change too.
  const sets = corner ? [{ type: checkedCorner(corner), ids: checkedOrder(order, items) }] : setsOf(items.map((item) => item.id), features);
  for (const { type, ids } of sets) {
    const members = await Promise.all([...ids].map(async (id) => (typeof id === "number" ? shapes[id] : shapes.find((s) => s.id === id))
      ?? { id, pose: await poseNow(id, features), own: plainOwn(paramsOf(id)) }));
    for (const [i, trims] of joinAll(members, type).entries()) {
      const one = members[i];
      if (trims.length) one.own = { ...one.own, trims };
      if (!shapes.includes(one) && JSON.stringify(trims) !== JSON.stringify(paramsOf(one.id).trims ?? [])) shapes.push(one);
    }
  }
  for (const s of shapes) if (paramsOf(s.id)?.cuts) s.own = withCuts(s.own, await recut(paramsOf(s.id).cuts, s.own, s.pose, features, s.id));
  const old = paramsOf(host), from = await poseNow(host, features), joint = jointOf(features, host);
  const main = shapes.find((s) => s.id === host) ?? { own: withCuts(withCorners(plainOwn(old), null, old.trims ?? []), old.cuts) }, others = shapes.filter((s) => s !== main);
  const place = !main.moved || !main.pose ? null : !joint ? main.pose : from && within(from, main.pose);
  const extras = others.filter((s) => s.pose).map(({ own, pose }) => ({ ...pose, shape: own }));
  const poses = place || extras.length ? [place ?? old.poses?.[0] ?? HOME, ...extras] : old.poses;
  const kept = Object.fromEntries(["placed", "corners"].filter((k) => old[k]).map((k) => [k, old[k]]));
  const shown = compact({ ...main.own, ...(poses ? { poses } : {}), ...kept });
  await physcad.features.update(host, shown, { preview: true });
  return { shown, unseen: others.length - extras.length + (main.moved && !place ? 1 : 0) };
}
const ORDERED = {
  corner: { type: "string", enum: CORNERS, description: "How the frames in order are joined where they meet, as for aluminumExtrusionGenerator. Without it, frames stay joined as they are" },
  order: { type: "array", items: { type: ["string", "integer"] }, description: "With corner: every frame to join, the first the highest: ids, and for new ones their index in items" },
};
physcad.commands.register({
  id: "framesPreview",
  title: "Preview Frame Changes",
  description: "Used by the panel: show what framesUpdate would make of these items, as a preview of the extrusion `host`.",
  params: { type: "object", properties: { host: { type: "string" }, items: { type: "array", items: { type: "object" } }, ...ORDERED }, required: ["host", "items"] },
  run: ({ host, items, ...corners }) => previewFrames(host, items, corners),
});
async function updateFrames({ items, group, corner, order }, following = false) {
  const all = await Promise.all(items.map(withSection)), params = all.map(checked), ids = []; // nothing is changed if one is wrong
  if (group) groupById((await readGroups()).groups, group);
  for (const [i, item] of all.entries()) if (item.picks) await (item.id ? onlyPlace : placements)(params[i], item);
  const { features } = await readDocument();
  if (corner) {
    checkedCorner(corner);
    if (checkedOrder(order, items).some((id) => typeof id === "string" && !features.some((f) => f.id === id && f.params))) throw new Error(physcad.tx("That extrusion isn't in the model any more"));
  }
  const sets = corner ? [] : setsOf(items.map((item) => item.id), features), made = new Map();
  await physcad.features.endPreview();
  try {
    for (const [i, item] of all.entries()) {
      if (item.id) { await changeFrame(params[i], item, following); continue; }
      const own = await place(params[i], { ...item, corner: undefined });
      made.set(i, own[0]);
      ids.push(...own);
    }
    if (corner) sets.push({ type: corner, ids: order.map((k) => (typeof k === "number" ? made.get(k) : k)) });
    for (const { type, ids: joined } of sets) await joinFrames(joined, type);
    await refreshCuts();
    if (group && ids.length) await changeGroup(group, { add: ids });
  } catch (e) {
    // New ones are made again when it's tried again.
    for (const id of ids) await deleteFrame(id).catch(() => {});
    throw e;
  } finally { await tidyTiles([group], items.map((item) => item.id)); }
  return { ids };
}
physcad.commands.register({
  id: "framesUpdate",
  title: "Change Frames",
  description: "Change several extrusions, and add new ones to their group, as one undo step. Each item is as aluminumExtrusionGenerator takes it: with an id it changes that extrusion, without one it's placed on its picks.",
  params: {
    type: "object",
    properties: { items: { type: "array", items: { type: "object" } }, group: { type: "string", description: "The frame group (an id from frameGroups) new ones go in" }, ...ORDERED },
    required: ["items"],
  },
  run: (args) => updateFrames(args),
});

// ---- Following what frames are placed on. A joint keeps a frame on its body, but nothing in PhysCAD tells a plugin that a sketch or a length
// has changed. So frames are placed again on what is kept in `placed`: those of a sketch when that's closed, and all of them with framesRefresh.
/** Whether a frame isn't where, or as long as, what it's placed on says now. It throws if that's gone. */
async function isBehind({ id, params }, features) {
  const { target, own } = await onlyPlace(checked(params), { ...params.placed, id }), off = (a, b) => Math.abs(a - b) > 1e-4;
  if (off(own.length, params.length)) return true;
  const joint = jointOf(features, id), pose = poseOn(target), was = params.poses?.[0] ?? HOME;
  if (!target.b) return !!joint || ["o", "x", "y", "z"].some((k) => !near(pose[k], was[k]));
  // One whose joint was deleted was let go on purpose. On anything but a sketch, the joint follows by itself.
  if (!joint || !params.placed.picks[0].sketch) return false;
  const { offset, turn } = followed(joint, target, params.placed.joint);
  return ["body", "face"].some((k) => target.b.face[k] !== joint.b?.face?.[k]) || !near(offset, joint.offset ?? [0, 0, 0]) || off(Math.cos((turn - (joint.turn ?? 0)) * Math.PI / 180), 1);
}
physcad.commands.register({
  id: "framesRefresh",
  title: "Refresh Frames",
  description: "Place frames again on the sketch lines and points, edges and faces they were placed on, where those are now, with the lengths taken from them, their corners and their trims. As one undo step. ids: the frames that changed. missed: those that couldn't be, as what they're on is gone, say: { id, name, why }. They stay as they are.",
  params: {
    type: "object",
    properties: { sketches: { type: "array", items: { type: "string" }, description: "Only the frames placed on these sketches (feature ids), and what goes with them (default: all frames)" } },
    additionalProperties: false,
  },
  run: ({ sketches }) => inTurn(async () => {
    const { features } = await readDocument(), mine = new Set((await physcad.features.list()).map((f) => f.id)), items = [], missed = [];
    for (const f of features) {
      const on = mine.has(f.id) && !f.suppressed && f.params?.placed?.picks?.[0];
      if (!on || (sketches && !sketches.includes(on.sketch))) continue;
      try { if (await isBehind(f, features)) items.push({ ...plainOwn(f.params), ...f.params.placed, id: f.id }); }
      catch (e) { missed.push({ id: f.id, name: f.name, why: e.message }); }
    }
    const ids = items.map((item) => item.id);
    if (items.length) await updateFrames({ items }, true);
    else if (!sketches) {
      await physcad.features.endPreview();
      ids.push(...await refreshCuts());
    }
    return { ids, missed };
  }),
});
// The sketches of a document as they were when one of them was opened, by the document's id. One can be left open while another document is in front.
const drawn = new Map();
const sketchesOf = (features) => new Map(features.filter((f) => f.type === "sketch").map((f) => [f.id, JSON.stringify(f)]));
async function followSketches(workspace) {
  const { id: doc } = await physcad.document.current(), was = drawn.get(doc);
  if (workspace === "sketch") {
    if (!was) drawn.set(doc, sketchesOf((await readDocument()).features));
    return;
  }
  if (!was || workspace !== "model") return;
  drawn.delete(doc);
  const { features } = await readDocument(), now = sketchesOf(features);
  // Others can have changed with it: those with its lines projected in them.
  const sketches = [...was.keys()].filter((id) => now.get(id) !== was.get(id));
  if (!features.some((f) => sketches.includes(f.params?.placed?.picks?.[0]?.sketch))) return;
  if ((await triedFrames()).length) await physcad.commands.run("framesTrimBack", {}, { docId: doc });
  const { missed } = await physcad.commands.run("framesRefresh", { sketches }, { docId: doc });
  // Only what went just now: it was said before of any others.
  const gone = missed.filter(({ id }) => {
    const { sketch, id: entity, ref } = features.find((f) => f.id === id).params.placed.picks[0];
    return JSON.parse(was.get(sketch)).entities?.some((e) => e.id === (entity ?? ref?.e));
  });
  if (gone.length) await physcad.ui.toast(notFollowed(gone), "warning");
}
const notFollowed = (missed) => physcad.tx(missed.length === 1 ? "{0} stayed as it was: {1}" : "{0} stayed as they were: {1}", missed.map((f) => f.name).join(", "), missed[0].why);
let following = Promise.resolve(); // one at a time
physcad.events.on("workspaceChanged", ({ workspace }) => {
  following = following.then(() => followSketches(workspace)).catch((e) => physcad.ui.toast(e.message, "error")).catch(() => {});
});

// What an extrusion is placed on: { picks, direction, turn, revolve, matchLength }. One made before that was kept with it is looked up: an
// origin plane or a sketch's curve that puts it just where it is, or the face its joint holds it to. null: not known.
async function placementOf(id, features) {
  const { params } = features.find((f) => f.id === id), joint = jointOf(features, id);
  if (params.placed) return params.placed;
  if (joint) {
    const { face, edge, at } = joint.b ?? {}, { z } = joint.a.frame;
    if (at !== "face" || !face || edge || joint.offset?.some(Boolean)) return null;
    return { picks: [{ type: "face", ...face }], direction: z[2] > 0.5 ? "out" : z[2] < -0.5 ? "in" : "flat", turn: joint.turn ?? 0 };
  }
  if (!params.poses) return { picks: [{ type: "plane", plane: "XY" }], direction: "out", turn: 0 };
  const [pose] = params.poses, curves = features.filter((f) => f.type === "sketch").flatMap((s) => (s.entities ?? [])
    .filter((e) => ["line", "arc", "circle"].includes(e.kind) && !e.construction).map((e) => ({ type: "entity", sketch: s.id, id: e.id })));
  const planes = Object.keys(PLANES).map((plane) => ({ type: "plane", plane }));
  for (const direction of ["flat", "out", "in"]) for (const pick of [...curves, ...planes]) {
    const found = await placements(params, { picks: [pick], direction }).catch(() => []); // a sketch with an error, say
    for (const { target } of found) {
      if (target.b || !near(target.at, pose.o)) continue;
      const lies = direction === "flat" ? pose.z : pose.x;
      const turn = Math.round(Math.atan2(dot(lies, cross(target.z, target.x)), dot(lies, target.x)) * 180 / Math.PI * 1e4) / 1e4 + 0;
      const same = poseOn({ ...target, orient: { ...target.orient, turn } });
      if (["x", "y", "z"].every((k) => near(same[k], pose[k]))) return { picks: [pick], direction, turn, matchLength: Math.abs((target.length ?? -1) - params.length) < 1e-4 };
    }
  }
  return null;
}
physcad.commands.register({
  id: "framePlacements",
  title: "Frame Placements",
  description: "Extrusions with their settings and what each is placed on: { id, name, params, placed }. placed is { picks, direction, turn, revolve, matchLength } as for aluminumExtrusionGenerator, or null if that isn't known.",
  params: { type: "object", properties: { ids: { type: "array", items: { type: "string" }, description: "The extrusions' feature ids" } }, required: ["ids"] },
  run: async ({ ids }) => {
    const { features } = await readDocument(), frames = [];
    for (const f of ids.map((id) => features.find((x) => x.id === id))) if (f) frames.push({ id: f.id, name: f.name, params: f.params, placed: await placementOf(f.id, features) });
    return { frames };
  },
});

// ---- The panel's preview: a feature that shows but isn't in the document (a draft). PhysCAD takes it away by itself when the model
// changes, Undo is used, a tool starts, another document comes in front or the panel closes.
const drafts = async () => (await physcad.features.list()).filter((f) => f.params.draft).map((f) => f.id);
const wholeDocument = async () => JSON.stringify(await physcad.commands.run("document.getJson", {}));
let tool = null; // PhysCAD's tool in use
physcad.events.on("toolChanged", (e) => { tool = e.tool; });
// Up to version 1.0 the preview was a real feature, so a document saved while it showed has one in it. Looked for once in each document.
const looked = new Set();
async function deleteSavedDrafts() {
  const { id: doc } = await physcad.document.current();
  if (looked.has(doc)) return;
  if ((await drafts()).length) {
    const { features } = await readDocument(); // this hasn't what is only shown
    for (const f of features) if (f.params?.draft) await physcad.commands.run("timeline.delete", { id: f.id });
  }
  looked.add(doc);
}
// One at a time: PhysCAD shows one preview, and one asked for while Create runs would be gone with its next change.
let drafting = Promise.resolve();
const inTurn = (fn) => (drafting = drafting.catch(() => {}).then(fn));

let panelOpen = false;
physcad.events.on("panelOpened", ({ panel }) => {
  if (panel !== "panel") return;
  panelOpen = true;
  inTurn(deleteSavedDrafts).catch(() => {}); // no document is open, say
});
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
    },
  },
  run: (args) => inTurn(async () => {
    await deleteSavedDrafts();
    const shown = await showDraft(args);
    if (!shown.id || panelOpen) return shown;
    await physcad.features.endPreview(); // it closed meanwhile
    return { ...shown, id: null };
  }),
});
// The axes a new sketch gets on a face or construction plane: only PhysCAD knows, so one is made and undone.
// It's a command of its own because a change made after an undo in one command joins the person's last step.
physcad.commands.register({
  id: "sketchFrame",
  title: "Aluminum Extrusion Sketch Axes",
  description: "Used by the panel: a new sketch's origin, xDir and normal on a plane, or null.",
  params: { type: "object", properties: { plane: { description: "As for extrusionSketch" } } },
  run: ({ plane }) => inTurn(() => sketchFrame(plane)),
});
async function sketchFrame(plane) {
  if (PLANES[plane]) return { origin: [0, 0, 0], xDir: PLANES[plane][0], normal: PLANES[plane][1] };
  if (tool) return null;
  if (plane.face) {
    const { faces } = await physcad.commands.run("inspect.body", { body: plane.body });
    if (faces.find((f) => f.name === plane.face)?.surface !== "plane") return null;
  }
  const on = plane.face ? { type: "face", face: plane, upright: true } : { type: "plane", plane };
  return planeFrame(on, () => physcad.commands.run("edit.undo", {}));
}
/** The axes of a sketch made on something. `away` takes it away again, given its id. */
async function planeFrame(on, away) {
  const id = await addFeature({ type: "sketch", name: "Preview", plane: on });
  try { return (await physcad.commands.run("sketch.get", { sketch: id })).frame ?? null; }
  finally { await away(id); }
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
  const all = (await placements(params, args)).map(({ target, own }) => {
    const pose = poseOn(target);
    return { own, pose };
  });
  return joinAll(all, checkedCorner(args.corner)).map((trims, i) => {
    const { own, pose } = all[i];
    return pose && { ...pose, length: own.length, along: own.along, reference: own.reference, ...(trims.length ? { trims } : {}) };
  });
}
/** `id` is the preview's in the model, which can be another each time: null if nothing shows. `lost`: PhysCAD took it away at once. */
async function showDraft(given) {
  if (!physcad.features.supportsAddPreview) return { id: null, missing: 0 }; // an older PhysCAD, which would really add it
  const args = await withSection(given);
  const sketched = args.frame || args.sketch;
  if (!sketched && !args.picks?.length) { await physcad.features.endPreview(); return { id: null, missing: 0 }; }
  const params = checked(args), all = sketched ? await sketchPoses(args) : await bodyPoses(params, args);
  const poses = all.filter(Boolean).slice(0, 100);
  if (!poses.length) { await physcad.features.endPreview(); return { id: null, missing: all.length }; }
  // This replaces the one that shows. What it returns is only for changing the preview: its bodies go by the feature's own id.
  await physcad.features.add("extrusion", compact({ ...params, poses, draft: true }), { preview: true });
  const [id = null] = await drafts();
  return { id, missing: all.length - poses.length, ...(id ? {} : { lost: true }) };
}

// ---- Picking any line of a sketch that isn't open. With PhysCAD's usual selection filter, a click on a line of a closed
// shape takes the shape, and one on a circle its disc. Its Lines filter takes every line, but no faces. So the filter is
// set to lines for the panel only while a sketch shows that needs it, and put back after.

// Whether a sketch has lines, arcs or circles that the usual filter won't pick: those of a chain with no loose end.
function hasClosed(entities) {
  const drawn = entities.filter((e) => !e.construction);
  if (drawn.some((e) => e.kind === "circle")) return true;
  const left = new Set(drawn.filter((e) => e.a && e.b));
  const touch = (p, q) => Math.abs(p[0] - q[0]) < 1e-5 && Math.abs(p[1] - q[1]) < 1e-5;
  const curves = [...left];
  while (left.size) {
    const chain = [left.values().next().value];
    left.delete(chain[0]);
    let loose = false;
    for (const e of chain) for (const end of [e.a, e.b]) {
      const others = curves.filter((o) => o !== e && (touch(end, o.a) || touch(end, o.b)));
      if (!others.length && !touch(e.a, e.b)) loose = true;
      for (const o of others) if (left.delete(o)) chain.push(o);
    }
    if (!loose) return true;
  }
  return false;
}
// Whether such a sketch shows. PhysCAD hides a sketch once a feature is made from it, unless told to show it.
function closedShows({ features, components, bodyProps = {}, activeSketch }) {
  if (activeSketch) return false; // an open sketch has picking of its own
  const shown = (id) => { const c = components.find((x) => x.id === id); return !c || (c.visible !== false && (!c.parent || shown(c.parent))); };
  const used = (id) => features.some((f) => !["sketch", "joint", "plane", "plugin"].includes(f.type) && JSON.stringify(f).includes(`"sketch":"${id}"`));
  return features.some((f) => f.type === "sketch" && !f.suppressed && shown(f.component)
    && (bodyProps[f.id]?.visible ?? !used(f.id)) && hasClosed(f.entities ?? []));
}

let linesOnly = false, filtering = Promise.resolve(); // whether the filter was set here; one at a time
async function filterLines(on) {
  if (on) {
    const { activeSketch, timeline } = await physcad.model.document();
    // The whole document can be big, so it's read only if there's a sketch.
    on = !activeSketch && timeline.some((f) => f.type === "sketch")
      && closedShows(JSON.parse((await physcad.commands.run("document.getJson", {})).json));
  }
  // A plugin can't read the filter, so it always goes back to all, the usual one. It's set only when this turns on or off:
  // one that the person chooses meanwhile stays.
  if (on && !linesOnly) {
    await physcad.storage.set("linesOnly", true); // PhysCAD keeps the filter when it's closed: see below
    await physcad.commands.run("select.line", {});
    linesOnly = true;
  } else if (!on && linesOnly) {
    await physcad.commands.run("select.all", {});
    linesOnly = false;
    await physcad.storage.set("linesOnly", false);
  }
  return { lines: linesOnly };
}
physcad.commands.register({
  id: "pickLines",
  title: "Pick Sketch Lines",
  description: "Used by the panel: while on, PhysCAD's selection filter is set to lines whenever a sketch shows whose lines couldn't be picked otherwise. Off sets it back to all.",
  params: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"] },
  run: ({ on }) => (filtering = filtering.catch(() => {}).then(() => filterLines(on))),
});
// PhysCAD was closed, or the plugin stopped, before the filter was put back.
(async () => {
  if (!(await physcad.storage.get("linesOnly"))) return;
  linesOnly = true;
  await physcad.commands.run("pickLines", { on: false });
})().catch(() => {});

physcad.events.on("panelClosed", ({ panel }) => {
  if (panel !== "panel") return;
  panelOpen = false;
  physcad.commands.run("pickLines", { on: false }).catch(() => {});
});
// The plugin was stopped, or loaded again, with trims being tried.
mayBeTried().catch(() => {});

// Adds an extrusion at the origin along +Z, or one jointed to each thing picked (`picks`) or, given
// `id`, changes one. `preview` shows a change without keeping it.
physcad.commands.register({
  id: "aluminumExtrusionGenerator",
  title: "Aluminum Extrusion",
  description: "Generate a T-slot or V-slot aluminum extrusion running along +Z, its reference point on the origin; or, with picks, one placed by that point on each thing picked, rigidly jointed if that is on a body. With section, it's a standard steel tube, pipe or PVC pipe, or a profile drawn in a sketch, instead. They go in the active component. New extrusions are Aluminum 6061-T6 unless given an alloy; others get their section's material. The profiles from extrusionProfiles have a part number, which the part gets, with its alloy and finish in the part's description.",
  params: {
    type: "object",
    properties: {
      profile: { type: "string", enum: ["t", "v"], description: "Slot type: t for T-slot, v for V-slot (default t)" },
      series: { type: "string", enum: Object.keys(SERIES), description: "Cell size, mm (default 20). 10 and 15 are 10 and 15 mm; 10in and 15in are the fractional (inch-based) 10 and 15 series, 1 and 1.5 in, such as 1010 and 1515, which are T-slot only and have no C-beam" },
      columns: { type: "integer", minimum: 1, maximum: 4, description: "Cells along X (default 1, or 4 for a C-beam, which needs at least 3)" },
      rows: { type: "integer", minimum: 1, maximum: 4, description: "Cells along Y (default 1). Not with cBeam" },
      cBeam: { type: "boolean", description: "Make a C-beam, instead of giving rows: 2 cells high, with a channel in its +Y side between the first and last column (default false)" },
      section: { description: "Another profile instead of profile, series, columns, rows, cBeam and bore: the id of one from extrusionProfiles or frameProfiles, or a whole one as frameProfile gives it" },
      alloy: { type: "string", enum: Object.keys(ALLOYS).filter((a) => a !== "FRP"), description: "What an extrusion is made of (default 6005A-T61 for one from extrusionProfiles)" },
      finish: { type: "string", enum: Object.keys(FINISHES), description: "An extrusion's finish (default anodized for one from extrusionProfiles)" },
      color: { type: "string", description: "With finish anodized: silver (default), black, blue or a color code such as #2f6fde. With powder coat: a color code" },
      length: { type: "number", description: "Length, mm (default 100)" },
      bore: { type: "number", description: "Center bore diameter, mm; 0 for none (default: the series' own)" },
      reference: { type: "array", items: { type: "number" }, description: "The profile's point [x, y] that is placed, mm from its center (default [0, 0])" },
      along: { type: "string", enum: ["start", "middle", "end"], description: "Where along the length that point is (default start)" },
      picks: { type: "array", items: { type: "object" }, description: "Place on these, as selection.get gives them: faces, edges, corners (vertex), sketch lines, arcs and circles (entity), sketch points, origin planes. A face given with edges or corners says which way is out. Each may have an orient of its own: { direction, turn, revolve, along }, any of them in place of the one given for all. Their order counts for corner" },
      edgePoint: { type: "string", enum: ["start", "middle", "end"], description: "With edges or sketch lines in picks: which point of it the extrusion is placed on (default: with direction flat on a straight one, the same as along; otherwise the middle, or the center of a round one)" },
      direction: { type: "string", enum: ["out", "in", "flat"], description: "With picks: runs out of the face, into it, or flat along it, and along a picked edge or sketch line, with its +Y side out (default out)" },
      turn: { type: "number", description: "With picks: turn about the way out, degrees (default 0). With direction flat that swings it round the point it's placed by" },
      revolve: { type: "number", description: "With picks: revolve it about its own length, degrees (default 0)" },
      matchLength: { type: "boolean", description: "With picks: on straight edges and sketch lines, use their own length instead of length; with direction flat it runs end to end (default false)" },
      id: { type: "string", description: "An extrusion feature to change, instead of adding one. It stays where it is unless picks gives one thing to place it on" },
      preview: { type: "boolean", description: "With id: show the change without keeping it" },
      corner: { type: "string", enum: CORNERS, description: "With picks, how the frames are joined where they meet; all are extended to meet. butt: the one picked first runs through and the other stops, cut flat, against it; coped: the same, cut to fit round it; miter: both are cut at half the angle between them. One that ends partway along another always stops against that. none (default): they keep their length" },
      group: { type: "string", description: "Without id: put the new extrusions in this frame group (an id from frameGroups), or \"new\" for a group of their own, which takes at least two" },
      groupName: { type: "string", description: "With group \"new\": what to call it (default: Frame group 1, 2...)" },
    },
    additionalProperties: false,
  },
  run: (given) => inTurn(async () => {
    const args = await withSection(given), params = checked(args);
    if (args.id) {
      if (args.preview) {
        await previewFrames(args.id, [args], {});
        return { id: args.id, ...params };
      }
      const { corners } = (await physcad.features.get(args.id)).params ?? {}, changed = await changeFrame(params, args).finally(() => tidyTiles([], [args.id]));
      if (corners) for (const { type, ids } of setsOf([args.id], (await readDocument()).features)) await joinFrames(ids, type);
      await refreshCuts();
      const { error } = await physcad.features.get(args.id);
      if (error) throw new Error(error);
      await physcad.storage.set("last", plainOwn(changed));
      return { id: args.id, ...changed };
    }
    if (args.group && args.group !== "new") groupById((await readGroups()).groups, args.group);
    if (args.picks) {
      await physcad.features.endPreview();
      const ids = await place(params, args);
      await physcad.storage.set("last", params);
      return { ids, ...(await groupNew(ids, args)), ...params };
    }
    const id = await physcad.features.add("extrusion", params);
    const { error } = await physcad.features.get(id);
    if (error) throw new Error(error);
    await dress([id], params);
    await physcad.storage.set("last", params);
    return { id, ...(await groupNew([id], args)), ...params };
  }),
});
// Groups frames just made: { group: its id }, or null for a new group of only one, which can't be.
async function groupNew(ids, { group, groupName }) {
  if (!group) return {};
  const id = group !== "new" ? await changeGroup(group, { add: ids }) : ids.length > 1 ? await createGroup(ids, groupName) : null;
  await tidyTiles([id]);
  return { group: id };
}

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

// Draws the profile's outline, its channels' center points and its outer corners in a sketch, its reference point on the sketch's
// origin or on each of the points given. The panel works out the curves (with build.js, which this script can't load).
physcad.commands.register({
  id: "extrusionPart",
  title: "Extrusion Part Number",
  description: "The part number and description that aluminumExtrusionGenerator would give an extrusion with these settings, as { number, description }, or null for one that gets none.",
  params: { type: "object", description: "As aluminumExtrusionGenerator takes them" },
  run: async (args) => partOf(checked(await withSection(args))),
});
physcad.commands.register({
  id: "extrusionSketch",
  title: "Aluminum Extrusion Sketch",
  description: "Used by the panel: draw an extrusion profile's curves, channel centers and outer corners in a new sketch (plane) or at points of an existing one (sketch, points).",
  params: {
    type: "object",
    properties: {
      curves: { type: "array", items: { type: "object" }, description: "{line:[a,b]}, {arc:[start,through,end]} or {circle:[x,y,r]}, mm" },
      channels: { type: "array", items: { type: "array", items: { type: "number" } }, description: "Sketch points to draw with the curves: the channels' centers [x, y], mm" },
      corners: { type: "array", items: { type: "array", items: { type: "number" } }, description: "More of those: the corners [x, y] of the box round the profile that no curve ends at, mm" },
      reference: { type: "array", items: { type: "number" }, description: "The profile's point [x, y] put on each target (default [0, 0])" },
      plane: { description: "New sketch: XY, XZ, YZ, a construction plane's id or {body, face}" },
      sketch: { type: "string", description: "Existing sketch's id, instead of plane" },
      points: { type: "array", items: { type: "object" }, description: "With sketch: point refs {e, p} to place at" },
    },
  },
  run: (given) => inTurn(async () => {
    const args = await withSection(given), params = checked(args), { profile, cBeam, section } = params;
    const { curves = [], channels = [], corners = [], reference: [rx, ry] = [0, 0], plane = "XY", points = [] } = args;
    let id = args.sketch, targets = [[0, 0]];
    if (id) {
      if (!points.length) throw new Error(physcad.tx("Pick at least one point in the sketch"));
      const { entities } = await physcad.commands.run("sketch.get", { sketch: id });
      targets = pointsAt(entities, points);
    } else {
      ({ id } = await physcad.commands.run("sketch.create", { plane }));
      const name = `${section ? section.name.replace("T-slot extrusion", "T-slot") : `${profile === "v" ? "V-slot" : "T-slot"}${cBeam ? " C-beam" : ""} ${sizeName(params)}`} sketch`;
      await physcad.commands.run("feature.rename", { id, name });
    }
    if (curves.length) {
      const entities = targets.flatMap(([x, y]) => {
        const move = (p) => [p[0] + x - rx, p[1] + y - ry];
        return curves.map((c) => c.line ? { kind: "line", a: move(c.line[0]), b: move(c.line[1]) }
          : c.arc ? { kind: "arc", a: move(c.arc[0]), m: move(c.arc[1]), b: move(c.arc[2]) }
          : { kind: "circle", c: move(c.circle), r: c.circle[2] });
      });
      // Not where there's a point already: one picked, or a channel or corner of the profile next to it.
      const taken = args.sketch ? [...targets] : [];
      for (const [x, y] of targets) for (const c of [...channels, ...corners]) {
        const p = [c[0] + x - rx, c[1] + y - ry];
        if (taken.some((t) => Math.hypot(t[0] - p[0], t[1] - p[1]) < 1e-6)) continue;
        taken.push(p);
        entities.push({ kind: "point", p });
      }
      await physcad.commands.run("edit.applyOps", { ops: [{ op: "addSketchEntities", sketch: id, entities }] });
    }
    await physcad.storage.set("last", params);
    return { sketch: id, profiles: curves.length ? targets.length : 0 };
  }),
});

// ---- Frame groups. Each is one of PhysCAD's Rigid Groups, tagged as made here, so it has a row in the browser's Other
// tab, in a folder of this plugin's. PhysCAD keeps what it holds; nothing else is stored. It can be changed there too, so
// it may hold parts that aren't frames: those are kept.
const GROUP_TAG = "physcad-frames";

// Every frame in the document, and every group with its frames. missing: how many parts it held that were deleted, which
// PhysCAD shows as an error. A frame held through its whole component is `fixed`: it can't be taken out by itself.
async function readGroups() {
  const [doc, made] = [await physcad.model.document(), await physcad.features.list()];
  const bodies = new Map(doc.bodies.map((b) => [b.id, b])), parents = new Map(doc.components.map((c) => [c.id, c.parent]));
  const inside = (component, held) => !!component && (held.includes(component) || inside(parents.get(component), held));
  const frames = made.filter((f) => !f.params.draft && bodies.has(f.id)).map((f) => ({ id: f.id, name: f.name, profile: bodies.get(f.id).name }));
  const groups = doc.timeline.filter((f) => f.group && f.tag === GROUP_TAG).map(({ id, name, members }) => {
    const { bodies: held = [], components = [] } = members ?? {}, left = held.filter((b) => bodies.has(b)), whole = components.filter((c) => parents.has(c));
    const own = frames.flatMap((f) => left.includes(f.id) ? [f] : inside(bodies.get(f.id).component, whole) ? [{ ...f, fixed: true }] : []);
    return {
      id, name, frames: own, bodies: left, components: whole,
      others: left.filter((b) => !frames.some((f) => f.id === b)).length + whole.length,
      missing: held.length - left.length + components.length - whole.length,
    };
  });
  return { groups, frames, single: frames.filter((f) => !groups.some((g) => g.frames.some((x) => x.id === f.id))) };
}

function groupById(groups, id) {
  const group = groups.find((g) => g.id === id);
  if (!group) throw new Error(physcad.tx("That frame group isn't in the model any more"));
  return group;
}

// These frames, checked: each is one of this plugin's and in no group yet.
function ungrouped({ groups, frames }, ids) {
  return [...new Set(ids)].map((id) => {
    const frame = frames.find((f) => f.id === id), group = groups.find((g) => g.frames.some((f) => f.id === id));
    if (!frame) throw new Error(physcad.tx("Only frames made with this plugin can be grouped"));
    if (group) throw new Error(physcad.tx("{0} is already in {1}: take it out of that first", frame.name, group.name));
    return id;
  });
}

async function createGroup(ids, name) {
  const all = await readGroups(), bodies = ungrouped(all, ids);
  if (bodies.length < 2) throw new Error(physcad.tx("A group needs at least two frames"));
  let n = all.groups.length + 1;
  const numbered = () => physcad.tx("Frame group {0}", n);
  while (all.groups.some((g) => g.name === numbered())) n++;
  const { id } = await physcad.commands.run("assembly.rigidGroup", { bodies, name: name?.trim() || numbered(), tag: GROUP_TAG });
  const folder = physcad.tx("Frames"), items = [`g:${id}`];
  const { otherFolders = [] } = JSON.parse((await physcad.commands.run("document.getJson", {})).json);
  const own = otherFolders.find((f) => f.name === folder);
  if (own) await physcad.commands.run("browser.moveToOtherFolder", { items, folder: own.id });
  else await physcad.commands.run("browser.newOtherFolder", { name: folder, items });
  return id;
}

async function changeGroup(id, { name, add = [], remove = [] }) {
  const all = await readGroups(), group = groupById(all.groups, id);
  const bodies = [...group.bodies.filter((b) => !remove.includes(b)), ...ungrouped(all, add)];
  if (remove.some((b) => !group.bodies.includes(b))) throw new Error(physcad.tx("That frame isn't in {0} by itself", group.name));
  if (add.length || remove.length || group.missing) {
    if (bodies.length + group.components.length < 2) throw new Error(physcad.tx("A group needs at least two frames: ungroup it instead"));
    // A group only finds what's before it in the timeline.
    const { timeline } = await physcad.model.document(), at = (f) => timeline.findIndex((x) => x.id === f);
    if (add.some((b) => at(featureOf(b)) > at(id))) await physcad.commands.run("timeline.move", { id, index: timeline.length - 1 });
    await physcad.commands.run("assembly.editRigidGroup", { id, bodies, components: group.components });
    await checkFeature(id);
  }
  if (name?.trim() && name.trim() !== group.name) await physcad.commands.run("feature.rename", { id, name: name.trim() });
  return id;
}

// ---- A group's tile. PhysCAD can show steps that are side by side in the timeline as one tile, which opens the Frames panel. A
// group's are its frames, their joints and the group's own step. What is made or changed later can be apart from them, so after each
// change they are brought together again, where nothing needs them to be in another order. Only they are moved, never other steps.

const idsIn = ({ component, name, ...step }) => new Set(JSON.stringify(step).match(/\w+/g));
/** Whether step b uses what step a made, going by the ids in it. */
const uses = (b, a) => b.component === a.id || idsIn(b).has(a.id);
/** Whether a step reaches whatever is there before it: a cut or a join that doesn't say of which bodies, or something done to a whole component. */
const reachesAll = (step, inside) => (!!step.operation && step.operation !== "new" && !step.targets?.length) || inside.some((c) => idsIn(step).has(c));

/** The order of the steps with these ones side by side, or null if that can't be. inside: the components they're in. tileOf: which other tile a step is in, if any. */
function sideBySide(steps, ids, inside, tileOf) {
  const own = steps.filter((f) => ids.includes(f.id)), start = steps.indexOf(own[0]), end = steps.indexOf(own.at(-1)) + 1;
  const range = steps.slice(start, end), others = range.filter((f) => !own.includes(f));
  let best = null;
  for (let k = 0; k <= others.length; k++) { // the first k of the others go before them, the rest after
    const [a, b] = [others[k - 1], others[k]];
    if (a && b && tileOf(a) && tileOf(a) === tileOf(b)) continue;
    let moved = 0;
    const fits = own.every((p) => {
      const at = range.indexOf(p), over = others.slice(0, k).filter((f) => range.indexOf(f) > at), back = others.slice(k).filter((f) => range.indexOf(f) < at);
      if (over.length || back.length) moved++;
      return ![...over, ...back].some((f) => reachesAll(f, inside)) && !over.some((f) => uses(f, p)) && !back.some((f) => uses(p, f));
    });
    if (fits && (!best || moved < best.moved)) best = { moved, after: (a ?? steps[start - 1])?.id };
  }
  if (!best) return null;
  const order = steps.map((f) => f.id).filter((id) => !ids.includes(id));
  order.splice(best.after ? order.indexOf(best.after) + 1 : 0, 0, ...own.map((f) => f.id));
  return order;
}
/** What moves these steps, one by one, to where they are in the new order. */
function movesTo(order, now, ids) {
  const ops = [];
  now = [...now];
  // Each goes right behind the one before it in the new order.
  for (const id of order.filter((x) => ids.includes(x))) {
    const from = now.indexOf(id), before = order[order.indexOf(id) - 1];
    now.splice(from, 1);
    const index = before ? now.indexOf(before) + 1 : 0;
    now.splice(index, 0, id);
    if (index !== from) ops.push({ op: "moveFeature", id, index });
  }
  return ops;
}
const tileOfGroup = (tiles, group) => tiles.find((t) => t.plugin?.id === physcad.plugin.id && (t.plugin.data?.group === group || t.items.includes(group)));

async function tidyTile(id) {
  const { features, featureGroups: tiles = [], components = [], rollback } = await readDocument();
  const group = (await readGroups()).groups.find((g) => g.id === id), tile = tileOfGroup(tiles, id);
  if (!group || tile?.locked || (rollback ?? null) !== null) return;
  // Not those that the person locked, or put in a tile of their own.
  const elsewhere = (f) => tiles.find((t) => t !== tile && t.items.includes(f.id))?.id;
  const parts = features.filter((f) => !f.locked && !elsewhere(f)
    && (f.id === id || group.frames.some((frame) => frame.id === f.id || jointOf(features, frame.id)?.id === f.id))).map((f) => f.id);
  const inside = new Set(), up = (c) => { if (c && !inside.has(c)) { inside.add(c); up(components.find((x) => x.id === c)?.parent); } };
  for (const f of features) if (parts.includes(f.id)) up(f.component);
  // All of them, or else as many as can be: the last ones first, as the group's own step is there.
  let ids, order = null;
  for (let size = parts.length; size > 1 && !order; size--) {
    for (let from = parts.length - size; from >= 0 && !order; from--) {
      ids = parts.slice(from, from + size);
      order = sideBySide(features, ids, [...inside], elsewhere);
    }
  }
  if (!order) return;
  const was = features.map((f) => f.id), moves = movesTo(order, was, ids);
  if (!moves.length && tile && String(tile.items) === String(ids)) {
    if (tile.name !== group.name) await physcad.timeline.updateGroup(tile.id, { name: group.name });
    return;
  }
  const failing = async () => (await physcad.model.document()).timeline.filter((f) => f.state === "error").map((f) => f.id), failed = await failing();
  const apart = (t) => t ? [{ op: "ungroupFeatures", id: t.id }] : [], run = (ops) => physcad.commands.run("edit.applyOps", { ops });
  await run([...apart(tile), ...moves, { op: "groupFeatures", ids, name: group.name, plugin: { panel: "panel", data: { group: id } } }]);
  if (moves.length && (await failing()).some((f) => !failed.includes(f))) {
    const now = await readDocument();
    await run([...apart(tileOfGroup(now.featureGroups ?? [], id)), ...movesTo(was, now.features.map((f) => f.id), ids)]);
  }
}
/** Tidies the tiles of these groups, and of the ones these frames are in. A tile only shows a group: without one it works as well. */
async function tidyTiles(ids, frames = []) {
  if (!physcad.timeline) return; // an older PhysCAD
  try {
    const { groups } = await readGroups();
    for (const { id } of groups.filter((g) => ids.includes(g.id) || g.frames.some((f) => frames.includes(f.id)))) await tidyTile(id);
  } catch (e) { console.warn(`The timeline tile wasn't updated: ${e.message}`); }
}

physcad.commands.register({
  id: "frameGroups",
  title: "Frame Groups",
  description: "List the frame groups, each with its frames, and `single`, the frames in no group. A frame's profile is its body's name, with its length. missing: how many parts of a group were deleted (frameGroupChange with only its id repairs it).",
  run: async () => {
    const { groups, single } = await readGroups();
    return { groups: groups.map(({ id, name, frames, others, missing }) => ({ id, name, frames, others, missing })), single };
  },
});
physcad.commands.register({
  id: "frameGroupCreate",
  title: "New Frame Group",
  description: "Group two or more frames made with this plugin. They then move as one, and the group is in the Frames folder of the browser's Other tab. A frame can be in one group only.",
  params: {
    type: "object",
    properties: { frames: { type: "array", items: { type: "string" }, minItems: 2, description: "Feature ids" }, name: { type: "string" } },
    required: ["frames"],
    additionalProperties: false,
  },
  run: async ({ frames, name }) => {
    const id = await createGroup(frames, name);
    await tidyTiles([id]);
    return { id };
  },
});
physcad.commands.register({
  id: "frameGroupChange",
  title: "Change Frame Group",
  description: "Rename a frame group, add frames to it or take some out. Parts of it that were deleted are dropped from it.",
  params: {
    type: "object",
    properties: {
      id: { type: "string", description: "The group's id" },
      name: { type: "string" },
      add: { type: "array", items: { type: "string" }, description: "Feature ids" },
      remove: { type: "array", items: { type: "string" }, description: "Feature ids" },
    },
    required: ["id"],
    additionalProperties: false,
  },
  run: async ({ id, ...changes }) => {
    await changeGroup(id, changes);
    await tidyTiles([id]);
    return { id };
  },
});
physcad.commands.register({
  id: "frameGroupDissolve",
  title: "Ungroup Frames",
  description: "Take a frame group away. Its frames stay.",
  params: { type: "object", properties: { id: { type: "string", description: "The group's id" } }, required: ["id"], additionalProperties: false },
  run: async ({ id }) => {
    groupById((await readGroups()).groups, id);
    const tile = physcad.timeline && tileOfGroup((await readDocument()).featureGroups ?? [], id);
    await physcad.commands.run("assembly.dissolve", { id });
    if (tile && !tile.locked) await physcad.commands.run("timeline.ungroup", { id: tile.id });
    return { id };
  },
});
physcad.commands.register({ id: "openGroups", title: "Frame Groups Panel", description: "Open the Frame groups panel.", run: () => physcad.ui.openPanel("groups") });
physcad.commands.register({ id: "openTrim", title: "Trim Frames Panel", description: "Open the Trim frames panel.", run: () => physcad.ui.openPanel("trim") });
// Both preview changes to frames and take what's picked, so only one of them is open at a time.
physcad.events.on("panelOpened", ({ panel }) => {
  const other = { panel: "trim", trim: "panel" }[panel];
  if (other) physcad.ui.closePanel(other).catch(() => {});
});
physcad.commands.register({ id: "open", title: "Frames", description: "Open the Frames panel.", run: () => physcad.ui.openPanel("panel") });

// One toolbar button: a click opens the Frames panel, and its menu has every panel. A PhysCAD without toolbar menus ignores
// `items`, so there each panel gets a button of its own. One without tooltips for menu items (0.9.51) gets them as labels.
const framesButton = { command: "open", tip: physcad.tx("Frames: generate frame assemblies from extruded profiles") };
const groupsButton = { command: "openGroups", tip: physcad.tx("Frame groups: group frames and see what each group holds"), icon: "src/icons/groups.svg" };
const trimButton = { command: "openTrim", tip: physcad.tx("Trim frames: cut frames by each other, or to a face, edge or plane"), icon: "src/icons/trim.svg" };
if (physcad.ui.supportsToolbarItems) {
  const item = ({ tip: long, ...button }, label, tip) => ({ ...button, ...(physcad.ui.supportsToolbarItemTips ? { label, tip } : { label: long }) });
  physcad.ui.addToolbarButton({
    ...framesButton,
    items: [
      item(framesButton, physcad.tx("Frames"), physcad.tx("Generate frame assemblies from extruded profiles")),
      item(groupsButton, physcad.tx("Frame groups"), physcad.tx("Group frames and see what each group holds")),
      item(trimButton, physcad.tx("Trim frames"), physcad.tx("Cut frames by each other, or to a face, edge or plane")),
    ],
  });
} else {
  physcad.ui.addToolbarButton(trimButton);
  physcad.ui.addToolbarButton(groupsButton);
  physcad.ui.addToolbarButton(framesButton);
}
