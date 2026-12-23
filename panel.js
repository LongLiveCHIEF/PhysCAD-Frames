// The panel: its own sandboxed page, styled like PhysCAD (<pc-number>'s .value is always mm).
// Opened from the toolbar it adds an extrusion; opened from a timeline tile it edits that one.
/// <reference path="./physcad-plugin.d.ts" />
const $ = (id) => /** @type {any} */ (document.getElementById(id));
const FIELDS = ["profile", "series", "columns", "rows", "length", "bore"];
const DEFAULT_BORE = { 20: 4.2, 30: 6.8, 40: 6.8 };
const make = $("make");
const feature = physcad.panel.feature;

const show = (params) => { for (const f of FIELDS) if (params?.[f] != null) $(f).value = params[f]; };
const read = () => ({
  profile: $("profile").value,
  series: String($("series").value),
  columns: Math.round($("columns").value),
  rows: Math.round($("rows").value),
  length: $("length").value,
  bore: $("bore").value,
});
const run = (extra) => physcad.commands.run("aluminumExtrusionGenerator", { ...read(), ...extra });

if (feature) {
  show(feature.params);
  make.textContent = physcad.tx("Update");
} else {
  physcad.storage.get("last").then(show);
}

async function changed() {
  if (!feature || make.disabled) return;
  try { await run({ id: feature.id, preview: true }); }
  catch (e) { await physcad.ui.toast(e.message, "error"); }
}
$("series").addEventListener("change", () => { $("bore").value = DEFAULT_BORE[$("series").value]; changed(); });
for (const f of FIELDS) if (f !== "series") $(f).addEventListener("change", changed);

make.addEventListener("click", async () => {
  make.disabled = true;
  try {
    await run(feature ? { id: feature.id } : {});
    if (feature) await physcad.panel.close();
  } catch (e) { await physcad.ui.toast(e.message, "error"); }
  finally { make.disabled = false; }
});
