import type { BFObject, BFProject, MeshData, Vec3 } from './types';
import { makeObject, defaultMaterial, emptyProject, DEFAULT_WORLD, uid } from './types';
import { boxMesh, sphereMesh, cylinderMesh, torusMesh, planeMesh, combineMeshes, meshFromTRS, tubeBetween, terrainMesh, terrainHeightAt } from './mesh';

const M = (color: string, extra: Partial<ReturnType<typeof defaultMaterial>> = {}) => ({ ...defaultMaterial(color), ...extra });
let counter = 0;
const named = (base: string) => `${base}`;
function meshObj(name: string, mesh: MeshData, mat: Partial<ReturnType<typeof defaultMaterial>> & { color: string }, pos: Vec3 = [0, 0, 0], rot: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1], extra: Partial<BFObject> = {}): BFObject {
  return makeObject({ name, kind: 'mesh', mesh, material: M(mat.color, mat), position: pos, rotation: rot, scale, ...extra });
}
export function groupOf(name: string, parts: BFObject[], pos: Vec3 = [0, 0, 0]): BFObject[] {
  const g = makeObject({ name, kind: 'empty', position: pos });
  const children = parts.map(p => ({ ...p, parentId: g.id, position: [p.position[0] - pos[0], p.position[1] - pos[1], p.position[2] - pos[2]] as Vec3 }));
  return [g, ...children];
}
export function chairObjects(pos: Vec3 = [0, 0, 0], rotY = 0): BFObject[] {
  const wood = { color: '#8a5a33', roughness: 0.7 };
  const parts: BFObject[] = [
    meshObj('Seat', boxMesh([0.95, 0.09, 0.9]), wood, [0, 0.62, 0]),
    meshObj('Back', boxMesh([0.95, 1.0, 0.09]), wood, [0, 1.15, -0.42]),
    meshObj('LegFL', boxMesh([0.09, 0.62, 0.09]), wood, [-0.4, 0.31, 0.36]),
    meshObj('LegFR', boxMesh([0.09, 0.62, 0.09]), wood, [0.4, 0.31, 0.36]),
    meshObj('LegBL', boxMesh([0.09, 0.62, 0.09]), wood, [-0.4, 0.31, -0.36]),
    meshObj('LegBR', boxMesh([0.09, 0.62, 0.09]), wood, [0.4, 0.31, -0.36]),
  ];
  const g = groupOf('Chair', parts, pos); g[0].rotation = [0, rotY, 0];
  return g;
}
export function tableObjects(pos: Vec3 = [0, 0, 0]): BFObject[] {
  const wood = { color: '#6e4525', roughness: 0.65 };
  const parts: BFObject[] = [
    meshObj('TableTop', boxMesh([2.0, 0.1, 1.1]), wood, [0, 0.95, 0]),
    meshObj('TableLeg', boxMesh([0.1, 0.95, 0.1]), wood, [-0.88, 0.47, -0.44]),
    meshObj('TableLeg', boxMesh([0.1, 0.95, 0.1]), wood, [0.88, 0.47, -0.44]),
    meshObj('TableLeg', boxMesh([0.1, 0.95, 0.1]), wood, [-0.88, 0.47, 0.44]),
    meshObj('TableLeg', boxMesh([0.1, 0.95, 0.1]), wood, [0.88, 0.47, 0.44]),
    meshObj('Mug', cylinderMesh(0.09, 0.075, 0.18, 16), { color: '#2563eb', roughness: 0.35 }, [0.5, 1.09, 0.2]),
    meshObj('Book', boxMesh([0.42, 0.06, 0.3]), { color: '#b91c1c', roughness: 0.8 }, [-0.45, 1.03, -0.1], [0, 24, 0]),
    meshObj('LampBase', cylinderMesh(0.13, 0.17, 0.06, 20), { color: '#111827', metallic: 0.6, roughness: 0.4 }, [-0.75, 1.03, 0.3]),
    meshObj('LampStem', cylinderMesh(0.03, 0.03, 0.42, 12), { color: '#374151', metallic: 0.7, roughness: 0.35 }, [-0.75, 1.26, 0.3]),
    meshObj('LampShade', cylinderMesh(0.13, 0.22, 0.24, 20), { color: '#f59e0b', emission: '#f59e0b', emissionIntensity: 0.7, roughness: 0.8 }, [-0.75, 1.5, 0.3]),
  ];
  return groupOf('TableSet', parts, pos);
}
export function houseObjects(pos: Vec3 = [0, 0, 0], rotY = 0): BFObject[] {
  const wall = { color: '#d6c7a8', roughness: 0.85 };
  const roofM = { color: '#9c3d2e', roughness: 0.8 };
  const parts: BFObject[] = [
    meshObj('HouseWalls', boxMesh([2.4, 1.6, 2.0]), wall, [0, 0.8, 0]),
    // prism roof: two slabs
    meshObj('RoofL', boxMesh([1.55, 0.1, 2.3]), roofM, [-0.62, 2.02, 0], [0, 0, 38]),
    meshObj('RoofR', boxMesh([1.55, 0.1, 2.3]), roofM, [0.62, 2.02, 0], [0, 0, -38]),
    meshObj('GableF', cylinderMesh(0.001, 0.9, 0.06, 3), wall, [0, 1.92, 0.98], [90, 0, 0]),
    meshObj('Door', boxMesh([0.55, 1.05, 0.08]), { color: '#5b3a22', roughness: 0.7 }, [0, 0.53, 1.02]),
    meshObj('Knob', sphereMesh(0.05, 10, 8), { color: '#fbbf24', metallic: 0.9, roughness: 0.25 }, [0.18, 0.55, 1.09]),
    meshObj('WindowL', boxMesh([0.5, 0.5, 0.06]), { color: '#7dd3fc', metallic: 0.2, roughness: 0.15, emission: '#38bdf8', emissionIntensity: 0.25 }, [-0.75, 1.05, 1.02]),
    meshObj('WindowR', boxMesh([0.5, 0.5, 0.06]), { color: '#7dd3fc', metallic: 0.2, roughness: 0.15, emission: '#38bdf8', emissionIntensity: 0.25 }, [0.75, 1.05, 1.02]),
    meshObj('Chimney', boxMesh([0.32, 0.8, 0.32]), { color: '#8d8578', roughness: 0.9 }, [0.65, 2.25, -0.4]),
  ];
  const g = groupOf('House', parts, pos); g[0].rotation = [0, rotY, 0];
  return g;
}
export function treeObjects(pos: Vec3 = [0, 0, 0], s = 1): BFObject[] {
  const parts: BFObject[] = [
    meshObj('Trunk', cylinderMesh(0.09, 0.16, 1.1, 10), { color: '#6b4423', roughness: 0.9 }, [0, 0.55, 0]),
    meshObj('Foliage1', cylinderMesh(0.02, 0.85, 1.5, 12), { color: '#2e7d32', roughness: 0.9 }, [0, 1.75, 0]),
    meshObj('Foliage2', cylinderMesh(0.02, 0.62, 1.25, 12), { color: '#388e3c', roughness: 0.9 }, [0, 2.55, 0]),
    meshObj('Foliage3', cylinderMesh(0.02, 0.38, 1.0, 12), { color: '#43a047', roughness: 0.9 }, [0, 3.25, 0]),
  ];
  const g = groupOf('PineTree', parts, pos); g[0].scale = [s, s, s];
  return g;
}
export function roundTreeObjects(pos: Vec3 = [0, 0, 0], s = 1): BFObject[] {
  const parts: BFObject[] = [
    meshObj('Trunk', cylinderMesh(0.1, 0.18, 1.2, 10), { color: '#6b4423', roughness: 0.9 }, [0, 0.6, 0]),
    meshObj('Canopy', sphereMesh(0.95, 18, 12), { color: '#2f9e44', roughness: 0.95 }, [0, 1.95, 0], [0, 0, 0], [1, 0.9, 1], { smoothShading: true }),
    meshObj('CanopyBall', sphereMesh(0.5, 14, 10), { color: '#40c057', roughness: 0.95 }, [0.7, 1.6, 0.3], [0, 0, 0], [1, 1, 1], { smoothShading: true }),
  ];
  const g = groupOf('RoundTree', parts, pos); g[0].scale = [s, s, s];
  return g;
}
export function rockObjects(pos: Vec3 = [0, 0, 0], s = 1): BFObject[] {
  const m = meshFromTRS(cylinderMesh(0.001, 0.6, 0.8, 7), [0, 0, 0], [0, 0, 0], [1, 1, 1]);
  // jitter vertices for rock feel
  const jittered: MeshData = { ...m, vertices: m.vertices.map(v => [v[0] * (0.85 + Math.random() * 0.35), v[1] * (0.85 + Math.random() * 0.3), v[2] * (0.85 + Math.random() * 0.35)] as Vec3) };
  const g = groupOf('Rock', [meshObj('Rock', jittered, { color: '#7b7f88', roughness: 0.95 }, [0, 0.4, 0])], pos); g[0].scale = [s, s, s];
  return g;
}
export function carObjects(pos: Vec3 = [0, 0, 0], rotY = 0, color = '#dc2626'): BFObject[] {
  const tire = { color: '#151515', roughness: 0.95 };
  const parts: BFObject[] = [
    meshObj('CarBody', boxMesh([2.2, 0.5, 1.0]), { color, metallic: 0.55, roughness: 0.32 }, [0, 0.55, 0]),
    meshObj('CarCabin', boxMesh([1.15, 0.45, 0.9]), { color: '#1e293b', metallic: 0.4, roughness: 0.18 }, [-0.15, 1.0, 0]),
    meshObj('Wheel', cylinderMesh(0.26, 0.26, 0.16, 18), tire, [-0.75, 0.26, 0.52], [90, 0, 0]),
    meshObj('Wheel', cylinderMesh(0.26, 0.26, 0.16, 18), tire, [0.75, 0.26, 0.52], [90, 0, 0]),
    meshObj('Wheel', cylinderMesh(0.26, 0.26, 0.16, 18), tire, [-0.75, 0.26, -0.52], [90, 0, 0]),
    meshObj('Wheel', cylinderMesh(0.26, 0.26, 0.16, 18), tire, [0.75, 0.26, -0.52], [90, 0, 0]),
    meshObj('HeadlightL', boxMesh([0.08, 0.14, 0.24]), { color: '#fef3c7', emission: '#fde68a', emissionIntensity: 1.4 }, [1.11, 0.62, 0.3]),
    meshObj('HeadlightR', boxMesh([0.08, 0.14, 0.24]), { color: '#fef3c7', emission: '#fde68a', emissionIntensity: 1.4 }, [1.11, 0.62, -0.3]),
  ];
  const g = groupOf('Car', parts, pos); g[0].rotation = [0, rotY, 0];
  return g;
}
export function robotObjects(pos: Vec3 = [0, 0, 0]): BFObject[] {
  const body = { color: '#64748b', metallic: 0.65, roughness: 0.35 };
  const accent = { color: '#f97316', metallic: 0.3, roughness: 0.5 };
  const parts: BFObject[] = [
    meshObj('RobotTorso', boxMesh([0.85, 1.0, 0.55]), body, [0, 1.45, 0]),
    meshObj('RobotChest', boxMesh([0.5, 0.45, 0.08]), { color: '#0ea5e9', emission: '#0284c7', emissionIntensity: 0.9, roughness: 0.3 }, [0, 1.55, 0.3]),
    meshObj('RobotHead', boxMesh([0.62, 0.55, 0.55]), body, [0, 2.3, 0]),
    meshObj('EyeL', sphereMesh(0.07, 12, 8), { color: '#22d3ee', emission: '#06b6d4', emissionIntensity: 2 }, [-0.15, 2.38, 0.29]),
    meshObj('EyeR', sphereMesh(0.07, 12, 8), { color: '#22d3ee', emission: '#06b6d4', emissionIntensity: 2 }, [0.15, 2.38, 0.29]),
    meshObj('Antenna', cylinderMesh(0.03, 0.03, 0.35, 8), accent, [0, 2.75, 0]),
    meshObj('AntennaBall', sphereMesh(0.09, 12, 8), { color: '#ef4444', emission: '#ef4444', emissionIntensity: 1.2 }, [0, 2.98, 0]),
    meshObj('ArmL', cylinderMesh(0.11, 0.09, 0.85, 12), accent, [-0.6, 1.55, 0], [0, 0, 14]),
    meshObj('ArmR', cylinderMesh(0.11, 0.09, 0.85, 12), accent, [0.6, 1.55, 0], [0, 0, -14]),
    meshObj('HandL', sphereMesh(0.13, 12, 10), body, [-0.72, 1.1, 0]),
    meshObj('HandR', sphereMesh(0.13, 12, 10), body, [0.72, 1.1, 0]),
    meshObj('LegL', cylinderMesh(0.13, 0.11, 0.85, 12), body, [-0.22, 0.5, 0]),
    meshObj('LegR', cylinderMesh(0.13, 0.11, 0.85, 12), body, [0.22, 0.5, 0]),
    meshObj('FootL', boxMesh([0.24, 0.12, 0.4]), accent, [-0.22, 0.06, 0.05]),
    meshObj('FootR', boxMesh([0.24, 0.12, 0.4]), accent, [0.22, 0.06, 0.05]),
  ];
  return groupOf('Robot', parts, pos);
}
export function rocketObjects(pos: Vec3 = [0, 0, 0]): BFObject[] {
  const parts: BFObject[] = [
    meshObj('RocketBody', cylinderMesh(0.32, 0.38, 1.7, 20), { color: '#e2e8f0', metallic: 0.5, roughness: 0.35 }, [0, 1.2, 0]),
    meshObj('RocketNose', cylinderMesh(0.02, 0.32, 0.75, 20), { color: '#dc2626', roughness: 0.5 }, [0, 2.42, 0]),
    meshObj('RocketWindow', cylinderMesh(0.13, 0.13, 0.08, 18), { color: '#38bdf8', emission: '#0284c7', emissionIntensity: 0.7, roughness: 0.2 }, [0, 1.75, 0.33], [90, 0, 0]),
    meshObj('FinL', boxMesh([0.08, 0.75, 0.55]), { color: '#dc2626', roughness: 0.6 }, [-0.42, 0.62, 0], [0, 0, -18]),
    meshObj('FinR', boxMesh([0.08, 0.75, 0.55]), { color: '#dc2626', roughness: 0.6 }, [0.42, 0.62, 0], [0, 0, 18]),
    meshObj('FinB', boxMesh([0.55, 0.75, 0.08]), { color: '#dc2626', roughness: 0.6 }, [0, 0.62, -0.42], [-18, 0, 0]),
    meshObj('Flame', cylinderMesh(0.02, 0.24, 0.8, 14), { color: '#f97316', emission: '#f97316', emissionIntensity: 2 }, [0, 0.02, 0], [180, 0, 0]),
  ];
  return groupOf('Rocket', parts, pos);
}
export function lampObjects(pos: Vec3 = [0, 0, 0]): BFObject[] {
  const parts: BFObject[] = [
    meshObj('LampPole', cylinderMesh(0.05, 0.07, 2.6, 12), { color: '#1f2937', metallic: 0.7, roughness: 0.4 }, [0, 1.3, 0]),
    meshObj('LampArm', tubeBetween([0, 2.55, 0], [0.6, 2.75, 0], 0.04), { color: '#1f2937', metallic: 0.7, roughness: 0.4 }, [0, 0, 0]),
    meshObj('LampBulb', sphereMesh(0.17, 16, 12), { color: '#fef3c7', emission: '#fde68a', emissionIntensity: 2.2 }, [0.62, 2.62, 0]),
    meshObj('LampCap', cylinderMesh(0.05, 0.26, 0.18, 16), { color: '#111827', metallic: 0.6, roughness: 0.45 }, [0.62, 2.82, 0]),
    meshObj('LampBase', cylinderMesh(0.22, 0.3, 0.18, 16), { color: '#1f2937', metallic: 0.6, roughness: 0.5 }, [0, 0.09, 0]),
  ];
  return groupOf('StreetLamp', parts, pos);
}
export function swordObjects(pos: Vec3 = [0, 0, 0], rot: Vec3 = [0, 0, 25]): BFObject[] {
  const blade: MeshData = { vertices: [[-0.09, 0, 0], [0.09, 0, 0], [0.07, 1.15, 0], [-0.07, 1.15, 0], [0, 1.42, 0]], faces: [[0, 1, 2, 3], [1, 4, 2], [3, 2, 4]] };
  const parts: BFObject[] = [
    meshObj('Blade', blade, { color: '#cbd5e1', metallic: 0.9, roughness: 0.22 }, [0, 0.35, 0]),
    meshObj('Guard', boxMesh([0.42, 0.08, 0.12]), { color: '#b45309', metallic: 0.85, roughness: 0.35 }, [0, 0.32, 0]),
    meshObj('Grip', cylinderMesh(0.045, 0.045, 0.3, 10), { color: '#4a2c14', roughness: 0.9 }, [0, 0.15, 0]),
    meshObj('Pommel', sphereMesh(0.07, 12, 8), { color: '#f59e0b', metallic: 0.9, roughness: 0.25, emission: '#f59e0b', emissionIntensity: 0.4 }, [0, -0.03, 0]),
  ];
  const g = groupOf('Sword', parts, pos); g[0].rotation = rot;
  return g;
}
export function snowmanObjects(pos: Vec3 = [0, 0, 0]): BFObject[] {
  const snow = { color: '#f1f5f9', roughness: 0.85 };
  const parts: BFObject[] = [
    meshObj('SnowBase', sphereMesh(0.62, 20, 14), snow, [0, 0.55, 0], [0, 0, 0], [1, 0.9, 1], { smoothShading: true }),
    meshObj('SnowMid', sphereMesh(0.44, 20, 14), snow, [0, 1.35, 0], [0, 0, 0], [1, 1, 1], { smoothShading: true }),
    meshObj('SnowHead', sphereMesh(0.32, 20, 14), snow, [0, 2.0, 0], [0, 0, 0], [1, 1, 1], { smoothShading: true }),
    meshObj('CarrotNose', cylinderMesh(0.005, 0.045, 0.32, 8), { color: '#f97316', roughness: 0.7 }, [0, 1.98, 0.4], [90, 0, 0]),
    meshObj('EyeL', sphereMesh(0.035, 8, 6), { color: '#111827' }, [-0.11, 2.1, 0.28]),
    meshObj('EyeR', sphereMesh(0.035, 8, 6), { color: '#111827' }, [0.11, 2.1, 0.28]),
    meshObj('HatBrim', cylinderMesh(0.34, 0.34, 0.05, 20), { color: '#111827', roughness: 0.8 }, [0, 2.28, 0]),
    meshObj('HatTop', cylinderMesh(0.22, 0.22, 0.34, 20), { color: '#111827', roughness: 0.8 }, [0, 2.47, 0]),
    meshObj('Scarf', torusMesh(0.34, 0.09, 20, 10), { color: '#dc2626', roughness: 0.9 }, [0, 1.72, 0], [90, 0, 0]),
    meshObj('ArmL', tubeBetween([-0.35, 1.5, 0], [-0.95, 1.85, 0], 0.035, 8), { color: '#5b3a22', roughness: 0.95 }, [0, 0, 0]),
    meshObj('ArmR', tubeBetween([0.35, 1.5, 0], [0.95, 1.85, 0], 0.035, 8), { color: '#5b3a22', roughness: 0.95 }, [0, 0, 0]),
  ];
  return groupOf('Snowman', parts, pos);
}
export function buildingObjects(pos: Vec3 = [0, 0, 0], w = 2, h = 5, d = 2, color = '#64748b'): BFObject[] {
  const parts: BFObject[] = [
    meshObj('Building', boxMesh([w, h, d]), { color, roughness: 0.75, textureKind: 'windows', textureScale: Math.max(1, Math.round(h / 1.4)) }, [0, h / 2, 0]),
    meshObj('RoofSlab', boxMesh([w + 0.2, 0.18, d + 0.2]), { color: '#334155', roughness: 0.85 }, [0, h + 0.09, 0]),
    meshObj('Entrance', boxMesh([0.7, 1.1, 0.12]), { color: '#1e293b', roughness: 0.4 }, [0, 0.55, d / 2 + 0.04]),
  ];
  return groupOf('Building', parts, pos);
}
export function mountainObjects(pos: Vec3 = [0, 0, 0], s = 1): BFObject[] {
  const parts: BFObject[] = [
    meshObj('Mountain', cylinderMesh(0.05, 1.6, 2.6, 8), { color: '#6b7280', roughness: 0.95 }, [0, 1.3, 0]),
    meshObj('SnowCap', cylinderMesh(0.05, 0.55, 1.0, 8), { color: '#f8fafc', roughness: 0.9 }, [0, 2.15, 0]),
  ];
  const g = groupOf('Mountain', parts, pos); g[0].scale = [s, s, s];
  return g;
}
export function defaultSun(pos: Vec3 = [6, 9, 4]): BFObject {
  return makeObject({ name: 'Sun', kind: 'light', position: pos, rotation: [-50, 30, 0], light: { type: 'sun', color: '#fff4e0', intensity: 2.6, angle: 0.6, distance: 0, shadow: true, size: 1 } });
}
export function defaultCamera(pos: Vec3 = [6.5, 5, 8]): BFObject {
  return makeObject({ name: 'Camera', kind: 'camera', position: pos, rotation: [-28, 38, 0], camera: { fov: 50, clipStart: 0.1, clipEnd: 200 } });
}
export function groundPlane(name = 'Ground', size = 40, color = '#14532d'): BFObject {
  return meshObj(name, planeMesh(size, size, 1, 1), { color, roughness: 0.95, textureKind: 'checker', textureScale: size / 2 }, [0, 0, 0]);
}
export function demoProject(): BFProject {
  const p = emptyProject('Demo Scene');
  p.world = { ...DEFAULT_WORLD, background: '#0b1220', fogEnabled: true, fogDensity: 0.008 };
  p.objects = [
    groundPlane('Ground', 40, '#14532d'),
    meshObj('HeroCube', boxMesh([1.4, 1.4, 1.4]), { color: '#f97316', metallic: 0.15, roughness: 0.4 }, [-1.6, 0.7, 0]),
    meshObj('HeroSphere', sphereMesh(0.7, 28, 20), { color: '#38bdf8', metallic: 0.25, roughness: 0.3 }, [1.5, 0.72, 0.6], [0, 0, 0], [1, 1, 1], { smoothShading: true }),
    meshObj('HeroCylinder', cylinderMesh(0.45, 0.5, 1.3, 24), { color: '#a78bfa', metallic: 0.45, roughness: 0.35 }, [0.2, 0.65, -1.7]),
    ...treeObjects([3.4, 0, -2.2], 0.9),
    ...rockObjects([-3.4, 0, 2.2], 1.1),
    defaultSun(), defaultCamera(),
  ];
  const cam = p.objects.find(o => o.kind === 'camera'); if (cam) cam.name = 'MainCamera';
  return p;
}
export function houseProject(): BFProject {
  const p = emptyProject('Low-Poly House');
  p.world = { ...DEFAULT_WORLD, background: '#87b7d9', skyMode: 'color', envPreset: 'none' };
  p.objects = [groundPlane('Ground', 50, '#2f7d32'), ...houseObjects([0, 0, 0], 0), ...treeObjects([-3.2, 0, -1], 1.1), ...roundTreeObjects([3.4, 0, 0.5], 1), ...rockObjects([2.5, 0, -2.5], 0.8), defaultSun(), defaultCamera([7, 4.5, 9])];
  return p;
}
export function robotProject(): BFProject {
  const p = emptyProject('Robot Character');
  p.objects = [groundPlane('Stage', 24, '#1e3a5f'), ...robotObjects([0, 0, 0]), defaultSun([5, 8, 5]), defaultCamera([4.5, 2.2, 6])];
  (p.objects[0] as any).material.textureKind = 'none';
  return p;
}
export function islandProject(): BFProject {
  const p = emptyProject('Low-Poly Island');
  p.world = { ...DEFAULT_WORLD, background: '#7ec8e3', fogEnabled: false, terrainHeight: 2.4, terrainSize: 34, terrainRes: 44, seed: 5 };
  const terr = meshObj('IslandTerrain', terrainMesh(34, 44, 2.4, 5), { color: '#ffffff', roughness: 0.95 }, [0, 0, 0], [0, 0, 0], [1, 1, 1], { useVertexColors: true, isTerrain: true, smoothShading: false });
  const water = meshObj('Ocean', planeMesh(90, 90, 1, 1), { color: '#0284c7', roughness: 0.25, metallic: 0.1, opacity: 0.78 }, [0, 0.12, 0], [0, 0, 0], [1, 1, 1], { isWater: true, doubleSide: true });
  const objs: BFObject[] = [terr, water];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.4, r = 5 + (i % 3) * 2.5;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const y = terrainHeightAt(x, z, 34, 2.4, 5);
    objs.push(...(i % 2 ? treeObjects([x, Math.max(0, y), z], 0.9 + (i % 3) * 0.2) : roundTreeObjects([x, Math.max(0, y), z], 0.9)));
  }
  objs.push(...houseObjects([0, terrainHeightAt(0, 0, 34, 2.4, 5), -2], 20));
  objs.push(defaultSun(), defaultCamera([10, 7, 12]));
  p.objects = objs;
  return p;
}
// ---- bones / rig templates ----
export function boneObject(name: string, pos: Vec3, parentId?: string): BFObject {
  return makeObject({ name, kind: 'bone', position: pos, parentId });
}
export function humanoidRig(center: Vec3 = [0, 0, 0]): BFObject[] {
  const [cx, cy, cz] = center;
  const hips = boneObject('Hips', [cx, cy + 1.05, cz]);
  const spine = boneObject('Spine', [0, 0.35, 0], hips.id);
  const chest = boneObject('Chest', [0, 0.4, 0], spine.id);
  const neck = boneObject('Neck', [0, 0.45, 0], chest.id);
  const head = boneObject('Head', [0, 0.28, 0], neck.id);
  const shoulderL = boneObject('Shoulder_L', [-0.28, 0.38, 0], chest.id);
  const upperArmL = boneObject('UpperArm_L', [-0.22, -0.05, 0], shoulderL.id);
  const foreArmL = boneObject('ForeArm_L', [0, -0.55, 0], upperArmL.id);
  const handL = boneObject('Hand_L', [0, -0.5, 0], foreArmL.id);
  const shoulderR = boneObject('Shoulder_R', [0.28, 0.38, 0], chest.id);
  const upperArmR = boneObject('UpperArm_R', [0.22, -0.05, 0], shoulderR.id);
  const foreArmR = boneObject('ForeArm_R', [0, -0.55, 0], upperArmR.id);
  const handR = boneObject('Hand_R', [0, -0.5, 0], foreArmR.id);
  const thighL = boneObject('Thigh_L', [-0.2, -0.05, 0], hips.id);
  const shinL = boneObject('Shin_L', [0, -0.55, 0], thighL.id);
  const footL = boneObject('Foot_L', [0, -0.45, 0.08], shinL.id);
  const thighR = boneObject('Thigh_R', [0.2, -0.05, 0], hips.id);
  const shinR = boneObject('Shin_R', [0, -0.55, 0], thighR.id);
  const footR = boneObject('Foot_R', [0, -0.45, 0.08], shinR.id);
  // facial bones parented to head
  const jaw = boneObject('Jaw', [0, -0.18, 0.1], head.id);
  const browL = boneObject('Brow_L', [-0.12, 0.12, 0.16], head.id);
  const browR = boneObject('Brow_R', [0.12, 0.12, 0.16], head.id);
  const cheekL = boneObject('Cheek_L', [-0.16, -0.02, 0.14], head.id);
  const cheekR = boneObject('Cheek_R', [0.16, -0.02, 0.14], head.id);
  return [hips, spine, chest, neck, head, shoulderL, upperArmL, foreArmL, handL, shoulderR, upperArmR, foreArmR, handR, thighL, shinL, footL, thighR, shinR, footR, jaw, browL, browR, cheekL, cheekR];
}
export function quadrupedRig(center: Vec3 = [0, 0, 0]): BFObject[] {
  const [cx, cy, cz] = center;
  const hips = boneObject('Hips', [cx - 0.9, cy + 1.0, cz]);
  const spine = boneObject('Spine', [0.6, 0.1, 0], hips.id);
  const chest = boneObject('Chest', [0.6, 0.05, 0], spine.id);
  const neck = boneObject('Neck', [0.5, 0.35, 0], chest.id);
  const head = boneObject('Head', [0.35, 0.3, 0], neck.id);
  const tail1 = boneObject('Tail_1', [-0.35, 0.15, 0], hips.id);
  const tail2 = boneObject('Tail_2', [-0.35, -0.1, 0], tail1.id);
  const mkLeg = (label: string, parent: BFObject, ox: number, oz: number) => {
    const thigh = boneObject(`Thigh_${label}`, [ox, -0.15, oz], parent.id);
    const shin = boneObject(`Shin_${label}`, [0, -0.5, 0], thigh.id);
    const foot = boneObject(`Foot_${label}`, [0, -0.4, 0.05], shin.id);
    return [thigh, shin, foot];
  };
  return [hips, spine, chest, neck, head, tail1, tail2, ...mkLeg('FL', chest, 0.15, 0.25), ...mkLeg('FR', chest, 0.15, -0.25), ...mkLeg('BL', hips, -0.1, 0.25), ...mkLeg('BR', hips, -0.1, -0.25)];
}
export const ASSET_BUILDERS: Record<string, (pos: Vec3) => BFObject[]> = {
  Chair: p => chairObjects(p), Table: p => tableObjects(p), House: p => houseObjects(p), PineTree: p => treeObjects(p),
  RoundTree: p => roundTreeObjects(p), Rock: p => rockObjects(p), Car: p => carObjects(p), Robot: p => robotObjects(p),
  Rocket: p => rocketObjects(p), StreetLamp: p => lampObjects(p), Sword: p => swordObjects(p), Snowman: p => snowmanObjects(p),
  Building: p => buildingObjects(p), Mountain: p => mountainObjects(p),
};
export { uid };
