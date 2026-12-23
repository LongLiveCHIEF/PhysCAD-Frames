# Aluminum Extrusion Generator

A PhysCAD plugin that makes T-slot or V-slot aluminum extrusions: 20, 30 or 40 mm series, 1 to 4 cells each way,
any length up to 6000 mm, with an optional center bore. Each one is a single timeline feature,
centered on the origin and running along +Z; double-click its tile to edit it.

It can also draw the profile as a sketch: in a new sketch, or on points picked in an existing one. The
preview sets the reference point, the point of the profile that lands there: a corner, a midpoint or a
center. A sketch is plain geometry: it doesn't follow the generator afterwards as a body does.

Slot dimensions are nominal (the `SERIES` table in build.js). Makers differ slightly: check them
against your supplier's drawing before relying on a fit. The V-slot opening is only a scaled guess for
the 30 and 40 series; many "4040 V-slot" parts are really the 20 series with 2 columns and 2 rows.

- plugin.json: its name, id, permissions, panels and the "extrusion" feature.
- build.js: the geometry. main.js: the commands and input checks. panel.html / panel.js: the panel.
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
