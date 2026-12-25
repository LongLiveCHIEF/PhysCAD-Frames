// Runs the plugin's scripts as PhysCAD does: as plain scripts that share their globals, not as modules.
import { readFileSync } from "node:fs";
import vm from "node:vm";

export const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

/** Runs a script with these globals and returns the global object it leaves behind. */
export function load(file, globals = {}) {
  const context = vm.createContext({ ...globals });
  vm.runInContext(read(file), context, { filename: file });
  return context;
}

/** A plain copy: what a script makes has that script's own Object and Array, which deepEqual tells apart. */
export const plain = (value) => JSON.parse(JSON.stringify(value));
