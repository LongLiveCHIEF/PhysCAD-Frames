#!/usr/bin/env node
//MISE description="Update physcad-plugin.d.ts, the plugin API's types, from the PhysCAD installed on this computer"
//USAGE flag "--check" help="Only say whether the file is out of date, and fail if it is"
//USAGE flag "--app <path>" help="Where PhysCAD is installed, or its app.asar, if it isn't in the usual place"
// PhysCAD writes the file once, in a new plugin project, and has no command to do it again. The text is a template
// string in its own code, so this reads it from there. PhysCAD doesn't have to be running.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const TYPES = new URL("../physcad-plugin.d.ts", import.meta.url);
const START = "`// physcad-plugin: the API a PhysCAD plugin gets";
const BACKTICK = 96, BACKSLASH = 92;

function findApp(given) {
  const { LOCALAPPDATA, ProgramFiles } = process.env;
  const places = given ? [given] : [
    LOCALAPPDATA && join(LOCALAPPDATA, "Programs/PhysCAD"), ProgramFiles && join(ProgramFiles, "PhysCAD"),
    "/Applications/PhysCAD.app", join(homedir(), "Applications/PhysCAD.app"), "/opt/PhysCAD",
  ].filter(Boolean);
  for (const place of places) {
    for (const file of [place, join(place, "resources/app.asar"), join(place, "Contents/Resources/app.asar")]) {
      if (existsSync(file) && statSync(file).isFile()) return file;
    }
  }
  throw new Error(`PhysCAD isn't in ${places.join(" or ")}: say where with --app <path>`);
}

/** The types in an app.asar, and the version of PhysCAD they're from. */
export function readTypes(file) {
  // An asar is a header, JSON with each file's place and size, and then the files one after another.
  const asar = readFileSync(file), header = JSON.parse(asar.toString("utf8", 16, 16 + asar.readUInt32LE(12)));
  const { offset, size } = header.files["package.json"], at = 8 + asar.readUInt32LE(4) + Number(offset);
  const { version } = JSON.parse(asar.toString("utf8", at, at + size));
  const start = asar.indexOf(START) + 1;
  if (!start) throw new Error(`The types aren't in ${file} where they used to be: make a new plugin project in PhysCAD and copy its physcad-plugin.d.ts`);
  let end = start;
  while (end < asar.length && asar[end] !== BACKTICK) end += asar[end] === BACKSLASH ? 2 : 1;
  const text = asar.toString("utf8", start, end);
  // Anything but plain escaped characters would need running PhysCAD's code to know what it says.
  if (end >= asar.length || /\$\{|\\/.test(text.replace(/\\[`$\\]/g, ""))) throw new Error(`The types in ${file} aren't written the way this task can read`);
  return { version, types: text.replace(/\\(.)/g, "$1") };
}

function update() {
  const { values } = parseArgs({ options: { check: { type: "boolean" }, app: { type: "string" } } });
  const { version, types } = readTypes(findApp(values.app)), from = `PhysCAD ${version}`;
  const old = existsSync(TYPES) ? readFileSync(TYPES, "utf8").replaceAll("\r\n", "\n") : null;
  if (old === types) return console.log(`physcad-plugin.d.ts is up to date with ${from}.`);
  if (values.check) throw new Error(`physcad-plugin.d.ts isn't the one from ${from}: run mise run update-types`);
  writeFileSync(TYPES, types);
  console.log(`Updated physcad-plugin.d.ts from ${from}. See what changed with git diff physcad-plugin.d.ts`);
}

if (import.meta.main) {
  try {
    update();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
