import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { read, scriptsOf } from "./load.mjs";

const plugin = JSON.parse(read("plugin.json"));

test("plugin.json points at files and panels that exist", () => {
  const panels = plugin.ui.map((p) => p.id);
  const files = [plugin.main, plugin.icon, ...plugin.ui.map((p) => p.html), ...plugin.features.map((f) => f.build)];
  for (const file of files) assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), `${file} is missing`);
  for (const { kind, panel } of plugin.features) if (panel) assert.ok(panels.includes(panel), `${kind} opens a panel that isn't there: ${panel}`);
});

test("releases package the same files from GitHub as from your own computer", () => {
  const [, list] = read("tasks/release.mjs").match(/^const FILES = (\[.*?\]);/ms);
  const [, block] = read(".github/actions/package/action.yml").match(/^ +files: \|\n((?: +\S+\n)+)/m);
  assert.deepEqual(block.trim().split(/\s+/), JSON.parse(list));
});

test("each panel's scripts exist and parse", () => {
  for (const { html } of plugin.ui) {
    const scripts = scriptsOf(html);
    assert.ok(scripts.length, `${html} loads no script`);
    for (const src of scripts) new vm.Script(read(src), { filename: src });
  }
});

test("each panel's page has every element its scripts ask for", () => {
  for (const { html } of plugin.ui) {
    const page = read(html);
    for (const src of scriptsOf(html)) {
      const script = read(src), has = (id) => [page, script].some((text) => text.includes(`id="${id}"`) || text.includes(`id: "${id}"`));
      assert.deepEqual([...new Set([...script.matchAll(/\$\("(\w+)"\)/g)].map(([, id]) => id))].filter((id) => !has(id)), [], src);
    }
  }
});
