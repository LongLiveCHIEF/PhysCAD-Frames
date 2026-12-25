#!/usr/bin/env node
//MISE description="Work out the next version from the commits, update plugin.json and CHANGELOG.md, and publish it on GitHub"
//USAGE flag "--dry-run" help="Show the next version and its release notes and build the package, but commit, tag and publish nothing"
//USAGE flag "--release-as <version>" help="Use this version (such as 1.0.0 or 0.3.0-beta.1), or major, minor or patch, instead of working it out"
// .versionrc.mjs says which commits count and how the files are updated.
import { execFileSync, execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// What goes in the package. A new file the plugin needs has to be added here.
const FILES = ["plugin.json", "main.js", "build.js", "profiles.json", "panel.html", "panel.js", "trim.html", "trim.js", "icon.svg", "trim.svg"];

const run = (command, ...rest) => execFileSync(command, rest, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const fail = (message) => { throw new Error(message); };
const versionIn = (folder) => JSON.parse(readFileSync(join(folder, "plugin.json"), "utf8")).version;

/** The changelog's text for a version, without its heading (## 1.2.3 or ## [1.2.3](link)). */
function changesIn(folder, version) {
  const sections = readFileSync(join(folder, "CHANGELOG.md"), "utf8").split(/^(?=##? \[?\d)/m);
  const section = sections.find((text) => text.replace(/^#+ \[?/, "").split(/[\] ]/, 1)[0] === version);
  return section?.slice(section.indexOf("\n")).trim() ?? "";
}

/** Commits the next version in a temporary worktree, leaving this folder and its branch alone. */
function prepare(releaseAs) {
  const folder = mkdtempSync(join(tmpdir(), "extrusion-release-"));
  try {
    run("git", "worktree", "add", "--quiet", "--detach", folder, "HEAD");
    // A shell, because npm's commands are .cmd files on Windows.
    const bump = (as) => execSync(`commit-and-tag-version --silent --skip.commit --skip.tag${as ? ` --release-as ${as}` : ""}`,
      { cwd: folder, stdio: ["ignore", "ignore", "inherit"] });
    const current = versionIn(folder);
    bump(releaseAs);
    let version = versionIn(folder), changes = changesIn(folder, version);
    // Before 1.0.0 it takes a feature for a patch. Here a feature or a breaking change is a minor version,
    // and 1.0.0 comes only from --release-as.
    if (!releaseAs && current.startsWith("0.") && /^### (Feat$|.*BREAKING)/m.test(changes)) {
      run("git", "-C", folder, "checkout", "--quiet", "--", ".");
      bump("minor");
      version = versionIn(folder);
      changes = changesIn(folder, version);
    }
    run("git", "-C", folder, "commit", "--quiet", "--all", "--message", `chore(release): ${version}`);
    return { version, changes, commit: run("git", "-C", folder, "rev-parse", "HEAD") };
  } finally {
    rmSync(folder, { recursive: true, force: true });
    run("git", "worktree", "prune");
  }
}

function release() {
  const { values } = parseArgs({ options: { "dry-run": { type: "boolean" }, "release-as": { type: "string" } } });
  const dryRun = values["dry-run"], releaseAs = values["release-as"];
  if (releaseAs !== undefined && !/^(major|minor|patch|\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?)$/.test(releaseAs)) {
    fail(`--release-as takes major, minor, patch or a version such as 1.0.0, not "${releaseAs}"`);
  }
  process.chdir(fileURLToPath(new URL("..", import.meta.url)));

  // The release is made from GitHub's main, so nothing local may differ from it.
  const problems = [];
  run("git", "fetch", "--quiet", "--tags", "origin", "main");
  const head = run("git", "rev-parse", "HEAD");
  const branch = run("git", "branch", "--show-current");
  if (branch !== "main") problems.push(`Switch to main first (now on ${branch || "no branch"})`);
  if (run("git", "status", "--porcelain")) problems.push("Commit or remove the uncommitted changes (they are not in what is built)");
  if (head !== run("git", "rev-parse", "origin/main")) problems.push("This commit is not the latest on origin/main: pull or push first");

  const released = JSON.parse(run("gh", "release", "list", "--limit", "1000", "--json", "tagName")).map(({ tagName }) => tagName);
  const tagged = (tag) => run("git", "tag", "--list", tag) !== "";

  // An earlier run may have pushed the tag and then failed to publish: carry on from there.
  const current = versionIn(".");
  const unpublished = !released.includes(`v${current}`) && run("git", "tag", "--points-at", head).split("\n").includes(`v${current}`);
  if (unpublished) console.log(`v${current} is tagged but not published yet: finishing it.`);
  const { version, changes, commit } = unpublished
    ? { version: current, changes: changesIn(".", current), commit: head }
    : prepare(releaseAs);
  const tag = `v${version}`;
  if (!unpublished && (tagged(tag) || released.includes(tag))) problems.push(`${tag} already exists`);
  if (!/^\* |^- /m.test(changes)) problems.push(`Nothing to release: no feat, fix, perf, revert or breaking commit since v${current}`);

  if (problems.length && !dryRun) fail(`Can't release ${tag}:\n- ${problems.join("\n- ")}`);

  // git archive takes the files as committed, with the new version in plugin.json.
  const name = `aluminum-extrusion-generator-${version}.physcadplugin`;
  const file = `dist/${name}`, notes = "dist/release-notes.md";
  mkdirSync("dist", { recursive: true });
  run("git", "archive", "--format=zip", `--output=${file}`, commit, ...FILES);
  writeFileSync(notes, `${changes}\n\n### Install\n\nDownload \`${name}\` below and install it from PhysCAD's plugin preferences.\n`);
  console.log(`Built ${file}`);

  if (dryRun) {
    console.log(`\nv${current} -> ${tag}. Release notes:\n\n${readFileSync(notes, "utf8")}`);
    console.log("Dry run: nothing was committed, tagged or published.");
    if (problems.length) fail(`${tag} can't be released yet:\n- ${problems.join("\n- ")}`);
    return;
  }

  if (!unpublished) {
    run("git", "tag", "--annotate", tag, "--message", tag, commit);
    try {
      // Both or neither.
      run("git", "push", "--quiet", "--atomic", "origin", `${commit}:refs/heads/main`, `refs/tags/${tag}`);
    } catch (error) {
      run("git", "tag", "--delete", tag);
      throw error;
    }
    run("git", "merge", "--quiet", "--ff-only", commit);
  }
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
