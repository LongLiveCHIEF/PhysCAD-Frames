// Runs main.js and build.js as PhysCAD would, with a stand-in for `physcad`: node --test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url));
const plain = (v) => JSON.parse(JSON.stringify(v));

function plugin({ materials = ["aluminum-6061", "steel-1018", "pvc"] } = {}) {
  const commands = {}, features = {}, stored = {}, log = [], toasts = [];
  const physcad = {
    tx: (text, ...args) => text.replace(/\{(\d)\}/g, (_, i) => args[i]),
    plugin: { file: async (name) => new Uint8Array(read(name)) },
    events: { on() {} },
    storage: {
      get: async (key) => (key in stored ? JSON.parse(stored[key]) : null),
      set: async (key, value) => { stored[key] = JSON.stringify(value); return true; },
      remove: async (key) => delete stored[key],
      keys: async () => Object.keys(stored),
    },
    ui: { addToolbarButton() {}, toast: async (text) => toasts.push(text) },
    commands: {
      register: (def) => { commands[def.id] = def; },
      run: async (id, args) => {
        if (commands[id]) return commands[id].run(args);
        log.push([id, args]);
        if (id === "material.set" && !materials.includes(args.material)) throw new Error("No such material");
        if (id === "sketch.create") return { id: "sketch1" };
      },
    },
    features: {
      add: async (kind, params) => { features.f1 = { params: plain(params) }; return "f1"; },
      update: async (id, params) => { features[id] = { params: plain(params) }; return id; },
      get: async (id) => features[id],
      list: async () => [],
    },
  };
  vm.runInNewContext(read("main.js").toString(), { physcad, TextDecoder, console });
  const run = async (id, args = {}) => plain((await commands[id].run(args)) ?? null);
  return { run, features, log, toasts };
}

const api = {
  line: (a, b) => ({ line: [a, b] }),
  arc: (a, m, b) => ({ arc: [a, m, b] }),
  polygon: (p) => p.map((a, i) => ({ line: [a, p[(i + 1) % p.length]] })),
};
const engine = vm.createContext({});
vm.runInContext(read("build.js").toString(), engine);
const build = (params) => plain(engine.build(params, api));

// The area inside a loop, exactly: its corners' polygon and each arc's segment.
function area(loop) {
  if (loop[0].circle) return Math.PI * loop[0].circle[2] ** 2;
  let sum = 0;
  for (const c of loop) {
    const p = c.line ?? c.arc, [a, b] = [p[0], p.at(-1)];
    sum += (a[0] * b[1] - b[0] * a[1]) / 2;
    if (!c.arc) continue;
    const m = c.arc[1], chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const side = ((b[0] - a[0]) * (m[1] - a[1]) - (b[1] - a[1]) * (m[0] - a[0])) / chord;
    const h = Math.abs(side), r = (chord ** 2 / 4 + h ** 2) / (2 * h), t = 2 * Math.asin(chord / 2 / r);
    sum -= Math.sign(side) * r ** 2 * (t - Math.sin(t)) / 2;
  }
  return sum;
}
const metal = ({ loops: [outline, ...holes] }) => area(outline) - holes.reduce((sum, h) => sum + area(h), 0);

test("every standard profile is a valid tube or pipe, with an id of its own", async () => {
  const { run } = plugin(), all = await run("frameProfiles");
  assert.ok(all.length > 1000);
  assert.equal(new Set(all.map((p) => p.id)).size, all.length);
  assert.equal(new Set(all.map((p) => [...p.group, p.name].join("|"))).size, all.length);
  for (const { id } of all) {
    const section = await run("frameProfile", { id });
    await run("aluminumExtrusionGenerator", { section }); // checks the curves
    assert.equal(section.loops.length, 2, id);
    assert.ok(area(section.loops[1]) > 0 && metal(section) > 0, id);
    assert.ok(section.loops[0].every((c) => !c.line || Math.hypot(c.line[0][0] - c.line[1][0], c.line[0][1] - c.line[1][1]) > 1e-6), `${id}: a side has no length`);
  }
});

test("sizes agree with the published ones", async () => {
  const { run } = plugin();
  const areaOf = async (id) => metal(await run("frameProfile", { id }));
  const near = (got, want) => assert.ok(Math.abs(got / want - 1) < 0.01, `${got} is not ${want}`);
  near(await areaOf("aisc-pipe:2:Std"), Math.PI * (2.375 - 0.154) * 0.154 * 645.16);
  // EN 10219-2: 50x50x3 is 5.41 cm2, 100x50x4 is 10.9 cm2 and a 48.3x3.2 round one 4.53 cm2.
  near(await areaOf("en-10219-shs:50x50:3"), 541);
  near(await areaOf("en-10219-rhs:100x50:4"), 1095);
  near(await areaOf("en-10219-chs:48.3:3.2"), 453);
});

test("sizes are listed smallest first, fractions included", async () => {
  const { run } = plugin();
  const sizes = (await run("frameProfiles", { group: ["ANSI / ASTM", "PVC pipe (D1785)"] })).map((p) => p.group[2]);
  assert.deepEqual([...new Set(sizes)].slice(0, 5), ["1/2 in", "3/4 in", "1 in", "1-1/4 in", "1-1/2 in"]);
});

test("a body is made from a listed profile, with its own material and its settings kept whole", async () => {
  const { run, features, log } = plugin();
  await run("aluminumExtrusionGenerator", { section: "astm-d1785-pvc:1:Sch 40", length: 250, along: "middle" });
  const { params } = features.f1;
  assert.equal(params.section.name, "PVC pipe 1 Sch 40");
  assert.deepEqual(log.filter(([id]) => id === "material.set").map(([, a]) => a.material), ["pvc"]);
  const [body] = build(params).bodies;
  assert.equal(body.name, "PVC pipe 1 Sch 40 x 250");
  assert.equal(body.solid.op, "cut");
  assert.deepEqual(body.solid.solids.map((s) => s.move[2]), [-125, -126]);
  assert.deepEqual(body.solid.solids.map((s) => s.h), [250, 252]);
});

test("a profile of the person's own needs no material, and one that isn't known is only a warning", async () => {
  const section = {
    format: 1, id: "custom:1", name: "Angle", group: ["Custom"], points: [{ at: [0, 0], label: "Heel" }],
    loops: [api.polygon([[0, 0], [30, 0], [30, 3], [3, 3], [3, 30], [0, 30]])],
  };
  const { run, features, log, toasts } = plugin();
  await run("aluminumExtrusionGenerator", { section, reference: [30, 0] });
  assert.equal(log.length, 0);
  const { solid } = build(features.f1.params).bodies[0];
  assert.equal(solid.op, "extrude"); // no holes, nothing to cut
  assert.deepEqual(solid.move, [-30, 0, 0]);
  await run("aluminumExtrusionGenerator", { section: { ...section, material: "unobtainium" } });
  assert.equal(toasts.length, 1);
  await assert.rejects(run("aluminumExtrusionGenerator", { section, reference: [31, 0] }), /reference point/);
});

test("profiles that can't be extruded are refused", async () => {
  const { run } = plugin(), good = await run("frameProfile", { id: "aisc-pipe:2:Std" });
  const refused = (change, why) => assert.rejects(run("aluminumExtrusionGenerator", { section: { ...good, ...change } }), why);
  await refused({ format: 2 }, /format/);
  await refused({ name: "" }, /name/);
  await refused({ loops: [] }, /outline/);
  await refused({ loops: [[{ line: [[0, 0], [1, 0]] }, { line: [[1, 0], [1, 1]] }]] }, /closed/);
  await refused({ loops: [[{ line: [[0, 0], [1, null]] }]] }, /lines or arcs/);
  await refused({ loops: [[{ circle: [0, 0, 0] }]] }, /circles/);
  await assert.rejects(run("frameProfile", { id: "nope" }), /nope/);
});

test("T-slot and V-slot extrusions are made as before", async () => {
  const { run, features, log } = plugin();
  assert.deepEqual(await run("aluminumExtrusionGenerator", { series: "20", columns: 2 }),
    { id: "f1", profile: "t", series: "20", columns: 2, rows: 1, bore: 4.2, length: 100, reference: [0, 0], along: "start" });
  assert.equal(log[0][1].material, "aluminum-6061");
  assert.equal(build(features.f1.params).bodies[0].name, "T-slot extrusion 40x20x100");
  await assert.rejects(run("aluminumExtrusionGenerator", { reference: [11, 0] }), /reference point/);
  await run("aluminumExtrusionGenerator", { profile: "v", reference: [-10, 10] });
});

test("a profile of the person's own is saved, listed, used by id, replaced only when asked, and removed", async () => {
  const { run, features } = plugin();
  const section = { format: 1, id: "custom:new", name: "Angle", group: ["Mine", "L"], loops: [api.polygon([[0, 0], [30, 0], [0, 30]])] };
  const { id } = await run("saveFrameProfile", { section });
  assert.match(id, /^custom:(?!new)/);
  assert.deepEqual(await run("frameProfiles", { group: ["Custom"] }), [{ id, name: "Angle", group: ["Custom"] }]);
  await run("aluminumExtrusionGenerator", { section: id });
  assert.equal(features.f1.params.section.name, "Angle");

  const bigger = { ...section, loops: [api.polygon([[0, 0], [40, 0], [0, 40]])] };
  assert.deepEqual(await run("saveFrameProfile", { section: bigger }), { exists: "Angle" });
  assert.deepEqual((await run("frameProfile", { id })).loops, section.loops);
  assert.equal((await run("saveFrameProfile", { section: bigger, replace: true })).id, id);
  assert.deepEqual((await run("frameProfile", { id })).loops, bigger.loops);
  assert.deepEqual(features.f1.params.section.loops, section.loops); // what's made keeps its own

  await run("removeFrameProfile", { id });
  assert.deepEqual(await run("frameProfiles", { group: ["Custom"] }), []);
  await assert.rejects(run("frameProfile", { id }), /no profile/);
  await assert.rejects(run("removeFrameProfile", { id: "aisc-pipe:2:Std" }), /no profile/);
});

test("a profile exported from another computer keeps its id, and one that's wrong isn't saved", async () => {
  const { run } = plugin(), section = { format: 1, id: "custom:abc", name: "Bar", loops: [[{ circle: [0, 0, 5] }]] };
  assert.equal((await run("saveFrameProfile", { section })).id, "custom:abc");
  await assert.rejects(run("saveFrameProfile", { section: { ...section, id: "custom:x", name: "Bad", loops: [] } }), /outline/);
  assert.equal((await run("frameProfiles", { group: ["Custom"] })).length, 1);
});
