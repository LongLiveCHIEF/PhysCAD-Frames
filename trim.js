// The Trim frames panel: a list of frames, in order, and the joint to make wherever two of them meet.
// The work is done by the frameTrim command, in main.js.
/// <reference path="./physcad-plugin.d.ts" />
const $ = (id) => /** @type {any} */ (document.getElementById(id));
const fail = (e) => physcad.ui.toast(e.message, "error");

let frames = []; // { id, name }, in the order picked
let home = null; // the document they were picked in
let picking = true, working = false;

function layout() {
  const joint = $("joint").value, n = frames.length;
  $("pick").setAttribute("aria-pressed", String(picking));
  $("clear").disabled = !n;
  $("flip").hidden = joint !== "butt";
  $("flip").disabled = n < 2;
  $("apply").textContent = joint === "none" ? "Remove trims" : "Trim";
  $("apply").disabled = working || n < (joint === "none" ? 1 : 2);
  $("frames").replaceChildren(...frames.map((f, i) => {
    const row = document.createElement("li"), label = document.createElement("span");
    label.textContent = label.title = `${i + 1}. ${f.name}`;
    const button = (text, title, run) => {
      const b = document.createElement("button");
      b.textContent = text;
      b.title = title;
      b.setAttribute("aria-label", `${title}: ${f.name}`);
      b.addEventListener("click", () => { run(); layout(); });
      return b;
    };
    row.append(label);
    if (joint === "butt" && i) row.append(button("\u2191", "Move up", () => { frames.splice(i - 1, 2, f, frames[i - 1]); }));
    row.append(button("\u00d7", "Remove", () => { frames.splice(i, 1); }));
    return row;
  }));
  $("hint").textContent = !n ? `${picking ? "Click" : "Press +, then click"} the frames to trim: two that meet at a corner, or a whole frame at once.`
    : joint === "none" ? n === 1 ? "Takes every trim off this frame." : "Takes off the trims between these frames. Trims to other frames stay."
    : n < 2 ? "Pick another frame that meets this one."
    : joint === "miter" ? "Both frames are cut at an angle at each corner. One that ends partway along another is cut square against it."
    : "At each corner the frame higher in the list runs through, and the other stops against it.";
}

let adding = Promise.resolve(); // one at a time, in the order picked
function picked(list) {
  adding = adding.then(async () => {
    const doc = (await physcad.document.current())?.id;
    if (doc !== home) { frames = []; home = doc; }
    const bodies = [...new Set((list ?? []).map((p) => p.body ?? (p.type === "body" ? p.id : null)).filter(Boolean))];
    if (!picking || !bodies.length) return;
    const made = (await physcad.features.list()).filter((f) => !f.params.draft);
    let others = false;
    for (const body of bodies) {
      const f = made.find((x) => body === x.id || body.startsWith(`${x.id}:`) || body.startsWith(`${x.id}.`));
      if (!f) others = true;
      else if (!frames.some((x) => x.id === f.id)) frames.push({ id: f.id, name: f.name });
    }
    if (others) await physcad.ui.toast("Only frames made with this plugin can be trimmed", "warning");
  }).catch(fail).then(layout);
}
physcad.events.on("selectionChanged", (e) => picked(e.picks));

$("pick").addEventListener("click", () => { picking = !picking; layout(); });
$("clear").addEventListener("click", () => { frames = []; layout(); });
$("flip").addEventListener("click", () => { frames.reverse(); layout(); });
$("joint").addEventListener("change", () => {
  layout();
  // The panel opens on the joint made last, never on taking trims off.
  if ($("joint").value !== "none") physcad.storage.set("joint", $("joint").value);
});
$("apply").addEventListener("click", async () => {
  working = true;
  layout();
  try {
    await adding;
    const { joints, changed } = await physcad.commands.run("frameTrim", { frames: frames.map((f) => f.id), joint: $("joint").value }, { docId: home });
    const count = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;
    await physcad.ui.toast(!changed.length ? "These frames are already trimmed that way"
      : $("joint").value === "none" ? `Trims taken off ${count(changed.length, "frame")}` : `${count(joints, "joint")} made`, "success");
  } catch (e) { await fail(e); }
  finally { working = false; layout(); }
});

(async () => {
  $("joint").value = (await physcad.storage.get("joint")) === "butt" ? "butt" : "miter";
  layout();
  picked((await physcad.model.selection()).selection);
})().catch(fail);
