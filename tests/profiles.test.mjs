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
  vm.runInNewContext(read("src/main.js").toString(), { physcad, TextDecoder, console });
  const run = async (id, args = {}) => plain((await commands[id].run(args)) ?? null);
  return { run, features, log, toasts };
}

const api = {
  line: (a, b) => ({ line: [a, b] }),
  arc: (a, m, b) => ({ arc: [a, m, b] }),
  polygon: (p) => p.map((a, i) => ({ line: [a, p[(i + 1) % p.length]] })),
};
const engine = vm.createContext({});
vm.runInContext(read("src/build.js").toString(), engine);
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

const isOpen = (p) => p.group.length === 2; // the structural shapes; tube and pipe have a size there too
test("every standard profile is a valid shape, tube or pipe, with an id of its own", async () => {
  const { run } = plugin(), all = await run("frameProfiles");
  assert.ok(all.length > 1000);
  assert.equal(new Set(all.map((p) => p.id)).size, all.length);
  assert.equal(new Set(all.map((p) => [...p.group.slice(0, 2), p.name].join("|"))).size, all.length); // the panel lists them by these
  for (const { id, ...about } of all) {
    const section = await run("frameProfile", { id });
    await run("aluminumExtrusionGenerator", { section }); // checks the curves
    assert.equal(section.loops.length, isOpen(about) ? 1 : 2, id);
    assert.ok(section.loops.every((loop) => area(loop) > 0) && metal(section) > 0, id);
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

test("AISC's shapes are those of its manual, and as heavy as their names say", async () => {
  const { run } = plugin(), all = await run("frameProfiles", { group: ["AISC"] });
  assert.deepEqual([...new Set(all.map((p) => p.group[1]))],
    ["C-shape", "HP-shape", "L-angle", "M-shape", "MC-shape", "MT-shape", "Pipe", "Rectangular", "Round", "S-shape", "Square", "ST-shape", "W-shape", "WT-shape"]);
  const count = (type) => all.filter((p) => p.group[1] === type).length;
  assert.deepEqual(["C-shape", "HP-shape", "L-angle", "M-shape", "MC-shape", "MT-shape", "S-shape", "ST-shape", "W-shape", "WT-shape"].map(count), [32, 22, 137, 16, 40, 14, 28, 28, 289, 289]);
  // W8x31 is 31 lb/ft; steel is 0.2836 lb/in3. Weights are nominal: the manual's own area for M3x2.9 is 7% more than its name says, so light ones may be 0.45 lb/ft off.
  for (const { id, name } of all.filter((p) => isOpen(p) && p.group[1] !== "L-angle")) {
    const weight = metal(await run("frameProfile", { id })) / 645.16 * 12 * 0.2836, named = Number(name.split("x")[1]);
    assert.ok(Math.abs(weight - named) < Math.max(0.05 * named, 0.45), `${name} is ${weight.toFixed(2)} lb/ft`);
  }
});

test("open shapes have the sizes, fillets and sloping flanges they should", async () => {
  const { run } = plugin(), inches = (v) => Math.round(v / 25.4 * 1e4) / 1e4;
  const shape = async (id) => {
    const [loop] = (await run("frameProfile", { id })).loops, ends = loop.flatMap((c) => [(c.line ?? c.arc)[0]]).map((p) => p.map(inches));
    return { loop, ends, box: [0, 1].map((k) => inches(25.4 * (Math.max(...ends.map((p) => p[k])) - Math.min(...ends.map((p) => p[k]))))) };
  };
  const w = await shape("aisc-w:W8x31");
  assert.deepEqual(w.box, [8, 8]);
  assert.equal(w.loop.filter((c) => c.arc).length, 4);
  assert.ok(w.ends.some(([x, y]) => x === 0.1425 && y === -3.171), "the web starts at k");
  assert.ok(w.loop.filter((c) => c.line).every(({ line: [a, b] }) => Math.abs(a[0] - b[0]) < 1e-6 || Math.abs(a[1] - b[1]) < 1e-6), "a W's flanges are flat");
  const c = await shape("aisc-c:C3x3.5"), slopes = c.loop.filter((x) => x.line).map(({ line: [a, b] }) => Math.abs((b[1] - a[1]) / (b[0] - a[0]))).filter((s) => s > 1e-6 && s < 1e6);
  assert.deepEqual(c.box, [1.37, 3]);
  assert.deepEqual(slopes.map((s) => Math.round(s * 1e6) / 1e6), [0.166667, 0.166667]);
  assert.ok(c.ends.some(([x, y]) => x === -0.685 && y === 1.5) && c.ends.some(([x, y]) => x === -0.553 && y === -0.812), "a C's web is on its left");
  const l = await shape("aisc-l:L3x2x1/4");
  assert.deepEqual(l.box, [2, 3]);
  assert.ok(l.ends.some(([x, y]) => x === -1 && y === -1.5), "an L's heel is at the bottom left");
  const t = await shape("aisc-wt:WT4x15.5");
  assert.equal(t.ends.filter(([, y]) => y === t.box[1] / 2).length, 2, "a T's flange is on top");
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

test("a profile from a sketch keeps its construction geometry, any point of which can be the reference point", async () => {
  const { run, features, log } = plugin();
  const section = {
    format: 1, id: "sketch:f1", name: "Angle", loops: [api.polygon([[0, 0], [30, 0], [0, 30]])], material: "pvc",
    points: [{ at: [60, 0], label: "Sketch point 1" }], guides: [{ line: [[0, 0], [-50, 0]] }, { circle: [0, 80, 5] }, { through: [[0, 0], [0, -40], [5, -45]] }],
  };
  for (const reference of [[60, 0], [-50, 0], [0, 80], [5, -45]]) await run("aluminumExtrusionGenerator", { section, reference });
  assert.deepEqual(features.f1.params.section, { ...section, group: [] });
  assert.deepEqual(build(features.f1.params).bodies[0].solid.move, [-5, 45, 0]);
  assert.equal(log.at(-1)[1].material, "pvc");
  await assert.rejects(run("aluminumExtrusionGenerator", { section, reference: [61, 0] }), /reference point/);
  for (const guides of [{}, [null], [{ line: [[0, 0]] }], [{ circle: [0, 0] }], [{ through: [[0, null], [1, 1]] }]]) {
    await assert.rejects(run("aluminumExtrusionGenerator", { section: { ...section, guides } }), /construction/);
  }
});

test("no profiles are kept or shared: only the standard ones are listed, and files aren't asked for", async () => {
  const { run } = plugin();
  assert.deepEqual([...new Set((await run("frameProfiles")).map((p) => p.group[0]))], ["AISC", "ANSI / ASTM", "ISO / EN", "AS/NZS"]);
  await assert.rejects(run("saveFrameProfile", {}));
  assert.ok(!JSON.parse(read("plugin.json")).permissions.includes("files"));
});
