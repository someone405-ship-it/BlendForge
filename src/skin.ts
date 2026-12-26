import * as THREE from 'three';
import type { BFObject, SkinData } from './types';
import { worldMatrixOf } from './mesh';

export const OBJECT_BIND_KEY = '__object__';
export function boneWorldPos(objects: BFObject[], bone: BFObject): THREE.Vector3 {
  const m = worldMatrixOf(objects, bone.id);
  return new THREE.Vector3().setFromMatrixPosition(m);
}
function boneSegment(objects: BFObject[], bone: BFObject): [THREE.Vector3, THREE.Vector3] {
  const a = boneWorldPos(objects, bone);
  const child = objects.find(o => o.kind === 'bone' && o.parentId === bone.id);
  let b: THREE.Vector3;
  if (child) b = boneWorldPos(objects, child);
  else {
    const m = worldMatrixOf(objects, bone.id);
    b = a.clone(); b.y -= 0.45; void m;
  }
  if (b.distanceTo(a) < 0.05) { b = a.clone(); b.y -= 0.4; }
  return [a, b];
}
function distToSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const ab = b.clone().sub(a); const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / Math.max(1e-8, ab.lengthSq()), 0, 1);
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}
export function autoSkin(objects: BFObject[], meshObj: BFObject): SkinData {
  const bones = objects.filter(o => o.kind === 'bone');
  const weights: Record<string, number[]> = {}; const bindInverse: Record<string, number[]> = {};
  const objWorld = worldMatrixOf(objects, meshObj.id);
  bindInverse[OBJECT_BIND_KEY] = objWorld.toArray();
  const segs = bones.map(b => ({ id: b.id, seg: boneSegment(objects, b), world: worldMatrixOf(objects, b.id) }));
  for (const s of segs) bindInverse[s.id] = s.world.toArray();
  const verts = meshObj.mesh!.vertices;
  bones.forEach(b => { weights[b.id] = new Array(verts.length).fill(0); });
  verts.forEach((v, vi) => {
    const wp = new THREE.Vector3(v[0], v[1], v[2]).applyMatrix4(objWorld);
    let total = 0; const ws = segs.map(s => { const d = distToSegment(wp, s.seg[0], s.seg[1]); const w = 1 / (d * d + 0.02); total += w; return w; });
    segs.forEach((s, i) => { weights[s.id][vi] = total > 0 ? ws[i] / total : 0; });
  });
  return { weights, bindInverse };
}
export function emptySkin(objects: BFObject[], meshObj: BFObject, boneIds: string[], value = 0): SkinData {
  const objWorld = worldMatrixOf(objects, meshObj.id);
  const bindInverse: Record<string, number[]> = { [OBJECT_BIND_KEY]: objWorld.toArray() };
  const byId = new Map(objects.map(o => [o.id, o]));
  boneIds.forEach(id => { const b = byId.get(id); if (b) bindInverse[id] = worldMatrixOf(objects, id).toArray(); else bindInverse[id] = new Array(16).fill(0); });
  const weights: Record<string, number[]> = {};
  boneIds.forEach(id => { weights[id] = new Array(meshObj.mesh!.vertices.length).fill(value); });
  return { weights, bindInverse };
}
