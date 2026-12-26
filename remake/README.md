# Remake folder — inspired-by recreations (original code)

This folder tracks two reference projects you pointed at, what we learned from
studying them, and where our own original equivalents live in this repo.
**No code, assets, artwork or text were copied from either project.** Both
references are GPL-licensed (see below), so everything here is a clean-room
reimplementation of the *concepts and workflows*, written from scratch.

## Reference 1 — APP-android_arm64 / OBlender
- Source: <https://github.com/dshawshank/APP-android_arm64>
- What it is: a build project that compiles desktop Blender (C++ creator
  sources, CMake native glue) into an Android arm64 app — i.e. "the full
  Blender editor, packaged as an installable Android app".
- Licence of the reference: GPL (desktop Blender upstream).

**Our equivalent (original):** BlendForge itself — a complete 3D studio
packaged as an installable Android app via Capacitor.
- Android project: [`../android/`](../android)
- CI pipeline: [`../.github/workflows/build-apk.yml`](../.github/workflows/build-apk.yml)
- Published APKs: GitHub Releases of this repo (e.g. `blendforge-v1.1.0.apk`)
- Local build script (ours): [`android-app/build-apk.sh`](android-app/build-apk.sh)

## Reference 2 — sculta
- Source: <https://github.com/wrong-nebula/sculta>
- What it is: a compact pure-Rust headless 3D modelling engine for AI agents,
  centred on a declarative pipe language: chain primitives and operations
  with `|`, target faces with semantic selectors instead of vertex indices,
  combine parts with watertight booleans, repeat geometry with patterns, and
  guard results with spatial `assert` contracts. It also ships an MCP server.
- Licence of the reference: GPL-3.0-or-later.

**Our equivalent (original):** **ForgePipe**, written from scratch in
TypeScript on BlendForge's own mesh kernel.
- Engine: [`../src/forgepipe.ts`](../src/forgepipe.ts) (parser + evaluator:
  primitives `box/sphere/cyl/cone/rod`, transforms (incl. `twist`/`mirror`), `subdiv/decimate/smooth/
  repair/shell/inflate/flatten`, selector ops `bevel/extrude/inset/spin` with
  `top/bottom/sides/vertical/horizontal/front/back/left/right/rim/all`,
  booleans `union/cut/intersect`, `merge`, `pattern_linear/pattern_radial`,
  `mat(...)`, transactional `assert volume/size_*/tris/verts/watertight/
  grounded`)
- UI: BlendForge's **Pipe Script** workspace (18th tab) — editor, 10 sample scripts, run-to-scene, colour-coded assert log, language card
- AI access: command-palette samples + the existing BlendForge MCP bridge
  (`mcp-server/`) remains the way external AI drives the live scene

## How to use ForgePipe

```text
_plate = cyl(2, 0.4) | move(0, 0.2, 0)      # helpers start with _ (not added)
_bore  = cyl(0.7, 1.4) | move(0, 0.2, 0)
flange = _plate | cut(_bore) | bevel(top, 0.06) | repair() | mat("steel")
assert watertight(flange)
assert volume(flange) > 3
```

Run it from the Pipe Script workspace (or ⌘K → "ForgePipe: run Flange
sample"). Results are ordinary editable BlendForge objects. If any assert
fails, the whole run rolls back and nothing is added.

## Credits / licence note

Feature *concepts* are inspired by the two projects above; all code, copy,
names (ForgePipe, BlendForge marks), icons and assets in this repository are
original works. If you fork this and add the references' own code, keep their
GPL notices and terms — this folder intentionally does not include any.
