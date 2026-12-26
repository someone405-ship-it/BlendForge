# BlendForge MCP Server

Lets Claude (Code or Desktop), Cursor, and any MCP client **build 3D models in BlendForge** — either in the live app, or headlessly against a project file.

## Quick start

```bash
cd mcp-server
npm install
npm start          # MCP over stdio + HTTP bridge on :8787
```

Claude Code (`.mcp.json` in your project):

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

Claude Desktop: add the same object under `mcpServers` in `claude_desktop_config.json`.

Then open the BlendForge web app, go to **MCP · AI**, set the bridge URL to `http://localhost:8787`, toggle **Connect**, and ask Claude things like:

> Use BlendForge: create a project called "Launch Pad", add a rocket, add some rocks, set warm sunset lighting, animate the rocket bobbing, then export it as GLB.

## How it works

- **Live mode (recommended):** the app polls `GET /bridge/commands`. Every MCP tool both (a) updates the shared project file (`blendforge-project.json` in the repo root, or `BLENDFORGE_PROJECT`) and (b) enqueues a command the app executes on its real scene graph — so you watch the model appear, then keep editing it by hand. After draining commands the app pushes its state back to `POST /bridge/state`, which becomes the source of truth.
- **Headless mode:** if no app is connected, tools still build a valid BlendForge project file and can export STL/OBJ/JSON files into `exports/`. Open the JSON in BlendForge (Projects ▸ Import) to continue.
- **Renders:** `render_snapshot` asks the connected app to render a PNG and returns the image to Claude.
- **Auth:** set `BLENDFORGE_TOKEN` on the server and the same token in the app's MCP panel to require `X-BlendForge-Token` on bridge calls. The bridge binds all interfaces for LAN/phone use — use a token if you expose it beyond your own machine.

## Tools

| Tool | What it does |
| --- | --- |
| `get_project` | Full current project JSON |
| `list_objects` | Compact object index |
| `create_project` | Fresh named project (live app cleared too) |
| `add_primitive` | cube/sphere/cylinder/cone/torus/plane/icosahedron/knot/disc |
| `add_light` / `add_camera` | Sun/point/spot/area lights, cameras |
| `transform_object` | position/rotation/scale by id or name |
| `set_material` | PBR colour/metallic/roughness/emission/opacity |
| `delete_object` / `duplicate_object` | Scene edits |
| `apply_recipe` | chair/table/house/robot/car/rocket/tree/lamp/sword/snowman/building/mountain |
| `build_from_prompt` | Text-to-3D procedural build (editable objects) |
| `set_keyframe` | Animation keyframe at a frame |
| `export_project` | Write `.blendforge.json` / `.stl` / `.obj` to `exports/` |
| `render_snapshot` | Render PNG from the connected app |

## Environment

| Var | Default | Meaning |
| --- | --- | --- |
| `BLENDFORGE_BRIDGE_PORT` | `8787` | HTTP bridge port |
| `BLENDFORGE_PROJECT` | `<repo>/blendforge-project.json` | Shared project file |
| `BLENDFORGE_TOKEN` | _(unset)_ | Optional bridge token |
