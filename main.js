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
  return { profile, series, columns, rows, length, bore };
}

// Adds an extrusion at the origin along +Z or, given `id`, changes one. `preview` shows a change
// without keeping it.
physcad.commands.register({
  id: "aluminumExtrusionGenerator",
  title: "Aluminum Extrusion Generator",
  description: "Generate a T-slot or V-slot aluminum extrusion, centered on the origin and running along +Z.",
  params: {
    type: "object",
    properties: {
      profile: { type: "string", enum: ["t", "v"], description: "Slot type: t for T-slot, v for V-slot (default t)" },
      series: { type: "string", enum: ["20", "30", "40"], description: "Cell size, mm (default 20)" },
      columns: { type: "integer", minimum: 1, maximum: 4, description: "Cells along X (default 1)" },
      rows: { type: "integer", minimum: 1, maximum: 4, description: "Cells along Y (default 1)" },
      length: { type: "number", description: "Length, mm (default 100)" },
      bore: { type: "number", description: "Center bore diameter, mm; 0 for none (default: the series' own)" },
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
    const id = args.id
      ? await physcad.features.update(args.id, params)
      : await physcad.features.add("extrusion", params);
    const { error } = await physcad.features.get(id);
    if (error) throw new Error(error);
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
