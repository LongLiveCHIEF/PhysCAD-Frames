# Changelog

Changes to Frames, newest version first. Versions follow
[Semantic Versioning](https://semver.org) and commits follow
[Conventional Commits](https://www.conventionalcommits.org), in the layout Commitizen uses.

## [1.1.0](https://github.com/LongLiveCHIEF/PhysCAD-Frames/compare/v1.0.0...v1.1.0) (2027-01-01)

### Feat

* add AISC structural shapes and a profile picker with pictures ([7f19351](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/7f19351b883faa7ecadc3faa3b78ce34093eec3e)), references [#35](https://github.com/LongLiveCHIEF/PhysCAD-Frames/issues/35)
* preview new frames without adding them to the document ([6c9ec62](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/6c9ec62cba4a13a4b8d7f5232e26dc1ffea5e20d))
* say what each toolbar menu item does in a tooltip ([e8afb7f](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/e8afb7f6d1dee05ee74f6ce2dd1061feeac1c52c))
* update frames when the sketch they're on changes ([ab558f6](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/ab558f69753fb2a675add974c5456ee05aee18ca)), references [#35](https://github.com/LongLiveCHIEF/PhysCAD-Frames/issues/35)

### Fix

* put default options first and show Length only when it's set ([586c17d](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/586c17d505339ae4403a8671a53657aca63bbf7d))
* revolve flat frames about their own length ([1e2a293](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/1e2a29307914229780ca620a2d86cbd459ed092a))

## [1.0.0](https://github.com/LongLiveCHIEF/PhysCAD-Frames/compare/v0.9.0...v1.0.0) (2026-12-29)

### Feat

* choose 80/20 extrusions by their options, with part number, material and finish ([5599c56](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/5599c5623343b6591bb692e1c08ae719400b4a2d))

## [0.9.0](https://github.com/LongLiveCHIEF/PhysCAD-Frames/compare/v0.8.0...v0.9.0) (2026-12-29)

### Feat

* group the toolbar buttons in one menu ([79413e9](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/79413e917b4e5647a74c22d43f5759b641e87aa2))
* join frames with butt, coped butt and miter corners ([23535d6](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/23535d685741a081f9ac761a742ea8ad6f5dddd9))
* trim frames by each other, or to a face, edge or plane ([29a5a23](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/29a5a233b280a6614a413030547e76167e99c39b)), closes [#25](https://github.com/LongLiveCHIEF/PhysCAD-Frames/issues/25)

### Fix

* pick the face to trim to with one click, and preview all frames ([be8717d](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/be8717d203fc6047eb95ce02678d7dfff3bb6dc0))
* say what Trim to face boundaries does in a tooltip ([b8041c5](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/b8041c5eb97e17118c8bf03dd89b25e5dd939985))

## [0.8.0](https://github.com/LongLiveCHIEF/PhysCAD-Frames/compare/v0.7.0...v0.8.0) (2026-12-28)

### Feat

* name new frames "Frame" in the timeline ([a874a3b](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/a874a3bc361ab5d6954a84e57de85d1134f6188b))
* rename a frame in the Frames panel ([82dbbba](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/82dbbba04351cb847fc1facf552a5431ea8b495f))
* rename frames in the Frame groups panel, and select them there without opening Frames ([ec9fd46](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/ec9fd4606e40897180e9831e9a49ec6d999b203f))
* rename the frames of a group in the Frames panel ([3be9f44](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/3be9f44cf7b9a4ad2e3f26399652d06729911406))

### Fix

* don't open the Frames panel when a frame is selected ([2ba3d5b](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/2ba3d5bc231eab44c6e44c6e8b80c0c9ef7529c5))
* give every profile points at its four outer corners ([d39e60b](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/d39e60bdbc95dc9507f6da4665bfa1293c40f82e))
* keep PhysCAD's right-click menus open while the panels are ([f65f138](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/f65f1389c14bd243f17c9ff453dcbd4fa8235222))

## [0.7.0](https://github.com/LongLiveCHIEF/PhysCAD-Frames/compare/v0.6.0...v0.7.0) (2026-12-27)

### Feat

* make frames from any sketch in the document, in any material ([847bbee](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/847bbeebcf236ac0af8a1e5f56fe08ac6e40654b))

## [0.6.0](https://github.com/LongLiveCHIEF/PhysCAD-Frames/compare/v0.5.0...v0.6.0) (2026-12-27)

### Feat

* add standard steel tube, steel pipe and PVC pipe profiles ([ea1b7a3](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/ea1b7a38c1ca2678ebe84fc7ba968ed47fdfc259))
* choose the profile first in the Frames panel ([dea63e9](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/dea63e95b85e4139db2b22688fa9095414191bc3))
* edit an extrusion and its placement by selecting it ([22998b7](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/22998b706e39eae5f812371dc2633ed136c11c20))
* keep frames together in named frame groups ([bac147c](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/bac147c05ef1bdc9490f595621e157dd40a8bc9b))
* load a whole frame group into the Frames panel to change it ([ce37db7](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/ce37db7ce60c8e1620a0637f6d001f16cbe18d0c))
* orient each picked extrusion on its own and name frame groups ([502d621](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/502d62105063304fcc2e93d9a17e240fc4d40ca4))
* pick sketch lines without opening the sketch ([207a317](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/207a3173bd7143ac5ac5429cbfa93855251f7e6e))
* show each frame group as one tile in the timeline ([8d0556a](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/8d0556ac060c2f8e025b4f7a0a5ad2da3fb0d681))
* trim frames with miter and butt joints ([c93b82a](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/c93b82a9fb7ea7659f0818475503d541825d5944))

### Fix

* make the profile lists readable in the dark and light looks ([de5955d](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/de5955d5340a0efa308341c9d3d86ef9d2043598))
* open the Trim frames panel on the last joint made, not on None ([9a9384b](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/9a9384b643bbf45542c98ea73defd7874653104d))
* preview trims in the model, and undo them when the panel closes ([9cf0fe0](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/9cf0fe025ce22fff3bf275d3943c828d45367749))
* remove previews left in the model after the Frames panel closes ([0c64ee6](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/0c64ee61893b160de01de0d5182de74f050afdaf))

### Revert

* trim frames with miter and butt joints ([8e43813](https://github.com/LongLiveCHIEF/PhysCAD-Frames/commit/8e438130b2830db05251e09ff187671b8041d562))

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
