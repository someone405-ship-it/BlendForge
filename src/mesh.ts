import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import type { MeshData, Modifiers, Vec3, BFObject } from './types';
import { uid } from './types';

export const v3 = (a: Vec3 | THREE.Vector3): THREE.Vector3 => Array.isArray(a) ? new THREE.Vector3(a[0], a[1], a[2]) : a;
export const cloneMesh = (m: MeshData): MeshData => JSON.parse(JSON.stringify(m));
export function faceNormal(mesh: MeshData, f: number[]): THREE.Vector3 {
  if (!f || f.length < 3 || f.some(i => !mesh.vertices[i])) return new THREE.Vector3();
  // Newell's method also handles polygons whose first three corners are
  // collinear, and avoids inventing an upward normal for degenerate faces.
  const n = new THREE.Vector3();
  for (let i = 0; i < f.length; i++) {
    const a = v3(mesh.vertices[f[i]]), b = v3(mesh.vertices[f[(i + 1) % f.length]]);
    n.x += (a.y - b.y) * (a.z + b.z);
    n.y += (a.z - b.z) * (a.x + b.x);
    n.z += (a.x - b.x) * (a.y + b.y);
  }
  return n.lengthSq() < 1e-24 ? new THREE.Vector3() : n.normalize();
}
export function vertexNormals(mesh: MeshData): THREE.Vector3[] {
  const acc = mesh.vertices.map(() => new THREE.Vector3());
  for (const f of mesh.faces) {
    const n = faceNormal(mesh, f);
    for (const i of f) acc[i].add(n);
  }
  return acc.map(n => n.lengthSq() < 1e-24 ? new THREE.Vector3() : n.normalize());
}
export function assignBoxUVs(mesh: MeshData): MeshData {
  const vs = mesh.vertices;
  if (!vs.length) return mesh;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const v of vs) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], v[i]); max[i] = Math.max(max[i], v[i]); }
  mesh.faceUVs = mesh.faces.map(f => {
    const n = faceNormal(mesh, f); const ax = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    const dom = ax[0] >= ax[1] && ax[0] >= ax[2] ? 0 : ax[1] >= ax[2] ? 1 : 2;
    const u = (dom + 1) % 3, w = (dom + 2) % 3;
    const su = Math.max(1e-6, max[u] - min[u]), sw = Math.max(1e-6, max[w] - min[w]);
    return f.map(i => [(vs[i][u] - min[u]) / su, (vs[i][w] - min[w]) / sw] as [number, number]);
  });
  return mesh;
}
function finalize(mesh: MeshData): MeshData {
  // Primitive generators use duplicated seam/pole vertices to make UV authoring
  // easy. Weld them here and discard degenerate cap triangles so the returned
  // mesh is already topologically closed, rather than requiring callers to weld.
  return assignBoxUVs(weldMesh(mesh, 1e-6));
}

// ---------- primitives ----------
export function boxMesh(size: Vec3 = [1, 1, 1]): MeshData {
  const [x, y, z] = [size[0] / 2, size[1] / 2, size[2] / 2];
  const vs: Vec3[] = [[-x,-y,-z],[x,-y,-z],[x,y,-z],[-x,y,-z],[-x,-y,z],[x,-y,z],[x,y,z],[-x,y,z]];
  const fs = [[3,2,1,0],[6,7,4,5],[7,3,0,4],[2,6,5,1],[7,6,2,3],[0,1,5,4]];
  return finalize({ vertices: vs, faces: fs });
}
export function sphereMesh(radius = 0.5, seg = 24, rings = 16): MeshData {
  seg = Math.max(3, Math.floor(seg)); rings = Math.max(2, Math.floor(rings));
  const vs: Vec3[] = []; const fs: number[][] = [];
  for (let j = 0; j <= rings; j++) {
    const phi = (j / rings) * Math.PI;
    for (let i = 0; i <= seg; i++) {
      const th = (i / seg) * Math.PI * 2;
      vs.push([radius * Math.sin(phi) * Math.cos(th), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(th)]);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
    if (j > 0) fs.push([a, c, b]); if (j < rings - 1) fs.push([b, c, d]);
    if (j === 0) fs.push([a, c, d]); if (j === rings - 1) fs.push([a, c, b]);
  }
  return finalize({ vertices: vs, faces: fs.map(f => [...f].reverse()) });
}
export function cylinderMesh(rTop: number, rBottom: number, height: number, seg = 24): MeshData {
  seg = Math.max(3, Math.floor(seg));
  const vs: Vec3[] = []; const fs: number[][] = []; const h = height / 2;
  for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2; vs.push([rBottom * Math.cos(t), -h, rBottom * Math.sin(t)]); }
  for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2; vs.push([rTop * Math.cos(t), h, rTop * Math.sin(t)]); }
  const ct = vs.length * 0 + (seg + 1) * 2; vs.push([0, h, 0]); const cb = vs.length; vs.push([0, -h, 0]);
  for (let i = 0; i < seg; i++) {
    fs.push([i, i + 1, seg + 1 + i + 1, seg + 1 + i]);
    fs.push([ct, seg + 1 + i, seg + 1 + i + 1]);
    fs.push([cb, i + 1, i]);
  }
  return finalize({ vertices: vs, faces: fs.map(f => [...f].reverse()) });
}
export function torusMesh(R = 0.55, r = 0.22, seg = 28, tube = 14): MeshData {
  seg = Math.max(3, Math.floor(seg)); tube = Math.max(3, Math.floor(tube));
  const vs: Vec3[] = []; const fs: number[][] = [];
  for (let i = 0; i <= seg; i++) for (let j = 0; j <= tube; j++) {
    const u = i / seg * Math.PI * 2, v = j / tube * Math.PI * 2;
    vs.push([(R + r * Math.cos(v)) * Math.cos(u), r * Math.sin(v), (R + r * Math.cos(v)) * Math.sin(u)]);
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < tube; j++) {
    const a = i * (tube + 1) + j, b = a + tube + 1;
    fs.push([a, b, b + 1, a + 1]);
  }
  return finalize({ vertices: vs, faces: fs.map(f => [...f].reverse()) });
}
export function torusKnotMesh(seg = 72, tube = 12, p = 2, q = 3, s = 0.55): MeshData {
  seg = Math.max(3, Math.floor(seg)); tube = Math.max(3, Math.floor(tube));
  const pts: THREE.Vector3[] = []; const frames: { n: THREE.Vector3; b: THREE.Vector3 }[] = [];
  for (let i = 0; i <= seg; i++) {
    const u = i / seg * Math.PI * 2;
    const x = s * (2 + Math.cos(q * u)) * Math.cos(p * u), y = s * (2 + Math.cos(q * u)) * Math.sin(p * u), z = s * Math.sin(q * u);
    pts.push(new THREE.Vector3(x, y, z));
  }
  for (let i = 0; i <= seg; i++) {
    const t = pts[Math.min(seg, i + 1)].clone().sub(pts[Math.max(0, i - 1)]);
    if (t.lengthSq() < 1e-9) t.set(1, 0, 0); t.normalize();
    const arb = Math.abs(t.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const n = new THREE.Vector3().crossVectors(arb, t).normalize();
    frames.push({ n, b: new THREE.Vector3().crossVectors(t, n) });
  }
  // Close the periodic tube with exactly the same point and frame. Using
  // one-sided tangents at the two endpoints otherwise leaves a seam open.
  pts[seg] = pts[0].clone();
  frames[seg] = { n: frames[0].n.clone(), b: frames[0].b.clone() };
  const vs: Vec3[] = []; const fs: number[][] = []; const r = 0.22;
  for (let i = 0; i <= seg; i++) for (let j = 0; j <= tube; j++) {
    const a = j / tube * Math.PI * 2;
    const p = pts[i].clone().addScaledVector(frames[i].n, r * Math.cos(a)).addScaledVector(frames[i].b, r * Math.sin(a));
    vs.push([p.x, p.y, p.z]);
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < tube; j++) { const a = i * (tube + 1) + j, b = a + tube + 1; fs.push([a, b, b + 1, a + 1]); }
  return finalize({ vertices: vs, faces: fs.map(f => [...f].reverse()) });
}
export function planeMesh(w = 1, h = 1, sx = 1, sy = 1): MeshData {
  sx = Math.max(1, Math.floor(sx)); sy = Math.max(1, Math.floor(sy));
  const vs: Vec3[] = []; const fs: number[][] = [];
  for (let j = 0; j <= sy; j++) for (let i = 0; i <= sx; i++) vs.push([-w / 2 + w * i / sx, 0, -h / 2 + h * j / sy]);
  for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) { const a = j * (sx + 1) + i, b = a + 1, c = a + sx + 1, d = c + 1; fs.push([a, c, d, b]); }
  const m = finalize({ vertices: vs, faces: fs });
  // UVs span the whole plane, not a repeated 0..1 tile on every cell.
  m.faceUVs = m.faces.map(f => f.map(i => [(i % (sx + 1)) / sx, Math.floor(i / (sx + 1)) / sy] as [number, number]));
  return m;
}
export function gridPlaneXZ(w: number, d: number, sx: number, sy: number): MeshData { const m = planeMesh(w, d, sx, sy); return m; }
export function icosahedronMesh(radius = 0.6): MeshData {
  const t = (1 + Math.sqrt(5)) / 2;
  const raw: Vec3[] = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]];
  const vs = raw.map(v => { const n = Math.hypot(...v); return [v[0] / n * radius, v[1] / n * radius, v[2] / n * radius] as Vec3; });
  const fs = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
  return finalize({ vertices: vs, faces: fs });
}
export function primitiveMesh(kind: string): MeshData {
  switch (kind) {
    case 'sphere': return sphereMesh(0.55, 24, 16);
    case 'cylinder': return cylinderMesh(0.38, 0.38, 1.1, 24);
    case 'cone': return cylinderMesh(0.001, 0.55, 1.1, 24);
    case 'torus': return torusMesh();
    case 'plane': return planeMesh(2, 2, 1, 1);
    case 'icosahedron': return icosahedronMesh(0.6);
    case 'knot': return torusKnotMesh();
    case 'disc': { const m = cylinderMesh(0.55, 0.55, 0.08, 28); return m; }
    default: return boxMesh([1, 1, 1]);
  }
}
// cylinder stretched between two points (trunks, limbs, bones visuals, sword handles)
export function tubeBetween(a: Vec3, b: Vec3, r: number, seg = 10): MeshData {
  const m = cylinderMesh(r, r, 1, seg);
  const A = v3(a), B = v3(b), mid = A.clone().add(B).multiplyScalar(0.5), dir = B.clone().sub(A);
  const len = Math.max(0.001, dir.length()); dir.normalize();
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, len, 1));
  return transformMesh(m, mat);
}
export function transformMesh(mesh: MeshData, mat: THREE.Matrix4): MeshData {
  const m = cloneMesh(mesh);
  m.vertices = m.vertices.map(v => { const p = v3(v).applyMatrix4(mat); return [p.x, p.y, p.z]; });
  return m;
}
export function meshFromTRS(mesh: MeshData, pos: Vec3, rotDeg: Vec3, scale: Vec3): MeshData {
  const mat = new THREE.Matrix4().compose(v3(pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(
    THREE.MathUtils.degToRad(rotDeg[0]), THREE.MathUtils.degToRad(rotDeg[1]), THREE.MathUtils.degToRad(rotDeg[2]))), v3(scale));
  return transformMesh(mesh, mat);
}
export function combineMeshes(parts: { mesh: MeshData; color?: Vec3 }[]): MeshData {
  const vertices: Vec3[] = []; const faces: number[][] = []; const faceUVs: [number, number][][] = []; const colors: Vec3[] = [];
  let hasColor = false;
  for (const part of parts) {
    const off = vertices.length;
    vertices.push(...part.mesh.vertices.map(v => [...v] as Vec3));
    if (part.mesh.colors || part.color) hasColor = true;
    const pc = part.mesh.colors;
    for (let i = 0; i < part.mesh.vertices.length; i++) colors.push(pc ? [...pc[i]] as Vec3 : part.color ? [...part.color] : [1, 1, 1]);
    part.mesh.faces.forEach((f, fi) => {
      faces.push(f.map(i => i + off));
      const uv = part.mesh.faceUVs?.[fi];
      faceUVs.push(uv ? uv.map(u => [...u] as [number, number]) : f.map(() => [0, 0] as [number, number]));
    });
  }
  const out: MeshData = { vertices, faces, faceUVs };
  if (hasColor) out.colors = colors;
  return out;
}

// ---------- edits ----------
export function subdivideMesh(input: MeshData, iterations = 1, onlyFaces?: Set<number>): MeshData {
  let mesh = cloneMesh(input);
  for (let it = 0; it < iterations; it++) {
    const edgeMid = new Map<string, number>(); const uvMid = new Map<string, [number, number]>();
    const getMid = (a: number, b: number, ua?: [number, number], ub?: [number, number]) => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (!edgeMid.has(key)) {
        const va = mesh.vertices[a], vb = mesh.vertices[b];
        edgeMid.set(key, mesh.vertices.length);
        mesh.vertices.push([(va[0] + vb[0]) / 2, (va[1] + vb[1]) / 2, (va[2] + vb[2]) / 2]);
        if (mesh.colors) { const ca = mesh.colors[a], cb = mesh.colors[b]; mesh.colors.push([(ca[0] + cb[0]) / 2, (ca[1] + cb[1]) / 2, (ca[2] + cb[2]) / 2]); }
        if (ua && ub) uvMid.set(key, [(ua[0] + ub[0]) / 2, (ua[1] + ub[1]) / 2]);
      }
      return edgeMid.get(key)!;
    };
    const newFaces: number[][] = []; const newUVs: [number, number][][] = [];
    mesh.faces.forEach((f, fi) => {
      const doIt = !onlyFaces || onlyFaces.has(fi);
      if (!doIt) { newFaces.push(f); if (mesh.faceUVs) newUVs.push(mesh.faceUVs[fi]); return; }
      const uvs = mesh.faceUVs?.[fi];
      const cenIdx = mesh.vertices.length;
      const cen = f.reduce((s, i) => [s[0] + mesh.vertices[i][0], s[1] + mesh.vertices[i][1], s[2] + mesh.vertices[i][2]], [0, 0, 0] as Vec3);
      mesh.vertices.push([cen[0] / f.length, cen[1] / f.length, cen[2] / f.length]);
      let cenUV: [number, number] = [0.5, 0.5];
      if (uvs) { cenUV = [uvs.reduce((s, u) => s + u[0], 0) / uvs.length, uvs.reduce((s, u) => s + u[1], 0) / uvs.length]; if (mesh.colors) mesh.colors.push([...(mesh.colors[f[0]] ?? [1,1,1])] as Vec3); }
      else if (mesh.colors) mesh.colors.push([...mesh.colors[f[0]]] as Vec3);
      const mids: number[] = []; const midUVs: ([number, number] | undefined)[] = [];
      for (let i = 0; i < f.length; i++) {
        const a = f[i], b = f[(i + 1) % f.length];
        const ua = uvs?.[i], ub = uvs?.[(i + 1) % f.length];
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        mids.push(getMid(a, b, ua, ub)); midUVs.push(uvMid.get(key));
      }
      for (let i = 0; i < f.length; i++) {
        const prev = (i + f.length - 1) % f.length;
        newFaces.push([f[i], mids[i], cenIdx, mids[prev]]);
        if (uvs) newUVs.push([uvs[i], midUVs[i] ?? uvs[i], cenUV, midUVs[prev] ?? uvs[i]]);
      }
    });
    mesh.faces = newFaces; if (input.faceUVs || mesh.faceUVs) mesh.faceUVs = newUVs;
  }
  return mesh;
}
function orderedFaceIndices(input: MeshData, faceIdxs: number[]): number[] {
  return [...new Set(faceIdxs)].filter(i => Number.isInteger(i) && i >= 0 && i < input.faces.length).sort((a, b) => b - a);
}
function extrudeFaceInPlace(mesh: MeshData, faceIdx: number, amount: number): void {
  const f = mesh.faces[faceIdx]; if (!f) return;
  const n = faceNormal(mesh, f);
  const topIdx = f.map(i => { const v = mesh.vertices[i]; mesh.vertices.push([v[0] + n.x * amount, v[1] + n.y * amount, v[2] + n.z * amount]); if (mesh.colors) mesh.colors.push([...(mesh.colors![i] ?? [1, 1, 1])] as Vec3); return mesh.vertices.length - 1; });
  const oldUV = mesh.faceUVs?.[faceIdx];
  mesh.faces[faceIdx] = [...topIdx];
  if (mesh.faceUVs) mesh.faceUVs[faceIdx] = oldUV ? oldUV.map(u => [...u] as [number, number]) : f.map(() => [0, 0] as [number, number]);
  const sides: number[][] = []; const sideUVs: [number, number][][] = [];
  for (let i = 0; i < f.length; i++) {
    const j = (i + 1) % f.length;
    sides.push([f[i], f[j], topIdx[j], topIdx[i]]);
    if (mesh.faceUVs) sideUVs.push(oldUV ? [oldUV[i], oldUV[j], oldUV[j], oldUV[i]].map(u => [...u] as [number, number]) : [[0, 0], [0, 0], [0, 0], [0, 0]]);
  }
  mesh.faces.push(...sides); if (mesh.faceUVs) mesh.faceUVs.push(...sideUVs);
}
export function extrudeFaces(input: MeshData, faceIdxs: number[], amount: number): MeshData {
  const mesh = cloneMesh(input);
  orderedFaceIndices(input, faceIdxs).forEach(i => extrudeFaceInPlace(mesh, i, amount));
  return mesh;
}
export function extrudeFace(input: MeshData, faceIdx: number, amount: number): MeshData {
  return extrudeFaces(input, [faceIdx], amount);
}
function insetFaceInPlace(mesh: MeshData, faceIdx: number, amount: number): void {
  const f = mesh.faces[faceIdx]; if (!f) return;
  const cen = f.reduce((s, i) => [s[0] + mesh.vertices[i][0], s[1] + mesh.vertices[i][1], s[2] + mesh.vertices[i][2]], [0, 0, 0] as Vec3).map(x => x / f.length) as Vec3;
  const rad = Math.max(0.01, Math.max(...f.map(i => Math.hypot(mesh.vertices[i][0] - cen[0], mesh.vertices[i][1] - cen[1], mesh.vertices[i][2] - cen[2]))));
  const t = THREE.MathUtils.clamp(amount / rad, 0.05, 0.92);
  const inner = f.map(i => { const v = mesh.vertices[i]; const ni = mesh.vertices.length; mesh.vertices.push([v[0] + (cen[0] - v[0]) * t, v[1] + (cen[1] - v[1]) * t, v[2] + (cen[2] - v[2]) * t]); if (mesh.colors) mesh.colors.push([...(mesh.colors![i] ?? [1, 1, 1])] as Vec3); return ni; });
  const oldUV = mesh.faceUVs?.[faceIdx];
  const innerUV = oldUV ? oldUV.map(u => [u[0] * (1 - t) + 0.5 * t, u[1] * (1 - t) + 0.5 * t] as [number, number]) : f.map(() => [0, 0] as [number, number]);
  mesh.faces[faceIdx] = [...inner];
  if (mesh.faceUVs) mesh.faceUVs[faceIdx] = innerUV;
  const rings: number[][] = []; const ringUVs: [number, number][][] = [];
  for (let i = 0; i < f.length; i++) {
    const j = (i + 1) % f.length;
    rings.push([f[i], f[j], inner[j], inner[i]]);
    if (mesh.faceUVs) ringUVs.push(oldUV ? [oldUV[i], oldUV[j], innerUV[j], innerUV[i]].map(u => [...u] as [number, number]) : [[0, 0], [0, 0], [0, 0], [0, 0]]);
  }
  mesh.faces.push(...rings); if (mesh.faceUVs) mesh.faceUVs.push(...ringUVs);
}
export function insetFaces(input: MeshData, faceIdxs: number[], amount: number): MeshData {
  const mesh = cloneMesh(input);
  orderedFaceIndices(input, faceIdxs).forEach(i => insetFaceInPlace(mesh, i, amount));
  return mesh;
}
export function insetFace(input: MeshData, faceIdx: number, amount: number): MeshData {
  return insetFaces(input, [faceIdx], amount);
}
export function bevelFaces(input: MeshData, faceIdxs: number[], amount: number): MeshData {
  let mesh = insetFaces(input, faceIdxs, Math.max(0.02, amount));
  mesh = extrudeFaces(mesh, faceIdxs, amount * 0.8);
  return mesh;
}
export function bevelFace(input: MeshData, faceIdx: number, amount: number): MeshData {
  return bevelFaces(input, [faceIdx], amount);
}
export function bridgeFaces(input: MeshData, aIdx: number, bIdx: number): MeshData {
  const mesh = cloneMesh(input); const A = mesh.faces[aIdx], B = mesh.faces[bIdx];
  if (!A || !B || A.length !== B.length) return mesh;
  const sides: number[][] = [];
  for (let i = 0; i < A.length; i++) { const j = (i + 1) % A.length; sides.push([A[i], A[j], B[j], B[i]]); }
  const remove = new Set([aIdx, bIdx]);
  mesh.faces = mesh.faces.filter((_, i) => !remove.has(i));
  if (mesh.faceUVs) mesh.faceUVs = mesh.faceUVs.filter((_, i) => !remove.has(i));
  mesh.faces.push(...sides);
  return mesh;
}
export function deleteElement(input: MeshData, mode: string, sel: (number | string)[]): MeshData {
  let mesh = cloneMesh(input); if (!sel.length) return mesh;
  if (mode === 'face') {
    const s = new Set(sel.map(x => Number(x)));
    mesh.faces = mesh.faces.filter((_, i) => !s.has(i));
    if (mesh.faceUVs) mesh.faceUVs = mesh.faceUVs.filter((_, i) => !s.has(i));
  } else if (mode === 'vertex') {
    const s = new Set(sel);
    const remap = new Map<number, number>(); const vs: Vec3[] = []; const cs: Vec3[] = [];
    mesh.vertices.forEach((v, i) => { if (!s.has(i)) { remap.set(i, vs.length); vs.push(v); if (mesh.colors) cs.push(mesh.colors[i]); } });
    const oldFaces = mesh.faces;
    mesh.faces = oldFaces.filter(f => !f.some(i => s.has(i))).map(f => f.map(i => remap.get(i)!));
    if (mesh.faceUVs) mesh.faceUVs = oldFaces.map((f, fi) => mesh.faceUVs![fi]).filter((_, fi) => !oldFaces[fi].some(i => s.has(i)));
    mesh.vertices = vs; if (mesh.colors) mesh.colors = cs;
  } else if (mode === 'edge') {
    const es = new Set(sel.map(k => { const [a, b] = String(k).split('_').map(Number); return a < b ? `${a}_${b}` : `${b}_${a}`; }));
    mesh.faces = mesh.faces.filter((f, fi) => {
      for (let i = 0; i < f.length; i++) { const a = f[i], b = f[(i + 1) % f.length]; const k = a < b ? `${a}_${b}` : `${b}_${a}`; if (es.has(k)) { if (mesh.faceUVs) (mesh as any)._delUV ??= new Set<number>(); (mesh as any)._delUV.add(fi); return false; } }
      return true;
    });
    if (mesh.faceUVs && (mesh as any)._delUV) mesh.faceUVs = mesh.faceUVs.filter((_, i) => !(mesh as any)._delUV.has(i));
    delete (mesh as any)._delUV;
  }
  return mesh;
}
export function mergeVertices(input: MeshData, indices: number[]): MeshData {
  if (indices.length < 2) return cloneMesh(input);
  const mesh = cloneMesh(input);
  const valid = indices.filter(i => Number.isInteger(i) && i >= 0 && i < mesh.vertices.length);
  if (valid.length < 2) return mesh;
  const avg = valid.reduce((s, i) => [s[0] + mesh.vertices[i][0], s[1] + mesh.vertices[i][1], s[2] + mesh.vertices[i][2]], [0, 0, 0] as Vec3).map(x => x / valid.length) as Vec3;
  const target = valid[0];
  mesh.vertices[target] = avg;
  const remap = new Map<number, number>(); valid.forEach(i => remap.set(i, target));
  const keepFaces: number[][] = []; const keepUV: [number, number][][] = [];
  mesh.faces.forEach((f, fi) => {
    const nf: number[] = []; const nuv: [number, number][] = []; const seen = new Set<number>();
    f.forEach((oldIndex, corner) => {
      const mapped = remap.get(oldIndex) ?? oldIndex;
      // A merge can turn a polygon into a degenerate face. Remove repeated
      // corners instead of emitting faces such as [0, 0, 1].
      if (seen.has(mapped)) return;
      seen.add(mapped); nf.push(mapped);
      if (mesh.faceUVs) nuv.push(mesh.faceUVs[fi]?.[corner] ?? [0, 0]);
    });
    if (nf.length >= 3) { keepFaces.push(nf); if (mesh.faceUVs) keepUV.push(nuv); }
  });
  mesh.faces = keepFaces; if (mesh.faceUVs) mesh.faceUVs = keepUV;
  return mesh;
}
export function weldMesh(input: MeshData, eps = 1e-4): MeshData {
  const mesh = cloneMesh(input);
  const tolerance = Number.isFinite(eps) && eps > 0 ? eps : 1e-6;
  const map = new Map<number, number>(); const vs: Vec3[] = []; const cs: Vec3[] = [];
  const key = (v: Vec3) => `${Math.round(v[0] / tolerance)}_${Math.round(v[1] / tolerance)}_${Math.round(v[2] / tolerance)}`;
  const lookup = new Map<string, number>();
  mesh.vertices.forEach((v, i) => {
    if (!v.every(Number.isFinite)) { map.set(i, -1); return; }
    const k = key(v);
    if (lookup.has(k)) map.set(i, lookup.get(k)!);
    else { const ni = vs.length; lookup.set(k, ni); map.set(i, ni); vs.push([...v] as Vec3); if (mesh.colors) cs.push(mesh.colors[i] ?? [1, 1, 1]); }
  });
  const faces: number[][] = []; const uvs: [number, number][][] = []; const seenFaces = new Set<string>();
  mesh.faces.forEach((f, fi) => {
    if (!f || f.length < 3) return;
    const nf: number[] = []; const nuv: [number, number][] = []; const seen = new Set<number>();
    f.forEach((oldIndex, corner) => {
      const mapped = map.get(oldIndex);
      if (mapped === undefined || mapped < 0 || seen.has(mapped)) return;
      seen.add(mapped); nf.push(mapped);
      if (mesh.faceUVs) nuv.push(mesh.faceUVs[fi]?.[corner] ?? [0, 0]);
    });
    if (nf.length < 3) return;
    // Welding poles/seams can make two triangles identical. Keep one copy;
    // duplicate opposite faces otherwise make every edge non-manifold.
    const faceKey = [...nf].sort((a, b) => a - b).join('_');
    if (seenFaces.has(faceKey)) return;
    seenFaces.add(faceKey); faces.push(nf); if (mesh.faceUVs) uvs.push(nuv);
  });
  const out: MeshData = { vertices: vs, faces }; if (mesh.faceUVs) out.faceUVs = uvs; if (mesh.colors) out.colors = cs;
  return out;
}
export function removeLoose(input: MeshData): MeshData {
  const mesh = cloneMesh(input); const used = new Set<number>();
  mesh.faces.forEach(f => f.forEach(i => used.add(i)));
  const remap = new Map<number, number>(); const vs: Vec3[] = []; const cs: Vec3[] = [];
  mesh.vertices.forEach((v, i) => { if (used.has(i)) { remap.set(i, vs.length); vs.push(v); if (mesh.colors) cs.push(mesh.colors[i]); } });
  mesh.faces = mesh.faces.map(f => f.map(i => remap.get(i)!));
  mesh.vertices = vs; if (mesh.colors) mesh.colors = cs;
  return mesh;
}
export function separateLoose(input: MeshData): MeshData[] {
  const mesh = cloneMesh(input);
  const vertFaces = new Map<number, number[]>();
  mesh.faces.forEach((f, fi) => f.forEach(i => { if (!vertFaces.has(i)) vertFaces.set(i, []); vertFaces.get(i)!.push(fi); }));
  const seen = new Set<number>(); const parts: MeshData[] = [];
  mesh.faces.forEach((_, fi) => {
    if (seen.has(fi)) return;
    const stack = [fi]; const comp: number[] = []; seen.add(fi);
    while (stack.length) { const c = stack.pop()!; comp.push(c); for (const vi of mesh.faces[c]) for (const nf of vertFaces.get(vi) ?? []) if (!seen.has(nf)) { seen.add(nf); stack.push(nf); } }
    const remap = new Map<number, number>(); const vs: Vec3[] = []; const cs: Vec3[] = []; const fs: number[][] = []; const uvs: [number, number][][] = [];
    for (const cfi of comp) {
      const f = mesh.faces[cfi];
      fs.push(f.map(i => { if (!remap.has(i)) { remap.set(i, vs.length); vs.push(mesh.vertices[i]); if (mesh.colors) cs.push(mesh.colors[i]); } return remap.get(i)!; }));
      if (mesh.faceUVs) uvs.push(mesh.faceUVs[cfi]);
    }
    const out: MeshData = { vertices: vs, faces: fs }; if (mesh.faceUVs) out.faceUVs = uvs; if (mesh.colors) out.colors = cs;
    parts.push(out);
  });
  return parts;
}
export function decimateMesh(input: MeshData, targetVerts: number): MeshData {
  let mesh = cloneMesh(input);
  const target = Math.max(1, Math.floor(targetVerts));
  if (mesh.vertices.length <= target || !mesh.vertices.length) return mesh;
  let cell = 0.03;
  for (let iter = 0; iter < 32 && mesh.vertices.length > target; iter++) {
    const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
    mesh.vertices.forEach(v => v.forEach((x, i) => { min[i] = Math.min(min[i], x); max[i] = Math.max(max[i], x); }));
    const diag = Math.max(0.001, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]));
    if (iter === 0) cell = diag * 0.03;
    const clusters = new Map<string, number[]>(); const sums = new Map<string, Vec3>(); const colSums = new Map<string, Vec3>();
    // Always cluster the current mesh. Reusing the original vertex array here
    // corrupts indices after the first clustering pass.
    mesh.vertices.forEach((v, i) => {
      const k = `${Math.floor((v[0] - min[0]) / cell)}_${Math.floor((v[1] - min[1]) / cell)}_${Math.floor((v[2] - min[2]) / cell)}`;
      if (!clusters.has(k)) { clusters.set(k, []); sums.set(k, [0, 0, 0]); colSums.set(k, [0, 0, 0]); }
      clusters.get(k)!.push(i); const s = sums.get(k)!; s[0] += v[0]; s[1] += v[1]; s[2] += v[2];
      if (mesh.colors) { const c = colSums.get(k)!; const col = mesh.colors![i] ?? [1, 1, 1]; c[0] += col[0]; c[1] += col[1]; c[2] += col[2]; }
    });
    const remap = new Map<number, number>(); const nvs: Vec3[] = []; const ncs: Vec3[] = [];
    for (const [k, idxs] of clusters) {
      const s = sums.get(k)!;
      const newIndex = nvs.length;
      nvs.push([s[0] / idxs.length, s[1] / idxs.length, s[2] / idxs.length]);
      if (mesh.colors) { const c = colSums.get(k)!; ncs.push([c[0] / idxs.length, c[1] / idxs.length, c[2] / idxs.length]); }
      idxs.forEach(i => remap.set(i, newIndex));
    }
    if (nvs.length === mesh.vertices.length) { cell *= 1.55; continue; }
    const faces: number[][] = []; const uvs: [number, number][][] = [];
    mesh.faces.forEach((f, fi) => {
      const nf: number[] = []; const nuv: [number, number][] = []; const seen = new Set<number>(); let valid = true;
      f.forEach((oldIndex, corner) => {
        const mapped = remap.get(oldIndex);
        if (mapped === undefined) { valid = false; return; }
        if (seen.has(mapped)) return;
        seen.add(mapped); nf.push(mapped);
        if (mesh.faceUVs) nuv.push(mesh.faceUVs[fi]?.[corner] ?? [0, 0]);
      });
      if (valid && nf.length >= 3) { faces.push(nf); if (mesh.faceUVs) uvs.push(nuv); }
    });
    const out: MeshData = { vertices: nvs, faces }; if (mesh.faceUVs) out.faceUVs = uvs; if (mesh.colors) out.colors = ncs;
    mesh = out;
    cell *= 1.55;
  }
  return mesh;
}
export function relaxMesh(input: MeshData, iterations = 3, strength = 0.35): MeshData {
  const mesh = cloneMesh(input);
  const neighbors = mesh.vertices.map(() => new Set<number>());
  mesh.faces.forEach(f => f.forEach((a, i) => { const b = f[(i + 1) % f.length]; neighbors[a].add(b); neighbors[b].add(a); }));
  for (let it = 0; it < iterations; it++) {
    const orig = mesh.vertices.map(v => [...v] as Vec3);
    mesh.vertices = orig.map((v, i) => {
      const ns = [...neighbors[i]]; if (!ns.length) return v;
      const avg = ns.reduce((s, n) => [s[0] + orig[n][0], s[1] + orig[n][1], s[2] + orig[n][2]], [0, 0, 0] as Vec3).map(x => x / ns.length) as Vec3;
      return [v[0] + (avg[0] - v[0]) * strength, v[1] + (avg[1] - v[1]) * strength, v[2] + (avg[2] - v[2]) * strength] as Vec3;
    });
  }
  return mesh;
}
export function flipNormals(input: MeshData): MeshData {
  const mesh = cloneMesh(input);
  mesh.faces = mesh.faces.map(f => [...f].reverse());
  return mesh;
}
export function applyMirror(input: MeshData, axis: 0 | 1 | 2): MeshData {
  const mesh = cloneMesh(input);
  const mirrored: MeshData = {
    vertices: mesh.vertices.map(v => { const c = [...v] as Vec3; c[axis] = -c[axis]; return c; }),
    faces: mesh.faces.map(f => [...f].reverse().map(i => i + mesh.vertices.length)),
  };
  if (mesh.colors) mirrored.colors = mesh.colors.map(c => [...c] as Vec3);
  if (mesh.faceUVs) mirrored.faceUVs = mesh.faceUVs.map(f => f.map(u => [...u] as [number, number]));
  return combineMeshes([{ mesh }, { mesh: mirrored }]);
}
export function solidifyMesh(input: MeshData, thickness: number): MeshData {
  const mesh = cloneMesh(input); if (!thickness) return mesh;
  const normals = vertexNormals(mesh);
  const top: MeshData = { vertices: mesh.vertices.map((v, i) => [v[0] + normals[i].x * thickness / 2, v[1] + normals[i].y * thickness / 2, v[2] + normals[i].z * thickness / 2] as Vec3), faces: mesh.faces.map(f => [...f]) };
  const botOff = mesh.vertices.length;
  const bot: MeshData = { vertices: mesh.vertices.map((v, i) => [v[0] - normals[i].x * thickness / 2, v[1] - normals[i].y * thickness / 2, v[2] - normals[i].z * thickness / 2] as Vec3), faces: mesh.faces.map(f => [...f].reverse().map(i => i + botOff)) };
  const combined = combineMeshes([{ mesh: top }, { mesh: bot }]);
  // rim along boundary edges
  const edgeCount = new Map<string, number>();
  mesh.faces.forEach(f => f.forEach((a, i) => { const b = f[(i + 1) % f.length]; const k = a < b ? `${a}_${b}` : `${b}_${a}`; edgeCount.set(k, (edgeCount.get(k) ?? 0) + 1); }));
  combined.faces = [...combined.faces];
  mesh.faces.forEach(f => f.forEach((a, i) => {
    const b = f[(i + 1) % f.length]; const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (edgeCount.get(k) === 1) combined.faces.push([a, b, b + botOff, a + botOff]);
  }));
  if (mesh.faceUVs) {
    combined.faceUVs = [...mesh.faceUVs, ...mesh.faceUVs.map(f => f.map(u => [...u] as [number, number]))];
    while (combined.faceUVs.length < combined.faces.length) combined.faceUVs.push(mesh.faceUVs[0]?.map(u => [...u] as [number, number]) ?? []);
  }
  return combined;
}
export function applyModifiersForDisplay(input: MeshData, mods?: Modifiers): MeshData {
  let mesh = input;
  if (mods?.solidify) mesh = solidifyMesh(mesh, mods.solidify);
  if (mods?.mirrorX) mesh = applyMirror(mesh, 0);
  if (mods?.mirrorY) mesh = applyMirror(mesh, 1);
  if (mods?.mirrorZ) mesh = applyMirror(mesh, 2);
  if (mods?.arrayCount && mods.arrayCount > 1) {
    const parts = [{ mesh }];
    const off = mods.arrayOffset;
    for (let i = 1; i < Math.min(64, mods.arrayCount); i++) {
      parts.push({ mesh: transformMesh(mesh, new THREE.Matrix4().makeTranslation(off[0] * i, off[1] * i, off[2] * i)) });
    }
    mesh = combineMeshes(parts);
  }
  if (mods?.subdiv) mesh = subdivideMesh(mesh, Math.max(1, Math.min(3, mods.subdivLevels || 1)));
  return mesh;
}
// ---------- stats / print checks ----------
export interface MeshStats { verts: number; faces: number; tris: number; edges: number; nonManifold: number; watertight: boolean; volume: number; dims: Vec3; minEdge: number; }
export function meshStats(mesh: MeshData): MeshStats {
  if (!mesh.vertices.length) return { verts: 0, faces: mesh.faces.length, tris: 0, edges: 0, nonManifold: 0, watertight: false, volume: 0, dims: [0, 0, 0], minEdge: 0 };
  const edgeMap = new Map<string, number>(); let minEdge = Infinity;
  mesh.faces.forEach(f => f.forEach((a, i) => {
    const b = f[(i + 1) % f.length]; const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    edgeMap.set(k, (edgeMap.get(k) ?? 0) + 1);
    const d = Math.hypot(mesh.vertices[a][0] - mesh.vertices[b][0], mesh.vertices[a][1] - mesh.vertices[b][1], mesh.vertices[a][2] - mesh.vertices[b][2]);
    if (d > 0) minEdge = Math.min(minEdge, d);
  }));
  let nonManifold = 0; edgeMap.forEach(c => { if (c !== 2) nonManifold++; });
  let volume = 0;
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
  mesh.faces.forEach(f => { for (let i = 1; i + 1 < f.length; i++) { va.set(...mesh.vertices[f[0]]); vb.set(...mesh.vertices[f[i]]); vc.set(...mesh.vertices[f[i + 1]]); volume += va.dot(new THREE.Vector3().crossVectors(vb, vc)) / 6; } });
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  mesh.vertices.forEach(v => v.forEach((x, i) => { min[i] = Math.min(min[i], x); max[i] = Math.max(max[i], x); }));
  const tris = mesh.faces.reduce((s, f) => s + Math.max(0, f.length - 2), 0);
  return { verts: mesh.vertices.length, faces: mesh.faces.length, tris, edges: edgeMap.size, nonManifold, watertight: nonManifold === 0 && mesh.faces.length > 0, volume: Math.abs(volume), dims: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], minEdge: minEdge === Infinity ? 0 : minEdge };
}
// ---------- terrain ----------
function hash2(x: number, y: number, seed: number) { const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); }
export function noise2(x: number, z: number, seed: number): number {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi, seed), b = hash2(xi + 1, zi, seed), c = hash2(xi, zi + 1, seed), d = hash2(xi + 1, zi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function terrainHeightAt(x: number, z: number, size: number, height: number, seed: number): number {
  const fall = Math.max(0, 1 - (Math.hypot(x, z) / (size * 0.62)) ** 3);
  let h = 0;
  h += noise2(x * 0.06 + seed, z * 0.06, seed) * height * fall;
  h += noise2(x * 0.22, z * 0.22 + seed * 2, seed) * height * 0.28 * fall;
  h += noise2(x * 0.7, z * 0.7, seed + 9) * height * 0.05;
  return h - height * 0.12;
}
export function terrainMesh(size: number, res: number, height: number, seed: number): MeshData {
  const vs: Vec3[] = []; const fs: number[][] = []; const colors: Vec3[] = [];
  const ramp = (h: number, t: number): Vec3 => {
    const sand: Vec3 = [0.76, 0.64, 0.42], grass: Vec3 = [0.22, 0.48, 0.24], rock: Vec3 = [0.42, 0.4, 0.38], snow: Vec3 = [0.92, 0.94, 0.97];
    if (h < 0.12) return sand; if (h < height * 0.55) return grass; if (h < height * 0.82) return rock; return snow;
  };
  for (let j = 0; j <= res; j++) for (let i = 0; i <= res; i++) {
    const x = -size / 2 + size * i / res, z = -size / 2 + size * j / res;
    const h = terrainHeightAt(x, z, size, height, seed);
    vs.push([x, h, z]); colors.push(ramp(h, 0));
  }
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) { const a = j * (res + 1) + i, b = a + 1, c = a + res + 1, d = c + 1; fs.push([a, c, d, b]); }
  return assignBoxUVs({ vertices: vs, faces: fs, colors });
}
// ---------- hierarchy helpers ----------
export function worldMatrixOf(objects: BFObject[], id: string): THREE.Matrix4 {
  const byId = new Map(objects.map(o => [o.id, o]));
  const chain: BFObject[] = []; let cur = byId.get(id); const guard = new Set<string>();
  while (cur && !guard.has(cur.id)) { guard.add(cur.id); chain.unshift(cur); cur = cur.parentId ? byId.get(cur.parentId) : undefined; }
  const m = new THREE.Matrix4();
  for (const o of chain) {
    const local = new THREE.Matrix4().compose(v3(o.position), new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(o.rotation[0]), THREE.MathUtils.degToRad(o.rotation[1]), THREE.MathUtils.degToRad(o.rotation[2]))), v3(o.scale));
    m.multiply(local);
  }
  return m;
}
// ---------- display geometry (non-indexed, per-corner UVs/normals) ----------
export interface SkinCtx {
  boneWorld: Map<string, THREE.Matrix4>;
  bindBoneWorld: Record<string, number[]>;
  bindObjectWorld: number[];
  objectWorldInverse: THREE.Matrix4;
}
export function buildDisplayGeometry(meshIn: MeshData, opts: { smooth?: boolean; useVertexColors?: boolean; skin?: SkinCtx; skinWeights?: Record<string, number[]> } = {}): THREE.BufferGeometry {
  let mesh = meshIn;
  // skinning in local space
  let verts = mesh.vertices;
  if (opts.skin && opts.skinWeights && Object.keys(opts.skinWeights).length) {
    const bindObj = new THREE.Matrix4().fromArray(opts.skin.bindObjectWorld);
    verts = mesh.vertices.map((v, vi) => {
      const local = v3(v);
      const world0 = local.clone().applyMatrix4(bindObj);
      const acc = new THREE.Vector3(); let wsum = 0;
      for (const [boneId, weights] of Object.entries(opts.skinWeights!)) {
        const w = weights[vi] ?? 0; if (w <= 0.001) continue;
        const bw = opts.skin!.boneWorld.get(boneId); const bindArr = opts.skin!.bindBoneWorld[boneId];
        if (!bw || !bindArr) continue;
        const bindInv = new THREE.Matrix4().fromArray(bindArr).invert();
        const delta = bw.clone().multiply(bindInv);
        const p = world0.clone().applyMatrix4(delta);
        acc.addScaledVector(p, w); wsum += w;
      }
      if (wsum < 0.001) return v;
      const p = acc.multiplyScalar(1 / wsum).applyMatrix4(opts.skin.objectWorldInverse);
      return [p.x, p.y, p.z] as Vec3;
    });
    mesh = { ...mesh, vertices: verts };
  }
  const smoothNormals = opts.smooth ? vertexNormals(mesh) : null;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [];
  const hasCol = opts.useVertexColors && !!mesh.colors;
  mesh.faces.forEach((f, fi) => {
    const fn = faceNormal(mesh, f);
    const fuv = mesh.faceUVs?.[fi];
    for (let i = 1; i + 1 < f.length; i++) {
      const corners = [f[0], f[i], f[i + 1]];
      const cornerUV = [fuv?.[0], fuv?.[i], fuv?.[i + 1]];
      corners.forEach((ci, k) => {
        const v = mesh.vertices[ci];
        pos.push(v[0], v[1], v[2]);
        const n = smoothNormals ? smoothNormals[ci] : fn;
        nor.push(n.x, n.y, n.z);
        const u = cornerUV[k] ?? [0, 0];
        uv.push(u[0], u[1]);
        if (hasCol) { const c = mesh.colors![ci]; col.push(c[0], c[1], c[2]); }
      });
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (hasCol) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}
export function selectionName(id: string) { return id; }
export { uid };

// ---------- holes, spin, voxel boolean, curves, text ----------
export function fillHoles(input: MeshData): MeshData {
  const mesh = cloneMesh(input);
  const directed = new Map<string, number>();
  const key = (a: number, b: number) => a + '_' + b;
  mesh.faces.forEach(f => f.forEach((a, i) => directed.set(key(a, f[(i + 1) % f.length]), (directed.get(key(a, f[(i + 1) % f.length])) ?? 0) + 1)));
  // boundary directed edges: present once and reverse absent
  const next = new Map<number, number[]>();
  mesh.faces.forEach(f => f.forEach((a, i) => {
    const b = f[(i + 1) % f.length];
    if (directed.get(key(a, b)) === 1 && !directed.has(key(b, a))) {
      if (!next.has(a)) next.set(a, []);
      next.get(a)!.push(b);
    }
  }));
  const used = new Set<string>(); const added: number[][] = [];
  for (const [start, ends] of next) {
    for (const first of ends) {
      if (used.has(key(start, first))) continue;
      const loop = [start]; let cur = first; let guard = 0;
      while (cur !== undefined && cur !== start && guard++ < 100000) {
        loop.push(cur);
        const outs = (next.get(cur) ?? []).filter(b => !used.has(key(cur, b)));
        const nxt = outs[0];
        if (nxt !== undefined) used.add(key(cur, nxt));
        cur = nxt;
      }
      used.add(key(start, first));
      if (loop.length >= 3 && cur === start) {
        // fan triangulate (works for convex-ish holes; ngon fan otherwise)
        for (let i = 1; i + 1 < loop.length; i++) added.push([loop[0], loop[i + 1], loop[i]]);
      }
    }
  }
  mesh.faces.push(...added);
  if (mesh.faceUVs) {
    // give new faces centroid-ish UVs
    const avg = mesh.faceUVs[0] ?? [[0, 0], [1, 0], [0, 1]];
    added.forEach(() => mesh.faceUVs!.push(avg.map(u => [...u] as [number, number])));
  }
  return mesh;
}
export function spinFaces(input: MeshData, faceIdxs: number[], axis: Vec3, center: Vec3, angleDeg: number, steps: number, preserveFaceOrder = false): MeshData {
  const mesh = cloneMesh(input);
  const set = new Set(faceIdxs.length ? faceIdxs : mesh.faces.map((_, i) => i));
  const remap = new Map<number, number>(); const subVerts: Vec3[] = []; const subFaces: number[][] = []; const subUV: [number, number][][] = []; const subCols: Vec3[] = [];
  mesh.faces.forEach((f, fi) => {
    if (!set.has(fi)) return;
    subFaces.push(f.map(i => { if (!remap.has(i)) { remap.set(i, subVerts.length); subVerts.push(mesh.vertices[i]); if (mesh.colors) subCols.push(mesh.colors[i]); } return remap.get(i)!; }));
    if (mesh.faceUVs) subUV.push(mesh.faceUVs[fi]);
  });
  if (!subFaces.length || steps < 1) return mesh;
  const sub: MeshData = { vertices: subVerts, faces: subFaces };
  if (mesh.faceUVs) sub.faceUVs = subUV;
  if (mesh.colors) sub.colors = subCols;
  const axisVec = v3(axis).normalize();
  const parts = [{ mesh }];
  for (let s = 1; s <= Math.min(64, steps); s++) {
    const ang = THREE.MathUtils.degToRad(angleDeg) * s / steps;
    const R = new THREE.Matrix4().makeRotationAxis(axisVec, ang);
    const M = new THREE.Matrix4().makeTranslation(center[0], center[1], center[2])
      .multiply(R).multiply(new THREE.Matrix4().makeTranslation(-center[0], -center[1], -center[2]));
    parts.push({ mesh: transformMesh(sub, M) });
  }
  const combined = combineMeshes(parts);
  // The single-face editor benefits from welding the generated copies. ForgePipe
  // can request stable indices when it applies several operations in one pass.
  return preserveFaceOrder ? combined : weldMesh(combined, 1e-5);
}
function trisOf(mesh: MeshData): [THREE.Vector3, THREE.Vector3, THREE.Vector3][] {
  const out: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [];
  mesh.faces.forEach(f => { for (let i = 1; i + 1 < f.length; i++) out.push([v3(mesh.vertices[f[0]]), v3(mesh.vertices[f[i]]), v3(mesh.vertices[f[i + 1]])]); });
  return out;
}
export interface VoxelGrid { origin: Vec3; cell: number; dims: [number, number, number]; }
function gridDimsFor(meshes: MeshData[], resolution: number): { grid: VoxelGrid; min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  meshes.forEach(m => m.vertices.forEach(v => v.forEach((x, i) => { min[i] = Math.min(min[i], x); max[i] = Math.max(max[i], x); })));
  if (!Number.isFinite(min[0]) || !Number.isFinite(max[0])) {
    const empty: VoxelGrid = { origin: [0, 0, 0], cell: 1, dims: [2, 2, 2] };
    return { grid: empty, min: [0, 0, 0], max: [0, 0, 0] };
  }
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as Vec3;
  const maxDim = Math.max(0.001, ...size);
  const cell = maxDim / Math.max(8, resolution);
  const dims = size.map((s, i) => Math.max(2, Math.ceil(s / cell) + 2)) as [number, number, number];
  const origin = [min[0] - cell, min[1] - cell, min[2] - cell] as Vec3;
  return { grid: { origin, cell, dims }, min, max };
}
// Occupancy by ray casting along +X per (y,z) row — O(rows × tris), robust for closed meshes.
export function occupancyForMesh(mesh: MeshData, grid: VoxelGrid): Uint8Array {
  const [nx, ny, nz] = grid.dims; const { origin, cell } = grid;
  const occ = new Uint8Array(nx * ny * nz);
  const tris = trisOf(mesh);
  const idx = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  for (let gz = 0; gz < nz; gz++) {
    const py = origin[2] + (gz + 0.5) * cell;
    for (let gy = 0; gy < ny; gy++) {
      const pxY = origin[1] + (gy + 0.5) * cell; // NOTE: variable names — row coords are (y=pxY, z=py)
      const xs: number[] = [];
      for (const [a, b, c] of tris) {
        // barycentric test in YZ projection
        const v0y = b.y - a.y, v0z = b.z - a.z, v1y = c.y - a.y, v1z = c.z - a.z;
        const v2y = pxY - a.y, v2z = py - a.z;
        const den = v0y * v1z - v1y * v0z;
        if (Math.abs(den) < 1e-12) continue;
        const u = (v2y * v1z - v1y * v2z) / den;
        const v = (v0y * v2z - v2y * v0z) / den;
        if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
        xs.push(a.x + u * (b.x - a.x) + v * (c.x - a.x));
      }
      if (xs.length < 2) continue;
      xs.sort((p, q) => p - q);
      for (let gx = 0; gx < nx; gx++) {
        const cx = origin[0] + (gx + 0.5) * cell;
        // inside if in an even-odd interval pair
        let inside = false;
        for (let i = 0; i + 1 < xs.length; i += 2) { if (cx >= xs[i] && cx <= xs[i + 1]) { inside = true; break; } }
        if (inside) occ[idx(gx, gy, gz)] = 1;
      }
    }
  }
  return occ;
}
export function voxelSurfaceMesh(occ: Uint8Array, grid: VoxelGrid): MeshData {
  const [nx, ny, nz] = grid.dims; const { origin, cell } = grid;
  const vertices: Vec3[] = []; const faces: number[][] = []; const uvs: [number, number][][] = [];
  const at = (x: number, y: number, z: number) => (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) ? 0 : occ[x + nx * (y + ny * z)];
  const quad = (corners: Vec3[]) => {
    const base = vertices.length;
    corners.forEach(c => vertices.push(c));
    faces.push([base, base + 1, base + 2, base + 3]);
    uvs.push([[0, 0], [1, 0], [1, 1], [0, 1]]);
  };
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (!at(x, y, z)) continue;
    const x0 = origin[0] + x * cell, x1 = x0 + cell, y0 = origin[1] + y * cell, y1 = y0 + cell, z0 = origin[2] + z * cell, z1 = z0 + cell;
    if (!at(x, y, z + 1)) quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]); // +Z
    if (!at(x, y, z - 1)) quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]); // -Z
    if (!at(x, y + 1, z)) quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]); // +Y
    if (!at(x, y - 1, z)) quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]); // -Y
    if (!at(x + 1, y, z)) quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]); // +X
    if (!at(x - 1, y, z)) quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]); // -X
  }
  return { vertices, faces, faceUVs: uvs };
}
function marchingSurfaceMesh(occ: Uint8Array, grid: VoxelGrid): MeshData {
  const [nx, ny, nz] = grid.dims; const { origin, cell } = grid;
  let any = false; for (let i = 0; i < occ.length; i++) if (occ[i]) { any = true; break; }
  if (!any) return { vertices: [], faces: [] };
  // MarchingCubes uses a cubic field. Pad the rectangular occupancy grid and
  // map its normalized coordinates back to this grid's origin and cell size.
  const size = Math.max(nx, ny, nz) + 4;
  const maxPolyCount = Math.max(10000, Math.min(300000, occ.length * 2));
  const mc: any = new MarchingCubes(size, undefined, false, false, maxPolyCount);
  mc.isolation = 0.5;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (occ[x + nx * (y + ny * z)]) mc.field[(x + 2) + size * ((y + 2) + size * (z + 2))] = 1;
  }
  mc.update();
  const position = mc.geometry.getAttribute('position') as THREE.BufferAttribute;
  const count = Math.min(mc.count as number, position.count);
  const vertices: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    // Invert MarchingCubes' normalized coordinate, remove the padding, and
    // sample at the center of the corresponding occupancy cell.
    const gx = position.getX(i) * size / 2 + size / 2 - 2;
    const gy = position.getY(i) * size / 2 + size / 2 - 2;
    const gz = position.getZ(i) * size / 2 + size / 2 - 2;
    vertices.push([origin[0] + (gx + 0.5) * cell, origin[1] + (gy + 0.5) * cell, origin[2] + (gz + 0.5) * cell]);
  }
  const faces: number[][] = [];
  for (let i = 0; i + 2 < count; i += 3) faces.push([i, i + 1, i + 2]);
  // Shared edge intersections are emitted once per triangle by the addon;
  // weld them to produce a connected, printable surface.
  return weldMesh({ vertices, faces }, Math.max(1e-7, cell * 1e-5));
}
export type BoolOp = 'union' | 'difference' | 'intersect';
export function booleanMesh(meshA: MeshData, meshB: MeshData, op: BoolOp, resolution = 40): MeshData {
  const a = weldMesh(cloneMesh(meshA), 1e-5), b = weldMesh(cloneMesh(meshB), 1e-5);
  const empty: MeshData = { vertices: [], faces: [] };
  const aEmpty = !a.vertices.length || !a.faces.length, bEmpty = !b.vertices.length || !b.faces.length;
  if (aEmpty || bEmpty) {
    if (op === 'union') return aEmpty ? b : a;
    if (op === 'difference') return aEmpty ? empty : a;
    return empty;
  }
  const { grid } = gridDimsFor([a, b], resolution);
  const occA = occupancyForMesh(a, grid), occB = occupancyForMesh(b, grid);
  const out = new Uint8Array(occA.length);
  for (let i = 0; i < occA.length; i++) {
    out[i] = op === 'union' ? (occA[i] | occB[i]) : op === 'difference' ? (occA[i] && !occB[i] ? 1 : 0) : (occA[i] && occB[i] ? 1 : 0);
  }
  // Marching cubes avoids the four-face edges produced when diagonal voxel
  // contacts are welded as independent cubes.
  return marchingSurfaceMesh(out, grid);
}
export interface VoxelRun { x: number; y: number; z: number; sx: number; sy: number; sz: number; color: Vec3; colorIndex: number; }
export function voxelRunsForMeshes(items: { mesh: MeshData; color: Vec3 }[], resolution = 26, maxRuns = 900): { runs: VoxelRun[]; cell: number; origin: Vec3 } {
  const usable = items.filter(i => i.mesh?.vertices.length && i.mesh.faces.length);
  if (!usable.length) return { runs: [], cell: 1, origin: [0, 0, 0] };
  const meshes = usable.map(i => weldMesh(cloneMesh(i.mesh), 1e-5));
  items = usable;
  const { grid } = gridDimsFor(meshes, resolution);
  const [nx, ny, nz] = grid.dims; const { origin, cell } = grid;
  const owner = new Int32Array(nx * ny * nz).fill(-1);
  items.forEach((it, mi) => {
    const occ = occupancyForMesh(meshes[mi], grid);
    for (let i = 0; i < occ.length; i++) if (occ[i] && owner[i] < 0) owner[i] = mi;
  });
  const runs: VoxelRun[] = [];
  const at = (x: number, y: number, z: number) => owner[x + nx * (y + ny * z)];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) {
    let x = 0;
    while (x < nx) {
      const oi = at(x, y, z);
      if (oi < 0) { x++; continue; }
      let x2 = x;
      while (x2 + 1 < nx && at(x2 + 1, y, z) === oi) x2++;
      const len = x2 - x + 1;
      runs.push({ x: origin[0] + (x + len / 2) * cell, y: origin[1] + (y + 0.5) * cell, z: origin[2] + (z + 0.5) * cell, sx: len * cell, sy: cell, sz: cell, color: items[oi].color, colorIndex: oi });
      x = x2 + 1;
    }
  }
  return { runs: runs.slice(0, maxRuns), cell, origin };
}
export function curveToMesh(points: Vec3[], bevel: number, closed: boolean, resolution: number, mode: 'spline' | 'poly'): MeshData {
  const pts = points.map(p => v3(p));
  if (pts.length < 2) return boxMesh([0.1, 0.1, 0.1]);
  if (mode === 'poly') {
    const parts: { mesh: MeshData }[] = [];
    const segs: [THREE.Vector3, THREE.Vector3][] = [];
    for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i], pts[i + 1]]);
    if (closed) segs.push([pts[pts.length - 1], pts[0]]);
    for (const [a, b] of segs) parts.push({ mesh: tubeBetween([a.x, a.y, a.z], [b.x, b.y, b.z], bevel, 10) });
    pts.forEach(p => parts.push({ mesh: meshFromTRS(sphereMesh(bevel, 10, 8), [p.x, p.y, p.z], [0, 0, 0], [1, 1, 1]) }));
    return combineMeshes(parts);
  }
  const curve = new THREE.CatmullRomCurve3(pts, closed, 'centripetal');
  const seg = Math.max(16, Math.min(400, pts.length * Math.max(2, resolution) * 4));
  const geo = new THREE.TubeGeometry(curve, seg, Math.max(0.005, bevel), 10, closed);
  return geometryToMeshData(geo);
}
export function geometryToMeshData(geo: THREE.BufferGeometry): MeshData {
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  const vertices: Vec3[] = [];
  for (let i = 0; i < pos.count; i++) vertices.push([pos.getX(i), pos.getY(i), pos.getZ(i)]);
  const faces: number[][] = []; const faceUVs: [number, number][][] = [];
  const pushTri = (a: number, b: number, c: number) => { faces.push([a, b, c]); if (uv) faceUVs.push([[uv.getX(a), uv.getY(a)], [uv.getX(b), uv.getY(b)], [uv.getX(c), uv.getY(c)]]); };
  const index = geo.getIndex();
  if (index) { const arr = index.array; for (let i = 0; i + 2 < arr.length; i += 3) pushTri(arr[i], arr[i + 1], arr[i + 2]); }
  else for (let i = 0; i + 2 < pos.count; i += 3) pushTri(i, i + 1, i + 2);
  const mesh: MeshData = { vertices, faces };
  if (uv) mesh.faceUVs = faceUVs;
  return mesh;
}
let fontPromise: Promise<any> | null = null;
export async function textToMesh(content: string, size: number, depth: number): Promise<MeshData> {
  const { FontLoader } = await import('three/addons/loaders/FontLoader.js');
  const { TextGeometry } = await import('three/addons/geometries/TextGeometry.js');
  const fontUrl = (await import('three/examples/fonts/helvetiker_regular.typeface.json?url')).default;
  if (!fontPromise) fontPromise = new FontLoader().loadAsync(fontUrl);
  const font = await fontPromise;
  const geo = new TextGeometry(content || 'Text', { font, size: Math.max(0.05, size), depth: Math.max(0.001, depth), curveSegments: 6, bevelEnabled: depth > 0.02, bevelThickness: depth * 0.25, bevelSize: size * 0.012, bevelSegments: 1 });
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const cx = (bb.max.x + bb.min.x) / 2, cy = (bb.max.y + bb.min.y) / 2, cz = (bb.max.z + bb.min.z) / 2;
  geo.translate(-cx, -cy, -cz);
  const raw = geometryToMeshData(geo);
  geo.dispose();
  return assignBoxUVs(weldMesh(raw, 1e-4));
}
