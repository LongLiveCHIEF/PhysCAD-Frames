// Runs the plugin's scripts as PhysCAD does: as plain scripts that share their globals, not as modules.
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import vm from "node:vm";

export const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

/** The scripts a page loads, in order: it names them relative to its own folder, as PhysCAD reads them. */
export const scriptsOf = (page) => [...read(page).matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map(([, src]) => posix.join(posix.dirname(page), src));

/** Runs a script with these globals and returns the global object it leaves behind. */
export function load(file, globals = {}) {
  const context = vm.createContext({ ...globals });
  vm.runInContext(read(file), context, { filename: file });
  return context;
}

/** A plain copy: what a script makes has that script's own Object and Array, which deepEqual tells apart. */
export const plain = (value) => JSON.parse(JSON.stringify(value));
