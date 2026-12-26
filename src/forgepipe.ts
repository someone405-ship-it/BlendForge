// ForgePipe — an original declarative pipe-language modelling engine for BlendForge.
// Inspired by the concept of chained modelling scripts (primitives -> ops -> boolean
// -> assertions), implemented from scratch on top of BlendForge's own mesh kernel.
// Programs are transactional: if any assert fails, nothing is added to the scene.
import * as THREE from 'three';
import type { MeshData, Vec3 } from './types';
import {
  boxMesh, sphereMesh, cylinderMesh, cloneMesh, combineMeshes, transformMesh, tubeBetween,
  subdivideMesh, decimateMesh, relaxMesh, weldMesh, fillHoles, solidifyMesh,
  extrudeFace, insetFace, bevelFace, spinFaces, booleanMesh, vertexNormals, meshStats,
} from './mesh';

export interface PipePart { name: string; mesh: MeshData; color?: string; metallic?: number; roughness?: number }
export interface PipeResult { parts: PipePart[]; shown: string[] | null; log: string[] }

const MATS: Record<string, { color: string; metallic: number; roughness: number }> = {
  steel: { color: '#9aa3ad', metallic: 1, roughness: 0.35 },
  gold: { color: '#d4af37', metallic: 1, roughness: 0.28 },
  copper: { color: '#b87333', metallic: 1, roughness: 0.35 },
  plastic: { color: '#e11d48', metallic: 0, roughness: 0.45 },
  matteblack: { color: '#17181c', metallic: 0.1, roughness: 0.85 },
  neon: { color: '#22d3ee', metallic: 0.2, roughness: 0.4 },
  wood: { color: '#a9743f', metallic: 0, roughness: 0.72 },
  clay: { color: '#c2703e', metallic: 0, roughness: 0.9 },
};

function splitTopLevel(src: string, separators: string[]): string[] {
  const out: string[] = []; let depth = 0; let inStr: string | null = null; let cur = '';
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inStr) { cur += ch; if (ch === inStr) inStr = null; continue; }
    if (ch === '"' || ch === "'") { inStr = ch; cur += ch; continue; }
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth === 0 && separators.includes(ch)) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}
function stripComments(src: string): string {
  return src.split('\n').map(line => {
    let inStr: string | null = null;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inStr) { if (ch === inStr) inStr = null; continue; }
      if (ch === '"' || ch === "'") { inStr = ch; continue; }
      if (ch === '#') return line.slice(0, i);
    }
    return line;
  }).join('\n');
}
type Arg = number | string;
function parseArgs(raw: string, lineNo: number): Arg[] {
  const t = raw.trim();
  if (!t) return [];
  return splitTopLevel(t, [',']).map(piece => {
    const a = piece.trim();
    if (!a) throw new Error(`Line ${lineNo}: empty argument`);
    if ((a.startsWith('"') && a.endsWith('"')) || (a.startsWith("'") && a.endsWith("'"))) return a.slice(1, -1);
    if (/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(a)) return parseFloat(a);
    if (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(a)) return a;
    throw new Error(`Line ${lineNo}: cannot parse argument "${a}"`);
  });
}
function parseCall(seg: string, lineNo: number): { name: string; args: Arg[] } {
  const m = seg.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*$/s);
  if (!m) throw new Error(`Line ${lineNo}: expected a call like box(2,1,1) or opName(...), got "${seg.trim()}"`);
  return { name: m[1], args: parseArgs(m[2], lineNo) };
}
function num(a: Arg | undefined, lineNo: number, what: string): number {
  if (typeof a !== 'number') throw new Error(`Line ${lineNo}: ${what} must be a number`);
  return a;
}
function ident(a: Arg | undefined, lineNo: number, what: string): string {
  if (typeof a !== 'string') throw new Error(`Line ${lineNo}: ${what} must be a name`);
  return a;
}
function bboxOf(mesh: MeshData) {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  mesh.vertices.forEach(v => v.forEach((x, i) => { min[i] = Math.min(min[i], x); max[i] = Math.max(max[i], x); }));
  return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as Vec3 };
}
function faceCentroid(mesh: MeshData, f: number[]): Vec3 {
  const c = f.reduce((a, vi) => [a[0] + mesh.vertices[vi][0], a[1] + mesh.vertices[vi][1], a[2] + mesh.vertices[vi][2]], [0, 0, 0] as Vec3);
  return [c[0] / f.length, c[1] / f.length, c[2] / f.length];
}
function faceNormal(mesh: MeshData, f: number[]): THREE.Vector3 {
  const a = new THREE.Vector3(...mesh.vertices[f[0]]);
  const b = new THREE.Vector3(...mesh.vertices[f[1]]);
  const c = new THREE.Vector3(...mesh.vertices[f[2]]);
  return b.sub(a).cross(c.sub(a)).normalize();
}
function selectorMatches(mesh: MeshData, f: number[], selRaw: string): boolean {
  const sel = selRaw.toLowerCase();
  if (sel === 'all') return true;
  const n0 = faceNormal(mesh, f);
  const c = faceCentroid(mesh, f);
  const bb = bboxOf(mesh);
  // Some source primitives wind top/bottom quads inward; orient the normal
  // away from the bbox centre so selectors behave consistently everywhere.
  const centre = new THREE.Vector3((bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2);
  const outward = new THREE.Vector3(c[0], c[1], c[2]).sub(centre);
  const n = outward.lengthSq() > 1e-9 && n0.dot(outward) < 0 ? n0.clone().negate() : n0;
  const tol = 0.04;
  switch (sel) {
    case 'top': return n.y > 0.7 && Math.abs(c[1] - bb.max[1]) < Math.max(tol, bb.size[1] * 0.06);
    case 'bottom': return n.y < -0.7 && Math.abs(c[1] - bb.min[1]) < Math.max(tol, bb.size[1] * 0.06);
    case 'sides': case 'side': case 'vertical': return Math.abs(n.y) < 0.3;
    case 'horizontal': return Math.abs(n.y) > 0.7;
    case 'front': return n.z > 0.7;
    case 'back': return n.z < -0.7;
    case 'left': return n.x < -0.7;
    case 'right': return n.x > 0.7;
    case 'rim': {
      const band = Math.max(0.06, bb.size[1] * 0.2);
      return Math.abs(n.y) < 0.35 && (c[1] > bb.max[1] - band || c[1] < bb.min[1] + band);
    }
    default: return false;
  }
}
function applyToFaces(mesh: MeshData, sel: string, op: (m: MeshData, face: number) => MeshData, lineNo: number): MeshData {
  const targets: Vec3[] = [];
  mesh.faces.forEach(f => { if (selectorMatches(mesh, f, sel)) targets.push(faceCentroid(mesh, f)); });
  if (!targets.length) throw new Error(`Line ${lineNo}: selector "${sel}" matched no faces`);
  let cur = mesh;
  const remaining = [...targets];
  let guard = 0;
  while (remaining.length && guard++ < 512) {
    let best = -1; let bestD = Infinity; let bestT = -1;
    cur.faces.forEach((f, fi) => {
      const c = faceCentroid(cur, f);
      remaining.forEach((t, ti) => {
        const d = Math.hypot(c[0] - t[0], c[1] - t[1], c[2] - t[2]);
        if (d < bestD) { bestD = d; best = fi; bestT = ti; }
      });
    });
    if (best < 0 || bestD > 0.12) break;
    remaining.splice(bestT, 1);
    cur = op(cur, best);
  }
  return cur;
}
function xform(mesh: MeshData, pos: Vec3, rotDeg: Vec3, scl: Vec3): MeshData {
  const M = new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(
      THREE.MathUtils.degToRad(rotDeg[0]), THREE.MathUtils.degToRad(rotDeg[1]), THREE.MathUtils.degToRad(rotDeg[2]))),
    new THREE.Vector3(...scl));
  return transformMesh(mesh, M);
}
function translate(mesh: MeshData, d: Vec3): MeshData {
  const c = cloneMesh(mesh);
  c.vertices = c.vertices.map(v => [v[0] + d[0], v[1] + d[1], v[2] + d[2]] as Vec3);
  return c;
}

interface PartState { mesh: MeshData; color?: string; metallic?: number; roughness?: number }

function evalPrimary(seg: string, env: Map<string, PartState>, lineNo: number): PartState {
  const t = seg.trim();
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(t)) {
    const p = env.get(t);
    if (!p) throw new Error(`Line ${lineNo}: unknown name "${t}" (assign it first, e.g. ${t} = box(1,1,1))`);
    return { mesh: cloneMesh(p.mesh), color: p.color, metallic: p.metallic, roughness: p.roughness };
  }
  const call = parseCall(t, lineNo);
  const a = call.args;
  switch (call.name) {
    case 'box': return { mesh: boxMesh([num(a[0], lineNo, 'width'), num(a[1], lineNo, 'height'), num(a[2], lineNo, 'depth')]) };
    case 'sphere': return { mesh: sphereMesh(num(a[0], lineNo, 'radius'), 22, 16) };
    case 'cyl': return { mesh: a.length >= 3 ? cylinderMesh(num(a[0], lineNo, 'radiusTop'), num(a[1], lineNo, 'radiusBottom'), num(a[2], lineNo, 'height'), 26) : cylinderMesh(num(a[0], lineNo, 'radius'), num(a[0], lineNo, 'radius'), num(a[1], lineNo, 'height'), 26) };
    case 'cone': { const r = num(a[0], lineNo, 'radius'); return { mesh: cylinderMesh(Math.max(0.01, r * 0.02), r, num(a[1], lineNo, 'height'), 26) }; }
    case 'rod': {
      const p1: Vec3 = [num(a[0], lineNo, 'x1'), num(a[1], lineNo, 'y1'), num(a[2], lineNo, 'z1')];
      const p2: Vec3 = [num(a[3], lineNo, 'x2'), num(a[4], lineNo, 'y2'), num(a[5], lineNo, 'z2')];
      return { mesh: tubeBetween(p1, p2, num(a[6], lineNo, 'radius'), 12) };
    }
    default: throw new Error(`Line ${lineNo}: unknown primitive "${call.name}" (try box, sphere, cyl, cone, rod or a variable name)`);
  }
}

function applyOp(part: PartState, seg: string, env: Map<string, PartState>, lineNo: number, log: string[]): PartState {
  const call = parseCall(seg, lineNo);
  const a = call.args;
  const mesh = part.mesh;
  const need = (name: string) => {
    const p = env.get(name);
    if (!p) throw new Error(`Line ${lineNo}: unknown part "${name}"`);
    return cloneMesh(p.mesh);
  };
  switch (call.name) {
    case 'move': return { ...part, mesh: translate(mesh, [num(a[0], lineNo, 'dx'), num(a[1], lineNo, 'dy'), num(a[2], lineNo, 'dz')]) };
    case 'lift': return { ...part, mesh: translate(mesh, [0, num(a[0], lineNo, 'dy'), 0]) };
    case 'rot': return { ...part, mesh: xform(mesh, [0, 0, 0], [num(a[0], lineNo, 'rx'), num(a[1], lineNo, 'ry'), num(a[2], lineNo, 'rz')], [1, 1, 1]) };
    case 'scale': {
      const s: Vec3 = a.length >= 3 ? [num(a[0], lineNo, 'sx'), num(a[1], lineNo, 'sy'), num(a[2], lineNo, 'sz')] : [num(a[0], lineNo, 's'), num(a[0], lineNo, 's'), num(a[0], lineNo, 's')];
      return { ...part, mesh: xform(mesh, [0, 0, 0], [0, 0, 0], s) };
    }
    case 'subdiv': return { ...part, mesh: subdivideMesh(mesh, Math.max(1, Math.round(num(a[0] ?? 1, lineNo, 'levels')))) };
    case 'decimate': return { ...part, mesh: decimateMesh(mesh, Math.max(16, Math.floor(mesh.vertices.length * num(a[0], lineNo, 'fraction')))) };
    case 'smooth': return { ...part, mesh: relaxMesh(mesh, Math.round(num(a[0] ?? 3, lineNo, 'passes')), num(a[1] ?? 0.35, lineNo, 'strength')) };
    case 'repair': return { ...part, mesh: fillHoles(weldMesh(mesh, 1e-4)) };
    case 'shell': return { ...part, mesh: solidifyMesh(mesh, num(a[0], lineNo, 'thickness')) };
    case 'inflate': {
      const amt = num(a[0], lineNo, 'amount');
      const normals = vertexNormals(mesh);
      const c = cloneMesh(mesh);
      c.vertices = c.vertices.map((v, i) => [v[0] + normals[i].x * amt, v[1] + normals[i].y * amt, v[2] + normals[i].z * amt] as Vec3);
      return { ...part, mesh: c };
    }
    case 'flatten': {
      const minY = Math.min(...mesh.vertices.map(v => v[1]));
      const band = num(a[0] ?? 0.6, lineNo, 'band');
      const c = cloneMesh(mesh);
      c.vertices = c.vertices.map(v => (Math.abs(v[1] - minY) < band ? [v[0], minY, v[2]] as Vec3 : v));
      return { ...part, mesh: c };
    }
    case 'twist': {
      const deg = num(a[0], lineNo, 'degrees');
      const axisName = a[1] !== undefined ? ident(a[1], lineNo, 'axis').toLowerCase() : 'y';
      const ai = axisName === 'x' ? 0 : axisName === 'z' ? 2 : 1;
      const others = [0, 1, 2].filter(i => i !== ai);
      const bb = bboxOf(mesh);
      const lo = bb.min[ai], span = Math.max(1e-9, bb.max[ai] - lo);
      const c = cloneMesh(mesh);
      c.vertices = c.vertices.map(v => {
        const t = (v[ai] - lo) / span;
        const ang = THREE.MathUtils.degToRad(deg * t);
        const cos = Math.cos(ang), sin = Math.sin(ang);
        const u = v[others[0]], w = v[others[1]];
        const out = [...v] as Vec3;
        out[others[0]] = u * cos - w * sin;
        out[others[1]] = u * sin + w * cos;
        return out;
      });
      return { ...part, mesh: c };
    }
    case 'mirror': {
      const axisName = a[0] !== undefined ? ident(a[0], lineNo, 'axis').toLowerCase() : 'x';
      const ai = axisName === 'y' ? 1 : axisName === 'z' ? 2 : 0;
      const c = cloneMesh(mesh);
      c.vertices = c.vertices.map(v => { const o = [...v] as Vec3; o[ai] = -o[ai]; return o; });
      c.faces = c.faces.map(f => [...f].reverse()); // reflection flips winding; reverse to restore it
      return { ...part, mesh: combineMeshes([{ mesh }, { mesh: c }]) };
    }
    case 'pattern_grid': {
      const nx = Math.max(1, Math.round(num(a[0], lineNo, 'countX')));
      const nz = Math.max(1, Math.round(num(a[1], lineNo, 'countZ')));
      const dx = num(a[2], lineNo, 'dx'); const dz = num(a[3], lineNo, 'dz');
      const dy = a[4] !== undefined ? num(a[4], lineNo, 'dy') : 0;
      const parts: { mesh: MeshData }[] = [];
      for (let ix = 0; ix < nx; ix++) for (let iz = 0; iz < nz; iz++)
        parts.push({ mesh: translate(mesh, [dx * ix, dy * iz, dz * iz]) });
      return { ...part, mesh: combineMeshes(parts) };
    }
    case 'pattern_linear': {
      const count = Math.max(1, Math.round(num(a[0], lineNo, 'count')));
      const d: Vec3 = [num(a[1], lineNo, 'dx'), num(a[2], lineNo, 'dy'), num(a[3], lineNo, 'dz')];
      const parts = Array.from({ length: count }, (_, i) => ({ mesh: translate(mesh, [d[0] * i, d[1] * i, d[2] * i]) }));
      return { ...part, mesh: combineMeshes(parts) };
    }
    case 'pattern_radial': {
      const count = Math.max(2, Math.round(num(a[0], lineNo, 'count')));
      const axis = ident(a[1] ?? 'y', lineNo, 'axis').toLowerCase();
      const rot: Vec3 = axis === 'x' ? [1, 0, 0] : axis === 'z' ? [0, 0, 1] : [0, 1, 0];
      const parts = Array.from({ length: count }, (_, i) => {
        const ang = (i / count) * 360;
        return { mesh: xform(mesh, [0, 0, 0], [rot[0] * ang, rot[1] * ang, rot[2] * ang], [1, 1, 1]) };
      });
      return { ...part, mesh: combineMeshes(parts) };
    }
    case 'union': return { ...part, mesh: booleanMesh(mesh, need(ident(a[0], lineNo, 'part')), 'union', 40) };
    case 'cut': return { ...part, mesh: booleanMesh(mesh, need(ident(a[0], lineNo, 'part')), 'difference', 40) };
    case 'intersect': return { ...part, mesh: booleanMesh(mesh, need(ident(a[0], lineNo, 'part')), 'intersect', 40) };
    case 'merge': return { ...part, mesh: combineMeshes([{ mesh }, { mesh: need(ident(a[0], lineNo, 'part')) }]) };
    case 'bevel': {
      const sel = ident(a[0], lineNo, 'selector'); const amt = num(a[1], lineNo, 'amount');
      return { ...part, mesh: applyToFaces(mesh, sel, (m, f) => bevelFace(m, f, amt), lineNo) };
    }
    case 'extrude': {
      const sel = ident(a[0], lineNo, 'selector'); const amt = num(a[1], lineNo, 'amount');
      return { ...part, mesh: applyToFaces(mesh, sel, (m, f) => extrudeFace(m, f, amt), lineNo) };
    }
    case 'inset': {
      const sel = ident(a[0], lineNo, 'selector'); const amt = num(a[1], lineNo, 'amount');
      return { ...part, mesh: applyToFaces(mesh, sel, (m, f) => insetFace(m, f, amt), lineNo) };
    }
    case 'spin': {
      const sel = ident(a[0], lineNo, 'selector'); const deg = num(a[1], lineNo, 'degrees'); const steps = Math.round(num(a[2] ?? 12, lineNo, 'steps'));
      return { ...part, mesh: applyToFaces(mesh, sel, (m, f) => { const c = faceCentroid(m, m.faces[f]); return spinFaces(m, [f], [0, 0, 1], c, deg, steps); }, lineNo) };
    }
    case 'mat': {
      const v = ident(a[0], lineNo, 'material');
      const preset = MATS[v.toLowerCase().replace(/\s+/g, '')];
      if (preset) return { ...part, color: preset.color, metallic: preset.metallic, roughness: preset.roughness };
      if (/^#?[0-9a-fA-F]{6}$/.test(v)) return { ...part, color: v.startsWith('#') ? v : '#' + v };
      throw new Error(`Line ${lineNo}: unknown material "${v}" (use a hex colour like "#d4af37" or steel/gold/copper/plastic/neon/wood/clay)`);
    }
    case 'log': log.push(String(a[0] ?? '')); return part;
    default: throw new Error(`Line ${lineNo}: unknown op "${call.name}"`);
  }
}

function evalExpr(expr: string, env: Map<string, PartState>, lineNo: number, log: string[]): PartState {
  const segs = splitTopLevel(expr, ['|']).map(x => x.trim()).filter(Boolean);
  if (!segs.length) throw new Error(`Line ${lineNo}: empty expression`);
  let part = evalPrimary(segs[0], env, lineNo);
  for (let i = 1; i < segs.length; i++) part = applyOp(part, segs[i], env, lineNo, log);
  return part;
}

function measure(kind: string, partName: string, env: Map<string, PartState>, lineNo: number): number | boolean {
  const p = env.get(partName);
  if (!p) throw new Error(`Line ${lineNo}: assert refers to unknown part "${partName}"`);
  const s = meshStats(p.mesh);
  switch (kind) {
    case 'volume': return s.volume;
    case 'size_x': return s.dims[0];
    case 'size_y': return s.dims[1];
    case 'size_z': return s.dims[2];
    case 'tris': return s.tris;
    case 'verts': return s.verts;
    case 'watertight': return s.watertight;
    case 'grounded': return Math.abs(Math.min(...p.mesh.vertices.map(v => v[1]))) < 0.05;
    default: throw new Error(`Line ${lineNo}: unknown measurement "${kind}" (volume, size_x/y/z, tris, verts, watertight, grounded)`);
  }
}

export function executePipe(source: string): PipeResult {
  const log: string[] = [];
  const env = new Map<string, PartState>();
  const order: string[] = [];
  const shownExplicit: string[] = [];
  const statements = splitTopLevel(stripComments(source), ['\n', ';']);
  statements.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const stmt = raw.trim();
    if (!stmt) return;
    if (/^assert\b/.test(stmt)) {
      const rest = stmt.slice(6).trim();
      // boolean form: assert watertight(part) / assert grounded(part)
      const boolM = rest.match(/^(watertight|grounded)\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)$/);
      if (boolM) {
        const v = measure(boolM[1], boolM[2], env, lineNo);
        if (!v) throw new Error(`Assert failed (line ${lineNo}): ${boolM[1]}(${boolM[2]}) is false — nothing was added (script rolled back)`);
        log.push(`assert ok: ${boolM[1]}(${boolM[2]})`);
        return;
      }
      const cmpM = rest.match(/^(volume|size_x|size_y|size_z|tris|verts)\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)\s*(>=|<=|==|!=|>|<)\s*(-?\d+(?:\.\d+)?)$/);
      if (!cmpM) throw new Error(`Line ${lineNo}: cannot parse assert "${stmt}" (try: assert volume(part) > 1.5)`);
      const actual = measure(cmpM[1], cmpM[2], env, lineNo) as number;
      const target = parseFloat(cmpM[4]);
      const op = cmpM[3];
      const pass = op === '>' ? actual > target : op === '<' ? actual < target : op === '>=' ? actual >= target : op === '<=' ? actual <= target : op === '!=' ? Math.abs(actual - target) > 0.01 : Math.abs(actual - target) <= 0.01;
      if (!pass) throw new Error(`Assert failed (line ${lineNo}): ${cmpM[1]}(${cmpM[2]}) = ${actual.toFixed(3)}, expected ${op} ${target} — nothing was added (script rolled back)`);
      log.push(`assert ok: ${cmpM[1]}(${cmpM[2]}) ${op} ${target} (actual ${actual.toFixed(3)})`);
      return;
    }
    // assignment: name = expr   (first '=' at top level, lhs is a bare name)
    const eqIdx = (() => {
      let depth = 0; let inStr: string | null = null;
      for (let i = 0; i < stmt.length; i++) {
        const ch = stmt[i];
        if (inStr) { if (ch === inStr) inStr = null; continue; }
        if (ch === '"' || ch === "'") { inStr = ch; continue; }
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === '=' && depth === 0) return i;
      }
      return -1;
    })();
    if (eqIdx > 0) {
      const name = stmt.slice(0, eqIdx).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`Line ${lineNo}: invalid part name "${name}"`);
      const rhs = stmt.slice(eqIdx + 1).trim();
      if (/^show\s*\(/.test(rhs)) throw new Error(`Line ${lineNo}: show(...) cannot be assigned`);
      const part = evalExpr(rhs, env, lineNo, log);
      env.set(name, part);
      if (!order.includes(name)) order.push(name);
      return;
    }
    if (/^show\s*\(/.test(stmt)) {
      const call = parseCall(stmt.replace(/^\s+/, ''), lineNo);
      const who = ident(call.args[0], lineNo, 'part name');
      if (!env.has(who)) throw new Error(`Line ${lineNo}: show(${who}) — no such part`);
      shownExplicit.push(who);
      return;
    }
    if (/^log\s*\(/.test(stmt)) {
      const call = parseCall(stmt, lineNo);
      log.push(String(call.args[0] ?? ''));
      return;
    }
    // bare expression statement: evaluate for side effects (log)
    evalExpr(stmt, env, lineNo, log);
  });
  const parts: PipePart[] = order.map(name => {
    const p = env.get(name)!;
    return { name, mesh: p.mesh, color: p.color, metallic: p.metallic, roughness: p.roughness };
  });
  return { parts, shown: shownExplicit.length ? shownExplicit : null, log };
}

export const PIPE_SAMPLES: Record<string, string> = {
  'Flange plate': `# A machined flange: disc with a centre bore and a bevelled rim
_plate = cyl(2, 0.4) | move(0, 0.2, 0)
_bore = cyl(0.7, 1.4) | move(0, 0.2, 0)
flange = _plate | cut(_bore) | bevel(top, 0.06) | repair() | mat("steel")
assert watertight(flange)
assert grounded(flange)
assert volume(flange) > 3
log("flange ready")`,
  'Corner bracket': `# Two plates joined, brushed-metal finish
_back = box(3, 2.4, 0.25) | move(0, 1.2, -0.9)
_base = box(3, 0.25, 2) | move(0, 0.125, 0)
bracket = _back | merge(_base) | mat("steel")
assert grounded(bracket)
assert size_y(bracket) > 2`,
  'Gear': `# Disc + radial teeth + hub, axle hole cut last
_teeth = box(0.45, 0.35, 0.45) | move(1.65, 0.35, 0) | pattern_radial(8, y)
_disc = cyl(1.55, 0.35) | move(0, 0.35, 0)
_hub = cyl(0.5, 0.6) | move(0, 0.35, 0)
_axle = cyl(0.28, 1.4) | move(0, 0.35, 0)
gear = _disc | merge(_teeth) | merge(_hub) | cut(_axle) | repair() | mat("gold")
assert tris(gear) > 100`,
  'Vase': `# Squashed sphere, flattened base, glossy ceramic blue
vase = sphere(1) | subdiv(1) | scale(1, 1.5, 1) | move(0, 1.5, 0) | flatten(0.5) | smooth(2, 0.2) | mat("#38bdf8")
assert grounded(vase)`,
  'Pipe frame': `# Welded tube frame from rods
_l1 = rod(-1.2, 0, -1.2, -1.2, 2.4, -1.2, 0.09)
_l2 = rod(1.2, 0, -1.2, 1.2, 2.4, -1.2, 0.09)
_l3 = rod(-1.2, 0, 1.2, -1.2, 2.4, 1.2, 0.09)
_l4 = rod(1.2, 0, 1.2, 1.2, 2.4, 1.2, 0.09)
_r1 = rod(-1.2, 2.4, -1.2, 1.2, 2.4, -1.2, 0.09)
_r2 = rod(-1.2, 2.4, 1.2, 1.2, 2.4, 1.2, 0.09)
frame = _l1 | merge(_l2) | merge(_l3) | merge(_l4) | merge(_r1) | merge(_r2) | mat("steel")
assert size_y(frame) > 2`,
  'Dining table': `# Wooden table: slab top on four square legs
_top = box(3.2, 0.18, 1.8) | move(0, 0.89, 0)
_l1 = box(0.16, 0.8, 0.16) | move(-1.35, 0.4, -0.65)
_l2 = box(0.16, 0.8, 0.16) | move(1.35, 0.4, -0.65)
_l3 = box(0.16, 0.8, 0.16) | move(-1.35, 0.4, 0.65)
_l4 = box(0.16, 0.8, 0.16) | move(1.35, 0.4, 0.65)
table = _top | merge(_l1) | merge(_l2) | merge(_l3) | merge(_l4) | mat("wood")
assert grounded(table)
assert size_x(table) > 3`,
  'Rocket': `# Body, nose cone and three fins
_body = cyl(0.55, 2.2) | move(0, 1.1, 0)
_nose = cone(0.55, 1) | move(0, 2.7, 0)
_fin = box(0.08, 0.9, 0.7) | move(0.72, 0.45, 0) | pattern_radial(3, y)
rocket = _body | merge(_nose) | merge(_fin) | mat("plastic")
assert grounded(rocket)
assert size_y(rocket) > 3`,
  'Bookshelf': `# One side panel mirrored to the other side, four shelves between
_side = box(0.12, 2.2, 0.7) | move(-1.3, 1.1, 0)
_shelves = box(2.7, 0.1, 0.65) | move(0, 0.25, 0) | pattern_linear(4, 0, 0.6, 0)
shelf = _side | mirror(x) | merge(_shelves) | mat("wood")
assert grounded(shelf)
assert size_x(shelf) > 2.5`,
  'Desk lamp': `# Base, angled arm and a cone shade
_base = cyl(0.7, 0.18) | move(0, 0.09, 0)
_arm = rod(0, 0.15, 0, 0.85, 1.85, 0, 0.05)
_shade = cone(0.55, 0.7) | move(1.05, 1.7, 0)
lamp = _base | merge(_arm) | merge(_shade) | mat("#f59e0b")
assert grounded(lamp)
assert size_y(lamp) > 1.8`,
  'Twisted tower': `# Subdivided block twisted 120 degrees up its height
tower = box(1, 2.4, 1) | subdiv(2) | twist(120) | move(0, 1.2, 0) | mat("#a78bfa")
assert grounded(tower)
assert size_y(tower) > 2`,
  'House': `# Walls, pitched roof, chimney, door and windows merged into one build
_body = box(4, 2, 3) | move(0, 1, 0)
_roofL = box(2.7, 0.16, 3.5) | move(-1.12, 2.42, 0) | rot(0, 0, -36)
_roofR = box(2.7, 0.16, 3.5) | move(1.12, 2.42, 0) | rot(0, 0, 36)
_chim = box(0.45, 1.1, 0.45) | move(1.35, 3.0, -0.7)
_door = box(0.95, 1.65, 0.08) | move(0, 0.83, 1.52)
_winL = box(0.8, 0.8, 0.08) | move(-1.3, 1.25, 1.52)
_winR = box(0.8, 0.8, 0.08) | move(1.3, 1.25, 1.52)
house = _body | merge(_roofL) | merge(_roofR) | merge(_chim) | merge(_door) | merge(_winL) | merge(_winR) | mat("wood")
assert grounded(house)
assert size_y(house) > 2.8`,
  'Robot arm': `# Pedestal, shoulder, upper arm, elbow, forearm and gripper
_base = cyl(0.85, 0.25) | move(0, 0.125, 0)
_post = cyl(0.4, 0.9) | move(0, 0.7, 0)
_shoulder = sphere(0.42) | move(0, 1.25, 0)
_upper = rod(0, 1.25, 0, 0, 2.5, 0.9, 0.17)
_elbow = sphere(0.3) | move(0, 2.5, 0.9)
_fore = rod(0, 2.5, 0.9, 0, 2.1, 2.0, 0.13)
_gripL = box(0.09, 0.5, 0.09) | move(-0.16, 1.85, 2.05)
_gripR = box(0.09, 0.5, 0.09) | move(0.16, 1.85, 2.05)
arm = _base | merge(_post) | merge(_shoulder) | merge(_upper) | merge(_elbow) | merge(_fore) | merge(_gripL) | merge(_gripR) | mat("steel")
assert grounded(arm)
assert size_y(arm) > 2.3`,
  'City blocks': `# A 3x3 grid of blocks and towers, patterned in X and Z
_b1 = box(1.6, 1, 1.6) | move(0, 0.5, 0) | pattern_grid(3, 3, 2.2, 2.2)
_b2 = box(1.1, 2.2, 1.1) | move(0, 1.1, 0) | pattern_grid(3, 3, 2.2, 2.2)
city = _b1 | merge(_b2) | mat("steel")
assert grounded(city)
assert size_x(city) > 5`,
};
