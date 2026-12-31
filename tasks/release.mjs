#!/usr/bin/env node
//MISE description="Work out the next version from the commits, update plugin.json and CHANGELOG.md, and publish it on GitHub"
//USAGE flag "--dry-run" help="Show the next version and its release notes and build the package, but commit, tag and publish nothing"
//USAGE flag "--release-as <version>" help="Use this version (such as 1.0.0 or 0.3.0-beta.1), or major, minor or patch, instead of working it out"
//USAGE flag "--prepare" help="Only commit the next version here and write its release notes to dist/, for the release workflow to package"
//USAGE flag "--publish <file>" help="Only tag, push and publish what --prepare committed, with this package attached"
// .versionrc.mjs says which commits count and how the files are updated.
import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// What goes in the package. A new file the plugin needs has to be added here and in .github/actions/package/action.yml.
const FILES = [
  "plugin.json", "src/main.js", "src/build.js", "src/sketch.js", "src/profiles.json", "src/extrusions.json",
  "src/panels/panel.html", "src/panels/picker.js", "src/panels/panel.js", "src/panels/groups.html", "src/panels/groups.js",
  "src/panels/trim.html", "src/panels/trim.js",
  "src/icons/icon.svg", "src/icons/groups.svg", "src/icons/trim.svg"
];
const NOTES = "dist/release-notes.md";
const packageName = (version) => `frames-${version}.physcadplugin`;
const releaseMessage = (version) => `chore(release): ${version}`;

const run = (command, ...rest) => execFileSync(command, rest, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const fail = (message) => { throw new Error(message); };
const tagsOn = (commit) => run("git", "tag", "--points-at", commit).split("\n");
const versionIn = (folder) => JSON.parse(readFileSync(join(folder, "plugin.json"), "utf8")).version;

/** The changelog's text for a version, without its heading (## 1.2.3 or ## [1.2.3](link)). */
function changesIn(folder, version) {
  const sections = readFileSync(join(folder, "CHANGELOG.md"), "utf8").split(/^(?=##? \[?\d)/m);
  const section = sections.find((text) => text.replace(/^#+ \[?/, "").split(/[\] ]/, 1)[0] === version);
  return section?.slice(section.indexOf("\n")).trim() ?? "";
}

/** Commits the next version in a temporary worktree, leaving this folder and its branch alone. */
function prepare(releaseAs) {
  const folder = mkdtempSync(join(tmpdir(), "frames-release-"));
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
    run("git", "-C", folder, "commit", "--quiet", "--all", "--message", releaseMessage(version));
    return { version, changes, commit: run("git", "-C", folder, "rev-parse", "HEAD") };
  } finally {
    rmSync(folder, { recursive: true, force: true });
    run("git", "worktree", "prune");
  }
}

/** Checks that a release can be made from here, and commits the next version without moving this branch to it. */
function next(releaseAs) {
  // The release is made from GitHub's main, so nothing local may differ from it.
  const problems = [];
  run("git", "fetch", "--quiet", "--tags", "origin", "main");
  const head = run("git", "rev-parse", "HEAD");
  const branch = run("git", "branch", "--show-current");
  if (branch !== "main") problems.push(`Switch to main first (now on ${branch || "no branch"})`);
  if (run("git", "status", "--porcelain")) problems.push("Commit or remove the uncommitted changes (they are not in what is built)");
  if (head !== run("git", "rev-parse", "origin/main")) problems.push("This commit is not the latest on origin/main: pull or push first");

  const released = JSON.parse(run("gh", "release", "list", "--limit", "1000", "--json", "tagName")).map(({ tagName }) => tagName);

  // An earlier run may have pushed the tag and then failed to publish: carry on from there.
  const current = versionIn(".");
  const unpublished = !released.includes(`v${current}`) && tagsOn(head).includes(`v${current}`);
  if (unpublished) console.log(`v${current} is tagged but not published yet: finishing it.`);
  const { version, changes, commit } = unpublished
    ? { version: current, changes: changesIn(".", current), commit: head }
    : prepare(releaseAs);
  const tag = `v${version}`;
  if (!unpublished && (run("git", "tag", "--list", tag) || released.includes(tag))) problems.push(`${tag} already exists`);
  if (!/^\* |^- /m.test(changes)) problems.push(`Nothing to release: no feat, fix, perf, revert or breaking commit since v${current}`);

  mkdirSync("dist", { recursive: true });
  writeFileSync(NOTES, `${changes}\n\n### Install\n\nDownload \`${packageName(version)}\` below and install it from PhysCAD's plugin preferences.\n`);
  return { current, version, commit, problems };
}

/** Tags the release commit, pushes both to main and publishes the package. */
function publish(file, version, commit) {
  const tag = `v${version}`;
  if (!existsSync(file)) fail(`There is no package at ${file}`);
  if (!tagsOn(commit).includes(tag)) {
    if (run("git", "log", "-1", "--format=%s", commit) !== releaseMessage(version)) fail(`This commit is not the release of ${tag}: run --prepare first`);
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
  const url = run("gh", "release", "create", tag, file, "--verify-tag", "--title", tag, "--notes-file", NOTES,
    ...(version.includes("-") ? ["--prerelease"] : []));
  console.log(`Released ${tag}: ${url}`);
}

function release() {
  const { values } = parseArgs({ options: {
    "dry-run": { type: "boolean" }, "release-as": { type: "string" }, prepare: { type: "boolean" }, publish: { type: "string" },
  } });
  const releaseAs = values["release-as"];
  if (releaseAs !== undefined && !/^(major|minor|patch|\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?)$/.test(releaseAs)) {
    fail(`--release-as takes major, minor, patch or a version such as 1.0.0, not "${releaseAs}"`);
  }
  process.chdir(fileURLToPath(new URL("..", import.meta.url)));
  if (values.publish) return publish(values.publish, versionIn("."), run("git", "rev-parse", "HEAD"));

  const { current, version, commit, problems } = next(releaseAs);
  const cannot = `Can't release v${version}:\n- ${problems.join("\n- ")}`;
  if (problems.length && !values["dry-run"]) fail(cannot);
  if (values.prepare) {
    run("git", "merge", "--quiet", "--ff-only", commit);
    console.log(`v${current} -> v${version}, committed here but not pushed.`);
    return;
  }

  // git archive takes the files as committed, with the new version in plugin.json.
  const file = `dist/${packageName(version)}`;
  run("git", "archive", "--format=zip", `--output=${file}`, commit, ...FILES);
  console.log(`Built ${file}`);
  if (values["dry-run"]) {
    console.log(`\nv${current} -> v${version}. Release notes:\n\n${readFileSync(NOTES, "utf8")}`);
    console.log("Dry run: nothing was committed, tagged or published.");
    if (problems.length) fail(cannot);
    return;
  }
  publish(file, version, commit);
}

try {
  release();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
