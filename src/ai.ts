import { defaultMaterial, uid } from './types';
import type { BFObject, Vec3 } from './types';
import { ASSET_BUILDERS } from './presets';
import { boxMesh, combineMeshes, meshFromTRS, cylinderMesh } from './mesh';
import type { MeshData } from './types';

export interface PromptBuildResult { objects: BFObject[]; notes: string; }

function nightLight(): BFObject {
  return {
    id: uid('o'), name: 'Night fill light', kind: 'light', position: [2, 3, 2], rotation: [-35, 25, 0], scale: [1, 1, 1],
    material: defaultMaterial('#ffd7a0'), visible: true, locked: false, smoothShading: false,
    light: { type: 'point', color: '#ffd7a0', intensity: 18, angle: 0.6, distance: 12, shadow: true, size: 1 },
  };
}

export function buildFromPrompt(promptRaw: string, style: 'lowpoly' | 'smooth' | 'blocky' = 'lowpoly'): PromptBuildResult {
  const p = ' ' + promptRaw.toLowerCase() + ' ';
  const has = (...words: string[]) => words.some(w => p.includes(w));
  const objs: BFObject[] = [];
  const at = (x: number, z: number): Vec3 => [x, 0, z];
  let matched = true;
  if (has('chair')) objs.push(...ASSET_BUILDERS.Chair(at(0, 0)));
  else if (has('table', 'desk')) objs.push(...ASSET_BUILDERS.Table(at(0, 0)));
  else if (has('house', 'home', 'cottage', 'cabin')) objs.push(...ASSET_BUILDERS.House(at(0, 0)));
  else if (has('robot', 'android', 'bot ')) objs.push(...ASSET_BUILDERS.Robot(at(0, 0)));
  else if (has('rocket', 'spaceship', 'ship')) objs.push(...ASSET_BUILDERS.Rocket(at(0, 0)));
  else if (has('car', 'vehicle', 'truck', 'bus')) objs.push(...ASSET_BUILDERS.Car(at(0, 0)));
  else if (has('sword', 'blade')) objs.push(...ASSET_BUILDERS.Sword(at(0, 1)));
  else if (has('snowman')) objs.push(...ASSET_BUILDERS.Snowman(at(0, 0)));
  else if (has('lamp', 'streetlight', 'street light')) objs.push(...ASSET_BUILDERS.StreetLamp(at(0, 0)));
  else if (has('building', 'skyscraper', 'tower')) objs.push(...ASSET_BUILDERS.Building(at(0, 0)));
  else if (has('mountain')) objs.push(...ASSET_BUILDERS.Mountain(at(0, 0)));
  else if (has('tree', 'forest', 'pine')) objs.push(...ASSET_BUILDERS.PineTree(at(0, 0)), ...ASSET_BUILDERS.RoundTree(at(1.8, 0.5)));
  else if (has('rock', 'stone')) objs.push(...ASSET_BUILDERS.Rock(at(0, 0)));
  else matched = false;

  // add scenic extras mentioned alongside main subject
  if (has('forest', 'trees', 'garden', 'park')) {
    objs.push(...ASSET_BUILDERS.PineTree(at(-3.4, -1.5)), ...ASSET_BUILDERS.RoundTree(at(3.2, -2)), ...ASSET_BUILDERS.PineTree(at(2.6, 2.4)));
  }
  if (has('night', 'dark', 'evening')) objs.push(nightLight());
  if (!matched) {
    // Deterministic procedural sculpture from prompt hash: stacked editable primitives.
    let h = 0; for (const c of promptRaw) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const rnd = () => { h = (h * 1103515245 + 12345) & 0x7fffffff; return h / 0x7fffffff; };
    const colors = ['#f97316', '#38bdf8', '#a78bfa', '#34d399', '#f472b6', '#facc15'];
    const parts: { mesh: MeshData; color: Vec3 }[] = [];
    const hex = (c: string): Vec3 => { const n = parseInt(c.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
    const scale = style === 'blocky' ? 1 : style === 'smooth' ? 0.9 : 1.1;
    for (let i = 0; i < 5; i++) {
      const kind = Math.floor(rnd() * 3);
      const base = kind === 0 ? boxMesh([0.8, 0.8, 0.8]) : kind === 1 ? cylinderMesh(0.42, 0.42, 0.8, 18) : boxMesh([0.65, 0.65, 0.65]);
      const m = meshFromTRS(base, [(rnd() - 0.5) * 1.4, 0.45 + i * 0.72, (rnd() - 0.5) * 1.4], [rnd() * 30 - 15, rnd() * 90, rnd() * 20 - 10], [scale, scale, scale]);
      parts.push({ mesh: m, color: hex(colors[Math.floor(rnd() * colors.length)]) });
    }
    const merged = combineMeshes(parts.map(x => ({ mesh: x.mesh, color: x.color })));
    objs.push({
      id: 'o' + Math.random().toString(36).slice(2, 9), name: 'AI Sculpture', kind: 'mesh', mesh: merged,
      position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
      material: { color: '#ffffff', metallic: 0.15, roughness: 0.5, emission: '#000000', emissionIntensity: 0, opacity: 1, textureKind: 'none', textureScale: 1, bumpScale: 0, envMapIntensity: 0.7, clearcoat: 0 },
      visible: true, locked: false, smoothShading: style === 'smooth', useVertexColors: true,
      modifiers: { subdiv: style === 'smooth', subdivLevels: 1, mirrorX: false, mirrorY: false, mirrorZ: false, arrayCount: 1, arrayOffset: [0, 0, 0], wireframe: false, solidify: 0 },
    } as BFObject);
    return { objects: objs, notes: `No known object matched “${promptRaw}”, so I built a procedural sculpture from stacked, fully editable primitives. Try words like chair, house, robot, rocket, car, tree, mountain, sword, snowman, lamp, building.` };
  }
  if (style === 'smooth') objs.forEach(o => { if (o.kind === 'mesh') o.smoothShading = true; });
  return { objects: objs, notes: `Built “${promptRaw}” as editable scene objects (${style} style). Select any part to move, sculpt, re-material or animate it.` };
}

export function buildSceneFromPrompt(promptRaw: string): PromptBuildResult {
  const p = ' ' + promptRaw.toLowerCase() + ' ';
  const has = (...w: string[]) => w.some(x => p.includes(x));
  const out: BFObject[] = [];
  const notes: string[] = [];
  if (has('forest', 'cabin', 'woods')) {
    out.push(...ASSET_BUILDERS.House([-2.5, 0, -2]), ...ASSET_BUILDERS.PineTree([-5, 0, 1]), ...ASSET_BUILDERS.PineTree([1.5, 0, -4]), ...ASSET_BUILDERS.RoundTree([2.5, 0, 1.5]), ...ASSET_BUILDERS.Rock([0.5, 0, 2.5]));
    notes.push('Forest cabin clearing with pines and rocks.');
  }
  if (has('city', 'street', 'urban', 'night city')) {
    out.push(...ASSET_BUILDERS.Building([-4, 0, -3]));
    notes.push('City block (adjust building heights/colors in the outliner).');
  }
  if (has('island', 'beach', 'ocean', 'tropical')) {
    out.push(...ASSET_BUILDERS.RoundTree([-2, 0, 1]), ...ASSET_BUILDERS.PineTree([2.5, 0, -1]), ...ASSET_BUILDERS.Rock([1, 0, 3]));
    notes.push('Island props — generate the terrain in the World tab for a full island.');
  }
  if (has('stage', 'robot', 'studio', 'showcase')) {
    out.push(...ASSET_BUILDERS.Robot([0, 0, 0]));
    notes.push('Robot hero on stage — try AI ▸ Animate bounce/wave.');
  }
  if (has('space', 'rocket', 'launch', 'moon')) {
    out.push(...ASSET_BUILDERS.Rocket([0, 0, 0]), ...ASSET_BUILDERS.Rock([-2.5, 0, 1]), ...ASSET_BUILDERS.Rock([2.8, 0, 2]));
    notes.push('Launch-pad scene with rocket and lunar rocks.');
  }
  if (has('snow', 'winter', 'christmas')) {
    out.push(...ASSET_BUILDERS.Snowman([0, 0, 1]), ...ASSET_BUILDERS.PineTree([-3, 0, -2]), ...ASSET_BUILDERS.PineTree([3, 0, -1]));
    notes.push('Winter scene with snowman and pines.');
  }
  if (has('sunset', 'golden hour')) notes.push('Tip: Lighting tab ▸ Sky preset “Sunset” + warm sun light matches golden hour.');
  if (has('night', 'dark')) { notes.push('Added a warm night fill light and a Night sky preset tip.'); if (out.length) out.push(nightLight()); }
  if (!out.length) {
    const r = buildFromPrompt(promptRaw);
    return { objects: r.objects, notes: r.notes + ' ' + notes.join(' ') };
  }
  return { objects: out, notes: notes.join(' ') || 'Scene built from your description as editable objects.' };
}

export function paletteFromPrompt(promptRaw: string): { color: string; metallic: number; roughness: number; textureKind: any; textureDataUrl?: string; emission?: string; emissionIntensity?: number; opacity?: number; note: string } {
  const p = promptRaw.toLowerCase();
  const has = (...w: string[]) => w.some(x => p.includes(x));
  if (has('gold', 'golden', 'brass')) return { color: '#d4af37', metallic: 1, roughness: 0.28, textureKind: 'noise', note: 'Polished gold (full metalness, slight roughness variation).' };
  if (has('wood', 'oak', 'walnut', 'timber')) return { color: '#a9743f', metallic: 0, roughness: 0.72, textureKind: 'wood', note: 'Wood — procedural grain texture applied.' };
  if (has('marble', 'stone', 'granite')) return { color: '#e8e6df', metallic: 0.05, roughness: 0.35, textureKind: 'noise', textureScale: 2, note: 'Light stone with procedural veining noise.' } as any;
  if (has('brick')) return { color: '#9a4a38', metallic: 0, roughness: 0.9, textureKind: 'brick', note: 'Brick procedural texture.' };
  if (has('neon', 'cyber', 'glow', 'led')) return { color: '#22d3ee', metallic: 0.2, roughness: 0.4, textureKind: 'none', note: 'Neon cyan — raise Emission Intensity for stronger glow.' };
  if (has('chrome', 'silver', 'steel', 'metal')) return { color: '#cfd6dd', metallic: 1, roughness: 0.16, textureKind: 'none', note: 'Chrome metal.' };
  if (has('leather')) return { color: '#6d3b22', metallic: 0, roughness: 0.55, textureKind: 'noise', note: 'Leather brown with fine grain.' };
  if (has('glass', 'crystal', 'transparent')) return { color: '#bfe9ff', metallic: 0.1, roughness: 0.08, textureKind: 'none', note: 'Glass — set Opacity below 1 in the material editor for transparency.' };
  if (has('grass', 'moss', 'nature', 'leaf', 'green')) return { color: '#3e9b4f', metallic: 0, roughness: 0.95, textureKind: 'noise', note: 'Nature green with organic noise.' };
  if (has('lava', 'fire', 'magma')) return { color: '#ea580c', metallic: 0.1, roughness: 0.6, textureKind: 'noise', emission: '#7c2d12', emissionIntensity: 0.7, note: 'Lava orange with a molten emission glow.' };
  if (has('ice', 'frozen', 'snow')) return { color: '#e0f2fe', metallic: 0.05, roughness: 0.3, textureKind: 'noise', note: 'Ice/frost pale blue.' };
  if (has('checker', 'racing')) return { color: '#ffffff', metallic: 0, roughness: 0.6, textureKind: 'checker', note: 'Checkerboard texture.' };
  if (has('stripes', 'striped')) return { color: '#ffffff', metallic: 0, roughness: 0.7, textureKind: 'stripes', note: 'Striped texture.' };
  return { color: '#8b93a7', metallic: 0.1, roughness: 0.5, textureKind: 'noise', note: 'Neutral generated material — tweak color/roughness freely.' };
}

export function voxelizeImage(img: CanvasImageSource & { width: number; height: number }, resolution: number, depthScale: number): MeshData {
  const w = Math.max(2, Math.min(128, Math.round(resolution)));
  const canvas = document.createElement('canvas'); canvas.width = w;
  const aspect = img.height / Math.max(1, img.width);
  const h = Math.max(2, Math.round(w * aspect));
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img as any, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const parts: { mesh: MeshData; color: Vec3 }[] = [];
  const cell = 3 / w;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255, a = data[i + 3] / 255;
    if (a < 0.15) continue;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const depth = Math.max(0.08, lum * depthScale);
    const col: MeshData = meshFromTRS(boxMesh([cell * 0.96, depth, cell * 0.96]), [-1.5 + x * cell + cell / 2, depth / 2, (y - h / 2) * cell], [0, 0, 0], [1, 1, 1]);
    parts.push({ mesh: col, color: [r, g, b] });
  }
  if (!parts.length) parts.push({ mesh: boxMesh([1, 0.2, 1]), color: [0.5, 0.5, 0.5] });
  return combineMeshes(parts.map(x => ({ mesh: x.mesh, color: x.color })));
}

export interface AssistantReply { text: string; }
export function localAssistant(promptRaw: string, sceneNames: string[]): { reply: string; action?: any } {
  const p = promptRaw.toLowerCase().trim();
  const has = (...w: string[]) => w.some(x => p.includes(x));
  const num = (() => { const m = p.match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : null; })();
  if (has('how to extrude', 'extrude')) return { reply: 'Select a face in Vertex/Face mode (Model tab), then drag the Extrude slider and press Apply. Extrude pushes the face along its normal and creates the new walls automatically.' };
  if (has('how to sculpt', 'sculpt')) return { reply: 'Open the Sculpt tab, pick a brush (Draw, Clay, Smooth…), drag on the model with one finger. Subdivide the mesh first if it looks faceted — there is a “Subdivide ×2 for sculpting” button. Two fingers still orbit the camera.' };
  if (has('how to animate', 'animation', 'keyframe')) return { reply: 'Pose your object or move the playhead (Animate tab), press Insert Keyframe. Move to a later frame, pose again, insert another keyframe — press Play. The dope sheet shows every key.' };
  if (has('how to export', 'export glb', 'save file')) return { reply: 'Use the export button in the top bar: GLB works in Godot/Unity/Unreal/web, STL/3MF for 3D printing, OBJ/FBX also available. Project JSON exports save the whole editable BlendForge scene.' };
  if (has('how to rig', 'rig', 'skeleton', 'character')) return { reply: 'Rig tab ▸ Add Humanoid Rig creates a full skeleton. Select your character mesh, press Auto-Weights, then rotate bones to pose. Bake a walk cycle from the Rig tab or animate bones with keyframes.' };
  if (has('how to paint', 'texture paint', 'paint texture')) return { reply: 'Material tab ▸ enable Texture Paint, pick a brush colour, and draw directly on the model. Works best after UV Unwrap ▸ Box projection.' };
  if (has('undo')) return { reply: 'Tap the curved-arrow undo button in the top bar (or swipe history in the Project tab for older versions). Redo is next to it.' };
  if (has('delete all', 'clear scene', 'empty scene')) return { reply: 'Clearing the scene — use Undo if that was a mistake.', action: { type: 'clearScene' } };
  if (has('add', 'create', 'make', 'spawn', 'build') || has('cube', 'sphere', 'house', 'chair', 'tree', 'robot', 'car')) {
    const kindWord = pick(['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'icosahedron'], p);
    const hasKnownBuild = has('house', 'chair', 'tree', 'robot', 'car', 'rocket', 'building', 'snowman', 'lamp', 'mountain', 'sword');
    // Do not swallow material requests such as “make it shiny” as a generic
    // procedural build. A explicit primitive/subject still creates an object.
    if (kindWord || (hasKnownBuild && has('add', 'create', 'make', 'spawn', 'build'))) {
      if (kindWord) {
        const colour = pick(['red', 'blue', 'green', 'orange', 'purple', 'pink', 'yellow', 'black', 'white', 'gold', 'teal'], p);
        const colours: Record<string, string> = { red: '#dc2626', blue: '#2563eb', green: '#16a34a', orange: '#f97316', purple: '#9333ea', pink: '#ec4899', yellow: '#eab308', black: '#171717', white: '#f8fafc', gold: '#d4af37', teal: '#0d9488' };
        return { reply: `Added a ${colour ? colour + ' ' : ''}${kindWord}${sceneNames.length ? ' (scene now has ' + (sceneNames.length + 1) + ' objects)' : ''}. Drag it with the gizmo or type numbers in the Model tab.`, action: { type: 'addPrimitive', kind: kindWord, color: colour ? colours[colour] : undefined } };
      }
      const build = buildFromPrompt(promptRaw);
      return { reply: build.notes, action: { type: 'addObjects', objects: build.objects } };
    }
  }
  if (has('red', 'blue', 'green', 'orange', 'purple', 'pink', 'yellow', 'black', 'white', 'gold', 'teal')) {
    const colors: Record<string, string> = { red: '#dc2626', blue: '#2563eb', green: '#16a34a', orange: '#f97316', purple: '#9333ea', pink: '#ec4899', yellow: '#eab308', black: '#171717', white: '#f8fafc', gold: '#d4af37', teal: '#0d9488' };
    const c = Object.keys(colors).find(k => p.includes(k))!;
    return { reply: `Painted the selected object ${c}.`, action: { type: 'setColor', color: colors[c] } };
  }
  if (has('shiny', 'metal', 'chrome', 'polished')) return { reply: 'Made the selected object shiny chrome: full metalness, low roughness.', action: { type: 'setMaterial', metallic: 1, roughness: 0.15 } };
  if (has('matte', 'dull', 'rough')) return { reply: 'Made the selected object matte (metalness 0, roughness 0.9).', action: { type: 'setMaterial', metallic: 0, roughness: 0.9 } };
  if (has('rotate') || has('spin')) { const deg = num ?? 45; return { reply: `Rotated the selected object ${deg}° around Y.`, action: { type: 'rotateY', degrees: deg } }; }
  if (has('move up')) return { reply: 'Moved the selected object up 1 unit.', action: { type: 'move', delta: [0, 1, 0] } };
  if (has('move left')) return { reply: 'Moved the selected object left 1 unit.', action: { type: 'move', delta: [-1, 0, 0] } };
  if (has('move right')) return { reply: 'Moved the selected object right 1 unit.', action: { type: 'move', delta: [1, 0, 0] } };
  if (has('duplicate', 'copy')) return { reply: 'Duplicated the selected object.', action: { type: 'duplicate' } };
  if (has('delete', 'remove')) return { reply: 'Deleted the selected object (Undo can bring it back).', action: { type: 'delete' } };
  if (has('sun', 'light it', 'lighting', 'bright')) return { reply: 'Added a warm sun light and a studio environment so the scene pops.', action: { type: 'addSun' } };
  if (has('ground', 'floor')) return { reply: 'Added a ground plane.', action: { type: 'addGround' } };
  if (has('frame', 'center camera', 'focus')) return { reply: 'Camera framed on the scene. Use the Frame button in the viewport too.', action: { type: 'frameAll' } };
  if (has('hello', 'hi', 'hey')) return { reply: `Hi! I can act on the scene directly: try “add a red cube”, “make a house”, “rotate 45”, “add a tree”, “delete the selected”, or ask “how do I extrude?”` };
  return { reply: `I can ${sceneNames.length ? 'see ' + sceneNames.length + ' objects' : 'work on an empty scene'}. Try commands like “add a house”, “add a red sphere”, “make it shiny”, “rotate 90”, “duplicate”, or ask how a tool works.` };
}
function pick(arr: string[], p: string) { return arr.find(a => p.includes(a)); }
