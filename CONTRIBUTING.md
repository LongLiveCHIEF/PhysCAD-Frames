# Contributing

## Tools

The project's tools (Node, npm and the GitHub CLI) are listed in mise.toml. With [mise](https://mise.jdx.dev) installed:

```sh
mise trust
mise install
```

## Commits and versions

- Commits follow [Conventional Commits](https://www.conventionalcommits.org), as Commitizen writes them: `feat: …`, `fix: …`, `docs: …`.
- Versions follow [Semantic Versioning](https://semver.org). Each one has its own section in CHANGELOG.md.

## Releasing

Releasing needs push access to the repository, and the GitHub CLI signed in (`gh auth login`).

1. Raise `version` in plugin.json.
2. Add a section for it to the top of CHANGELOG.md, headed `## 1.2.3 (2026-01-31)`. It becomes the release notes.
3. Merge both into `main`, then switch to `main` and pull.
4. Check it. This builds the package and shows the release notes, but tags and publishes nothing:

   ```sh
   mise run release --dry-run
   ```

5. Install the built `.physcadplugin` file from `dist/` in PhysCAD and try it.
6. Publish it:

   ```sh
   mise run release
   ```

The task tags the commit `v1.2.3`, pushes the tag, and creates a GitHub release with the `.physcadplugin` file attached.
A version with a suffix, such as `1.2.3-beta.1`, is marked as a pre-release.

It stops before tagging if you are not on `main`, have uncommitted changes, are not level with `origin/main`, have no
changelog section for the version, or have released the version already. If it stops between tagging and publishing,
run it again on the same commit and it carries on from there.

The package holds only the files listed in `FILES` in tasks/release.mjs. Add any new file the plugin needs to that list.

## Adding a task

Each file in `tasks/` is a mise task named after the file. Its first line says what runs it, such as `#!/usr/bin/env node`,
a `//MISE description="…"` line describes it in `mise tasks`, and `//USAGE` lines declare its options, which
`mise run <task> --help` shows. On macOS and Linux the file must be executable; from Windows,
`git add --chmod=+x tasks/<file>` records that.
