// The Trim frames panel, laid out as Onshape's Frame trim: by ordered groups of frames, each trimming those after it, or to a face.
// The work is done by the framesTrim and frameTrim commands, in main.js.
/// <reference path="../../physcad-plugin.d.ts" />
const $ = (id) => /** @type {any} */ (document.getElementById(id));
const fail = (e) => physcad.ui.toast(e.message, "error");
const warn = (text) => physcad.ui.toast(text, "warning");

let home = null; // the document it's for
let mode = "groups"; // or "face"
const known = new Map(); // every frame picked so far, by id: { id, name, cuts, was }. cuts: the trims it has, as frameTrims gives them; was: as they are in the model
let groups = []; // of ordered groups: { ids, open }
let parts = []; // the ids of the frames to trim to the face
let face = null; // that face, edge or plane: { target, seen, text }
let opposite = false, bounds = false;
let picking = "new"; // the field that takes what's clicked in the model: "new" (a group for each), one of groups, "parts" or "face"
let fits = new Set(), misses = new Map(); // the frames that would be trimmed, and why others wouldn't, by id
let last = ""; // what was selected in PhysCAD when it last said
let tool = null; // PhysCAD's tool in use: what is clicked then is for that
let working = false;

const run = (id, args) => physcad.commands.run(id, args, { docId: home });
const keyOf = ({ by, target }) => JSON.stringify(by ? [...by].sort() : [target.type, target.body, target.face, target.edge, target.plane]);
const allOf = (cuts) => JSON.stringify(cuts.map((c) => [keyOf(c), !!c.flip, !!c.bounds]).sort());
const asked = (cuts) => cuts.map(({ by, target, flip, bounds: within, seen }) => (by ? { by } : { target, flip: !!flip, bounds: !!within, seen }));
const listed = () => (mode === "groups" ? groups.flatMap((g) => g.ids) : parts);
const before = (id) => groups.slice(0, groups.findIndex((g) => g.ids.includes(id))).flatMap((g) => g.ids); // all that trims a frame of a group
/** All of a frame's trims as they will be: those it has, and the new one, in place of the same one made before. */
function cutsOf(f) {
  if (!fits.has(f.id) || (mode === "groups" ? !before(f.id).length : !face)) return f.cuts;
  const cut = mode === "groups" ? { by: before(f.id) } : { target: face.target, seen: face.seen, flip: opposite, bounds };
  return [...f.cuts.filter((c) => keyOf(c) !== keyOf(cut)), cut];
}
const isChanged = (f) => allOf(cutsOf(f)) !== f.was;
const changes = () => listed().map((id) => known.get(id)).filter(isChanged);
const featureOf = (p) => (p.type === "feature" ? p.id : p.body?.split(/[:.]/)[0]);

function element(tag, text, set = {}) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  return Object.assign(e, set);
}
function button(text, title, act) {
  const b = element("button", text, { title, disabled: working });
  b.setAttribute("aria-label", title);
  b.addEventListener("click", (e) => { e.stopPropagation(); act(); });
  return b;
}
/** Has a field take what's clicked. Nothing stays selected: PhysCAD doesn't say so when something that already is gets clicked again. */
function pick(field) {
  if (field !== picking && last && last !== "[]" && !tool) run("selection.set", { items: [] }).catch(fail);
  picking = field;
  layout();
}

function frameRow(id, remove) {
  const { name } = known.get(id), row = element("li", "", { className: "row" });
  const item = element("span", name, { className: "item", title: name });
  if (misses.has(id)) {
    item.append(" ", element("small", "not trimmed"));
    item.title = `${name} isn't trimmed: ${misses.get(id)}`;
  }
  row.append(item, button("\u00d7", `Take ${name} off the list`, remove));
  return row;
}
function groupRow(g, i) {
  const names = g.ids.map((id) => known.get(id).name), label = names.length === 1 ? names[0] : `${names.length} selections`, all = element("li");
  const head = element("div", "", { className: "row" }), item = button(`${g.open ? "\u25be" : "\u25b8"} ${label}`, g.open ? `Close ${label}` : `Open ${label}, to add frames to it`, () => {
    g.open = !g.open;
    pick(g.open ? g : "new");
  });
  item.className = "item";
  if (!g.open && g.ids.some((id) => misses.has(id))) item.append(" ", element("small", names.length > 1 ? "not all trimmed" : "not trimmed"));
  if (i) head.append(item, button("\u2191", `Move ${label} up: it then trims the group above`, () => { [groups[i - 1], groups[i]] = [g, groups[i - 1]]; changed(); }));
  else head.append(item);
  head.append(button("\u00d7", `Take away the group ${label}`, () => { groups = groups.filter((x) => x !== g); if (picking === g) picking = "new"; changed(); }));
  all.append(head);
  if (!g.open) return all;
  const box = element("div", "", { className: picking === g ? "field picking" : "field" }), list = element("ul");
  box.addEventListener("click", (e) => { e.stopPropagation(); pick(g); });
  list.append(...g.ids.map((id) => frameRow(id, () => {
    g.ids = g.ids.filter((x) => x !== id);
    if (!g.ids.length) { groups = groups.filter((x) => x !== g); if (picking === g) picking = "new"; }
    changed();
  })));
  box.append(element("small", "Frames"), list);
  all.append(box);
  return all;
}
/** The trims that a listed frame has already, to be changed or taken off. */
function savedRows(f) {
  return f.cuts.map((c) => {
    const row = element("li", "", { className: "row" }), note = { gone: ", where it was", off: ", nothing to cut now" }[c.state] ?? "";
    const item = element("span", `${f.name}: ${c.by ? "by" : "to"} ${c.text}`, { className: "item" });
    item.title = item.textContent;
    if (note) item.append(element("small", note));
    row.append(item);
    if (c.target) row.append(button("\u21c5", `Keep the opposite side of ${f.name}`, () => { c.flip = !c.flip; changed(); }));
    row.append(button("\u00d7", `Take this trim off ${f.name}`, () => { f.cuts = f.cuts.filter((x) => x !== c); changed(); }));
    return row;
  });
}
function layout() {
  const byGroups = mode === "groups", n = changes().length, saved = listed().flatMap((id) => savedRows(known.get(id)));
  $("mode").value = mode;
  $("byGroups").hidden = !byGroups;
  $("toFace").hidden = byGroups;
  for (const [id, on] of [["groupsField", picking === "new"], ["partsField", picking === "parts"], ["faceField", picking === "face"]]) $(id).className = on ? "field picking" : "field";
  $("noGroups").hidden = groups.length > 1;
  $("noGroups").textContent = groups.length ? "Then click the ones it trims" : "Click the frame that trims the others first";
  $("groups").replaceChildren(...groups.map(groupRow));
  $("noParts").hidden = !!parts.length;
  $("parts").replaceChildren(...parts.map((id) => frameRow(id, () => { parts = parts.filter((x) => x !== id); changed(); })));
  $("noFace").hidden = !!face;
  const row = element("li", "", { className: "row" });
  if (face) row.append(element("span", face.text, { className: "item", title: face.text }), button("\u00d7", `Take ${face.text} away`, () => { face = null; picking = "face"; changed(); }));
  $("face").replaceChildren(...(face ? [row] : []));
  $("opposite").setAttribute("aria-pressed", String(opposite));
  $("opposite").disabled = working;
  $("bounds").checked = bounds;
  // Edges and planes have no boundaries.
  $("bounds").disabled = working || !!face && face.target.type !== "face";
  $("hint").textContent = tool ? "Finish or close the PhysCAD tool in use to pick here." : "";
  $("hint").hidden = !$("hint").textContent;
  $("made").hidden = !saved.length;
  $("saved").replaceChildren(...saved);
  $("trim").disabled = working || !n;
  $("trim").textContent = n > 1 ? `Trim ${n} frames` : "Trim";
  $("refresh").disabled = working;
}

// ---- The preview: all frames as they will be. PhysCAD can only preview one, so more than one are really trimmed, and that is taken back
// before anything else is done here: see framesTrim's trial.
let previewed = "", previewing = null, again = false;
let trial = false, undoing = false; // several are shown trimmed; that is being taken back
async function takeBack() {
  if (!trial) return;
  trial = false;
  previewed = "";
  if ((await physcad.document.current()).id !== home) return; // done when that one is back: see follow()
  undoing = true; // what is selected goes back too: nobody picked that
  try {
    await run("framesTrimBack", {});
    last = JSON.stringify(((await physcad.model.selection()).selection ?? []).map((p) => JSON.stringify(p)));
  } finally { undoing = false; }
}
function preview() {
  again = true;
  return previewing ??= (async () => {
    await null; // or it would be over before `previewing` is set
    try {
      while (again && !working) {
        again = false;
        const all = changes(), key = all.map((f) => `${f.id} ${allOf(cutsOf(f))}`).join();
        if (key === previewed) continue;
        await takeBack();
        previewed = key;
        const items = all.map((f) => ({ id: f.id, cuts: asked(cutsOf(f)) }));
        if (items.length > 1) { trial = true; await run("framesTrim", { items, trial }); }
        else if (key) await run("framesTrim", { items, preview: true });
        else await physcad.features.endPreview();
      }
    } catch (e) {
      // The model shows it uncut; the list still says what was asked.
      await takeBack().catch(() => {});
      previewed = "";
      await physcad.features.endPreview().catch(() => {});
      await fail(e);
    }
    finally { previewing = null; }
  })();
}

// ---- What would be trimmed, found again after each change.
let adding = Promise.resolve(); // one at a time
const later = (act) => { adding = adding.then(async () => { await previewing; await takeBack(); await act(); }).catch(fail).then(fit).catch(fail).then(() => { layout(); preview(); }); };
function changed() { layout(); later(() => {}); }
async function fit() {
  const found = [];
  if (mode === "groups") {
    const by = [];
    for (const g of groups) {
      if (by.length) found.push(await run("frameTrimAt", { ids: g.ids, by: [...by] }));
      by.push(...g.ids);
    }
  } else if (face && parts.length) {
    found.push(await run("frameTrimAt", { ids: parts, target: face.target, seen: face.seen, flip: opposite, bounds }));
    Object.assign(face, { seen: found[0].seen, text: found[0].text });
  }
  fits = new Set(found.flatMap((at) => at.fits));
  misses = new Map(found.flatMap((at) => at.misses).map(({ id, why }) => [id, why]));
}

// ---- What's picked in PhysCAD, one after the other.
async function addFrame(p, to) {
  const id = featureOf(p), made = id && (await physcad.features.list()).find((f) => f.id === id && !f.params.draft);
  if (!made && mode === "face") return addFace(p); // it can only be what to trim to
  if (!made) return void await warn("Only frames made with this plugin can be trimmed, or trim others");
  if (listed().includes(id)) {
    if (mode === "groups" && to !== "new" && !to.ids.includes(id)) await warn("That frame is in another group already");
    return;
  }
  if (!known.has(id)) {
    const [f] = (await run("frameTrims", { ids: [id] })).frames;
    if (!f) return;
    known.set(id, { ...f, was: allOf(f.cuts) });
  }
  if (mode === "face") parts.push(id);
  else if (to === "new") groups.push({ ids: [id], open: false });
  else to.ids.push(id);
}
async function addFace(p) {
  if (!["face", "edge", "plane"].includes(p.type)) return void await warn("Pick a flat face, a straight edge or a plane to trim to");
  let seen;
  if (p.type === "plane" && !["XY", "XZ", "YZ"].includes(p.plane)) {
    // Finding a construction plane undoes a step, which has to be a command of its own.
    const frame = await run("sketchFrame", { plane: p.plane });
    if (!frame) return void await warn("That plane can't be used while a PhysCAD tool is");
    seen = { at: frame.origin, normal: frame.normal };
    previewed = "?"; // that may have taken the preview away
  }
  const at = await run("frameTrimAt", { ids: [], target: p, ...(seen ? { seen } : {}) }); // it says so if it can't be used
  face = { target: at.target, seen: at.seen, text: at.text }; // one at a time: it takes the last one's place
  if (p.type !== "face") bounds = false;
}
/** What was meant by a pick. Where a sketch shows on a face, PhysCAD picks an area of the sketch instead: that's the face or plane it's drawn on. */
async function meant(p) {
  if (p.type !== "region") return p;
  const on = (await physcad.model.document()).timeline.find((f) => f.id === p.sketch)?.plane;
  if (!on || on.offset) return p;
  return on.type === "face" ? { type: "face", body: on.face.body, face: on.face.face } : { type: "plane", plane: on.plane };
}
function picked(picks = []) {
  if (undoing) return;
  const old = last ? JSON.parse(last) : [], keys = picks.map((p) => JSON.stringify(p));
  last = JSON.stringify(keys);
  if (tool || working) return;
  const fresh = picks.filter((_, i) => !old.includes(keys[i])), to = picking;
  if (!fresh.length) return;
  later(async () => {
    await follow();
    for (const p of fresh) {
      const what = await meant(p);
      await (to === "face" ? addFace(what) : addFrame(what, to));
    }
  });
}

function clear() {
  groups = []; parts = []; face = null; opposite = false; bounds = false;
  known.clear();
  fits = new Set(); misses = new Map();
  picking = mode === "groups" ? "new" : "parts";
}
/** Starts afresh in another document. */
async function follow() {
  const { id } = await physcad.document.current();
  if (id === home) return;
  home = id;
  previewed = "";
  clear();
  await run("framesTrimBack", {}); // it may have been left with trims shown
}
function busy(act) {
  if (working) return;
  working = true;
  layout();
  adding = adding.then(async () => {
    await previewing;
    await takeBack();
    await act();
  }).catch(fail).then(() => { working = false; previewed = "?"; changed(); });
}
$("trim").addEventListener("click", () => busy(async () => {
  await run("framesTrim", { items: changes().map((f) => ({ id: f.id, cuts: asked(cutsOf(f)) })) });
  clear(); // on to the next ones
}));
$("cancel").addEventListener("click", () => physcad.panel.close());
$("refresh").addEventListener("click", () => busy(async () => {
  const { ids } = await run("frameTrimsRefresh", {});
  await physcad.ui.toast(ids.length ? `${ids.length} frame${ids.length === 1 ? " was" : "s were"} trimmed again` : "All trims are up to date", "success");
}));
function setMode(to) {
  if (to === mode) return;
  mode = to;
  // The frames picked come along.
  const ids = to === "face" ? groups.flatMap((g) => g.ids) : parts;
  if (to === "face" && !parts.length) parts = ids;
  if (to === "groups" && !groups.length) groups = ids.map((id) => ({ ids: [id], open: false }));
  pick(to === "groups" ? "new" : parts.length && !face ? "face" : "parts");
  physcad.storage.set("trimType", mode).catch(() => {});
  changed();
}
$("mode").addEventListener("change", () => setMode($("mode").value));
$("groupsField").addEventListener("click", () => pick("new"));
$("partsField").addEventListener("click", () => pick("parts"));
$("faceField").addEventListener("click", () => pick("face"));
$("opposite").addEventListener("click", () => { opposite = !opposite; changed(); });
$("bounds").addEventListener("change", () => { bounds = $("bounds").checked; changed(); });
physcad.events.on("selectionChanged", (e) => picked(e.picks));
physcad.events.on("toolChanged", (e) => { tool = e.tool; layout(); });
const refollow = () => { if (!working) later(follow); };
physcad.events.on("documentOpened", refollow);
document.documentElement.addEventListener("pointerenter", async () => {
  // Drawn again only for another document: not under the pointer.
  const now = await physcad.document.current().catch(() => null);
  if (now && now.id !== home) refollow();
});

layout();
// It opens with the type used last. Frames selected before are the first ones listed; anything else isn't worth a message.
later(async () => {
  if (await physcad.storage.get("trimType").catch(() => null) === "face") { mode = "face"; picking = "parts"; }
  await follow();
  const picks = (await physcad.model.selection()).selection ?? [], own = (await physcad.features.list()).map((f) => f.id);
  last = JSON.stringify(picks.map((p) => JSON.stringify(p)));
  for (const p of await Promise.all(picks.map(meant))) if (own.includes(featureOf(p))) await addFrame(p, picking);
});
