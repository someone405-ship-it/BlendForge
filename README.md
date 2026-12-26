# BlendForge — Mobile 3D Studio

A touch-first 3D creation studio for phones and tablets (installable PWA, Capacitor-ready for native iOS/Android): **model, sculpt, texture, rig, animate, simulate, render, and export** — with a black UI theme, deep Settings, on-device AI tools, and an **MCP server + HTTP bridge so Claude (Code/Desktop) and any MCP client can build models in the live app**.

> **Honest format note:** BlendForge's native format is open **BlendForge JSON** (objects, meshes, materials, rigs, animation, world — fully editable). It imports/exports GLB, glTF, OBJ, STL, 3MF, FBX (ASCII), PNG and video. It does **not** claim `.blend` compatibility: true Blender-binary I/O requires Blender's own libraries, which this web/native-shell build does not embed. Everything else below is implemented and wired to working controls — every visible button does something real.

---

## Phase 2 highlights (this build)

- **Real app icon** — duotone isometric-cube mark (orange→pink "VYBE" gradient), PWA 192/512 + maskable + Apple touch icons, SVG favicon.
- **One-click engine packs** — *Export ▸ Engine pack ZIP* bundles a ready-to-open **Web viewer**, **Unity** FBX+OBJ, **Unreal** FBX + Python import script, **Godot** GLB, and **Roblox** files (see below).
- **Roblox Studio export** — *Roblox Lua* (paste into Studio's Command Bar → builds the model as anchored, coloured Parts) or a *.rbxmx* model XML to drag in; the pack also includes the FBX for single-mesh MeshPart uploads via the Asset Manager.
- **Curves & 3D text** — spline/poly curves with live bevel/resolution/closed editing, and real extruded text meshes from the bundled font.
- **Boolean + repair** — voxel-exact union/difference/intersect against any partner mesh, boundary hole filling, face spin.
- **Animation depth** — per-key interpolation (linear / smooth Catmull-Rom / step), **animation clips** you can save and re-apply, **motion paths**, and one-tap **walk-cycle / jump generation** for humanoid rigs.
- **Render post** — bloom and depth-of-field in the live viewport (and stills), clearcoat materials, proportional vertex editing, box-select, sculpt symmetry on X/Y/Z, rigid-body collisions, animated water.
- **Deeper settings + VYBE UI** — custom accent colours drive the whole UI gradient, interface scale, undo depth, Studio/Touch keymap, plus the continuing black theme.

---

## Run it

```bash
npm install
npm run dev        # http://localhost:5173 (binds 0.0.0.0 — open from your phone on the LAN too)
npm run build      # production PWA in dist/
npm run preview    # preview the production build
```

**Install on mobile:** open the served URL in your phone browser → *Add to Home Screen* (manifest + service worker included, works offline after first load). For store builds: `npm i @capacitor/core @capacitor/cli`, `npm run build`, `npx cap add ios android`, `npx cap sync` (`capacitor.config.json` is preconfigured, app id `com.blendforge.app`).

## Connect Claude / AI over MCP (make models with AI)

```bash
cd mcp-server
npm install
npm start          # MCP over stdio + HTTP bridge on :8787
```

Claude Code (`.mcp.json`) / Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "blendforge": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/BlendForge/mcp-server/index.js"],
      "env": { "BLENDFORGE_BRIDGE_PORT": "8787" }
    }
  }
}
```

Then in BlendForge open **MCP · AI**, set the bridge URL, toggle **Connect**, and ask Claude e.g. *"add a blue car, a tree beside it, warm sunset light, bounce animation, export GLB"*. Tools execute live on the editable scene (and log in the app). Headless use also works: tools maintain `blendforge-project.json` and can export STL/OBJ/JSON into `exports/`. Optional shared token: `BLENDFORGE_TOKEN` on the server + same token in the app. Full details: [`mcp-server/README.md`](mcp-server/README.md).

No MCP handy? The in-app **AI Studio** assistant understands commands like `add a red cube`, `make it shiny`, `rotate 45`, `how do I extrude?` — fully offline. Cloud chat/render endpoints are optional and off by default (Settings).

---

## What's inside

### Core workspaces (bottom tab bar, collapsible panel)

| Workspace | Highlights |
| --- | --- |
| **Model** | Primitives (cube→knot), gizmo + numeric transforms, outliner w/ visibility, vertex/edge/face editing (drag verts, extrude, inset, bevel, loop cut, bridge, merge, weld, delete, flip normals, separate loose parts), modifiers (Subdiv, Mirror XYZ, Array, Solidify, Wireframe), join/apply transforms, parenting that keeps world position, snap |
| **Sculpt** | Draw/Clay/Smooth/Crease/Flatten/Inflate/Pinch/Grab/Mask/Trim brushes, radius+strength, stylus pressure, X symmetry, subdivide/relax/decimate, AI remesh sequence, mask invert/clear, per-object sculpt-layer snapshots |
| **Material** | PBR (metallic/roughness/emission/opacity/env/bump), procedural textures (checker, stripes, noise, brick, wood, windows, road), texture & PNG import, box UV unwrap, **paint textures directly on the model**, 16-preset material library |
| **Animate** | Timeline w/ playhead scrub, FPS 12–60, location/rotation/scale keyframes, dope sheet (click keys to seek), loop, Bounce/Wave/Spin/Float generators, camera keyframing + pilot view, motion-trail ghosts |
| **Rig** | Humanoid + quadruped auto-rigs, bone editor, **auto-weights by bone proximity**, breakable linear-blend skinning in the viewport, weight painting, T-pose/Wave/walk-cycle, planar two-bone IK, facial bones + Smile/Surprise expressions |
| **Light + Render** | Sun/point/spot/area lights w/ shadows, sky/HDRI-style environments (Studio/Sunset/Day/Night/Forest/Storm via PMREM), fog, exposure & tone mapping, cameras w/ FOV + pilot, PNG stills, render queue, **record viewport/animation to WebM/MP4**, optional cloud-render endpoint (arms before any upload) |
| **Simulate** | Rigid bodies (gravity/wind/bounce/friction, drop-from-height), soft-body pulse, pinned-top **cloth** (Verlet, wind), particle emitters (smoke/fire/water/bubbles/snow/sparks), mesh **shattering** into rigid fragments, play/pause bakes poses back, reset restores |
| **World** | Procedural terrain (size/height/resolution/seed, vertex-coloured), scatter trees/rocks/bushes/buildings onto terrain height, animated water, roads, city blocks, drifting clouds, sky presets |
| **Annotate** | Photo reference planes (Front/Side/Top), full sketch pad saved into the scene, floating text annotations, one-tap measurement notes |
| **VFX** | Exposure + saturation/contrast/hue/brightness grading & presets, vignette/grain/glow/lens-flare overlays, chroma-key transparent PNG cutouts, depth/normal/wireframe render passes |
| **3D Print** | mm dimensions + volume, watertight/non-manifold/shortest-edge validation, repair (weld + de-loose), uniform scale, center-on-bed, lay-flat, STL + 3MF export |
| **Game** | Triangle budgets, LOD1/LOD2 generation, vertex-cluster decimation/retopo, scene optimize, box/cylinder collision proxies, UV tools, engine-scale presets (Unreal cm ×100), GLB/glTF/FBX/OBJ/STL export |
| **Projects** | Project browser w/ thumbnails, folders, tags & search; version snapshots w/ restore; samples (Demo/House/Robot/Island); built-in asset library; import/export project JSON + GLB/OBJ/STL/images; storage meter & clear controls |
| **AI Studio** | Text-to-3D (keyword builds → editable objects), AI scene builder, image→3D voxel relief, AI materials from a prompt, one-tap retopo/UV/repair/optimize/auto-rig/animate/lighting-mood/camera-suggestion, chat modelling assistant + help helper |
| **MCP · AI** | Bridge status/test/push/pull, one-click Claude config copy, token generator, tool list, live command log |
| **Settings** | **Black theme** (plus Charcoal/Light), quality Low→High + adaptive resolution, grid/gizmo, snap, gesture config (one-finger orbit, two-finger pan, pinch invert), autosave interval, FPS HUD, accessibility (large targets, reduce motion, high contrast), brush presets, AI/cloud/MCP endpoints, storage reset |
| **Help** | Illustrated tutorials per workflow, gesture guide, honest roadmap |

### Mobile-first experience

- Touch targets ≥ 40 px (52 px with Large Targets), bottom workspace bar, collapsible bottom-sheet panel on phones, full-height editor on tablets/desktop.
- Gestures: 1-finger orbit/tap-select, 2-finger pinch-zoom/pan; in edit/sculpt/paint modes one finger drives the tool.
- Undo/redo (40-deep, coalesced), autosave crash-recovery copy, version snapshots, command palette (`Ctrl/⌘ K`), desktop shortcuts (`G/R/S`, `1–4`, `Space`, `Del`).
- Adaptive quality: FPS monitor lowers pixel ratio automatically; quality presets cap resolution/shadow size for low-end devices.
- Installable PWA (manifest + offline service worker) and Capacitor config for native store builds.

### AI features (all produce editable scene data — never just pictures)

- **Text-to-3D & image-to-3D**, AI scene/environment builder, AI materials, retopo/UV/repair/optimize, auto-rigging, animation generators, lighting & camera suggestions, a modelling assistant that performs real scene operations, and a project helper that explains tools. Core modelling is 100% offline; cloud chat/render are optional endpoints, off by default, and uploads require explicit confirmation.

### Performance & formats

- Real-time PBR viewport (three.js), non-destructive modifiers evaluated per-object, mesh budgets surfaced in the HUD/panels, cancellable record/simulation via pause/stop.
- **Import:** GLB/glTF, OBJ, STL, PNG images/textures, BlendForge JSON.
- **Export:** GLB, glTF, FBX (ASCII), OBJ, STL (binary), 3MF, PNG stills/passes/cutouts, WebM/MP4 video, BlendForge JSON.
- Modular scene format (`src/types.ts`): objects, meshes (verts/faces/UVs/colours), materials, lights, cameras, rigs/skins, keyframes, particles, cloth, world settings — the MCP server speaks the same format.

## Repository map

```
src/
  App.tsx            UI shell + all workspace panels, state, history, projects, AI chat, MCP client
  components/Viewport.tsx   three.js viewport: gizmo, picking, vertex/sculpt/paint/weight tools,
                            physics, cloth, particles, animation evaluation, skinning, snapshots
  mesh.ts            mesh data model + ops (primitives, extrude/inset/bevel/loop-cut/bridge,
                     subdivide, decimate, weld, solidify, terrain, display-geometry builder)
  presets.ts         object recipes, sample projects, bone templates, asset library
  ai.ts              prompt→3D builders, image voxeliser, materials, offline assistant brain
  exporters.ts       STL/OBJ/GLB/glTF/FBX/3MF writers + GLB/OBJ/STL importers
  textures.ts        procedural canvas textures, HDRI-style skies, note sprites
  skin.ts            auto-weights + bind poses
  types.ts           scene format + defaults
mcp-server/          MCP (stdio) + HTTP bridge for Claude/AI clients — see its README
public/              PWA manifest, icon, offline service worker
capacitor.config.json  native iOS/Android shell config
```

## Windows desktop app (.exe)

BlendForge also ships as a native Windows app (our original Electron shell in [`desktop/`](desktop/README.md) around the same web build):

- **Download**: each GitHub Release contains both the Android APK (`blendforge-<tag>.apk`) and the Windows builds (`BlendForge-<version>-setup.exe` installer, `BlendForge-<version>-portable.exe` single-file portable — no install needed).
- **Build locally**: `cd desktop && npm ci && npm run prepare:web && npm run dist:win` (Node 20+; outputs in `desktop/release/`).

## Product rules kept

Stability and touch usability first · every visible button works · advanced features are modular panels over one stable core · no paywall on editing/exporting your own work · no fake format claims.
