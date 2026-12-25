// The Trim frames panel: a list of frames, in order, and the joint to make wherever two of them meet.
// The work is done by the frameTrim command, in main.js.
/// <reference path="./physcad-plugin.d.ts" />
const $ = (id) => /** @type {any} */ (document.getElementById(id));
const fail = (e) => physcad.ui.toast(e.message, "error");

let frames = []; // { id, name }, in the order picked
let home = null; // the document they were picked in
let picking = true, working = false;
let problem = null; // why the frames in the list can't be trimmed

// ---- The preview: the model shows what Trim would make, and is put back when this panel is closed (by main.js).
let stale = false, previewing = null;
function preview() {
  if (working || !home) return;
  stale = true;
  // One at a time; what changed meanwhile is shown next, all at once.
  previewing ??= (async () => {
    await null; // or, with nothing to do, it would be over before `previewing` is set
    try {
      while (stale) {
        stale = false;
        const shown = await physcad.commands.run("trimPreview", { frames: frames.map((f) => f.id), joint: $("joint").value }, { docId: home });
        problem = enough() ? shown.problem : null;
      }
    } catch (e) { await fail(e); }
    finally { previewing = null; layout(); }
  })();
}
const enough = () => frames.length >= ($("joint").value === "none" ? 1 : 2);

function layout() {
  const joint = $("joint").value, n = frames.length;
  $("pick").setAttribute("aria-pressed", String(picking));
  $("clear").disabled = !n;
  $("flip").hidden = joint !== "butt";
  $("flip").disabled = n < 2;
  $("apply").textContent = joint === "none" ? "Remove trims" : "Trim";
  $("apply").disabled = working || !enough() || !!problem;
  $("frames").replaceChildren(...frames.map((f, i) => {
    const row = document.createElement("li"), label = document.createElement("span");
    label.textContent = label.title = `${i + 1}. ${f.name}`;
    const button = (text, title, run) => {
      const b = document.createElement("button");
      b.textContent = text;
      b.title = title;
      b.setAttribute("aria-label", `${title}: ${f.name}`);
      b.addEventListener("click", () => { run(); layout(); preview(); });
      return b;
    };
    row.append(label);
    if (joint === "butt" && i) row.append(button("\u2191", "Move up", () => { frames.splice(i - 1, 2, f, frames[i - 1]); }));
    row.append(button("\u00d7", "Remove", () => { frames.splice(i, 1); dropped.add(f.id); }));
    return row;
  }));
  $("hint").textContent = !n ? `${picking ? "Click" : "Press +, then click"} the frames to trim: two that meet at a corner, or a whole frame at once.`
    : joint === "none" ? n === 1 ? "Takes every trim off this frame." : "Takes off the trims between these frames. Trims to other frames stay."
    : n < 2 ? "Pick another frame that meets this one."
    : problem ? problem
    : joint === "miter" ? "Both frames are cut at an angle at each corner. One that ends partway along another is cut square against it."
    : "At each corner the frame higher in the list runs through, and the other stops against it. Moving one up changes only the corners it shares with the frame it passes.";
}

// Taken off the list but still selected in PhysCAD: Ctrl-clicking something else mustn't bring them back, nor the
// selection being told again when the preview changes the model.
let dropped = new Set(), last = "";
let ending = false; // undoing the preview selects again what was selected before it, which isn't picking
let adding = Promise.resolve(); // one at a time, in the order picked
function picked(list) {
  if (ending) return;
  adding = adding.then(async () => {
    const doc = (await physcad.document.current())?.id;
    if (doc !== home) { frames = []; home = doc; problem = null; last = ""; dropped.clear(); }
    const bodies = [...new Set((list ?? []).map((p) => p.body ?? (p.type === "body" ? p.id : null)).filter(Boolean))];
    const now = [...bodies].sort().join();
    if (now === last) return;
    last = now;
    if (!picking || !bodies.length) return;
    const made = (await physcad.features.list()).filter((f) => !f.params.draft);
    if (bodies.length === 1) dropped.clear();
    let others = false, more = false;
    for (const body of bodies) {
      const f = made.find((x) => body === x.id || body.startsWith(`${x.id}:`) || body.startsWith(`${x.id}.`));
      if (!f) others = true;
      else if (!dropped.has(f.id) && !frames.some((x) => x.id === f.id)) { frames.push({ id: f.id, name: f.name }); more = true; }
    }
    if (more) preview();
    if (others) await physcad.ui.toast("Only frames made with this plugin can be trimmed", "warning");
  }).catch(fail).then(layout);
}
physcad.events.on("selectionChanged", (e) => picked(e.picks));

$("pick").addEventListener("click", () => { picking = !picking; layout(); });
$("clear").addEventListener("click", () => { for (const f of frames) dropped.add(f.id); frames = []; layout(); preview(); });
$("flip").addEventListener("click", () => { frames.reverse(); layout(); preview(); });
$("joint").addEventListener("change", () => {
  layout();
  preview();
  // The panel opens on the joint made last, never on taking trims off.
  if ($("joint").value !== "none") physcad.storage.set("joint", $("joint").value);
});
$("apply").addEventListener("click", async () => {
  await adding;
  await previewing;
  if (working || !enough() || problem) return;
  working = true;
  layout();
  const args = { frames: frames.map((f) => f.id), joint: $("joint").value };
  try {
    // The preview goes first, in a step of its own: undoing the trim mustn't bring it back.
    ending = true;
    try { await physcad.commands.run("trimPreview", {}, { docId: home }); }
    finally { setTimeout(() => { ending = false; }, 150); }
    const { joints, changed } = await physcad.commands.run("frameTrim", args, { docId: home });
    const count = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;
    await physcad.ui.toast(!changed.length ? "These frames are already trimmed that way"
      : args.joint === "none" ? `Trims taken off ${count(changed.length, "frame")}` : `${count(joints, "joint")} made`, "success");
  } catch (e) { await fail(e); }
  finally { working = false; layout(); }
});

(async () => {
  $("joint").value = (await physcad.storage.get("joint")) === "butt" ? "butt" : "miter";
  layout();
  picked((await physcad.model.selection()).selection);
})().catch(fail);
