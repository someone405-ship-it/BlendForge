import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Box, Globe, Cylinder, Cone, Donut, Square, Gem, Shell, Plus, Trash2, Copy, Eye, EyeOff, Lock, LockOpen,
  Undo2, Redo2, Save, Download, Upload, Play, Pause, Settings as SettingsIcon, Search, X, Menu, Camera, Sun,
  Lightbulb, Video, Image as ImageIcon, Layers, Sparkles, Bot, Film, Gauge, Brush, Palette, PersonStanding, Bone,
  Wind, Cloud, Mountain, TreePine, Building2, Car, Rocket, Printer, Gamepad2, Clapperboard, Brain, Plug,
  MessageSquare, FolderOpen, Folder, Tag, Clock, History, ChevronDown, ChevronUp, Move, RotateCw, Maximize2,
  Crosshair, Magnet, Grid3x3, Circle, SquareDashed, Swords, Armchair, Lamp, Snowflake, Waves, Flame, Droplets,
  Info, Keyboard, Smartphone, Zap, Aperture, Scan, Check, TriangleAlert, FileJson, Share2, Timer, Repeat,
  Accessibility, Contrast, WandSparkles, House, Landmark, Dumbbell, Hand, PenTool, Ruler, Cuboid, Type as TypeIcon, Spline, Footprints, Scissors, Terminal, ImageDown, User, Scale, ScrollText, ShieldCheck, Languages, FileText,
} from 'lucide-react';
import Viewport, { type ViewportApi, type EditSelection } from './components/Viewport';
import type { BFObject, BFProject, MeshData, Settings, Vec3, Modifiers } from './types';
import { uid, defaultMaterial, makeObject, emptyProject, DEFAULT_SETTINGS, DEFAULT_WORLD } from './types';
import {
  primitiveMesh, boxMesh, sphereMesh, cylinderMesh, planeMesh, combineMeshes, meshFromTRS, cloneMesh,
  subdivideMesh, extrudeFace, insetFace, bevelFace, bridgeFaces, deleteElement, mergeVertices, weldMesh,
  removeLoose, separateLoose, decimateMesh, relaxMesh, flipNormals, meshStats, assignBoxUVs, terrainMesh,
  terrainHeightAt, worldMatrixOf, tubeBetween, booleanMesh, fillHoles, spinFaces, curveToMesh, textToMesh, transformMesh, geometryToMeshData, applyModifiersForDisplay,
} from './mesh';
import {
  ASSET_BUILDERS, chairObjects, treeObjects, roundTreeObjects, rockObjects, houseObjects, robotObjects,
  buildingObjects, mountainObjects, defaultSun, defaultCamera, groundPlane, demoProject, houseProject,
  robotProject, islandProject, humanoidRig, quadrupedRig, boneObject,
} from './presets';
import { buildFromPrompt, buildSceneFromPrompt, paletteFromPrompt, voxelizeImage, localAssistant } from './ai';
import { downloadBlob, downloadText, exportSTL, exportOBJ, exportGLB, exportFBX, export3MF, parseOBJ, parseSTL, parseGLB, exportEngineZip, buildRobloxExport, parse3MF } from './exporters';
import { buildCatalog } from './catalog';
import { executePipe, PIPE_SAMPLES } from './forgepipe';
import { autoSkin, boneWorldPos } from './skin';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const TOS_VERSION = 1;
const I18N: Record<string, Record<string, string>> = {
  es: { model: 'Modelo', sculpt: 'Esculpir', material: 'Material', animate: 'Animar', rig: 'Rig', render: 'Luz+Render', simulate: 'Simular', world: 'Mundo', annotate: 'Notas', vfx: 'VFX', print: 'Imprimir 3D', game: 'Juegos', project: 'Proyectos', ai: 'IA Studio', mcp: 'MCP · IA', settings: 'Ajustes', help: 'Ayuda' },
  fr: { model: 'Modèle', sculpt: 'Sculpter', material: 'Matériau', animate: 'Animation', rig: 'Rig', render: 'Lumière+Rendu', simulate: 'Simuler', world: 'Monde', annotate: 'Annoter', vfx: 'VFX', print: 'Impression 3D', game: 'Jeux', project: 'Projets', ai: 'Studio IA', mcp: 'MCP · IA', settings: 'Réglages', help: 'Aide' },
  de: { model: 'Modell', sculpt: 'Bildhauen', material: 'Material', animate: 'Animieren', rig: 'Rig', render: 'Licht+Render', simulate: 'Simulieren', world: 'Welt', annotate: 'Notizen', vfx: 'VFX', print: '3D-Druck', game: 'Spiele', project: 'Projekte', ai: 'KI Studio', mcp: 'MCP · KI', settings: 'Einstellungen', help: 'Hilfe' },
  ja: { model: 'モデル', sculpt: 'スカルプト', material: 'マテリアル', animate: 'アニメーション', rig: 'リグ', render: 'ライト+レンダリング', simulate: 'シミュレーション', world: 'ワールド', annotate: '注釈', vfx: 'VFX', print: '3Dプリント', game: 'ゲーム', project: 'プロジェクト', ai: 'AIスタジオ', mcp: 'MCP · AI', settings: '設定', help: 'ヘルプ' },
};
const slug = (s: string) => (s || 'blendforge').toLowerCase().replace(/[^a-z0-9-_]+/g, '-').slice(0, 60) || 'blendforge';
function loadLS<T>(key: string, fallback: T): T { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } }
function saveLS(key: string, val: any) { try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* quota */ } }
function mulberry(seed: number) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const PRIMITIVES: { kind: string; label: string; icon: any }[] = [
  { kind: 'cube', label: 'Cube', icon: Box }, { kind: 'sphere', label: 'Sphere', icon: Globe },
  { kind: 'cylinder', label: 'Cylinder', icon: Cylinder }, { kind: 'cone', label: 'Cone', icon: Cone },
  { kind: 'torus', label: 'Torus', icon: Donut }, { kind: 'plane', label: 'Plane', icon: Square },
  { kind: 'icosahedron', label: 'Icosahedron', icon: Gem }, { kind: 'knot', label: 'Knot', icon: Shell },
  { kind: 'disc', label: 'Disc', icon: Circle }, { kind: 'cube', label: 'Cube 2×', icon: Box },
];
const MAT_PRESETS: { name: string; color: string; metallic: number; roughness: number; extra?: any }[] = [
  { name: 'Gold', color: '#d4af37', metallic: 1, roughness: 0.28 }, { name: 'Chrome', color: '#cfd6dd', metallic: 1, roughness: 0.14 },
  { name: 'Copper', color: '#b87333', metallic: 1, roughness: 0.35 }, { name: 'Matte Black', color: '#17181c', metallic: 0.1, roughness: 0.85 },
  { name: 'Plastic Red', color: '#dc2626', metallic: 0, roughness: 0.45 }, { name: 'Plastic Blue', color: '#2563eb', metallic: 0, roughness: 0.45 },
  { name: 'Glass', color: '#bfe9ff', metallic: 0.1, roughness: 0.08, extra: { opacity: 0.35 } },
  { name: 'Wood', color: '#a9743f', metallic: 0, roughness: 0.72, extra: { textureKind: 'wood' } },
  { name: 'Brick', color: '#9a4a38', metallic: 0, roughness: 0.9, extra: { textureKind: 'brick' } },
  { name: 'Neon', color: '#22d3ee', metallic: 0.2, roughness: 0.4, extra: { emission: '#22d3ee', emissionIntensity: 1.6 } },
  { name: 'Marble', color: '#e8e6df', metallic: 0.05, roughness: 0.32, extra: { textureKind: 'noise', textureScale: 2 } },
  { name: 'Grass', color: '#3e9b4f', metallic: 0, roughness: 0.95, extra: { textureKind: 'noise' } },
  { name: 'Lava', color: '#ea580c', metallic: 0.1, roughness: 0.6, extra: { textureKind: 'noise', emission: '#7c2d12', emissionIntensity: 0.7 } },
  { name: 'Checker', color: '#ffffff', metallic: 0, roughness: 0.6, extra: { textureKind: 'checker', textureScale: 4 } },
  { name: 'Denim', color: '#33507a', metallic: 0, roughness: 0.9, extra: { textureKind: 'noise' } },
  { name: 'Porcelain', color: '#f8fafc', metallic: 0, roughness: 0.18 },
  { name: 'Rose Gold', color: '#e8b09a', metallic: 1, roughness: 0.32 }, { name: 'Emerald', color: '#0da678', metallic: 0.1, roughness: 0.35 },
  { name: 'Sapphire', color: '#2f6fed', metallic: 0.2, roughness: 0.3 }, { name: 'Ruby', color: '#c81e3a', metallic: 0.1, roughness: 0.25, extra: { clearcoat: 0.8 } },
  { name: 'Pearl', color: '#f3ead8', metallic: 0.05, roughness: 0.4, extra: { clearcoat: 0.6 } }, { name: 'Obsidian', color: '#0b0b10', metallic: 0.3, roughness: 0.2, extra: { clearcoat: 1 } },
  { name: 'Sandstone', color: '#c2a878', metallic: 0, roughness: 0.95, extra: { textureKind: 'noise' } }, { name: 'Terracotta', color: '#b85c38', metallic: 0, roughness: 0.85 },
  { name: 'Mint', color: '#a7f3d0', metallic: 0, roughness: 0.5 }, { name: 'Lavender', color: '#c4b5fd', metallic: 0, roughness: 0.6 },
  { name: 'Coral', color: '#ff7f6b', metallic: 0, roughness: 0.55 }, { name: 'Ivory', color: '#f5f0e6', metallic: 0, roughness: 0.7 },
  { name: 'Bronze', color: '#9a6b3f', metallic: 1, roughness: 0.4 }, { name: 'Steel', color: '#9aa3ad', metallic: 1, roughness: 0.35 },
  { name: 'Carbon', color: '#17181c', metallic: 0.6, roughness: 0.3, extra: { textureKind: 'checker', textureScale: 8 } }, { name: 'Candy', color: '#f472b6', metallic: 0, roughness: 0.3, extra: { clearcoat: 0.8 } },
  { name: 'Ocean', color: '#0e7490', metallic: 0.1, roughness: 0.2, extra: { clearcoat: 0.5 } }, { name: 'Forest Floor', color: '#3f6212', metallic: 0, roughness: 1, extra: { textureKind: 'noise' } },
  { name: 'Molten', color: '#ff5a1f', metallic: 0.2, roughness: 0.5, extra: { emission: '#ff3d00', emissionIntensity: 1.2 } }, { name: 'Hologram', color: '#67e8f9', metallic: 0, roughness: 0.15, extra: { opacity: 0.45, emission: '#22d3ee', emissionIntensity: 0.8 } },
];
const WORKSPACES = [
  { id: 'model', label: 'Model', icon: Box }, { id: 'sculpt', label: 'Sculpt', icon: Hand },
  { id: 'material', label: 'Material', icon: Palette }, { id: 'animate', label: 'Animate', icon: Film },
  { id: 'rig', label: 'Rig', icon: Bone }, { id: 'render', label: 'Light+Render', icon: Sun },
  { id: 'simulate', label: 'Simulate', icon: Wind }, { id: 'world', label: 'World', icon: Mountain },
  { id: 'annotate', label: 'Annotate', icon: PenTool }, { id: 'vfx', label: 'VFX', icon: Sparkles },
  { id: 'print', label: '3D Print', icon: Printer }, { id: 'game', label: 'Game', icon: Gamepad2 },
  { id: 'project', label: 'Projects', icon: FolderOpen }, { id: 'ai', label: 'AI Studio', icon: Brain },
  { id: 'mcp', label: 'MCP · AI', icon: Plug }, { id: 'pipe', label: 'Pipe Script', icon: Terminal }, { id: 'settings', label: 'Settings', icon: SettingsIcon },
  { id: 'help', label: 'Help', icon: Info },
] as const;
type WorkspaceId = typeof WORKSPACES[number]['id'];
const SCULPT_TOOLS = [
  { id: 'draw', label: 'Draw', icon: Brush }, { id: 'clay', label: 'Clay', icon: Layers },
  { id: 'smooth', label: 'Smooth', icon: Waves }, { id: 'crease', label: 'Crease', icon: TriangleAlert },
  { id: 'flatten', label: 'Flatten', icon: Square }, { id: 'inflate', label: 'Inflate', icon: Maximize2 },
  { id: 'pinch', label: 'Pinch', icon: Crosshair }, { id: 'grab', label: 'Grab', icon: Hand },
  { id: 'mask', label: 'Mask', icon: SquareDashed }, { id: 'trim', label: 'Trim', icon: Scan },
];
const MCP_TOOLS_LIST = [
  'get_project — full current project (objects, materials, animation, world)',
  'list_objects — compact object index with transforms',
  'create_project — start a fresh named project on the bridge',
  'add_primitive — cube/sphere/cylinder/cone/torus/plane with color + position',
  'add_light / add_camera — scene lights and cameras',
  'transform_object — set position/rotation/scale by id or name',
  'set_material — color, metallic, roughness, emission, opacity',
  'delete_object / duplicate_object',
  'apply_recipe — chair, table, house, robot, car, rocket, tree, lamp, snowman…',
  'build_from_prompt — text-to-3D procedural build (editable objects)',
  'set_keyframe — insert animation keyframe (frame, object, transform)',
  'export_project — write .blendforge.json / .stl / .obj files on the MCP host',
  'render_snapshot — asks the connected app to render a PNG and returns it',
];
const TUTORIALS: { title: string; body: string[] }[] = [
  { title: 'Navigate the viewport', body: ['One finger drag — orbit. Two fingers — pinch zoom / pan. Tap an object to select it.', 'Use the view buttons (top-right of the viewport) for Front / Top / Right, or Frame to fit the selection. The gizmo (move / rotate / scale arrows) appears on the selected object.', 'On desktop: left-drag orbits, wheel zooms, right-drag pans, and G / R / S switch the gizmo.'] },
  { title: 'Move, rotate, scale', body: ['Select an object, then use the gizmo or the numeric XYZ fields in the Model tab.', 'Turn on the magnet (snap) to jump in 0.25-unit steps — set the step size in Settings.', 'Keys: G = move, R = rotate, S = scale (desktop).'] },
  { title: 'Edit meshes (vertex / edge / face)', body: ['Switch the segmented control (bottom-left of the viewport) to Vertex, Edge or Face.', 'Tap (or drag) vertices to move them, tap a face then Extrude / Inset / Bevel with the sliders.', 'Loop Cut subdivides faces, Bridge joins two faces (mark Face A, tap Face B, Bridge), Merge welds selected vertices.'] },
  { title: 'Sculpt', body: ['Open Sculpt, pick a brush, and drag on the model with one finger. Two fingers still orbit.', 'If the mesh looks faceted, press “Subdivide ×2 for sculpting” first.', 'Mask protects areas from brushes — invert or clear it in the Sculpt tab.'] },
  { title: 'Materials & texture painting', body: ['Pick colours, metalness, roughness, emission — or apply a library preset or a procedural texture (wood, brick, checker…).', 'Box Unwrap gives paintable UVs. Then enable Texture Paint and draw straight onto the model.'] },
  { title: 'Animate', body: ['Animate tab: pose the object (or scrub the playhead), Insert Keyframe. Move to a later frame, pose again, insert again, press Play.', 'One-off motions: Bounce / Spin / Wave / Float generate keyframes for you. Camera objects can be keyframed and piloted.'] },
  { title: 'Rig a character', body: ['Rig tab → Add Humanoid Rig creates a full skeleton. Select your character mesh → Auto-Weights.', 'Rotate bones to pose. Arm/leg planar IK: select a hand or foot bone and use the IK target.', 'Weight Paint blends how much each bone pulls each vertex.'] },
  { title: 'Export for games & printing', body: ['Top-bar export: GLB (Godot / Unity / Unreal / web), glTF, FBX, OBJ, STL + 3MF (3D printing), PNG renders, project JSON.', 'Game tab: generate LODs and collision proxies, decimate for performance, then export a preset.'] },
  { title: 'Connect Claude / AI over MCP', body: ['Run the MCP bridge: cd mcp-server && npm install && npm start (port 8787).', 'In BlendForge open MCP · AI, enable the bridge, and copy the Claude config (Claude Code or Claude Desktop) it shows you.', 'Then ask Claude: “add a blue sports car”, “make a chair and table”, “light it like sunset”, “export the scene as STL” — it operates on editable scene data.'] },
];
function Section({ title, icon: Icon, children }: any) {
  return <section className="section"><h3>{Icon ? <Icon size={15} /> : null}{title}</h3>{children}</section>;
}
function SliderRow({ label, value, min, max, step = 0.01, onChange, fmt }: any) {
  const v = Number(value ?? 0);
  return <div className="sliderrow"><label style={{ margin: 0 }}>{label}</label>
    <input type="range" min={min} max={max} step={step} value={v} onChange={e => onChange(parseFloat(e.target.value))} />
    <span className="val">{fmt ? fmt(v) : (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(step < 0.1 ? 2 : 1))}</span></div>;
}
function Toggle({ label, checked, onChange }: any) {
  return <button type="button" className={checked ? 'active' : ''} onClick={() => onChange(!checked)} style={{ justifyContent: 'space-between' }}><span>{label}</span><span>{checked ? 'ON' : 'OFF'}</span></button>;
}
function Vec3Editor({ label, value, onChange, step = 0.1 }: { label: string; value: Vec3; onChange: (v: Vec3) => void; step?: number }) {
  const axes = ['X', 'Y', 'Z'] as const; const cls = ['axis-x', 'axis-y', 'axis-z'];
  return <div className="vec3"><span className="smalltxt" style={{ fontWeight: 700 }}>{label}</span>
    {axes.map((a, i) => <span key={a} style={{ display: 'flex', alignItems: 'center', gap: 4 }}><span className={`axis ${cls[i]}`}>{a}</span>
      <input type="number" step={step} value={Number(value[i].toFixed(3))} onChange={e => { const nv = [...value] as Vec3; nv[i] = parseFloat(e.target.value) || 0; onChange(nv); }} /></span>)}
  </div>;
}
function worldBakedMesh(o: BFObject, objects: BFObject[]): MeshData {
  let mesh = cloneMesh(o.mesh!);
  const byId = new Map(objects.map(x => [x.id, x]));
  const chain: BFObject[] = []; let cur: BFObject | undefined = o; const guard = new Set<string>();
  while (cur && !guard.has(cur.id)) { guard.add(cur.id); chain.unshift(cur); cur = cur.parentId ? byId.get(cur.parentId) : undefined; }
  for (const c of chain) mesh = meshFromTRS(mesh, c.position, c.rotation, c.scale);
  return mesh;
}
function matrixToTRS(matrix: THREE.Matrix4): { position: Vec3; rotation: Vec3; scale: Vec3 } {
  const position = new THREE.Vector3().setFromMatrixPosition(matrix);
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(matrix);
  const euler = new THREE.Euler().setFromQuaternion(quaternion, 'XYZ');
  const scale = new THREE.Vector3().setFromMatrixScale(matrix);
  return { position: [position.x, position.y, position.z], rotation: [THREE.MathUtils.radToDeg(euler.x), THREE.MathUtils.radToDeg(euler.y), THREE.MathUtils.radToDeg(euler.z)], scale: [scale.x, scale.y, scale.z] };
}
function descendantsOf(objects: BFObject[], id: string): string[] {
  const out: string[] = [id]; let grew = true;
  while (grew) { grew = false; for (const o of objects) if (o.parentId && out.includes(o.parentId) && !out.includes(o.id)) { out.push(o.id); grew = true; } }
  return out;
}

export default function App() {
  const recoveredRef = useRef(false);
  const [settings, setSettings] = useState<Settings>(() => loadLS('blendforge.settings.v1', DEFAULT_SETTINGS));
  const [project, setProjectState] = useState<BFProject>(() => {
    const auto = loadLS<any>('blendforge.autosave.v1', null);
    if (auto?.project?.objects) { recoveredRef.current = true; return auto.project as BFProject; }
    return demoProject();
  });
  const projectRef = useRef(project);
  const setProject = (p: BFProject) => { projectRef.current = p; setProjectState(p); };
  const [workspace, setWorkspace] = useState<WorkspaceId>('model');
  const [panelOpen, setPanelOpen] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null); selectedIdRef.current = selectedId;
  const [mode, setMode] = useState('object');
  const [transformMode, setTransformMode] = useState<'translate' | 'rotate' | 'scale'>('translate');
  const [editSelection, setEditSelection] = useState<EditSelection>({ vertices: [], face: null, edge: null });
  const [sculptTool, setSculptTool] = useState('clay');
  const [activeBoneId, setActiveBoneId] = useState<string | null>(null);
  const [weightValue, setWeightValue] = useState(1);
  const [paintColor, setPaintColor] = useState('#f97316');
  const [paintSize, setPaintSize] = useState(0.035);
  const [paintOpacity, setPaintOpacity] = useState(1);
  const [pilotCameraId, setPilotCameraId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [physicsPlaying, setPhysicsPlaying] = useState(false);
  const [physicsResetNonce, setPhysicsResetNonce] = useState(0);
  const [trails, setTrails] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const toastTimer = useRef<any>(null);
  const [stats, setStats] = useState({ fps: 0, tris: 0 });
  const apiRef = useRef<ViewportApi | null>(null);
  const histRef = useRef<{ undo: string[]; redo: string[] }>({ undo: [], redo: [] });
  const [, setHistTick] = useState(0);
  const lastHistRef = useRef(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [sketchOpen, setSketchOpen] = useState(false);
  const [extrudeAmt, setExtrudeAmt] = useState(0.35);
  const [insetAmt, setInsetAmt] = useState(0.18);
  const [bevelAmt, setBevelAmt] = useState(0.12);
  const [bridgeA, setBridgeA] = useState<number | null>(null);
  const [outlinerQuery, setOutlinerQuery] = useState('');
  const [mmPerUnit, setMmPerUnit] = useState(50);
  const mmPerUnitRef = useRef(50); mmPerUnitRef.current = mmPerUnit;
  const [decimateTarget, setDecimateTarget] = useState(50);
  const [triBudget, setTriBudget] = useState(100000);
  const [gameScale, setGameScale] = useState(1);
  const [shatterDiv, setShatterDiv] = useState(3);
  const [scatterCounts, setScatterCounts] = useState({ trees: 6, rocks: 4, grass: 10, buildings: 0 });
  const [aiPrompt, setAiPrompt] = useState('a cozy robot');
  const [aiStyle, setAiStyle] = useState<'lowpoly' | 'smooth' | 'blocky'>('lowpoly');
  const [scenePrompt, setScenePrompt] = useState('forest cabin at sunset with trees');
  const [matPrompt, setMatPrompt] = useState('polished gold');
  const [img3dRes, setImg3dRes] = useState(36);
  const [img3dDepth, setImg3dDepth] = useState(1.2);
  const [chatMsgs, setChatMsgs] = useState<{ role: string; text: string }[]>([{ role: 'ai', text: 'Hi! I can act on the scene directly. Try “add a red cube”, “make a house”, “rotate 45”, “add a tree”, or ask “how do I extrude?”. With an AI endpoint set in Settings I can also chat with a cloud model.' }]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [renderQueue, setRenderQueue] = useState<{ id: string; name: string; url: string; date: string }[]>([]);
  const [passes, setPasses] = useState<{ depth?: string; normal?: string; wire?: string }>({});
  const [grade, setGrade] = useState({ saturation: 100, contrast: 100, hue: 0, brightness: 100 });
  const [vfx, setVfx] = useState({ glow: false, vignette: false, grain: false, flare: false, glitch: false, scanlines: false, letterbox: false, chroma: false });
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<any>(null);
  const [layers, setLayers] = useState<Record<string, { id: string; name: string; mesh: MeshData; mask?: number[] }[]>>({});
  const [mcpLog, setMcpLog] = useState<{ time: string; text: string }[]>([]);
  const [mcpStatus, setMcpStatus] = useState('Not tested yet');
  const [mcpConnected, setMcpConnected] = useState(false);
  const [lastSync, setLastSync] = useState('');
  const [libQuery, setLibQuery] = useState('');
  const [library, setLibrary] = useState<any[]>(() => loadLS('blendforge.library.v1', []));
  const [versions, setVersions] = useState<any[]>(() => loadLS('blendforge.versions.v1', []));
  const [confirmArm, setConfirmArm] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState<string | null>('Navigate the viewport');
  const [annotationText, setAnnotationText] = useState('');
  const [ikTarget, setIkTarget] = useState<Vec3>([0.8, 1.6, 0.3]);
  const [expression, setExpression] = useState<{ smile: number; surprise: number }>({ smile: 0, surprise: 0 });
  const [cloudArm, setCloudArm] = useState(false);
  const importPurposeRef = useRef<string>('imageplane');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sketchCanvasRef = useRef<HTMLCanvasElement>(null);
  const sketchDrawRef = useRef<any>(null);
  const [sketchColor, setSketchColor] = useState('#111827');
  const [sketchSize, setSketchSize] = useState(5);
  const [sketchEraser, setSketchEraser] = useState(false);
  const [motionPaths, setMotionPaths] = useState(false);
  const [keyInterp, setKeyInterp] = useState<'linear' | 'smooth' | 'step'>('linear');
  const [clipName, setClipName] = useState('Clip 1');
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [textContent, setTextContent] = useState('BlendForge');
  const [textSize, setTextSize] = useState(0.6);
  const [textDepth, setTextDepth] = useState(0.12);
  const [boolOp, setBoolOp] = useState<'union' | 'difference' | 'intersect'>('difference');
  const [boolTargetId, setBoolTargetId] = useState<string>('');
  const [boolRes, setBoolRes] = useState(40);
  const [spinAngle, setSpinAngle] = useState(180);
  const [spinSteps, setSpinSteps] = useState(8);
  const [importOpen, setImportOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [tosOpen, setTosOpen] = useState(() => !(settings.tosAccepted && settings.tosVersion === TOS_VERSION));
  const [tosDeclined, setTosDeclined] = useState(false);
  const [pipeText, setPipeText] = useState(PIPE_SAMPLES['Flange plate']);
  const [pipeLog, setPipeLog] = useState<string[]>([]);
  const pipeFileRef = useRef<HTMLInputElement>(null);

  const selected: BFObject | undefined = project.objects.find(o => o.id === selectedId);
  const selectedRef = useRef(selected); selectedRef.current = selected;
  const settingsRef = useRef(settings); settingsRef.current = settings;
  const editSelectionRef = useRef(editSelection); editSelectionRef.current = editSelection;
  const tLabel = (id: string, fallback: string) => I18N[settings.language ?? 'en']?.[id] ?? fallback;

  const toast = (msg: string) => { setToastMsg(msg); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToastMsg(''), 3600); };
  const bumpHist = () => setHistTick(x => x + 1);
  function pushHistory(prevJson: string, force = false) {
    const now = Date.now();
    if (!force && now - lastHistRef.current < 700) return;
    lastHistRef.current = now;
    histRef.current.undo.push(prevJson);
    const undoLimit = Math.max(10, settingsRef.current.undoLimit || 40);
    while (histRef.current.undo.length > undoLimit) histRef.current.undo.shift();
    histRef.current.redo = [];
    bumpHist();
  }
  function updateProject(updater: (p: BFProject) => BFProject, hist: 'auto' | 'force' | 'none' = 'auto') {
    const prev = projectRef.current;
    const next = updater(clone(prev));
    if (hist !== 'none') pushHistory(JSON.stringify(prev), hist === 'force');
    setProject(next);
    return next;
  }
  const undo = () => {
    const prevJson = histRef.current.undo.pop(); if (!prevJson) return;
    histRef.current.redo.push(JSON.stringify(projectRef.current));
    const p = JSON.parse(prevJson) as BFProject; setProject(p); bumpHist();
    if (selectedIdRef.current && !p.objects.some(o => o.id === selectedIdRef.current)) setSelectedId(null);
    toast('Undone');
  };
  const redo = () => {
    const nextJson = histRef.current.redo.pop(); if (!nextJson) return;
    histRef.current.undo.push(JSON.stringify(projectRef.current));
    setProject(JSON.parse(nextJson)); bumpHist(); toast('Redone');
  };
  const selectObject = (id: string | null) => {
    const exists = id ? projectRef.current.objects.some(o => o.id === id) : true;
    setSelectedId(exists ? id : null);
    if (id) { const o = projectRef.current.objects.find(x => x.id === id); if (o?.kind === 'bone') setActiveBoneId(id); }
  };
  const updateObject = (id: string, patch: Partial<BFObject>, hist: 'auto' | 'force' | 'none' = 'auto') => {
    updateProject(p => { p.objects = p.objects.map(o => o.id === id ? { ...o, ...clone(patch) } : o); return p; }, hist);
  };
  const updateWorld = (patch: Partial<BFProject['world']>, hist: 'auto' | 'force' | 'none' = 'none') => {
    updateProject(p => { p.world = { ...p.world, ...patch }; return p; }, hist);
  };
  const deleteObjects = (ids: string[]) => {
    const all = new Set<string>();
    ids.forEach(id => descendantsOf(projectRef.current.objects, id).forEach(x => all.add(x)));
    updateProject(p => {
      p.objects = p.objects.filter(o => !all.has(o.id));
      p.objects.forEach(o => { if (o.parentId && all.has(o.parentId)) o.parentId = undefined; if (o.skin) { Object.keys(o.skin.weights).forEach(k => { if (all.has(k)) delete o.skin!.weights[k]; }); Object.keys(o.skin.bindInverse).forEach(k => { if (all.has(k)) delete o.skin!.bindInverse[k]; }); } });
      p.keyframes = p.keyframes.filter(k => !all.has(k.objectId));
      return p;
    }, 'force');
    if (selectedId && all.has(selectedId)) setSelectedId(null);
  };
  const duplicateSubtree = (id: string) => {
    const objs = projectRef.current.objects;
    const ids = descendantsOf(objs, id);
    const idMap = new Map<string, string>();
    ids.forEach(x => idMap.set(x, uid('o')));
    const copies = objs.filter(o => ids.includes(o.id)).map(o => {
      const c = clone(o); c.id = idMap.get(o.id)!; c.name = o.name + ' copy';
      c.parentId = o.parentId && idMap.has(o.parentId) ? idMap.get(o.parentId) : o.parentId;
      // Offset the duplicated root even when it has an external parent;
      // otherwise a duplicated child appears exactly on top of the original.
      if (o.id === id) c.position = [o.position[0] + 0.35, o.position[1], o.position[2] + 0.35];
      if (c.skin) { const w: any = {}; Object.keys(c.skin.weights).forEach(k => { w[idMap.get(k) ?? k] = c.skin!.weights[k]; }); c.skin.weights = w; const b: any = {}; Object.keys(c.skin.bindInverse).forEach(k => { b[idMap.get(k) ?? k] = c.skin.bindInverse[k]; }); c.skin.bindInverse = b; }
      return c;
    });
    // root copies offset only when original had no parent
    updateProject(p => { p.objects = [...p.objects, ...copies]; return p; }, 'force');
    const rootCopy = copies.find(c => c.id === idMap.get(id));
    if (rootCopy) selectObject(rootCopy.id);
    toast('Duplicated “' + objs.find(o => o.id === id)?.name + '”');
    return copies;
  };
  const addObjects = (objs: BFObject[], selectFirst = true) => {
    updateProject(p => { p.objects = [...p.objects, ...clone(objs)]; return p; }, 'force');
    if (selectFirst && objs[0]) setTimeout(() => selectObject(objs[0].id), 0);
  };
  const setParentKeepWorld = (childId: string, parentId: string | undefined) => {
    const objs = projectRef.current.objects;
    const child = objs.find(o => o.id === childId); if (!child) return;
    if (parentId && descendantsOf(objs, parentId).includes(childId)) { toast('Cannot parent an object to its own descendant.'); return; }
    const childWorld = worldMatrixOf(objs, childId);
    let local = childWorld.clone();
    if (parentId) {
      const parentWorld = worldMatrixOf(objs, parentId);
      local = parentWorld.clone().invert().multiply(childWorld);
    }
    const pos = new THREE.Vector3().setFromMatrixPosition(local);
    const quat = new THREE.Quaternion().setFromRotationMatrix(local);
    const scl = new THREE.Vector3().setFromMatrixScale(local);
    const eul = new THREE.Euler().setFromQuaternion(quat, 'XYZ');
    updateObject(childId, { parentId, position: [pos.x, pos.y, pos.z], rotation: [THREE.MathUtils.radToDeg(eul.x), THREE.MathUtils.radToDeg(eul.y), THREE.MathUtils.radToDeg(eul.z)], scale: [scl.x, scl.y, scl.z] }, 'force');
    toast(parentId ? 'Parented (world position kept)' : 'Unparented (world position kept)');
  };
  const applyMeshOp = (id: string, fn: (m: MeshData) => MeshData, msg?: string) => {
    const o = projectRef.current.objects.find(x => x.id === id);
    if (!o?.mesh) return;
    const next = fn(cloneMesh(o.mesh));
    const mask = o.mask && o.mask.length === next.vertices.length ? o.mask : undefined;
    updateProject(p => { p.objects = p.objects.map(x => x.id === id ? { ...x, mesh: next, mask } : x); return p; }, 'force');
    if (msg) toast(msg);
  };
  // settings persistence
  useEffect(() => { saveLS('blendforge.settings.v1', settings); }, [settings]);
  const updateSettings = (patch: Partial<Settings>) => setSettings(s => ({ ...s, ...patch }));
  // autosave
  useEffect(() => {
    if (recoveredRef.current) { recoveredRef.current = false; setTimeout(() => toast('Recovered your autosaved project (crash recovery).'), 600); }
    if (!settings.autosave) return;
    const iv = setInterval(() => { saveLS('blendforge.autosave.v1', { project: projectRef.current, at: Date.now() }); }, Math.max(5, settings.autosaveSeconds) * 1000);
    const onUnload = () => saveLS('blendforge.autosave.v1', { project: projectRef.current, at: Date.now() });
    window.addEventListener('beforeunload', onUnload);
    return () => { clearInterval(iv); window.removeEventListener('beforeunload', onUnload); };
  }, [settings.autosave, settings.autosaveSeconds]);
  // playback
  useEffect(() => {
    if (!playing) return;
    const iv = setInterval(() => {
      const p = projectRef.current;
      let f = p.currentFrame + 1;
      if (f > p.durationFrames) { if (p.loop) f = 1; else { setPlaying(false); f = p.durationFrames; } }
      setProject({ ...p, currentFrame: f });
    }, 1000 / Math.max(1, projectRef.current.fps));
    return () => clearInterval(iv);
  }, [playing]);
  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(true); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') || ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')) { e.preventDefault(); redo(); return; }
      if (typing || paletteOpen) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { if (selectedIdRef.current) { deleteObjects([selectedIdRef.current]); toast('Deleted selected object'); } }
      else if (e.key === 'g' || e.key === 'G') setTransformMode('translate');
      else if (e.key === 'r' || e.key === 'R') setTransformMode('rotate');
      else if (e.key === 's' || e.key === 'S') setTransformMode('scale');
      else if (e.key === '1') setMode('object');
      else if (e.key === '2') setMode('vertex');
      else if (e.key === '3') setMode('edge');
      else if (e.key === '4') setMode('face');
      else if (e.key === ' ') { e.preventDefault(); setPlaying(p => !p); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paletteOpen]);
  // MCP polling
  useEffect(() => {
    if (!settings.mcpEnabled || settings.localOnly) { setMcpConnected(false); return; }
    let alive = true;
    const tick = async () => {
      try {
        const base = settings.mcpUrl.replace(/\/$/, '');
        const headers: Record<string, string> = { ...(settings.mcpToken ? { 'X-BlendForge-Token': settings.mcpToken } : {}) };
        const res = await fetch(`${base}/bridge/commands`, { headers });
        if (!alive) return;
        if (!res.ok) throw new Error('bridge ' + res.status);
        const data = await res.json();
        setMcpConnected(true);
        const now = new Date(); setLastSync(now.toLocaleTimeString());
        const cmds: any[] = data.commands ?? [];
        for (const cmd of cmds) {
          try { executeMcpCommand(cmd); logMcp(`${cmd.type ?? cmd.tool ?? 'command'} executed`); }
          catch (err: any) { logMcp('failed: ' + (err?.message ?? err)); }
        }
        if (cmds.length) {
          const after = projectRef.current;
          await fetch(`${base}/bridge/state`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ project: after, at: Date.now() }) }).catch(() => {});
        }
      } catch { if (alive) setMcpConnected(false); }
    };
    tick();
    const iv = setInterval(tick, 1500);
    return () => { alive = false; clearInterval(iv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.mcpEnabled, settings.mcpUrl, settings.mcpToken]);
  const logMcp = (text: string) => setMcpLog(l => [{ time: new Date().toLocaleTimeString(), text }, ...l].slice(0, 30));
  function executeMcpCommand(cmd: any) {
    const type = cmd.type ?? cmd.tool ?? '';
    const a = cmd.args ?? cmd.arguments ?? cmd;
    const byName = (name?: string) => name ? projectRef.current.objects.find(o => o.name === name) : undefined;
    const byIdOrName = (v?: string) => projectRef.current.objects.find(o => o.id === v) ?? byName(v);
    switch (type) {
      case 'add_primitive': case 'addPrimitive': {
        const kind = a.kind ?? a.primitive ?? 'cube';
        const mesh = primitiveMesh(kind === 'box' ? 'cube' : kind);
        const obj = makeObject({ name: a.name ?? kind, kind: 'mesh', mesh, position: a.position ?? [0, 0.6, 0], material: { ...defaultMaterial(a.color ?? '#f97316'), metallic: a.metallic ?? 0.1, roughness: a.roughness ?? 0.5 } });
        addObjects([obj]); break;
      }
      case 'add_object': if (a.object) addObjects([a.object as BFObject]); break;
      case 'add_objects': if (Array.isArray(a.objects)) addObjects(a.objects); break;
      case 'transform_object': {
        const o = byIdOrName(a.id ?? a.objectId ?? a.name) ?? selectedRef.current; if (!o) break;
        updateObject(o.id, { position: a.position ?? o.position, rotation: a.rotation ?? o.rotation, scale: a.scale ?? o.scale }, 'force'); break;
      }
      case 'set_material': {
        const o = byIdOrName(a.id ?? a.objectId ?? a.name) ?? selectedRef.current; if (!o) break;
        updateObject(o.id, { material: { ...o.material, color: a.color ?? o.material.color, metallic: a.metallic ?? o.material.metallic, roughness: a.roughness ?? o.material.roughness, emission: a.emission ?? o.material.emission, emissionIntensity: a.emissionIntensity ?? o.material.emissionIntensity, opacity: a.opacity ?? o.material.opacity } }, 'force'); break;
      }
      case 'delete_object': { const o = byIdOrName(a.id ?? a.objectId ?? a.name); if (o) deleteObjects([o.id]); break; }
      case 'duplicate_object': { const o = byIdOrName(a.id ?? a.objectId ?? a.name) ?? selectedRef.current; if (o) duplicateSubtree(o.id); break; }
      case 'add_light': {
        const l = defaultSun(a.position ?? [5, 8, 4]); l.name = a.name ?? 'Sun';
        if (a.type) l.light = { ...l.light!, type: a.type, color: a.color ?? l.light!.color, intensity: a.intensity ?? l.light!.intensity };
        addObjects([l]); break;
      }
      case 'add_camera': { const c = defaultCamera(a.position ?? [6, 4, 8]); c.name = a.name ?? 'Camera'; if (a.rotation) c.rotation = a.rotation; addObjects([c]); break; }
      case 'apply_recipe': {
        const recipe = (a.recipe ?? a.name ?? '').toString().toLowerCase();
        const builder = ASSET_BUILDERS[Object.keys(ASSET_BUILDERS).find(k => k.toLowerCase() === recipe) ?? ''];
        if (builder) addObjects(builder(a.position ?? [0, 0, 0]));
        else { const r = buildFromPrompt(recipe); addObjects(r.objects); }
        break;
      }
      case 'build_from_prompt': { const r = buildFromPrompt(a.prompt ?? 'easter egg'); addObjects(r.objects); break; }
      case 'set_keyframe': {
        const o = byIdOrName(a.id ?? a.objectId ?? a.name) ?? selectedRef.current; if (!o) break;
        const kf = { id: uid('k'), frame: a.frame ?? projectRef.current.currentFrame, objectId: o.id, position: a.position ?? o.position, rotation: a.rotation ?? o.rotation, scale: a.scale ?? o.scale, channels: a.channels ?? ['location', 'rotation', 'scale'], interp: a.interp ?? 'linear' };
        updateProject(p => { p.keyframes = [...p.keyframes.filter(k => !(k.objectId === kf.objectId && k.frame === kf.frame)), kf]; return p; }, 'force');
        break;
      }
      case 'clear_scene': updateProject(p => { p.objects = []; p.keyframes = []; return p; }, 'force'); setSelectedId(null); break;
      case 'set_project': if (a.project?.objects) { setProject(a.project); setSelectedId(null); } break;
      case 'render_snapshot': {
        setTimeout(async () => {
          const url = apiRef.current?.snapshot('beauty', pilotCameraId ?? undefined) ?? null;
          if (!url) return;
          try {
            const base = settings.mcpUrl.replace(/\/$/, '');
            await fetch(`${base}/bridge/render`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(settings.mcpToken ? { 'X-BlendForge-Token': settings.mcpToken } : {}) }, body: JSON.stringify({ image: url, at: Date.now() }) });
          } catch { /* bridge offline */ }
        }, 60);
        break;
      }
      default: logMcp('unknown command ' + type);
    }
  }
  const mcpPush = async () => {
    try {
      const base = settings.mcpUrl.replace(/\/$/, '');
      const res = await fetch(`${base}/bridge/state`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(settings.mcpToken ? { 'X-BlendForge-Token': settings.mcpToken } : {}) }, body: JSON.stringify({ project: projectRef.current, at: Date.now() }) });
      if (!res.ok) throw new Error(await res.text());
      setMcpConnected(true); setLastSync(new Date().toLocaleTimeString()); toast('Project pushed to MCP bridge');
    } catch (e: any) { toast('MCP push failed: ' + (e?.message ?? e)); setMcpConnected(false); }
  };
  const mcpPull = async () => {
    try {
      const base = settings.mcpUrl.replace(/\/$/, '');
      const res = await fetch(`${base}/bridge/state`, { headers: { ...(settings.mcpToken ? { 'X-BlendForge-Token': settings.mcpToken } : {}) } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (data.project?.objects) { updateProject(() => data.project, 'force'); setMcpConnected(true); toast('Pulled project from MCP bridge'); }
      else toast('Bridge has no project yet — push one first, or let Claude create it.');
    } catch (e: any) { toast('MCP pull failed: ' + (e?.message ?? e)); }
  };
  const mcpTest = async () => {
    setMcpStatus('Testing…');
    try {
      const base = settings.mcpUrl.replace(/\/$/, '');
      const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(4000) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error('HTTP ' + res.status);
      setMcpStatus(`Connected — ${data.service ?? 'BlendForge MCP'} v${data.version ?? '?'} · ${data.pendingCommands ?? 0} command(s) queued`);
      setMcpConnected(true);
    } catch (e: any) { setMcpStatus('Not reachable at ' + settings.mcpUrl + ' — start the bridge with: cd mcp-server && npm install && npm start'); setMcpConnected(false); }
  };
  // ---------- derived ----------
  const selStats = useMemo(() => selected?.mesh ? meshStats(applyDisplayForStats(selected)) : null, [selected, project]);
  function applyDisplayForStats(o: BFObject) {
    try { return applyModifiersForDisplay(o.mesh!, o.modifiers); } catch { return o.mesh!; }
  }
  const totalTris = useMemo(() => project.objects.reduce((s, o) => s + (o.mesh ? meshStats(o.mesh).tris : 0), 0), [project]);
  const storageInfo = useMemo(() => {
    let bytes = 0; const keys = Object.keys(localStorage);
    keys.forEach(k => { if (k.startsWith('blendforge')) bytes += (localStorage.getItem(k)?.length ?? 0) * 2; });
    return { keys: keys.filter(k => k.startsWith('blendforge')).length, kb: Math.round(bytes / 1024) };
  }, [project, settings, library, versions]);
  // ---------- viewport callbacks ----------
  const onViewportTransform = (id: string, t: { position: Vec3; rotation: Vec3; scale: Vec3 }) => {
    updateProject(p => { p.objects = p.objects.map(o => o.id === id ? { ...o, ...t } : o); return p; }, 'force');
  };
  const onMeshCommit = (id: string, mesh: MeshData, mask?: number[]) => {
    updateProject(p => { p.objects = p.objects.map(o => o.id === id ? { ...o, mesh: clone(mesh), mask: mask ?? o.mask } : o); return p; }, 'force');
  };
  const onPaintTexture = (id: string, dataUrl: string) => {
    updateProject(p => {
      p.objects = p.objects.map(o => o.id === id ? { ...o, material: { ...o.material, textureKind: 'custom' as const, textureDataUrl: dataUrl } } : o);
      return p;
    }, 'force');
    toast('Texture paint saved to material');
  };
  const onWeightCommit = (id: string, boneId: string, weights: number[]) => {
    updateProject(p => {
      p.objects = p.objects.map(o => {
        if (o.id !== id || !o.skin) return o;
        return { ...o, skin: { ...o.skin, weights: { ...o.skin.weights, [boneId]: weights } } };
      });
      return p;
    }, 'force');
  };
  // ---------- actions ----------
  const addPrimitive = (kind: string, color?: string) => {
    const mesh = primitiveMesh(kind);
    const label = PRIMITIVES.find(x => x.kind === kind)?.label ?? kind;
    const obj = makeObject({
      name: label.replace(/\s*\d×$/, ''), kind: 'mesh', mesh,
      position: [0, kind === 'plane' ? 0 : 0.6, 0],
      material: { ...defaultMaterial(color ?? ['#f97316', '#38bdf8', '#a78bfa', '#34d399', '#f472b6'][Math.floor(Math.random() * 5)]), roughness: 0.45, metallic: 0.15 },
      smoothShading: kind === 'sphere' || kind === 'torus' || kind === 'knot',
    });
    if (kind === 'plane') obj.material.textureKind = 'checker';
    addObjects([obj]);
    setMode('object');
  };
  const insertKeyframe = (channels: string[], interp?: 'linear' | 'smooth' | 'step') => {
    const o = selectedRef.current; if (!o) { toast('Select an object first'); return; }
    const disp = apiRef.current?.getTransforms()?.[o.id];
    const t = disp ?? { position: o.position, rotation: o.rotation, scale: o.scale };
    const frame = projectRef.current.currentFrame;
    updateProject(p => {
      const kept = p.keyframes.filter(k => !(k.objectId === o.id && k.frame === frame && k.channels.some(c => channels.includes(c))));
      p.keyframes = [...kept, { id: uid('k'), frame, objectId: o.id, position: [...t.position] as Vec3, rotation: [...t.rotation] as Vec3, scale: [...t.scale] as Vec3, channels, interp: interp ?? keyInterp }];
      return p;
    }, 'force');
    toast(`Keyframe @ frame ${frame}: ${channels.join(', ')}`);
  };
  const addKeys = (keys: BFProject['keyframes']) => {
    updateProject(p => {
      const map = new Map<string, any>();
      p.keyframes.forEach(k => map.set(k.objectId + '@' + k.frame, k));
      keys.forEach(k => map.set(k.objectId + '@' + k.frame, k));
      p.keyframes = [...map.values()];
      if (p.durationFrames < 96) p.durationFrames = 96;
      return p;
    }, 'force');
  };
  const motionPreset = (kind: string) => {
    const p = projectRef.current;
    const targets = selected?.kind === 'mesh' ? [selected] : p.objects.filter(o => o.kind === 'mesh' && o.name !== 'Ground' && !o.isTerrain && !o.isWater);
    if (!targets.length) { toast('Add a mesh first'); return; }
    const dur = Math.max(8, p.durationFrames);
    const dense = ['orbit', 'pulse', 'shake', 'wobble', 'sway'].includes(kind);
    const samples = dense ? 13 : 5;
    const keys: BFProject['keyframes'] = [];
    targets.forEach((o, idx) => {
      const base = o.position;
      const radius = Math.max(1.6, Math.hypot(base[0], base[2]) || 2.5);
      const a0 = Math.atan2(base[2], base[0]);
      const jump = kind === 'wave' ? 0.9 : kind === 'bounce' ? 1.6 : 0.55;
      for (let si = 0; si < samples; si++) {
        const t = si / (samples - 1);
        let frame = Math.round(1 + t * (dur - 1));
        if (kind === 'wave') frame = Math.min(dur, Math.max(1, frame + (idx % 4) * 3));
        const pos: Vec3 = [base[0], base[1], base[2]];
        const rot: Vec3 = [...o.rotation] as Vec3;
        const scl: Vec3 = [...o.scale] as Vec3;
        let channels = ['location'];
        switch (kind) {
          case 'spin': channels = ['rotation']; rot[1] = o.rotation[1] + t * 360; break;
          case 'bounce': pos[1] = base[1] + (si % 2 === 0 ? 0 : jump); break;
          case 'wave': pos[1] = base[1] + Math.sin(t * Math.PI * 4) * 0.45; break;
          case 'float': pos[1] = base[1] + Math.sin(t * Math.PI * 2) * 0.35; break;
          case 'orbit': { const a = a0 + t * Math.PI * 2; pos[0] = Math.cos(a) * radius; pos[2] = Math.sin(a) * radius; pos[1] = base[1] + Math.sin(t * Math.PI * 2) * 0.3; channels = ['location', 'rotation']; rot[1] = o.rotation[1] + t * 360; break; }
          case 'pulse': { const k = 1 + Math.sin(t * Math.PI * 4) * 0.22; scl[0] = o.scale[0] * k; scl[1] = o.scale[1] * k; scl[2] = o.scale[2] * k; channels = ['scale']; break; }
          case 'shake': pos[0] += Math.sin(si * 12.9898) * 0.12; pos[1] += Math.sin(si * 78.233) * 0.09; pos[2] += Math.cos(si * 37.719) * 0.12; break;
          case 'rise': pos[1] = base[1] - 1.4 + t * 2.8; break;
          case 'dive': pos[1] = base[1] + Math.sin(t * Math.PI) * 1.5 - t * 0.4; rot[0] = o.rotation[0] + Math.sin(t * Math.PI) * 24; channels = ['location', 'rotation']; break;
          case 'sway': channels = ['rotation']; rot[2] = o.rotation[2] + Math.sin(t * Math.PI * 4) * 16; break;
          case 'wobble': channels = ['rotation', 'scale']; rot[0] = o.rotation[0] + Math.sin(t * Math.PI * 4) * 10; rot[2] = o.rotation[2] + Math.cos(t * Math.PI * 4) * 10; scl[0] = o.scale[0] * (1 + Math.sin(t * Math.PI * 4) * 0.06); scl[2] = o.scale[2] * (1 + Math.cos(t * Math.PI * 4) * 0.06); break;
          case 'drift': pos[0] = base[0] + t * 4; break;
          default: pos[1] = base[1] + Math.abs(Math.sin(t * Math.PI * 2)) * jump * 0.5;
        }
        keys.push({ id: uid('k'), frame, objectId: o.id, position: pos, rotation: rot, scale: scl, channels, interp: 'smooth' });
      }
    });
    addKeys(keys);
    toast(kind[0].toUpperCase() + kind.slice(1) + ' animation generated for ' + targets.length + ' object(s) — press Play');
  };
  const downloadViewportPng = () => {
    const url = apiRef.current?.snapshot('beauty', pilotCameraId ?? undefined) ?? null;
    if (!url) { toast('Viewport snapshot unavailable right now'); return; }
    const a = document.createElement('a');
    a.href = url;
    a.download = (project.name || 'blendforge') + '-viewport.png';
    a.click();
    toast('Viewport PNG downloaded');
  };
  const snapshotThumb = (): string | undefined => {
    try {
      const url = apiRef.current?.snapshot('beauty', pilotCameraId ?? undefined); if (!url) return undefined;
      const img = new Image(); // can't await in sync context; use canvas from data AFTER load is async — return url directly (full-res may be large but capped by canvas size)
      void img;
      return url;
    } catch { return undefined; }
  };
  const saveToLibrary = () => {
    const thumb = snapshotThumb();
    const entry = { id: uid('pr'), name: project.name, date: new Date().toISOString(), folder: project.folder || 'Personal', tags: project.tags || '', project: clone(projectRef.current), thumb };
    const next = [entry, ...library].slice(0, 24);
    setLibrary(next); saveLS('blendforge.library.v1', next);
    toast('Saved “' + project.name + '” to project browser');
  };
  const saveVersion = () => {
    const entry = { id: uid('v'), name: project.name + ' — ' + new Date().toLocaleString(), date: new Date().toISOString(), project: clone(projectRef.current), thumb: snapshotThumb() };
    const next = [entry, ...versions].slice(0, 12);
    setVersions(next); saveLS('blendforge.versions.v1', next);
    toast('Version snapshot saved (restore from Projects tab)');
  };
  const loadProject = (p: BFProject, label: string) => {
    updateProject(() => clone(p), 'force');
    setSelectedId(null); setEditSelection({ vertices: [], face: null, edge: null }); setMode('object');
    toast('Loaded ' + label);
  };
  const doExport = async (format: string) => {
    setExportOpen(false);
    const name = slug(project.name);
    try {
      if (format === 'png') { const url = apiRef.current?.snapshot('beauty', pilotCameraId ?? undefined); if (url) { const a = document.createElement('a'); a.href = url; a.download = name + '.png'; a.click(); } return; }
      if (format === 'json') { downloadText(JSON.stringify(project, null, 2), name + '.blendforge.json', 'application/json'); return; }
      if (format === 'glb') { const b = await exportGLB(project, true, gameScale); downloadBlob(b, name + (gameScale !== 1 ? '-unreal-cm' : '') + '.glb'); toast('GLB exported — opens in Godot, Unity, Unreal and the web'); return; }
      if (format === 'gltf') { const b = await exportGLB(project, false, gameScale); downloadBlob(b, name + '.gltf'); return; }
      if (format === 'fbx') { const b = await exportFBX(project); downloadBlob(b, name + '.fbx'); toast('FBX exported (ASCII)'); return; }
      if (format === 'stl') { downloadBlob(exportSTL(project.objects, name), name + '.stl'); return; }
      if (format === 'obj') { downloadText(exportOBJ(project.objects, name), name + '.obj'); return; }
      if (format === '3mf') { downloadBlob(await export3MF(project.objects, name), name + '.3mf'); toast('3MF exported for slicers (Bambu / Prusa / Cura)'); return; }
      if (format === 'enginezip') { const b = await exportEngineZip(project); downloadBlob(b, name + '-engine-pack.zip'); toast('Engine pack downloaded: Web viewer + Unity + Unreal + Godot + Roblox'); return; }
      if (format === 'roblox-lua') { const r = buildRobloxExport(project); downloadText(r.lua, name + '-roblox.lua', 'text/plain'); toast('Roblox Lua saved (' + r.runs + ' parts) — paste in Studio Command Bar'); return; }
      if (format === 'roblox-rbxmx') { const r = buildRobloxExport(project); downloadText(r.rbxmx, name + '-roblox.rbxmx', 'text/plain'); toast('Roblox model XML saved — drag into Studio'); return; }
    } catch (e: any) { toast('Export failed: ' + (e?.message ?? e)); }
  };
  const renderStill = () => {
    const url = apiRef.current?.snapshot('beauty', pilotCameraId ?? (selected?.kind === 'camera' ? selected.id : undefined));
    if (!url) { toast('Viewport not ready yet'); return; }
    const a = document.createElement('a'); a.href = url; a.download = slug(project.name) + '-render.png'; a.click();
    toast('Render saved as PNG');
  };
  const recordVideo = (seconds: number) => {
    const canvas = apiRef.current?.getCanvas() as HTMLCanvasElement | undefined;
    if (!canvas || typeof (canvas as any).captureStream !== 'function') { toast('Video recording is not supported in this browser'); return; }
    try {
      const stream = (canvas as any).captureStream(30);
      const mime = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find(m => (window as any).MediaRecorder?.isTypeSupported?.(m)) ?? '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        setRecording(false);
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        downloadBlob(new Blob(chunks, { type: mime || 'video/webm' }), slug(project.name) + '-animation.' + ext);
        toast('Video saved');
      };
      recorderRef.current = rec; rec.start(200); setRecording(true);
      toast('Recording viewport…');
      if (seconds > 0) { setPlaying(true); setTimeout(() => { try { rec.stop(); } catch {} setPlaying(false); }, seconds * 1000 + 250); }
    } catch (e: any) { toast('Recording failed: ' + (e?.message ?? e)); }
  };
  const stopRecording = () => { try { recorderRef.current?.stop(); } catch {} setPlaying(false); };
  // import handling
  const openImport = (purpose: string) => { importPurposeRef.current = purpose; fileInputRef.current?.click(); };
  const onFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    await handleImportFile(file, importPurposeRef.current);
  };
  const purposeByExt = (file: File): string => {
    const ext = (file.name.split('.').pop() ?? '').toLowerCase();
    if (ext === 'obj') return 'obj';
    if (ext === 'stl') return 'stl';
    if (ext === '3mf') return '3mf';
    if (ext === 'fbx') return 'fbx';
    if (ext === 'glb') return 'glb';
    if (ext === 'gltf') return 'gltf';
    if (ext === 'json') return 'project';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'].includes(ext)) return 'imageplane';
    return 'model';
  };
  const handleImportFile = async (file: File, purposeIn: string) => {
    let purpose = purposeIn === 'model' ? purposeByExt(file) : purposeIn;
    try {
      void purpose;
      if (purpose === 'profile') {
        const txt = await file.text(); const prof = JSON.parse(txt);
        const cur = settingsRef.current;
        updateSettings({
          profileName: prof.profileName ?? prof.name ?? cur.profileName,
          profileHandle: prof.profileHandle ?? prof.handle ?? cur.profileHandle,
          profileColor: prof.profileColor ?? prof.color ?? cur.profileColor,
          profileBio: prof.profileBio ?? prof.bio ?? cur.profileBio,
          profileCreatedAt: cur.profileCreatedAt || new Date().toISOString().slice(0, 10),
        });
        toast('Profile imported'); return;
      }
      if (purpose === 'project') {
        const txt = await file.text(); const data = JSON.parse(txt);
        if (!data.objects) throw new Error('Not a BlendForge project file');
        loadProject(data, file.name); return;
      }
      if (purpose === 'imageplane' || purpose === 'imageto3d' || purpose === 'texture' || purpose === 'materialimage') {
        const dataUrl = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(file); });
        const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
        if (purpose === 'imageto3d') {
          const mesh = voxelizeImage(img as any, img3dRes, img3dDepth);
          const obj = makeObject({ name: 'ImageTo3D', kind: 'mesh', mesh, position: [0, 0, 0], material: { ...defaultMaterial('#ffffff'), roughness: 0.8 }, useVertexColors: true });
          addObjects([obj]); toast('Image converted to an editable voxel relief mesh'); return;
        }
        if (purpose === 'texture' || purpose === 'materialimage') {
          if (!selected || selected.kind !== 'mesh') { toast('Select a mesh first, then import its texture'); return; }
          updateObject(selected.id, { material: { ...selected.material, textureKind: 'custom', textureDataUrl: dataUrl } }, 'force');
          toast('Texture applied to ' + selected.name); return;
        }
        // image reference plane
        const aspect = img.height / Math.max(1, img.width);
        const w = 2.4, h = Math.max(0.4, 2.4 * aspect);
        const mesh = planeMesh(w, h, 1, 1);
        mesh.faceUVs = [[[0, 1], [1, 1], [1, 0], [0, 0]]];
        const obj = makeObject({ name: file.name.replace(/\.[^.]+$/, '') || 'Reference', kind: 'image', mesh, position: [0, 1.3, -1.2], rotation: [90, 0, 0], scale: [1, 1, 1], doubleSide: true, material: { ...defaultMaterial('#ffffff'), textureKind: 'image', textureDataUrl: dataUrl } });
        addObjects([obj]); toast('Reference image added — set Front/Side/Top in the Annotate tab'); return;
      }
      if (purpose === 'obj') { const txt = await file.text(); const m = parseOBJ(txt); if (!m.vertices.length) throw new Error('No vertices found in OBJ'); const obj = makeObject({ name: file.name.replace(/\.[^.]+$/, ''), kind: 'mesh', mesh: { vertices: m.vertices, faces: m.faces, faceUVs: forceFaceUVCount(m) }, material: defaultMaterial('#8b93a7') }); addObjects([obj]); toast('OBJ imported as editable mesh'); return; }
      if (purpose === 'stl') { const buf = await file.arrayBuffer(); const m = parseSTL(buf); if (!m.vertices.length) throw new Error('No triangles found in STL'); const obj = makeObject({ name: file.name.replace(/\.[^.]+$/, ''), kind: 'mesh', mesh: { vertices: m.vertices, faces: m.faces }, material: defaultMaterial('#a8b0bd') }); addObjects([obj]); toast('STL imported'); return; }
      if (purpose === 'glb') {
        const buf = await file.arrayBuffer(); const meshes = await parseGLB(buf);
        if (!meshes.length) throw new Error('No meshes found in GLB');
        const palette = ['#f97316', '#38bdf8', '#a78bfa', '#34d399', '#f472b6', '#facc15'];
        const objs = meshes.map((m, i) => makeObject({ name: m.name || ('Mesh' + (i + 1)), kind: 'mesh', mesh: { vertices: m.vertices, faces: m.faces, faceUVs: m.faceUVs?.length === m.faces.length ? m.faceUVs : undefined }, position: [i * 1.3, 0.6, 0], material: { ...defaultMaterial(palette[i % palette.length]), roughness: 0.5, metallic: 0.2 } }));
        addObjects(objs); toast('GLB imported: ' + meshes.length + ' mesh(es), fully editable'); return;
      }
      if (purpose === 'gltf') {
        const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
        const url = URL.createObjectURL(file);
        try {
          const g = await new GLTFLoader().loadAsync(url);
          const objs = objectsFromThree(g.scene, file.name.replace(/\.[^.]+$/, ''));
          if (!objs.length) throw new Error('No meshes found (external .bin/.png resources next to the .gltf may be missing — GLB embeds them)');
          addObjects(objs); toast('glTF imported: ' + objs.length + ' mesh(es), transforms baked');
        } finally { URL.revokeObjectURL(url); }
        return;
      }
      if (purpose === 'fbx') {
        const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
        const buf = await file.arrayBuffer();
        const grp = new FBXLoader().parse(buf, '');
        const objs = objectsFromThree(grp as any, file.name.replace(/\.[^.]+$/, ''));
        if (!objs.length) throw new Error('No meshes found in FBX');
        addObjects(objs); toast('FBX imported: ' + objs.length + ' mesh(es), transforms baked — fully editable');
        return;
      }
      if (purpose === '3mf') {
        const buf = await file.arrayBuffer();
        const meshes = await parse3MF(buf);
        if (!meshes.length) throw new Error('Empty 3MF');
        const unit = (meshes[0] as any).__unit as string | undefined;
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'Model3MF';
        const imported = meshes.map((mesh, i) => makeObject({ name: meshes.length > 1 ? `${baseName} ${i + 1}` : baseName, kind: 'mesh', mesh, material: defaultMaterial('#a8b0bd') }));
        addObjects(imported); toast('3MF imported' + (unit ? ' (units: ' + unit + ')' : '') + ' — scale in the Model tab if needed');
        return;
      }
    } catch (err: any) { toast('Import failed: ' + (err?.message ?? err)); }
  };
  function forceFaceUVCount(m: { faceUVs?: [number, number][][]; faces: number[][] }) { return m.faceUVs && m.faceUVs.length === m.faces.length ? m.faceUVs : undefined; }
  // assistant
  const executeAssistantAction = (a: any) => {
    if (!a) return;
    const sel = selectedRef.current;
    switch (a.type) {
      case 'clearScene': updateProject(p => { p.objects = []; p.keyframes = []; return p; }, 'force'); setSelectedId(null); break;
      case 'addPrimitive': addPrimitive(a.kind, a.color); break;
      case 'addObjects': addObjects(a.objects); break;
      case 'setColor': if (sel) updateObject(sel.id, { material: { ...sel.material, color: a.color } }, 'force'); else toast('Select an object first, then ask me to colour it'); break;
      case 'setMaterial': if (sel) updateObject(sel.id, { material: { ...sel.material, metallic: a.metallic ?? sel.material.metallic, roughness: a.roughness ?? sel.material.roughness } }, 'force'); else toast('Select an object first'); break;
      case 'rotateY': if (sel) updateObject(sel.id, { rotation: [sel.rotation[0], sel.rotation[1] + (a.degrees ?? 45), sel.rotation[2]] }, 'force'); else toast('Select an object first'); break;
      case 'move': if (sel) updateObject(sel.id, { position: [sel.position[0] + a.delta[0], sel.position[1] + a.delta[1], sel.position[2] + a.delta[2]] }, 'force'); else toast('Select an object first'); break;
      case 'duplicate': if (sel) duplicateSubtree(sel.id); else toast('Select an object first'); break;
      case 'delete': if (sel) deleteObjects([sel.id]); else toast('Select an object first'); break;
      case 'addSun': addObjects([defaultSun()]); break;
      case 'addGround': addObjects([groundPlane()]); break;
      case 'frameAll': setTimeout(() => apiRef.current?.frame(null), 60); break;
      default: toast('Assistant action not understood');
    }
  };
  const sendChat = async () => {
    const text = chatInput.trim(); if (!text) return;
    setChatInput('');
    setChatMsgs(m => [...m, { role: 'user', text }]);
    if (settings.aiEndpoint && !settings.localOnly) {
      setChatBusy(true);
      try {
        const res = await fetch(settings.aiEndpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: settings.aiModel || 'gpt-4o-mini', messages: [{ role: 'system', content: 'You are BlendForge\'s modelling assistant. Answer briefly. If the user asks you to change the scene, also include a fenced json block like {"action":"addPrimitive","kind":"cube"} or {"action":"setColor","color":"#dc2626"} or {"action":"rotateY","degrees":45}.' }, { role: 'user', content: text }] }),
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        const reply: string = data?.choices?.[0]?.message?.content ?? data?.reply ?? '(empty reply)';
        setChatMsgs(m => [...m, { role: 'ai', text: reply }]);
        const m = reply.match(/```json\s*([\s\S]*?)```/); const single = reply.match(/\{[^{}]*"action"[^{}]*\}/);
        const raw = m?.[1] ?? single?.[0];
        if (raw) { try { const act = JSON.parse(raw); const mapped: any = { type: act.action, ...act }; delete mapped.action; executeAssistantAction(mapped); } catch { /* ignore */ } }
        setChatBusy(false); return;
      } catch (e: any) {
        setChatMsgs(mdl => [...mdl, { role: 'ai', text: `Cloud endpoint unreachable (${e?.message ?? e}) — answering locally instead.` }]);
        setChatBusy(false);
      }
    }
    const r = localAssistant(text, projectRef.current.objects.map(o => o.name));
    setChatMsgs(m => [...m, { role: 'ai', text: r.reply }]);
    if (r.action) executeAssistantAction(r.action);
  };
  // cloud render (explicit arm-before-upload)
  const cloudRender = async () => {
    if (!settings.cloudRenderEndpoint) { toast('Set a Cloud Render endpoint in Settings first (your own render service).'); return; }
    if (!cloudArm) { setCloudArm(true); toast('Click again to upload this project JSON to your render endpoint.'); setTimeout(() => setCloudArm(false), 6000); return; }
    setCloudArm(false);
    try {
      toast('Sending to cloud renderer…');
      const res = await fetch(settings.cloudRenderEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project: projectRef.current, format: 'png' }) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json().catch(() => ({}));
      const url = data?.renderUrl ?? data?.url ?? data?.image;
      if (url) { const a = document.createElement('a'); a.href = url; a.download = slug(project.name) + '-cloud.png'; a.target = '_blank'; a.click(); toast('Cloud render downloaded'); }
      else toast('Cloud renderer responded (no image URL in reply): ' + JSON.stringify(data).slice(0, 160));
    } catch (e: any) { toast('Cloud render failed: ' + (e?.message ?? e)); }
  };
  // ---------- rig helpers ----------
  const addRig = (kind: 'humanoid' | 'quadruped') => {
    const sel = selectedRef.current;
    const center: Vec3 = sel ? [sel.position[0], Math.max(0, sel.position[1] - 0.4), sel.position[2]] : [0, 0, 0];
    const bones = kind === 'humanoid' ? humanoidRig(center) : quadrupedRig(center);
    const objs = [...projectRef.current.objects, ...bones];
    let skin: any;
    if (sel?.kind === 'mesh' && sel.mesh) {
      const meshCopy = objs.find(o => o.id === sel.id)!;
      skin = autoSkin(objs, meshCopy);
    }
    updateProject(p => {
      p.objects = [...p.objects, ...bones];
      if (skin && sel) p.objects = p.objects.map(o => o.id === sel.id ? { ...o, skin } : o);
      return p;
    }, 'force');
    const hips = bones[0]; if (hips) setTimeout(() => selectObject(hips.id), 0);
    toast(kind === 'humanoid' ? 'Humanoid rig added' + (skin ? ' and auto-weighted to the selected mesh' : ' — select a mesh and press Auto-Weights') : 'Quadruped rig added' + (skin ? ' and auto-weighted' : ''));
  };
  const rebindSkin = () => {
    const sel = selected; if (!sel?.skin || !sel.mesh) { toast('Selected mesh has no skin yet'); return; }
    const fresh = autoSkin(projectRef.current.objects, sel);
    updateObject(sel.id, { skin: { weights: sel.skin.weights, bindInverse: fresh.bindInverse } }, 'force');
    toast('Bind pose recaptured');
  };
  const autoWeightSelected = () => {
    const sel = selected; if (!sel || sel.kind !== 'mesh') { toast('Select a character mesh first'); return; }
    if (!projectRef.current.objects.some(o => o.kind === 'bone')) { toast('No bones yet — add a rig first'); return; }
    const skin = autoSkin(projectRef.current.objects, sel);
    updateObject(sel.id, { skin }, 'force');
    toast('Auto-weights computed from bone proximity');
  };
  const setBonesByName = (map: Record<string, Partial<BFObject>>, msg?: string) => {
    updateProject(p => { p.objects = p.objects.map(o => map[o.name] ? { ...o, ...map[o.name] } : o); return p; }, 'force');
    if (msg) toast(msg);
  };
  const applyIK = () => {
    const objs = projectRef.current.objects;
    const eff = objs.find(o => o.id === activeBoneId) ?? objs.find(o => o.id === selectedId);
    if (!eff || eff.kind !== 'bone') { toast('Select a hand/foot bone in the Rig tab'); return; }
    const fore = objs.find(o => o.parentId === eff.parentId && o.id !== eff.id && false);
    void fore;
    const foreBone = eff.parentId ? objs.find(o => o.id === eff.parentId) : undefined;
    const upperBone = foreBone?.parentId ? objs.find(o => o.id === foreBone.parentId) : undefined;
    if (!foreBone || !upperBone) { toast('IK needs a bone chain of at least 3 bones (upper → fore → end).'); return; }
    const pUpper = boneWorldPos(objs, upperBone), pFore = boneWorldPos(objs, foreBone);
    const L1 = Math.max(0.05, pUpper.distanceTo(pFore));
    const L2 = Math.max(0.05, pFore.distanceTo(boneWorldPos(objs, eff)));
    const target = new THREE.Vector3(...ikTarget);
    const rel = target.clone().sub(pUpper);
    let d = rel.length(); d = THREE.MathUtils.clamp(d, Math.abs(L1 - L2) + 0.02, L1 + L2 - 0.02);
    const dirDown = new THREE.Vector3(0, -1, 0);
    const theta = Math.acos(THREE.MathUtils.clamp(rel.clone().normalize().dot(dirDown), -1, 1));
    const alpha = Math.acos(THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
    const bend = Math.PI - Math.acos(THREE.MathUtils.clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1));
    const yaw = Math.atan2(rel.x, rel.z);
    updateProject(p => {
      p.objects = p.objects.map(o => {
        if (o.id === upperBone.id) return { ...o, rotation: [o.rotation[0], -THREE.MathUtils.radToDeg(yaw) + 90, o.rotation[2] - THREE.MathUtils.radToDeg(theta + alpha)] };
        if (o.id === foreBone.id) return { ...o, rotation: [o.rotation[0], o.rotation[1], o.rotation[2] + THREE.MathUtils.radToDeg(bend)] };
        return o;
      });
      return p;
    }, 'force');
    toast('Planar IK applied — adjust the target and re-apply');
  };
  const applyExpression = (smile: number, surprise: number) => {
    setExpression({ smile, surprise });
    setBonesByName({
      Jaw: { position: [0, -0.18 - smile * 0.05 + surprise * 0.09, 0.1 + surprise * 0.03] },
      Cheek_L: { position: [-0.16 - smile * 0.045, -0.02 + smile * 0.05, 0.14] },
      Cheek_R: { position: [0.16 + smile * 0.045, -0.02 + smile * 0.05, 0.14] },
      Brow_L: { position: [-0.12, 0.12 + surprise * 0.07 - smile * 0.02, 0.16] },
      Brow_R: { position: [0.12, 0.12 + surprise * 0.07 - smile * 0.02, 0.16] },
    });
  };
  // ---------- world builders ----------
  const scatterNature = () => {
    const p = projectRef.current; const rnd = mulberry((p.world.seed || 7) * 7919 + p.objects.length * 131);
    const hasTerrain = p.objects.some(o => o.isTerrain);
    const yAt = (x: number, z: number) => hasTerrain ? Math.max(0, terrainHeightAt(x, z, p.world.terrainSize, p.world.terrainHeight, p.world.seed)) : 0;
    const objs: BFObject[] = [];
    const lim = p.world.terrainSize / 2 - 1;
    for (let i = 0; i < scatterCounts.trees; i++) { const x = (rnd() * 2 - 1) * lim, z = (rnd() * 2 - 1) * lim; objs.push(...(rnd() > 0.5 ? treeObjects([x, yAt(x, z), z], 0.75 + rnd() * 0.6) : roundTreeObjects([x, yAt(x, z), z], 0.75 + rnd() * 0.5))); }
    for (let i = 0; i < scatterCounts.rocks; i++) { const x = (rnd() * 2 - 1) * lim, z = (rnd() * 2 - 1) * lim; objs.push(...rockObjects([x, yAt(x, z), z], 0.5 + rnd() * 0.9)); }
    for (let i = 0; i < scatterCounts.grass; i++) {
      const x = (rnd() * 2 - 1) * lim, z = (rnd() * 2 - 1) * lim;
      objs.push(makeObject({ name: 'Bush', kind: 'mesh', mesh: sphereMesh(0.28, 10, 8), position: [x, yAt(x, z) + 0.22, z], scale: [1, 0.75, 1], material: { ...defaultMaterial('#3f9142'), roughness: 0.95 }, smoothShading: true }));
    }
    for (let i = 0; i < scatterCounts.buildings; i++) { const x = (rnd() * 2 - 1) * lim, z = (rnd() * 2 - 1) * lim; objs.push(...buildingObjects([x, yAt(x, z), z], 1.4 + rnd() * 1.4, 2.5 + rnd() * 4, 1.4 + rnd() * 1.4, ['#64748b', '#78716c', '#475569', '#7c6a58'][Math.floor(rnd() * 4)])); }
    if (!objs.length) { toast('Set counts above 0 first'); return; }
    addObjects(objs, false); toast('Scattered ' + objs.length + ' assets on the terrain');
  };
  const createCloth = () => {
    const cols = 11, rows = 10, w = 2.2, h = 2.2;
    const verts: Vec3[] = []; const faces: number[][] = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) verts.push([-w / 2 + w * i / (cols - 1), -h * j / (rows - 1), 0]);
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) { const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1; faces.push([a, c, d, b]); }
    const obj = makeObject({ name: 'Cloth', kind: 'mesh', mesh: { vertices: verts, faces }, position: [0, 2.6, 0], material: { ...defaultMaterial('#38bdf8'), roughness: 0.85 }, doubleSide: true, cloth: { pinnedTop: true, damping: 0.985 } });
    addObjects([obj]); toast('Cloth created — press Play Physics in the Simulate tab');
  };
  const shatterSelected = () => {
    const sel = selected; if (!sel?.mesh) { toast('Select a mesh to shatter'); return; }
    const mesh = cloneMesh(sel.mesh);
    const vs = mesh.vertices;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    vs.forEach(v => v.forEach((x, i) => { min[i] = Math.min(min[i], x); max[i] = Math.max(max[i], x); }));
    const div = Math.max(2, shatterDiv);
    const buckets = new Map<string, number[]>();
    mesh.faces.forEach((f, fi) => {
      const c = f.reduce((s, i) => [s[0] + vs[i][0], s[1] + vs[i][1], s[2] + vs[i][2]], [0, 0, 0] as Vec3).map(x => x / f.length) as Vec3;
      const cell = c.map((x, i) => Math.min(div - 1, Math.max(0, Math.floor((x - min[i]) / Math.max(1e-6, (max[i] - min[i]) / div))))).join('_');
      if (!buckets.has(cell)) buckets.set(cell, []); buckets.get(cell)!.push(fi);
    });
    const frags: BFObject[] = [];
    buckets.forEach((faceIdxs, cell) => {
      if (!faceIdxs.length) return;
      const remap = new Map<number, number>(); const nvs: Vec3[] = []; const fs: number[][] = []; const uvs: [number, number][][] = []; const cs: Vec3[] = [];
      faceIdxs.forEach(fi => { const f = mesh.faces[fi]; fs.push(f.map(i => { if (!remap.has(i)) { remap.set(i, nvs.length); nvs.push(vs[i]); if (mesh.colors) cs.push(mesh.colors[i]); } return remap.get(i)!; })); if (mesh.faceUVs) uvs.push(mesh.faceUVs[fi]); });
      if (fs.length < 1) return;
      const fm: MeshData = { vertices: nvs, faces: fs }; if (mesh.faceUVs) fm.faceUVs = uvs; if (mesh.colors) fm.colors = cs;
      const center = nvs.reduce((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0] as Vec3).map(x => x / nvs.length) as Vec3;
      const dirv = new THREE.Vector3(center[0] - (min[0] + max[0]) / 2, Math.max(0.4, center[1]), center[2] - (min[2] + max[2]) / 2).normalize();
      frags.push(makeObject({
        name: sel.name + ' frag', kind: 'mesh', mesh: fm, position: [...sel.position] as Vec3, rotation: [...sel.rotation] as Vec3, scale: [...sel.scale] as Vec3,
        material: clone(sel.material), smoothShading: sel.smoothShading, doubleSide: sel.doubleSide,
        physics: { rigid: true, mass: 1, bounce: 0.35, friction: 0.4, softBody: false, velocity: [dirv.x * (1.5 + Math.random() * 2), 2 + Math.random() * 2.5, dirv.z * (1.5 + Math.random() * 2)] },
      }));
      void cell;
    });
    if (frags.length < 2) { toast('Mesh is too small to shatter into pieces'); return; }
    updateProject(p => { p.objects = [...p.objects.filter(o => o.id !== sel.id), ...frags]; return p; }, 'force');
    if (frags[0]) setSelectedId(frags[0].id);
    toast(`Shattered into ${frags.length} rigid fragments — press Play Physics (undo restores the mesh)`);
  };
  // ---------- panels ----------
  const kindIcon = (o: BFObject) => o.kind === 'light' ? Sun : o.kind === 'camera' ? Camera : o.kind === 'bone' ? Bone : o.kind === 'emitter' ? Wind : o.kind === 'note' ? MessageSquare : o.kind === 'image' ? ImageIcon : o.kind === 'empty' ? Folder : Box;
  const sel = selected;
  const outlineList = project.objects.filter(o => o.name.toLowerCase().includes(outlinerQuery.toLowerCase()));
  const addCurvePreset = (shape: 's' | 'circle' | 'wave') => {
    let pts: Vec3[] = [];
    let closed = false;
    if (shape === 's') pts = [[-2, 0.2, 0], [-1, 1.4, 0.3], [0.4, 1.2, -0.3], [1.2, 2.2, 0.2], [2.2, 1.6, 0]];
    if (shape === 'wave') pts = Array.from({ length: 9 }, (_, i) => [-2.4 + i * 0.6, 1 + Math.sin(i * 0.9) * 0.7, Math.cos(i * 0.7) * 0.3] as Vec3);
    if (shape === 'circle') { closed = true; pts = Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return [Math.cos(a) * 1.4, 1.2 + Math.sin(a) * 1.4, 0] as Vec3; }); }
    const curve = { points: pts, bevel: 0.07, closed, resolution: 4, mode: 'spline' as const };
    const mesh = curveToMesh(pts, curve.bevel, closed, curve.resolution, 'spline');
    const obj = makeObject({ name: shape === 'circle' ? 'Ring curve' : shape === 'wave' ? 'Wave curve' : 'S curve', kind: 'mesh', mesh, material: defaultMaterial('#f97316'), curve });
    addObjects([obj]); toast('Curve added — tune bevel/resolution in Curves & text');
  };
  const rebuildCurve = (id: string, patch: Partial<NonNullable<BFObject['curve']>>) => {
    const o = projectRef.current.objects.find(x => x.id === id); if (!o?.curve) return;
    const curve = { ...o.curve, ...patch };
    const mesh = curveToMesh(curve.points, curve.bevel, curve.closed, curve.resolution, curve.mode);
    updateObject(id, { curve, mesh }, 'force');
  };
  const addTextObj = async () => {
    try {
      toast('Building text mesh…');
      const mesh = await textToMesh(textContent || 'Text', textSize, textDepth);
      const obj = makeObject({ name: 'Text: ' + (textContent || 'Text'), kind: 'mesh', mesh, position: [0, 1.2, 0], material: defaultMaterial('#38bdf8'), textData: { content: textContent || 'Text', size: textSize, depth: textDepth } });
      addObjects([obj]); toast('3D text added');
    } catch (e: any) { toast('Text build failed: ' + (e?.message ?? 'font unavailable')); }
  };
  const rebuildText = async (id: string) => {
    const o = projectRef.current.objects.find(x => x.id === id); if (!o?.textData) return;
    try { const mesh = await textToMesh(o.textData.content, o.textData.size, o.textData.depth); updateObject(id, { mesh }, 'force'); }
    catch (e: any) { toast('Text rebuild failed: ' + (e?.message ?? '')); }
  };
  const applyBooleanOp = () => {
    const o = selectedRef.current;
    if (!o?.mesh || o.kind !== 'mesh') { toast('Select a mesh first, then choose a cutter/target'); return; }
    const target = projectRef.current.objects.find(x => x.id === boolTargetId && x.id !== o.id && x.mesh);
    const cutter = target ?? projectRef.current.objects.find(x => x.id !== o.id && x.kind === 'mesh' && x.mesh);
    if (!cutter?.mesh) { toast('Add a second mesh to use as the boolean partner'); return; }
    const objs = projectRef.current.objects;
    const aWorld = worldMatrixOf(objs, o.id);
    const rel = new THREE.Matrix4().copy(aWorld).invert().multiply(worldMatrixOf(objs, cutter.id));
    const bLocal = transformMesh(cutter.mesh, rel);
    const flow = boolOp === 'difference' ? true : false;
    void flow;
    const result = booleanMesh(applyMeshWorld(o), bLocal, boolOp, boolRes);
    updateProject(p => { const t = p.objects.find(x => x.id === o.id); if (t) t.mesh = result; return p; }, 'force');
    toast('Boolean ' + boolOp + ' applied with ' + cutter.name);
  };
  const applyMeshWorld = (o: BFObject): MeshData => o.mesh!;
  const saveClip = () => {
    const selObj = selectedRef.current;
    const objId = selObj?.id ?? '';
    const keys = selObj ? projectRef.current.keyframes.filter(k => k.objectId === selObj.id) : [...projectRef.current.keyframes];
    if (!keys.length) { toast('No keyframes to save — keyframe the selected object first'); return; }
    const name = clipName.trim() || 'Clip';
    const clip = { id: uid('clip'), name, objectId: objId, keys: clone(keys) };
    updateProject(p => { p.clips = [...(p.clips ?? []), clip]; return p; }, 'force');
    setActiveClipId(clip.id);
    toast('Clip saved: ' + name + ' (' + keys.length + ' keys)');
  };
  const applyClip = (id: string) => {
    const clip = (projectRef.current.clips ?? []).find(c => c.id === id); if (!clip) return;
    const ids = new Set(clip.keys.map(k => k.objectId));
    updateProject(p => { p.keyframes = [...p.keyframes.filter(k => !ids.has(k.objectId)), ...clone(clip.keys)]; return p; }, 'force');
    setActiveClipId(id);
    toast('Clip applied: ' + clip.name);
  };
  const deleteClip = (id: string) => {
    updateProject(p => { p.clips = (p.clips ?? []).filter(c => c.id !== id); return p; }, 'force');
    if (activeClipId === id) setActiveClipId(null);
  };
  const generateHumanAnim = (kind: 'walk' | 'jump') => {
    const P = projectRef.current;
    const bone = (n: string) => P.objects.find(o => o.kind === 'bone' && o.name === n);
    const hips = bone('Hips');
    if (!hips) { toast('Add an automatic humanoid first (Rig tab)'); return; }
    const keys: BFProject['keyframes'] = [];
    const rot = (name: string, frame: number, r: Vec3, channels: string[] = ['rotation']) => {
      const b = bone(name); if (!b) return;
      keys.push({ id: uid('k'), frame, objectId: b.id, position: [...b.position] as Vec3, rotation: r, scale: [...b.scale] as Vec3, channels, interp: 'smooth' });
    };
    if (kind === 'walk') {
      const frames = [1, 6, 12, 18, 24];
      frames.forEach((f, i) => {
        const ph = i % 2 === 0 ? 1 : -1;
        rot('Thigh_L', f, [ph * 26, 0, 0]); rot('Thigh_R', f, [-ph * 26, 0, 0]);
        rot('Shin_L', f, [Math.max(0, -ph) * 32 + 6, 0, 0]); rot('Shin_R', f, [Math.max(0, ph) * 32 + 6, 0, 0]);
        rot('Foot_L', f, [ph * 8, 0, 0]); rot('Foot_R', f, [-ph * 8, 0, 0]);
        rot('UpperArm_L', f, [-ph * 20, 0, ph * 3]); rot('UpperArm_R', f, [ph * 20, 0, -ph * 3]);
        rot('ForeArm_L', f, [-18 - Math.abs(ph) * 6, 0, 0]); rot('ForeArm_R', f, [-18 - Math.abs(ph) * 6, 0, 0]);
        rot('Hips', f, [0, ph * 4, ph * 2], ['location', 'rotation']);
        const hb = bone('Hips');
        if (hb) { const last = keys.find(k => k.objectId === hb.id && k.frame === f); if (last) last.position = [hb.position[0], hb.position[1] + (i % 2 === 0 ? 0 : -0.07), hb.position[2]] as Vec3; }
        rot('Spine', f, [4, -ph * 5, 0]);
      });
    } else {
      rot('Hips', 1, [0, 0, 0], ['location', 'rotation']);
      rot('Thigh_L', 1, [0, 0, 4]); rot('Thigh_R', 1, [0, 0, -4]);
      rot('UpperArm_L', 1, [0, 0, 12]); rot('UpperArm_R', 1, [0, 0, -12]);
      rot('Hips', 6, [10, 0, 0], ['location', 'rotation']);
      rot('Thigh_L', 6, [38, 0, 5]); rot('Thigh_R', 6, [38, 0, -5]);
      rot('Shin_L', 6, [55, 0, 0]); rot('Shin_R', 6, [55, 0, 0]);
      rot('UpperArm_L', 6, [-150, 0, 30]); rot('UpperArm_R', 6, [-150, 0, -30]);
      rot('ForeArm_L', 6, [-20, 0, 0]); rot('ForeArm_R', 6, [-20, 0, 0]);
      rot('Hips', 10, [-6, 0, 0], ['location', 'rotation']);
      rot('Thigh_L', 10, [-24, 0, 6]); rot('Thigh_R', 10, [-16, 0, -6]);
      rot('Shin_L', 10, [18, 0, 0]); rot('Shin_R', 10, [26, 0, 0]);
      rot('UpperArm_L', 10, [-160, 0, 35]); rot('UpperArm_R', 10, [-160, 0, -35]);
      rot('ForeArm_L', 10, [-12, 0, 0]); rot('ForeArm_R', 10, [-12, 0, 0]);
      rot('Spine', 10, [-8, 0, 0]);
      rot('Hips', 15, [0, 0, 0], ['location', 'rotation']);
      rot('Thigh_L', 15, [-8, 0, 4]); rot('Thigh_R', 15, [6, 0, -4]);
      rot('UpperArm_L', 15, [-30, 0, 18]); rot('UpperArm_R', 15, [-30, 0, -18]);
      rot('Spine', 15, [2, 0, 0]);
      const hb = bone('Hips');
      if (hb) {
        const at = (f: number, dy: number) => { const k = keys.find(x => x.objectId === hb.id && x.frame === f); if (k) k.position = [hb.position[0], hb.position[1] + dy, hb.position[2]] as Vec3; };
        at(1, 0); at(6, -0.28); at(10, 0.55); at(15, 0);
      }
    }
    addKeys(keys);
    toast(kind === 'walk' ? 'Walk cycle generated (24 frames, smooth) — press play' : 'Jump animation generated — press play');
  };
  const TOS_SECTIONS: { title: string; body: string }[] = [
    { title: '1. Agreement', body: 'Welcome to BlendForge. By using this app you agree to these Terms of Service ("Terms"). If you do not agree, please do not use BlendForge. "BlendForge" means this app, its PWA/native shells and its MCP bridge, provided by its maintainers as-is.' },
    { title: '2. What BlendForge is', body: 'BlendForge is a local-first 3D creation tool: modelling, sculpting, animation, rigging, simulation, rendering and export, running on your device. Your projects are stored in your browser or device storage. Mascot-free, account-free by default: there is no BlendForge account system.' },
    { title: '3. Your content', body: 'You own the models, images, animations and projects you create here. Files you export (GLB, glTF, FBX, OBJ, STL, 3MF, PNG, video, engine packs) are yours to use — including commercially — subject to the rights in anything you imported into them.' },
    { title: '4. Community rules', body: 'Be kind and lawful. When sharing, publishing or collaborating you must not: harass, threaten or impersonate others; upload or redistribute content you do not have the rights to; create malware, scams or illegal material; or attempt to disrupt shared services or other peoples devices or accounts. Maintainers may remove access for abuse of any hosted services.' },
    { title: '5. Imports & third-party material', body: 'You are responsible for every file you import (models, textures, images, fonts) and for following their licences. After export, the terms of the destination apply — for example the terms of the game engine, platform or slicer you use the file in.' },
    { title: '6. AI & MCP features', body: 'On-device generation works offline. Cloud AI/render features run only when you configure your own endpoint and, for renders, explicitly confirm the upload. AI output can be inaccurate or unsuitable — review generated models, materials and text before publishing, selling or 3D-printing them. You are responsible for content you prompt, generate or connect via MCP clients.' },
    { title: '7. Privacy & your data', body: 'BlendForge collects no analytics by default and profiles live only on your device (local storage, exportable as JSON). Browsers may evict local data, so export backups of important work. "Local-only mode" in Settings disables the MCP bridge and cloud endpoints. Connections to endpoints you configure are governed by those providers policies.' },
    { title: '8. No warranty', body: 'BlendForge is provided "as is", without warranties of any kind, including fitness for a particular purpose or uninterrupted operation. Use it at your own risk and keep backups of your projects.' },
    { title: '9. Changes to these terms', body: 'These terms may be updated. Material changes increase the version number and BlendForge will ask you to agree again before continuing. The version you accepted is shown in Settings.' },
    { title: '10. Affiliation & fair note', body: 'BlendForge is an independent project with original code, copy and artwork. Desktop-style workflows are inspired by common 3D-modelling conventions; BlendForge is not affiliated with or endorsed by the Blender Foundation or any engine/platform named in exports. This summary is plain-language information, not legal advice.' },
  ];
  // ---- phase 3 helpers (catalog + import + VFX) ----
  const addPrimMat = (kind: string, m: any, f: number) => {
    const before = new Set(projectRef.current.objects.map(o => o.id));
    addPrimitive(kind);
    const added = projectRef.current.objects.filter(o => !before.has(o.id));
    const t = added[added.length - 1]; if (!t) return;
    const sc = Math.max(0.02, f);
    updateObject(t.id, { material: { ...defaultMaterial(m.color), metallic: m.metallic, roughness: m.roughness, ...((m as any).extra ?? {}) }, scale: [t.scale[0] * sc, t.scale[1] * sc, t.scale[2] * sc] }, 'force');
  };
  const applyMatPreset = (m: any) => {
    const o = selectedRef.current; if (!o || o.kind !== 'mesh') { toast('Select a mesh first'); return; }
    updateObject(o.id, { material: { ...defaultMaterial(m.color), metallic: m.metallic, roughness: m.roughness, ...((m as any).extra ?? {}) } }, 'force');
    toast(m.name + ' applied to ' + o.name);
  };
  const colourSelected = (hex: string) => {
    const o = selectedRef.current; if (!o) { toast('Select an object first'); return; }
    updateObject(o.id, { material: { ...o.material, color: hex } }, 'force');
  };
  const meshOpSel = (fn: (m: MeshData) => MeshData, msg: string) => {
    const o = selectedRef.current; if (!o?.mesh) { toast('Select a mesh first'); return; }
    applyMeshOp(o.id, fn, msg);
  };
  const withFaceSel = (cb: (face: number) => void) => {
    const f = editSelectionRef.current.face;
    if (f === null || f === undefined) { toast('Tap a face in Face mode first (Model tab)'); setMode('face'); return; }
    cb(f);
  };
  const spinFaceSel = (angle: number, steps: number) => {
    const o = selectedRef.current; const f = editSelectionRef.current.face;
    if (!o?.mesh || f === null || f === undefined) { toast('Tap a face in Face mode first'); setMode('face'); return; }
    const face = o.mesh.faces[f]; if (!face?.length) { toast('Selected face is gone — tap a face again'); return; }
    const c = face.reduce((a, vi) => [a[0] + o.mesh!.vertices[vi][0], a[1] + o.mesh!.vertices[vi][1], a[2] + o.mesh!.vertices[vi][2]], [0, 0, 0] as Vec3).map(x => x / face.length) as Vec3;
    applyMeshOp(o.id, m => spinFaces(m, [f], [0, 0, 1], c, angle, steps), 'Face spun ' + angle + '°');
  };
  const separateLooseSel = () => {
    const o = selectedRef.current; if (!o?.mesh) { toast('Select a mesh first'); return; }
    const parts = separateLoose(cloneMesh(o.mesh));
    if (parts.length < 2) { toast('Mesh is already one connected piece'); return; }
    const frags = parts.map((pp, i) => makeObject({ name: o.name + ' part ' + (i + 1), kind: 'mesh', mesh: pp, position: [...o.position] as Vec3, rotation: [...o.rotation] as Vec3, scale: [...o.scale] as Vec3, material: clone(o.material), smoothShading: o.smoothShading }));
    updateProject(pr => { pr.objects = [...pr.objects.filter(x => x.id !== o.id), ...frags]; return pr; }, 'force');
    if (frags[0]) setSelectedId(frags[0].id);
    toast('Separated into ' + frags.length + ' objects');
  };
  const bakeTransformPreservingHierarchy = (id: string) => {
    const o = projectRef.current.objects.find(x => x.id === id);
    if (!o?.mesh) { toast('Select a mesh first'); return; }
    const local = new THREE.Matrix4().compose(new THREE.Vector3(...o.position), new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(o.rotation[0]), THREE.MathUtils.degToRad(o.rotation[1]), THREE.MathUtils.degToRad(o.rotation[2]))), new THREE.Vector3(...o.scale));
    const baked = transformMesh(o.mesh, local);
    const childPatches = new Map<string, ReturnType<typeof matrixToTRS>>();
    projectRef.current.objects.filter(x => x.parentId === id).forEach(child => {
      const childLocal = new THREE.Matrix4().compose(new THREE.Vector3(...child.position), new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(child.rotation[0]), THREE.MathUtils.degToRad(child.rotation[1]), THREE.MathUtils.degToRad(child.rotation[2]))), new THREE.Vector3(...child.scale));
      // The parent's new local transform is identity. Pre-multiplying each
      // direct child's old local matrix by the baked matrix preserves every
      // descendant's world transform, including grandchildren.
      childPatches.set(child.id, matrixToTRS(local.clone().multiply(childLocal)));
    });
    updateProject(pr => {
      pr.objects = pr.objects.map(x => {
        if (x.id === id) return { ...x, mesh: baked, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
        const patch = childPatches.get(x.id); return patch ? { ...x, ...patch } : x;
      });
      return pr;
    }, 'force');
    toast('Transform baked; world placement preserved');
  };
  const bakeTransformSel = () => bakeTransformPreservingHierarchy(selectedRef.current?.id ?? '');
  const toggleDoubleSide = () => { const o = selectedRef.current; if (!o) return toast('Select an object first'); updateObject(o.id, { doubleSide: !o.doubleSide }, 'force'); };
  const toggleSmoothSel = () => { const o = selectedRef.current; if (!o) return toast('Select an object first'); updateObject(o.id, { smoothShading: !o.smoothShading }, 'force'); };
  const toggleWireSel = () => { const o = selectedRef.current; if (!o?.mesh) return toast('Select a mesh first'); updateObject(o.id, { modifiers: { ...(o.modifiers ?? ({} as any)), wireframe: !o.modifiers?.wireframe } as any }, 'force'); };
  const toggleSubdivSel = () => { const o = selectedRef.current; if (!o?.mesh) return toast('Select a mesh first'); updateObject(o.id, { modifiers: { ...(o.modifiers ?? ({} as any)), subdiv: !o.modifiers?.subdiv, subdivLevels: o.modifiers?.subdivLevels ?? 2 } as any }, 'force'); };
  const nudgeSel = (dx: number, dy: number, dz: number) => { const o = selectedRef.current; if (!o) return toast('Select an object first'); updateObject(o.id, { position: [o.position[0] + dx, o.position[1] + dy, o.position[2] + dz] as Vec3 }); };
  const rotateYSel = (deg: number) => { const o = selectedRef.current; if (!o) return toast('Select an object first'); updateObject(o.id, { rotation: [o.rotation[0], o.rotation[1] + deg, o.rotation[2]] as Vec3 }); };
  const scaleSelBy = (f: number) => { const o = selectedRef.current; if (!o) return toast('Select an object first'); updateObject(o.id, { scale: [o.scale[0] * f, o.scale[1] * f, o.scale[2] * f] as Vec3 }); };
  const resetTransformSel = () => { const o = selectedRef.current; if (!o) return toast('Select an object first'); updateObject(o.id, { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, 'force'); toast('Transform reset'); };
  const insertAssetByKey = (key: string) => { const objs = (ASSET_BUILDERS as any)[key]?.([0, 0, 0]); if (objs?.length) { addObjects(objs); toast(key.replace(/Objects$/, '') + ' inserted'); } };
  const buildPromptCmd = (prompt: string) => { const r = buildFromPrompt(prompt); addObjects(r.objects); toast(r.notes || 'Built: ' + prompt); };
  const buildSceneCmd = (prompt: string) => { const r = buildSceneFromPrompt(prompt); addObjects(r.objects, false); toast(r.notes || 'Scene built: ' + prompt); };
  const skyCmd = (patch: Partial<BFProject['world']>, msg: string) => { updateWorld(patch, 'force'); if (msg) toast(msg); };
  const gotoWorkspace = (id: string) => { setWorkspace(id as any); setPanelOpen(true); };
  const autoSkinSel = () => {
    const o = selectedRef.current; if (!o?.mesh) { toast('Select a mesh first'); return; }
    if (!projectRef.current.objects.some(x => x.kind === 'bone')) { toast('Add a rig first (Rig tab), then auto-skin'); return; }
    const skin = autoSkin(projectRef.current.objects, o);
    updateObject(o.id, { skin }, 'force');
    toast('Auto-skinned to ' + Object.keys(skin.weights).length + ' bones');
  };
  const centerBedSel = () => {
    const o = selectedRef.current; if (!o?.mesh) { toast('Select a mesh first'); return; }
    const objects = projectRef.current.objects;
    const worldMesh = transformMesh(applyModifiersForDisplay(o.mesh, o.modifiers), worldMatrixOf(objects, o.id));
    const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
    worldMesh.vertices.forEach(v => v.forEach((x, i) => { min[i] = Math.min(min[i], x); max[i] = Math.max(max[i], x); }));
    if (!worldMesh.vertices.length || !min.every(Number.isFinite)) return toast('Mesh has no vertices to center');
    const parentWorld = o.parentId ? worldMatrixOf(objects, o.parentId) : new THREE.Matrix4();
    const parentInverse = parentWorld.clone().invert();
    const worldDelta = new THREE.Vector3(-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2);
    const localDelta = worldDelta.applyMatrix4(parentInverse).sub(new THREE.Vector3().setFromMatrixPosition(parentInverse));
    updateObject(o.id, { position: [o.position[0] + localDelta.x, o.position[1] + localDelta.y, o.position[2] + localDelta.z] }, 'force');
    toast('Centered on the print bed');
  };
  const layFlatSel = () => { const o = selectedRef.current; if (!o) return toast('Select an object first'); updateObject(o.id, { rotation: [90, o.rotation[1], o.rotation[2]] as Vec3 }, 'force'); };
  const scaleToMmSel = () => {
    const o = selectedRef.current; if (!o?.mesh) { toast('Select a mesh first'); return; }
    const s = meshStats(o.mesh);
    const maxDim = Math.max(...s.dims.map((d, i) => Math.abs(d * o.scale[i])));
    if (maxDim < 0.0001) return;
    const f = 100 / (maxDim * (mmPerUnitRef.current || 50));
    updateObject(o.id, { scale: [o.scale[0] * f, o.scale[1] * f, o.scale[2] * f] as Vec3 }, 'force');
    toast('Scaled so the longest side is 100 mm');
  };
  const checkWatertightSel = () => {
    const o = selectedRef.current; if (!o?.mesh) { toast('Select a mesh first'); return; }
    const s = meshStats(o.mesh);
    toast(s.watertight ? o.name + ' is watertight ✓ (' + s.tris + ' tris)' : o.name + ' has ' + s.nonManifold + ' open/non-manifold edges — try Mesh: fill holes / weld');
  };
  const EMITTER_PRESETS: Record<string, { type: any; color: string; rate: number; size: number; pos: Vec3; label: string }> = {
    'Fire fountain': { type: 'fire', color: '#fb923c', rate: 18, size: 0.13, pos: [0, 0.4, 0], label: 'Fire fountain' },
    'Magic sparkles': { type: 'sparks', color: '#f472b6', rate: 14, size: 0.07, pos: [0, 1, 0], label: 'Magic sparkles' },
    'Rain shower': { type: 'water', color: '#38bdf8', rate: 20, size: 0.05, pos: [0, 6, 0], label: 'Rain shower' },
    'Snowfall': { type: 'snow', color: '#f8fafc', rate: 16, size: 0.06, pos: [0, 7, 0], label: 'Snowfall' },
    'Mist machine': { type: 'smoke', color: '#9ca3af', rate: 6, size: 0.3, pos: [0, 0.5, 0], label: 'Mist machine' },
    'Explosion burst': { type: 'sparks', color: '#fb923c', rate: 20, size: 0.16, pos: [0, 1, 0], label: 'Explosion burst' },
    'Bubble bath': { type: 'bubbles', color: '#a5f3fc', rate: 12, size: 0.08, pos: [0, 0.4, 0], label: 'Bubble bath' },
    'Ember drift': { type: 'fire', color: '#f97316', rate: 8, size: 0.05, pos: [0, 0.6, 0], label: 'Ember drift' },
  };
  const addEmitterPreset = (name: string) => {
    const pr = EMITTER_PRESETS[name]; if (!pr) return;
    const base = selectedRef.current;
    const pos: Vec3 = name === 'Rain shower' || name === 'Snowfall' ? [...pr.pos] as Vec3 : base ? [base.position[0], Math.max(0.4, base.position[1]), base.position[2]] : [...pr.pos] as Vec3;
    const e = makeObject({ name: pr.label + ' emitter', kind: 'emitter', position: pos, emitter: { type: pr.type, rate: pr.rate, color: pr.color, size: pr.size, enabled: true } });
    addObjects([e]); toast(pr.label + ' on — play physics in Simulate to see it');
  };
  const addLightning = () => {
    const x0 = Math.random() * 4 - 2, z0 = Math.random() * 4 - 2;
    const segs = 8; const pts: Vec3[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      pts.push([x0 + (Math.random() - 0.5) * 1.7 * (1 - t * 0.55), 9 - t * 9, z0 + (Math.random() - 0.5) * 1.7 * (1 - t * 0.55)] as Vec3);
    }
    const parts: { mesh: MeshData }[] = [];
    for (let i = 0; i < segs; i++) parts.push({ mesh: tubeBetween(pts[i], pts[i + 1], 0.05 - (i / segs) * 0.03, 8) });
    const mid = pts[3];
    const branchEnd: Vec3 = [mid[0] + 1.1, mid[1] - 1.6, mid[2] + 0.5];
    parts.push({ mesh: tubeBetween(mid, branchEnd, 0.022, 8) });
    const bolt = makeObject({ name: 'Lightning bolt', kind: 'mesh', mesh: combineMeshes(parts), material: { ...defaultMaterial('#bfe3ff'), emission: '#7dd3fc', emissionIntensity: 3.2, roughness: 0.4 }, smoothShading: true });
    const flash = makeObject({ name: 'Lightning flash', kind: 'light', position: [x0, 5, z0], light: { type: 'point', color: '#cfe8ff', intensity: 160, angle: 0.6, distance: 0, shadow: false, size: 1 } });
    addObjects([bolt, flash]);
    toast('Lightning strike added — keyframe the flash light to flicker it');
  };
  const objectsFromThree = (root: THREE.Object3D, fallbackName: string): BFObject[] => {
    const out: BFObject[] = [];
    root.updateMatrixWorld(true);
    root.traverse((n: any) => {
      if (n.isMesh && n.geometry) {
        try {
          const g = n.geometry.clone();
          g.applyMatrix4(n.matrixWorld);
          let md = geometryToMeshData(g);
          g.dispose?.();
          if (!md.faceUVs) md = assignBoxUVs(md);
          md = weldMesh(md, 1e-5);
          const col = (n.material as any)?.color?.getHexString ? '#' + (n.material.color.getHexString()) : '#8b93a7';
          out.push(makeObject({ name: n.name || fallbackName, kind: 'mesh', mesh: md, material: { ...defaultMaterial(col), roughness: 0.55, metallic: 0.15 } }));
        } catch { /* skip unreadable mesh */ }
      }
    });
    return out;
  };
  const GRADE_PRESETS: Record<string, { saturation: number; contrast: number; hue: number; brightness: number }> = {
    'Cinematic': { saturation: 88, contrast: 118, hue: -8, brightness: 94 },
    'Vivid': { saturation: 165, contrast: 112, hue: 0, brightness: 104 },
    'B&W': { saturation: 0, contrast: 125, hue: 0, brightness: 102 },
    'Warm': { saturation: 118, contrast: 104, hue: -16, brightness: 106 },
    'Neon Night': { saturation: 175, contrast: 125, hue: 18, brightness: 92 },
    "Vintage '74": { saturation: 92, contrast: 108, hue: -24, brightness: 108 },
    'Arctic': { saturation: 78, contrast: 106, hue: -38, brightness: 112 },
    'Matrix': { saturation: 150, contrast: 135, hue: 70, brightness: 96 },
    'Pastel Dream': { saturation: 72, contrast: 96, hue: 14, brightness: 116 },
    'Sunset Dream': { saturation: 138, contrast: 114, hue: -28, brightness: 100 },
  };
  const setGradePreset = (name: string) => { const g = GRADE_PRESETS[name]; if (!g) return; setGrade(g); toast(name + ' grade applied'); };
  const setVfxKey = (k: string, v: boolean) => setVfx(s2 => ({ ...s2, [k]: v } as any));
  const runPipeSource = (src: string) => {
    try {
      const res = executePipe(src);
      const wanted = res.shown ?? res.parts.filter(pp => !pp.name.startsWith('_')).map(pp => pp.name);
      const objs = res.parts.filter(pp => wanted.includes(pp.name)).map(pp => makeObject({
        name: 'Pipe: ' + pp.name, kind: 'mesh', mesh: pp.mesh,
        material: { ...defaultMaterial(pp.color ?? '#f97316'), metallic: pp.metallic ?? 0.15, roughness: pp.roughness ?? 0.5 },
      }));
      if (!objs.length) { setPipeLog([...res.log, '✗ Script produced no visible parts (all names start with _?)']); return; }
      addObjects(objs);
      setPipeLog([...res.log, `✓ Added ${objs.length} editable object(s): ${objs.map(o => o.name).join(', ')}`]);
      toast('ForgePipe: ' + objs.length + ' object(s) added to the scene');
    } catch (e: any) {
      setPipeLog([`✗ ${e?.message ?? e}`, 'Nothing was added — fix the script and run again.']);
      toast('Pipe script failed — see the log');
    }
  };
  const panelPipe = () => (
    <>
      <Section title="ForgePipe script" icon={Terminal}>
        <div className="hint">Declarative modelling: chain primitives and ops with <span className="mono">|</span>, target faces by meaning (top, sides, rim…), and guard results with <span className="mono">assert</span> contracts. Names starting with <span className="mono">_</span> are helpers/cutters and are not added. If any assert fails, the whole run rolls back.</div>
        <textarea value={pipeText} onChange={e => setPipeText(e.target.value)} rows={11} style={{ fontFamily: 'monospace', fontSize: 12, lineHeight: 1.5 }} spellCheck={false} aria-label="ForgePipe script" />
        <button className="primary" onClick={() => runPipeSource(pipeText)}><Play size={16} />Run script → scene</button>
        <div className="row">
          <button className="small" onClick={() => { const b = new Blob([pipeText], { type: 'text/plain' }); const url = URL.createObjectURL(b); const a = document.createElement('a'); a.href = url; a.download = 'blendforge-script.pipe'; a.click(); URL.revokeObjectURL(url); }}>Download .pipe</button>
          <button className="small" onClick={() => pipeFileRef.current?.click()}>Open script…</button>
          <input ref={pipeFileRef} type="file" accept=".pipe,.txt,text/plain" style={{ display: 'none' }} aria-hidden tabIndex={-1} onChange={async e => { const f = e.target.files?.[0]; if (f) { setPipeText(await f.text()); setPipeLog([`Loaded "${f.name}" — press Run to build it.`]); } e.target.value = ''; }} />
        </div>
        <label>Sample scripts</label>
        <div className="row">{Object.keys(PIPE_SAMPLES).map(n => <button key={n} className="small" onClick={() => setPipeText(PIPE_SAMPLES[n])}>{n}</button>)}</div>
        {pipeLog.length > 0 && <div className="card" style={{ fontFamily: 'monospace', fontSize: 11.5, lineHeight: 1.6, maxHeight: 230, overflowY: 'auto' }}>
          {pipeLog.map((l, i) => <div key={i} style={{ color: l.startsWith('✗') ? '#fca5a5' : l.startsWith('assert') || l.startsWith('✓') ? '#86efac' : 'inherit' }}>{l}</div>)}
        </div>}
      </Section>
      <Section title="Language card" icon={ScrollText}>
        <div className="card smalltxt" style={{ lineHeight: 1.75, fontFamily: 'monospace', fontSize: 11.5 }}>
          box(w,h,d) · sphere(r) · cyl(r,h) · cone(r,h)<br />
          rod(x1,y1,z1,x2,y2,z2,r)<br />
          | move(x,y,z) · lift(dy) · rot(x,y,z) · scale(s)<br />
          | twist(deg[,axis]) · mirror(x|y|z) — copy reflected across the axis=0 plane<br />
          | subdiv(n) · decimate(f) · smooth(p,a) · repair()<br />
          | shell(t) · inflate(a) · flatten(band)<br />
          | bevel(sel,a) · extrude(sel,a) · inset(sel,a) · spin(sel,deg,steps)<br />
          selectors: top · bottom · sides · vertical · horizontal · front · back · left · right · rim · all<br />
          | union(p) · cut(p) · intersect(p) · merge(p)<br />
          | pattern_linear(n,dx,dy,dz) · pattern_radial(n,axis) · pattern_grid(nx,nz,dx,dz)<br />
          | mat("#hex" | steel/gold/copper/plastic/neon/wood/clay)<br />
          assert volume(p) &gt; 1 · size_x/y/z(p) · tris(p) · verts(p)<br />
          assert watertight(p) · grounded(p)<br />
          show(part) · log("…") · comments start with #
        </div>
        <div className="hint">Outputs land in the scene as ordinary editable objects — keep modelling after running a script.</div>
      </Section>
    </>
  );
  const panelModel = () => (
    <>
      <Section title="Selected object" icon={Crosshair}>
        {sel ? <div className="card">
          <input value={sel.name} onChange={e => updateObject(sel.id, { name: e.target.value })} aria-label="Object name" />
          <div className="row">
            <button className="small" onClick={() => updateObject(sel.id, { visible: !sel.visible })}>{sel.visible ? <Eye size={15} /> : <EyeOff size={15} />}{sel.visible ? 'Visible' : 'Hidden'}</button>
            <button className="small" onClick={() => updateObject(sel.id, { locked: !sel.locked })}>{sel.locked ? <Lock size={15} /> : <LockOpen size={15} />}{sel.locked ? 'Locked' : 'Lock'}</button>
            <button className="small" onClick={() => duplicateSubtree(sel.id)}><Copy size={15} />Duplicate</button>
            <button className="small danger" onClick={() => { deleteObjects([sel.id]); toast('Deleted ' + sel.name); }}><Trash2 size={15} />Delete</button>
          </div>
          <div className="row">
            <button className="small" onClick={() => apiRef.current?.frame(sel.id)}><Scan size={15} />Frame</button>
            <button className="small" onClick={() => setMode('object')}>Object mode</button>
          </div>
          <Vec3Editor label="Location" value={sel.position} onChange={v => updateObject(sel.id, { position: v })} />
          <Vec3Editor label="Rotation°" value={sel.rotation} onChange={v => updateObject(sel.id, { rotation: v })} />
          <Vec3Editor label="Scale" value={sel.scale} step={0.05} onChange={v => updateObject(sel.id, { scale: v })} />
          <label>Parent</label>
          <div className="row">
            <select value={sel.parentId ?? ''} onChange={e => setParentKeepWorld(sel.id, e.target.value || undefined)}>
              <option value="">None (scene root)</option>
              {project.objects.filter(o => o.id !== sel.id && !descendantsOf(project.objects, sel.id).includes(o.id)).map(o => <option key={o.id} value={o.id}>{o.name} ({o.kind})</option>)}
            </select>
          </div>
          <div className="smalltxt">{sel.kind}{selStats ? ` · ${selStats.verts} verts · ${selStats.faces} faces · ${selStats.tris} tris · ${selStats.watertight ? 'watertight' : selStats.nonManifold + ' open/non-manifold edges'}` : sel.light ? ` · ${sel.light.type} light` : sel.camera ? ` · fov ${sel.camera.fov}°` : sel.kind === 'bone' ? ` · bone${sel.parentId ? ' · child of ' + (project.objects.find(o => o.id === sel.parentId)?.name ?? '') : ''}` : ''}</div>
          {sel.kind === 'light' && sel.light && <div className="card">
            <SliderRow label="Intensity" value={sel.light.intensity} min={0} max={8} step={0.05} onChange={(v: number) => updateObject(sel.id, { light: { ...sel.light!, intensity: v } })} />
            {sel.light.type !== 'point' && <SliderRow label={sel.light.type === 'sun' ? 'Angle (softness)' : 'Spot angle'} value={sel.light.type === 'sun' ? sel.light.angle * 10 : sel.light.angle} min={0.05} max={1.4} step={0.01} onChange={(v: number) => updateObject(sel.id, { light: { ...sel.light!, angle: sel.light.type === 'sun' ? v / 10 : v } })} fmt={(v: number) => sel.light!.type === 'sun' ? v.toFixed(1) : v.toFixed(2) + ' rad'} />}
            <SliderRow label="Distance" value={sel.light.distance} min={0} max={40} step={0.5} onChange={(v: number) => updateObject(sel.id, { light: { ...sel.light!, distance: v } })} fmt={(v: number) => v === 0 ? '∞' : v.toFixed(0)} />
            <Toggle label="Cast shadow" checked={sel.light.shadow} onChange={(v: boolean) => updateObject(sel.id, { light: { ...sel.light!, shadow: v } })} />
          </div>}
          {sel.kind === 'camera' && sel.camera && <div className="card">
            <SliderRow label="Field of view" value={sel.camera.fov} min={15} max={100} step={1} onChange={(v: number) => updateObject(sel.id, { camera: { ...sel.camera!, fov: v } })} fmt={(v: number) => v.toFixed(0) + '°'} />
            <button onClick={() => setPilotCameraId(pilotCameraId === sel.id ? null : sel.id)}><Camera size={16} />{pilotCameraId === sel.id ? 'Exit camera view' : 'Look through this camera'}</button>
          </div>}
        </div> : <div className="card"><div className="hint">Nothing selected. Tap an object in the viewport or in the outliner below. Add something from the grid — everything here is editable.</div></div>}
      </Section>
      <Section title="Outliner" icon={Layers}>
        <input placeholder="Search objects…" value={outlinerQuery} onChange={e => setOutlinerQuery(e.target.value)} />
        <div className="outliner">
          {outlineList.map(o => { const Icon = kindIcon(o); return (
            <button key={o.id} className={'orow' + (o.id === selectedId ? ' active' : '')} onClick={() => selectObject(o.id)}>
              <Icon size={16} /><span className="nm">{o.name}</span><span className="smalltxt">{o.kind}</span>
              <span className="mini" role="button" aria-label="Toggle visibility" onClick={e => { e.stopPropagation(); updateObject(o.id, { visible: !o.visible }, 'force'); }}>{o.visible ? <Eye size={15} /> : <EyeOff size={15} />}</span>
            </button>); })}
          {!outlineList.length && <div className="hint">No objects match.</div>}
        </div>
        <div className="row">
          <button className="small" onClick={() => { if (project.objects[0]) selectObject(project.objects[0].id); }}><Check size={15} />Select first</button>
          <button className="small" onClick={() => setSelectedId(null)}>Deselect</button>
        </div>
      </Section>
      <Section title="Add primitive" icon={Plus}>
        <div className="grid4">
          {PRIMITIVES.slice(0, 9).map((p, i) => { const Icon = p.icon; return <button key={i} className="toolbtn" onClick={() => addPrimitive(p.kind)}><Icon size={22} />{p.label}</button>; })}
        </div>
        <div className="grid2">
          <button onClick={() => addObjects([defaultSun()])}><Sun size={17} />Sun light</button>
          <button onClick={() => { const c = defaultCamera(); addObjects([c]); }}><Camera size={17} />Camera</button>
          <button onClick={() => addObjects([makeObject({ name: 'Empty', kind: 'empty' })])}><Folder size={17} />Empty group</button>
          <button onClick={() => addObjects([groundPlane()])}><Square size={17} />Ground plane</button>
        </div>
        <div className="hint">Tip: type “add a house” in the AI assistant chat for whole objects (chair, robot, rocket…).</div>
      </Section>
      <Section title="Insert assets" icon={Cuboid}>
        <div className="grid4">
          {Object.keys(ASSET_BUILDERS).map(k => <button key={k} className="toolbtn" onClick={() => { const objs = ASSET_BUILDERS[k]([0, 0, 0]); addObjects(objs); toast(k + ' inserted — tap Frame to see it'); }}><Box size={20} />{k.replace(/Objects$/, '')}</button>)}
        </div>
      </Section>
      <Section title="Curves & text" icon={Spline}>
        <div className="grid3">
          <button onClick={() => addCurvePreset('s')}><Spline size={16} />S-curve</button>
          <button onClick={() => addCurvePreset('circle')}><Circle size={16} />Ring</button>
          <button onClick={() => addCurvePreset('wave')}><Waves size={16} />Wave</button>
        </div>
        {sel?.curve && <div className="card">
          <div className="smalltxt">Editing curve: <b>{sel.name}</b> — changes rebuild the tube mesh live.</div>
          <SliderRow label="Bevel radius" value={sel.curve.bevel} min={0.01} max={0.4} step={0.005} onChange={(v: number) => rebuildCurve(sel.id, { bevel: v })} fmt={(v: number) => v.toFixed(3)} />
          <SliderRow label="Resolution (segments/pt)" value={sel.curve.resolution} min={1} max={24} step={1} onChange={(v: number) => rebuildCurve(sel.id, { resolution: Math.round(v) })} fmt={(v: number) => String(Math.round(v))} />
          <Toggle label="Closed loop" checked={sel.curve.closed} onChange={(v: boolean) => rebuildCurve(sel.id, { closed: v })} />
          <Toggle label="Polyline (straight segments)" checked={sel.curve.mode === 'poly'} onChange={(v: boolean) => rebuildCurve(sel.id, { mode: v ? 'poly' : 'spline' })} />
          <div className="hint">Tip: convert a curve to a plain mesh anytime with Join/Boolean tools — it stays fully editable either way.</div>
        </div>}
        <label>3D text</label>
        <input value={textContent} onChange={e => setTextContent(e.target.value)} placeholder="Text to build…" />
        <SliderRow label="Font size" value={textSize} min={0.1} max={2} step={0.05} onChange={setTextSize} />
        <SliderRow label="Extrusion depth" value={textDepth} min={0} max={0.6} step={0.01} onChange={setTextDepth} />
        <button className="primary" onClick={addTextObj}><TypeIcon size={16} />Add 3D text</button>
        {sel?.textData && <div className="card">
          <div className="smalltxt">Text object: <b>{sel.name}</b></div>
          <input value={sel.textData.content} onChange={e => updateObject(sel.id, { textData: { ...sel.textData!, content: e.target.value } })} />
          <SliderRow label="Size" value={sel.textData.size} min={0.1} max={2} step={0.05} onChange={(v: number) => updateObject(sel.id, { textData: { ...sel.textData!, size: v } })} />
          <SliderRow label="Depth" value={sel.textData.depth} min={0} max={0.6} step={0.01} onChange={(v: number) => updateObject(sel.id, { textData: { ...sel.textData!, depth: v } })} />
          <button onClick={() => rebuildText(sel.id)}>Rebuild text mesh</button>
        </div>}
      </Section>
      {sel?.kind === 'mesh' && sel.mesh && <>
        <Section title="Boolean & repair" icon={SquareDashed}>
          <div className="hint">Boolean runs a voxel-exact solver against another mesh in world space. Park cutter pieces where you want them, apply, then delete the cutter.</div>
          <label>Partner mesh</label>
          <select value={boolTargetId} onChange={e => setBoolTargetId(e.target.value)}>
            <option value="">First other mesh in scene</option>
            {project.objects.filter(o => o.id !== sel.id && o.kind === 'mesh' && o.mesh).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <div className="row">
            {(['union', 'difference', 'intersect'] as const).map(op => <button key={op} className={boolOp === op ? 'active' : ''} onClick={() => setBoolOp(op)}>{op === 'union' ? 'Union' : op === 'difference' ? 'Difference (cut)' : 'Intersect'}</button>)}
          </div>
          <SliderRow label="Voxel resolution" value={boolRes} min={16} max={72} step={2} onChange={(v: number) => setBoolRes(Math.round(v))} fmt={(v: number) => String(Math.round(v))} />
          <button className="primary" onClick={applyBooleanOp}><Scissors size={16} />Apply boolean to {sel.name}</button>
          <div className="row">
            <button onClick={() => applyMeshOp(sel.id, m => fillHoles(m), 'Boundary holes filled')}>Fill holes</button>
            <button onClick={() => applyMeshOp(sel.id, m => weldMesh(m, 1e-4), 'Mesh welded (watertight check in Print tab)')}>Weld</button>
          </div>
          <SliderRow label="Spin angle" value={spinAngle} min={-360} max={360} step={5} onChange={setSpinAngle} fmt={(v: number) => v.toFixed(0) + '°'} />
          <SliderRow label="Spin steps" value={spinSteps} min={2} max={32} step={1} onChange={(v: number) => setSpinSteps(Math.round(v))} fmt={(v: number) => String(Math.round(v))} />
          <button disabled={editSelection.face === null} onClick={() => {
            if (editSelection.face === null || !sel.mesh) return;
            const f = sel.mesh.faces[editSelection.face];
            const c = f.reduce((a, vi) => [a[0] + sel.mesh!.vertices[vi][0], a[1] + sel.mesh!.vertices[vi][1], a[2] + sel.mesh!.vertices[vi][2]], [0, 0, 0] as Vec3).map(x => x / f.length) as Vec3;
            applyMeshOp(sel.id, m => spinFaces(m, [editSelection.face!], [0, 0, 1], c, spinAngle, spinSteps), 'Face spun ' + spinAngle + '° around its centre');
          }}><Repeat size={16} />Spin selected face</button>
        </Section>
        <Section title="Mesh editing" icon={SquareDashed}>
          <div className="segwrap" style={{ display: 'flex' }}>
            {(['object', 'vertex', 'edge', 'face'] as const).map(m => <button key={m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)} style={{ flex: 1 }}>{m[0].toUpperCase() + m.slice(1)}</button>)}
          </div>
          <div className="card">
            <div className="smalltxt">{mode === 'object' ? 'Object mode: select whole objects.' : mode === 'vertex' ? `Vertex mode — drag vertices to move. Selected: ${editSelection.vertices.length}` : mode === 'edge' ? `Edge mode — tap an edge. Selected: ${editSelection.edge ?? 'none'}` : `Face mode — tap a face. Selected: ${editSelection.face ?? 'none'}`}</div>
            <SliderRow label="Extrude" value={extrudeAmt} min={-1} max={1} step={0.02} onChange={setExtrudeAmt} />
            <button onClick={() => { if (editSelection.face === null) { toast('Tap a face in Face mode first');_safetySetMode('face'); return; } applyMeshOp(sel.id, m => extrudeFace(m, editSelection.face!, extrudeAmt), 'Face extruded'); }}><Maximize2 size={16} />Extrude face</button>
            <SliderRow label="Inset" value={insetAmt} min={0.02} max={0.6} step={0.01} onChange={setInsetAmt} />
            <div className="row">
              <button onClick={() => { if (editSelection.face === null) { toast('Tap a face in Face mode first'); setMode('face'); return; } applyMeshOp(sel.id, m => insetFace(m, editSelection.face!, insetAmt), 'Face inset'); }}>Inset face</button>
              <button onClick={() => { if (editSelection.face === null) { toast('Tap a face in Face mode first'); setMode('face'); return; } applyMeshOp(sel.id, m => bevelFace(m, editSelection.face!, bevelAmt), 'Face bevelled (inset + raise)'); }}><Gem size={16} />Bevel face</button>
            </div>
            <SliderRow label="Bevel amount" value={bevelAmt} min={0.02} max={0.4} step={0.01} onChange={setBevelAmt} />
            <div className="row">
              <button onClick={() => applyMeshOp(sel.id, m => subdivideMesh(m, 1, editSelection.face !== null ? new Set([editSelection.face]) : undefined), editSelection.face !== null ? 'Face loop-cut (subdivided)' : 'Loop cut: all faces subdivided at midpoints')}>Loop cut</button>
              <button onClick={() => applyMeshOp(sel.id, m => subdivideMesh(m, 1), 'Mesh subdivided ×2 density')}>Subdivide</button>
            </div>
            <div className="row">
              <button onClick={() => { if (editSelection.face === null) { toast('Tap Face A first'); setMode('face'); return; } setBridgeA(editSelection.face); toast('Face A marked (' + editSelection.face + ') — tap another face, then Bridge'); }}>Mark bridge A</button>
              <button disabled={bridgeA === null || editSelection.face === null || bridgeA === editSelection.face} onClick={() => { applyMeshOp(sel.id, m => bridgeFaces(m, bridgeA!, editSelection.face!), 'Faces bridged'); setBridgeA(null); }}>Bridge A→B</button>
            </div>
            <div className="row">
              <button disabled={editSelection.vertices.length < 2} onClick={() => applyMeshOp(sel.id, m => mergeVertices(m, editSelection.vertices), 'Vertices merged to their midpoint')}>Merge vertices ({editSelection.vertices.length})</button>
              <button onClick={() => applyMeshOp(sel.id, m => weldMesh(m), 'Duplicate vertices welded')}>Weld all</button>
            </div>
            <div className="row">
              <button className="danger" disabled={(mode === 'vertex' && !editSelection.vertices.length) || (mode === 'face' && editSelection.face === null) || (mode === 'edge' && !editSelection.edge)} onClick={() => {
                const m = mode; const nextSel = { vertices: [] as number[], face: null as number | null, edge: null as string | null };
                applyMeshOp(sel.id, mm => deleteElement(mm, m === 'object' ? 'face' : m, m === 'vertex' ? editSelection.vertices : m === 'face' ? [editSelection.face!] : m === 'edge' ? [editSelection.edge!] : []), 'Deleted ' + m + ' element');
                setEditSelection(nextSel);
              }}><Trash2 size={16} />Delete {mode === 'object' ? 'face' : mode}</button>
              <button onClick={() => applyMeshOp(sel.id, m => flipNormals(m), 'Normals flipped (inside-out)')}>Flip normals</button>
            </div>
            <div className="row">
              <button onClick={() => applyMeshOp(sel.id, m => removeLoose(m), 'Loose (unused) vertices removed')}>Remove loose verts</button>
              <button onClick={() => applyMeshOp(sel.id, m => relaxMesh(m, 4, 0.35), 'Mesh relaxed/smoothed')}>Relax mesh</button>
            </div>
            <button onClick={() => {
              const parts = separateLoose(cloneMesh(sel.mesh!));
              if (parts.length < 2) { toast('Mesh is already one connected piece'); return; }
              const frags = parts.map((p, i) => makeObject({ name: sel.name + ' part ' + (i + 1), kind: 'mesh', mesh: p, position: [...sel.position] as Vec3, rotation: [...sel.rotation] as Vec3, scale: [...sel.scale] as Vec3, material: clone(sel.material), smoothShading: sel.smoothShading }));
              updateProject(pp => { pp.objects = [...pp.objects.filter(o => o.id !== sel.id), ...frags]; return pp; }, 'force');
              if (frags[0]) setSelectedId(frags[0].id);
              toast('Separated into ' + frags.length + ' connected parts');
            }}>Separate loose parts</button>
            <Toggle label="Smooth shading" checked={sel.smoothShading} onChange={(v: boolean) => updateObject(sel.id, { smoothShading: v }, 'force')} />
          </div>
        </Section>
        <Section title="Modifiers" icon={Layers}>
          <div className="card">
            <Toggle label="Subdivision Surface" checked={!!sel.modifiers?.subdiv} onChange={(v: boolean) => updateObject(sel.id, { modifiers: { ...sel.modifiers!, subdiv: v } }, 'force')} />
            {sel.modifiers?.subdiv && <SliderRow label="Levels" value={sel.modifiers.subdivLevels} min={1} max={3} step={1} onChange={(v: number) => updateObject(sel.id, { modifiers: { ...sel.modifiers!, subdivLevels: Math.round(v) } }, 'force')} fmt={(v: number) => String(Math.round(v))} />}
            <div className="row">
              <Toggle label="Mirror X" checked={!!sel.modifiers?.mirrorX} onChange={(v: boolean) => updateObject(sel.id, { modifiers: { ...sel.modifiers!, mirrorX: v } }, 'force')} />
              <Toggle label="Mirror Y" checked={!!sel.modifiers?.mirrorY} onChange={(v: boolean) => updateObject(sel.id, { modifiers: { ...sel.modifiers!, mirrorY: v } }, 'force')} />
              <Toggle label="Mirror Z" checked={!!sel.modifiers?.mirrorZ} onChange={(v: boolean) => updateObject(sel.id, { modifiers: { ...sel.modifiers!, mirrorZ: v } }, 'force')} />
            </div>
            <SliderRow label="Array count" value={sel.modifiers?.arrayCount ?? 1} min={1} max={12} step={1} onChange={(v: number) => updateObject(sel.id, { modifiers: { ...sel.modifiers!, arrayCount: Math.round(v) } })} fmt={(v: number) => String(Math.round(v))} />
            <Vec3Editor label="Array offset" value={sel.modifiers?.arrayOffset ?? [0, 0, 0]} onChange={v => updateObject(sel.id, { modifiers: { ...sel.modifiers!, arrayOffset: v } })} />
            <SliderRow label="Solidify" value={sel.modifiers?.solidify ?? 0} min={-0.3} max={0.3} step={0.01} onChange={(v: number) => updateObject(sel.id, { modifiers: { ...sel.modifiers!, solidify: v } })} />
            <Toggle label="Wireframe overlay" checked={!!sel.modifiers?.wireframe} onChange={(v: boolean) => updateObject(sel.id, { modifiers: { ...sel.modifiers!, wireframe: v } }, 'force')} />
            <div className="hint">Modifiers are live and non-destructive — toggle them off to return to the base mesh. Boolean-style combinations for now: join meshes and sculpt the seams, or use Mirror/Array/Subdiv stacks.</div>
          </div>
        </Section>
        <Section title="Object operations" icon={Box}>
          <div className="row">
            <button onClick={() => bakeTransformPreservingHierarchy(sel.id)}>Apply transform</button>
            <button onClick={() => updateObject(sel.id, { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, 'force')}>Reset transform</button>
          </div>
          <button onClick={() => {
            const meshes = projectRef.current.objects.filter(o => o.kind === 'mesh' && o.mesh && o.visible);
            if (meshes.length < 2) { toast('Need at least 2 visible meshes to join'); return; }
            const baked = meshes.map(o => worldBakedMesh(o, projectRef.current.objects));
            const merged = combineMeshes(baked.map(m => ({ mesh: m })));
            const ids = new Set(meshes.map(o => o.id));
            updateProject(p => { p.objects = [...p.objects.filter(o => !ids.has(o.id)), makeObject({ name: sel.name + ' (joined)', kind: 'mesh', mesh: merged, material: clone(sel.material), smoothShading: sel.smoothShading })]; return p; }, 'force');
            toast('Joined ' + meshes.length + ' meshes into one (world transforms baked; undo restores)');
          }}>Join all visible meshes into selected</button>
        </Section>
      </>}
    </>
  );
  function _safetySetMode(m: string) { setMode(m); }
  const panelSculpt = () => (
    <>
      <Section title="Brush" icon={Brush}>
        {!sel?.mesh ? <div className="hint">Select a mesh object first (a sphere subdivides beautifully).</div> : <>
          <div className="grid4">
            {SCULPT_TOOLS.map(t => { const Icon = t.icon; return <button key={t.id} className={'toolbtn' + (sculptTool === t.id && mode === 'sculpt' ? ' active' : '')} onClick={() => { setSculptTool(t.id); setMode('sculpt'); }}><Icon size={21} />{t.label}</button>; })}
          </div>
          <SliderRow label="Brush radius" value={settings.brushRadius} min={0.15} max={2.5} step={0.05} onChange={(v: number) => updateSettings({ brushRadius: v })} fmt={(v: number) => v.toFixed(2)} />
          <SliderRow label="Strength" value={settings.brushStrength} min={0.05} max={1.5} step={0.05} onChange={(v: number) => updateSettings({ brushStrength: v })} fmt={(v: number) => v.toFixed(2)} />
          <Toggle label="Mirror brush on X (symmetry)" checked={settings.sculptSymmetryX} onChange={(v: boolean) => updateSettings({ sculptSymmetryX: v })} />
          <Toggle label="Mirror brush on Y" checked={settings.sculptSymmetryY ?? false} onChange={(v: boolean) => updateSettings({ sculptSymmetryY: v })} />
          <Toggle label="Mirror brush on Z" checked={settings.sculptSymmetryZ ?? false} onChange={(v: boolean) => updateSettings({ sculptSymmetryZ: v })} />
          <div className="hint">Drag on the model with one finger to sculpt (stylus pressure respected). Two fingers orbit/pinch. Sculpting edits the real mesh vertices.</div>
          <div className="row">
            <button onClick={() => { setMode('sculpt'); toast('Sculpt mode: drag on the model'); }}>Start sculpting</button>
            <button onClick={() => setMode('object')}>Done</button>
          </div>
        </>}
      </Section>
      {sel?.mesh && <>
        <Section title="Mesh density" icon={Layers}>
          <div className="row">
            <button onClick={() => applyMeshOp(sel.id, m => subdivideMesh(m, 1), 'Subdivided — sculpting will be smoother')}>Subdivide ×2 for sculpting</button>
            <button onClick={() => applyMeshOp(sel.id, m => relaxMesh(m, 6, 0.4), 'Relaxed/smoothed geometry')}>Relax (smooth)</button>
          </div>
          <SliderRow label="Decimate to (% verts)" value={decimateTarget} min={10} max={90} step={5} onChange={setDecimateTarget} fmt={(v: number) => v.toFixed(0) + '%'} />
          <button onClick={() => applyMeshOp(sel.id, m => decimateMesh(m, Math.max(20, Math.floor(m.vertices.length * decimateTarget / 100))), `Decimated to ~${decimateTarget}% of vertices`)}>Decimate (retopo)</button>
          <button onClick={() => {
            applyMeshOp(sel.id, m => relaxMesh(decimateMesh(subdivideMesh(m, 1), Math.max(24, Math.floor(m.vertices.length * 0.7))), 3, 0.3), 'AI Remesh: subdivided, re-targeted and relaxed');
          }}><Sparkles size={16} />AI Remesh (density-normalise)</button>
        </Section>
        <Section title="Mask" icon={SquareDashed}>
          <div className="hint">Mask brush protects regions. Masked vertices barely move under other brushes.</div>
          <div className="row">
            <button onClick={() => { setSculptTool('mask'); setMode('sculpt'); }}>Paint mask</button>
            <button onClick={() => updateObject(sel.id, { mask: sel.mesh!.vertices.map(() => 0) }, 'force')}>Clear mask</button>
            <button onClick={() => updateObject(sel.id, { mask: (sel.mask ?? sel.mesh!.vertices.map(() => 0)).map(v => 1 - v) }, 'force')}>Invert mask</button>
          </div>
        </Section>
        <Section title="Sculpt layers" icon={Layers}>
          <button onClick={() => {
            const entry = { id: uid('L'), name: 'Layer ' + ((layers[sel.id]?.length ?? 0) + 1), mesh: cloneMesh(sel.mesh!), mask: sel.mask ? [...sel.mask] : undefined };
            setLayers(l => ({ ...l, [sel.id]: [...(l[sel.id] ?? []), entry] }));
            toast('Captured sculpt layer snapshot');
          }}><Plus size={16} />Capture current state as layer</button>
          {(layers[sel.id] ?? []).map(l => (
            <div key={l.id} className="row card" style={{ padding: 8 }}>
              <span style={{ flex: 1 }}>{l.name} · {l.mesh.vertices.length} verts</span>
              <button className="small" onClick={() => onMeshCommit(sel.id, cloneMesh(l.mesh), l.mask ? [...l.mask] : undefined)}>Restore</button>
              <button className="small danger" onClick={() => setLayers(prev => ({ ...prev, [sel.id]: (prev[sel.id] ?? []).filter(x => x.id !== l.id) }))}><Trash2 size={14} /></button>
            </div>
          ))}
          <div className="hint">Layers are full mesh snapshots stored per object — restore any of them instantly.</div>
        </Section>
      </>}
    </>
  );
  const panelMaterial = () => {
    const mat = sel?.material;
    return (<>
      <Section title="Material" icon={Palette}>
        {!sel?.mesh || !mat ? <div className="hint">Select a mesh object to edit its PBR material.</div> : <div className="card">
          <div className="row"><input type="color" value={mat.color} onChange={e => updateObject(sel.id, { material: { ...mat, color: e.target.value } })} style={{ flex: '0 0 64px' }} /><input value={mat.color} onChange={e => updateObject(sel.id, { material: { ...mat, color: e.target.value } })} /></div>
          <SliderRow label="Metallic" value={mat.metallic} min={0} max={1} step={0.01} onChange={(v: number) => updateObject(sel.id, { material: { ...mat, metallic: v } })} />
          <SliderRow label="Roughness" value={mat.roughness} min={0} max={1} step={0.01} onChange={(v: number) => updateObject(sel.id, { material: { ...mat, roughness: v } })} />
          <SliderRow label="Clearcoat (car-paint gloss)" value={(mat as any).clearcoat ?? 0} min={0} max={1} step={0.01} onChange={(v: number) => updateObject(sel.id, { material: { ...mat, clearcoat: v } as any })} />
          <div className="row"><span className="smalltxt" style={{ flex: '0 0 90px' }}>Emission</span><input type="color" value={mat.emission} onChange={e => updateObject(sel.id, { material: { ...mat, emission: e.target.value } })} style={{ flex: '0 0 64px' }} /><span style={{ flex: 1 }} /></div>
          <SliderRow label="Emission glow" value={mat.emissionIntensity} min={0} max={4} step={0.05} onChange={(v: number) => updateObject(sel.id, { material: { ...mat, emissionIntensity: v } })} />
          <SliderRow label="Opacity" value={mat.opacity} min={0.05} max={1} step={0.01} onChange={(v: number) => updateObject(sel.id, { material: { ...mat, opacity: v } })} />
          <SliderRow label="Env reflection" value={mat.envMapIntensity} min={0} max={2} step={0.05} onChange={(v: number) => updateObject(sel.id, { material: { ...mat, envMapIntensity: v } })} />
          <SliderRow label="Bump strength" value={mat.bumpScale} min={0} max={1} step={0.01} onChange={(v: number) => updateObject(sel.id, { material: { ...mat, bumpScale: v } })} />
        </div>}
      </Section>
      {sel?.mesh && mat && <>
        <Section title="Procedural texture" icon={Grid3x3}>
          <div className="grid4">
            {(['none', 'checker', 'stripes', 'noise', 'brick', 'wood', 'windows', 'road'] as const).map(k => (
              <button key={k} className={mat.textureKind === k ? 'active' : ''} onClick={() => updateObject(sel.id, { material: { ...mat, textureKind: k } }, 'force')}>{k === 'none' ? 'None' : k[0].toUpperCase() + k.slice(1)}</button>
            ))}
          </div>
          <SliderRow label="Texture repeat" value={mat.textureScale} min={1} max={16} step={1} onChange={(v: number) => updateObject(sel.id, { material: { ...mat, textureScale: Math.round(v) } })} fmt={(v: number) => String(Math.round(v)) + '×'} />
          <div className="row">
            <button onClick={() => openImport('texture')}><ImageIcon size={16} />Import texture image…</button>
            <button onClick={() => applyMeshOp(sel.id, m => assignBoxUVs(cloneMesh(m)), 'Box-projected UVs generated')}>Box unwrap UV</button>
          </div>
          <div className="hint">Procedural textures are generated on-device (no uploads). Bump uses the same map — raise Bump for relief.</div>
        </Section>
        <Section title="Texture painting" icon={Brush}>
          <Toggle label="Paint directly on model" checked={mode === 'paint'} onChange={(v: boolean) => setMode(v ? 'paint' : 'object')} />
          <div className="row"><input type="color" value={paintColor} onChange={e => setPaintColor(e.target.value)} style={{ flex: '0 0 64px' }} /><input value={paintColor} onChange={e => setPaintColor(e.target.value)} /></div>
          <SliderRow label="Brush size" value={paintSize} min={0.008} max={0.12} step={0.004} onChange={setPaintSize} fmt={(v: number) => v.toFixed(3)} />
          <SliderRow label="Opacity" value={paintOpacity} min={0.1} max={1} step={0.05} onChange={setPaintOpacity} fmt={(v: number) => Math.round(v * 100) + '%'} />
          <div className="row">
            <button onClick={() => { apiRef.current?.clearPaint(sel.id); updateObject(sel.id, { material: { ...mat, textureKind: 'none', textureDataUrl: undefined } }, 'force'); toast('Painted texture cleared'); }}>Clear painting</button>
            <button onClick={() => {
              const url = mat.textureDataUrl;
              if (url) { const a = document.createElement('a'); a.href = url; a.download = slug(sel.name) + '-texture.png'; a.click(); }
              else toast('No painted texture yet — enable painting and draw on the model');
            }}><Download size={15} />Download texture</button>
          </div>
          <div className="hint">Painting writes into a 512² canvas texture mapped by the mesh UVs (Box unwrap first for even coverage).</div>
        </Section>
        <Section title="Material library" icon={Palette}>
          <div className="swatchrow">
            {MAT_PRESETS.map(p => (
              <button key={p.name} title={p.name} className="swatch" style={{ background: p.color }} onClick={() => { updateObject(sel.id, { material: { ...defaultMaterial(p.color), metallic: p.metallic, roughness: p.roughness, ...(p.extra ?? {}) } }, 'force'); toast(p.name + ' material applied'); }} />
            ))}
          </div>
          <div className="grid4">{MAT_PRESETS.map(p => <button key={p.name + 't'} className="small" onClick={() => updateObject(sel.id, { material: { ...defaultMaterial(p.color), metallic: p.metallic, roughness: p.roughness, ...(p.extra ?? {}) } }, 'force')}>{p.name}</button>)}</div>
        </Section>
      </>}
    </>);
  };
  const panelAnimate = () => {
    const keysByObj = new Map<string, BFProject['keyframes']>();
    project.keyframes.forEach(k => { if (!keysByObj.has(k.objectId)) keysByObj.set(k.objectId, []); keysByObj.get(k.objectId)!.push(k); });
    return (<>
      <Section title="Timeline" icon={Film}>
        <div className="row">
          <button onClick={() => setPlaying(false)}><Pause size={17} />Stop</button>
          <button className={playing ? 'active' : 'primary'} onClick={() => setPlaying(!playing)}>{playing ? <Pause size={17} /> : <Play size={17} />}{playing ? 'Pause' : 'Play'}</button>
          <button onClick={() => updateProject(p => { p.currentFrame = 1; return p; }, 'none')}><Repeat size={16} />Frame 1</button>
          <Toggle label="Loop" checked={project.loop} onChange={(v: boolean) => updateProject(p => { p.loop = v; return p; }, 'force')} />
        </div>
        <input type="range" min={1} max={project.durationFrames} step={1} value={project.currentFrame} onChange={e => setProject({ ...projectRef.current, currentFrame: parseInt(e.target.value) })} />
        <div className="row">
          <span className="smalltxt">Key interpolation:</span>
          {(['linear', 'smooth', 'step'] as const).map(m => <button key={m} className={keyInterp === m ? 'active' : ''} onClick={() => setKeyInterp(m)}>{m[0].toUpperCase() + m.slice(1)}</button>)}
        </div>
        <div className="row">
          <span className="pill mono">Frame {project.currentFrame} / {project.durationFrames}</span>
          <span className="pill mono">{project.keyframes.length} keys</span>
        </div>
        <SliderRow label="Duration (frames)" value={project.durationFrames} min={12} max={600} step={1} onChange={(v: number) => updateProject(p => { p.durationFrames = Math.round(v); if (p.currentFrame > p.durationFrames) p.currentFrame = p.durationFrames; return p; }, 'force')} fmt={(v: number) => String(Math.round(v))} />
        <label>FPS</label>
        <div className="row">{[12, 24, 30, 60].map(f => <button key={f} className={project.fps === f ? 'active' : ''} onClick={() => updateProject(p => { p.fps = f; return p; }, 'force')}>{f}</button>)}</div>
      </Section>
      <Section title="Keyframes" icon={Clock}>
        <div className="hint">Pose the selected object (or scrub the playhead), then insert. Keys store the object's current on-screen transform.</div>
        <div className="grid2">
          <button onClick={() => insertKeyframe(['location'])}><Move size={16} />Location</button>
          <button onClick={() => insertKeyframe(['rotation'])}><RotateCw size={16} />Rotation</button>
          <button onClick={() => insertKeyframe(['scale'])}><Maximize2 size={16} />Scale</button>
          <button className="primary" onClick={() => insertKeyframe(['location', 'rotation', 'scale'])}><Check size={16} />All channels</button>
        </div>
        <div className="row">
          <button className="danger" onClick={() => { if (!sel) { toast('Select an object'); return; } updateProject(p => { p.keyframes = p.keyframes.filter(k => !(k.objectId === sel.id && k.frame === p.currentFrame)); return p; }, 'force'); toast('Keys at this frame deleted'); }}>Delete keys @ frame</button>
          <button className="danger" onClick={() => { if (!sel) { toast('Select an object'); return; } updateProject(p => { p.keyframes = p.keyframes.filter(k => k.objectId !== sel.id); return p; }, 'force'); toast('All keys for ' + sel.name + ' deleted'); }}>Delete all keys</button>
        </div>
        <button className="danger" onClick={() => updateProject(p => { p.keyframes = []; return p; }, 'force')}>Delete every keyframe in scene</button>
      </Section>
      <Section title="Motion presets" icon={WandSparkles}>
        <div className="grid2">
          <button onClick={() => motionPreset('bounce')}><Zap size={16} />Bounce</button>
          <button onClick={() => motionPreset('wave')}><Waves size={16} />Wave (all meshes)</button>
          <button onClick={() => motionPreset('spin')}><RotateCw size={16} />Spin 360°</button>
          <button onClick={() => motionPreset('float')}><Cloud size={16} />Float bob</button>
        </div>
        <Toggle label="Motion trails (ghost copies while playing)" checked={trails} onChange={setTrails} />
        <Toggle label="Motion paths (onion trajectory lines)" checked={motionPaths} onChange={setMotionPaths} />
        <div className="hint">Presets target the selected mesh, or every mesh when none is selected. Scrub the timeline to preview poses.</div>
      </Section>
      <Section title="Animation clips & generation" icon={Layers}>
        <label>Clip name</label>
        <input value={clipName} onChange={e => setClipName(e.target.value)} />
        <div className="row">
          <button className="primary" onClick={saveClip}><Save size={16} />Save clip (selected object)</button>
        </div>
        <div className="hint">Clips snapshot keyframes so you can reuse a walk, wave or camera move across objects and projects. Applying a clip replaces keys for the same objects.</div>
        <div className="outliner" style={{ maxHeight: 180 }}>
          {(project.clips ?? []).map(c => (
            <div key={c.id} className={'orow' + (activeClipId === c.id ? ' active' : '')} style={{ padding: '6px 8px' }}>
              <Film size={15} /><span className="nm">{c.name}</span><span className="smalltxt">{c.keys.length} keys</span>
              <button className="small" onClick={() => applyClip(c.id)}>Apply</button>
              <button className="small danger" onClick={() => deleteClip(c.id)}><Trash2 size={14} /></button>
            </div>
          ))}
          {!(project.clips ?? []).length && <div className="hint">No clips yet — pose + keyframe something, then save it here.</div>}
        </div>
        <label>Generate human motion (needs a rig from the Rig tab)</label>
        <div className="grid2">
          <button onClick={() => generateHumanAnim('walk')}><Footprints size={16} />Walk cycle</button>
          <button onClick={() => generateHumanAnim('jump')}><Zap size={16} />Jump</button>
        </div>
        <Toggle label="Show motion paths" checked={motionPaths} onChange={setMotionPaths} />
      </Section>
      <Section title="Camera animation" icon={Camera}>
        <label>Camera to pilot / keyframe</label>
        <select value={pilotCameraId ?? ''} onChange={e => setPilotCameraId(e.target.value || null)}>
          <option value="">(free orbit camera)</option>
          {project.objects.filter(o => o.kind === 'camera').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="row">
          <button onClick={() => { let c = project.objects.find(o => o.kind === 'camera'); if (!c) { c = defaultCamera(); addObjects([c]); } setTimeout(() => { setPilotCameraId(c!.id); selectObject(c!.id); }, 30); }}>Add / select camera</button>
          <button disabled={!pilotCameraId} onClick={() => insertKeyframe(['location', 'rotation'])}>Key camera pose</button>
        </div>
        <div className="hint">Select a camera object, pose it with the gizmo, pilot it, and keyframe pose — playback moves the real camera.</div>
      </Section>
      <Section title="Dope sheet" icon={Layers}>
        {project.keyframes.length === 0 ? <div className="hint">No keyframes yet — insert some above, or use a motion preset.</div> : [...keysByObj.entries()].map(([oid, keys]) => {
          const o = project.objects.find(x => x.id === oid);
          return <div key={oid} className="dope-row">
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o?.name ?? oid}</span>
            <div className="dope-track" onClick={e => { const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect(); const f = Math.max(1, Math.min(project.durationFrames, Math.round(((e.clientX - r.left) / r.width) * project.durationFrames))); setProject({ ...projectRef.current, currentFrame: f }); }}>
              {keys.map(k => <button key={k.id} className={'dope-key' + (k.frame === project.currentFrame ? ' at' : '')} style={{ left: `${(k.frame / project.durationFrames) * 100}%` }} title={`${o?.name} @ ${k.frame} (${k.channels.join(', ')})`} onClick={e => { e.stopPropagation(); setProject({ ...projectRef.current, currentFrame: k.frame }); if (o) selectObject(o.id); }} />)}
              <div className="playhead" style={{ left: `${(project.currentFrame / project.durationFrames) * 100}%` }} />
            </div>
          </div>;
        })}
      </Section>
    </>);
  };
  const panelRig = () => {
    const bones = project.objects.filter(o => o.kind === 'bone');
    const selBone = sel?.kind === 'bone' ? sel : project.objects.find(o => o.id === activeBoneId && o.kind === 'bone');
    return (<>
      <Section title="Skeleton" icon={Bone}>
        <div className="grid2">
          <button onClick={() => addRig('humanoid')}><PersonStanding size={17} />Humanoid rig</button>
          <button onClick={() => addRig('quadruped')}><Dumbbell size={17} />Quadruped rig</button>
          <button onClick={() => {
            const parent = selBone;
            const b = boneObject('Bone ' + (bones.length + 1), parent ? [parent.position[0], parent.position[1] - 0.45, parent.position[2]] : [0, 1, 0], parent?.id);
            addObjects([b]); toast('Bone added' + (parent ? ' as child of ' + parent.name : ''));
          }}><Plus size={16} />Add bone</button>
          <button disabled={!selBone} className="danger" onClick={() => { if (selBone) { updateProject(p => { p.objects.forEach(o => { if (o.parentId === selBone.id) o.parentId = selBone.parentId; }); p.objects = p.objects.filter(o => o.id !== selBone.id); p.keyframes = p.keyframes.filter(k => k.objectId !== selBone.id); return p; }, 'force'); toast('Bone deleted (children re-parented up)'); } }}>Delete bone</button>
        </div>
        <div className="hint">Templates are positioned at the selected mesh. FK: rotate bones directly. IK: select a hand/foot bone below.</div>
        <div className="outliner" style={{ maxHeight: 220 }}>
          {bones.map(b => (
            <button key={b.id} className={'orow' + ((selBone?.id === b.id) ? ' active' : '')} onClick={() => { selectObject(b.id); setActiveBoneId(b.id); }}>
              <Bone size={15} /><span className="nm">{b.parentId ? '↳ ' : ''}{b.name}</span><span className="smalltxt mono">{b.rotation.map(x => Math.round(x)).join('° ')}</span>
            </button>
          ))}
          {!bones.length && <div className="hint">No bones yet.</div>}
        </div>
      </Section>
      {selBone && <Section title="Selected bone" icon={Bone}>
        <input value={selBone.name} onChange={e => updateObject(selBone.id, { name: e.target.value })} />
        <Vec3Editor label="Location" value={selBone.position} onChange={v => updateObject(selBone.id, { position: v })} />
        <Vec3Editor label="Rotation°" value={selBone.rotation} step={5} onChange={v => updateObject(selBone.id, { rotation: v })} />
        <div className="row">
          <button onClick={() => updateObject(selBone.id, { rotation: [0, 0, 0] }, 'force')}>Reset rotation</button>
          <button onClick={() => insertKeyframe(['rotation'])}>Key rotation</button>
        </div>
      </Section>}
      <Section title="Skinning" icon={PersonStanding}>
        {!sel?.mesh ? <div className="hint">Select your character mesh, then Auto-Weights. Posing bones then deforms its vertices (linear-blend skinning).</div> : <>
          <div className="row">
            <button className="primary" onClick={autoWeightSelected}>Auto-weights (nearest bone)</button>
            <button onClick={rebindSkin}>Recapture bind pose</button>
          </div>
          <label>Weight-paint bone</label>
          <select value={activeBoneId ?? ''} onChange={e => setActiveBoneId(e.target.value || null)}>
            <option value="">Select a bone…</option>
            {bones.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <SliderRow label="Paint value" value={weightValue} min={0} max={1} step={0.05} onChange={setWeightValue} />
          <SliderRow label="Brush radius" value={settings.brushRadius} min={0.15} max={2.5} step={0.05} onChange={(v: number) => updateSettings({ brushRadius: v })} fmt={(v: number) => v.toFixed(2)} />
          <Toggle label="Weight paint mode" checked={mode === 'weight'} onChange={(v: boolean) => { if (!sel.skin) { toast('Run Auto-Weights first'); return; } if (!activeBoneId) { toast('Pick a bone to paint weights for'); return; } setMode(v ? 'weight' : 'object'); }} />
          <div className="hint">Weight paint drags on the mesh setting that bone's influence. Other brushes/modes off while painting.</div>
        </>}
      </Section>
      <Section title="Poses & cycles" icon={PersonStanding}>
        <div className="grid2">
          <button onClick={() => setBonesByName(Object.fromEntries(bones.map(b => [b.name, { rotation: [0, 0, 0] }])), 'Pose reset to bind T-pose')}>Reset pose</button>
          <button onClick={() => setBonesByName({ UpperArm_L: { rotation: [0, 0, 80] }, ForeArm_L: { rotation: [0, 0, 10] }, UpperArm_R: { rotation: [0, 0, -80] }, ForeArm_R: { rotation: [0, 0, -10] }, Shoulder_L: { rotation: [0, 0, 0] }, Shoulder_R: { rotation: [0, 0, 0] } }, 'T-pose applied')}>T-Pose</button>
          <button onClick={() => setBonesByName({ UpperArm_R: { rotation: [0, 0, -150] }, ForeArm_R: { rotation: [0, 0, -25] }, Head: { rotation: [0, 25, 8] }, UpperArm_L: { rotation: [0, 0, 15] } }, 'Wave pose applied (key it in Animate)')}>Wave pose</button>
          <button onClick={() => {
            const names: Record<string, [number, number]> = { Thigh_L: [35, -30], Shin_L: [-20, 25], Thigh_R: [-30, 35], Shin_R: [25, -15], UpperArm_L: [-28, 24], UpperArm_R: [24, -28], ForeArm_L: [-35, -30], ForeArm_R: [-30, -35], Spine: [4, -3], Chest: [3, -2] };
            const keys: BFProject['keyframes'] = [];
            const dur = Math.max(48, projectRef.current.durationFrames);
            Object.entries(names).forEach(([boneName, [a1, a2]]) => {
              const bone = projectRef.current.objects.find(o => o.kind === 'bone' && o.name === boneName); if (!bone) return;
              [1, 12, 24, 36, 48].forEach((f, i) => {
                const ang = i === 0 || i === 4 ? 0 : i === 1 || i === 3 ? a1 : a2;
                keys.push({ id: uid('k'), frame: f, objectId: bone.id, position: [...bone.position], rotation: [ang, bone.rotation[1], bone.rotation[2]], scale: [...bone.scale], channels: ['rotation'] });
              });
            });
            if (!keys.length) { toast('No leg/arm bones found — add a humanoid rig first'); return; }
            updateProject(p => { p.durationFrames = Math.max(p.durationFrames, 48); const map = new Map(p.keyframes.map(k => [k.objectId + '@' + k.frame + k.channels.join(), k])); keys.forEach(k => map.set(k.objectId + '@' + k.frame + k.channels.join(), k)); p.keyframes = [...map.values()]; return p; }, 'force');
            toast('Walk cycle keyframed (48 frames) — press Play in Animate');
          }}><Film size={16} />Walk cycle</button>
        </div>
      </Section>
      <Section title="IK (planar two-bone)" icon={Crosshair}>
        <div className="hint">Select a hand/foot bone above, set where it should reach, Apply IK adjusts upper + fore bone rotations.</div>
        <Vec3Editor label="Target" value={ikTarget} onChange={setIkTarget} />
        <button onClick={applyIK}><Crosshair size={16} />Apply IK to {selBone?.name ?? 'selected bone'}</button>
      </Section>
      <Section title="Facial rig" icon={Bot}>
        <SliderRow label="Smile" value={expression.smile} min={0} max={1} step={0.05} onChange={(v: number) => applyExpression(v, expression.surprise)} />
        <SliderRow label="Surprise (jaw/brows)" value={expression.surprise} min={0} max={1} step={0.05} onChange={(v: number) => applyExpression(expression.smile, v)} />
        <div className="row">
          <button onClick={() => applyExpression(1, 0)}>😊 Smile preset</button>
          <button onClick={() => applyExpression(0, 1)}>😮 Surprise preset</button>
          <button onClick={() => applyExpression(0, 0)}>Neutral</button>
        </div>
        <div className="hint">Moves Jaw / Cheek / Brow bones of the humanoid template. Weighted facial meshes follow.</div>
      </Section>
    </>);
  };
  const panelRender = () => {
    const lights = project.objects.filter(o => o.kind === 'light');
    const cameras = project.objects.filter(o => o.kind === 'camera');
    const skyBtn = (label: string, patch: Partial<BFProject['world']>, msg: string) => <button onClick={() => { updateWorld(patch, 'force'); if (msg) toast(msg); }}>{label}</button>;
    return (<>
      <Section title="Lights" icon={Lightbulb}>
        <div className="grid4">
          <button onClick={() => { const l = defaultSun([4, 7, 3]); l.light!.type = 'sun'; addObjects([l]); }}><Sun size={17} />Sun</button>
          <button onClick={() => { const l = defaultSun([2, 3, 2]); l.light = { type: 'point', color: '#ffd9a0', intensity: 18, angle: 0.6, distance: 0, shadow: false, size: 1 }; addObjects([l]); }}><Lightbulb size={17} />Point</button>
          <button onClick={() => { const l = defaultSun([2, 5, 2]); l.light = { type: 'spot', color: '#ffffff', intensity: 30, angle: 0.6, distance: 0, shadow: true, size: 1 }; l.rotation = [-70, 0, 15]; addObjects([l]); }}><Aperture size={17} />Spot</button>
          <button onClick={() => { const l = defaultSun([0, 5, 3]); l.light = { type: 'area', color: '#ffffff', intensity: 22, angle: 1.0, distance: 0, shadow: false, size: 2 }; l.rotation = [-90, 0, 0]; addObjects([l]); }}><Grid3x3 size={17} />Area*</button>
        </div>
        <div className="hint">*Area lights use a wide spot approximation (shadows off) for mobile performance. Select a light to tweak intensity / angle / shadow in the Model tab.</div>
        <div className="outliner" style={{ maxHeight: 170 }}>
          {lights.map(l => <button key={l.id} className={'orow' + (l.id === selectedId ? ' active' : '')} onClick={() => selectObject(l.id)}><Sun size={15} /><span className="nm">{l.name}</span><span className="smalltxt">{l.light?.type} · {l.light?.intensity.toFixed(1)}</span></button>)}
          {!lights.length && <div className="hint">No lights — the scene still renders with the studio environment.</div>}
        </div>
      </Section>
      <Section title="Sky & environment (HDRI-style)" icon={Cloud}>
        <div className="grid3">
          {skyBtn('Studio', { envPreset: 'studio', skyMode: 'color' }, 'Studio HDRI environment')}
          {skyBtn('Sunset', { envPreset: 'sunset', skyMode: 'gradient', fogEnabled: true, fogDensity: 0.008 }, 'Golden-hour sunset sky')}
          {skyBtn('Day', { envPreset: 'day', skyMode: 'gradient', fogEnabled: false }, 'Clear day sky')}
          {skyBtn('Night', { envPreset: 'night', skyMode: 'gradient', fogDensity: 0.014, fogEnabled: true }, 'Night sky')}
          {skyBtn('Forest', { envPreset: 'forest', skyMode: 'gradient', fogEnabled: true, fogDensity: 0.02 }, 'Forest clearing ambience')}
          {skyBtn('Storm', { envPreset: 'storm', skyMode: 'gradient', fogEnabled: true, fogDensity: 0.03 }, 'Stormy overcast')}
          {skyBtn('None', { envPreset: 'none', skyMode: 'color' }, 'Environment reflections off')}
        </div>
        <div className="row"><input type="color" value={project.world.background.startsWith('#') ? project.world.background : '#05070d'} onChange={e => updateWorld({ background: e.target.value })} style={{ flex: '0 0 64px' }} /><span className="smalltxt" style={{ flex: 1 }}>Background colour (colour-sky mode)</span></div>
        <Toggle label="Sky gradient background" checked={project.world.skyMode === 'gradient'} onChange={(v: boolean) => updateWorld({ skyMode: v ? 'gradient' : 'color', envPreset: v && project.world.envPreset === 'none' ? 'day' : project.world.envPreset }, 'force')} />
        <SliderRow label="Env intensity" value={project.world.envIntensity} min={0} max={2} step={0.05} onChange={(v: number) => updateWorld({ envIntensity: v })} />
        <Toggle label="Fog (depth cue)" checked={project.world.fogEnabled} onChange={(v: boolean) => updateWorld({ fogEnabled: v })} />
        <SliderRow label="Fog density" value={project.world.fogDensity} min={0} max={0.08} step={0.002} onChange={(v: number) => updateWorld({ fogDensity: v, fogEnabled: v > 0 })} fmt={(v: number) => v.toFixed(3)} />
      </Section>
      <Section title="Cameras" icon={Camera}>
        <div className="outliner" style={{ maxHeight: 150 }}>
          {cameras.map(c => <button key={c.id} className={'orow' + (c.id === selectedId ? ' active' : '')} onClick={() => selectObject(c.id)}><Camera size={15} /><span className="nm">{c.name}</span><span className="smalltxt">fov {c.camera?.fov}°</span></button>)}
          {!cameras.length && <div className="hint">No cameras — add one to render through a fixed lens.</div>}
        </div>
        <div className="row">
          <button onClick={() => { const c = defaultCamera(); addObjects([c]); }}><Plus size={16} />Add camera</button>
          <button disabled={!cameras.length} onClick={() => setPilotCameraId(pilotCameraId ? null : (selected?.kind === 'camera' ? selected.id : cameras[0].id))}><Camera size={16} />{pilotCameraId ? 'Exit pilot' : 'Pilot camera'}</button>
        </div>
      </Section>
      <Section title="Render settings" icon={Gauge}>
        <Toggle label="Shadows" checked={project.world.shadows} onChange={(v: boolean) => updateWorld({ shadows: v })} />
        <SliderRow label="Exposure" value={project.world.exposure} min={0.2} max={2.5} step={0.05} onChange={(v: number) => updateWorld({ exposure: v })} />
        <label>Tone mapping</label>
        <div className="row">{(['aces', 'reinhard', 'cineon', 'none'] as const).map(t => <button key={t} className={project.world.toneMapping === t ? 'active' : ''} onClick={() => updateWorld({ toneMapping: t }, 'force')}>{t === 'aces' ? 'ACES filmic' : t === 'none' ? 'None' : t}</button>)}</div>
        <Toggle label="Bloom (glow)" checked={project.world.bloomEnabled ?? false} onChange={(v: boolean) => updateWorld({ bloomEnabled: v } as any, 'force')} />
        <SliderRow label="Bloom strength" value={project.world.bloomStrength ?? 0.65} min={0} max={2.5} step={0.05} onChange={(v: number) => updateWorld({ bloomStrength: v } as any)} />
        <SliderRow label="Bloom threshold" value={project.world.bloomThreshold ?? 0.82} min={0} max={1} step={0.02} onChange={(v: number) => updateWorld({ bloomThreshold: v } as any)} />
        <Toggle label="Depth of field (focus blur)" checked={project.world.dofEnabled ?? false} onChange={(v: boolean) => updateWorld({ dofEnabled: v } as any, 'force')} />
        <SliderRow label="DOF aperture" value={project.world.dofAperture ?? 0.012} min={0.001} max={0.05} step={0.001} onChange={(v: number) => updateWorld({ dofAperture: v } as any)} fmt={(v: number) => v.toFixed(3)} />
        <SliderRow label="DOF focus distance (0 = orbit target)" value={project.world.dofFocusDist ?? 0} min={0} max={40} step={0.5} onChange={(v: number) => updateWorld({ dofFocusDist: v } as any)} fmt={(v: number) => v === 0 ? 'auto' : v.toFixed(1)} />
        <div className="hint">Real-time PBR viewport with soft shadows. Still renders save the current (or camera) view at viewport resolution; raise Settings ▸ Quality to High for bigger stills.</div>
      </Section>
      <Section title="Render" icon={Camera}>
        <div className="row">
          <button className="primary" onClick={renderStill}><Camera size={17} />Render PNG</button>
          <button onClick={() => { const url = apiRef.current?.snapshot('beauty', pilotCameraId ?? undefined); if (url) { setRenderQueue(q => [{ id: uid('r'), name: project.name + ' #' + (q.length + 1), url, date: new Date().toLocaleTimeString() }, ...q].slice(0, 8)); toast('Added to render queue'); } }}>+ Queue render</button>
        </div>
        <div className="row">
          <button onClick={renderStill}><Video size={16} />Render via active camera</button>
          <button className={cloudArm ? 'danger' : ''} onClick={cloudRender}><Cloud size={16} />{cloudArm ? 'Confirm upload to cloud renderer' : 'Cloud render'}</button>
        </div>
        {renderQueue.length > 0 && <div className="card">
          <div className="smalltxt">Render queue ({renderQueue.length}) — tap to download</div>
          <div className="grid2">
            {renderQueue.map(r => <button key={r.id} className="ghost" style={{ padding: 2, flexDirection: 'column' }} onClick={() => { const a = document.createElement('a'); a.href = r.url; a.download = slug(r.name) + '.png'; a.click(); }}><img className="thumb" style={{ aspectRatio: 'auto', maxHeight: 110 }} src={r.url} alt={r.name} /><span className="smalltxt">{r.name} · {r.date}</span></button>)}
          </div>
          <button className="small danger" onClick={() => setRenderQueue([])}>Clear queue</button>
        </div>}
      </Section>
      <Section title="Video export" icon={Video}>
        <div className="row">
          {!recording ? <>
            <button onClick={() => recordVideo(0)}><Video size={16} />Record viewport (manual)</button>
            <button onClick={() => recordVideo(Math.max(2, project.durationFrames / project.fps))}><Film size={16} />Record full animation</button>
          </> : <button className="danger" onClick={stopRecording}><Pause size={16} />Stop recording & save</button>}
        </div>
        <div className="hint">Captures the canvas via MediaRecorder (WebM, or MP4 where supported). “Record full animation” plays the timeline once while capturing.</div>
      </Section>
    </>);
  };
  const panelSimulate = () => {
    const selPhys = sel?.physics;
    return (<>
      <Section title="Physics world" icon={Wind}>
        <SliderRow label="Gravity" value={project.world.gravity} min={-20} max={0} step={0.1} onChange={(v: number) => updateWorld({ gravity: v })} fmt={(v: number) => v.toFixed(1)} />
        <SliderRow label="Wind" value={project.world.wind} min={-4} max={4} step={0.1} onChange={(v: number) => updateWorld({ wind: v })} />
        <div className="row">
          <button className={physicsPlaying ? 'active' : 'primary'} onClick={() => setPhysicsPlaying(!physicsPlaying)}>{physicsPlaying ? <Pause size={16} /> : <Play size={16} />}{physicsPlaying ? 'Pause physics' : 'Play physics'}</button>
          <button onClick={() => { setPhysicsResetNonce(n => n + 1); setPhysicsPlaying(false); toast('Simulation reset to start poses'); }}><Repeat size={16} />Reset sim</button>
        </div>
        <div className="hint">Rigid bodies fall, bounce and tumble on the ground plane (y=0); pause bakes poses back into the scene. Cloth and particles run in the same play state.</div>
      </Section>
      <Section title="Rigid / soft body" icon={Box}>
        {!sel?.mesh ? <div className="hint">Select a mesh to give it physics.</div> : <div className="card">
          <Toggle label="Rigid body" checked={!!selPhys?.rigid} onChange={(v: boolean) => updateObject(sel.id, { physics: { rigid: v, mass: selPhys?.mass ?? 1, bounce: selPhys?.bounce ?? 0.45, friction: selPhys?.friction ?? 0.3, softBody: selPhys?.softBody ?? false, velocity: selPhys?.velocity ?? [0, 0, 0] } }, 'force')} />
          <SliderRow label="Mass" value={selPhys?.mass ?? 1} min={0.2} max={10} step={0.1} onChange={(v: number) => updateObject(sel.id, { physics: { ...defaultPhys(sel), mass: v } })} />
          <SliderRow label="Bounciness" value={selPhys?.bounce ?? 0.45} min={0} max={0.95} step={0.01} onChange={(v: number) => updateObject(sel.id, { physics: { ...defaultPhys(sel), bounce: v } })} />
          <SliderRow label="Friction" value={selPhys?.friction ?? 0.3} min={0} max={1} step={0.01} onChange={(v: number) => updateObject(sel.id, { physics: { ...defaultPhys(sel), friction: v } })} />
          <Toggle label="Soft body (squash & stretch pulse)" checked={!!selPhys?.softBody} onChange={(v: boolean) => updateObject(sel.id, { physics: { ...defaultPhys(sel), softBody: v } }, 'force')} />
          <button onClick={() => updateObject(sel.id, { physics: { rigid: true, mass: 1, bounce: 0.45, friction: 0.3, softBody: false, velocity: [0, 0, 0] }, position: [sel.position[0], Math.max(2.2, sel.position[1]) + 0.01, sel.position[2]] }, 'force')}>Drop it from height</button>
        </div>}
      </Section>
      <Section title="Cloth" icon={Square}>
        <button onClick={createCloth}><Plus size={16} />Create cloth plane (pinned top)</button>
        <div className="hint">Verlet cloth with wind — hangs, swings and settles on the floor. Pause physics to bake it into editable vertices.</div>
        {sel?.cloth && <button className="danger" onClick={() => { deleteObjects([sel.id]); toast('Cloth removed'); }}>Delete selected cloth</button>}
      </Section>
      <Section title="Particles: smoke · fire · water…" icon={Flame}>
        <div className="grid3">
          {(['smoke', 'fire', 'water', 'bubbles', 'snow', 'sparks'] as const).map(t => (
            <button key={t} onClick={() => {
              const colors: Record<string, string> = { smoke: '#9ca3af', fire: '#fb923c', water: '#38bdf8', bubbles: '#a5f3fc', snow: '#f8fafc', sparks: '#facc15' };
              const e = makeObject({ name: t[0].toUpperCase() + t.slice(1) + ' emitter', kind: 'emitter', position: sel ? [sel.position[0], Math.max(0.4, sel.position[1]), sel.position[2]] : [0, 0.4, 0], emitter: { type: t, rate: 9, color: colors[t], size: t === 'smoke' ? 0.22 : 0.09, enabled: true } });
              addObjects([e]); toast(t + ' particles on — they animate live (toggle in Simulate after selecting)');
            }}>{t === 'fire' ? <Flame size={16} /> : t === 'water' ? <Droplets size={16} /> : t === 'snow' ? <Snowflake size={16} /> : <Wind size={16} />}{t}</button>
          ))}
        </div>
        <label>Scene preset emitters</label>
        <div className="grid3">
          {Object.keys(EMITTER_PRESETS).map(n => <button key={n} onClick={() => addEmitterPreset(n)}><Sparkles size={15} />{n}</button>)}
        </div>
        {sel?.kind === 'emitter' && sel.emitter && <div className="card">
          <SliderRow label="Rate" value={sel.emitter.rate} min={1} max={20} step={1} onChange={(v: number) => updateObject(sel.id, { emitter: { ...sel.emitter!, rate: Math.round(v) } })} fmt={(v: number) => String(Math.round(v))} />
          <SliderRow label="Size" value={sel.emitter.size} min={0.03} max={0.4} step={0.01} onChange={(v: number) => updateObject(sel.id, { emitter: { ...sel.emitter!, size: v } })} />
          <input type="color" value={sel.emitter.color} onChange={e => updateObject(sel.id, { emitter: { ...sel.emitter!, color: e.target.value } }, 'none')} />
          <Toggle label="Emitting" checked={sel.emitter.enabled} onChange={(v: boolean) => updateObject(sel.id, { emitter: { ...sel.emitter!, enabled: v } }, 'force')} />
        </div>}
        <div className="hint">Water fountains arc and splash back at the floor; fire/smoke rise with wind; snow drifts down. Destruction:</div>
        <SliderRow label="Shatter divisions" value={shatterDiv} min={2} max={5} step={1} onChange={(v: number) => setShatterDiv(Math.round(v))} fmt={(v: number) => String(Math.round(v))} />
        <button className="danger" onClick={shatterSelected}><Zap size={16} />Shatter selected mesh</button>
      </Section>
    </>);
  };
  function defaultPhys(o: BFObject) { return o.physics ?? { rigid: true, mass: 1, bounce: 0.45, friction: 0.3, softBody: false, velocity: [0, 0, 0] as Vec3 }; }
  const panelWorld = () => (
    <>
      <Section title="Terrain" icon={Mountain}>
        <SliderRow label="Size" value={project.world.terrainSize} min={12} max={80} step={1} onChange={(v: number) => updateWorld({ terrainSize: Math.round(v) })} fmt={(v: number) => Math.round(v) + 'm'} />
        <SliderRow label="Mountain height" value={project.world.terrainHeight} min={0.4} max={6} step={0.1} onChange={(v: number) => updateWorld({ terrainHeight: v })} />
        <SliderRow label="Resolution" value={project.world.terrainRes} min={16} max={80} step={2} onChange={(v: number) => updateWorld({ terrainRes: Math.round(v) })} fmt={(v: number) => String(Math.round(v))} />
        <SliderRow label="Seed" value={project.world.seed} min={1} max={99} step={1} onChange={(v: number) => updateWorld({ seed: Math.round(v) })} fmt={(v: number) => String(Math.round(v))} />
        <button className="primary" onClick={() => {
          const mesh = terrainMesh(project.world.terrainSize, project.world.terrainRes, project.world.terrainHeight, project.world.seed);
          const terr = makeObject({ name: 'Terrain', kind: 'mesh', mesh, material: { ...defaultMaterial('#ffffff'), roughness: 0.95 }, useVertexColors: true, isTerrain: true });
          updateProject(p => { p.objects = [...p.objects.filter(o => !o.isTerrain), terr]; return p; }, 'force');
          selectObject(terr.id);
          toast('Terrain generated (' + mesh.vertices.length + ' verts, vertex-coloured)');
        }}><Mountain size={16} />Generate terrain</button>
        <div className="hint">Heightmap from layered value noise with sand→grass→rock→snow vertex colours. Scatter places objects on its surface.</div>
      </Section>
      <Section title="Water, roads & sky" icon={Waves}>
        <div className="row">
          <button onClick={() => {
            const existing = project.objects.find(o => o.isWater);
            if (existing) { deleteObjects([existing.id]); toast('Water removed'); return; }
            const water = makeObject({ name: 'Ocean', kind: 'mesh', mesh: planeMesh(120, 120, 1, 1), position: [0, 0.18, 0], material: { ...defaultMaterial('#0284c7'), roughness: 0.22, metallic: 0.1, opacity: 0.8 }, isWater: true, doubleSide: true });
            addObjects([water]); toast('Water plane added (gently animated)');
          }}><Waves size={16} />{project.objects.some(o => o.isWater) ? 'Remove water' : 'Add water'}</button>
          <button onClick={() => {
            const road = makeObject({ name: 'Road', kind: 'mesh', mesh: planeMesh(34, 3.4, 1, 1), position: [0, 0.02, 0], material: { ...defaultMaterial('#ffffff'), roughness: 0.9, textureKind: 'road', textureScale: 1 } });
            addObjects([road]); toast('Road added along X');
          }}><Square size={16} />Add road</button>
        </div>
        <div className="row">
          <button onClick={() => { updateWorld({ envPreset: 'sunset', skyMode: 'gradient', fogEnabled: true, fogDensity: 0.01 }, 'force'); toast('Sunset sky'); }}>Sunset sky</button>
          <button onClick={() => { updateWorld({ envPreset: 'day', skyMode: 'gradient', fogEnabled: false }, 'force'); toast('Day sky'); }}>Day sky</button>
          <button onClick={() => { updateWorld({ envPreset: 'night', skyMode: 'gradient', fogEnabled: true, fogDensity: 0.016 }, 'force'); toast('Night sky'); }}>Night sky</button>
        </div>
        <button onClick={() => {
          const parts: BFObject[] = [];
          for (let i = 0; i < 5; i++) {
            const cloud = makeObject({
              name: 'Cloud', kind: 'mesh', mesh: sphereMesh(0.9, 14, 10), position: [-14 + i * 7, 7.5 + (i % 2) * 1.2, -8 + (i % 3) * 5],
              scale: [2.2, 0.55, 1.1], material: { ...defaultMaterial('#f8fafc'), roughness: 1, opacity: 0.82 }, smoothShading: true, drift: true,
            });
            parts.push(cloud);
          }
          addObjects(parts, false); toast('Clouds added (they drift)');
        }}><Cloud size={16} />Add drifting clouds</button>
      </Section>
      <Section title="Scatter nature & city" icon={TreePine}>
        <SliderRow label="Trees" value={scatterCounts.trees} min={0} max={30} step={1} onChange={(v: number) => setScatterCounts(s => ({ ...s, trees: Math.round(v) }))} fmt={(v: number) => String(Math.round(v))} />
        <SliderRow label="Rocks" value={scatterCounts.rocks} min={0} max={30} step={1} onChange={(v: number) => setScatterCounts(s => ({ ...s, rocks: Math.round(v) }))} fmt={(v: number) => String(Math.round(v))} />
        <SliderRow label="Bushes" value={scatterCounts.grass} min={0} max={40} step={1} onChange={(v: number) => setScatterCounts(s => ({ ...s, grass: Math.round(v) }))} fmt={(v: number) => String(Math.round(v))} />
        <SliderRow label="Buildings" value={scatterCounts.buildings} min={0} max={16} step={1} onChange={(v: number) => setScatterCounts(s => ({ ...s, buildings: Math.round(v) }))} fmt={(v: number) => String(Math.round(v))} />
        <button className="primary" onClick={scatterNature}><Sparkles size={16} />Scatter on terrain</button>
        <div className="row">
          <button onClick={() => addObjects(treeObjects([0, 0, 0]))}><TreePine size={16} />Pine tree</button>
          <button onClick={() => addObjects(roundTreeObjects([0, 0, 0]))}><TreePine size={16} />Round tree</button>
          <button onClick={() => addObjects(mountainObjects([0, 0, 0]))}><Mountain size={16} />Mountain</button>
          <button onClick={() => { const rnd = mulberry(Date.now() % 100000); for (let i = 0; i < 6; i++) addObjects(buildingObjects([(i % 3 - 1) * 4, 0, (Math.floor(i / 3) - 0.5) * 5], 1.8, 2.5 + rnd() * 4.5, 1.8), false); toast('City block of 6 buildings'); }}><Building2 size={16} />City block</button>
        </div>
      </Section>
    </>
  );
  const panelAnnotate = () => (
    <>
      <Section title="Reference images" icon={ImageIcon}>
        <button onClick={() => openImport('imageplane')}><Upload size={16} />Import photo as reference plane…</button>
        <div className="hint">The photo becomes an editable plane you can trace over. PNG transparency is respected.</div>
        {sel?.kind === 'image' && <>
          <div className="grid3">
            <button onClick={() => updateObject(sel.id, { rotation: [90, 0, 0], position: [sel.position[0], 1.3, sel.position[2]] }, 'force')}>Front</button>
            <button onClick={() => updateObject(sel.id, { rotation: [90, 90, 0] }, 'force')}>Side</button>
            <button onClick={() => updateObject(sel.id, { rotation: [0, 0, 0], position: [sel.position[0], 0.02, sel.position[2]] }, 'force')}>Top (flat)</button>
          </div>
        </>}
      </Section>
      <Section title="Sketch over viewport" icon={PenTool}>
        <button onClick={() => setSketchOpen(true)}><PenTool size={16} />Open sketch pad</button>
        <div className="hint">Draw a concept, then place it into the scene as an image plane for modelling over.</div>
      </Section>
      <Section title="Annotations" icon={MessageSquare}>
        <div className="row">
          <input placeholder="Note text (e.g. “fix this edge”)" value={annotationText} onChange={e => setAnnotationText(e.target.value)} />
          <button className="nflex" onClick={() => {
            const t = annotationText.trim(); if (!t) { toast('Type a note first'); return; }
            const anchor = sel ?? project.objects.find(o => o.kind === 'mesh');
            const note = makeObject({ name: 'Note', kind: 'note', noteText: t, position: anchor ? [anchor.position[0], anchor.position[1] + 1.4, anchor.position[2]] : [0, 2, 0] });
            addObjects([note], false); setAnnotationText(''); toast('Annotation pinned in the scene');
          }}><Plus size={16} />Pin</button>
        </div>
        <div className="outliner" style={{ maxHeight: 180 }}>
          {project.objects.filter(o => o.kind === 'note').map(n => (
            <div key={n.id} className="orow" style={{ cursor: 'default' }}><MessageSquare size={15} /><span className="nm">{n.noteText}</span>
              <button className="mini" onClick={() => selectObject(n.id)}><Eye size={15} /></button>
              <button className="mini" onClick={() => deleteObjects([n.id])}><Trash2 size={15} /></button></div>
          ))}
          {!project.objects.some(o => o.kind === 'note') && <div className="hint">No annotations yet. Notes float above the selected object as labels.</div>}
        </div>
        <button onClick={() => {
          const s = sel?.mesh ? meshStats(sel.mesh) : null;
          if (!s) { toast('Select a mesh to measure'); return; }
          const d = sel!.scale; const dims = s.dims.map((x, i) => (x * d[i]).toFixed(2));
          const txt = `${sel!.name}: ${dims[0]} × ${dims[1]} × ${dims[2]} units (${(s.volume * d[0] * d[1] * d[2]).toFixed(2)} volume)`;
          updateObject(sel!.id, { locked: sel!.locked }, 'none');
          const note = makeObject({ name: 'Measurement', kind: 'note', noteText: txt, position: [sel!.position[0], sel!.position[1] + s.dims[1] * d[1] + 0.7, sel!.position[2]] });
          addObjects([note], false); toast(txt);
        }}><Ruler size={16} />Measure selected → note</button>
      </Section>
    </>
  );
  const panelVfx = () => (
    <>
      <Section title="Colour grading" icon={Palette}>
        <SliderRow label="Exposure" value={project.world.exposure} min={0.2} max={2.5} step={0.05} onChange={(v: number) => updateWorld({ exposure: v })} />
        <SliderRow label="Saturation" value={grade.saturation} min={0} max={220} step={1} onChange={(v: number) => setGrade(g => ({ ...g, saturation: v }))} fmt={(v: number) => Math.round(v) + '%'} />
        <SliderRow label="Contrast" value={grade.contrast} min={40} max={200} step={1} onChange={(v: number) => setGrade(g => ({ ...g, contrast: v }))} fmt={(v: number) => Math.round(v) + '%'} />
        <SliderRow label="Hue shift" value={grade.hue} min={-180} max={180} step={1} onChange={(v: number) => setGrade(g => ({ ...g, hue: v }))} fmt={(v: number) => Math.round(v) + '°'} />
        <SliderRow label="Brightness" value={grade.brightness} min={40} max={180} step={1} onChange={(v: number) => setGrade(g => ({ ...g, brightness: v }))} fmt={(v: number) => Math.round(v) + '%'} />
        <div className="hint">Exposure is baked into renders; saturation/contrast/hue/brightness are live preview grades (also applied to PNG stills via the canvas filter at capture time in most browsers — otherwise use Exposure for guaranteed baked grading).</div>
        <div className="row">{Object.keys(GRADE_PRESETS).map(p => (
          <button key={p} onClick={() => setGradePreset(p)}>{p}</button>))}</div>
      </Section>
      <Section title="Lens & glow" icon={Sparkles}>
        <Toggle label="Vignette" checked={vfx.vignette} onChange={(v: boolean) => setVfx(s => ({ ...s, vignette: v }))} />
        <Toggle label="Film grain" checked={vfx.grain} onChange={(v: boolean) => setVfx(s => ({ ...s, grain: v }))} />
        <Toggle label="Glow (preview halo)" checked={vfx.glow} onChange={(v: boolean) => setVfx(s => ({ ...s, glow: v }))} />
        <Toggle label="Lens flare" checked={vfx.flare} onChange={(v: boolean) => setVfx(s => ({ ...s, flare: v }))} />
        <Toggle label="Glitch slices" checked={vfx.glitch} onChange={(v: boolean) => setVfx(s2 => ({ ...s2, glitch: v } as any))} />
        <Toggle label="Scanlines (CRT)" checked={vfx.scanlines} onChange={(v: boolean) => setVfx(s2 => ({ ...s2, scanlines: v } as any))} />
        <Toggle label="Chromatic aberration (RGB split)" checked={vfx.chroma} onChange={(v: boolean) => setVfx(s2 => ({ ...s2, chroma: v } as any))} />
        <Toggle label="Letterbox cinema bars" checked={vfx.letterbox} onChange={(v: boolean) => setVfx(s2 => ({ ...s2, letterbox: v } as any))} />
        <div className="hint">These are preview overlays on the viewport so you can judge the look while editing.</div>
      </Section>
      <Section title="Atmosphere generators" icon={Cloud}>
        <div className="grid3">
          {Object.keys(EMITTER_PRESETS).map(n => <button key={n} onClick={() => addEmitterPreset(n)}>{n}</button>)}
        </div>
        <div className="row">
          <button onClick={addLightning}><Zap size={16} />Lightning strike</button>
          <button onClick={() => { addLightning(); setTimeout(addLightning, 450); }}><Zap size={16} />Double strike</button>
        </div>
        <label>One-tap looks (grade + screen FX)</label>
        <div className="grid4">
          <button onClick={() => { setGradePreset('Neon Night'); setVfxKey('chroma', true); setVfxKey('vignette', true); }}>Cyberpunk</button>
          <button onClick={() => { setGradePreset("Vintage '74"); setVfxKey('grain', true); setVfxKey('scanlines', true); }}>VHS tape</button>
          <button onClick={() => { setGradePreset('Cinematic'); setVfxKey('letterbox', true); setVfxKey('grain', true); }}>Cinema</button>
          <button onClick={() => { setVfx({ glow: false, vignette: false, grain: false, flare: false, glitch: false, scanlines: false, letterbox: false, chroma: false }); setGradePreset('Vivid'); }}>Clean</button>
        </div>
        <div className="hint">Emitters animate with physics playing (Simulate tab). Lightning builds a real jagged bolt mesh + flash light you can keyframe, move and recolour.</div>
      </Section>
      <Section title="Green screen / masking" icon={Clapperboard}>
        <Toggle label="Chroma-key background (transparent)" checked={project.world.chromaKey} onChange={(v: boolean) => updateWorld({ chromaKey: v }, 'force')} />
        <button onClick={() => {
          const prev = project.world.chromaKey;
          updateWorld({ chromaKey: true }, 'none');
          setTimeout(() => {
            const url = apiRef.current?.snapshot('beauty', pilotCameraId ?? undefined);
            updateWorld({ chromaKey: prev }, 'none');
            if (url) { const a = document.createElement('a'); a.href = url; a.download = slug(project.name) + '-cutout.png'; a.click(); toast('Transparent PNG exported — drop it over any background'); }
          }, 120);
        }}><Download size={16} />Export cutout PNG now</button>
        <div className="hint">With chroma on, renders have a transparent background for compositing in any editor.</div>
      </Section>
      <Section title="Render passes" icon={Layers}>
        <div className="grid3">
          <button onClick={() => { const url = apiRef.current?.snapshot('depth', pilotCameraId ?? undefined); if (url) setPasses(p => ({ ...p, depth: url })); }}>Depth</button>
          <button onClick={() => { const url = apiRef.current?.snapshot('normal', pilotCameraId ?? undefined); if (url) setPasses(p => ({ ...p, normal: url })); }}>Normals</button>
          <button onClick={() => { const url = apiRef.current?.snapshot('wireframe', pilotCameraId ?? undefined); if (url) setPasses(p => ({ ...p, wire: url })); }}>Wireframe</button>
        </div>
        <div className="grid3">
          {(['depth', 'normal', 'wire'] as const).map(k => passes[k] ? (
            <button key={k} className="ghost" style={{ flexDirection: 'column', padding: 2 }} onClick={() => { const a = document.createElement('a'); a.href = passes[k]!; a.download = slug(project.name) + '-' + k + '-pass.png'; a.click(); }}>
              <img className="thumb" src={passes[k]} alt={k + ' pass'} /><span className="smalltxt">{k} · tap to save</span>
            </button>) : <div key={k} className="hint">{k} pass — capture first</div>)}
        </div>
        <div className="hint">Passes render the same view with depth/normal/wireframe shading for compositing elsewhere.</div>
      </Section>
    </>
  );
  const panelPrint = () => {
    const s = sel?.mesh ? meshStats(sel.mesh) : null;
    const dims = s ? s.dims.map((x, i) => x * sel!.scale[i]) : [0, 0, 0];
    const volMM = s ? s.volume * Math.abs(sel!.scale[0] * sel!.scale[1] * sel!.scale[2]) * (mmPerUnit ** 3) / 1000 : 0;
    return (<>
      <Section title="Dimensions" icon={Ruler}>
        {!s ? <div className="hint">Select a mesh to measure and validate it for printing.</div> : <div className="card">
          <div className="smalltxt mono">X {dims[0].toFixed(2)} · Y {dims[1].toFixed(2)} · Z {dims[2].toFixed(2)} units</div>
          <div className="smalltxt mono">= {(dims[0] * mmPerUnit).toFixed(1)} × {(dims[1] * mmPerUnit).toFixed(1)} × {(dims[2] * mmPerUnit).toFixed(1)} mm</div>
          <div className="smalltxt mono">Volume ≈ {volMM.toFixed(1)} cm³ · {s.tris} triangles · {s.verts} verts</div>
          <SliderRow label="mm per unit" value={mmPerUnit} min={1} max={200} step={1} onChange={(v: number) => setMmPerUnit(Math.round(v))} fmt={(v: number) => Math.round(v) + ' mm'} />
          <SliderRow label="Uniform scale" value={sel!.scale[0]} min={0.1} max={4} step={0.05} onChange={(v: number) => updateObject(sel!.id, { scale: [v, v, v] })} />
          <div className="row">
            <button onClick={() => {
              const vs = sel!.mesh!.vertices;
              const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
              vs.forEach(v => v.forEach((x, i) => { const w = x * sel!.scale[i]; min[i] = Math.min(min[i], w); max[i] = Math.max(max[i], w); }));
              updateObject(sel!.id, { position: [sel!.position[0] - (min[0] + max[0]) / 2, sel!.position[1] - min[1], sel!.position[2] - (min[2] + max[2]) / 2] }, 'force');
              toast('Centered on the print bed, base on z=0-equivalent floor');
            }}>Center on bed</button>
            <button onClick={() => updateObject(sel!.id, { rotation: [90, sel!.rotation[1], sel!.rotation[2]] }, 'force')}>Lay flat (rot X 90°)</button>
          </div>
        </div>}
      </Section>
      {s && <Section title="Validation" icon={Check}>
        <div className="card">
          <div>Watertight: <b style={{ color: s.watertight ? '#4ade80' : '#f87171' }}>{s.watertight ? 'PASS — every edge shared by 2 faces' : 'FAIL — open/non-manifold edges found'}</b></div>
          <div className="smalltxt">Edges: {s.edges} · problem edges: {s.nonManifold} · shortest edge: {(s.minEdge * mmPerUnit).toFixed(2)} mm (wall-thickness heuristic: keep ≥ 0.8 mm for most printers)</div>
          <div className="smalltxt">{s.minEdge * mmPerUnit >= 0.8 ? '✓ Shortest edge is printer-friendly.' : '⚠ Very short edges may slice poorly — run Repair or Decimate.'}</div>
          <button onClick={() => applyMeshOp(sel!.id, m => weldMesh(removeLoose(m)), 'Repair: welded duplicates + removed loose vertices/lone faces')}>Repair mesh</button>
        </div>
      </Section>}
      <Section title="Export for printing" icon={Printer}>
        <div className="row">
          <button className="primary" onClick={() => { downloadBlob(exportSTL(project.objects, slug(project.name)), slug(project.name) + '.stl'); toast('STL exported in scene units (scale so 1 unit = ' + mmPerUnit + ' mm for true size)'); }}><Download size={16} />Export STL</button>
          <button onClick={async () => { downloadBlob(await export3MF(project.objects, slug(project.name)), slug(project.name) + '.3mf'); toast('3MF exported'); }}><Download size={16} />Export 3MF</button>
        </div>
        <div className="hint">Exports include every visible mesh at world scale. Use Uniform scale + mm-per-unit above to hit real-world sizes, then slice in Prusa/Bambu/Cura.</div>
      </Section>
    </>);
  };
  const panelGame = () => (
    <>
      <Section title="Asset stats" icon={Gauge}>
        <div className="card">
          <div className="smalltxt mono">{project.objects.filter(o => o.mesh).length} meshes · {totalTris.toLocaleString()} triangles</div>
          <div className="smalltxt">{totalTris > triBudget ? `⚠ Over your ${triBudget.toLocaleString()}-tri budget — decimate or generate LODs.` : `✓ Within ${triBudget.toLocaleString()}-tri budget.`}</div>
          <SliderRow label="Triangle budget" value={triBudget} min={5000} max={500000} step={5000} onChange={(v: number) => setTriBudget(Math.round(v))} fmt={(v: number) => Math.round(v).toLocaleString()} />
        </div>
      </Section>
      <Section title="LODs & retopology" icon={Layers}>
        {!sel?.mesh ? <div className="hint">Select a mesh to generate its LODs.</div> : <>
          <div className="row">
            <button onClick={() => {
              const lod = makeObject({ name: sel.name + '_LOD1', kind: 'mesh', mesh: decimateMesh(cloneMesh(sel.mesh!), Math.max(20, Math.floor(sel.mesh!.vertices.length * 0.5))), position: [...sel.position] as Vec3, rotation: [...sel.rotation] as Vec3, scale: [...sel.scale] as Vec3, material: clone(sel.material), smoothShading: sel.smoothShading });
              lod.visible = false; addObjects([lod], false); toast('LOD1 created (hidden) at 50% density');
            }}>Generate LOD1 (50%)</button>
            <button onClick={() => {
              const lod = makeObject({ name: sel.name + '_LOD2', kind: 'mesh', mesh: decimateMesh(cloneMesh(sel.mesh!), Math.max(16, Math.floor(sel.mesh!.vertices.length * 0.25))), position: [...sel.position] as Vec3, rotation: [...sel.rotation] as Vec3, scale: [...sel.scale] as Vec3, material: clone(sel.material), smoothShading: sel.smoothShading });
              lod.visible = false; addObjects([lod], false); toast('LOD2 created (hidden) at 25% density');
            }}>Generate LOD2 (25%)</button>
          </div>
          <SliderRow label="Decimate to (% verts)" value={decimateTarget} min={5} max={95} step={5} onChange={setDecimateTarget} fmt={(v: number) => v.toFixed(0) + '%'} />
          <div className="row">
            <button onClick={() => applyMeshOp(sel.id, m => decimateMesh(m, Math.max(20, Math.floor(m.vertices.length * decimateTarget / 100))), 'Decimated (vertex-cluster retopo)')}>Decimate mesh</button>
            <button onClick={() => applyMeshOp(sel.id, m => relaxMesh(decimateMesh(m, Math.max(20, Math.floor(m.vertices.length * decimateTarget / 100))), 3, 0.3), 'Retopologised + relaxed')}>Retopo + relax</button>
          </div>
          <button onClick={() => {
            let n = 0;
            updateProject(p => { p.objects = p.objects.map(o => { if (o.kind === 'mesh' && o.mesh && o.mesh.vertices.length > 120) { n++; return { ...o, mesh: decimateMesh(o.mesh, Math.floor(o.mesh.vertices.length * 0.55)) }; } return o; }); return p; }, 'force');
            toast('Optimised ' + n + ' large meshes to ~55% density');
          }}>Optimize whole scene</button>
        </>}
      </Section>
      <Section title="Collision meshes" icon={ShieldIcon}>
        {!sel?.mesh ? <div className="hint">Select a mesh to build its collision proxy (hidden helpers are exported too — rename or delete them before shipping).</div> : <div className="row">
          <button onClick={() => {
            const s = meshStats(sel.mesh!);
            const proxy = makeObject({ name: sel.name + '_COLLISION_BOX', kind: 'mesh', mesh: boxMesh([Math.max(0.05, s.dims[0]), Math.max(0.05, s.dims[1]), Math.max(0.05, s.dims[2])]), position: [...sel.position] as Vec3, rotation: [...sel.rotation] as Vec3, scale: [...sel.scale] as Vec3, material: { ...defaultMaterial('#f97316'), opacity: 0.55, roughness: 0.8 }, collisionProxy: true });
            addObjects([proxy], false); toast('Box collision proxy created (orange)');
          }}>Box proxy</button>
          <button onClick={() => {
            const s = meshStats(sel.mesh!);
            const r = Math.max(0.08, Math.max(s.dims[0], s.dims[2]) / 2);
            const proxy = makeObject({ name: sel.name + '_COLLISION_CYL', kind: 'mesh', mesh: cylinderMesh(r, r, Math.max(0.1, s.dims[1]), 14), position: [...sel.position] as Vec3, rotation: [...sel.rotation] as Vec3, scale: [...sel.scale] as Vec3, material: { ...defaultMaterial('#38bdf8'), opacity: 0.55, roughness: 0.8 }, collisionProxy: true });
            addObjects([proxy], false); toast('Cylinder collision proxy created (blue)');
          }}>Cylinder proxy</button>
        </div>}
      </Section>
      <Section title="UVs & texture packing" icon={Grid3x3}>
        {sel?.mesh ? <div className="row">
          <button onClick={() => applyMeshOp(sel.id, m => assignBoxUVs(cloneMesh(m)), 'Box-projected UVs (per-face planar — packs cleanly)')}>Box unwrap</button>
          <button onClick={() => { if (sel.material.textureDataUrl) { const a = document.createElement('a'); a.href = sel.material.textureDataUrl; a.download = slug(sel.name) + '-texture.png'; a.click(); } else toast('This mesh has no painted/imported texture to pack yet — paint in the Material tab'); }}>Export texture PNG</button>
        </div> : <div className="hint">Select a mesh for UV tools.</div>}
      </Section>
      <Section title="Engine export presets" icon={Gamepad2}>
        <label>Export unit scale</label>
        <div className="row">
          {[1, 100, 0.01].map((s, i) => <button key={s} className={gameScale === s ? 'active' : ''} onClick={() => setGameScale(s)}>{['1 unit = 1 m (glTF/Unity/Godot)', '×100 cm (Unreal)', '×0.01 (tiny units)'][i]}</button>)}
        </div>
        <div className="grid2">
          <button className="primary" onClick={() => doExport('glb')}><Download size={16} />GLB — universal</button>
          <button onClick={() => { setGameScale(100); setTimeout(() => doExport('glb'), 30); }}><Download size={16} />GLB — Unreal cm</button>
          <button onClick={() => doExport('gltf')}><Download size={16} />glTF (.gltf)</button>
          <button onClick={() => doExport('fbx')}><Download size={16} />FBX (ASCII)</button>
          <button onClick={() => doExport('obj')}><Download size={16} />OBJ</button>
          <button onClick={() => doExport('stl')}><Download size={16} />STL</button>
        </div>
        <div className="hint">GLB carries materials, lights and cameras. Import meshes back anytime via Projects ▸ Import GLB/OBJ/STL.</div>
      </Section>
      <Section title="One-click engine packs" icon={Rocket}>
        <button className="primary" onClick={() => doExport('enginezip')}><Download size={16} />Download engine pack (.zip)</button>
        <div className="hint">One ZIP with: a ready-to-open Web viewer, <b>Unity</b> FBX+OBJ, <b>Unreal</b> FBX + Python import script, <b>Godot</b> GLB, and <b>Roblox</b> (Command-Bar Lua + .rbxmx model + FBX for MeshPart upload).</div>
        <div className="grid2">
          <button onClick={() => doExport('roblox-lua')}><Gamepad2 size={16} />Roblox Lua (paste in Studio)</button>
          <button onClick={() => doExport('roblox-rbxmx')}><Gamepad2 size={16} />Roblox .rbxmx model</button>
        </div>
        <div className="hint">Roblox export voxelises the scene into merged coloured blocks (≈900 parts max) so it lands as real editable Parts. For buttery single meshes, import the included FBX via Studio's Asset Manager instead.</div>
      </Section>
    </>
  );
  const panelProject = () => {
    const filtered = library.filter(x => {
      const q = libQuery.toLowerCase();
      return !q || x.name.toLowerCase().includes(q) || (x.folder ?? '').toLowerCase().includes(q) || (x.tags ?? '').toLowerCase().includes(q);
    });
    return (<>
      <Section title="Project browser" icon={FolderOpen}>
        <input placeholder="Search name, folder or tags…" value={libQuery} onChange={e => setLibQuery(e.target.value)} />
        <div className="row">
          <input placeholder="Folder" value={project.folder} onChange={e => updateProject(p => { p.folder = e.target.value; return p; }, 'none')} />
          <input placeholder="Tags (comma separated)" value={project.tags} onChange={e => updateProject(p => { p.tags = e.target.value; return p; }, 'none')} />
        </div>
        <div className="row">
          <button className="primary" onClick={saveToLibrary}><Save size={16} />Save to browser</button>
          <button onClick={saveVersion}><History size={16} />Snapshot version</button>
        </div>
        <div className="outliner" style={{ maxHeight: 340 }}>
          {filtered.map(x => (
            <div key={x.id} className="card" style={{ padding: 9 }}>
              {x.thumb && <img className="thumb" src={x.thumb} alt="" style={{ maxHeight: 110 }} />}
              <div><b>{x.name}</b> <span className="smalltxt">· {x.folder}{x.tags ? ' · #' + x.tags : ''} · {new Date(x.date).toLocaleDateString()}</span></div>
              <div className="row">
                <button className="small" onClick={() => loadProject(x.project, x.name)}>Open</button>
                <button className="small" onClick={() => { const copy = { ...clone(x), id: uid('pr'), name: x.name + ' copy' }; const next = [copy, ...library]; setLibrary(next); saveLS('blendforge.library.v1', next); toast('Project duplicated in browser'); }}>Duplicate</button>
                <button className="small danger" onClick={() => { const next = library.filter(y => y.id !== x.id); setLibrary(next); saveLS('blendforge.library.v1', next); }}>Delete</button>
              </div>
            </div>
          ))}
          {!filtered.length && <div className="hint">No saved projects yet — press “Save to browser”. Projects persist in this browser.</div>}
        </div>
      </Section>
      <Section title="New & samples" icon={Sparkles}>
        <div className="grid2">
          <button onClick={() => loadProject(emptyProject('Untitled'), 'blank project')}><Plus size={16} />Blank project</button>
          <button onClick={() => loadProject(demoProject(), 'demo scene')}><Box size={16} />Demo scene</button>
          <button onClick={() => loadProject(houseProject(), 'low-poly house')}><House size={16} />House sample</button>
          <button onClick={() => loadProject(robotProject(), 'robot character')}><Bot size={16} />Robot sample</button>
          <button onClick={() => loadProject(islandProject(), 'low-poly island')}><Mountain size={16} />Island world</button>
          <button onClick={() => { const p = demoProject(); p.objects.push(...humanoidRig([0, 0, 0])); loadProject(p, 'demo + rig'); }}><Bone size={16} />Demo + skeleton</button>
        </div>
      </Section>
      <Section title="Version history" icon={Clock}>
        {versions.map(v => (
          <div key={v.id} className="card" style={{ padding: 9 }}>
            {v.thumb && <img className="thumb" src={v.thumb} alt="" style={{ maxHeight: 100 }} />}
            <div className="smalltxt">{v.name}</div>
            <div className="row">
              <button className="small" onClick={() => loadProject(v.project, 'version ' + v.name)}>Restore</button>
              <button className="small danger" onClick={() => { const next = versions.filter(y => y.id !== v.id); setVersions(next); saveLS('blendforge.versions.v1', next); }}>Delete</button>
            </div>
          </div>
        ))}
        {!versions.length && <div className="hint">Snapshots (with thumbnails) appear here. Autosave keeps a crash-recovery copy continuously.</div>}
        <div className="row">
          <button onClick={() => { saveLS('blendforge.autosave.v1', { project: projectRef.current, at: Date.now() }); toast('Crash-recovery autosave written now'); }}>Save recovery copy now</button>
          <button className="danger" onClick={() => { if (confirmArm === 'autosave') { localStorage.removeItem('blendforge.autosave.v1'); setConfirmArm(null); toast('Autosave cleared'); } else { setConfirmArm('autosave'); toast('Tap again to clear the recovery autosave'); setTimeout(() => setConfirmArm(null), 4000); } }}>Clear autosave</button>
        </div>
      </Section>
      <Section title="Import / export project" icon={FileJson}>
        <div className="row">
          <button onClick={() => openImport('project')}><Upload size={16} />Import project JSON…</button>
          <button onClick={() => doExport('json')}><Download size={16} />Export project JSON</button>
        </div>
        <div className="grid2">
          <button onClick={() => openImport('glb')}><Upload size={15} />Import GLB</button>
          <button onClick={() => openImport('obj')}><Upload size={15} />Import OBJ</button>
          <button onClick={() => openImport('stl')}><Upload size={15} />Import STL</button>
          <button onClick={() => openImport('imageplane')}><ImageIcon size={15} />Import image</button>
        </div>
        <div className="hint">Storage used by BlendForge on this device: ~{storageInfo.kb} KB across {storageInfo.keys} entries (projects, versions, autosave, settings).</div>
        <button className="danger" onClick={() => {
          if (confirmArm === 'all') { ['blendforge.library.v1', 'blendforge.versions.v1', 'blendforge.autosave.v1'].forEach(k => localStorage.removeItem(k)); setLibrary([]); setVersions([]); setConfirmArm(null); toast('Saved projects, versions and autosave cleared'); }
          else { setConfirmArm('all'); toast('Tap again to delete ALL saved projects on this device'); setTimeout(() => setConfirmArm(null), 5000); }
        }}><Trash2 size={16} />Delete all saved data</button>
      </Section>
      <Section title="Asset library" icon={Cuboid}>
        <div className="grid4">
          {Object.keys(ASSET_BUILDERS).map(k => <button key={k} className="toolbtn" onClick={() => { addObjects(ASSET_BUILDERS[k]([0, 0, 0])); toast(k + ' inserted from asset library'); }}><Box size={20} />{k}</button>)}
        </div>
        <div className="hint">Built-in offline library (no uploads). Inserted assets are ordinary editable objects.</div>
      </Section>
    </>);
  };
  const panelAI = () => (
    <>
      <Section title="Text-to-3D (offline procedural)" icon={Sparkles}>
        <input value={aiPrompt} onChange={e => setAiPrompt(e.target.value)} placeholder="e.g. a red car, wooden chair, snowman…" />
        <div className="row">{(['lowpoly', 'smooth', 'blocky'] as const).map(s => <button key={s} className={aiStyle === s ? 'active' : ''} onClick={() => setAiStyle(s)}>{s === 'lowpoly' ? 'Low-poly' : s === 'smooth' ? 'Smooth' : 'Blocky'}</button>)}</div>
        <button className="primary" onClick={() => { const r = buildFromPrompt(aiPrompt, aiStyle); addObjects(r.objects); toast(r.notes); }}><Sparkles size={16} />Generate 3D from text</button>
        <div className="row">{['a house', 'a robot', 'a rocket', 'a pine tree', 'a sword', 'a snowman'].map(x => <button key={x} className="small" onClick={() => setAiPrompt(x)}>{x}</button>)}</div>
        <div className="hint">Runs fully on-device: keyword builds (chair, house, car…) become real editable scene objects — never pictures.</div>
      </Section>
      <Section title="AI scene builder" icon={Mountain}>
        <input value={scenePrompt} onChange={e => setScenePrompt(e.target.value)} placeholder="e.g. snowy forest, city street, space launch…" />
        <button className="primary" onClick={() => { const r = buildSceneFromPrompt(scenePrompt); addObjects(r.objects, false); toast(r.notes); }}><Sparkles size={16} />Build scene</button>
        <div className="row">{['forest cabin at sunset', 'city street at night', 'space launch pad', 'winter snow scene', 'robot on a stage'].map(x => <button key={x} className="small" onClick={() => setScenePrompt(x)}>{x}</button>)}</div>
      </Section>
      <Section title="Image-to-3D" icon={ImageIcon}>
        <SliderRow label="Resolution" value={img3dRes} min={12} max={64} step={2} onChange={(v: number) => setImg3dRes(Math.round(v))} fmt={(v: number) => String(Math.round(v))} />
        <SliderRow label="Relief depth" value={img3dDepth} min={0.2} max={2.5} step={0.1} onChange={setImg3dDepth} />
        <button onClick={() => openImport('imageto3d')}><Upload size={16} />Choose image → voxel relief mesh…</button>
        <div className="hint">Brightness becomes height, colour is kept per-voxel — a genuinely sculptable mesh from any photo/logo.</div>
      </Section>
      <Section title="AI materials" icon={Palette}>
        <input value={matPrompt} onChange={e => setMatPrompt(e.target.value)} placeholder="e.g. polished gold, marble, neon…" />
        <button className="primary" onClick={() => {
          if (!sel?.mesh) { toast('Select a mesh first'); return; }
          const p = paletteFromPrompt(matPrompt);
          updateObject(sel.id, { material: { ...sel.material, color: p.color, metallic: p.metallic, roughness: p.roughness, textureKind: p.textureKind as any, textureDataUrl: (p as any).textureDataUrl ?? sel.material.textureDataUrl, textureScale: (p as any).textureScale ?? sel.material.textureScale } }, 'force');
          toast('AI material: ' + p.note);
        }}><WandSparkles size={16} />Generate material</button>
      </Section>
      <Section title="AI tools (one tap)" icon={Bot}>
        <div className="grid2">
          <button disabled={!sel?.mesh} onClick={() => sel && applyMeshOp(sel.id, m => relaxMesh(decimateMesh(m, Math.max(20, Math.floor(m.vertices.length * 0.55))), 3, 0.3), 'AI retopology applied')}>AI Retopology</button>
          <button disabled={!sel?.mesh} onClick={() => sel && applyMeshOp(sel.id, m => assignBoxUVs(cloneMesh(m)), 'AI UV unwrap (box projection)')}>AI Auto UV</button>
          <button disabled={!sel?.mesh} onClick={() => sel && applyMeshOp(sel.id, m => weldMesh(removeLoose(m)), 'AI mesh repair: welded + cleaned')}>AI Repair mesh</button>
          <button disabled={!sel?.mesh} onClick={() => sel && applyMeshOp(sel.id, m => decimateMesh(m, Math.max(20, Math.floor(m.vertices.length * 0.65))), 'Optimised to ~65% vertices')}>AI Optimize</button>
          <button onClick={() => addRig('humanoid')}><PersonStanding size={16} />AI Auto-rig</button>
          <button onClick={() => motionPreset('bounce')}><Zap size={16} />AI Animate bounce</button>
          <button onClick={() => motionPreset('wave')}><Waves size={16} />AI Animate wave</button>
          <button onClick={() => {
            const cams = project.objects.filter(o => o.kind === 'camera');
            let cam = cams[0];
            if (!cam) { cam = defaultCamera([6.5, 3.5, 8]); addObjects([cam], false); }
            updateObject(cam.id, { position: [6.5, 3.2, 8.5], rotation: [-20, 38, 0], camera: { fov: 42, clipStart: 0.1, clipEnd: 300 } }, 'force');
            setTimeout(() => { setPilotCameraId(cam.id); selectObject(cam.id); apiRef.current?.frame(null); }, 80);
            toast('Suggested camera: 42° lens, three-quarter high angle — now piloting it');
          }}><Camera size={16} />AI Camera suggestion</button>
        </div>
        <label>Lighting mood</label>
        <div className="row">
          <button onClick={() => applyLightingMood('golden')}>Golden hour</button>
          <button onClick={() => applyLightingMood('midnight')}>Midnight</button>
          <button onClick={() => applyLightingMood('studio')}>Studio</button>
          <button onClick={() => applyLightingMood('storm')}>Storm</button>
        </div>
        <div className="hint">Lighting/camera suggestions adjust the real sun, sky and a scene camera — then keep editing them yourself.</div>
      </Section>
      <Section title="Modelling assistant" icon={MessageSquare}>
        <div className="chat">
          {chatMsgs.map((m, i) => <div key={i} className={'bubble ' + (m.role === 'user' ? 'user' : 'ai')}>{m.text}</div>)}
          {chatBusy && <div className="bubble ai">Thinking…</div>}
        </div>
        <div className="row">
          <input value={chatInput} onChange={e => setChatInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') sendChat(); }} placeholder="add a red cube · make it shiny · rotate 90…" />
          <button className="primary nflex" onClick={sendChat} disabled={chatBusy}>Send</button>
        </div>
        <div className="row">{['add a house', 'add a red sphere', 'make it shiny', 'how do I extrude?'].map(x => <button key={x} className="small" onClick={() => setChatInput(x)}>{x}</button>)}</div>
        <div className="hint">{settings.aiEndpoint ? 'Cloud model connected for chat (endpoint in Settings). Scene actions still run locally & visibly.' : 'Offline assistant active (on-device rules). Add an OpenAI-compatible endpoint in Settings for cloud chat — normal modelling never uploads anything.'}</div>
      </Section>
    </>
  );
  const applyLightingMood = (mood: string) => {
    const presets: Record<string, { bg: string; env: string; fog: boolean; fogD: number; sun: string; intensity: number; pos: Vec3; rot: Vec3; msg: string }> = {
      golden: { bg: '#3a2a4a', env: 'sunset', fog: true, fogD: 0.008, sun: '#ffb066', intensity: 3.2, pos: [-7, 4, 3], rot: [-35, -50, 0], msg: 'Golden-hour lighting: low warm sun + sunset sky' },
      midnight: { bg: '#05070f', env: 'night', fog: true, fogD: 0.016, sun: '#8fb4ff', intensity: 0.9, pos: [4, 9, -3], rot: [-65, 30, 0], msg: 'Midnight: cool moonlight + night sky' },
      studio: { bg: '#101319', env: 'studio', fog: false, fogD: 0, sun: '#ffffff', intensity: 2.2, pos: [5, 7, 5], rot: [-50, 35, 0], msg: 'Studio lighting: neutral key light + room reflections' },
      storm: { bg: '#2a323d', env: 'storm', fog: true, fogD: 0.028, sun: '#aebfd2', intensity: 1.3, pos: [3, 8, 2], rot: [-55, 20, 0], msg: 'Storm: grey sky, heavy fog, soft top light' },
      neon: { bg: '#0b0618', env: 'night', fog: true, fogD: 0.02, sun: '#f472b6', intensity: 2.4, pos: [-6, 3, 4], rot: [-30, -40, 0], msg: 'Neon night: pink key light in dark fog' },
      dawn: { bg: '#7a5a6e', env: 'sunset', fog: true, fogD: 0.006, sun: '#ffd9a0', intensity: 2.4, pos: [6, 2.5, -2], rot: [-18, 55, 0], msg: 'Dawn: low soft sunrise' },
      ember: { bg: '#1c0f08', env: 'none', fog: true, fogD: 0.012, sun: '#ff8c3b', intensity: 3.4, pos: [2, 2.2, 3], rot: [-22, 30, 0], msg: 'Ember: warm firelight glow' },
      arctic: { bg: '#b8c9d9', env: 'day', fog: true, fogD: 0.01, sun: '#eaf4ff', intensity: 2.6, pos: [4, 9, 2], rot: [-62, 25, 0], msg: 'Arctic: bright cold daylight' },
      candy: { bg: '#2b1030', env: 'sunset', fog: false, fogD: 0, sun: '#ff9de2', intensity: 2.8, pos: [-5, 4, 5], rot: [-40, -35, 0], msg: 'Candy sky: playful pink sunset' },
    };
    const pr = presets[mood]; if (!pr) return;
    updateProject(p => {
      p.world = { ...p.world, background: pr.bg, envPreset: pr.env, skyMode: pr.env === 'studio' ? 'color' : 'gradient', fogEnabled: pr.fog, fogDensity: pr.fogD };
      const sun = p.objects.find(o => o.kind === 'light');
      if (sun?.light) { sun.light = { ...sun.light, color: pr.sun, intensity: pr.intensity }; sun.position = pr.pos; sun.rotation = pr.rot; }
      else p.objects.push({ ...defaultSun(pr.pos), rotation: pr.rot, light: { type: 'sun', color: pr.sun, intensity: pr.intensity, angle: 0.6, distance: 0, shadow: true, size: 1 } });
      return p;
    }, 'force');
    toast(pr.msg);
  };
  const panelMCP = () => {
    const snippet = JSON.stringify({
      mcpServers: {
        blendforge: {
          command: 'node',
          args: ['/ABSOLUTE/PATH/TO/BlendForge/mcp-server/index.js'],
          env: { BLENDFORGE_BRIDGE_PORT: '8787', ...(settings.mcpToken ? { BLENDFORGE_TOKEN: settings.mcpToken } : {}) },
        },
      },
    }, null, 2);
    const copyText = async (t: string, label: string) => {
      try { await navigator.clipboard.writeText(t); toast(label + ' copied'); }
      catch { toast('Copy blocked by browser — select the text manually below'); }
    };
    return (<>
      <Section title="Bridge status" icon={Plug}>
        <Toggle label="Connect to MCP bridge (in-app polling)" checked={settings.mcpEnabled} onChange={(v: boolean) => updateSettings({ mcpEnabled: v })} />
        <div className="row"><span className="pill"><span className={'dot' + (mcpConnected ? ' on' : '')} />{mcpConnected ? 'Connected' : 'Offline'}</span><span className="pill mono">{lastSync ? 'synced ' + lastSync : 'never synced'}</span></div>
        <label>Bridge URL (run mcp-server on this machine / phone hotspot)</label>
        <input value={settings.mcpUrl} onChange={e => updateSettings({ mcpUrl: e.target.value })} placeholder="http://localhost:8787" />
        <label>Shared token (optional — set BLENDFORGE_TOKEN on the server to match)</label>
        <div className="row">
          <input value={settings.mcpToken} onChange={e => updateSettings({ mcpToken: e.target.value })} placeholder="leave empty for local-only" />
          <button className="nflex" onClick={() => updateSettings({ mcpToken: 'bf-' + Math.random().toString(36).slice(2, 10) })}>Generate</button>
        </div>
        <div className="row">
          <button onClick={mcpTest}><Zap size={16} />Test connection</button>
          <button onClick={mcpPush}><Upload size={16} />Push project</button>
          <button onClick={mcpPull}><Download size={16} />Pull project</button>
        </div>
        <div className="smalltxt">{mcpStatus}</div>
      </Section>
      <Section title="Connect Claude (or any MCP client)" icon={Bot}>
        <div className="hint">1) On the machine running Claude: <span className="kbd">cd BlendForge/mcp-server && npm install && npm start</span> (HTTP bridge on :8787 + MCP over stdio).<br />2) Replace <span className="kbd">/ABSOLUTE/PATH/TO/BlendForge</span> below with your clone path.<br />3) Paste the config into Claude Code (<span className="kbd">.mcp.json</span>) or Claude Desktop settings, then enable the bridge toggle above and keep this app open.</div>
        <textarea readOnly rows={9} value={snippet} onClick={e => (e.target as HTMLTextAreaElement).select()} className="mono" style={{ fontSize: 11 }} />
        <div className="row">
          <button onClick={() => copyText(snippet, 'Claude MCP config')}><Copy size={15} />Copy Claude config</button>
          <button onClick={() => copyText(settings.mcpToken || '(no token set)', 'Token')}><Copy size={15} />Copy token</button>
        </div>
        <div className="hint">Try asking Claude: “Use BlendForge: add a blue car, add a tree beside it, warm sunset light, then export a GLB.” Commands execute here live and log below.</div>
      </Section>
      <Section title="Available MCP tools" icon={Brain}>
        <div className="card">{MCP_TOOLS_LIST.map(t => <div key={t} className="smalltxt mono" style={{ color: 'var(--text)' }}>• {t}</div>)}</div>
      </Section>
      <Section title="Bridge activity" icon={History}>
        {mcpLog.length ? mcpLog.map((l, i) => <div key={i} className="smalltxt mono">{l.time} — {l.text}</div>) : <div className="hint">No MCP commands yet. When Claude calls a tool, the command lands here and on the model, live.</div>}
      </Section>
    </>);
  };
  const panelSettings = () => (
    <>
      <Section title="Profile" icon={User}>
        <div className="card">
          <div className="row" style={{ alignItems: 'center' }}>
            <div className="avatar-badge" style={{ background: settings.profileColor ?? '#f97316' }}>{(settings.profileName ?? 'C').slice(0, 1).toUpperCase()}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{settings.profileName || 'Creator'}</b>
              <div className="smalltxt">{settings.profileHandle || '@creator'} · on BlendForge since {settings.profileCreatedAt || 'your first visit'}</div>
              {settings.profileBio && <div className="smalltxt" style={{ color: 'var(--text)' }}>{settings.profileBio}</div>}
            </div>
          </div>
        </div>
        <label>Display name</label>
        <input value={settings.profileName ?? ''} onChange={e => updateSettings({ profileName: e.target.value })} placeholder="Creator" />
        <label>Handle</label>
        <input value={settings.profileHandle ?? ''} onChange={e => updateSettings({ profileHandle: e.target.value })} placeholder="@creator" />
        <label>Avatar colour</label>
        <div className="row">
          <input type="color" value={settings.profileColor ?? '#f97316'} onChange={e => updateSettings({ profileColor: e.target.value })} style={{ flex: '0 0 56px' }} />
          <input value={settings.profileColor ?? '#f97316'} onChange={e => updateSettings({ profileColor: e.target.value })} />
        </div>
        <label>Bio</label>
        <textarea rows={2} value={settings.profileBio ?? ''} onChange={e => updateSettings({ profileBio: e.target.value })} placeholder="I build low-poly worlds in BlendForge…" />
        <div className="row">
          <button onClick={async () => { const prof = { profileName: settings.profileName, profileHandle: settings.profileHandle, profileColor: settings.profileColor, profileBio: settings.profileBio, profileCreatedAt: settings.profileCreatedAt || new Date().toISOString().slice(0, 10) }; try { await navigator.clipboard.writeText(JSON.stringify(prof, null, 2)); toast('Profile JSON copied'); } catch { toast('Clipboard blocked — long-press to copy from the bio field'); } }}><Copy size={15} />Copy profile JSON</button>
          <button onClick={() => openImport('profile')}><Upload size={15} />Import profile…</button>
        </div>
        <button onClick={() => { if (!settings.profileCreatedAt) updateSettings({ profileCreatedAt: new Date().toISOString().slice(0, 10) }); toast('Profile saved on this device'); }}><Check size={15} />Save profile</button>
        <div className="hint">Your profile never leaves this device unless you export it. It labels shared exports and MCP sessions.</div>
      </Section>
      <Section title="Appearance" icon={Contrast}>
        <label>Theme (Black is the house theme)</label>
        <div className="row">
          <button className={settings.theme === 'black' ? 'active' : ''} onClick={() => updateSettings({ theme: 'black' })}>● Pure Black</button>
          <button className={settings.theme === 'charcoal' ? 'active' : ''} onClick={() => updateSettings({ theme: 'charcoal' })}>Charcoal</button>
          <button className={settings.theme === 'light' ? 'active' : ''} onClick={() => updateSettings({ theme: 'light' })}>Light</button>
        </div>
        <Toggle label="High contrast borders/text" checked={settings.highContrast} onChange={(v: boolean) => updateSettings({ highContrast: v })} />
        <Toggle label="Large touch targets (accessibility)" checked={settings.largeTargets} onChange={(v: boolean) => updateSettings({ largeTargets: v })} />
        <Toggle label="Reduce motion" checked={settings.reduceMotion} onChange={(v: boolean) => updateSettings({ reduceMotion: v })} />
      </Section>
      <Section title="Viewport & performance" icon={Gauge}>
        <label>Quality</label>
        <div className="row">{(['auto', 'low', 'medium', 'high'] as const).map(q => <button key={q} className={settings.quality === q ? 'active' : ''} onClick={() => updateSettings({ quality: q })}>{q[0].toUpperCase() + q.slice(1)}</button>)}</div>
        <Toggle label="Show grid" checked={settings.showGrid} onChange={(v: boolean) => updateSettings({ showGrid: v })} />
        <SliderRow label="Grid size" value={settings.gridSize} min={5} max={100} step={5} onChange={(v: number) => updateSettings({ gridSize: v })} fmt={(v: number) => v + 'm'} />
        <SliderRow label="Gizmo size" value={settings.gizmoSize} min={0.4} max={2} step={0.05} onChange={(v: number) => updateSettings({ gizmoSize: v })} />
        <Toggle label="Show FPS / triangle HUD" checked={settings.showFps} onChange={(v: boolean) => updateSettings({ showFps: v })} />
        <Toggle label="Adaptive quality (auto pixel ratio)" checked={settings.adaptiveQuality} onChange={(v: boolean) => updateSettings({ adaptiveQuality: v })} />
        <div className="hint">Adaptive mode lowers resolution if the frame rate sags — handy on hot phones. Current: <span className="mono">{stats.fps} fps · {stats.tris.toLocaleString()} tris drawn</span></div>
        <Toggle label="Snap transforms" checked={settings.snapEnabled} onChange={(v: boolean) => updateSettings({ snapEnabled: v })} />
        <SliderRow label="Snap step" value={settings.snapStep} min={0.05} max={2} step={0.05} onChange={(v: number) => updateSettings({ snapStep: v })} fmt={(v: number) => v.toFixed(2)} />
      </Section>
      <Section title="Touch gestures" icon={Hand}>
        <Toggle label="One-finger orbit" checked={settings.oneFingerOrbit} onChange={(v: boolean) => updateSettings({ oneFingerOrbit: v })} />
        <Toggle label="Two-finger pan (vs rotate)" checked={settings.twoFingerPan} onChange={(v: boolean) => updateSettings({ twoFingerPan: v })} />
        <Toggle label="Invert pinch zoom feel" checked={settings.invertPinch} onChange={(v: boolean) => updateSettings({ invertPinch: v })} />
        <div className="hint">Sculpt/paint/edit modes capture one finger for the tool; two fingers always orbit & pinch.</div>
      </Section>
      <Section title="Autosave & storage" icon={Save}>
        <Toggle label="Autosave (crash recovery)" checked={settings.autosave} onChange={(v: boolean) => updateSettings({ autosave: v })} />
        <label>Autosave every</label>
        <div className="row">{[10, 20, 60].map(s => <button key={s} className={settings.autosaveSeconds === s ? 'active' : ''} onClick={() => updateSettings({ autosaveSeconds: s })}>{s}s</button>)}</div>
        <div className="card"><div className="smalltxt mono">On-device storage: ~{storageInfo.kb} KB ({storageInfo.keys} entries)</div>
          <div className="progressbar"><div style={{ width: Math.min(100, storageInfo.kb / 50) + '%' }} /></div>
          <div className="smalltxt">Bar is vs ~5 MB soft budget; browsers typically allow 5 MB+ per origin for localStorage.</div></div>
        <button className="danger" onClick={() => { if (confirmArm === 'cache') { ['blendforge.library.v1', 'blendforge.versions.v1', 'blendforge.autosave.v1', 'blendforge.settings.v1'].forEach(k => localStorage.removeItem(k)); setSettings(DEFAULT_SETTINGS); setLibrary([]); setVersions([]); setConfirmArm(null); toast('All BlendForge storage cleared and settings reset'); } else { setConfirmArm('cache'); toast('Tap again to clear ALL BlendForge storage'); setTimeout(() => setConfirmArm(null), 5000); } }}><Trash2 size={16} />Clear storage & reset settings</button>
      </Section>
      <Section title="AI & cloud endpoints (optional)" icon={Brain}>
        <label>Chat endpoint (OpenAI-compatible /chat/completions URL)</label>
        <input value={settings.aiEndpoint} onChange={e => updateSettings({ aiEndpoint: e.target.value })} placeholder="https://your-endpoint/chat/completions" />
        <label>Model name</label>
        <input value={settings.aiModel} onChange={e => updateSettings({ aiModel: e.target.value })} />
        <label>Cloud render endpoint (POST {`{project}`} → returns image URL)</label>
        <input value={settings.cloudRenderEndpoint} onChange={e => updateSettings({ cloudRenderEndpoint: e.target.value })} placeholder="https://your-renderer/render" />
        <div className="hint">Nothing is uploaded unless you use the cloud chat or confirm a cloud render. Core modelling works fully offline.</div>
      </Section>
      <Section title="Studio tools" icon={WandSparkles}>
        <label>Accent colour (VYBE theme)</label>
        <div className="row">
          <input type="color" value={settings.accentColor ?? '#f97316'} onChange={e => updateSettings({ accentColor: e.target.value })} style={{ flex: '0 0 56px' }} />
          <input value={settings.accentColor ?? '#f97316'} onChange={e => updateSettings({ accentColor: e.target.value })} />
        </div>
        <label>Second accent (gradients)</label>
        <div className="row">
          <input type="color" value={settings.accent2Color ?? '#ec4899'} onChange={e => updateSettings({ accent2Color: e.target.value })} style={{ flex: '0 0 56px' }} />
          <input value={settings.accent2Color ?? '#ec4899'} onChange={e => updateSettings({ accent2Color: e.target.value })} />
        </div>
        <SliderRow label="Interface scale" value={settings.uiScale ?? 1} min={0.8} max={1.4} step={0.05} onChange={(v: number) => updateSettings({ uiScale: v })} fmt={(v: number) => Math.round(v * 100) + '%'} />
        <SliderRow label="Undo history depth" value={settings.undoLimit ?? 40} min={10} max={150} step={5} onChange={(v: number) => updateSettings({ undoLimit: Math.round(v) })} fmt={(v: number) => String(Math.round(v))} />
        <label>Keymap flavour</label>
        <div className="row">
          <button className={(settings.keymap ?? 'studio') === 'studio' ? 'active' : ''} onClick={() => updateSettings({ keymap: 'studio' })}>Studio (hints shown)</button>
          <button className={settings.keymap === 'touch' ? 'active' : ''} onClick={() => updateSettings({ keymap: 'touch' })}>Touch (big targets)</button>
        </div>
        <Toggle label="Proportional editing (vertex falloff)" checked={settings.proportionalEditing ?? false} onChange={(v: boolean) => updateSettings({ proportionalEditing: v })} />
        <SliderRow label="Proportional radius" value={settings.proportionalRadius ?? 1.2} min={0.2} max={4} step={0.1} onChange={(v: number) => updateSettings({ proportionalRadius: v })} />
        <label>Vertex select gesture</label>
        <div className="row">
          <button className={(settings.selectTool ?? 'tap') === 'tap' ? 'active' : ''} onClick={() => updateSettings({ selectTool: 'tap' })}>Tap vertex</button>
          <button className={settings.selectTool === 'box' ? 'active' : ''} onClick={() => updateSettings({ selectTool: 'box' })}>Drag box-select</button>
        </div>
        <div className="hint">Proportional editing feathers vertex drags; box-select grabs whole regions in Vertex mode.</div>
      </Section>
      <Section title="Shortcuts & presets" icon={Keyboard}>
        <div className="smalltxt">
          <span className="kbd">Ctrl/⌘ K</span> command palette · <span className="kbd">Ctrl Z / Y</span> undo/redo · <span className="kbd">G</span>/<span className="kbd">R</span>/<span className="kbd">S</span> gizmo · <span className="kbd">1–4</span> edit modes · <span className="kbd">Del</span> delete · <span className="kbd">Space</span> play
        </div>
        <label>Brush presets (one tap applies radius+strength)</label>
        <div className="row">
          <button onClick={() => updateSettings({ brushRadius: 0.35, brushStrength: 0.8 })}>Fine detail</button>
          <button onClick={() => updateSettings({ brushRadius: 0.9, brushStrength: 0.5 })}>Standard</button>
          <button onClick={() => updateSettings({ brushRadius: 1.8, brushStrength: 0.35 })}>Broad strokes</button>
        </div>
      </Section>
      <Section title="Legal, privacy & rules" icon={Scale}>
        <div className="card smalltxt" style={{ lineHeight: 1.75 }}>
          <div style={{ fontWeight: 800, color: 'var(--text)', fontSize: 13 }}>Community rules</div>
          <div>1. Be kind — no harassment in shared spaces.</div>
          <div>2. Only share content you have the rights to.</div>
          <div>3. No malware, scams or illegal material.</div>
          <div>4. Respect other creators' names and attribution.</div>
          <div>5. Review AI-generated output before publishing or printing.</div>
          <div>6. Keep backups — local storage can be cleared by the browser.</div>
        </div>
        <label><Languages size={13} /> Interface language (workspace names)</label>
        <div className="row">{([['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['ja', '日本語']] as const).map(([code, name]) => <button key={code} className={(settings.language ?? 'en') === code ? 'active' : ''} onClick={() => updateSettings({ language: code })}>{name}</button>)}</div>
        <Toggle label="Local-only mode (disable MCP bridge + cloud endpoints)" checked={settings.localOnly ?? false} onChange={(v: boolean) => updateSettings({ localOnly: v })} />
        <Toggle label="Anonymous analytics (BlendForge sends nothing by default)" checked={settings.telemetry ?? false} onChange={(v: boolean) => updateSettings({ telemetry: v })} />
        <div className="row">
          <button onClick={() => { setTosOpen(true); setTosDeclined(false); }}><ScrollText size={15} />View Terms of Service</button>
          <button onClick={() => doExport('json')}><Download size={15} />Download my data (project JSON)</button>
        </div>
        <div className="hint">Terms version accepted: v{settings.tosVersion ?? 1}. {ALL_COMMANDS.length.toLocaleString()} one-tap operations live in the command palette (Ctrl/⌘ K) — every primitive × material × size, mesh edits, motions, grades, emitters, engines and more.</div>
      </Section>
      <Section title="About" icon={Info}>
        <div className="card">
          <div><b>BlendForge 1.0</b> — touch-first 3D studio (PWA + Capacitor-ready).</div>
          <div className="smalltxt">Formats: GLB/gltf, FBX, OBJ, STL, 3MF, PNG, WebM/MP4, BlendForge JSON. <b>.blend files are not claimed</b> — true Blender-binary compatibility needs Blender's own libraries; BlendForge projects round-trip as open JSON + standard meshes instead.</div>
          <div className="smalltxt">No paywall on editing or exporting your own work. Cloud AI/render are optional, endpoint-driven, and off by default.</div>
        </div>
      </Section>
    </>
  );
  const panelHelp = () => (
    <>
      <Section title="Tutorials" icon={Smartphone}>
        {TUTORIALS.map(t => (
          <div key={t.title} className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <button className="ghost" style={{ justifyContent: 'space-between', width: '100%', padding: '12px 14px' }} onClick={() => setHelpOpen(helpOpen === t.title ? null : t.title)}><span style={{ fontWeight: 700 }}>{t.title}</span>{helpOpen === t.title ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</button>
            {helpOpen === t.title && <div style={{ padding: '0 14px 12px', display: 'flex', flexDirection: 'column', gap: 7 }}>{t.body.map((b, i) => <div key={i} className="hint" style={{ color: 'var(--text)' }}>{b}</div>)}</div>}
          </div>
        ))}
      </Section>
      <Section title="Gestures at a glance" icon={Hand}>
        <div className="card smalltxt" style={{ color: 'var(--text)', lineHeight: 1.9 }}>
          1 finger drag — orbit (or tool in edit modes)<br />
          1 finger tap — select object / vertex / face<br />
          2 fingers — pinch zoom + pan<br />
          Stylus — pressure-sensitive sculpt/paint where supported<br />
          Gizmo arrows — drag to move/rotate/scale (snaps if enabled)
        </div>
      </Section>
      <Section title="Roadmap (honest)" icon={Info}>
        <div className="card smalltxt" style={{ color: 'var(--text)', lineHeight: 1.6 }}>
          Shipped: modelling + mesh editing, sculpting, PBR materials & paint, animation, rigging/IK/weights, lighting/render passes/video, physics/cloth/particles/destruction, environment builder, references/annotations, VFX grading, 3D-print checks, game export, on-device AI + MCP bridge, autosave/projects.<br /><br />
          Next: true .blend I/O via Blender/Eevee libraries, GPU cloth solver upgrades, marketplace sync, multiplayer comments — modular tabs are ready for them without destabilising the core.
        </div>
      </Section>
      <button onClick={() => { setPaletteOpen(true); }}><Search size={16} />Search all commands</button>
    </>
  );
  function ShieldIcon(props: any) { return <Landmark {...props} />; }
  const panelContent = () => {
    switch (workspace) {
      case 'model': return panelModel();
      case 'sculpt': return panelSculpt();
      case 'material': return panelMaterial();
      case 'animate': return panelAnimate();
      case 'rig': return panelRig();
      case 'render': return panelRender();
      case 'simulate': return panelSimulate();
      case 'world': return panelWorld();
      case 'annotate': return panelAnnotate();
      case 'vfx': return panelVfx();
      case 'print': return panelPrint();
      case 'game': return panelGame();
      case 'project': return panelProject();
      case 'ai': return panelAI();
      case 'mcp': return panelMCP();
      case 'pipe': return panelPipe();
      case 'settings': return panelSettings();
      case 'help': return panelHelp();
      default: return panelModel();
    }
  };
  const COMMANDS: { label: string; hint: string; run: () => void }[] = [
    { label: 'Add Cube', hint: 'Model', run: () => addPrimitive('cube') },
    { label: 'Add Sphere', hint: 'Model', run: () => addPrimitive('sphere') },
    { label: 'Add Cylinder', hint: 'Model', run: () => addPrimitive('cylinder') },
    { label: 'Add House', hint: 'Assets', run: () => addObjects(houseObjects([0, 0, 0])) },
    { label: 'Add Robot', hint: 'Assets', run: () => addObjects(robotObjects([0, 0, 0])) },
    { label: 'Add Tree', hint: 'Assets', run: () => addObjects(treeObjects([0, 0, 0])) },
    { label: 'Add Humanoid Rig', hint: 'Rig', run: () => addRig('humanoid') },
    { label: 'Insert Keyframe (all)', hint: 'Animate', run: () => insertKeyframe(['location', 'rotation', 'scale']) },
    { label: 'Play / Pause timeline', hint: 'Animate', run: () => setPlaying(p => !p) },
    { label: 'Play / Pause physics', hint: 'Simulate', run: () => setPhysicsPlaying(p => !p) },
    { label: 'Render PNG still', hint: 'Render', run: renderStill },
    { label: 'Export GLB', hint: 'Export', run: () => doExport('glb') },
    { label: 'Export engine pack ZIP', hint: 'Export', run: () => doExport('enginezip') },
    { label: 'Export Roblox Lua', hint: 'Export', run: () => doExport('roblox-lua') },
    { label: 'Add S-curve', hint: 'Create', run: () => addCurvePreset('s') },
    { label: 'Add 3D text', hint: 'Create', run: () => { void addTextObj(); } },
    { label: 'Generate walk cycle', hint: 'Animate', run: () => generateHumanAnim('walk') },
    { label: 'Generate jump animation', hint: 'Animate', run: () => generateHumanAnim('jump') },
    { label: 'Export STL (3D print)', hint: 'Export', run: () => doExport('stl') },
    { label: 'Export 3MF (3D print)', hint: 'Export', run: () => doExport('3mf') },
    { label: 'Export project JSON', hint: 'Export', run: () => doExport('json') },
    { label: 'Save to project browser', hint: 'Projects', run: saveToLibrary },
    { label: 'Snapshot version', hint: 'Projects', run: saveVersion },
    { label: 'Undo', hint: 'Edit', run: undo },
    { label: 'Redo', hint: 'Edit', run: redo },
    { label: 'Frame selected', hint: 'View', run: () => apiRef.current?.frame(selectedId) },
    { label: 'Frame whole scene', hint: 'View', run: () => apiRef.current?.frame(null) },
    { label: 'Front view', hint: 'View', run: () => apiRef.current?.setView('front') },
    { label: 'Top view', hint: 'View', run: () => apiRef.current?.setView('top') },
    { label: 'Right view', hint: 'View', run: () => apiRef.current?.setView('right') },
    { label: 'Sculpt mode', hint: 'Sculpt', run: () => { setMode('sculpt'); setWorkspace('sculpt'); } },
    { label: 'Texture paint mode', hint: 'Material', run: () => { setMode('paint'); setWorkspace('material'); } },
    { label: 'Generate terrain', hint: 'World', run: () => setWorkspace('world') },
    { label: 'Scatter nature', hint: 'World', run: () => { scatterNature(); } },
    { label: 'Open AI Studio', hint: 'AI', run: () => setWorkspace('ai') },
    { label: 'Open MCP panel', hint: 'AI', run: () => setWorkspace('mcp') },
    { label: 'Test MCP connection', hint: 'MCP', run: () => { setWorkspace('mcp'); mcpTest(); } },
    { label: 'Push project to MCP', hint: 'MCP', run: mcpPush },
    { label: 'Open Settings', hint: 'Settings', run: () => setWorkspace('settings') },
    { label: 'Delete selected', hint: 'Edit', run: () => { if (selectedIdRef.current) deleteObjects([selectedIdRef.current]); } },
    { label: 'Duplicate selected', hint: 'Edit', run: () => { if (selectedIdRef.current) duplicateSubtree(selectedIdRef.current); } },
    { label: 'New blank project', hint: 'Projects', run: () => loadProject(emptyProject('Untitled'), 'blank project') },
    { label: 'Load island sample', hint: 'Projects', run: () => loadProject(islandProject(), 'island') },
    { label: 'Open Pipe Script workspace', hint: 'Script', run: () => gotoWorkspace('pipe') },
    { label: 'ForgePipe: run Flange sample', hint: 'Script', run: () => runPipeSource(PIPE_SAMPLES['Flange plate']) },
    { label: 'ForgePipe: run Gear sample', hint: 'Script', run: () => runPipeSource(PIPE_SAMPLES['Gear']) },
    { label: 'ForgePipe: run Pipe frame sample', hint: 'Script', run: () => runPipeSource(PIPE_SAMPLES['Pipe frame']) },
    { label: 'ForgePipe: run Rocket sample', hint: 'Script', run: () => runPipeSource(PIPE_SAMPLES['Rocket']) },
    { label: 'ForgePipe: run Twisted tower sample', hint: 'Script', run: () => runPipeSource(PIPE_SAMPLES['Twisted tower']) },
    { label: 'Save viewport PNG', hint: 'Render', run: () => downloadViewportPng() },
  ];
  const CATALOG = useMemo(() => buildCatalog({
    mats: MAT_PRESETS, prims: PRIMITIVES.slice(0, 9), assetKeys: Object.keys(ASSET_BUILDERS),
    faceAmt: { extrude: extrudeAmt, inset: insetAmt, bevel: bevelAmt },
    moods: ['golden', 'midnight', 'studio', 'storm', 'neon', 'dawn', 'ember', 'arctic', 'candy'],
    skies: [
      { label: 'Studio', patch: { envPreset: 'studio', skyMode: 'color' }, msg: 'Studio HDRI environment' },
      { label: 'Sunset', patch: { envPreset: 'sunset', skyMode: 'gradient', fogEnabled: true, fogDensity: 0.008 }, msg: 'Golden-hour sunset sky' },
      { label: 'Day', patch: { envPreset: 'day', skyMode: 'gradient', fogEnabled: false }, msg: 'Clear day sky' },
      { label: 'Night', patch: { envPreset: 'night', skyMode: 'gradient', fogDensity: 0.014, fogEnabled: true }, msg: 'Night sky' },
      { label: 'Forest', patch: { envPreset: 'forest', skyMode: 'gradient', fogEnabled: true, fogDensity: 0.02 }, msg: 'Forest clearing ambience' },
      { label: 'Storm', patch: { envPreset: 'storm', skyMode: 'gradient', fogEnabled: true, fogDensity: 0.03 }, msg: 'Stormy overcast' },
      { label: 'None', patch: { envPreset: 'none', skyMode: 'color' }, msg: 'Environment reflections off' },
    ],
    workspaces: WORKSPACES,
    addPrimMat, applyMat: applyMatPreset, colourSelected, meshOp: meshOpSel, withFace: withFaceSel, spinFace: spinFaceSel,
    separateLoose: separateLooseSel, bakeTransform: bakeTransformSel, toggleDoubleSide, toggleSmooth: toggleSmoothSel, toggleWire: toggleWireSel, toggleSubdiv: toggleSubdivSel,
    nudge: nudgeSel, rotateY: rotateYSel, scaleSel: scaleSelBy, resetTransform: resetTransformSel,
    motionPreset, insertAsset: insertAssetByKey, buildPrompt: buildPromptCmd, buildScene: buildSceneCmd,
    lightingMood: applyLightingMood, sky: skyCmd, setView: (v: string) => apiRef.current?.setView(v), gotoWorkspace,
    addRig, autoSkin: autoSkinSel, walk: () => generateHumanAnim('walk'), jump: () => generateHumanAnim('jump'),
    centerBed: centerBedSel, layFlat: layFlatSel, scaleToMm: scaleToMmSel, checkWatertight: checkWatertightSel,
    setGradePreset, setVfx: setVfxKey, addEmitterPreset, addCurvePreset, addText: () => { void addTextObj(); }, addLightning,
    addCamera: () => { const c = defaultCamera(); addObjects([c]); },
    togglePilot: () => { const c = selectedRef.current?.kind === 'camera' ? selectedRef.current : projectRef.current.objects.find(o => o.kind === 'camera'); if (c) setPilotCameraId(prev => prev === c.id ? null : c.id); else toast('Add a camera first'); },
    dropSelected: () => { const o = selectedRef.current; if (!o) return toast('Select an object first'); updateObject(o.id, { physics: { rigid: true, mass: 1, bounce: 0.45, friction: 0.3, softBody: false, velocity: [0, 0, 0] }, position: [o.position[0], Math.max(2.2, o.position[1]) + 0.01, o.position[2]] }, 'force'); },
    toggleRigid: () => { const o = selectedRef.current; if (!o?.mesh) return toast('Select a mesh first'); updateObject(o.id, { physics: { rigid: !(o.physics?.rigid ?? false), mass: o.physics?.mass ?? 1, bounce: o.physics?.bounce ?? 0.45, friction: o.physics?.friction ?? 0.3, softBody: o.physics?.softBody ?? false, velocity: o.physics?.velocity ?? [0, 0, 0] } }, 'force'); },
    resetSim: () => { setPhysicsResetNonce(n => n + 1); setPhysicsPlaying(false); },
    doExport,
  }), [extrudeAmt, insetAmt, bevelAmt]); // eslint-disable-line react-hooks/exhaustive-deps
  const ALL_COMMANDS = [...COMMANDS, ...CATALOG];
  const filteredCommands = ALL_COMMANDS.filter(c => !paletteQuery || (c.label + ' ' + c.hint).toLowerCase().includes(paletteQuery.toLowerCase())).slice(0, 80);
  const viewportFilter = `saturate(${grade.saturation}%) contrast(${grade.contrast}%) hue-rotate(${grade.hue}deg) brightness(${grade.brightness}%)${vfx.glow ? ' drop-shadow(0 0 22px rgba(249,115,22,0.35))' : ''}${vfx.chroma ? ' url(#bf-chroma)' : ''}`;
  const modeHint = mode === 'object' ? (pilotCameraId ? 'Piloting camera — open Animate tab to keyframe the move' : 'Tap to select · drag gizmo to transform · 1 finger orbits')
    : mode === 'vertex' ? 'Vertex mode: drag vertices to reshape the mesh'
    : mode === 'edge' ? 'Edge mode: tap an edge to select it'
    : mode === 'face' ? 'Face mode: tap a face, then Extrude / Inset / Bevel in Model tab'
    : mode === 'sculpt' ? `Sculpt: ${SCULPT_TOOLS.find(t => t.id === sculptTool)?.label ?? sculptTool} — drag on the model`
    : mode === 'paint' ? 'Texture paint: draw on the model (Material tab for colour/size)'
    : mode === 'weight' ? 'Weight paint: drag to set bone influence' : '';
  const grainUrl = useMemo(() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const ctx = c.getContext('2d')!; const img = ctx.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    return `url(${c.toDataURL()})`;
  }, []);
  // sketch pad init
  useEffect(() => {
    if (!sketchOpen) return;
    const t = setTimeout(() => {
      const cv = sketchCanvasRef.current; if (!cv) return;
      const rect = cv.getBoundingClientRect();
      cv.width = Math.max(300, Math.floor(rect.width)); cv.height = Math.max(240, Math.floor(rect.width * 0.62));
      const ctx = cv.getContext('2d')!; ctx.fillStyle = '#fdfdf8'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    }, 60);
    return () => clearTimeout(t);
  }, [sketchOpen]);
  const sketchPos = (e: React.PointerEvent) => {
    const cv = sketchCanvasRef.current!; const r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (cv.width / r.width), y: (e.clientY - r.top) * (cv.height / r.height) };
  };
  const saveSketch = () => {
    const cv = sketchCanvasRef.current; if (!cv) return;
    const url = cv.toDataURL('image/png');
    const mesh = planeMesh(2.6, 2.6 * cv.height / cv.width, 1, 1);
    mesh.faceUVs = [[[0, 1], [1, 1], [1, 0], [0, 0]]];
    const obj = makeObject({ name: 'Sketch', kind: 'image', mesh, position: [0, 1.4, -0.8], rotation: [90, 0, 0], doubleSide: true, material: { ...defaultMaterial('#ffffff'), textureKind: 'image', textureDataUrl: url } });
    addObjects([obj]); setSketchOpen(false); toast('Sketch placed in scene as a reference plane');
  };
  const canUndo = histRef.current.undo.length > 0;
  const canRedo = histRef.current.redo.length > 0;
  return (
    <div className={`app${settings.largeTargets ? ' large-targets' : ''}${settings.highContrast ? ' high-contrast' : ''}${settings.reduceMotion ? ' reduce-motion' : ''}${(settings.keymap ?? 'studio') === 'touch' ? ' touch-keymap' : ''}`} data-theme={settings.theme} style={{ ['--accent' as any]: settings.accentColor ?? '#f97316', ['--accent2' as any]: settings.accent2Color ?? '#ec4899', zoom: settings.uiScale ?? 1 } as any}>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true"><defs>
        <filter id="bf-chroma" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r" />
          <feOffset in="r" dx="3" dy="0" result="ro" />
          <feColorMatrix type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g" />
          <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b" />
          <feOffset in="b" dx="-3" dy="0" result="bo" />
          <feBlend in="ro" in2="bo" mode="lighten" result="rb" />
          <feBlend in="rb" in2="g" mode="lighten" />
        </filter>
      </defs></svg>
      <header className="topbar">
        <button className="iconbtn ghost" onClick={() => setPanelOpen(!panelOpen)} aria-label="Toggle panel"><Menu size={21} /></button>
        <div className="logo"><span className="logo-badge" aria-hidden="true"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinejoin="round"><path d="M12 2.5 21 7.5v9L12 21.5 3 16.5v-9L12 2.5Z" fill="rgba(255,255,255,.14)"/><path d="M3 7.5 12 12l9-4.5M12 12v9.5"/></svg></span><span className="name hide-mobile">BlendForge</span></div>
        <input className="projname" value={project.name} onChange={e => updateProject(p => { p.name = e.target.value; return p; }, 'none')} aria-label="Project name" />
        <div className="sp" />
        <button className="iconbtn" onClick={undo} disabled={!canUndo} aria-label="Undo"><Undo2 size={19} /></button>
        <button className="iconbtn" onClick={redo} disabled={!canRedo} aria-label="Redo"><Redo2 size={19} /></button>
        <button className="iconbtn hide-mobile" onClick={saveToLibrary} aria-label="Save project"><Save size={19} /></button>
        <button className="iconbtn" onClick={() => setPaletteOpen(true)} aria-label="Command palette (Ctrl K)"><Search size={19} /></button>
        <button className="pill" onClick={() => setWorkspace('mcp')} title="MCP bridge status"><span className={'dot' + (mcpConnected ? ' on' : '')} /><Plug size={14} /><span className="hide-mobile">MCP</span></button>
        <button className="primary hide-mobile" onClick={renderStill}><Camera size={17} />Render</button>
        <button className="iconbtn hide-mobile" onClick={downloadViewportPng} aria-label="Download viewport PNG" title="Save viewport as PNG"><ImageDown size={18} /></button>
        <div style={{ position: 'relative' }}>
          <button className="iconbtn" onClick={() => { setImportOpen(!importOpen); setExportOpen(false); }} aria-label="Import" title="Import files"><Upload size={18} /></button>
          {importOpen && <div className="exportmenu">
            <div className="smalltxt" style={{ fontWeight: 700 }}>Import into scene</div>
            <button onClick={() => { setImportOpen(false); openImport('model'); }}><Upload size={16} />3D model… (auto-detect)</button>
            <button onClick={() => { setImportOpen(false); openImport('glb'); }}><Box size={16} />GLB model</button>
            <button onClick={() => { setImportOpen(false); openImport('gltf'); }}><FileJson size={16} />glTF (.gltf)</button>
            <button onClick={() => { setImportOpen(false); openImport('obj'); }}><Box size={16} />OBJ mesh</button>
            <button onClick={() => { setImportOpen(false); openImport('stl'); }}><Box size={16} />STL mesh</button>
            <button onClick={() => { setImportOpen(false); openImport('3mf'); }}><Printer size={16} />3MF (slicer)</button>
            <button onClick={() => { setImportOpen(false); openImport('fbx'); }}><Box size={16} />FBX (ASCII/binary)</button>
            <button onClick={() => { setImportOpen(false); openImport('project'); }}><FileJson size={16} />BlendForge project JSON</button>
            <button onClick={() => { setImportOpen(false); openImport('texture'); }}><ImageIcon size={16} />Texture image (selected mesh)</button>
            <button onClick={() => { setImportOpen(false); openImport('imageplane'); }}><ImageIcon size={16} />Reference image plane</button>
            <button onClick={() => { setImportOpen(false); openImport('imageto3d'); }}><Sparkles size={16} />Image → 3D relief</button>
            <div className="smalltxt">Tip: drag &amp; drop files straight onto the viewport.</div>
            <button onClick={() => setImportOpen(false)}><X size={16} />Close</button>
          </div>}
        </div>
        <div style={{ position: 'relative' }}>
          <button className="primary" onClick={() => { setExportOpen(!exportOpen); setImportOpen(false); }}><Download size={17} /><span className="hide-mobile">Export</span><ChevronDown size={15} /></button>
          {exportOpen && <div className="exportmenu">
            <div className="smalltxt" style={{ fontWeight: 700 }}>Export scene</div>
            <button onClick={() => doExport('glb')}><Download size={16} />GLB — games & web</button>
            <button onClick={() => doExport('gltf')}><Download size={16} />glTF (.gltf)</button>
            <button onClick={() => doExport('fbx')}><Download size={16} />FBX (ASCII)</button>
            <button onClick={() => doExport('obj')}><Download size={16} />OBJ</button>
            <button onClick={() => doExport('stl')}><Download size={16} />STL — 3D printing</button>
            <button onClick={() => doExport('3mf')}><Download size={16} />3MF — slicers</button>
            <button onClick={() => doExport('enginezip')}><Rocket size={16} />Engine pack ZIP (Unity/Unreal/Godot/Roblox/Web)</button>
            <button onClick={() => doExport('roblox-lua')}><Gamepad2 size={16} />Roblox Lua (Command Bar)</button>
            <button onClick={() => doExport('roblox-rbxmx')}><Gamepad2 size={16} />Roblox model (.rbxmx)</button>
            <button onClick={() => doExport('png')}><ImageIcon size={16} />PNG render</button>
            <button onClick={() => doExport('json')}><FileJson size={16} />BlendForge project JSON</button>
            <button onClick={() => setExportOpen(false)}><X size={16} />Close</button>
          </div>}
        </div>
        <button className="iconbtn" onClick={() => setWorkspace('settings')} aria-label="Settings"><SettingsIcon size={20} /></button>
      </header>
      <div className="main">
        <section className="viewport-wrap" style={{ filter: viewportFilter }}
          onDragOver={e => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files?.[0]; if (f) void handleImportFile(f, purposeByExt(f)); }}>
          <Viewport
            project={project} settings={settings} selectedId={selectedId} mode={mode} transformMode={transformMode}
            sculptTool={sculptTool} activeBoneId={activeBoneId} weightValue={weightValue}
            paintColor={paintColor} paintSize={paintSize} paintOpacity={paintOpacity}
            pilotCameraId={pilotCameraId} timelinePlaying={playing} trails={trails} motionPaths={motionPaths}
            physicsPlaying={physicsPlaying} physicsResetNonce={physicsResetNonce}
            editSelection={editSelection}
            onSelect={selectObject}
            onEditSelection={setEditSelection}
            onTransform={onViewportTransform}
            onMeshCommit={onMeshCommit}
            onPaintTexture={onPaintTexture}
            onWeightCommit={onWeightCommit}
            onStats={(fps, tris) => setStats({ fps, tris })}
            apiRef={apiRef}
          />
          {vfx.vignette && <div className="vignette" />}
          {vfx.grain && <div className="grain" style={{ backgroundImage: grainUrl }} />}
          {vfx.flare && <div className="flarefx" />}
          {vfx.scanlines && <div className="scanlines" />}
          {vfx.glitch && <><div className="glitch-slice gs1" /><div className="glitch-slice gs2" /><div className="glitch-slice gs3" /></>}
          {vfx.letterbox && <><div className="letterbox-bar lb-top" /><div className="letterbox-bar lb-bottom" /></>}
          {recording && <div className="rec-ind"><span className="chip"><span className="dot" style={{ background: '#ef4444' }} />Recording…</span></div>}
          {dragOver && <div className="drop-overlay">Drop to import — GLB · glTF · OBJ · STL · 3MF · FBX · project JSON · images</div>}
          <div className="vp-overlay vp-topleft">
            <span className="chip" style={{ fontWeight: 700 }}>{sel ? sel.name : 'No selection'}<span className="smalltxt mono">{sel?.mesh ? `${selStats?.verts ?? sel.mesh.vertices.length}v · ${selStats?.tris ?? 0} tris` : sel?.kind ?? ''}</span></span>
            {settings.showFps && <span className="chip mono">{stats.fps} fps · {(stats.tris / 1000).toFixed(1)}k tris · {settings.quality}</span>}
          </div>
          <div className="vp-overlay vp-topright">
            <button className="iconbtn" title="Frame selected (F)" onClick={() => apiRef.current?.frame(selectedId)}><Scan size={19} /></button>
            <button className="iconbtn" title="Frame scene" onClick={() => apiRef.current?.frame(null)}><Maximize2 size={19} /></button>
            <button className={`iconbtn ${settings.showGrid ? 'active' : ''}`} title="Toggle grid" onClick={() => updateSettings({ showGrid: !settings.showGrid })}><Grid3x3 size={19} /></button>
            <button className={`iconbtn ${settings.snapEnabled ? 'active' : ''}`} title="Snap transforms" onClick={() => updateSettings({ snapEnabled: !settings.snapEnabled })}><Magnet size={19} /></button>
            <button className="iconbtn" title="Perspective view" onClick={() => apiRef.current?.setView('persp')}><Cuboid size={19} /></button>
            <button className="iconbtn" title="Front view" onClick={() => apiRef.current?.setView('front')}><Square size={19} /></button>
            <button className="iconbtn" title="Top view" onClick={() => apiRef.current?.setView('top')}><Circle size={19} /></button>
            <button className="iconbtn" title="Right view" onClick={() => apiRef.current?.setView('right')}><Box size={19} /></button>
          </div>
          {mode === 'object' && !pilotCameraId && (
            <div className="vp-overlay vp-rightside">
              <div className="segwrap" style={{ flexDirection: 'column' }}>
                <button className={transformMode === 'translate' ? 'active' : ''} onClick={() => setTransformMode('translate')} title="Move (G)"><Move size={18} /></button>
                <button className={transformMode === 'rotate' ? 'active' : ''} onClick={() => setTransformMode('rotate')} title="Rotate (R)"><RotateCw size={18} /></button>
                <button className={transformMode === 'scale' ? 'active' : ''} onClick={() => setTransformMode('scale')} title="Scale (S)"><Maximize2 size={18} /></button>
              </div>
            </div>
          )}
          <div className="vp-overlay vp-bottomleft">
            <div className="segwrap">
              {(['object', 'vertex', 'edge', 'face'] as const).map(m => (
                <button key={m} className={mode === m ? 'active' : ''} onClick={() => { setMode(m); if (m === 'face' && editSelection.face === null && sel?.mesh) setEditSelection({ vertices: [], face: 0, edge: null }); }}>{m === 'object' ? 'Object' : m[0].toUpperCase() + m.slice(1)}</button>
              ))}
              {sel?.mesh && <>
                <button className={mode === 'sculpt' ? 'active' : ''} onClick={() => { setMode('sculpt'); setWorkspace('sculpt'); setPanelOpen(true); }}>Sculpt</button>
                <button className={mode === 'paint' ? 'active' : ''} onClick={() => { setMode('paint'); setWorkspace('material'); setPanelOpen(true); }}>Paint</button>
              </>}
            </div>
          </div>
          <div className="vp-overlay vp-bottomright">
            <span className="chip">{modeHint}</span>
            {sel && <span className="chip">
              <button onClick={() => duplicateSubtree(sel.id)}><Copy size={14} /></button>
              <button className="danger" onClick={() => { deleteObjects([sel.id]); toast('Deleted ' + sel.name); }}><Trash2 size={14} /></button>
            </span>}
          </div>
        </section>
        <aside className={'panel' + (panelOpen ? '' : ' closed')}>
          <div className="panel-head">
            <h2>{tLabel(workspace, WORKSPACES.find(w => w.id === workspace)?.label ?? workspace)}</h2>
            <span className="smalltxt hide-mobile">{project.objects.length} objects</span>
            <button className="iconbtn" onClick={() => setPanelOpen(false)} aria-label="Collapse panel"><ChevronDown size={19} /></button>
          </div>
          <div className="panel-body">{panelContent()}</div>
        </aside>
      </div>
      {workspace === 'animate' && panelOpen && (
        <div className="timeline">
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button className="nflex" onClick={() => setProject({ ...projectRef.current, currentFrame: 1 })} title="Go to first frame"><Repeat size={16} /></button>
            <button className="nflex primary" onClick={() => setPlaying(!playing)}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
            <input type="range" min={1} max={project.durationFrames} step={1} value={project.currentFrame} onChange={e => setProject({ ...projectRef.current, currentFrame: parseInt(e.target.value) })} style={{ flex: 1 }} />
            <span className="pill mono nflex">{project.currentFrame}/{project.durationFrames} · {project.fps}fps</span>
            <button className="nflex" onClick={() => insertKeyframe(['location', 'rotation', 'scale'])}><Check size={16} /><span className="hide-mobile">Key</span></button>
          </div>
        </div>
      )}
      <nav className="tabbar" aria-label="Workspaces">
        {WORKSPACES.map(w => { const Icon = w.icon; return (
          <button key={w.id} className={'tabbtn' + (workspace === w.id ? ' active' : '')} onClick={() => { setWorkspace(w.id); setPanelOpen(true); }}>
            <Icon size={21} />{tLabel(w.id, w.label)}
          </button>); })}
      </nav>
      {tosOpen && (
        <div className="modal-back" style={{ zIndex: 9999 }}>
          <div className="modal tos-modal" role="dialog" aria-label="Terms of Service">
            <div className="panel-head"><Scale size={19} /><h2>Terms of Service</h2><span className="pill mono">v{TOS_VERSION}</span></div>
            <div className="modal-body tos-scroll">
              <p>Welcome to BlendForge! Please read these terms before creating. You need to agree to use the app — everything else in BlendForge works offline on your device.</p>
              {TOS_SECTIONS.map(sec => <div key={sec.title}><h3>{sec.title}</h3><p>{sec.body}</p></div>)}
              {tosDeclined && <div className="card" style={{ borderColor: '#7f1d27' }}><b>BlendForge is paused.</b><div className="smalltxt">You chose not to agree, so the studio stays closed. You can review the terms again any time — your existing projects and settings on this device are untouched.</div></div>}
            </div>
            <div className="row" style={{ padding: 12, borderTop: '1px solid var(--border)' }}>
              {tosDeclined ? <button className="primary" onClick={() => setTosDeclined(false)}><ScrollText size={16} />Review the terms again</button> : <>
                <button onClick={() => setTosDeclined(true)}>I don't agree</button>
                <button className="primary" onClick={() => { updateSettings({ tosAccepted: true, tosVersion: TOS_VERSION }); setTosOpen(false); toast('Welcome to BlendForge — happy creating!'); }}><Check size={16} />I agree — start creating</button>
              </>}
            </div>
          </div>
        </div>
      )}
      {paletteOpen && (
        <div className="modal-back" onClick={() => setPaletteOpen(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="panel-head"><Search size={19} /><input autoFocus placeholder="Search commands… (add cube, export, rig, render…)" value={paletteQuery} onChange={e => setPaletteQuery(e.target.value)} style={{ flex: 1 }} /><button className="iconbtn" onClick={() => setPaletteOpen(false)}><X size={19} /></button></div>
            <div className="modal-body">
              {filteredCommands.map((c, i) => <button key={i} className="cmdrow" onClick={() => { setPaletteOpen(false); setPaletteQuery(''); c.run(); }}><span style={{ flex: 1, textAlign: 'left' }}>{c.label}</span><span className="pill">{c.hint}</span></button>)}
              <div className="hint">{ALL_COMMANDS.length.toLocaleString()} operations available — type to search (showing first {filteredCommands.length}).</div>
              {!filteredCommands.length && <div className="hint">No commands match “{paletteQuery}”.</div>}
            </div>
          </div>
        </div>
      )}
      {sketchOpen && (
        <div className="modal-back" onClick={() => setSketchOpen(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="panel-head"><h2>Sketch pad</h2><button className="iconbtn" onClick={() => setSketchOpen(false)}><X size={19} /></button></div>
            <div className="modal-body">
              <canvas
                ref={sketchCanvasRef} className="sketchpad"
                onPointerDown={e => { (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId); sketchDrawRef.current = { last: sketchPos(e), drawing: true }; }}
                onPointerMove={e => {
                  const d = sketchDrawRef.current; const cv = sketchCanvasRef.current!; if (!d?.drawing) return;
                  const ctx = cv.getContext('2d')!; const p = sketchPos(e);
                  ctx.strokeStyle = sketchEraser ? '#fdfdf8' : sketchColor; ctx.lineWidth = sketchEraser ? sketchSize * 3 : sketchSize; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
                  ctx.beginPath(); ctx.moveTo(d.last.x, d.last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); d.last = p;
                }}
                onPointerUp={() => { sketchDrawRef.current = null; }}
              />
              <div className="row">
                <input type="color" value={sketchColor} onChange={e => setSketchColor(e.target.value)} style={{ flex: '0 0 64px' }} />
                <button className={sketchEraser ? 'active' : ''} onClick={() => setSketchEraser(!sketchEraser)}>Eraser</button>
                <button onClick={() => { const cv = sketchCanvasRef.current!; const ctx = cv.getContext('2d')!; ctx.fillStyle = '#fdfdf8'; ctx.fillRect(0, 0, cv.width, cv.height); }}>Clear</button>
              </div>
              <SliderRow label="Brush size" value={sketchSize} min={1} max={24} step={1} onChange={setSketchSize} fmt={(v: number) => String(Math.round(v))} />
              <div className="row">
                <button className="primary" onClick={saveSketch}><Check size={16} />Place sketch in scene</button>
                <button onClick={() => { const cv = sketchCanvasRef.current!; const a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = 'sketch.png'; a.click(); }}>Download PNG</button>
              </div>
            </div>
          </div>
        </div>
      )}
      <input ref={fileInputRef} type="file" accept="image/*,.obj,.stl,.glb,.gltf,.fbx,.3mf,.json" style={{ display: 'none' }} onChange={onFileChosen} />
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </div>
  );
}
