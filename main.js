// Aluminum Extrusion Generator: the plugin's main script. It runs in its own sandbox (a Worker: no
// page, no internet), talking to PhysCAD through the global `physcad` (see ./physcad-plugin.d.ts).
// The geometry itself is in build.js.
/// <reference path="./physcad-plugin.d.ts" />

// Per series: the default centre bore (tap drill for M5 / M8) and the largest that leaves a sound core.
const SERIES = { 20: { bore: 4.2, maxBore: 6 }, 30: { bore: 6.8, maxBore: 10 }, 40: { bore: 6.8, maxBore: 13 } };

function checked(args) {
  const { profile = "t" } = args;
  if (profile !== "t" && profile !== "v") throw new Error(physcad.tx("The profile must be t (T-slot) or v (V-slot)"));
  const series = String(args.series ?? 20), s = SERIES[series];
  if (!s) throw new Error(physcad.tx("The series must be 20, 30 or 40"));
  const { columns = 1, rows = 1, length = 100, bore = s.bore } = args;
  for (const n of [columns, rows]) {
    if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error(physcad.tx("Columns and rows must be whole numbers from 1 to 4"));
  }
  if (!(length > 0 && length <= 6000)) throw new Error(physcad.tx("The length must be more than 0 and at most 6000 mm"));
  if (!(bore >= 0 && bore <= s.maxBore)) throw new Error(physcad.tx("The bore must be from 0 to {0} mm for this series", s.maxBore));
  const { reference = [0, 0], along = "start" } = args;
  if (!(Array.isArray(reference) && reference.length === 2 && reference.every(Number.isFinite)
    && Math.abs(reference[0]) <= columns * series / 2 + 1e-6 && Math.abs(reference[1]) <= rows * series / 2 + 1e-6)) {
    throw new Error(physcad.tx("The reference point must be on the profile"));
  }
  if (!["start", "middle", "end"].includes(along)) throw new Error(physcad.tx("The reference must be at the start, middle or end of the length"));
  return { profile, series, columns, rows, length, bore, reference, along };
}

// New bodies are given this material (material.list's id for Aluminum 6061-T6). Not when one is edited:
// it may have been given another since.
const MATERIAL = "aluminum-6061";
const setMaterial = (body) => physcad.commands.run("material.set", { bodies: [body], material: MATERIAL });

// ---- Placing on picked geometry: each pick becomes a joint origin { b, offset?, world? }.
const minus = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const near = (a, b) => Math.hypot(...minus(a, b)) < 1e-4;
const frame = (o, x, z) => ({ o, x, y: cross(z, x), z });
const fixedAt = (o, x, z) => ({ at: o, world: true, b: { at: "world", frame: frame(o, x, z) } });
const PLANES = { XY: [[1, 0, 0], [0, 0, 1]], XZ: [[1, 0, 0], [0, -1, 0]], YZ: [[0, 1, 0], [1, 0, 0]] };

// The flat face an edge or corner is seated on: a picked one if it's beside it, else the one facing up most.
function seat(body, names, picks) {
  const flat = body.faces.filter((f) => f.surface === "plane" && names.includes(f.name));
  return flat.find((f) => picks.some((p) => p.type === "face" && p.body === body.id && p.face === f.name))
    ?? flat.sort((a, b) => b.normal[2] - a.normal[2])[0];
}

async function jointOrigins(picks, edgePoint) {
  // Faces picked along with points or edges only say which way is out.
  const places = picks.filter((p) => ["point", "vertex", "edge"].includes(p.type));
  const used = places.length ? places : picks.filter((p) => p.type === "face" || (p.type === "plane" && PLANES[p.plane]));
  if (!used.length) throw new Error(physcad.tx("Pick a face, an edge, a corner, a sketch point or an origin plane to place it on"));
  const seen = {}, once = (id, args) => (seen[id + JSON.stringify(args)] ??= physcad.commands.run(id, args));
  const gone = () => new Error(physcad.tx("Something picked isn't in the model any more: pick it again"));
  const found = [];
  for (const p of used) {
    if (p.type === "plane") { found.push(fixedAt([0, 0, 0], ...PLANES[p.plane])); continue; }
    if (p.type === "vertex" && !p.body) { found.push(fixedAt(p.at, ...PLANES.XY)); continue; }
    if (p.type === "point") {
      const s = await once("sketch.get", { sketch: p.sketch });
      const { origin, xDir, normal } = s.frame, [x, y] = pointAt(s.entities, p.ref), yDir = cross(normal, xDir);
      const at = origin.map((o, i) => o + x * xDir[i] + y * yDir[i]);
      const on = s.plane?.type === "face" && s.plane.face;
      const face = on && (await once("inspect.body", { body: on.body })).faces.find((f) => f.name === on.face);
      if (!face) { found.push(fixedAt(at, xDir, normal)); continue; }
      // On a body's face: held to that face, so it follows the body.
      const d = minus(at, face.centroid);
      found.push({
        at, b: { face: { body: on.body, face: on.face }, at: "face" },
        offset: [face.xDir, cross(face.normal, face.xDir), face.normal].map((axis) => Math.round(dot(d, axis) * 1e6) / 1e6),
      });
      continue;
    }
    const body = await once("inspect.body", { body: p.body });
    if (p.type === "face") {
      const face = body.faces.find((f) => f.name === p.face);
      if (!face) throw gone();
      found.push({ at: face.centroid, b: { face: { body: p.body, face: p.face }, at: "face" } });
      continue;
    }
    const ends = (e) => (e.endpoints ?? []).findIndex((q) => near(q, p.at));
    const touching = p.type === "edge" ? body.edges.filter((e) => e.key === p.edge) : body.edges.filter((e) => ends(e) >= 0);
    if (!touching.length) throw gone();
    const face = seat(body, touching.flatMap((e) => e.faces), picks);
    const edge = touching.find((e) => face && e.faces.includes(face.name)) ?? touching[0];
    const at = p.type === "vertex" ? ["start", "end"][ends(edge)]
      : edgePoint !== "middle" && edge.endpoints ? edgePoint : edge.curve === "circle" ? "center" : "mid";
    found.push({
      at: at === "center" ? [edge.key] : at === "mid" ? edge.midpoint : edge.endpoints[at === "start" ? 0 : 1],
      b: { ...(face ? { face: { body: p.body, face: face.name } } : {}), edge: { body: p.body, edge: edge.key }, at },
    });
  }
  // Two picks in one place (ends of two lines, say) get one extrusion.
  return found.filter((t, i) => found.findIndex((u) => u.at.length === t.at.length
    && (t.at.length === 1 ? u.at[0] === t.at[0] : near(u.at, t.at))) === i);
}

// How the extrusion lies on what it's joined to: its axes there, as the joint's x, y and z (z: out).
const DIRECTIONS = {
  out: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] },
  in: { x: [1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] },
  flat: { x: [0, 0, 1], y: [1, 0, 0], z: [0, 1, 0] },
};

async function place(params, { picks, edgePoint = "middle", direction = "out", turn = 0 }) {
  const axes = DIRECTIONS[direction];
  if (!axes) throw new Error(physcad.tx("The direction must be out, in or flat"));
  if (!Number.isFinite(turn)) throw new Error(physcad.tx("The turn must be an angle in degrees"));
  if (!["start", "middle", "end"].includes(edgePoint)) throw new Error(physcad.tx("The point on an edge must be start, middle or end"));
  const targets = await jointOrigins(picks, edgePoint), made = [];
  try {
    for (const { b, offset, world } of targets) {
      const id = await physcad.features.add("extrusion", params);
      made.push(id);
      const { error } = await physcad.features.get(id);
      if (error) throw new Error(error);
      await setMaterial(id);
      // PhysCAD joints a body to a fixed place only from a component of its own.
      if (world) await physcad.commands.run("component.fromBodies", { bodies: [id] });
      const joint = {
        type: "joint", kind: "rigid", name: "Extrusion joint", flip: true, b,
        a: { at: "fixed", body: id, local: true, frame: { o: [0, 0, 0], ...axes } },
        ...(offset?.some(Boolean) ? { offset } : {}), ...(turn ? { turn } : {}),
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
  return made.filter((_, i) => i % 2 === 0);
}

// Adds an extrusion at the origin along +Z, or one jointed to each thing picked (`picks`) or, given
// `id`, changes one. `preview` shows a change without keeping it.
physcad.commands.register({
  id: "aluminumExtrusionGenerator",
  title: "Aluminum Extrusion Generator",
  description: "Generate a T-slot or V-slot aluminum extrusion running along +Z, its reference point on the origin; or, with picks, one rigidly jointed by that point to each thing picked. New bodies are Aluminum 6061-T6.",
  params: {
    type: "object",
    properties: {
      profile: { type: "string", enum: ["t", "v"], description: "Slot type: t for T-slot, v for V-slot (default t)" },
      series: { type: "string", enum: ["20", "30", "40"], description: "Cell size, mm (default 20)" },
      columns: { type: "integer", minimum: 1, maximum: 4, description: "Cells along X (default 1)" },
      rows: { type: "integer", minimum: 1, maximum: 4, description: "Cells along Y (default 1)" },
      length: { type: "number", description: "Length, mm (default 100)" },
      bore: { type: "number", description: "Center bore diameter, mm; 0 for none (default: the series' own)" },
      reference: { type: "array", items: { type: "number" }, description: "The profile's point [x, y] that is placed, mm from its center (default [0, 0])" },
      along: { type: "string", enum: ["start", "middle", "end"], description: "Where along the length that point is (default start)" },
      picks: { type: "array", items: { type: "object" }, description: "Place on these, as selection.get gives them: faces, edges, corners (vertex), sketch points, origin planes. A face given with edges or corners says which way is out" },
      edgePoint: { type: "string", enum: ["start", "middle", "end"], description: "With edges in picks: which point of the edge (default middle; the center of a round one)" },
      direction: { type: "string", enum: ["out", "in", "flat"], description: "With picks: runs out of the face, into it, or flat along it with its +Y side out (default out)" },
      turn: { type: "number", description: "With picks: turn about the way out, degrees (default 0)" },
      id: { type: "string", description: "An extrusion feature to change, instead of adding one" },
      preview: { type: "boolean", description: "With id: show the change without keeping it" },
    },
    additionalProperties: false,
  },
  async run(args) {
    const params = checked(args);
    if (args.id && args.preview) {
      await physcad.features.update(args.id, params, { preview: true });
      return { id: args.id, ...params };
    }
    if (args.picks && !args.id) {
      const ids = await place(params, args);
      await physcad.storage.set("last", params);
      return { ids, ...params };
    }
    const id = args.id
      ? await physcad.features.update(args.id, params)
      : await physcad.features.add("extrusion", params);
    const { error } = await physcad.features.get(id);
    if (error) throw new Error(error);
    if (!args.id) await setMaterial(id);
    await physcad.storage.set("last", params);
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

// Draws the profile's outline in a sketch, its reference point on the sketch's origin or on each of
// the points given. The panel works out the curves (with build.js, which this script can't load).
physcad.commands.register({
  id: "extrusionSketch",
  title: "Aluminum Extrusion Sketch",
  description: "Used by the panel: draw an extrusion profile's curves in a new sketch (plane) or at points of an existing one (sketch, points). No curves: a blank sketch.",
  params: {
    type: "object",
    properties: {
      curves: { type: "array", items: { type: "object" }, description: "{line:[a,b]}, {arc:[start,through,end]} or {circle:[x,y,r]}, mm" },
      reference: { type: "array", items: { type: "number" }, description: "The profile's point [x, y] put on each target (default [0, 0])" },
      plane: { description: "New sketch: XY, XZ, YZ, a construction plane's id or {body, face}" },
      sketch: { type: "string", description: "Existing sketch's id, instead of plane" },
      points: { type: "array", items: { type: "object" }, description: "With sketch: point refs {e, p} to place at" },
    },
  },
  async run(args) {
    const params = checked(args), { profile, series, columns, rows } = params;
    const { curves = [], reference: [rx, ry] = [0, 0], plane = "XY", points = [] } = args;
    let id = args.sketch, targets = [[0, 0]];
    if (id) {
      if (!points.length) throw new Error(physcad.tx("Pick at least one point in the sketch"));
      const { entities } = await physcad.commands.run("sketch.get", { sketch: id });
      targets = points.map((ref) => pointAt(entities, ref));
      // Ends of different curves can share a place: one profile there is enough.
      targets = targets.filter((t, i) => targets.findIndex((u) => Math.hypot(t[0] - u[0], t[1] - u[1]) < 1e-6) === i);
    } else {
      ({ id } = await physcad.commands.run("sketch.create", { plane }));
      if (curves.length) {
        const name = `${profile === "v" ? "V-slot" : "T-slot"} ${columns * series}x${rows * series} sketch`;
        await physcad.commands.run("feature.rename", { id, name });
      }
    }
    if (curves.length) {
      const entities = targets.flatMap(([x, y]) => {
        const move = (p) => [p[0] + x - rx, p[1] + y - ry];
        return curves.map((c) => c.line ? { kind: "line", a: move(c.line[0]), b: move(c.line[1]) }
          : c.arc ? { kind: "arc", a: move(c.arc[0]), m: move(c.arc[1]), b: move(c.arc[2]) }
          : { kind: "circle", c: move(c.circle), r: c.circle[2] });
      });
      await physcad.commands.run("edit.applyOps", { ops: [{ op: "addSketchEntities", sketch: id, entities }] });
    }
    await physcad.storage.set("last", params);
    return { sketch: id, profiles: curves.length ? targets.length : 0 };
  },
});

// A command for the toolbar button: opens the panel.
physcad.commands.register({ id: "open", title: "Aluminum Extrusion Generator", description: "Open the Aluminum Extrusion Generator panel.", run: () => physcad.ui.openPanel("panel") });
physcad.ui.addToolbarButton({ command: "open", tip: physcad.tx("Aluminum Extrusion Generator") });
