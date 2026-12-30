// physcad-plugin: the API a PhysCAD plugin gets (apiVersion 1), as the global `physcad`, in its main
// script (a Worker: no DOM) and in its panels (a sandboxed page, with the UI kit). Everything is a
// Promise: it's a message to PhysCAD and back. Errors are thrown as Error (name "PhysCADError") with
// a plain message saying what was wrong. See docs/plugins.md and docs/plugins-ai-guide.md.
//
// Icons (plugin.json "icon", toolbar buttons): an SVG drawn in currentColor takes PhysCAD's icon
// colour, light or dark look, as PhysCAD's own icons do; a coloured one shows as it is, and
// "iconDark" gives another for the dark look.
// A command (or a silent plugin) taking long isn't stopped: after 15 s without an answer, or a
// command running 60 s (time waiting on its own PhysCAD calls not counted), the person is asked
// "<Plugin> isn't responding: Wait / Stop it".

declare namespace PhysCAD {
  type Permission = "model.read" | "model.write" | "cam.read" | "cam" | "view" | "files" | "ui" | "network" | "print";
  type LengthUnit = "mm" | "cm" | "m" | "in" | "ft";

  interface CommandDef<A = Record<string, unknown>> {
    /** A short name (letters, digits, - and _): it becomes the command `plugin.<plugin id>.<id>`. */
    id: string;
    title: string;
    description?: string;
    /** JSON schema of its arguments (shown to AI agents when the person offers this plugin's commands to the AI). */
    params?: object;
    /**
     * Its new timeline steps become one tile with the plugin's icon (see `timeline`): a double-click opens
     * `panel` (default: the first in plugin.json "ui") with the command's arguments as the group's `data`.
     */
    group?: boolean | { name?: string; panel?: string };
    /**
     * Runs in the plugin's main script. What it changes in the model is one Undo step named with the
     * plugin. Return plain data. `ctx`: this run's Cancel signal and progress (see RunContext).
     */
    run(args: A, ctx: RunContext): unknown | Promise<unknown>;
  }

  /**
   * One run of a command. Running over 5 s, PhysCAD shows its progress with Cancel. Cancel aborts
   * `signal`: end the command (return or throw) soon after; if it hasn't ended 4 s later, the person
   * is offered Force stop (the whole plugin stopped). PhysCAD never stops it by itself.
   */
  interface RunContext {
    /** Aborted when the person presses Cancel on this run's progress. */
    readonly signal: AbortSignal;
    /** signal.aborted. */
    readonly cancelled: boolean;
    /** Its short command id. */
    readonly command: string;
    /** How far it has got: 0 to 1 (null: working, no fraction), and a short line of text (120 characters). */
    progress(fraction?: number | null, text?: string): Promise<boolean>;
  }

  interface FetchOptions {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
    headers?: Record<string, string>;
    body?: string | Uint8Array;
    /** What to hand back: text (default), json (parsed, as well as text) or bytes. */
    as?: "text" | "json" | "bytes";
  }
  interface FetchResult { status: number; ok: boolean; statusText: string; headers: Record<string, string>; url: string; text?: string; json?: any; bytes?: Uint8Array }

  interface Events {
    /** Something picked or unpicked. `picks` only with "model.read" or "view". */
    /** count: picks and components together; components: the ids of components picked (browser or view). */
    selectionChanged: { count: number; picks?: unknown[]; components?: string[] };
    documentOpened: { name: string };
    documentSaved: { name: string };
    /** A tool opened (its id, "extrude") or closed (null). */
    toolChanged: { tool: string | null };
    unitsChanged: { units: LengthUnit };
    /** One of its panels opened / closed (by the person, the plugin, or PhysCAD), told to the main code (a panel's own pagehide comes too late to reach it). */
    panelOpened: { panel: string };
    panelClosed: { panel: string };
    /** CAM entered or left, a sketch opened or closed, Drawings opened or closed. setup: the CAM setup open (CAM only). */
    workspaceChanged: { workspace: Workspace; previous: Workspace; setup: string | null };
  }
  /** Which workspace shows (as the top bar's row). */
  type Workspace = "model" | "sketch" | "cam" | "drawing";

  /**
   * A Path's tool tip positions (cam.op.trace / cam.op.update field `points`): world mm, followed with
   * straight feed moves exactly as given (no projection, depth, stepdown or extend; the picks aren't
   * followed). PhysCAD does the tool, feeds, heights, entry, links, simulation and post. Each chain
   * runs the way it's given (climb or conventional is yours); closed: back to its first position.
   * Also `source: [{ body, edge }]` (the edges they were made from: the toolpath warns when the part
   * changes them) and `allowedCut` (mm into the part it's meant to cut; deeper is a gouge in the simulation).
   */
  interface TracePointChain { closed?: boolean; tip: [number, number, number][] }

  /** A group of timeline steps the plugin made (physcad.timeline.groups, and a panel's physcad.panel.group). */
  interface PluginGroupInfo {
    id: string;
    name: string;
    /** Its steps' feature ids, in the timeline's order. */
    features: string[];
    /** What it was made with (`data`; for a command registered with `group`, the command's arguments). */
    data: any;
  }
  /** A plugin feature in the document (physcad.features.get / list, and a panel's physcad.panel.feature). */
  interface PluginFeatureInfo {
    id: string;
    /** Its kind (plugin.json "features"). */
    kind: string;
    /** Its name on the timeline ("Bearing 1"; the person may rename it). */
    name: string;
    /** Its settings, as last set. */
    params: Record<string, unknown>;
    suppressed?: boolean;
    /** Its build's error (it threw, ran over its time, or gave something that isn't geometry), or null. */
    error?: string | null;
  }

  // ---- A feature's build script (plugin.json "features"[].build): runs in PhysCAD's engine, in a
  // sandbox of its own (no network, no files, no DOM, no `physcad`; WebAssembly allowed). It defines
  // a top-level function `build(params, api)` returning PluginBuildResult (or a Promise of one); it
  // must be pure (the same params give the same bodies), over in 10 s, its answer 2 MB at most as JSON.
  // All sizes mm, angles degrees, about the origin; place a solid with `matrix` and/or `move`.
  type V2 = [number, number];
  /** A piece of a profile: a line, an arc through three points (start, one on it, end), or a whole circle [cx, cy, r]. */
  type BuildCurve = { line: [V2, V2] } | { arc: [V2, V2, V2] } | { circle: [number, number, number] };
  type BuildSolid = {
    /** A 4x4 placement, 16 numbers in column order, applied first… */
    matrix?: number[];
    /** …then moved by [x, y, z]. */
    move?: [number, number, number];
  } & (
    /** Its corner at the origin. */
    | { op: "box"; size: [number, number, number] }
    /** About Z, its base at the origin. */
    | { op: "cylinder"; r: number; h: number }
    | { op: "cone"; r1: number; r2: number; h: number }
    | { op: "sphere"; r: number }
    /** Round Z: the ring's radius R, the tube's r. */
    | { op: "torus"; R: number; r: number }
    /** A closed profile in the XY plane (curves end to end, one loop) pulled up Z by h. */
    | { op: "extrude"; profile: BuildCurve[]; h: number }
    /** A closed profile drawn as [radius, height] (the XZ plane) turned about Z (angle: default 360). */
    | { op: "revolve"; profile: BuildCurve[]; angle?: number }
    /** cut: the first less the rest; intersect: what they all share. */
    | { op: "union" | "cut" | "intersect"; solids: BuildSolid[] }
    /** count copies turned about Z over angle (default 360: evenly round). */
    | { op: "pattern"; solid: BuildSolid; count: number; angle?: number }
  );
  interface PluginBuildResult {
    /** 1 to 100 bodies. The first is the feature's own body; each solid of several pieces stays one body. */
    bodies: { id: string; name?: string; color?: string; solid: BuildSolid }[];
  }
  /** The build script's helpers (also `api.kind`: which kind is being built). */
  interface BuildApi {
    kind: string;
    line(a: V2, b: V2): BuildCurve;
    arc(start: V2, through: V2, end: V2): BuildCurve;
    circle(cx: number, cy: number, r: number): BuildCurve;
    /** Lines through the points, closed. */
    polygon(points: V2[]): BuildCurve[];
    rect(x0: number, y0: number, x1: number, y1: number): BuildCurve[];
  }

  /** plugin.json as PhysCAD read it (physcad.plugin.manifest()); translations left out (physcad.tx has them). */
  interface Manifest {
    id: string; name: string; version: string; author: string; description: string; apiVersion: number; main: string;
    icon?: string; iconDark?: string; homepage?: string;
    /** An SPDX licence id or expression: "MIT", "Apache-2.0", "MIT OR Apache-2.0", "LicenseRef-Proprietary". */
    license?: string;
    copyright?: string;
    permissions: Permission[]; network: string[];
    ui: { id: string; title: string; html: string; place?: "right" | "floating"; width?: number; height?: number }[];
    features: { kind: string; title: string; build: string; panel?: string }[];
    /** Developer mode: files of the folder left out ("src/**", "tests/**", "*.ts"). */
    devIgnore?: string[];
  }
  /** Where a call works: the document (tab) it's bound to. */
  interface DocOptions {
    /** physcad.document.current().id: the call is done in that document only, refused if it was closed or isn't the one in front. */
    docId?: string;
  }

  interface Api {
    readonly apiVersion: 1;
    readonly plugin: {
      id: string; name: string; version: string;
      /** Its own plugin.json (a fresh copy): show its version, licence or homepage without keeping a copy in the code. */
      manifest(): Manifest;
      /** A file of the plugin's own package (path as in the package, e.g. "data/table.bin"), as bytes. */
      file(path: string): Promise<Uint8Array>;
      /** Compiles and starts a .wasm file of the plugin's own package: WebAssembly.instantiate's { module, instance }. */
      wasm(path: string, imports?: WebAssembly.Imports): Promise<WebAssembly.WebAssemblyInstantiatedSource>;
    };
    /** The plugin's own text in the person's language (plugin.json "translations"); {0}, {1} filled from args. */
    tx(text: string, ...args: unknown[]): string;
    /** The open document's length unit. Values given to and from PhysCAD's commands are always mm and degrees. */
    units(): LengthUnit;

    commands: {
      /**
       * Run a PhysCAD command (the same ones the MCP server offers: document.get, model.box,
       * sketch.addLine, …) if this plugin's permissions allow it, or one of its own commands by its
       * short name. Never: app settings, license, plugins, quitting; file paths in arguments, except
       * `cam.post` with `path` in a folder the person approved for this plugin ("cam" and "files"
       * permissions): the program is written there and the reply is { path, lines, bytes, fileName,
       * warnings }. `cam.post` with `offset` / `limit` returns the program in pages of up to 4000 lines
       * ({ code, lines, offset, next }: `next` is there while there's more).
       */
      run(id: string, args?: Record<string, unknown>, opts?: DocOptions): Promise<any>;
      /** Add a command (palette, toolbar button, panel buttons, AI). */
      register<A = Record<string, unknown>>(def: CommandDef<A>): Promise<{ id: string }>;
    };
    ui: {
      /** A button in the top bar for one of its commands ("ui" permission). `icon`: an .svg in the package (default: the plugin's icon). */
      addToolbarButton(b: { command: string; tip?: string; icon?: string; iconDark?: string;
        items?: { command: string; label?: string; tip?: string; icon?: string; iconDark?: string }[] }): Promise<{ command: string }>;
      /** True if addToolbarButton supports a hover menu. Absent on older hosts. */
      readonly supportsToolbarItems?: true;
      readonly supportsToolbarItemTips?: true;
      /** Open one of plugin.json's "ui" panels ("ui" permission). */
      openPanel(id: string): Promise<true>;
      closePanel(id: string): Promise<true>;
      /** Pass something (plain data, 256 KB at most) to its own open panel: physcad.panel.onMessage there. false: that panel isn't open. */
      sendToPanel(id: string, data: unknown): Promise<boolean>;
      /** A short message at the bottom of the window, with the plugin's name (5 in 10 seconds at most). */
      toast(text: string, kind?: "info" | "success" | "warning" | "error"): Promise<true>;
      /**
       * Its running command's progress (the latest one running; ctx.progress for a given run): 0 to 1,
       * or null for an indeterminate bar, and a short line of text. Shown once the command has run 5 s.
       * No permission needed. false: none of its commands is running.
       */
      progress(fraction?: number | null, text?: string): Promise<boolean>;
      /** Which workspace shows now (no permission needed); the event workspaceChanged says when it changes. */
      workspace(): Promise<Workspace>;
    };
    /** Drawing over the part ("view" permission). */
    view: {
      /**
       * Edges drawn in the plugin's own colour over the part (as picked edges are, in place of the
       * selection's orange). `set`: a name, so several can show at once (default "default"); a set
       * given again replaces it, an empty list takes it away. color "#rgb" / "#rrggbb" (default red),
       * width in pixels 1 to 8 (default 3.5). Edges come from inspect.body ({ body, edge: "f2:+z|f2:-y" });
       * one that's gone isn't drawn. Kept while the plugin runs; 20000 edges a set at most.
       */
      highlight(edges: { body: string; edge: string }[], opts?: { color?: string; set?: string; width?: number }): Promise<{ set: string; edges: number }>;
      /** Take a highlight set away (no name: all of this plugin's). */
      clearHighlight(set?: string): Promise<true>;
    };
    /** Cancel pressed on one of its commands' progress (the run's ctx.signal aborts too). Returns a function that stops listening. */
    onCancel(fn: (d: { command: string }) => void): () => void;
    /**
     * The document the plugin works in. A command of the plugin's runs in the document in front when
     * it started and stays there: switching tabs waits until it's done, and a call after its document
     * was closed is refused. A panel's calls go to the document in front; give docId to make sure.
     */
    document: {
      /** { id, name } of the document this call works in ("model.read", "model.write", "cam" or "view"). */
      current(): Promise<{ id: string; name: string }>;
    };
    model: {
      /** What's picked ("model.read"): selection.get's answer. */
      selection(): Promise<any>;
      /** The document ("model.read"): document.get's answer. */
      document(): Promise<any>;
    };
    events: {
      on<K extends keyof Events>(name: K, fn: (data: Events[K]) => void): () => void;
    };
    /** The plugin's own small storage (256 KB in all, JSON values), kept on this computer. */
    storage: {
      get<T = unknown>(key: string): Promise<T | null>;
      set(key: string, value: unknown): Promise<true>;
      remove(key: string): Promise<true>;
      keys(): Promise<string[]>;
    };
    /** The internet ("network"), only to plugin.json's "network" domains, https. Desktop app only. There is no other way out (fetch is blocked). */
    net: { fetch(url: string, opts?: FetchOptions): Promise<FetchResult> };
    /**
     * Print a page the plugin made ("print"): the system's print dialog opens for it every time and
     * the person picks the printer or cancels (nothing is printed without it). `html` is a whole
     * page or a fragment, up to 8 MB; it doesn't run scripts or load anything from outside it
     * (pictures and fonts as data: URLs, styles inline). Resolves when the dialog closes (printed
     * or cancelled: not told apart). One dialog at a time.
     */
    print(html: string, opts?: { title?: string }): Promise<true>;
    /** Files ("files"): only through PhysCAD's own dialogs, or folders the person picked for this plugin. */
    files: {
      open(opts?: { title?: string; extensions?: string[]; as?: "text" | "bytes" }): Promise<{ name: string; text?: string; bytes?: Uint8Array } | null>;
      save(name: string, data: string | Uint8Array): Promise<{ saved: boolean; name?: string }>;
      /** Ask the person for a folder this plugin may use from then on (desktop). */
      pickFolder(): Promise<string | null>;
      read(path: string, opts?: { as?: "text" | "bytes" }): Promise<string | Uint8Array>;
      write(path: string, data: string | Uint8Array): Promise<true>;
      list(folder: string): Promise<{ name: string; folder: boolean }[]>;
    };
    /**
     * Timeline features ("model.write"; plugin.json "features"): one tile that keeps its settings,
     * built by the kind's build script in PhysCAD's engine. add and update are one undo step each.
     */
    features: {
      /** Supports previewing a new feature before committing it. */
      readonly supportsAddPreview?: true;
      /** Add at the timeline marker. Preview returns a temporary ID for preview updates only. */
      add(kind: string, params: Record<string, unknown>, opts?: DocOptions & {preview?: boolean}): Promise<string>;
      /** Change one of this plugin's features. `preview`: show it without keeping it (while a value is dragged); the next update without it sets it. */
      update(id: string, params: Record<string, unknown>, opts?: { preview?: boolean } & DocOptions): Promise<string>;
      /** Take a preview away (the model as it was). Closing the panel does it too. */
      endPreview(): Promise<true>;
      get(id: string): Promise<PluginFeatureInfo>;
      /** This plugin's features in the open document. */
      list(): Promise<PluginFeatureInfo[]>;
    };
    /**
     * The timeline steps this plugin made, shown as one tile with the plugin's icon ("model.write"). A double-click
     * on it (or Edit in its menu) opens the plugin's panel with `physcad.panel.group`. Any group the plugin makes
     * with the timeline.group command is one of these too.
     */
    timeline: {
      /** Group steps side by side in the timeline: the group's id. `data`: your own settings, plain JSON, 64 KB at most, kept in the file. `panel`: the panel that opens (default: the first in plugin.json "ui"). */
      group(ids: string[], opts?: { name?: string; panel?: string; data?: unknown } & DocOptions): Promise<string>;
      /** Change one of this plugin's groups: what isn't given stays. One undo step. */
      updateGroup(id: string, changes: { name?: string; panel?: string; data?: unknown }, opts?: DocOptions): Promise<string>;
      /** This plugin's groups in the open document. */
      groups(): Promise<PluginGroupInfo[]>;
    };
    /** In a panel only. `group`: the group of steps it was opened to edit, else null. `feature`: the feature it was opened to edit (a double-click on its tile, or Edit in its menu), else null. */
    panel?: { readonly id: string; readonly feature: PluginFeatureInfo | null; readonly group: PluginGroupInfo | null; close(): Promise<true>;
      /** What the plugin's main code sends with physcad.ui.sendToPanel. Returns a function that stops listening. */
      onMessage(fn: (data: any) => void): () => void };
  }
}

declare const physcad: PhysCAD.Api;
/** In a build script: define this (see PhysCAD.PluginBuildResult). */
declare function build(params: Record<string, any>, api: PhysCAD.BuildApi): PhysCAD.PluginBuildResult | Promise<PhysCAD.PluginBuildResult>;

/**
 * Panels' UI kit (custom elements; looks like PhysCAD's own):
 *   <pc-row label="Size"><pc-number value="20" kind="length" min="0.1"></pc-number></pc-row>
 *   <pc-number>: a value box in the document's units; `.value` is mm (kind="length"), degrees
 *     (kind="angle") or a plain number (kind="number"); typed values may be sums ("20 + 5", "1in").
 *     Dragged sideways it changes the value, as PhysCAD's own boxes do (Shift: finer, Ctrl/⌘:
 *     round steps); a click selects it for typing. ↑/↓ step it (Shift 10x, Alt/Option 0.1x).
 *     Attributes: value, kind, min, max (a drag or a typed value stops there), step (the ↑/↓ step
 *     and the finest drag step, in the value's own units: mm for a length; default 1 mm, 0.1 in,
 *     1°, 1), suffix (kind="number": shown after the number), label (for screen readers).
 *     Events: "input" ({ detail: { value } }) as the value changes while dragging (once a frame at
 *     most) and with each step; "change" ({ detail: { value } }) once it's set: Enter, leaving the
 *     box after typing, letting go of a drag, each ↑/↓ press.
 *   <pc-segmented value="a"><button value="a">A</button><button value="b">B</button></pc-segmented>: fires "change"
 *     on a click. Set `.value` (or the value attribute) from code and the highlight moves (no "change").
 *   <pc-row label="…">: changing its label attribute (or `.label`) later changes the label.
 *   `hidden` hides a row (<pc-row hidden>, <div class="prop" hidden>). The label column fits the
 *     longest label of all rows, hidden ones too, and doesn't shrink while the panel is open, so the
 *     value boxes stay put when rows are shown or hidden.
 *   <button> looks like PhysCAD's buttons; <button class="primary"> is the blue one; <div class="actions"> lines them up on the right.
 *   data-tx="English text" on any element: the plugin's translation of it is put in.
 * Inline event attributes (onclick="…") don't run: use addEventListener in a <script src="panel.js">.
 */
interface HTMLElementTagNameMap {
  "pc-number": HTMLElement & { value: number };
  "pc-segmented": HTMLElement & { value: string | null };
  "pc-row": HTMLElement & { label: string };
}
