#!/usr/bin/env node
// BlendForge MCP server + HTTP bridge.
// Stdout is reserved for MCP stdio transport — all logs go to stderr.
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.BLENDFORGE_BRIDGE_PORT || '8787', 10);
const HOST = process.env.BLENDFORGE_BRIDGE_HOST || '127.0.0.1';
const TOKEN = process.env.BLENDFORGE_TOKEN || '';
const PROJECT_FILE = process.env.BLENDFORGE_PROJECT
  ? resolve(process.env.BLENDFORGE_PROJECT)
  : join(__dirname, '..', 'blendforge-project.json');
const EXPORT_DIR = join(__dirname, '..', 'exports');
mkdirSync(EXPORT_DIR, { recursive: true });

const uid = (p = 'o') => p + Math.random().toString(36).slice(2, 9);
const log = (...a) => console.error('[blendforge-mcp]', ...a);

// ---------- project state ----------
function defaultWorld() {
  return { background: '#05070d', fogEnabled: false, fogDensity: 0.012, envPreset: 'studio', envIntensity: 0.65, gravity: -9.8, wind: 0.6, exposure: 1.05, toneMapping: 'aces', shadows: true, skyMode: 'color', chromaKey: false, seed: 7, terrainHeight: 2.2, terrainSize: 30, terrainRes: 40 };
}
function blankProject(name = 'MCP Project') {
  return { name, objects: [], keyframes: [], fps: 24, durationFrames: 96, currentFrame: 1, loop: true, world: defaultWorld(), folder: 'MCP', tags: 'mcp' };
}
function loadProject() {
  try {
    if (existsSync(PROJECT_FILE)) { const p = JSON.parse(readFileSync(PROJECT_FILE, 'utf8')); if (p && Array.isArray(p.objects)) return p; }
  } catch (e) { log('project load failed:', e.message); }
  return blankProject();
}
let fileProject = loadProject();
let appProject = null;      // last state pushed by the live app
let appStateAt = 0;
let fileProjectAt = 0;
let commandQueue = [];
let lastRender = null;      // {image, at}
let renderWaiters = [];
function saveProjectFile() { try { mkdirSync(dirname(PROJECT_FILE), { recursive: true }); writeFileSync(PROJECT_FILE, JSON.stringify(fileProject, null, 2)); fileProjectAt = Date.now(); } catch (e) { log('save failed:', e.message); } }
function currentProject() { return appProject && appStateAt >= fileProjectAt ? appProject : fileProject; }
function setProject(p, alsoFile = true) {
  appProject = p; appStateAt = Date.now();
  if (alsoFile) { fileProject = p; saveProjectFile(); }
}
function enqueue(type, args = {}) {
  const cmd = { id: uid('c'), type, args, at: Date.now() };
  commandQueue.push(cmd);
  log(`queued ${type} (${commandQueue.length} pending)`);
  return cmd;
}
function findObject(project, ref) {
  if (!ref) return project.objects[project.objects.length - 1] || null;
  return project.objects.find(o => o.id === ref || o.name === ref) || null;
}

// ---------- mesh generation (server-side, app-compatible format) ----------
function assignUV(mesh) {
  mesh.faceUVs = mesh.faces.map(f => f.map(() => [0, 0]));
  return mesh;
}
// Match the app's primitive finalization: weld duplicated seam/pole vertices
// and remove degenerate faces before these meshes are exported or displayed.
function weldServerMesh(input, eps = 1e-6) {
  const map = new Map(), lookup = new Map(), vertices = [], faces = [], faceUVs = [], colors = [];
  const seenFaces = new Set();
  input.vertices.forEach((v, i) => {
    if (!v.every(Number.isFinite)) { map.set(i, -1); return; }
    const cell = v.map(x => Math.floor(x / eps));
    let found = -1;
    // Check adjacent hash cells too. Rounding only one cell can split a seam
    // when two mathematically identical points lie on opposite sides of a
    // rounding boundary.
    search: for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const candidates = lookup.get(`${cell[0] + dx}_${cell[1] + dy}_${cell[2] + dz}`) || [];
      for (const ni of candidates) if (vertices[ni].every((x, k) => Math.abs(x - v[k]) <= eps)) { found = ni; break search; }
    }
    if (found >= 0) map.set(i, found);
    else {
      const ni = vertices.length, key = cell.join('_');
      if (!lookup.has(key)) lookup.set(key, []);
      lookup.get(key).push(ni); map.set(i, ni); vertices.push([...v]);
      if (input.colors) colors.push([...(input.colors[i] ?? [1, 1, 1])]);
    }
  });
  input.faces.forEach((f, fi) => {
    if (!f || f.length < 3) return;
    const nf = [], nuv = [], seen = new Set();
    f.forEach((oldIndex, corner) => {
      const mapped = map.get(oldIndex);
      if (mapped === undefined || mapped < 0 || seen.has(mapped)) return;
      seen.add(mapped); nf.push(mapped);
      if (input.faceUVs) nuv.push(input.faceUVs[fi]?.[corner] ?? [0, 0]);
    });
    if (nf.length < 3) return;
    const key = [...nf].sort((a, b) => a - b).join('_');
    if (seenFaces.has(key)) return;
    seenFaces.add(key); faces.push(nf); if (input.faceUVs) faceUVs.push(nuv);
  });
  const out = { vertices, faces };
  if (input.faceUVs) out.faceUVs = faceUVs;
  if (input.colors) out.colors = colors;
  return out;
}
function finalizeServerMesh(mesh) { return assignUV(weldServerMesh(mesh)); }
function boxMesh([sx = 1, sy = 1, sz = 1] = []) {
  const x = sx / 2, y = sy / 2, z = sz / 2;
  return finalizeServerMesh({ vertices: [[-x,-y,-z],[x,-y,-z],[x,y,-z],[-x,y,-z],[-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z]], faces: [[3,2,1,0],[6,7,4,5],[7,3,0,4],[2,6,5,1],[7,6,2,3],[0,1,5,4]] });
}
function sphereMesh(r = 0.55, seg = 18, rings = 12) {
  const vs = [], fs = [];
  for (let j = 0; j <= rings; j++) { const phi = j / rings * Math.PI; for (let i = 0; i <= seg; i++) { const th = i / seg * Math.PI * 2; vs.push([r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th)]); } }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1; if (j > 0) fs.push([a, c, b]); if (j < rings - 1) fs.push([b, c, d]); if (j === 0) fs.push([a, c, d]); if (j === rings - 1) fs.push([a, c, b]); }
  return finalizeServerMesh({ vertices: vs, faces: fs.map(f => [...f].reverse()) });
}
function cylinderMesh(rt, rb, h, seg = 18) {
  const vs = [], fs = [], hh = h / 2;
  for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2; vs.push([rb * Math.cos(t), -hh, rb * Math.sin(t)]); }
  for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2; vs.push([rt * Math.cos(t), hh, rt * Math.sin(t)]); }
  const ct = vs.length; vs.push([0, hh, 0]); const cb = vs.length; vs.push([0, -hh, 0]);
  for (let i = 0; i < seg; i++) { fs.push([i, i + 1, seg + 1 + i + 1, seg + 1 + i]); fs.push([ct, seg + 1 + i, seg + 1 + i + 1]); fs.push([cb, i + 1, i]); }
  return finalizeServerMesh({ vertices: vs, faces: fs.map(f => [...f].reverse()) });
}
function torusMesh(R = 0.55, r = 0.22, seg = 22, tube = 12) {
  const vs = [], fs = [];
  for (let i = 0; i <= seg; i++) for (let j = 0; j <= tube; j++) { const u = i / seg * Math.PI * 2, v = j / tube * Math.PI * 2; vs.push([(R + r * Math.cos(v)) * Math.cos(u), r * Math.sin(v), (R + r * Math.cos(v)) * Math.sin(u)]); }
  for (let i = 0; i < seg; i++) for (let j = 0; j < tube; j++) { const a = i * (tube + 1) + j, b = a + tube + 1; fs.push([a, b, b + 1, a + 1]); }
  return finalizeServerMesh({ vertices: vs, faces: fs.map(f => [...f].reverse()) });
}
function icosahedronMesh(radius = 0.6) {
  const t = (1 + Math.sqrt(5)) / 2;
  const raw = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]];
  const vertices = raw.map(v => { const n = Math.hypot(...v); return v.map(x => x / n * radius); });
  const faces = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
  return finalizeServerMesh({ vertices, faces });
}
function torusKnotMesh(seg = 48, tube = 10, p = 2, q = 3, radius = 0.55) {
  const points = [], frames = [];
  for (let i = 0; i <= seg; i++) {
    const u = i / seg * Math.PI * 2;
    points.push([radius * (2 + Math.cos(q * u)) * Math.cos(p * u), radius * (2 + Math.cos(q * u)) * Math.sin(p * u), radius * Math.sin(q * u)]);
  }
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
  for (let i = 0; i <= seg; i++) {
    const tangent = norm(sub(points[Math.min(seg, i + 1)], points[Math.max(0, i - 1)]));
    const arbitrary = Math.abs(tangent[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const n = norm(cross(arbitrary, tangent));
    frames.push({ n, b: norm(cross(tangent, n)) });
  }
  // The curve is periodic, but one-sided endpoint tangents produce different
  // frames at u=0 and u=2π. Reuse the first frame at the closing ring.
  points[seg] = [...points[0]];
  frames[seg] = { n: [...frames[0].n], b: [...frames[0].b] };
  const vertices = [], faces = [], tubeRadius = 0.22;
  for (let i = 0; i <= seg; i++) for (let j = 0; j <= tube; j++) {
    const a = j / tube * Math.PI * 2, f = frames[i];
    vertices.push(points[i].map((x, k) => x + tubeRadius * (f.n[k] * Math.cos(a) + f.b[k] * Math.sin(a))));
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < tube; j++) { const a = i * (tube + 1) + j, b = a + tube + 1; faces.push([a, b, b + 1, a + 1]); }
  return finalizeServerMesh({ vertices, faces: faces.map(f => [...f].reverse()) });
}
function primitiveMesh(kind = 'cube') {
  switch (kind) {
    case 'sphere': return sphereMesh();
    case 'cylinder': return cylinderMesh(0.38, 0.38, 1.1, 20);
    case 'cone': return cylinderMesh(0.001, 0.55, 1.1, 20);
    case 'torus': return torusMesh();
    case 'plane': return assignUV({ vertices: [[-1,0,-1],[1,0,-1],[1,0,1],[-1,0,1]], faces: [[0,2,3,1]] });
    case 'icosahedron': return icosahedronMesh();
    case 'knot': return torusKnotMesh();
    case 'disc': return cylinderMesh(0.55, 0.55, 0.08, 24);
    default: return boxMesh([1, 1, 1]);
  }
}
const matOf = (color = '#f97316', extra = {}) => ({ color, metallic: 0.1, roughness: 0.5, emission: '#000000', emissionIntensity: 0, opacity: 1, textureKind: 'none', textureScale: 1, bumpScale: 0, envMapIntensity: 0.7, ...extra });
const modsOf = () => ({ subdiv: false, subdivLevels: 1, mirrorX: false, mirrorY: false, mirrorZ: false, arrayCount: 1, arrayOffset: [0, 0, 0], wireframe: false, solidify: 0 });

// Server-side counterpart of the app's non-destructive display modifiers.
// Export files must describe what the user sees, including hidden-object and
// modifier filtering, even when no live app is connected.
function cloneServerMesh(mesh) { return JSON.parse(JSON.stringify(mesh)); }
function combineServerMeshes(parts) {
  const vertices = [], faces = [], faceUVs = [], colors = []; let hasUV = false, hasColor = false;
  for (const part of parts) {
    const source = part.mesh, offset = vertices.length;
    vertices.push(...source.vertices.map(v => [...v]));
    hasUV ||= !!source.faceUVs; hasColor ||= !!source.colors;
    source.vertices.forEach((_v, i) => colors.push(source.colors?.[i] ? [...source.colors[i]] : [1, 1, 1]));
    source.faces.forEach((f, fi) => {
      faces.push(f.map(i => i + offset));
      faceUVs.push(source.faceUVs?.[fi]?.map(u => [...u]) ?? f.map(() => [0, 0]));
    });
  }
  const out = { vertices, faces };
  if (hasUV) out.faceUVs = faceUVs;
  if (hasColor) out.colors = colors;
  return out;
}
function serverNormals(mesh) {
  const normals = mesh.vertices.map(() => [0, 0, 0]);
  for (const f of mesh.faces) {
    if (f.length < 3) continue;
    const a = mesh.vertices[f[0]], b = mesh.vertices[f[1]], c = mesh.vertices[f[2]];
    if (!a || !b || !c) continue;
    const u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const i of f) if (normals[i]) for (let k = 0; k < 3; k++) normals[i][k] += n[k];
  }
  return normals.map(n => { const l = Math.hypot(...n) || 1; return n.map(x => x / l); });
}
function subdivideServerMesh(input, levels) {
  let mesh = cloneServerMesh(input);
  for (let level = 0; level < Math.max(1, Math.min(3, Math.round(levels || 1))); level++) {
    const edgeMid = new Map();
    const mid = (a, b) => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (!edgeMid.has(key)) {
        const va = mesh.vertices[a], vb = mesh.vertices[b];
        edgeMid.set(key, mesh.vertices.length);
        mesh.vertices.push(va.map((x, i) => (x + vb[i]) / 2));
        if (mesh.colors) mesh.colors.push(va.map((x, i) => (x + (mesh.colors[b]?.[i] ?? x)) / 2));
      }
      return edgeMid.get(key);
    };
    const nextFaces = [], nextUV = [];
    mesh.faces.forEach((f, fi) => {
      if (f.length < 3) return;
      const center = mesh.vertices.length;
      mesh.vertices.push([0, 1, 2].map(k => f.reduce((s, i) => s + mesh.vertices[i][k], 0) / f.length));
      if (mesh.colors) mesh.colors.push([...(mesh.colors[f[0]] ?? [1, 1, 1])]);
      const mids = f.map((a, i) => mid(a, f[(i + 1) % f.length]));
      f.forEach((a, i) => {
        nextFaces.push([a, mids[i], center, mids[(i + f.length - 1) % f.length]]);
        if (mesh.faceUVs) {
          const uv = mesh.faceUVs[fi] ?? [];
          nextUV.push([uv[i] ?? [0, 0], uv[(i + 1) % f.length] ?? [0, 0], [0.5, 0.5], uv[(i + f.length - 1) % f.length] ?? [0, 0]]);
        }
      });
    });
    mesh.faces = nextFaces;
    if (mesh.faceUVs) mesh.faceUVs = nextUV;
  }
  return mesh;
}
function serverDisplayMesh(input, mods) {
  let mesh = cloneServerMesh(input);
  if (mods?.solidify) {
    const normals = serverNormals(mesh), thickness = mods.solidify, count = mesh.vertices.length;
    const top = cloneServerMesh(mesh), bottom = cloneServerMesh(mesh);
    top.vertices = mesh.vertices.map((v, i) => v.map((x, k) => x + normals[i][k] * thickness / 2));
    bottom.vertices = mesh.vertices.map((v, i) => v.map((x, k) => x - normals[i][k] * thickness / 2));
    bottom.faces = bottom.faces.map(f => [...f].reverse());
    const combined = combineServerMeshes([{ mesh: top }, { mesh: bottom }]);
    const edges = new Map();
    mesh.faces.forEach(f => f.forEach((a, i) => { const b = f[(i + 1) % f.length], k = a < b ? `${a}_${b}` : `${b}_${a}`; edges.set(k, (edges.get(k) ?? 0) + 1); }));
    mesh.faces.forEach(f => f.forEach((a, i) => {
      const b = f[(i + 1) % f.length], k = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (edges.get(k) === 1) combined.faces.push([a, b, b + count, a + count]);
    }));
    mesh = combined;
  }
  for (const [enabled, axis] of [[mods?.mirrorX, 0], [mods?.mirrorY, 1], [mods?.mirrorZ, 2]]) {
    if (!enabled) continue;
    const reflected = cloneServerMesh(mesh);
    reflected.vertices = reflected.vertices.map(v => v.map((x, i) => i === axis ? -x : x));
    reflected.faces = reflected.faces.map(f => [...f].reverse());
    if (reflected.faceUVs) reflected.faceUVs = reflected.faceUVs.map(f => [...f].reverse());
    mesh = combineServerMeshes([{ mesh }, { mesh: reflected }]);
  }
  const count = Math.max(1, Math.min(64, Math.round(mods?.arrayCount || 1)));
  if (count > 1) {
    const parts = [{ mesh }], off = mods.arrayOffset || [0, 0, 0];
    for (let i = 1; i < count; i++) {
      const copy = cloneServerMesh(mesh);
      copy.vertices = copy.vertices.map(v => v.map((x, k) => x + off[k] * i));
      parts.push({ mesh: copy });
    }
    mesh = combineServerMeshes(parts);
  }
  if (mods?.subdiv) mesh = subdivideServerMesh(mesh, mods.subdivLevels);
  return mesh;
}
function mkObj(name, mesh, material, position = [0, 0.6, 0], extra = {}) {
  return { id: uid('o'), name, kind: 'mesh', mesh, position, rotation: [0, 0, 0], scale: [1, 1, 1], material, visible: true, locked: false, modifiers: modsOf(), smoothShading: false, ...extra };
}
function partBox(parts, name, size, color, pos, rot = [0, 0, 0], extraMat = {}) { parts.push(mkObj(name, boxMesh(size), matOf(color, extraMat), pos, { rotation: rot })); }
function partCyl(parts, name, rt, rb, h, color, pos, rot = [0, 0, 0], extraMat = {}) { parts.push(mkObj(name, cylinderMesh(rt, rb, h, 16), matOf(color, extraMat), pos, { rotation: rot })); }
function partSph(parts, name, r, color, pos, extra = {}) { const o = mkObj(name, sphereMesh(r, 16, 12), matOf(color), pos, { smoothShading: true, ...extra }); parts.push(o); }
function recipeObjects(recipe, base = [0, 0, 0]) {
  const p = []; const [bx, by, bz] = base;
  const P = (x, y, z) => [bx + x, by + y, bz + z];
  switch (recipe) {
    case 'chair': partBox(p, 'Seat', [0.95, 0.09, 0.9], '#8a5a33', P(0, 0.62, 0)); partBox(p, 'Back', [0.95, 1, 0.09], '#8a5a33', P(0, 1.15, -0.42));
      [[-0.4, 0.36], [0.4, 0.36], [-0.4, -0.36], [0.4, -0.36]].forEach(([x, z]) => partBox(p, 'Leg', [0.09, 0.62, 0.09], '#8a5a33', P(x, 0.31, z))); break;
    case 'table': partBox(p, 'Top', [2, 0.1, 1.1], '#6e4525', P(0, 0.95, 0));
      [[-0.88, -0.44], [0.88, -0.44], [-0.88, 0.44], [0.88, 0.44]].forEach(([x, z]) => partBox(p, 'Leg', [0.1, 0.95, 0.1], '#6e4525', P(x, 0.47, z)));
      partCyl(p, 'Mug', 0.09, 0.075, 0.18, '#2563eb', P(0.5, 1.09, 0.2)); break;
    case 'house': partBox(p, 'Walls', [2.4, 1.6, 2], '#d6c7a8', P(0, 0.8, 0), [0, 0, 0], { roughness: 0.85 });
      partBox(p, 'RoofL', [1.55, 0.1, 2.3], '#9c3d2e', P(-0.62, 2.02, 0), [0, 0, 38]); partBox(p, 'RoofR', [1.55, 0.1, 2.3], '#9c3d2e', P(0.62, 2.02, 0), [0, 0, -38]);
      partBox(p, 'Door', [0.55, 1.05, 0.08], '#5b3a22', P(0, 0.53, 1.02)); partBox(p, 'Window', [0.5, 0.5, 0.06], '#7dd3fc', P(-0.75, 1.05, 1.02), [0, 0, 0], { emission: '#38bdf8', emissionIntensity: 0.3 });
      partBox(p, 'Window', [0.5, 0.5, 0.06], '#7dd3fc', P(0.75, 1.05, 1.02), [0, 0, 0], { emission: '#38bdf8', emissionIntensity: 0.3 }); break;
    case 'robot': partBox(p, 'Torso', [0.85, 1, 0.55], '#64748b', P(0, 1.45, 0), [0, 0, 0], { metallic: 0.65, roughness: 0.35 });
      partBox(p, 'Head', [0.62, 0.55, 0.55], '#64748b', P(0, 2.3, 0)); partSph(p, 'EyeL', 0.07, '#22d3ee', P(-0.15, 2.38, 0.29), { material: matOf('#22d3ee', { emission: '#06b6d4', emissionIntensity: 2 }) }); partSph(p, 'EyeR', 0.07, '#22d3ee', P(0.15, 2.38, 0.29), { material: matOf('#22d3ee', { emission: '#06b6d4', emissionIntensity: 2 }) });
      partCyl(p, 'ArmL', 0.11, 0.09, 0.85, '#f97316', P(-0.6, 1.55, 0), [0, 0, 14]); partCyl(p, 'ArmR', 0.11, 0.09, 0.85, '#f97316', P(0.6, 1.55, 0), [0, 0, -14]);
      partCyl(p, 'LegL', 0.13, 0.11, 0.85, '#64748b', P(-0.22, 0.5, 0)); partCyl(p, 'LegR', 0.13, 0.11, 0.85, '#64748b', P(0.22, 0.5, 0)); break;
    case 'car': partBox(p, 'Body', [2.2, 0.5, 1], '#dc2626', P(0, 0.55, 0), [0, 0, 0], { metallic: 0.55, roughness: 0.32 }); partBox(p, 'Cabin', [1.15, 0.45, 0.9], '#1e293b', P(-0.15, 1, 0));
      [[-0.75, 0.52], [0.75, 0.52], [-0.75, -0.52], [0.75, -0.52]].forEach(([x, z]) => partCyl(p, 'Wheel', 0.26, 0.26, 0.16, '#151515', P(x, 0.26, z), [90, 0, 0])); break;
    case 'rocket': partCyl(p, 'Body', 0.32, 0.38, 1.7, '#e2e8f0', P(0, 1.2, 0)); partCyl(p, 'Nose', 0.02, 0.32, 0.75, '#dc2626', P(0, 2.42, 0));
      partBox(p, 'FinL', [0.08, 0.75, 0.55], '#dc2626', P(-0.42, 0.62, 0), [0, 0, -18]); partBox(p, 'FinR', [0.08, 0.75, 0.55], '#dc2626', P(0.42, 0.62, 0), [0, 0, 18]); break;
    case 'tree': partCyl(p, 'Trunk', 0.09, 0.16, 1.1, '#6b4423', P(0, 0.55, 0)); partCyl(p, 'Foliage', 0.02, 0.85, 1.5, '#2e7d32', P(0, 1.75, 0)); partCyl(p, 'Foliage2', 0.02, 0.38, 1, '#43a047', P(0, 3.1, 0)); break;
    case 'lamp': partCyl(p, 'Pole', 0.05, 0.07, 2.6, '#1f2937', P(0, 1.3, 0)); partSph(p, 'Bulb', 0.17, '#fef3c7', P(0.4, 2.6, 0), { material: matOf('#fef3c7', { emission: '#fde68a', emissionIntensity: 2 }) }); break;
    case 'mountain': partCyl(p, 'Mountain', 0.05, 1.6, 2.6, '#6b7280', P(0, 1.3, 0)); partCyl(p, 'SnowCap', 0.05, 0.55, 1, '#f8fafc', P(0, 2.15, 0)); break;
    case 'snowman': partSph(p, 'Base', 0.62, '#f1f5f9', P(0, 0.55, 0)); partSph(p, 'Mid', 0.44, '#f1f5f9', P(0, 1.35, 0)); partSph(p, 'Head', 0.32, '#f1f5f9', P(0, 2, 0));
      partCyl(p, 'Hat', 0.22, 0.22, 0.34, '#111827', P(0, 2.45, 0)); partCyl(p, 'Nose', 0.005, 0.045, 0.32, '#f97316', P(0, 1.98, 0.4), [90, 0, 0]); break;
    case 'building': partBox(p, 'Building', [2, 5, 2], '#64748b', P(0, 2.5, 0), [0, 0, 0], { textureKind: 'windows' }); break;
    case 'sword': partBox(p, 'Blade', [0.16, 1.3, 0.03], '#cbd5e1', P(0, 1, 0), [0, 0, 0], { metallic: 0.9, roughness: 0.22 }); partBox(p, 'Guard', [0.42, 0.08, 0.12], '#b45309', P(0, 0.32, 0)); partCyl(p, 'Grip', 0.045, 0.045, 0.3, '#4a2c14', P(0, 0.15, 0)); break;
    default: partBox(p, recipe || 'Object', [1, 1, 1], '#f97316', P(0, 0.5, 0));
  }
  return p;
}
function promptObjects(prompt) {
  const text = ' ' + String(prompt || '').toLowerCase() + ' ';
  const hits = ['chair', 'table', 'house', 'robot', 'car', 'rocket', 'tree', 'lamp', 'mountain', 'snowman', 'building', 'sword'].filter(w => text.includes(w));
  if (hits.length) return hits.flatMap(h => recipeObjects(h));
  let h = 7; for (const c of String(prompt)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const rnd = () => { h = (h * 1103515245 + 12345) & 0x7fffffff; return h / 0x7fffffff; };
  const colors = ['#f97316', '#38bdf8', '#a78bfa', '#34d399', '#f472b6', '#facc15'];
  const p = [];
  for (let i = 0; i < 5; i++) {
    const kind = Math.floor(rnd() * 3);
    const o = mkObj('AI Sculpture part', kind === 0 ? boxMesh([0.8, 0.8, 0.8]) : kind === 1 ? cylinderMesh(0.42, 0.42, 0.8, 16) : sphereMesh(0.45, 14, 10), matOf(colors[Math.floor(rnd() * colors.length)]), [(rnd() - 0.5) * 1.4, 0.45 + i * 0.72, (rnd() - 0.5) * 1.4], { rotation: [rnd() * 30 - 15, rnd() * 90, 0] });
    p.push(o);
  }
  return p;
}
// minimal 4x4 helpers for exporters (own transform + parent chain)
function matMul(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
function trsMatrix(pos, rotDeg, scl) {
  const [x, y, z] = rotDeg.map(v => v * Math.PI / 180); const [cx, cy, cz] = [Math.cos(x), Math.cos(y), Math.cos(z)]; const [sx, sy, sz] = [Math.sin(x), Math.sin(y), Math.sin(z)];
  const Rx = [1,0,0,0, 0,cz,sz,0, 0,-sz,cz,0, 0,0,0,1]; // placeholder replaced below
  void Rx;
  const m = new Float64Array(16);
  // R = Rz*Ry*Rx applied via explicit product of elementary matrices (column-major)
  const e = (arr) => arr;
  const X = e([1,0,0,0, 0,cy,-sy,0, 0,sy,cy,0, 0,0,0,1]); // note: we build with (x,y,z) naming below consistently
  void X;
  // Build rotation from euler XYZ directly:
  const c1 = cz, s1 = sz, c2 = cy, s2 = Math.sin(y), c3 = cx, s3 = sx;
  // Using standard matrix for Euler order 'XYZ' (R = Rx then Ry then Rz extrinsic is ambiguous) — for exports, compose elementary matrices:
  const mX = [1,0,0,0, 0,c3,s3,0, 0,-s3,c3,0, 0,0,0,1];
  const mY = [c2,0,-s2,0, 0,1,0,0, s2,0,c2,0, 0,0,0,1];
  const mZ = [c1,s1,0,0, -s1,c1,0,0, 0,0,1,0, 0,0,0,1];
  let R = matMul(mZ, matMul(mY, mX));
  const S = [scl[0],0,0,0, 0,scl[1],0,0, 0,0,scl[2],0, pos[0],pos[1],pos[2],1];
  void m; void R;
  R = matMul(mZ, matMul(mY, mX));
  return matMul(S, R);
}
function applyMat(m, v) { return [m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12], m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13], m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]]; }
function worldVerts(project, obj) {
  const byId = new Map(project.objects.map(o => [o.id, o]));
  let m = trsMatrix(obj.position || [0,0,0], obj.rotation || [0,0,0], obj.scale || [1,1,1]);
  let parent = obj.parentId ? byId.get(obj.parentId) : null; const guard = new Set();
  while (parent && !guard.has(parent.id)) { guard.add(parent.id); m = matMul(trsMatrix(parent.position || [0,0,0], parent.rotation || [0,0,0], parent.scale || [1,1,1]), m); parent = parent.parentId ? byId.get(parent.parentId) : null; }
  return serverDisplayMesh(obj.mesh, obj.modifiers).vertices.map(v => applyMat(m, v));
}
function exportableMeshes(project) {
  return project.objects.filter(o => o.kind === 'mesh' && o.mesh && o.visible !== false && !objectHasHiddenAncestor(project, o));
}
function objectHasHiddenAncestor(project, obj) {
  const byId = new Map(project.objects.map(o => [o.id, o])); const seen = new Set(); let parent = obj.parentId ? byId.get(obj.parentId) : null;
  while (parent && !seen.has(parent.id)) { if (parent.visible === false) return true; seen.add(parent.id); parent = parent.parentId ? byId.get(parent.parentId) : null; }
  return false;
}
function exportSTLText(project) {
  let out = `solid BlendForge\n`;
  for (const o of exportableMeshes(project)) {
    const mesh = serverDisplayMesh(o.mesh, o.modifiers), vs = worldVerts(project, o);
    for (const f of mesh.faces) for (let i = 1; i + 1 < f.length; i++) {
      const [a, b, c] = [vs[f[0]], vs[f[i]], vs[f[i + 1]]];
      out += ` facet normal 0 0 0\n  outer loop\n`;
      for (const v of [a, b, c]) out += `   vertex ${v[0]} ${v[1]} ${v[2]}\n`;
      out += '  endloop\n endfacet\n';
    }
  }
  return out + 'endsolid BlendForge\n';
}
function exportOBJText(project) {
  let out = '# BlendForge export\n'; let off = 0;
  for (const o of exportableMeshes(project)) {
    const mesh = serverDisplayMesh(o.mesh, o.modifiers), vs = worldVerts(project, o);
    out += `o ${o.name.replace(/\s+/g, '_')}\n`;
    vs.forEach(v => { out += `v ${v[0]} ${v[1]} ${v[2]}\n`; });
    mesh.faces.forEach(f => { out += `f ${f.map(i => i + 1 + off).join(' ')}\n`; });
    off += vs.length;
  }
  return out;
}

// ---------- MCP tools ----------
const TOOLS = [
  { name: 'get_project', description: 'Return the full current BlendForge project (objects, meshes summarised lightly is NOT done — full JSON). Use list_objects for a compact view.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_objects', description: 'List scene objects with kind, transform, material colour and vertex/face counts.', inputSchema: { type: 'object', properties: {} } },
  { name: 'create_project', description: 'Start a fresh project with the given name. Clears the live app scene too (undoable there).', inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
  { name: 'add_primitive', description: 'Add a primitive mesh (cube, sphere, cylinder, cone, torus, plane, disc) at a position with a PBR colour.', inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'disc', 'icosahedron', 'knot'] }, name: { type: 'string' }, position: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, color: { type: 'string' }, metallic: { type: 'number' }, roughness: { type: 'number' } }, required: ['kind'] } },
  { name: 'add_light', description: 'Add a sun/point/spot/area light.', inputSchema: { type: 'object', properties: { type: { type: 'string', enum: ['sun', 'point', 'spot', 'area'] }, name: { type: 'string' }, color: { type: 'string' }, intensity: { type: 'number' }, position: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } } } },
  { name: 'add_camera', description: 'Add a camera object (can be keyframed/piloted in the app).', inputSchema: { type: 'object', properties: { name: { type: 'string' }, position: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, rotation: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, fov: { type: 'number' } } } },
  { name: 'transform_object', description: 'Set position/rotation(degrees)/scale of an object by id or name.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, position: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, rotation: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, scale: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } } } },
  { name: 'set_material', description: 'Set PBR material fields on a mesh (by id or name).', inputSchema: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, color: { type: 'string' }, metallic: { type: 'number' }, roughness: { type: 'number' }, emission: { type: 'string' }, emissionIntensity: { type: 'number' }, opacity: { type: 'number' } } } },
  { name: 'delete_object', description: 'Delete an object (and descendants) by id or name.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } } },
  { name: 'duplicate_object', description: 'Duplicate an object (and its subtree) by id or name.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } } },
  { name: 'apply_recipe', description: 'Build a ready-made editable object: chair, table, house, robot, car, rocket, tree, lamp, mountain, snowman, building, sword.', inputSchema: { type: 'object', properties: { recipe: { type: 'string' }, position: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } }, required: ['recipe'] } },
  { name: 'build_from_prompt', description: 'Text-to-3D: build editable scene objects from a text prompt (keyword builds, else procedural sculpture).', inputSchema: { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] } },
  { name: 'set_keyframe', description: 'Insert an animation keyframe for an object at a frame.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, frame: { type: 'number' }, position: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, rotation: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }, scale: { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } }, required: ['frame'] } },
  { name: 'export_project', description: 'Export the project to exports/ as blendforge.json, stl or obj on this host. Returns file paths.', inputSchema: { type: 'object', properties: { format: { type: 'string', enum: ['json', 'stl', 'obj'] }, filename: { type: 'string' } }, required: ['format'] } },
  { name: 'list_recipes', description: 'List the ready-made object recipes available to apply_recipe, plus primitive kinds for add_primitive.', inputSchema: { type: 'object', properties: {} } },
  { name: 'scene_stats', description: 'Counts of objects by kind, meshes, triangles, keyframes and clips in the current project.', inputSchema: { type: 'object', properties: {} } },
  { name: 'render_snapshot', description: 'Ask the connected BlendForge app to render the current view (or camera) to PNG and return the image. Requires the app connected with MCP enabled.', inputSchema: { type: 'object', properties: {} } },
];
function summarize(project) {
  return project.objects.map(o => ({ id: o.id, name: o.name, kind: o.kind, position: o.position, rotation: o.rotation, scale: o.scale, parentId: o.parentId || null, materialColor: o.material?.color, verts: o.mesh?.vertices?.length ?? 0, faces: o.mesh?.faces?.length ?? 0 }));
}
function runTool(name, args = {}) {
  const project = cloneProject(currentProject());
  switch (name) {
    case 'get_project': return { project };
    case 'list_objects': return { projectName: project.name, count: project.objects.length, keyframes: project.keyframes?.length ?? 0, objects: summarize(project), bridgePendingCommands: commandQueue.length, appConnected: !!appProject };
    case 'create_project': {
      const p = blankProject(args.name || 'MCP Project');
      // keep a default ground + sun + camera so the live app looks sensible
      p.objects = [
        mkObj('Ground', (() => { const m = primitiveMesh('plane'); m.vertices = m.vertices.map(v => [v[0] * 20, 0, v[2] * 20]); return m; })(), matOf('#14532d', { roughness: 0.95 }), [0, 0, 0]),
        { id: uid('o'), name: 'Sun', kind: 'light', position: [6, 9, 4], rotation: [-50, 30, 0], scale: [1, 1, 1], material: matOf('#ffffff'), visible: true, locked: false, modifiers: modsOf(), smoothShading: false, light: { type: 'sun', color: '#fff4e0', intensity: 2.6, angle: 0.6, distance: 0, shadow: true, size: 1 } },
        { id: uid('o'), name: 'Camera', kind: 'camera', position: [6.5, 5, 8], rotation: [-28, 38, 0], scale: [1, 1, 1], material: matOf('#ffffff'), visible: true, locked: false, modifiers: modsOf(), smoothShading: false, camera: { fov: 50, clipStart: 0.1, clipEnd: 200 } },
      ];
      setProject(p);
      enqueue('set_project', { project: p });
      return { ok: true, created: p.name, objects: summarize(p) };
    }
    case 'add_primitive': {
      const kind = args.kind;
      const supported = ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'disc', 'icosahedron', 'knot'];
      if (!supported.includes(kind)) throw new Error('Unsupported primitive kind: ' + kind);
      const mesh = primitiveMesh(kind);
      const o = mkObj(args.name || kind[0].toUpperCase() + kind.slice(1), mesh, matOf(args.color || '#f97316', { metallic: args.metallic ?? 0.1, roughness: args.roughness ?? 0.5 }), args.position || [0, 0.6, 0], { smoothShading: kind === 'sphere' || kind === 'torus' || kind === 'knot' });
      project.objects.push(o); setProject(project);
      enqueue('add_object', { object: o });
      return { ok: true, object: summarize({ objects: [o] })[0], note: commandQueue.length ? 'Also sent live to the app.' : '' };
    }
    case 'add_light': {
      const type = args.type || 'sun';
      const o = { id: uid('o'), name: args.name || (type[0].toUpperCase() + type.slice(1) + ' Light'), kind: 'light', position: args.position || (type === 'sun' ? [6, 9, 4] : [2, 3, 2]), rotation: [-50, 30, 0], scale: [1, 1, 1], material: matOf('#ffffff'), visible: true, locked: false, modifiers: modsOf(), smoothShading: false, light: { type, color: args.color || '#fff4e0', intensity: args.intensity ?? (type === 'sun' ? 2.6 : 18), angle: 0.6, distance: 0, shadow: type !== 'point', size: 1 } };
      project.objects.push(o); setProject(project); enqueue('add_object', { object: o });
      return { ok: true, object: o.name, id: o.id };
    }
    case 'add_camera': {
      const o = { id: uid('o'), name: args.name || 'Camera', kind: 'camera', position: args.position || [6.5, 5, 8], rotation: args.rotation || [-28, 38, 0], scale: [1, 1, 1], material: matOf('#ffffff'), visible: true, locked: false, modifiers: modsOf(), smoothShading: false, camera: { fov: args.fov || 50, clipStart: 0.1, clipEnd: 200 } };
      project.objects.push(o); setProject(project); enqueue('add_object', { object: o });
      return { ok: true, object: o.name, id: o.id };
    }
    case 'transform_object': {
      const o = findObject(project, args.id || args.name); if (!o) throw new Error('Object not found: ' + (args.id || args.name));
      if (args.position) o.position = args.position; if (args.rotation) o.rotation = args.rotation; if (args.scale) o.scale = args.scale;
      setProject(project); enqueue('transform_object', { id: o.id, name: o.name, position: o.position, rotation: o.rotation, scale: o.scale });
      return { ok: true, object: { name: o.name, position: o.position, rotation: o.rotation, scale: o.scale } };
    }
    case 'set_material': {
      const o = findObject(project, args.id || args.name); if (!o) throw new Error('Object not found: ' + (args.id || args.name));
      o.material = { ...matOf(o.material?.color || '#888888'), ...(o.material || {}), color: args.color ?? o.material?.color, metallic: args.metallic ?? o.material?.metallic ?? 0.1, roughness: args.roughness ?? o.material?.roughness ?? 0.5, emission: args.emission ?? o.material?.emission ?? '#000000', emissionIntensity: args.emissionIntensity ?? o.material?.emissionIntensity ?? 0, opacity: args.opacity ?? o.material?.opacity ?? 1 };
      setProject(project); enqueue('set_material', { id: o.id, name: o.name, ...o.material });
      return { ok: true, object: o.name, material: o.material };
    }
    case 'delete_object': {
      const o = findObject(project, args.id || args.name); if (!o) throw new Error('Object not found');
      const kill = new Set([o.id]); let grew = true;
      while (grew) { grew = false; project.objects.forEach(x => { if (x.parentId && kill.has(x.parentId) && !kill.has(x.id)) { kill.add(x.id); grew = true; } }); }
      project.objects = project.objects.filter(x => !kill.has(x.id)); project.keyframes = (project.keyframes || []).filter(k => !kill.has(k.objectId));
      setProject(project); enqueue('delete_object', { id: o.id, name: o.name });
      return { ok: true, deleted: o.name, count: kill.size };
    }
    case 'duplicate_object': {
      const o = findObject(project, args.id || args.name); if (!o) throw new Error('Object not found');
      const ids = new Set([o.id]); let grew = true;
      while (grew) { grew = false; project.objects.forEach(x => { if (x.parentId && ids.has(x.parentId) && !ids.has(x.id)) { ids.add(x.id); grew = true; } }); }
      const idMap = new Map([...ids].map(id => [id, uid('o')]));
      const copies = project.objects.filter(x => ids.has(x.id)).map(x => {
        const copy = JSON.parse(JSON.stringify(x)); copy.id = idMap.get(x.id); copy.name = x.name + ' copy';
        copy.parentId = x.parentId && idMap.has(x.parentId) ? idMap.get(x.parentId) : x.parentId;
        if (x.id === o.id) copy.position = [x.position[0] + 0.4, x.position[1], x.position[2] + 0.4];
        if (copy.skin) {
          copy.skin.weights = Object.fromEntries(Object.entries(copy.skin.weights).map(([bone, weights]) => [idMap.get(bone) ?? bone, weights]));
          copy.skin.bindInverse = Object.fromEntries(Object.entries(copy.skin.bindInverse).map(([bone, matrix]) => [bone === '__object__' ? bone : idMap.get(bone) ?? bone, matrix]));
        }
        return copy;
      });
      const copiedKeys = (project.keyframes || []).filter(k => ids.has(k.objectId)).map(k => ({ ...JSON.parse(JSON.stringify(k)), id: uid('k'), objectId: idMap.get(k.objectId) }));
      project.objects.push(...copies); project.keyframes = [...(project.keyframes || []), ...copiedKeys];
      setProject(project); enqueue('add_objects', { objects: copies });
      // Keyframes are included in the full-state command below when present;
      // the app also accepts them through the project payload.
      if (copiedKeys.length) enqueue('set_project', { project });
      return { ok: true, duplicated: o.name + ' → ' + copies[0].name, id: copies[0].id, count: copies.length };
    }
    case 'apply_recipe': {
      const recipe = String(args.recipe || '').toLowerCase();
      const known = ['chair', 'table', 'house', 'robot', 'car', 'rocket', 'tree', 'lamp', 'mountain', 'snowman', 'building', 'sword'];
      const use = known.includes(recipe) ? recipe : known.find(k => recipe.includes(k)) || 'cube';
      let objs;
      if (use === 'cube') { objs = [mkObj('Cube', boxMesh([1, 1, 1]), matOf('#f97316'), args.position || [0, 0.6, 0])]; }
      else objs = recipeObjects(use, args.position || [0, 0, 0]);
      project.objects.push(...objs); setProject(project);
      enqueue('add_objects', { objects: objs });
      return { ok: true, recipe: use, added: objs.map(o => o.name) };
    }
    case 'build_from_prompt': {
      const objs = promptObjects(args.prompt);
      project.objects.push(...objs); setProject(project);
      enqueue('add_objects', { objects: objs });
      return { ok: true, added: objs.length, names: objs.map(o => o.name), note: 'Built as editable objects (not a picture).' };
    }
    case 'set_keyframe': {
      const o = findObject(project, args.id || args.name); if (!o) throw new Error('Object not found');
      const kf = { id: uid('k'), frame: Math.round(args.frame), objectId: o.id, position: args.position || [...o.position], rotation: args.rotation || [...o.rotation], scale: args.scale || [...o.scale], channels: ['location', 'rotation', 'scale'] };
      project.keyframes = [...(project.keyframes || []).filter(k => !(k.objectId === kf.objectId && k.frame === kf.frame)), kf];
      project.durationFrames = Math.max(project.durationFrames || 96, kf.frame);
      setProject(project); enqueue('set_keyframe', { id: o.id, name: o.name, frame: kf.frame, position: kf.position, rotation: kf.rotation, scale: kf.scale, channels: kf.channels, interp: kf.interp });
      return { ok: true, keyframe: { object: o.name, frame: kf.frame } };
    }
    case 'export_project': {
      const fmt = args.format;
      if (!['json', 'stl', 'obj'].includes(fmt)) throw new Error('Unsupported format ' + fmt);
      const slug = (project.name || 'blendforge').toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || 'blendforge';
      const filename = String(args.filename || `${slug}.${fmt === 'json' ? 'blendforge.json' : fmt}`);
      const path = resolve(EXPORT_DIR, filename);
      // Only a plain file name is accepted. Absolute paths, nested paths and
      // ../ traversal must never escape the dedicated export directory.
      if (dirname(path) !== EXPORT_DIR || filename.includes('\0')) throw new Error('filename must be a plain file name inside exports/');
      let content;
      if (fmt === 'json') content = JSON.stringify(project, null, 2);
      else if (fmt === 'stl') content = exportSTLText(project);
      else content = exportOBJText(project);
      writeFileSync(path, content);
      return { ok: true, path, bytes: Buffer.byteLength(content), format: fmt, projectFile: PROJECT_FILE };
    }
    case 'list_recipes': {
      return { ok: true, recipes: ['chair', 'table', 'house', 'robot', 'car', 'rocket', 'tree', 'lamp', 'mountain', 'snowman', 'building', 'sword'], primitives: ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'disc', 'icosahedron', 'knot'] };
    }
    case 'scene_stats': {
      const byKind = {};
      let tris = 0, meshes = 0;
      for (const o of project.objects) {
        byKind[o.kind || 'mesh'] = (byKind[o.kind || 'mesh'] || 0) + 1;
        if (o.mesh) { meshes++; for (const f of o.mesh.faces || []) tris += Math.max(0, f.length - 2); }
      }
      return { ok: true, project: project.name, objects: project.objects.length, meshes, triangles: tris, keyframes: (project.keyframes || []).length, clips: (project.clips || []).length, durationFrames: project.durationFrames, fps: project.fps, byKind };
    }
    default: throw new Error('Unknown tool ' + name);
  }
}
function cloneProject(p) { return JSON.parse(JSON.stringify(p)); }
function stripMeshes(p) {
  const c = cloneProject(p);
  c.objects = c.objects.map(o => ({ ...o, mesh: o.mesh ? { vertices: o.mesh.vertices.length, faces: o.mesh.faces.length, note: 'counts only — export json for full mesh data' } : undefined }));
  return c;
}
async function runRenderSnapshot() {
  const started = Date.now();
  enqueue('render_snapshot', {});
  return await new Promise((resolvePromise) => {
    const waiter = (render) => resolvePromise(render);
    renderWaiters.push(waiter);
    setTimeout(() => {
      renderWaiters = renderWaiters.filter(w => w !== waiter);
      if (lastRender && lastRender.at >= started - 1000) resolvePromise(lastRender);
      else resolvePromise(null);
    }, 12000);
  });
}

// ---------- MCP server ----------
const server = new Server({ name: 'blendforge', version: '1.1.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;
  try {
    if (name === 'render_snapshot') {
      const render = await runRenderSnapshot();
      if (!render?.image) return { isError: true, content: [{ type: 'text', text: 'No render received. Open BlendForge, go to MCP · AI, enable the bridge (keep the tab open), then try again. The command is queued and will render when the app connects.' }] };
      const m = String(render.image).match(/^data:image\/png;base64,(.*)$/s);
      const saved = join(EXPORT_DIR, `render-${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
      if (m) { try { writeFileSync(saved, Buffer.from(m[1], 'base64')); } catch {} }
      return { content: [{ type: 'text', text: `Rendered BlendForge scene, saved to ${saved}` }, ...(m ? [{ type: 'image', data: m[1], mimeType: 'image/png' }] : [{ type: 'text', text: 'Render returned but was not base64 PNG.' }])] };
    }
    const result = runTool(name, args || {});
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: `BlendForge tool ${name} failed: ${e.message}` }] };
  }
});

// ---------- HTTP bridge ----------
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-BlendForge-Token', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolvePromise) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 32 * 1024 * 1024) { req.destroy(); resolvePromise(null); return; } chunks.push(c); });
    req.on('end', () => { try { resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { resolvePromise(null); } });
    req.on('error', () => resolvePromise(null));
  });
}
const bridge = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-BlendForge-Token', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' }); return res.end(); }
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const authed = !TOKEN || req.headers['x-blendforge-token'] === TOKEN;
  try {
    if (url.pathname === '/health' && req.method === 'GET') return sendJson(res, 200, { service: 'BlendForge MCP Bridge', version: '1.1.0', project: currentProject().name, objects: currentProject().objects.length, pendingCommands: commandQueue.length, appConnected: !!appProject, appStateAt: appStateAt || null, projectFile: PROJECT_FILE, tokenRequired: !!TOKEN });
    if (url.pathname === '/' && req.method === 'GET') return sendJson(res, 200, { service: 'BlendForge MCP Bridge', version: '1.1.0', endpoints: ['/health', '/bridge/state (GET|POST)', '/bridge/commands (GET drains, POST enqueues)', '/bridge/render (POST render PNG from app)'], tools: TOOLS.map(t => t.name) });
    if (!authed) return sendJson(res, 401, { error: 'Invalid or missing X-BlendForge-Token' });
    if (url.pathname === '/bridge/state' && req.method === 'GET') return sendJson(res, 200, { project: currentProject(), at: Math.max(appStateAt, fileProjectAt) || null, source: appProject && appStateAt >= fileProjectAt ? 'app' : 'file' });
    if (url.pathname === '/bridge/state' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body?.project?.objects) return sendJson(res, 400, { error: 'Expected {project} with objects[]' });
      appProject = body.project; appStateAt = Date.now(); fileProject = body.project; saveProjectFile();
      return sendJson(res, 200, { ok: true, objects: body.project.objects.length });
    }
    if (url.pathname === '/bridge/commands' && req.method === 'GET') {
      const cmds = commandQueue; commandQueue = [];
      return sendJson(res, 200, { commands: cmds, project: currentProject() });
    }
    if (url.pathname === '/bridge/commands' && req.method === 'POST') {
      const body = await readBody(req);
      const cmd = body?.command || body;
      if (!cmd?.type) return sendJson(res, 400, { error: 'Expected {type, args}' });
      const queued = enqueue(cmd.type, cmd.args || {});
      return sendJson(res, 200, { ok: true, queued });
    }
    if (url.pathname === '/bridge/render' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body?.image) return sendJson(res, 400, { error: 'Expected {image: dataUrl}' });
      lastRender = { image: body.image, at: Date.now() };
      const waiters = renderWaiters; renderWaiters = [];
      waiters.forEach(w => w(lastRender));
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 404, { error: 'Not found: ' + url.pathname });
  } catch (e) { return sendJson(res, 500, { error: e.message }); }
});
bridge.listen(PORT, HOST, () => log(`HTTP bridge listening on http://${HOST}:${PORT} (project file: ${PROJECT_FILE})${TOKEN ? ' [token required]' : ' [no token — loopback only by default]'}`));

const transport = new StdioServerTransport();
await server.connect(transport);
log('MCP server ready (stdio). Tools:', TOOLS.map(t => t.name).join(', '));
