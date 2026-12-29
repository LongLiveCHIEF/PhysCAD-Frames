// 80/20's profiles: src/extrusions.json against the catalog's weights, and what extrusions of them are given in PhysCAD.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { profiles as generated } from "../tasks/extrusions.mjs";
import { load, plain, read } from "./load.mjs";

const { profiles } = JSON.parse(read("src/extrusions.json"));
let commands, features, ran, toasts, appearances, materials, refuse;
beforeEach(async () => {
  commands = {}; features = new Map(); ran = []; toasts = []; appearances = []; materials = [{ id: "aluminum-6061", machining: "aluminum" }]; refuse = null;
  const answers = {
    "document.getJson": () => ({ json: JSON.stringify({ features: [...features.values()] }) }),
    "material.list": () => ({ materials }), "material.add": (m) => { materials.push(m); },
    "appearance.list": () => ({ appearances }),
    "appearance.edit": ({ bodies, ...own }) => { appearances.push({ id: `ap${appearances.length + 1}`, material: ran.findLast((r) => r.id === "material.set").args.material, ...own }); },
  };
  load("src/main.js", { setInterval: () => 1, clearInterval() {}, TextDecoder, physcad: {
    tx: (text, ...args) => text.replace(/\{(\d+)\}/g, (_, i) => args[i]), plugin: { file: async (name) => new TextEncoder().encode(read(name)) },
    commands: { register: (def) => { commands[def.id] = def; }, run: async (id, args) => { if (id === refuse) throw new Error("no"); ran.push(plain({ id, args })); return answers[id]?.(args); } },
    features: {
      add: async (kind, params) => { const id = `f${features.size + 1}`; features.set(id, plain({ id, kind, params })); return id; },
      update: async (id, params) => { features.get(id).params = plain(params); }, get: async (id) => features.get(id), list: async () => [...features.values()],
    },
    document: { current: async () => ({ id: "d1" }) }, storage: { get: async () => null, set: async () => {} }, events: { on() {} }, ui: { addToolbarButton() {}, toast: async (t) => { toasts.push(t); } },
  } });
  await new Promise((done) => setTimeout(done));
  ran = [];
});
const generate = async (args) => { ran = []; return plain(await commands.aluminumExtrusionGenerator.run(args)); };
const did = (id) => ran.filter((r) => r.id === id).map((r) => r.args);

/** A loop as points along it, counter-clockwise or not. */
function flat(loop) {
  const turn = (x, y, r, from, by) => { const n = Math.max(2, Math.ceil(Math.abs(by) * 36 / Math.PI)); return Array.from({ length: n }, (_, i) => [x + r * Math.cos(from + by * i / n), y + r * Math.sin(from + by * i / n)]); };
  return loop.flatMap(({ line, arc, circle }) => {
    if (line) return [line[0]];
    if (circle) return turn(...circle, 0, 2 * Math.PI);
    const [a, m, b] = arc, [mx, my, bx, by] = [m[0] - a[0], m[1] - a[1], b[0] - a[0], b[1] - a[1]], d = 2 * (mx * by - my * bx), mm = mx * mx + my * my, bb = bx * bx + by * by;
    const x = a[0] + (by * mm - my * bb) / d, y = a[1] + (mx * bb - bx * mm) / d, [f, k, t] = arc.map((p) => Math.atan2(p[1] - y, p[0] - x)), ccw = (v) => (v - f + 4 * Math.PI) % (2 * Math.PI);
    return turn(x, y, Math.hypot(a[0] - x, a[1] - y), f, ccw(k) < ccw(t) ? ccw(t) : ccw(t) - 2 * Math.PI);
  });
}
const area = (pts) => Math.abs(pts.reduce((sum, [x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; return sum + x * v - u * y; }, 0) / 2);
const sides = (pts) => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
const turns = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
const cross = ([a, b], [c, d]) => turns(a, b, c) * turns(a, b, d) < 0 && turns(c, d, a) * turns(c, d, b) < 0;
const inside = ([x, y], pts) => sides(pts).filter(([a, b]) => (a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])).length % 2 === 1;

test("the profiles are as the task writes them, each once and with choices of its own", () => {
  const round = (v) => (Array.isArray(v) ? v.map(round) : typeof v === "number" ? Math.round(v * 1000) / 1000 : v);
  assert.deepEqual(profiles, plain(generated.map((p) => ({ ...p, loops: round(p.loops), shell: round(p.shell), slots: round(p.slots) }))));
  assert.equal(profiles.length, 115);
  assert.equal(new Set(profiles.map((p) => p.id)).size, 115);
  assert.equal(new Set(profiles.map((p) => [p.category, p.size, p.weight, p.surface, p.open, p.corner, p.id.includes("FRP"), p.id === "20-4040"].join())).size, 115); // the panel lists that one by its series
});

test("every profile weighs what the catalog says, and its loops are apart", async () => {
  // The catalog's round bores with keyholes or stars are plain round here, so the 45s and a few more are heavier than theirs.
  for (const { id, category, mass, slots, size } of profiles) {
    const section = plain(await commands.frameProfile.run({ id: `8020:${id}` })), loops = section.loops.map(flat), [outer, ...holes] = loops;
    const steel = category === "Fractional" ? mass / 0.0975 * 645.16 : mass / 2.7 * 1000, off = (area(outer) - holes.reduce((sum, h) => sum + area(h), 0)) / steel - 1;
    if (!id.includes("FRP")) assert.ok(off > -0.035 && off < (id.startsWith("45") ? 0.115 : 0.08), `${id} is ${(off * 100).toFixed(1)}% off`);
    const all = loops.flatMap((pts, i) => sides(pts).map((side) => [i, side]));
    assert.ok(!all.some(([, a], i) => all.slice(i + 1).some(([, b]) => cross(a, b))), `${id}'s lines cross`);
    assert.ok(holes.every((h, i) => inside(h[0], outer) && !holes.some((o, j) => j !== i && inside(h[0], o))), `${id} has a hole in another, or out of it`);
    const shell = flat(section.shell), box = (pts) => [0, 1].map((k) => Math.max(...pts.map((p) => p[k])) - Math.min(...pts.map((p) => p[k])));
    assert.ok(box(shell).every((v, k) => Math.abs(v - box(outer)[k]) < 1e-6) && area(shell) > area(outer), `${id}'s shell`);
    if (!size.includes("radius")) assert.deepEqual(box(outer).map((v) => Math.round(v * 100) / 100), size.split("x").map((v) => Math.round(v * (category === "Fractional" ? 25.4 : 1) * 100) / 100), id);
    assert.ok(slots.length && JSON.stringify(section).length < 48000, id);
  }
});

test("the profiles can be listed by any of their choices", async () => {
  const list = async (wanted) => plain(await commands.extrusionProfiles.run(wanted)).map((p) => p.number);
  assert.deepEqual(await list({ category: "Fractional", size: "1.5x1.5", corner: "quarter round" }), ["1517", "1517-LS"]);
  assert.equal((await list({})).length, 115);
});

test("one from the catalog gets its part number, alloy and finish", async () => {
  const { section, id, ...own } = await generate({ section: "8020:1515-S", color: "black" });
  assert.deepEqual(own, { alloy: "6005A-T61", finish: "anodized", color: "black", length: 100, reference: [0, 0], along: "start" });
  assert.equal(did("material.add")[0].machining, "aluminum");
  assert.deepEqual(did("material.set"), [{ bodies: [id], material: "custom-frames-6005a-t61" }]);
  assert.deepEqual(did("part.set"), [{ bodies: [id], number: "1515-S-Black", description: "80/20 T-slot extrusion 1.5x1.5 in, smooth, 6005A-T61, black anodized" }]);
  assert.deepEqual([did("appearance.edit")[0].finish, did("appearance.edit")[0].name], ["anodized", "Black anodized"]);
  await generate({ section: "8020:1010", color: "black" }); // the second of a look shares it, and the alloy is there already
  assert.deepEqual([did("material.add"), did("appearance.edit"), did("appearance.use")], [[], [], [{ bodies: ["f2"], appearance: "ap1" }]]);
});

test("what has no number of its own is in the description", async () => {
  const part = async (args) => plain(await commands.extrusionPart.run(args));
  assert.deepEqual(await part({ section: "8020:1501", alloy: "6063-T5", finish: "powder coat", color: "#FF8800" }), { number: "1501", description: "80/20 T-slot extrusion 1.5x1.5 in, lite, grooved, 1 open, 6063-T5, #ff8800 powder coat" });
  assert.equal((await part({ section: "8020:1001", color: "black" })).number, "1001-Black-FB");
  assert.deepEqual(await part({ section: "8020:1515FRP-Black", finish: "brushed" }), { number: "1515FRP-Black", description: "80/20 T-slot extrusion 1.5x1.5 in, smooth, FRP" });
  assert.deepEqual(await part({ profile: "v", cBeam: true, alloy: "6063-T5", finish: "anodized", color: "black" }), { number: "C-BEAM-4080-BLACK", description: "C-beam extrusion 40x80, 6063-T5, black anodized" });
  assert.equal(await part({ series: "30" }), null);
  assert.equal(await part({ section: "aisc-pipe:2:Std" }).catch(() => null), null);
});

test("a changed frame gets only what changed, and leaves the look that others share first", async () => {
  const { id, ...own } = await generate({ section: "8020:1515-S" });
  await generate({ ...own, id, length: 200 });
  assert.deepEqual(ran.filter((r) => /^(material|appearance|part)\./.test(r.id)), []);
  await generate({ ...own, id, finish: "brushed", color: undefined });
  assert.deepEqual(ran.map((r) => r.id).filter((c) => /^(material|appearance|part)\./.test(c)), ["appearance.use", "appearance.list", "appearance.edit", "part.set"]);
  assert.equal(did("appearance.use")[0].appearance, null);
  await generate({ ...own, id, finish: "brushed", color: undefined, alloy: "6061-T6" });
  assert.deepEqual(did("material.set"), [{ bodies: [id], material: "aluminum-6061" }]);
  assert.equal(did("appearance.edit").length, 1); // an appearance is of one material
  await generate({ series: "30", id });
  assert.deepEqual([did("part.set"), did("appearance.use")], [[{ bodies: [id], number: null, description: null }], [{ bodies: [id], appearance: null }]]);
});

test("wrong alloys, finishes and colors are refused, and a look that can't be set doesn't undo the frame", async () => {
  for (const wrong of [{ alloy: "7075" }, { alloy: "FRP" }, { finish: "gold" }, { color: "red" }, { finish: "powder coat" }, { finish: "powder coat", color: "black" }]) await assert.rejects(generate({ section: "8020:1010", ...wrong }));
  assert.equal(features.size, 0);
  refuse = "part.set";
  await generate({ section: "8020:1010" });
  assert.equal(features.size, 1);
  assert.match(toasts[0], /part number couldn't be set: no/);
});

test("other frames are cut to fit round it, not into its slots", async () => {
  const { shell, loops } = plain(await commands.frameProfile.run({ id: "8020:1515" }));
  assert.equal(shell.length, 8);
  assert.ok(loops[0].length > 100);
});
