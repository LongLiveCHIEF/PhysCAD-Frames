# Contributing

## Tools

The project's tools (Node, npm, the GitHub CLI, Commitizen and commit-and-tag-version) are listed in mise.toml. With [mise](https://mise.jdx.dev) installed:

```sh
mise trust
mise install
```

## Development

- plugin.json: its name, id, permissions, panels and the "extrusion" feature.
- src/build.js: the geometry. src/main.js: the commands, input checks and the format of a profile (`section`).
- src/profiles.json: the standard shapes, tube and pipe sizes; main.js says how it's laid out. Tests: `node --test`.
- src/sketch.js: reads a profile out of a sketch. tests/basic.physcad: a document whose sketches the tests use.
- src/panels/: panel.html / panel.js, the panel, with picker.js, its lists that filter as you type, groups.html / groups.js, the Frame groups panel, and trim.html / trim.js, the Trim frames panel. A page names its scripts
  relative to its own folder; everything else, such as `physcad.plugin.file()` and icons, is relative to plugin.json's.
- src/icons/: the plugin's icon and those of the Frame groups and Trim frames menu items.
- physcad-plugin.d.ts: the plugin API's types. The scripts in src/ point at it
  (such as `/// <reference path="../physcad-plugin.d.ts" />`), and jsconfig.json tells the editor about them,
  so VS Code (or another editor that reads jsconfig.json) offers `physcad.` and its docs as you type.
  Set "checkJs": true in jsconfig.json to have it mark type mistakes too.

PhysCAD runs this folder while it's loaded in developer mode (Preferences, Plugins, Developer: load from folder…)
and starts it again whenever a file here changes. To share it, zip plugin.json and src/ (plugin.json at the top)
and name the zip something.physcadplugin.

Writing it in TypeScript: put the .ts files in a folder of their own, such as ts/, compile them to the .js files in src/
(e.g. `tsc` with a tsconfig.json whose files include physcad-plugin.d.ts), and add that folder to devIgnore.
Don't add src/ there: the plugin runs from it.

A newer PhysCAD may add to the API, but it doesn't update physcad-plugin.d.ts here: after updating PhysCAD, run `mise run update-types`.

## Tests

```sh
mise run test
```

This runs every `tests/*.test.mjs` with Node's own test runner. They check the geometry src/build.js describes, the command in
src/main.js against a stand-in for PhysCAD, the files plugin.json names, and, against a stand-in for its page, how the panel makes
a profile from a sketch. That uses the sketches in tests/basic.physcad, which you can open and change in PhysCAD: keep their names, and expect to
update the tests with them. They don't cover how PhysCAD draws it or how the rest of the panel behaves, so try those in PhysCAD. GitHub runs the tests on each pull request and each push to `main`.

## Plugin API types

physcad-plugin.d.ts describes PhysCAD's plugin API to your editor. PhysCAD writes it only when it makes a new plugin project, so after
updating PhysCAD, bring it up to date:

```sh
mise run update-types
```

This takes the types from the PhysCAD installed on your computer; `--app <path>` says where that is if it isn't found, and `--check` only
tells you whether the file is out of date. Look through `git diff physcad-plugin.d.ts` for what is new. The plugin doesn't need the file to run.

## Screenshots

Always update the screenshots when you create a pull request: take those again that your change makes out of date, and include them in it.
README.md's pictures are in docs/, and its main one is assets/listing-screenshot.png.

## Pull request builds

GitHub also builds the plugin from each pull request, when it is opened and each time it is updated, and attaches the package to the
**Pull request build** run (.github/workflows/pull-request.yml). README.md tells users how to
[download and try it](README.md#trying-a-pull-request); you can review a pull request the same way.

- It builds the pull request merged into `main`, so there is no build while the two conflict. It doesn't wait for the tests: check that they pass too.
- The version is the one in plugin.json with `-pr.<pull request>.<build ID>` added, such as `0.5.0-pr.13.51960407494`. The build ID is
  GitHub's run ID, the number in the run's address, so a version someone reports leads to
  `https://github.com/LongLiveCHIEF/PhysCAD-Frames/actions/runs/<build ID>`. It is set only in the build, so don't commit it.
- GitHub may hold the runs of a first-time contributor's pull request until a maintainer approves them. Read the changes first.
- A build is deleted after 90 days. To make a new one, push to the pull request, or close and reopen it.

## Commits and versions

Commits follow [Conventional Commits](https://www.conventionalcommits.org), as Commitizen writes them. Versions follow
[Semantic Versioning](https://semver.org) and are worked out from the commits since the last release:

| Commit | Next version | In the changelog |
| --- | --- | --- |
| `feat: …` | minor: 0.2.0 → 0.3.0 | yes |
| `fix: …`, `perf: …`, `revert: …` | patch: 0.2.0 → 0.2.1 | yes |
| `feat!: …`, or a `BREAKING CHANGE:` footer | major: 1.2.0 → 2.0.0 (minor before 1.0.0) | yes |
| `docs: …`, `chore: …`, `build: …` and others | no release | no |

The first line of a commit becomes its line in the changelog, so write it for the plugin's users. Don't edit `version` in
plugin.json or add versions to CHANGELOG.md by hand: releasing does both. Its settings are in .versionrc.mjs.

## Releasing

On GitHub, open **Actions**, then **Release**, then **Run workflow**, on `main`. It runs the tests first. *Dry run* is ticked to begin
with: it shows the next version's release notes and attaches the built package to the run, but publishes nothing. Install that
package in PhysCAD and try it, then run the workflow again with *Dry run* unticked to publish.

The same can be done from your own computer. That needs the GitHub CLI signed in (`gh auth login`), and permission to push to `main`.

1. Merge the changes into `main`, then switch to `main` and pull.
2. Check it. This shows the next version and its release notes and builds the package, but commits, tags and publishes nothing:

   ```sh
   mise run release --dry-run
   ```

3. Install the built `.physcadplugin` file from `dist/` in PhysCAD and try it.
4. Publish it:

   ```sh
   mise run release
   ```

Either way, the task updates plugin.json and CHANGELOG.md in a `chore(release): 1.2.3` commit, tags it `v1.2.3`, and pushes both
straight to `main`. Then it creates a GitHub release with those changes as its notes and the `.physcadplugin` file attached.

To choose the version yourself, fill in the workflow's version box, or add `--release-as` with a version, or `major`, `minor` or `patch`. Version 1.0.0 has to
be chosen this way. A version with a suffix, such as `--release-as 1.2.3-beta.1`, is marked as a pre-release.

It stops before changing anything if you are not on `main`, have uncommitted changes, are not level with `origin/main`,
or there is nothing to release. If it stops after pushing but before publishing, run it again and it carries on from there.

The package holds only the files listed in .github/actions/package/action.yml, which the workflows use with the
[packaging action](https://github.com/LongLiveCHIEF/physcad-plugin-action), and in `FILES` in tasks/release.mjs, which
`mise run release` uses on your own computer. Add any new file the plugin needs to both; a test checks that they match.

## The T-slot profiles

src/extrusions.json is made by `mise run extrusions`, from the dimensions in tasks/extrusions.mjs. Change them there, not in the JSON.

## Adding a task

Each file in `tasks/` is a mise task named after the file. Its first line says what runs it, such as `#!/usr/bin/env node`,
a `//MISE description="…"` line describes it in `mise tasks`, and `//USAGE` lines declare its options, which
`mise run <task> --help` shows. On macOS and Linux the file must be executable; from Windows,
`git add --chmod=+x tasks/<file>` records that.
