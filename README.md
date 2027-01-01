# Frames

A PhysCAD plugin that makes aluminum extrusions: [80/20's T-slot profiles](#extrusion-options), fractional and metric, MakerBeam, V-slot and C-beam, any length up to 6000 mm,
each with its part number, material and finish. It also makes [standard steel tube and pipe and PVC pipe](#tube-and-pipe),
and frames of [any profile you draw in a sketch](#a-profile-from-a-sketch).
Each one is a single timeline feature; [click it to edit it](#changing-extrusions).

![A table made of 40 mm T-slot extrusions in PhysCAD, with one of its rails open in the Frames panel](assets/listing-screenshot.png)

## The preview

The model shows a preview of what **Create** would make, wherever it goes: on the origin, on picked geometry or in a
sketch. A sketch's profile shows as a thin plate on the sketch's plane. The preview follows every choice, and goes away
when nothing is picked to place on, when what's picked has no length to use, or when the panel is closed.

- After a body is made on the origin or a sketch is drawn, and after switching to another document, it comes back with
  the next change in the panel or the next pick.
- A body on a curved face can't be previewed, but Create works there.
- While one of PhysCAD's own tools is in use, the preview is away. It comes back once you put the tool down.
- The preview is only shown: it isn't saved with the document and isn't a step for Undo. (Version 1.0 could leave a body called
  *Preview* in a document saved while it showed. Opening the panel in that document deletes it.)
- It takes PhysCAD 0.9.52 or later. In an earlier one, everything but this preview works.

## Extrusion options

For an *Aluminum extrusion*, these set the profile. T-slot ones are the 115 profiles in 80/20's Catalog 26, so only what is really made can be chosen. An option that doesn't go with the
others can still be picked: its list says what else changes, as in **3 (lite)**.

- *Slot*: **T-slot** or **V-slot**.
- *Category*: **Metric** or **Fractional** (inches), for T-slot. V-slot is all metric.
- *Dimensions*: width x height. The metric T-slots have MakerBeam (10x10) and MakerBeam XL (15x15) too. V-slot has 20x20, 20x40, 20x60, 20x80, 40x40 and the 40x80 C-beam.
- *Weight*: **Standard**, **Lite** or **Ultra lite**.
- *Surface*: **Grooved** or **Smooth**, for fractional ones.
- *Open faces*: how many faces have slots.
- *Profile corner*: **Square**, **Quarter round** or a **45° cut**.
- *Center bore*: for V-slot and MakerBeam only. It starts at the usual size.

Rows with nothing to choose aren't shown.

<img src="docs/panel-options.png" width="360" alt="The panel set to a fractional 1.5x1.5 in T-slot extrusion, with its part number 1515 under the options">

These set what it's made of, and don't change its shape:

- *Material*: aluminum **6005A-T61** (where T-slot starts), **6063-T6**, **6063-T5** (where V-slot starts) or **6061-T6**. **FRP** is only for 1.5x1.5 in, as 1515FRP-Black. The ones PhysCAD
  doesn't have are added to the document as custom materials. 80/20's catalog gives 6063-T6 for all its aluminum profiles.
- *Finish*: **Anodized** in silver, black, blue or a color code; **Powder coat** in a color code; **Brushed** or **Polished**, which look like stainless steel. A color code is like #2f6fde.

![Seven profiles in a row, in different finishes](docs/profiles.png)

From left to right: 1010 in silver, 1503 in orange powder coat, 40-4094 in blue, 1517-LS in red powder coat, 40-4080 polished, V-slot 20x40 brushed and a C-beam in black.

### Part numbers

The panel shows the part number, and the body gets it with a description, for PhysCAD's bill of materials and drawings.

- T-slot ones have 80/20's number, such as 1503-LS. Black anodized ones have the number of the black one: 1515-Black, or 1501-Black-FB for those only sold black cut to length.
- 80/20 has no numbers for other alloys, colors and finishes, so those are only in the description: *80/20 T-slot extrusion 1.5x1.5 in, lite, grooved, 1 open, 6063-T5, #ff8800 powder coat*.
- V-slot, C-beam and MakerBeam ones get a code that says what they are, such as V-SLOT-2040-BLACK. It isn't a maker's number.
- PhysCAD's bill of materials counts bodies with the same part number as one row, even when their lengths differ: it shows the first one's name and their average mass. The bodies' own names have each length.

### Extrusions made before

Extrusions made with the series, columns and rows of earlier versions stay as they are: *Dimensions* says **(as in this frame)**, and *Material* and *Finish* say **As it is now** until you choose another.
Commands can still make those: see `aluminumExtrusionGenerator`.

## Structural shapes, tube and pipe

*Standard* chooses between the aluminum extrusions, the standard profiles and [a sketch](#a-profile-from-a-sketch). For a standard one, pick a *Profile*, each shown
with a picture, and then its *Size*, by its full name: **W8x31**, or **HSS 2 x 1 x 1/8**, the wall last. Click either box to see the whole list, or type in it to
filter: `8x31` or `2x1` will do. The arrow keys, Enter and Escape work too. The panel opens with no profile chosen, and its measurements, *Orientation* and the preview show once
one is. The measurements start as you last used them.

<img src="docs/panel-shapes.png" width="360" alt="The Profile list for AISC, each shape with a picture"> <img src="docs/panel-sizes.png" width="360" alt="The Size list for W-shape, filtered by typing 8x31 to W8x31 and W18x311">

| Standard | Profiles |
| --- | --- |
| AISC | W, M, S and HP shapes, C and MC channels, L angles, WT, MT and ST tees, square, rectangular and round HSS, and steel pipe (Std, x-Strong, xx-Strong) |
| ANSI / ASTM | Square and rectangular mechanical tube (A513), PVC pipe (D1785, schedule 40 and 80) |
| ISO / EN | Square, rectangular and round hollow sections (EN 10219), PVC pipe (ISO 1452) |
| AS/NZS | Square, rectangular and round hollow sections (AS/NZS 1163) |

New steel ones are given the material Steel 1018, the nearest PhysCAD has to structural steel, and PVC ones PVC. A body
keeps the whole profile it was made from, so it doesn't change if the lists do. Everything below works the same for all profiles.

A channel has its web on the left, a tee its flange on top, and an angle its long leg up with the heel at the bottom left; *Revolve* turns them. The flanges of C, MC, S and ST shapes, and
of M5x18.9 and MT2.5x9.45, slope 1 in 6 on the inside. Their toes, and those of angles, are sharp here but a little rounded on real ones. This is for layout: check a design against
the AISC Manual.

<img src="docs/tubes.png" width="600" alt="Square, rectangular and round steel tube, and a PVC pipe">

## A profile from a sketch

To make frames of a profile that isn't listed, draw it in a sketch of the document, then:

1. Under *Standard*, choose **+Provide from sketch**.
2. Choose the sketch by its name under *Sketch*, and what the frames are made of under *Material*. That lists every material PhysCAD offers in
   the document, your own included, and starts with the one you used last.

The sketch has to draw one closed outline at full size, with any holes inside it, out of lines, arcs and circles, 400 at most. If it can't be used, the panel
says why, such as where there's a gap. Construction geometry isn't part of the profile.

*Reference point* shows the whole sketch, its construction geometry dashed. Any point of it can be the [reference point](#reference-point), on the profile or not: ends and
midpoints of lines, ends and centers of arcs, centers of circles, sketch points, and those of construction geometry. To place a frame by a point somewhere else, such as
the sketch's origin, draw a sketch point there. The four corners of the box around the outline can be used too. *Center* is the middle of the profile's outline.

Until you press **Create**, the profile follows changes to the sketch. A frame then keeps a copy of the profile, so its shape stays as it is when you change or delete that sketch. To bring one up to date,
[select it](#changing-extrusions): *Sketch* says **(as in this frame)** for the copy it has. Choose the sketch there again, then press **Update**. Choosing another *Material* there
changes the frame's material too.

## Placing a body

New bodies go in the active component.

<img src="docs/panel-body.png" width="360" alt="The panel set to run a body along each of two picked sketch lines, listed under Geometry">

![Two extrusions jointed to a plate: one standing on its corner, one lying flat along its edge](docs/jointed-extrusions.png)

**Place on: Origin** puts the reference point on the origin. *Generate along* chooses the plane the profile is on, and the
length runs straight out of it: **XY** along +Z, **XZ** along −Y or **YZ** along +X.

**Place on: Picked geometry** puts an extrusion on each thing in the *Geometry* list. While **+** is on, whatever is clicked in the model is added to the list. The **×** beside a row removes it and
**Clear** empties the list. Click **+** to turn it off and click around the model without adding anything; the empty list then says
"Picking is off". Choosing *Picked geometry* turns it back on.

- Pick a face (its center), an edge, a hole's rim (its center), a line, arc or circle of a sketch, a sketch point or an
  origin plane. Splines and other sketch curves can't be used.
- The sketch doesn't have to be open: click any line, arc or circle of a sketch that shows, except construction lines. When one of
  them belongs to a closed shape, the panel sets PhysCAD's selection filter to lines while you pick, as a click would take
  the whole shape otherwise. Faces and origin planes can't be clicked then: hide the sketch, or set the filter to all yourself. The filter
  goes back to all when you turn **+** off, start a PhysCAD tool, open a sketch or close the panel. After showing or hiding a sketch,
  click in the model or move the pointer over the panel for the filter to follow.
- Picking a line of a sketch runs the extrusion along it, at the line's length: it starts with *Direction* **Flat** and *Revolve* 0°, and
  *Length from* changes to **Picked edges**, for as long as a line is in the list.
- To run an extrusion along a body's edge, choose *Direction* **Flat** and *Length from* **Picked edges**: it then
  spans it from end to end.
- *Length from*: **Picked edges** gives each extrusion the length of the straight edge or sketch line it's on. Anything else
  has no length to match, so **Create** stays off while one is in the list. **Set length** shows the *Length* box, and uses it for all of them.
- To place on a corner, pick it with PhysCAD's selection filter set to points.
- An edge or corner uses the flat face beside it that faces up most. Pick another face beside it as well to use that one.

The panel always opens with **Picked geometry**, *Create as* **Body** and **Picked edges** for a new frame, whatever you used last.

**Frame group**, at the top of the panel, puts everything that Create makes in one [group](#frame-groups). For a **New group**, type its name in *Group name*,
or leave that empty to have it numbered. Choosing a group you have already [lists its extrusions](#changing-extrusions), with whatever you had picked added to them.

## Corners

*Corner type*, under the *Geometry* list, joins the frames that are made together where they meet, such as on lines of a sketch that share an end. They are extended or
cut to meet, and the preview shows it.

| Corner type | Where two frames meet |
| --- | --- |
| **Butt** | The one higher in the list runs through, with a square end, until it covers the other. The lower one is cut flat against its side |
| **Coped butt** | The same, but the lower one is cut to fit round the higher one's outline, such as a pipe against a pipe. It doesn't go into the slots of a T-slot or V-slot, but does go into the channel of a C-beam |
| **Miter** | Both are cut at half the angle between them, measured from the higher one, starting at the outer corner |
| **None** | They keep the length they were given |

![Three corners, each of two frames](docs/corners.png)

From left to right: **Miter**, **Butt**, and **Coped butt** with round tube.

- To change which one is higher, drag an item of the list up or down, or press Alt with the up or down arrow key on it.
- A frame that ends partway along another stops against it, whichever is higher and also with **Miter**. Two that cross, with no end there, aren't joined.
- Two in line with each other stop where they touch. Where others meet them there, the two count as one, with the higher one's place in the list.
- With **Miter**, frames of different widths are still cut at half the angle, so part of the wider one's cut face shows.
- *Length* stays the one you set or the line's own. The body's name in PhysCAD has the length over all after the cuts, for a cut list.
- To change the corners later, keep the frames in a [frame group](#frame-groups) and [open the group](#changing-extrusions): the type and the order can be changed there, and saved with **Update**. For
  frames made without a group, put them in one first.
- Change, move or resize a frame in the panel and those joined with it are cut again to match. Frames moved with PhysCAD's own tools aren't.
- A frame that can't be cut, such as one too short for its corners, keeps its length, and a message says so.

## Changing extrusions

Choose a group under *Frame group*, or click any extrusion in it, in the model or under Bodies: the panel lists all of the group's extrusions under *Geometry*,
as they were when you made them, in the order their corners go by, each with its own profile, length and orientation. An extrusion that's in no group is listed by itself.

Selecting an extrusion doesn't open the panel. If it's closed, select one and press the **Frames** toolbar button, or double-click the extrusion in the timeline.

- Click an item in the list, or an extrusion in the model, to show its settings.
- *Corner type* and the order of the list say how the group's frames are [joined](#corners). A group made without corners starts with **None**.
- *Change for* says what a change to the profile, its measurements or its length applies to: **All frames** or **Only this one**. It starts on
  *Only this one* if their profiles differ. *Orientation* is always each one's own; **Apply to all** gives it to the rest.
- Click a sketch line, edge, face or origin plane to add a frame there to the group. The **×** takes a new one off again.
- **Move** places one on something else: the next thing you click, which can be another extrusion. The rest of the group stays where it is. For an extrusion
  in no group, just click its new place; you only need **Move** to put it on another extrusion.
- **Update** saves it all, as one step for Undo. Until then the model previews it: the one shown under *Orientation* as it will be, with
  any new ones, and the others that change drawn over what they are now. Changes not saved are lost when you go on to another group.
- **Frame name** renames the extrusion that is shown, in a group or not, when you press Enter or leave the box: a step of its own for Undo, without
  **Update**. A new one in the list has no name until it's made.
- **New frame** goes back to making new ones.
- **Refresh** brings all frames up to date with [what they're placed on](#when-a-sketch-changes).
- To delete an extrusion, delete it in PhysCAD. To take one out of its group, use the [Frame groups](#frame-groups) panel.
- For one made by an earlier version, the panel works out what it's on. If it can't, the list says so, and it stays where it is until you move it.

## Orientation

Each extrusion has an orientation of its own, but all of them go by the same [reference point](#reference-point). Click an item in the *Geometry* list, or click it again in the model, and **Orientation** shows its name
and settings; the item is also selected in the model, to show which one it is. A change applies to that item only. **Apply to all** gives every
item in the list the same settings. The next thing picked starts with the settings last given to one of its sort: a sketch line, or anything else.
A face picked along with edges or corners only says which way is out, so it has none.

- *Direction*: **Out** of the face, **In** through it, or **Flat** along it with the profile's top (+Y) side out.
- *Revolve* rotates it about its own length, through the reference point, whichever *Direction* it has.
  A **Flat** one that an earlier version turned across its face or line stays that way; choosing another *Direction* and then **Flat** again undoes that turn.
- *Along length* chooses the point along the extrusion that is placed: its **Start**, **Middle** or **End**. On an edge or a sketch
  line it goes at the middle. Lying **Flat** at a set length, it lines up with the same point of the line instead, start to start.

### Reference point

The reference point is the point of the profile that lands there, the same for every extrusion that is made together. Choosing another for a group changes all of its extrusions; on
one of another size it's the same place in the profile. Those made by an earlier version keep the points they have until you choose one. Click it in the preview (a corner, also where
the profile is rounded or doesn't reach the corner of the box around it, a midpoint, a hole's or cavity's center, or the center of a channel's opening, level with the outer face; scroll to
zoom), and use *Along length* to put it at the start, middle or
end of the length. It stays put when the size is edited later, so the extrusion grows away from it.

An extrusion placed on a body gets a rigid joint to it, and follows that body. One placed on an origin plane, or on a
sketch that isn't on a body's face, is fixed in space, with no joint. Both follow [changes to a sketch](#when-a-sketch-changes) they're placed on.

## When a sketch changes

Change a sketch that frames are placed on, such as one of its dimensions, and the frames follow **when you close the sketch**. Each goes to where its line or point is
now. With *Length from* **Picked edges** it also gets the line's new length; with **Set length** it keeps its own. Corners and trims are made again to match.

PhysCAD doesn't tell plugins about other changes, so press **Refresh**, at the bottom of the Frames panel, after:

- changing a sketch without opening it, by a parameter say
- changing the length of a body's edge that a frame takes its length from
- resizing a body, when a frame is on a sketch on one of its faces

**Refresh** goes over all frames of the document, and the trims too. It's off while the panel has changes that you haven't saved with **Update**.

- Each time is one step for Undo, after the change to the sketch: undoing both takes two.
- If a frame's line or point is deleted, the frame stays as it was and a message says so. To put it on something else, [move it](#changing-extrusions).
- An offset or angle that you set by hand in a frame's *Extrusion joint* stays: the frame moves by as much as its line did. A frame 30 mm above its line, say, is still
  30 mm above it. For frames made with version 1.0, only the height over the sketch's face stays. Placing a frame again in the panel, or turning it there, sets the joint anew.
- A frame made by an earlier version that didn't keep what it was placed on doesn't follow: [select it](#changing-extrusions), place it again and press **Update**.
- This is about where frames are. A [profile drawn in a sketch](#a-profile-from-a-sketch) is a copy, and stays as it is.

## Frame groups

A group keeps frames together, such as the sides of one table, and they then move as one. **Frame groups**, in the menu that shows
when you point at the **Frames** toolbar button (a second button in a PhysCAD without toolbar menus), opens a panel that lists every group with its frames,
each with its profile and length, and the frames that are in no group.

<img src="docs/panel-groups.png" width="360" alt="The Frame groups panel with a group called Table and its frames">

- To make one, select two or more frames in the model (Ctrl-click for more than one) and press **Group**. Or choose
  *Frame group* in the Frames panel before **Create**: **New group** puts everything that Create makes in one group, under the name you give it, and choosing
  an existing group lists its frames, to change them or add to them.
- Click a group's name to change it. **Select** selects its frames in the model, **Add selected** adds the selected ones that are in no
  group, **×** takes a frame out, and **Ungroup** takes the group away but keeps its frames.
- Click a frame to select it in the model.
- **Rename**, next to a frame, turns its name into a box to type in. Enter or leaving the box saves the name, Escape leaves it as it was.
- A frame can be in one group only, and a group needs at least two frames.
- If a frame of a group is deleted, PhysCAD marks the group as failed. **Repair** in the panel leaves the deleted one out.

In the timeline, a group is one tile with the Frames icon and the group's name. Double-click it to open the group in the Frames panel. To keep it one tile,
the plugin moves the group's own steps next to each other whenever you change the group, but never any other step. Some can't be moved: if you cut into
a frame, say, and then add one that stands on something made after the cut, the tile holds the steps that can be together and the rest stay beside it.
A group made with an earlier version gets its tile the next time you change it. A step that you lock, or put in a timeline group of your own, stays there.

Each group is one of PhysCAD's Rigid Groups. That is the last step in its tile, and a row in the browser's **Other** tab, in a folder called
*Frames*, where you can rename it or move it to another folder. If you rename the *Frames* folder, the next group makes a new one.
Double-clicking the row opens PhysCAD's own editor for what the group holds, which works too. Rigid Groups made with PhysCAD's own tool aren't listed in the panel.

The plugin needs the permission to change the view and the selection for the folder and for **Select**.

## Trimming frames

**Trim frames**, the third item in the menu of the **Frames** toolbar button, cuts single frames by each other, or to a face, an edge or a plane. It works like
Onshape's Frame trim. A frame of a group is trimmed by itself: the rest of the group stays as it is.

The highlighted field takes what you click in the model; click another field to pick with that. The panel opens with the type of trim used last. Press **Trim** to
keep the result, as one step for Undo; **Cancel** drops it.

### Ordered groups

Frames trim each other by their real shape, slots included. Click the frame that stays whole first, then the ones it trims: every frame clicked is a new group, and each
group trims all groups after it.

<img src="docs/trim-before.png" width="360" alt="A brace running through a post and a rail"> <img src="docs/trim-after.png" width="360" alt="The same brace, trimmed to fit between them">

<img src="docs/panel-trim.png" width="360" alt="The Trim frames panel with the post, the rail and then the brace as ordered groups">

Here the post comes first, then the rail and then the brace. The rail only touches the post, so it's **not trimmed**.

- Click a group to open it and add more frames to it. Frames of one group don't trim each other, and a frame can only be in one group.
- **↑** moves a group up, so that it trims the one that was above it. **×** takes a group or a frame away.
- Of each frame, only the biggest piece stays. If the biggest pieces are equal, the frame can't be trimmed.
- A frame that none of the groups before it reach stays as it is, and the list says so.

### Face

1. **Frames to trim**: click one or more frames.
2. **Face to trim to**: click a flat face, a straight edge or a plane. It's one at a time: the next one takes its place. For a face or edge of another frame, click
   this field first; anything that isn't a frame goes here by itself. Where a sketch covers a face, clicking the sketch's area picks the face it's drawn on.

| Trim to | The frame is cut | What stays |
| --- | --- | --- |
| A flat face | Along the face's plane, as if it went on in all directions | The side the face looks at |
| An origin plane or construction plane | Along that plane | The side the plane looks at |
| A straight edge | Along the plane through the edge that is most square to the frame | The longer side |

- **⇵** (*Opposite side*) keeps the other side instead.
- **Trim to face boundaries** only trims frames that the face itself goes all the way through.
- Frames are only cut, never extended.

### Both

- The trims that the listed frames already have show at the bottom, to flip or take off. Then press **Trim**.
- The model shows all listed frames as they will be. Nothing is kept until you press **Trim**: closing the panel puts them back.
- A frame can't be trimmed to curved faces or edges, to itself, or to something that runs along it.
- Trims follow what they were made to whenever you change frames with this plugin, or frames follow a [sketch](#when-a-sketch-changes). After moving things with PhysCAD's own tools, press **Refresh**. If what a frame
  was trimmed to is deleted, the trim stays where it was.
- As with corners, a frame that was moved with PhysCAD's own tools is trimmed as if it were still where the plugin placed it.
- The **Frames** panel closes when this one opens, and the other way round.

## Drawing a sketch

<img src="docs/panel-sketch.png" width="360" alt="The panel set to draw a sketch"> <img src="docs/sketch.png" width="360" alt="A V-slot 20x40 profile drawn as a sketch">

**Create as: Sketch** draws the profile in a new sketch, or on points picked in an existing one, by the same
reference point. For a new sketch, *Generate along* chooses its plane: **XY**, **XZ**, **YZ**, or **Picked** for a flat face
or plane selected in the model. The center of each channel's opening is drawn as a sketch point, to dimension from or place
things on, and so are the profile's four outer corners, the corners of the box around it, where no line or arc ends. A sketch is plain geometry: it doesn't follow the generator afterwards as a body does.

## Dimensions

Slot dimensions are nominal (the `SERIES` table in src/build.js). Makers differ slightly: check them
against your supplier's drawing before relying on a fit. The V-slot opening is only a scaled guess for
all but the 20 series.

80/20's T-slot profiles follow the drawings in [Catalog 26](https://catalogs.8020.net/80-20-Catalog-26/3-16/), pages 3-14 to 3-103. What has no size there, such as thin walls, outer corners, inner cavities and grooves, is
measured off the drawings. They are simplified: flat sides without the slight slope towards the slots (the drop lock), sharp inner corners, round bores without their notches, and no grooves on rounded or cut corners.
A test compares them with the catalog's weights: they are within 3.5% under and 8% over, and the 45 series up to 11.5% over, mostly because of the round bores.

The rest are built from cells, and so are extrusions made before:

| Series | Follows |
| --- | --- |
| 10 | [MakerBeam's drawing](https://www.makerbeam.com/blogs/makerbeam/specifications-makerbeam-and-openbeam/) of MakerBeam. The width behind the lips is measured off it |
| 15 | MakerBeam's drawing of MakerBeamXL, without its four corner holes and the step in its slots |
| 25 | [Elega's drawing](https://www.elega.lt/en/square-aluminium-profile-slot6-25x25-mm) of a 25x25 profile with a 6 mm slot. The slot's depth, the width behind the lips and the corner radius are measured off it |
| 45 | [Bosch Rexroth's drawing](https://docs.rs-online.com/8ee6/0900766b816ca1cb.pdf) of 45x45 with a 10 mm slot (the heavy one). Its web has no size there, so that is a guess |
| 10 fractional | [80/20's drawing](https://assets.rs-online.com/v1691207229/Datasheets/4f46794a2dd82157e98593622819e88e.pdf) of 1010-S, the one with smooth sides. The corner radius is read from the PDF's own outline |
| 15 fractional | [80/20's drawing](https://assets.rs-online.com/v1691204144/Datasheets/08e3ca9585712804c11fb7dcbd9c158f.pdf) of 1515-S, in the same way |
| C-beam | The layout of [OpenBuilds' drawing](https://github.com/eric-wieser/2.12-robot/tree/master/hardware/Third-party/Openbuilds/PDF%20Drawings) of its 80x40 C-Beam, with the 20 series' own slots and 4.2 mm bore: that drawing has 6.79 mm openings and 4.6 mm bores |

C-beams of other series, or with 3 columns, are the same layout scaled.

Tube and pipe are drawn at their nominal size and wall (PVC pipe to ASTM D1785 at its least wall), with these outside corner
radii in wall thicknesses: AISC and A513, 2; EN 10219, 2 up to 6 mm, 2.5 up to 10 mm and 3 above; AS/NZS 1163, 2 up to 3 mm and 2.5 above.
Mills vary, and A513 gives no figure, so its corners are a guess. AISC sizes are from the AISC shapes database; the others are common sizes from
suppliers' tables, not everything in the standard.

## Trying a pull request

Changes are tried out in [pull requests](https://github.com/LongLiveCHIEF/PhysCAD-Frames/pulls) before they are released, and
we'd like your feedback on any that are open. You don't need to know any code: each one has a build of the plugin to install.

1. Sign in to GitHub, which it requires for these downloads, and open the pull request.
2. On its **Checks** tab, click the name **Pull request build** on the left. Under **Artifacts**, near the bottom of the page that opens, download the
   file named like `frames-0.5.0-pr.13.51960407494.physcadplugin`: the version it's based on, the pull request's number and the build ID.
3. In PhysCAD, open Preferences, **Plugins**, click **Install plugin…** and choose the file. It replaces the Frames you have and keeps its settings.
4. Comment on the pull request with what works, what doesn't and what you'd change. Include the version, which PhysCAD shows in the
   list of plugins, so we know which build you tried.

A build is unfinished work, and only as trustworthy as whoever wrote the pull request: look at who that is, and try it on a copy of
your documents. A document saved with it may not work the same in the released version.

Each update to a pull request makes a new build. GitHub deletes a build after 90 days, and makes none while the pull request conflicts with `main`.
If there's nothing to download, ask in a comment.

To go back, download the `.physcadplugin` file of the [latest release](https://github.com/LongLiveCHIEF/PhysCAD-Frames/releases/latest) and
install it the same way. If PhysCAD asks whether to replace the build with an older version, click **Replace**.
