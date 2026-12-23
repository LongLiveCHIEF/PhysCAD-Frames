#!/usr/bin/env node
//MISE description="Tag the version in plugin.json and publish it with its .physcadplugin file on GitHub"
//USAGE flag "--dry-run" help="Check everything, build the package and show the release notes, but tag and publish nothing"
// Releases the version in plugin.json: builds the .physcadplugin file, tags the commit and publishes both on GitHub.
// Run it with `mise run release`, or `mise run release --dry-run` to check and build without publishing.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// What goes in the package. A new file the plugin needs has to be added here.
const FILES = ["plugin.json", "main.js", "build.js", "panel.html", "panel.js", "icon.svg"];

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const run = (command, ...rest) => execFileSync(command, rest, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const fail = (message) => { throw new Error(message); };

function release() {
  const unknown = args.filter((arg) => arg !== "--dry-run");
  if (unknown.length) fail(`Unknown argument: ${unknown.join(" ")}`);
  process.chdir(fileURLToPath(new URL("..", import.meta.url)));

  const { version } = JSON.parse(readFileSync("plugin.json", "utf8"));
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) fail(`plugin.json's version is not a semantic version: ${version}`);
  const tag = `v${version}`;

  // The release is what is on GitHub's main, so nothing local may differ from it.
  const problems = [];
  run("git", "fetch", "--quiet", "origin", "main");
  const head = run("git", "rev-parse", "HEAD");
  const branch = run("git", "branch", "--show-current");
  if (branch !== "main") problems.push(`Switch to main first (now on ${branch || "no branch"})`);
  if (run("git", "status", "--porcelain")) problems.push("Commit or remove the uncommitted changes");
  if (head !== run("git", "rev-parse", "origin/main")) problems.push("This commit is not the latest on origin/main: pull or push first");

  // A tag already on this commit is fine: an earlier run may have stopped between tagging and publishing.
  const localTag = run("git", "for-each-ref", "--format=%(objectname) %(*objectname)", `refs/tags/${tag}`);
  const remoteTag = run("git", "ls-remote", "origin", `refs/tags/${tag}`, `refs/tags/${tag}^{}`);
  const releases = JSON.parse(run("gh", "release", "list", "--limit", "1000", "--json", "tagName"));
  if (releases.some(({ tagName }) => tagName === tag)) {
    problems.push(`${tag} is already released: raise the version in plugin.json`);
  } else if ([localTag, remoteTag].some((found) => found && !found.includes(head))) {
    problems.push(`The tag ${tag} is already on another commit`);
  }

  const heading = `## ${version} `;
  const section = readFileSync("CHANGELOG.md", "utf8").split(/^(?=## )/m).find((part) => part.startsWith(heading));
  const changes = section?.slice(section.indexOf("\n")).trim();
  if (!changes) problems.push(`Add a "${heading}(date)" section to CHANGELOG.md`);

  if (problems.length && !dryRun) fail(`Can't release ${tag}:\n- ${problems.join("\n- ")}`);

  // git archive takes the files as committed, whatever the working folder holds.
  const name = `aluminum-extrusion-generator-${version}.physcadplugin`;
  const file = `dist/${name}`, notes = "dist/release-notes.md";
  mkdirSync("dist", { recursive: true });
  run("git", "archive", "--format=zip", `--output=${file}`, "HEAD", ...FILES);
  writeFileSync(notes, `${changes ?? ""}\n\n### Install\n\nDownload \`${name}\` below and install it from PhysCAD's plugin preferences.\n`);
  console.log(`Built ${file} from ${head.slice(0, 7)}`);

  if (dryRun) {
    console.log(`\nRelease notes for ${tag}:\n\n${readFileSync(notes, "utf8")}`);
    console.log("Dry run: nothing was tagged or published.");
    if (problems.length) fail(`${tag} can't be released yet:\n- ${problems.join("\n- ")}`);
    return;
  }

  if (!localTag && !remoteTag) run("git", "tag", "--annotate", tag, "--message", tag, head);
  if (!remoteTag) run("git", "push", "--quiet", "origin", `refs/tags/${tag}`);
  const url = run("gh", "release", "create", tag, file, "--verify-tag", "--title", tag, "--notes-file", notes,
    ...(version.includes("-") ? ["--prerelease"] : []));
  console.log(`Released ${tag}: ${url}`);
}

try {
  release();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
