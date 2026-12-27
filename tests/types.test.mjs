import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readTypes } from "../tasks/update-types.mjs";

/** Reads the types from an app.asar with this code in it. */
function read(code) {
  const folder = mkdtempSync(join(tmpdir(), "frames-types-")), file = join(folder, "app.asar");
  const info = Buffer.from('{"version":"1.2.3"}'), js = Buffer.from(code);
  const header = Buffer.from(JSON.stringify({ files: { "app.js": { offset: "0", size: js.length }, "package.json": { offset: `${js.length}`, size: info.length } } }));
  const sizes = Buffer.alloc(16);
  [4, header.length + 8, header.length + 4, header.length].forEach((n, i) => sizes.writeUInt32LE(n, i * 4));
  try {
    writeFileSync(file, Buffer.concat([sizes, header, js, info]));
    return readTypes(file);
  } finally { rmSync(folder, { recursive: true }); }
}
const START = "// physcad-plugin: the API a PhysCAD plugin gets";

test("the API's types are read from PhysCAD's code, with its version", () => {
  assert.deepEqual(read(`var a=\`x\`,b=\`${START}\n// \\\`physcad\\\` \u2013 C:\\\\\n\`,c=\`y\``), { version: "1.2.3", types: `${START}\n// \`physcad\` \u2013 C:\\\n` });
});

test("types that aren't there, or can't be read as they are, are refused", () => {
  assert.throws(() => read("var a=`x`"), /aren't in/);
  assert.throws(() => read(`var a=\`${START} \${b}\``), /can read/);
  assert.throws(() => read(`var a=\`${START}`), /can read/);
});
