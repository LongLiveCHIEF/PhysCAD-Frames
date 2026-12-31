// The lists that filter as you type, with a stand-in for the page.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { load, plain, read } from "./load.mjs";

class Element {
  constructor() { Object.assign(this, { hidden: false, children: [], on: {}, value: "", textContent: "" }); }
  replaceChildren(...all) { this.children = all; }
  append(...all) { this.children.push(...all); }
  addEventListener(name, fn) { (this.on[name] ??= []).push(fn); }
  dispatchEvent({ type }) { this.fire(type); }
  fire(type, event = {}) { for (const fn of this.on[type] ?? []) fn({ preventDefault() {}, stopPropagation() {}, ...event }); }
  setAttribute(name, value) { this[name] = value; }
}
const { filterPicker, matching } = load("src/panels/picker.js", { document: { createElement: () => new Element() }, Event: class { constructor(type) { this.type = type; } } });

let input, list, select, picker, changes;
const texts = () => list.children.map((item) => item.children.at(-1)?.textContent ?? item.textContent);
const type = (text) => { input.value = text; input.fire("input"); };
const key = (name) => input.fire("keydown", { key: name });
beforeEach(() => {
  [input, list, select] = [new Element(), Object.assign(new Element(), { id: "list", hidden: true }), new Element()];
  select.options = [["", "Choose a size", true], ["a", "W8x31"], ["b", "W8x35"], ["c", "W18x35"]].map(([value, text, disabled = false]) => ({ value, text, disabled }));
  changes = 0;
  select.addEventListener("change", () => { changes++; });
  picker = filterPicker({ input, list, select });
  picker.refresh();
});

test("typing finds a size however it's written, those that start with it first", () => {
  const sizes = ["HSS 12 x 2 x 1/4", "HSS 2 x 1 x 1/8", "HSS 2 x 2 x 1/8"];
  assert.deepEqual(plain(matching(sizes, "2x1")), [1, 0, 2]);
  assert.deepEqual(plain(matching(sizes, "2 X 2")), [2, 0]);
  assert.deepEqual(plain(matching(["C-shape", "MC-shape", "W-shape"], "c-")), [0, 1]);
  assert.deepEqual(plain(matching(["MC-shape", "C-shape"], "c-shape")), [1, 0]);
});

test("the box asks for a choice, opens on a click and shows what was chosen", () => {
  assert.equal(input.placeholder, "Choose a size");
  assert.equal(input.value, "");
  input.fire("click");
  assert.deepEqual(texts(), ["W8x31", "W8x35", "W18x35"]);
  list.children[1].fire("click");
  assert.deepEqual([select.value, input.value, list.hidden, changes], ["b", "W8x35", true, 1]);
});

test("the keyboard filters, moves and chooses; leaving changes nothing", () => {
  type("35");
  assert.deepEqual(texts(), ["W8x35", "W18x35"]);
  key("ArrowDown"); key("Enter");
  assert.deepEqual([select.value, changes], ["c", 1]);
  type("8x31"); key("Escape");
  assert.deepEqual([select.value, input.value, list.hidden, changes], ["c", "W18x35", true, 1]);
  type("nothing"); key("Enter");
  assert.deepEqual(texts(), ["Nothing matches"]);
  input.fire("blur");
  assert.deepEqual([select.value, input.value, changes], ["c", "W18x35", 1]);
});

test("the panel loads the picker before the script that uses it", () => {
  const page = read("src/panels/panel.html");
  assert.ok(page.indexOf('src="picker.js"') > 0 && page.indexOf('src="picker.js"') < page.indexOf('src="panel.js"'));
});
