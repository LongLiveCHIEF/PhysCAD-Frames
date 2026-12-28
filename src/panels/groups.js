// The Frame groups panel: every group with its frames, and the frames in none. Frames are picked in the model.
// The work is done by the frameGroup commands, in main.js.
/// <reference path="../../physcad-plugin.d.ts" />
const $ = (id) => /** @type {any} */ (document.getElementById(id));
const fail = (e) => physcad.ui.toast(e.message, "error");
const count = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;

let home = null; // the document shown
let groups = [], single = []; // as frameGroups gives them
let selected = []; // the bodies selected in PhysCAD
let problem = null; // why they couldn't be read: no document is open, say
let made = ""; // this plugin's features when they were read
let shown = "";
let working = false;

const run = (id, args) => physcad.commands.run(id, args, { docId: home });
const loose = () => single.filter((f) => selected.includes(f.id)); // selected, and in no group

function element(tag, text, set = {}) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  return Object.assign(e, set);
}
function button(text, title, act, disabled = false) {
  const b = element("button", text, { title, disabled: disabled || working });
  b.setAttribute("aria-label", title);
  b.addEventListener("click", () => change(act));
  return b;
}
const select = (frames) => run("selection.set", { items: frames.map((f) => ({ type: "body", body: f.id })) });
function frameRow(f, group) {
  const row = element("li", "", { className: selected.includes(f.id) ? "picked" : "" });
  const name = button("", `Select ${f.name} in the model`, () => select([f]));
  name.className = "frame";
  name.append(f.name, " ", element("small", f.profile));
  const edit = element("button", "Rename", { title: `Rename ${f.name}`, disabled: working });
  edit.setAttribute("aria-label", edit.title);
  edit.addEventListener("click", () => rename(f, group, row));
  row.append(name, edit);
  if (group && !f.fixed) row.append(button("\u00d7", `Take ${f.name} out of ${group.name}`, () => run("frameGroupChange", { id: group.id, remove: [f.id] })));
  return row;
}
/** Makes a frame's row a box to type its name in. Enter or leaving it saves the name, Escape doesn't. */
function rename(f, group, row) {
  const box = element("input", "", { type: "text", value: f.name, maxLength: 80 });
  let done = false;
  const finish = (save) => {
    if (done) return; // taking the box away leaves it too
    done = true;
    const to = box.value.trim(), renamed = save && to && to !== f.name, drawn = shown === state();
    if (renamed) for (const x of [f, ...single, ...groups.flatMap((g) => g.frames)]) if (x.id === f.id) x.name = to;
    // Only this row is drawn again: a click on another one's button may be what left the box.
    row.replaceWith(frameRow(f, group));
    if (drawn) shown = state();
    if (!renamed) return void refresh(); // what changed meanwhile isn't shown yet
    run("feature.rename", { id: f.id, name: to }).catch(fail).then(refresh);
  };
  box.setAttribute("aria-label", `Name of ${f.name}`);
  box.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === "Escape") finish(e.key === "Enter"); });
  box.addEventListener("blur", () => finish(true));
  row.replaceChildren(box);
  box.focus();
  box.select();
}

function groupSection(g) {
  const section = element("section"), header = element("header"), list = element("ul"), tools = element("div", "", { className: "tools" });
  const name = element("input", "", { value: g.name, title: "Rename this group", disabled: working });
  name.setAttribute("aria-label", `Name of ${g.name}`);
  name.addEventListener("keydown", (e) => { if (e.key === "Escape") name.value = g.name; if (e.key === "Enter" || e.key === "Escape") name.blur(); });
  name.addEventListener("blur", () => {
    const to = name.value.trim();
    if (to && to !== g.name) return void change(() => run("frameGroupChange", { id: g.id, name: to }));
    name.value = g.name;
    refresh(); // what changed while this had the focus isn't shown yet
  });
  header.append(name, element("span", String(g.frames.length), { className: "count", title: count(g.frames.length, "frame") }));
  list.append(...g.frames.map((f) => frameRow(f, g)));
  if (g.others) list.append(element("li", `and ${count(g.others, "other part")}`));
  const more = loose();
  tools.append(
    button("Select", `Select the frames of ${g.name} in the model`, () => select(g.frames), !g.frames.length),
    button("Add selected", more.length ? `Add ${count(more.length, "selected frame")} to ${g.name}` : "Select frames that are in no group to add them",
      () => run("frameGroupChange", { id: g.id, add: more.map((f) => f.id) }), !more.length),
    button("Ungroup", `Take ${g.name} away; its frames stay`, () => run("frameGroupDissolve", { id: g.id })),
  );
  section.append(header, list);
  if (g.missing) {
    const note = element("p", `${count(g.missing, "part")} of this group ${g.missing === 1 ? "was" : "were"} deleted. `, { className: "note" });
    if (g.frames.length + g.others > 1) note.append(button("Repair", `Leave what was deleted out of ${g.name}`, () => run("frameGroupChange", { id: g.id })));
    else note.append("Too few are left for a group: ungroup it.");
    section.append(note);
  }
  section.append(tools);
  return section;
}

const state = () => JSON.stringify([groups, single, selected, working, problem]); // all that is drawn
function layout() {
  // Not under someone typing a name: leaving the box draws it.
  if (document.activeElement?.tagName === "INPUT" && !working) return;
  const now = state();
  if (now === shown) return;
  shown = now;
  const more = loose(), taken = selected.length && groups.some((g) => g.frames.some((f) => selected.includes(f.id)));
  $("create").textContent = more.length > 1 ? `Group ${more.length} frames` : "Group";
  $("create").disabled = working || more.length < 2;
  $("hint").textContent = problem ? problem
    : !groups.length && !single.length ? "There are no frames in this document yet: make some with the Frames panel."
    : more.length > 1 ? "The selected frames will move as one. The group is also in the browser's Other tab, in the Frames folder."
    : taken ? "Some selected frames are already in a group. Take them out of it to put them in another."
    : "To make a group, select two or more frames in the model (Ctrl-click for more than one).";
  $("groups").replaceChildren(...groups.map(groupSection));
  $("single").hidden = !single.length;
  $("single").querySelector(".count").textContent = String(single.length);
  $("single").querySelector("ul").replaceChildren(...single.map((f) => frameRow(f)));
}

// PhysCAD doesn't say when the model changes, so it's read again whenever the pointer comes here, or something is picked and
// the frames have changed. Not with every pick: reading it runs a PhysCAD command, which closes a right-click menu that just opened.
const madeNow = async () => JSON.stringify((await physcad.features.list()).filter((f) => !f.params.draft).map(({ id, name, params }) => [id, name, params]));
async function picked({ picks = [] }) {
  const same = await Promise.all([physcad.document.current(), madeNow()]).then(([doc, now]) => doc.id === home && now === made, () => false);
  if (!same || reading || problem) return refresh();
  selected = [...new Set(picks.map((p) => p.body).filter(Boolean))];
  layout();
}
let stale = false, reading = null;
function refresh() {
  stale = true;
  return reading ??= (async () => {
    await null; // or, with nothing to do, it would be over before `reading` is set
    try {
      while (stale) {
        stale = false;
        home = (await physcad.document.current()).id;
        made = await madeNow();
        ({ groups, single } = await run("frameGroups", {}));
        const picks = (await physcad.model.selection()).selection ?? [];
        selected = [...new Set(picks.map((p) => p.body).filter(Boolean))];
        problem = null;
      }
    } catch (e) {
      // Said in the panel: nobody asked for this, and it may fail again with every move of the pointer.
      problem = e.message;
      groups = []; single = []; selected = [];
    }
    finally { reading = null; layout(); }
  })();
}
async function change(act) {
  if (working) return;
  working = true;
  layout();
  try { await act(); }
  catch (e) { await fail(e); }
  finally { await reading; working = false; shown = ""; await refresh(); }
}

$("create").addEventListener("click", () => { const frames = loose().map((f) => f.id); change(() => run("frameGroupCreate", { frames })); });
physcad.events.on("selectionChanged", picked);
physcad.events.on("documentOpened", refresh);
document.documentElement.addEventListener("pointerenter", refresh);
refresh();
