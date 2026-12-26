export type Vec3 = [number, number, number];
export type ObjKind = 'mesh' | 'light' | 'camera' | 'bone' | 'empty' | 'emitter' | 'note' | 'image';
export type TextureKind = 'none' | 'checker' | 'stripes' | 'noise' | 'brick' | 'wood' | 'windows' | 'road' | 'custom' | 'image';

export interface BFMaterial {
  color: string; metallic: number; roughness: number;
  emission: string; emissionIntensity: number; opacity: number;
  textureKind: TextureKind; textureDataUrl?: string; textureScale: number; bumpScale: number;
  envMapIntensity: number; clearcoat: number;
}
export interface Modifiers {
  subdiv: boolean; subdivLevels: number;
  mirrorX: boolean; mirrorY: boolean; mirrorZ: boolean;
  arrayCount: number; arrayOffset: Vec3;
  wireframe: boolean; solidify: number;
}
export interface MeshData {
  vertices: Vec3[]; faces: number[][]; faceUVs?: [number, number][][];
  colors?: Vec3[]; // per-vertex RGB 0..1 (terrain / voxel / vertex paint)
}
export interface LightProps { type: 'point' | 'sun' | 'spot' | 'area'; color: string; intensity: number; angle: number; distance: number; shadow: boolean; size: number; }
export interface CameraProps { fov: number; clipStart: number; clipEnd: number; }
export interface EmitterProps { type: 'smoke' | 'fire' | 'water' | 'bubbles' | 'snow' | 'sparks'; rate: number; color: string; size: number; enabled: boolean; }
export interface ClothProps { pinnedTop: boolean; damping: number; }
export interface SkinData {
  // boneId -> per-vertex weights; bind matrices are object-local inverse bind (16 floats, column-major via three Matrix4.toArray)
  weights: Record<string, number[]>;
  bindInverse: Record<string, number[]>; // boneId -> Matrix4 (bone world * inverse object world)^-1 at bind, stored as boneWorldInv * objWorld
}
export interface BFObject {
  id: string; name: string; kind: ObjKind;
  mesh?: MeshData;
  position: Vec3; rotation: Vec3; scale: Vec3; // rotation degrees
  material: BFMaterial;
  visible: boolean; locked: boolean; parentId?: string;
  modifiers?: Modifiers;
  light?: LightProps; camera?: CameraProps; emitter?: EmitterProps; cloth?: ClothProps;
  physics?: { rigid: boolean; mass: number; bounce: number; friction: number; softBody: boolean; velocity: Vec3 };
  smoothShading: boolean; doubleSide?: boolean; useVertexColors?: boolean;
  mask?: number[]; // sculpt mask per vertex 0..1
  skin?: SkinData; activeBoneId?: string;
  noteText?: string; drift?: boolean; isWater?: boolean; isTerrain?: boolean; collisionProxy?: boolean;
  collection?: string;
  curve?: { points: Vec3[]; bevel: number; closed: boolean; resolution: number; mode: 'spline' | 'poly' };
  textData?: { content: string; size: number; depth: number };
  moveAxisHelper?: never;
}
export interface Keyframe { id: string; frame: number; objectId: string; position: Vec3; rotation: Vec3; scale: Vec3; channels: string[]; interp?: 'linear' | 'smooth' | 'step'; }
export interface AnimClip { id: string; name: string; objectId: string; keys: Keyframe[]; }
export interface WorldSettings {
  background: string; fogEnabled: boolean; fogDensity: number; envPreset: string; envIntensity: number;
  gravity: number; wind: number; exposure: number; toneMapping: string; shadows: boolean;
  skyMode: 'color' | 'gradient'; chromaKey: boolean; bloomEnabled: boolean; bloomStrength: number; bloomThreshold: number; dofEnabled: boolean; dofAperture: number; dofFocusDist: number; seed: number;
  terrainHeight: number; terrainSize: number; terrainRes: number;
}
export interface BFProject {
  name: string; objects: BFObject[]; keyframes: Keyframe[];
  fps: number; durationFrames: number; currentFrame: number; loop: boolean;
  world: WorldSettings; folder: string; tags: string; clips?: AnimClip[];
}
export interface Settings {
  theme: 'black' | 'charcoal' | 'light';
  quality: 'low' | 'medium' | 'high' | 'auto';
  showGrid: boolean; gridSize: number; gizmoSize: number;
  showFps: boolean; adaptiveQuality: boolean;
  oneFingerOrbit: boolean; twoFingerPan: boolean; invertPinch: boolean;
  autosave: boolean; autosaveSeconds: number;
  largeTargets: boolean; reduceMotion: boolean; highContrast: boolean;
  snapEnabled: boolean; snapStep: number;
  mcpEnabled: boolean; mcpUrl: string; mcpToken: string;
  aiEndpoint: string; aiModel: string; cloudRenderEndpoint: string;
  brushRadius: number; brushStrength: number; sculptSymmetryX: boolean; sculptSymmetryY: boolean; sculptSymmetryZ: boolean;
  accentColor: string; accent2Color: string; uiScale: number; undoLimit: number; keymap: 'studio' | 'touch';
  proportionalEditing: boolean; proportionalRadius: number; selectTool: 'tap' | 'box';
  tosAccepted?: boolean; tosVersion?: number;
  language?: 'en' | 'es' | 'fr' | 'de' | 'ja';
  localOnly?: boolean; telemetry?: boolean;
  profileName?: string; profileHandle?: string; profileColor?: string; profileBio?: string; profileCreatedAt?: string;
}
export const uid = (p = 'o') => p + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
export const defaultMaterial = (color = '#8b93a7'): BFMaterial => ({
  color, metallic: 0.05, roughness: 0.55, emission: '#000000', emissionIntensity: 0, opacity: 1,
  textureKind: 'none', textureScale: 1, bumpScale: 0, envMapIntensity: 0.7, clearcoat: 0,
});
export const defaultModifiers = (): Modifiers => ({
  subdiv: false, subdivLevels: 1, mirrorX: false, mirrorY: false, mirrorZ: false,
  arrayCount: 1, arrayOffset: [0, 0, 0], wireframe: false, solidify: 0,
});
export function makeObject(partial: Partial<BFObject> & { name: string; kind: ObjKind }): BFObject {
  return {
    id: partial.id ?? uid('o'), position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
    material: partial.material ?? defaultMaterial(), visible: true, locked: false,
    modifiers: partial.modifiers ?? defaultModifiers(), smoothShading: partial.smoothShading ?? false,
    ...partial,
  } as BFObject;
}
export const DEFAULT_WORLD: WorldSettings = {
  background: '#05070d', fogEnabled: false, fogDensity: 0.012, envPreset: 'studio', envIntensity: 0.65,
  gravity: -9.8, wind: 0.6, exposure: 1.05, toneMapping: 'aces', shadows: true, skyMode: 'color',
  chromaKey: false, bloomEnabled: false, bloomStrength: 0.65, bloomThreshold: 0.82, dofEnabled: false, dofAperture: 0.012, dofFocusDist: 0, seed: 7, terrainHeight: 2.2, terrainSize: 30, terrainRes: 40,
};
export const DEFAULT_SETTINGS: Settings = {
  theme: 'black', quality: 'auto', showGrid: true, gridSize: 20, gizmoSize: 0.9,
  showFps: true, adaptiveQuality: true, oneFingerOrbit: true, twoFingerPan: true, invertPinch: false,
  autosave: true, autosaveSeconds: 20, largeTargets: false, reduceMotion: false, highContrast: false,
  snapEnabled: false, snapStep: 0.25, mcpEnabled: false, mcpUrl: 'http://localhost:8787', mcpToken: '',
  aiEndpoint: '', aiModel: 'gpt-4o-mini', cloudRenderEndpoint: '', brushRadius: 0.9, brushStrength: 0.5, sculptSymmetryX: false, sculptSymmetryY: false, sculptSymmetryZ: false,
  accentColor: '#f97316', accent2Color: '#ec4899', uiScale: 1, undoLimit: 40, keymap: 'studio', proportionalEditing: false, proportionalRadius: 1.2, selectTool: 'tap',
  tosAccepted: false, tosVersion: 1, language: 'en', localOnly: false, telemetry: false,
  profileName: 'Creator', profileHandle: '@creator', profileColor: '#f97316', profileBio: '', profileCreatedAt: '',
};
export function emptyProject(name = 'Untitled'): BFProject {
  return {
    name, objects: [], keyframes: [], fps: 24, durationFrames: 96, currentFrame: 1, loop: true,
    world: { ...DEFAULT_WORLD }, folder: 'Personal', tags: '',
  };
}
