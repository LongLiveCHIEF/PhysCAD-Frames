# Changelog

Changes to Frames, newest version first. Versions follow
[Semantic Versioning](https://semver.org) and commits follow
[Conventional Commits](https://www.conventionalcommits.org), in the layout Commitizen uses.

## [0.5.0](https://github.com/LongLiveCHIEF/PhysCAD-Frames/compare/v0.4.0...v0.5.0) (2026-12-25)

### ⚠ BREAKING CHANGES

* the plugin id is now `com.github.longlivechief.frames`
  instead of `com.github.longlivechief.aluminum-extrusion-generator`. The
  plugin's command names include the id, so they change too. PhysCAD may
  treat Frames as a separate plugin from an installed Aluminum Extrusion
  Generator.

### Feat

* rename the plugin to Frames ([501735d](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/501735d797c7f060dce4c15cc2929269087cab89))
* show an assembled frame on the toolbar button ([7376004](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/7376004abf4dfd7012ef98542b25d37c55ea8d0b))

## [0.4.0](https://github.com/LongLiveCHIEF/PhysCAD-Frames/compare/v0.3.0...v0.4.0) (2026-12-24)

### Feat

* run extrusions along picked sketch lines at their length ([0ade758](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/0ade758307d3392dec57b34185a533c54128c809))

### Fix

* make start, middle and end refer to the extrusion ([9550b7a](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/9550b7ad9b5bf23d81602f60e23ebfc4ebd04a04))
* turn picking on when `Picked geometry` is chosen ([c83be64](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/c83be64e225374620136d5107e7592e1a09e9922))

## [0.3.0](https://github.com/LongLiveCHIEF/PhysCAD-Frames/compare/v0.2.0...v0.3.0) (2026-12-24)

### Feat

* add channel centers as reference points ([b91a9c2](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/b91a9c2976e990436a0ebbdf5e68531a26c3fad7))
* choose which origin plane to generate along ([b0c5339](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/b0c5339815da9d1a562c1e89de624c5959b04b80))
* place bodies along picked sketch lines with a live preview ([4503e86](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/4503e864538e57ee175d04867ae12c1535270310))

### Fix

* keep the channel center points in generated sketches ([b8fd8e2](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/b8fd8e2cc63ebf6b20514c66f8510add4df08bc8))
* keep the preview right when the model is edited ([9bc2b4d](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/9bc2b4d22a092c4b43973fd8d9693c516cc14725))
* remove the confusing `Blank sketch` button ([de851c5](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/de851c577eb53f988b3aa67114a5315a2e09bf46))
* show the preview for bodies on the origin and for sketches ([822b051](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/822b0513bbcd4a705e15174c0d96a1fa3b5e17d1))

## 0.2.0 (2026-12-23)

### Feat

- choose a T-slot or V-slot profile
- draw the profile as a sketch, in a new sketch or on points picked in an existing one
- place bodies on picked faces, edges, corners, hole rims, sketch points or origin planes, each with a rigid joint
- choose the reference point that is placed: a corner, midpoint or center of the profile, at the start, middle or
  end of the length
- set how a placed body sits: out of the face, in through it or flat along it, with a turn angle
- zoom the profile preview by scrolling
- give new bodies the material Aluminum 6061-T6

### Docs

- describe body placement and sketches in the README, with screenshots
- start this changelog

### Upgrading

- The plugin now also needs the `model.read` permission, to see what is picked. PhysCAD asks for it when updating from 0.1.0.
- Extrusions made with 0.1.0 stay as they were: T-slot, held by the center of their start.

## 0.1.0 (2026-12-23)

### Feat

- generate T-slot extrusions in the 20, 30 and 40 mm series, 1 to 4 cells each way, up to 6000 mm long, with an
  optional center bore
- edit an extrusion from its timeline tile
- add an extrusion profile icon
