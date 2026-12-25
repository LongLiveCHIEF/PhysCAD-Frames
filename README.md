# Aluminum Extrusion Generator

A PhysCAD plugin that makes T-slot or V-slot aluminum extrusions: 20, 30 or 40 mm series, 1 to 4 cells each way,
any length up to 6000 mm, with an optional center bore. It also makes [standard steel tube and pipe and PVC pipe](#tube-and-pipe).
Each one is a single timeline feature; double-click its tile to edit it. New extrusions are given the material
Aluminum 6061-T6; editing one keeps whatever material it has by then.

![Two extrusions jointed to a plate: one standing on its corner, one lying flat along its edge](docs/jointed-extrusions.png)

## The preview

The model shows a preview of what **Create** would make, wherever it goes: on the origin, on picked geometry or in a
sketch. A sketch's profile shows as a thin plate on the sketch's plane. The preview follows every choice, and goes away
when nothing is picked to place on or the panel is closed.

- After a body is made on the origin or a sketch is drawn, and after switching to another document, it comes back with
  the next change in the panel or the next pick.
- A body on a curved face can't be previewed, but Create works there.
- The preview is a body called *Preview* in the document: don't save while it shows, or it is saved too (opening the
  panel again removes it).

## Tube and pipe

*Standard* chooses between the aluminum extrusions and the standard profiles. Pick a *Type*, a *Size* and then the *Profile*,
which sets the wall:

| Standard | Types |
| --- | --- |
| AISC | Square, rectangular and round HSS, and steel pipe (Std, x-Strong, xx-Strong) |
| ANSI / ASTM | Square and rectangular mechanical tube (A513), PVC pipe (D1785, schedule 40 and 80) |
| ISO / EN | Square, rectangular and round hollow sections (EN 10219), PVC pipe (ISO 1452) |
| AS/NZS | Square, rectangular and round hollow sections (AS/NZS 1163) |

New steel ones are given the material Steel 1018, the nearest PhysCAD has to structural steel, and PVC ones PVC. A body
keeps the whole profile it was made from, so it doesn't change if the lists do. Everything below works the same for all profiles.

## Your own profiles

Open *Your own profiles* in the panel to make a profile from a sketch:

1. Draw the profile at full size in a sketch, or bring a supplier's DXF drawing into one with PhysCAD.
2. Click one of the sketch's lines, type a *Name*, choose a *Material* if you like, and press **Save from sketch**.

Everything in the sketch makes the profile, except construction geometry: one closed outline, with any holes inside it. Only
lines, arcs and circles can be used, 400 at most. If something is wrong, a message says what, such as where there's a gap. The
profile's middle becomes its origin, and the sketch's points become reference points.

Saved profiles are listed under *Standard*, **Custom**, and work like the others. They're kept on this computer. **Export** saves the
chosen one as a file, **Export all** saves every one, and **Import** adds those in a file, to share them or move them. Saving or importing
one with the name of a saved one asks before replacing it. A body keeps the profile it was made from, so replacing or removing a
saved profile doesn't change it, and the document opens the same on a computer without it.

## Placing a body

New bodies go in the active component.

<img src="docs/panel-body.png" width="360" alt="The panel set to run a body along a picked sketch line, listed under Geometry">

**Place on: Origin** puts the reference point on the origin. *Generate along* chooses the plane the profile is on, and the
length runs straight out of it: **XY** along +Z, **XZ** along −Y or **YZ** along +X. To change the plane later, make a new
extrusion: editing one keeps where it is.

**Place on: Picked geometry** puts an extrusion on each thing in the *Geometry* list. While **+** is on, whatever is clicked in the model is added to the list. The **×** beside a row removes it and
**Clear** empties the list. Click **+** to turn it off and click around the model without adding anything; the empty list then says
"Picking is off". Choosing *Picked geometry* turns it back on.

- Pick a face (its center), an edge, a hole's rim (its center), a line, arc or circle of a sketch, a sketch point or an
  origin plane. Splines and other sketch curves can't be used.
- Picking a line of a sketch runs the extrusion along it, at the line's length: *Direction* changes to **Flat**, *Turn* to 0° and
  *Length from* to **Picked edges**. Change any of them to place it differently. Your own choices come back once no line is in the list.
- To run an extrusion along a body's edge, choose *Direction* **Flat** and *Length from* **Picked edges**: it then
  spans it from end to end.
- *Length from*: **Set length** uses the *Length* box for all of them; **Picked edges** gives each extrusion the length of
  the straight edge or sketch line it's on. Anything else picked has no length to match and uses the *Length* box.
- *Along length* chooses the point along the extrusion that is placed: its **Start**, **Middle** or **End**. On an edge or a sketch
  line it goes at the middle. Lying **Flat** at a set length, it lines up with the same point of the line instead, start to start.
  To place on a corner, pick it with PhysCAD's selection filter set to points.
- An edge or corner uses the flat face beside it that faces up most. Pick another face beside it as well to use that one.
- *Direction*: **Out** of the face, **In** through it, or **Flat** along it with the profile's top (+Y) side out.
  *Turn* rotates it about the way out.

The reference point is the point of the extrusion that lands there. Click it in the preview (a corner,
a midpoint, a hole's or cavity's center, or the center of a channel's opening, level with the outer face; scroll to
zoom), and use *Along length* to put it at the start, middle or
end of the length. It stays put when the size is edited later, so the extrusion grows away from it.

An extrusion placed on a body gets a rigid joint to it, and follows that body. One placed on an origin plane, or on a
sketch that isn't on a body's face, is fixed in space, with no joint. Neither follows later changes to a sketch's points
or lines, and a length taken from an edge or line is set once: edit the extrusion to change it.

## Drawing a sketch

<img src="docs/panel-sketch.png" width="360" alt="The panel set to draw a sketch"> <img src="docs/sketch.png" width="360" alt="A V-slot 40x20 profile drawn as a sketch">

**Create as: Sketch** draws the profile in a new sketch, or on points picked in an existing one, by the same
reference point. For a new sketch, *Generate along* chooses its plane: **XY**, **XZ**, **YZ**, or **Picked** for a flat face
or plane selected in the model. The center of each channel's opening is drawn as a sketch point, to dimension from or place
things on. A sketch is plain geometry: it doesn't follow the generator afterwards as a body does.

## Dimensions

Slot dimensions are nominal (the `SERIES` table in build.js). Makers differ slightly: check them
against your supplier's drawing before relying on a fit. The V-slot opening is only a scaled guess for
the 30 and 40 series; many "4040 V-slot" parts are really the 20 series with 2 columns and 2 rows.

Tube and pipe are drawn at their nominal size and wall (PVC pipe to ASTM D1785 at its least wall), with these outside corner
radii in wall thicknesses: AISC and A513, 2; EN 10219, 2 up to 6 mm, 2.5 up to 10 mm and 3 above; AS/NZS 1163, 2 up to 3 mm and 2.5 above.
Mills vary, and A513 gives no figure, so its corners are a guess. AISC sizes are from the AISC shapes database; the others are common sizes from
suppliers' tables, not everything in the standard.

## Development

- plugin.json: its name, id, permissions, panels and the "extrusion" feature.
- build.js: the geometry. main.js: the commands, input checks and the format of a profile (`section`).
- profiles.json: the standard tube and pipe sizes; main.js says how it's laid out. Tests: `node --test`.
- custom.js: reads a profile of your own out of a sketch or a file.
- panel.html / panel.js: the panel.
- physcad-plugin.d.ts: the plugin API's types. main.js and panel.js point at it
  (`/// <reference path="./physcad-plugin.d.ts" />`), and jsconfig.json tells the editor about them,
  so VS Code (or another editor that reads jsconfig.json) offers `physcad.` and its docs as you type.
  Set "checkJs": true in jsconfig.json to have it mark type mistakes too.

PhysCAD runs this folder while it's loaded in developer mode (Preferences, Plugins, Developer: load from folder…)
and starts it again whenever a file here changes. To share it, zip the folder's files (plugin.json at the top)
and name the zip something.physcadplugin.

Writing it in TypeScript: put the .ts files in src/, compile them to main.js and panel.js here
(e.g. `tsc` with a tsconfig.json whose files include physcad-plugin.d.ts), and keep src/ out of the plugin
with devIgnore (it already is).

A newer PhysCAD may add to the API: make a new project then to get its physcad-plugin.d.ts.
