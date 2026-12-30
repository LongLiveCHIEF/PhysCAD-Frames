import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { load, plain } from "./load.mjs";

/** The toolbar buttons the plugin adds as it starts, in a PhysCAD with or without toolbar menus. */
function buttonsOf(ui) {
  const buttons = [], registered = new Set();
  load("src/main.js", {
    setInterval: () => 1, clearInterval() {},
    physcad: {
      tx: (text) => text,
      commands: { register: ({ id }) => { registered.add(id); }, run: async () => {} },
      features: { list: async () => [] },
      document: { current: async () => ({ id: "d1" }) },
      storage: { set: async () => {} },
      events: { on() {} },
      ui: {
        ...ui,
        addToolbarButton(button) {
          // PhysCAD refuses a command that isn't registered yet, and an icon that isn't in the plugin.
          for (const { command, icon } of [button, ...(button.items ?? [])]) {
            assert.ok(registered.has(command), `${command} isn't registered`);
            if (icon) assert.ok(existsSync(new URL(`../${icon}`, import.meta.url)), `${icon} is missing`);
          }
          buttons.push(plain(button));
        },
      },
    },
  });
  return buttons;
}

test("one toolbar button opens the Frames panel, with every panel in its menu", () => {
  const buttons = buttonsOf({ supportsToolbarItems: true, supportsToolbarItemTips: true });
  assert.deepEqual(buttons.map((b) => b.command), ["open"]);
  assert.deepEqual(buttons[0].items.map((i) => [i.command, i.label, i.tip]), [
    ["open", "Frames", "Generate frame assemblies from extruded profiles"],
    ["openGroups", "Frame groups", "Group frames and see what each group holds"],
    ["openTrim", "Trim frames", "Cut frames by each other, or to a face, edge or plane"],
  ]);
});

test("a PhysCAD without tooltips for menu items gets what they say in the labels", () => {
  const buttons = buttonsOf({ supportsToolbarItems: true });
  assert.deepEqual(buttons.map((b) => b.command), ["open"]);
  assert.deepEqual(buttons[0].items.map((i) => [i.command, i.label]), [
    ["open", "Frames: generate frame assemblies from extruded profiles"],
    ["openGroups", "Frame groups: group frames and see what each group holds"],
    ["openTrim", "Trim frames: cut frames by each other, or to a face, edge or plane"],
  ]);
  // PhysCAD cuts a longer label off.
  assert.ok(buttons[0].items.every((i) => i.label.length <= 120));
});

test("a PhysCAD without toolbar menus gets a button for each panel", () => {
  const buttons = buttonsOf({});
  assert.deepEqual(buttons.map((b) => b.command).sort(), ["open", "openGroups", "openTrim"]);
  assert.ok(buttons.every((b) => !b.items));
});
