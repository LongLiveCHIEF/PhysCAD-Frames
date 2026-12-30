import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain } from "./load.mjs";

// A stand-in for PhysCAD's Rigid Groups and the folders of its browser's Other tab.
let commands, features, bodies, components, groups, folders, next, order; // order: a timeline other than the groups alone
const answers = {
  "material.set": () => {},
  "timeline.move": ({ id, index }) => { order.splice(order.indexOf(id), 1); order.splice(index, 0, id); },
  "timeline.delete": ({ id }) => { features.delete(id); bodies.delete(id); },
  "assembly.rigidGroup": ({ bodies: held, name, tag }) => { const id = `g${next++}`; groups.set(id, { id, name, tag, group: true, members: { bodies: held } }); return { id }; },
  "assembly.editRigidGroup": ({ id, bodies: held, components: whole }) => { groups.get(id).members = { bodies: held, components: whole }; },
  "assembly.dissolve": ({ id }) => { groups.delete(id); },
  "feature.rename": ({ id, name }) => { groups.get(id).name = name; },
  "document.getJson": () => ({ json: JSON.stringify(folders.length ? { otherFolders: folders } : {}) }),
  "browser.newOtherFolder": ({ name, items }) => { folders.push({ id: `o${next++}`, name, items }); },
  "browser.moveToOtherFolder": ({ items, folder }) => { folders.find((f) => f.id === folder).items.push(...items); },
};
const addBody = (id, component = "c0") => bodies.set(id, { id, name: `Body of ${id}`, component });
beforeEach(() => {
  commands = {}; features = new Map(); bodies = new Map(); groups = new Map(); folders = []; next = 1; order = null;
  components = [{ id: "root", parent: null }, { id: "c0", parent: "root" }];
  load("src/main.js", {
    setInterval: () => 1, clearInterval() {},
    physcad: {
      tx: (text, ...args) => text.replace(/\{(\d+)\}/g, (_, i) => args[i]),
      commands: { register: (def) => { commands[def.id] = def; }, run: async (id, args) => plain(answers[id](plain(args)) ?? null) },
      model: { document: async () => plain({ bodies: [...bodies.values()], components, timeline: order ? order.map((id) => groups.get(id) ?? { id }) : [...groups.values()] }) },
      features: {
        add: async (kind, params) => { const id = `f${next++}`; features.set(id, { id, name: `Frame ${id}`, params: plain(params) }); addBody(id); return id; },
        get: async (id) => ({ ...features.get(id), error: null }),
        endPreview: async () => true, list: async () => [...features.values()],
      },
      document: { current: async () => ({ id: "d1" }) }, storage: { set: async () => {} }, events: { on() {} }, ui: { addToolbarButton() {} },
    },
  });
});
const frames = (...ids) => { for (const id of ids) { features.set(id, { id, name: id, params: {} }); addBody(id); } };
const run = async (id, args = {}) => plain(await commands[id].run(args));
const listed = async () => (await run("frameGroups")).groups.map((g) => [g.name, g.frames.map((f) => f.id)]);

test("groups are numbered, and all go in one Frames folder", async () => {
  frames("a", "b", "c", "d", "e");
  const one = await run("frameGroupCreate", { frames: ["a", "b"] }), two = await run("frameGroupCreate", { frames: ["c", "d"], name: " Table " });
  assert.deepEqual(await listed(), [["Frame group 1", ["a", "b"]], ["Table", ["c", "d"]]]);
  assert.deepEqual(folders.map((f) => [f.name, f.items]), [["Frames", [`g:${one.id}`, `g:${two.id}`]]]);
  assert.deepEqual((await run("frameGroups")).single, [{ id: "e", name: "e", profile: "Body of e" }]);
});

test("a number that is taken isn't used again", async () => {
  frames("a", "b", "c", "d", "e", "f");
  const { id } = await run("frameGroupCreate", { frames: ["a", "b"] });
  await run("frameGroupCreate", { frames: ["c", "d"] });
  await run("frameGroupDissolve", { id });
  await run("frameGroupCreate", { frames: ["e", "f"] });
  assert.deepEqual((await listed()).map(([name]) => name), ["Frame group 2", "Frame group 3"]);
});

test("what can't be grouped is refused, and changes nothing", async () => {
  frames("a", "b", "c"); addBody("box");
  await run("frameGroupCreate", { frames: ["a", "b"] });
  const before = JSON.stringify([[...groups], folders]);
  await assert.rejects(run("frameGroupCreate", { frames: ["c", "c"] }), /at least two/);
  await assert.rejects(run("frameGroupCreate", { frames: ["c", "box"] }), /made with this plugin/);
  await assert.rejects(run("frameGroupCreate", { frames: ["c", "a"] }), /a is already in Frame group 1/);
  assert.equal(JSON.stringify([[...groups], folders]), before);
});

test("frames are added, taken out and the group renamed", async () => {
  frames("a", "b", "c");
  const { id } = await run("frameGroupCreate", { frames: ["a", "b"] });
  await run("frameGroupChange", { id, name: "Table", add: ["c"], remove: ["a"] });
  assert.deepEqual(await listed(), [["Table", ["b", "c"]]]);
  await assert.rejects(run("frameGroupChange", { id, remove: ["b"] }), /ungroup it instead/);
  await assert.rejects(run("frameGroupChange", { id, remove: ["a"] }), /isn't in Table/);
});

test("parts that aren't frames stay in a group that is changed", async () => {
  frames("a", "b", "c", "d"); addBody("box");
  components.push({ id: "c1", parent: "root" }, { id: "c2", parent: "c1" });
  bodies.get("d").component = "c2";
  const { id } = await run("frameGroupCreate", { frames: ["a", "b"] });
  groups.get(id).members = { bodies: ["a", "b", "box"], components: ["c1"] };
  const [group] = (await run("frameGroups")).groups;
  assert.equal(group.others, 2);
  assert.deepEqual(group.frames.map((f) => [f.id, !!f.fixed]), [["a", false], ["b", false], ["d", true]]);
  await run("frameGroupChange", { id, add: ["c"] });
  assert.deepEqual(groups.get(id).members, { bodies: ["a", "b", "box", "c"], components: ["c1"] });
});

test("a group moves behind a frame made after it that is added to it", async () => {
  frames("a", "b", "c", "d");
  const { id } = await run("frameGroupCreate", { frames: ["a", "b"] });
  order = ["a", "b", "c", id, "d"];
  await run("frameGroupChange", { id, add: ["c"] });
  assert.deepEqual(order, ["a", "b", "c", id, "d"]);
  await run("frameGroupChange", { id, add: ["d"] });
  assert.deepEqual(order, ["a", "b", "c", "d", id]);
});

test("a group is repaired after one of its frames is deleted", async () => {
  frames("a", "b", "c");
  const { id } = await run("frameGroupCreate", { frames: ["a", "b", "c"] });
  answers["timeline.delete"]({ id: "a" });
  assert.equal((await run("frameGroups")).groups[0].missing, 1);
  await run("frameGroupChange", { id });
  assert.deepEqual(groups.get(id).members.bodies, ["b", "c"]);
  assert.equal((await run("frameGroups")).groups[0].missing, 0);
});

test("PhysCAD's other Rigid Groups are left alone", async () => {
  frames("a", "b");
  groups.set("own", { id: "own", name: "Rigid Group 1", group: true, members: { bodies: ["a", "b"] } });
  assert.deepEqual(await listed(), []);
  await assert.rejects(run("frameGroupDissolve", { id: "own" }), /isn't in the model/);
  assert.ok(groups.has("own"));
});

test("new extrusions go in a new group or an existing one", async () => {
  const corner = (x) => ({ type: "vertex", at: [x, 0, 0] });
  const two = await run("aluminumExtrusionGenerator", { picks: [corner(0), corner(50)], group: "new" });
  assert.equal(two.ids.length, 2);
  const one = await run("aluminumExtrusionGenerator", { group: two.group });
  assert.deepEqual(await listed(), [["Frame group 1", [...two.ids, one.id]]]);
  await run("aluminumExtrusionGenerator", { picks: [corner(100), corner(150)], group: "new", groupName: " Table " });
  assert.equal((await listed())[1][0], "Table");
  assert.equal((await run("aluminumExtrusionGenerator", { group: "new" })).group, null);
  const made = features.size;
  await assert.rejects(run("aluminumExtrusionGenerator", { group: "gone" }), /isn't in the model/);
  assert.equal(features.size, made);
});
