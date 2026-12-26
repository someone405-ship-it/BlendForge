// BlendForge generated command catalog.
// Pure data + closures over host-provided deps (App supplies the implementations).
// Cross-products (primitive × material × size, prompts × styles, …) yield 1000+
// distinct, executable one-tap operations for the command palette.
import * as THREE from 'three';
import {
  MeshData, Vec3,
} from './types';
import {
  cloneMesh, subdivideMesh, decimateMesh, relaxMesh, flipNormals, weldMesh, removeLoose,
  fillHoles, assignBoxUVs, extrudeFace, insetFace, bevelFace, transformMesh,
} from './mesh';

export interface CatalogCommand { label: string; hint: string; run: () => void }

const COLOURS: [string, string][] = [
  ['Red', '#dc2626'], ['Orange', '#f97316'], ['Amber', '#f59e0b'], ['Yellow', '#facc15'],
  ['Lime', '#84cc16'], ['Green', '#22c55e'], ['Emerald', '#10b981'], ['Teal', '#14b8a6'],
  ['Cyan', '#06b6d4'], ['Sky', '#38bdf8'], ['Blue', '#3b82f6'], ['Indigo', '#6366f1'],
  ['Violet', '#8b5cf6'], ['Purple', '#a855f7'], ['Pink', '#ec4899'], ['Rose', '#f43f5e'],
  ['Coral', '#fb7185'], ['Brown', '#92400e'], ['Tan', '#d6b48c'], ['White', '#f8fafc'],
  ['Silver', '#c0c6ce'], ['Grey', '#6b7280'], ['Charcoal', '#27272a'], ['Black', '#0a0a0b'],
];
const MOTIONS = ['bounce', 'wave', 'spin', 'float', 'orbit', 'pulse', 'shake', 'rise', 'dive', 'sway', 'wobble', 'drift'];
const AI_SUBJECTS = ['house', 'robot', 'car', 'rocket', 'tree', 'snowman', 'chair', 'table', 'building', 'sword', 'lamp', 'mountain'];
const AI_STYLES = ['low-poly', 'smooth', 'blocky'];
const SCENE_PLACES = ['forest cabin', 'beach', 'city street', 'mountain valley', 'desert oasis', 'snowy village'];
const SCENE_TIMES = ['at sunset', 'at night', 'by day', 'in a storm'];
const GRADES = ['Cinematic', 'Vivid', 'B&W', 'Warm', 'Neon Night', "Vintage '74", 'Arctic', 'Matrix', 'Pastel Dream', 'Sunset Dream'];
const VFX_KEYS = ['vignette', 'grain', 'glow', 'flare', 'glitch', 'scanlines', 'letterbox', 'chroma'];
const EMITTERS = ['Fire fountain', 'Magic sparkles', 'Rain shower', 'Snowfall', 'Mist machine', 'Explosion burst', 'Bubble bath', 'Ember drift'];

function translateMesh(m: MeshData, dx: number, dy: number, dz: number): MeshData {
  const c = cloneMesh(m);
  c.vertices = c.vertices.map(v => [v[0] + dx, v[1] + dy, v[2] + dz] as Vec3);
  return c;
}
function centreMesh(m: MeshData): MeshData {
  if (!m.vertices.length) return m;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  m.vertices.forEach(v => v.forEach((x, i) => { min[i] = Math.min(min[i], x); max[i] = Math.max(max[i], x); }));
  return translateMesh(m, -(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -(min[2] + max[2]) / 2);
}

export function buildCatalog(d: any): CatalogCommand[] {
  const out: CatalogCommand[] = [];
  const add = (label: string, hint: string, run: () => void) => { out.push({ label, hint, run }); };

  // ---- Create: primitive × material × size (the big cross-product) ----
  const sizes: [string, number][] = [['', 1], [' (large)', 1.9], [' (mini)', 0.45]];
  for (const p of d.prims) {
    for (const m of d.mats) {
      for (const [szLabel, f] of sizes) {
        add(`Add ${p.label}${szLabel} — ${m.name}`, 'Create', () => d.addPrimMat(p.kind, m, f));
      }
    }
  }
  // ---- Materials on selected ----
  for (const m of d.mats) add(`Material: ${m.name} on selected`, 'Material', () => d.applyMat(m));
  for (const [name, hex] of COLOURS) add(`Colour: selected ${name}`, 'Material', () => d.colourSelected(hex));

  // ---- Mesh operations on selected ----
  const mo = (label: string, fn: (m: MeshData) => MeshData, msg: string) => add(label, 'Mesh edit', () => d.meshOp(fn, msg));
  mo('Mesh: subdivide ×2', m => subdivideMesh(m, 1), 'Mesh subdivided');
  mo('Mesh: subdivide ×4', m => subdivideMesh(m, 2), 'Mesh subdivided twice');
  mo('Mesh: loop cut (all faces)', m => subdivideMesh(m, 1), 'Loop cut applied');
  mo('Mesh: decimate to 75%', m => decimateMesh(m, Math.max(20, Math.floor(m.vertices.length * 0.75))), 'Decimated to ~75%');
  mo('Mesh: decimate to 50%', m => decimateMesh(m, Math.max(20, Math.floor(m.vertices.length * 0.5))), 'Decimated to ~50%');
  mo('Mesh: decimate to 25%', m => decimateMesh(m, Math.max(16, Math.floor(m.vertices.length * 0.25))), 'Decimated to ~25%');
  mo('Mesh: retopo + relax', m => relaxMesh(decimateMesh(m, Math.max(20, Math.floor(m.vertices.length * 0.5))), 3, 0.3), 'Retopologised + relaxed');
  mo('Mesh: relax / smooth', m => relaxMesh(m, 4, 0.35), 'Mesh relaxed');
  mo('Mesh: flip normals', m => flipNormals(m), 'Normals flipped');
  mo('Mesh: weld duplicate verts', m => weldMesh(m), 'Vertices welded');
  mo('Mesh: remove loose verts', m => removeLoose(m), 'Loose verts removed');
  mo('Mesh: fill boundary holes', m => fillHoles(m), 'Holes filled');
  mo('Mesh: box-project UVs', m => assignBoxUVs(cloneMesh(m)), 'Box UVs assigned');
  mo('Mesh: centre at origin (baked)', m => centreMesh(m), 'Mesh centred on origin');
  mo('Mesh: flatten base', m => { const minY = Math.min(...m.vertices.map(v => v[1])); const c = cloneMesh(m); c.vertices = c.vertices.map(v => (Math.abs(v[1] - minY) < 0.6 ? [v[0], minY, v[2]] as Vec3 : v)); return c; }, 'Base flattened');
  mo('Mesh: raise 1m (baked)', m => translateMesh(m, 0, 1, 0), 'Mesh raised 1m');
  mo('Mesh: bake scale ×2', m => transformMesh(m, new THREE.Matrix4().makeScale(2, 2, 2)), 'Scale baked ×2');
  mo('Mesh: bake scale ×0.5', m => transformMesh(m, new THREE.Matrix4().makeScale(0.5, 0.5, 0.5)), 'Scale baked ×0.5');
  mo('Mesh: lay flat (bake rot X 90°)', m => transformMesh(m, new THREE.Matrix4().makeRotationX(Math.PI / 2)), 'Mesh laid flat');
  mo('Mesh: mirror X (baked)', m => { const c = cloneMesh(m); c.vertices = c.vertices.map(v => [-v[0], v[1], v[2]] as Vec3); c.faces = c.faces.map(f => [...f].reverse()); return c; }, 'Mesh mirrored on X');
  mo('Mesh: mirror Z (baked)', m => { const c = cloneMesh(m); c.vertices = c.vertices.map(v => [v[0], v[1], -v[2]] as Vec3); c.faces = c.faces.map(f => [...f].reverse()); return c; }, 'Mesh mirrored on Z');
  add('Mesh: extrude selected face', 'Mesh edit', () => d.withFace((f: number) => d.meshOp((m: MeshData) => extrudeFace(m, f, d.faceAmt.extrude), 'Face extruded')));
  add('Mesh: inset selected face', 'Mesh edit', () => d.withFace((f: number) => d.meshOp((m: MeshData) => insetFace(m, f, d.faceAmt.inset), 'Face inset')));
  add('Mesh: bevel selected face', 'Mesh edit', () => d.withFace((f: number) => d.meshOp((m: MeshData) => bevelFace(m, f, d.faceAmt.bevel), 'Face bevelled')));
  add('Mesh: spin selected face 90°', 'Mesh edit', () => d.spinFace(90, 8));
  add('Mesh: spin selected face 180°', 'Mesh edit', () => d.spinFace(180, 12));
  add('Mesh: spin selected face 360°', 'Mesh edit', () => d.spinFace(360, 16));
  add('Mesh: separate loose parts', 'Mesh edit', () => d.separateLoose());
  add('Mesh: bake object transform', 'Mesh edit', () => d.bakeTransform());
  add('Object: toggle double-sided', 'Mesh edit', () => d.toggleDoubleSide());
  add('Object: toggle smooth shading', 'Mesh edit', () => d.toggleSmooth());
  add('Object: toggle wireframe modifier', 'Mesh edit', () => d.toggleWire());
  add('Object: toggle subdivision modifier', 'Mesh edit', () => d.toggleSubdiv());

  // ---- Transforms on selected ----
  add('Move selected +X 0.5', 'Transform', () => d.nudge(0.5, 0, 0));
  add('Move selected −X 0.5', 'Transform', () => d.nudge(-0.5, 0, 0));
  add('Move selected +Y 0.5', 'Transform', () => d.nudge(0, 0.5, 0));
  add('Move selected −Y 0.5', 'Transform', () => d.nudge(0, -0.5, 0));
  add('Move selected +Z 0.5', 'Transform', () => d.nudge(0, 0, 0.5));
  add('Move selected −Z 0.5', 'Transform', () => d.nudge(0, 0, -0.5));
  add('Rotate selected Y +45°', 'Transform', () => d.rotateY(45));
  add('Rotate selected Y −45°', 'Transform', () => d.rotateY(-45));
  add('Rotate selected Y +90°', 'Transform', () => d.rotateY(90));
  add('Rotate selected Y −90°', 'Transform', () => d.rotateY(-90));
  add('Scale selected ×0.5', 'Transform', () => d.scaleSel(0.5));
  add('Scale selected ×2', 'Transform', () => d.scaleSel(2));
  add('Reset selected transform', 'Transform', () => d.resetTransform());

  // ---- Motion presets ----
  for (const kind of MOTIONS) add(`Animate: ${kind} preset`, 'Animate', () => d.motionPreset(kind));

  // ---- Assets & AI generation ----
  for (const key of d.assetKeys) add(`Insert asset: ${key.replace(/Objects$/, '')}`, 'Assets', () => d.insertAsset(key));
  for (const s of AI_SUBJECTS) for (const st of AI_STYLES) add(`AI build: ${st} ${s}`, 'AI', () => d.buildPrompt(`${st} ${s}`));
  for (const pl of SCENE_PLACES) for (const tm of SCENE_TIMES) add(`AI scene: ${pl} ${tm}`, 'AI', () => d.buildScene(`${pl} ${tm}`));

  // ---- Lighting & skies ----
  for (const mood of d.moods) add(`Lighting mood: ${mood}`, 'Render', () => d.lightingMood(mood));
  for (const sk of d.skies) add(`Sky: ${sk.label}`, 'Render', () => d.sky(sk.patch, sk.msg));

  // ---- Views & workspaces ----
  for (const v of ['persp', 'front', 'top', 'right', 'back', 'left', 'bottom']) add(`View: ${v === 'persp' ? 'perspective' : v}`, 'View', () => d.setView(v));
  for (const w of d.workspaces) add(`Open workspace: ${w.label}`, 'Workspace', () => d.gotoWorkspace(w.id));

  // ---- Rigging ----
  add('Rig: add automatic humanoid', 'Rig', () => d.addRig('humanoid'));
  add('Rig: add quadruped', 'Rig', () => d.addRig('quadruped'));
  add('Rig: auto-skin selected mesh', 'Rig', () => d.autoSkin());
  add('Rig: generate walk cycle', 'Rig', () => d.walk());
  add('Rig: generate jump', 'Rig', () => d.jump());

  // ---- 3D print helpers ----
  add('Print: centre selected on bed', 'Print', () => d.centerBed());
  add('Print: lay selected flat', 'Print', () => d.layFlat());
  add('Print: scale selected to 100mm', 'Print', () => d.scaleToMm());
  add('Print: check watertight', 'Print', () => d.checkWatertight());

  // ---- VFX ----
  for (const g of GRADES) add(`Grade LUT: ${g}`, 'VFX', () => d.setGradePreset(g));
  for (const k of VFX_KEYS) {
    add(`VFX: ${k} on`, 'VFX', () => d.setVfx(k, true));
    add(`VFX: ${k} off`, 'VFX', () => d.setVfx(k, false));
  }
  for (const e of EMITTERS) add(`Emitter: ${e}`, 'VFX', () => d.addEmitterPreset(e));

  // ---- Create extras ----
  add('Create: wave curve', 'Create', () => d.addCurvePreset('wave'));
  add('Create: ring curve', 'Create', () => d.addCurvePreset('circle'));
  add('Create: lightning strike', 'Create', () => d.addLightning());
  add('Create: camera', 'Create', () => d.addCamera());
  add('Camera: look through camera', 'Create', () => d.togglePilot());

  // ---- Physics ----
  add('Physics: drop selected', 'Simulate', () => d.dropSelected());
  add('Physics: toggle rigid body on selected', 'Simulate', () => d.toggleRigid());
  add('Physics: reset simulation', 'Simulate', () => d.resetSim());

  // ---- Exports (beyond the hand-written core list) ----
  add('Export glTF (.gltf)', 'Export', () => d.doExport('gltf'));
  add('Export PNG render', 'Export', () => d.doExport('png'));
  add('Export OBJ', 'Export', () => d.doExport('obj'));
  add('Export FBX (ASCII)', 'Export', () => d.doExport('fbx'));
  add('Export Roblox .rbxmx', 'Export', () => d.doExport('roblox-rbxmx'));

  return out;
}
