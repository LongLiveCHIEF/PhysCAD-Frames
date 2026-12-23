// How commit-and-tag-version, run by tasks/release.mjs, updates plugin.json and CHANGELOG.md.
const plugin = {
  filename: "plugin.json",
  // Changes only the version: the built-in JSON updater would lay the whole file out again.
  updater: {
    readVersion: (text) => JSON.parse(text).version,
    writeVersion: (text, version) => text.replace(/("version":\s*")[^"]*/, (_, before) => before + version),
  },
};

export default {
  packageFiles: [plugin],
  bumpFiles: [plugin],
  // Written above the newest version every time: change the changelog's introduction here.
  header: `# Changelog

Changes to the Aluminum Extrusion Generator, newest version first. Versions follow
[Semantic Versioning](https://semver.org) and commits follow
[Conventional Commits](https://www.conventionalcommits.org), in the layout Commitizen uses.
`,
  // Commits of any other type are left out of the changelog and don't make a release, unless they are breaking.
  types: [
    { type: "feat", section: "Feat" },
    { type: "feature", section: "Feat" },
    { type: "fix", section: "Fix" },
    { type: "perf", section: "Perf" },
    { type: "revert", section: "Revert" },
  ],
};
