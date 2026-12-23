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

// A command for the toolbar button: opens the panel.
physcad.commands.register({ id: "open", title: "Aluminum Extrusion Generator", description: "Open the Aluminum Extrusion Generator panel.", run: () => physcad.ui.openPanel("panel") });
physcad.ui.addToolbarButton({ command: "open", tip: physcad.tx("Aluminum Extrusion Generator") });
