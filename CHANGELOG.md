# Changelog

Changes to the Aluminum Extrusion Generator, newest version first. Versions follow
[Semantic Versioning](https://semver.org) and commits follow
[Conventional Commits](https://www.conventionalcommits.org), in the layout Commitizen uses.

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
