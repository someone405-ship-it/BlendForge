import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { BFObject, BFProject, MeshData, Settings, Vec3 } from '../types';
import { buildDisplayGeometry, applyModifiersForDisplay, vertexNormals, faceNormal, cloneMesh, tubeBetween } from '../mesh';
import { proceduralTexture, customTextureFromDataUrl, gradientEquirectTexture, noteSpriteTexture } from '../textures';
import { OBJECT_BIND_KEY } from '../skin';

export interface ViewportApi {
  snapshot: (pass?: string, cameraId?: string | null) => string | null;
  getTransforms: () => Record<string, { position: Vec3; rotation: Vec3; scale: Vec3 }>;
  frame: (id?: string | null) => void;
  setView: (v: string) => void;
  bakePhysics: () => void;
  resetSim: () => void;
  clearPaint: (id: string) => void;
  getCanvas: () => HTMLCanvasElement | null;
}
export interface EditSelection { vertices: number[]; face: number | null; edge: string | null; }
interface Props {
  project: BFProject; settings: Settings; selectedId: string | null;
  mode: string; transformMode: 'translate' | 'rotate' | 'scale';
  sculptTool: string; activeBoneId: string | null; weightValue: number;
  paintColor: string; paintSize: number; paintOpacity: number;
  pilotCameraId: string | null; timelinePlaying: boolean; trails: boolean; motionPaths: boolean;
  physicsPlaying: boolean; physicsResetNonce: number;
  editSelection: EditSelection;
  onSelect: (id: string | null) => void;
  onEditSelection: (s: EditSelection) => void;
  onTransform: (id: string, t: { position: Vec3; rotation: Vec3; scale: Vec3 }) => void;
  onMeshCommit: (id: string, mesh: MeshData, mask?: number[]) => void;
  onPaintTexture: (id: string, dataUrl: string) => void;
  onWeightCommit: (id: string, boneId: string, weights: number[]) => void;
  onStats: (fps: number, tris: number) => void;
  apiRef: React.MutableRefObject<ViewportApi | null>;
}
const D2R = THREE.MathUtils.degToRad, R2D = THREE.MathUtils.radToDeg;
function hashSig(s: string): string { let h = 0; for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0; return h + '_' + s.length; }
function meshSig(o: BFObject, effectiveMods: any, forEdit: boolean): string {
  if (!o.mesh) return 'none';
  const m = o.mesh;
  // Hash the actual topology and attributes, not just counts and the first/last
  // vertex. Large sculpted meshes must invalidate their geometry too.
  let h = 2166136261;
  const mix = (value: number | string | boolean) => {
    if (typeof value === 'number') { h = Math.imul(h ^ (Math.round(value * 1000000) | 0), 16777619); return; }
    const text = String(value);
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  };
  mix(JSON.stringify(effectiveMods)); mix(o.smoothShading); mix(o.useVertexColors); mix(forEdit);
  mix(m.vertices.length); mix(m.faces.length);
  m.vertices.forEach(v => v.forEach(mix));
  m.faces.forEach(f => { mix(f.length); f.forEach(mix); });
  m.faceUVs?.forEach(f => f.forEach(uv => uv.forEach(mix)));
  m.colors?.forEach(c => c.forEach(mix));
  if (o.skin) {
    Object.keys(o.skin.weights).sort().forEach(k => { mix(k); o.skin!.weights[k].forEach(mix); });
    Object.keys(o.skin.bindInverse).sort().forEach(k => { mix(k); o.skin!.bindInverse[k].forEach(mix); });
  }
  return hashSig(`${h >>> 0}|${m.vertices.length}|${m.faces.length}`);
}

export default function Viewport(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const threeRef = useRef<any>(null);
  const latest = useRef(props); latest.current = props;
  const objMap = useRef(new Map<string, THREE.Object3D>());
  const geoSig = useRef(new Map<string, string>());
  const triToFace = useRef(new Map<string, number[]>());
  const paintStore = useRef(new Map<string, { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture }>());
  const rigidRef = useRef(new Map<string, { vel: THREE.Vector3; angVel: THREE.Vector3; initial: THREE.Matrix4; radius: number; baseScale: THREE.Vector3 }>());
  const clothRef = useRef(new Map<string, { pos: THREE.Vector3[]; prev: THREE.Vector3[]; edges: [number, number][]; pinned: Set<number>; initial: THREE.Vector3[]; cols: number }>());
  const particlesRef = useRef(new Map<string, { points: THREE.Points; vel: THREE.Vector3[]; life: number[]; geo: THREE.BufferGeometry }>());
  const ghostsRef = useRef<{ mesh: THREE.Mesh; born: number }[]>([]);
  const simInitialRef = useRef<Map<string, { position: Vec3; rotation: Vec3; scale: Vec3 }>>(new Map());
  const envCache = useRef<{ preset: string; tex: THREE.Texture | null }>({ preset: '', tex: null });
  const statsCb = useRef(props.onStats);

  // ---------- init ----------
  useEffect(() => {
    const host = hostRef.current!; if (!host) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none'; renderer.domElement.style.display = 'block';
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#05070d');
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500); camera.position.set(7.5, 5.2, 9);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.12; controls.target.set(0, 0.8, 0);
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    // OrbitControls has no invert-pinch flag. Wrap its dolly primitives so the
    // setting changes zoom direction instead of merely toggling zoomToCursor.
    const dollyIn = (controls as any)._dollyIn?.bind(controls), dollyOut = (controls as any)._dollyOut?.bind(controls);
    if (dollyIn && dollyOut) {
      (controls as any)._dollyIn = (scale: number) => latest.current.settings.invertPinch ? dollyOut(scale) : dollyIn(scale);
      (controls as any)._dollyOut = (scale: number) => latest.current.settings.invertPinch ? dollyIn(scale) : dollyOut(scale);
    }
    const tc = new TransformControls(camera, renderer.domElement);
    tc.setSize(0.85); scene.add(tc.getHelper());
    const grid = new THREE.GridHelper(40, 40, 0x3a4356, 0x1a2029); grid.position.y = -0.001; scene.add(grid);
    const axes = new THREE.AxesHelper(4); scene.add(axes);
    const root = new THREE.Group(); root.name = '__root__'; scene.add(root);
    const selBox = new THREE.BoxHelper(new THREE.Object3D(), 0xf97316); selBox.visible = false; scene.add(selBox);
    const vertPoints = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0xffffff, size: 0.09, sizeAttenuation: true, depthTest: false, transparent: true, opacity: 0.95 }));
    vertPoints.visible = false; vertPoints.renderOrder = 20; scene.add(vertPoints);
    const selVertPoints = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0xf97316, size: 0.16, sizeAttenuation: true, depthTest: false }));
    selVertPoints.visible = false; selVertPoints.renderOrder = 21; scene.add(selVertPoints);
    const faceHi = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthTest: false }));
    faceHi.visible = false; faceHi.renderOrder = 19; scene.add(faceHi);
    const edgeLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xf97316, linewidth: 2 }));
    edgeLine.visible = false; edgeLine.renderOrder = 22; scene.add(edgeLine);
    const ghostGroup = new THREE.Group(); scene.add(ghostGroup);
    threeRef.current = { renderer, scene, camera, controls, tc, grid, axes, root, selBox, vertPoints, selVertPoints, faceHi, edgeLine, ghostGroup };
    const pmrem = new THREE.PMREMGenerator(renderer);
    threeRef.current.pmrem = pmrem;
    let composer: EffectComposer | null = null; let bloomPass: UnrealBloomPass | null = null; let bokehPass: BokehPass | null = null;
    try {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.65, 0.5, 0.82);
      composer.addPass(bloomPass);
      bokehPass = new BokehPass(scene, camera, { focus: 10, aperture: 0.012, maxblur: 0.01 });
      (bokehPass as any).enabled = false;
      composer.addPass(bokehPass);
      composer.addPass(new OutputPass());
      threeRef.current.composer = composer; threeRef.current.bloomPass = bloomPass; threeRef.current.bokehPass = bokehPass;
    } catch (e) { console.warn('BlendForge post-processing unavailable', e); composer = null; }
    const renderFrame = () => {
      const w = latest.current.project.world as any;
      const useBloom = !!(composer && w.bloomEnabled);
      const useDof = !!(composer && w.dofEnabled);
      if (bloomPass) { bloomPass.enabled = useBloom; bloomPass.strength = w.bloomStrength ?? 0.65; bloomPass.threshold = w.bloomThreshold ?? 0.82; }
      if (bokehPass) {
        bokehPass.enabled = useDof;
        const uni = (bokehPass as any).uniforms;
        if (uni) {
          uni['focus'].value = w.dofFocusDist > 0 ? w.dofFocusDist : camera.position.distanceTo(controls.target);
          uni['aperture'].value = w.dofAperture ?? 0.012;
          uni['maxblur'].value = 0.012;
        }
      }
      if (composer && (useBloom || useDof)) composer.render();
      else renderer.render(scene, camera);
    };
    threeRef.current.renderFrame = renderFrame;
    const resize = () => {
      const w = host.clientWidth || 2, h = host.clientHeight || 2;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
      try { composer?.setSize(w, h); } catch {}
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(host);
    let raf = 0; let last = performance.now(); let frames = 0; let statLast = performance.now(); let lowFrames = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      raf = requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta()); const t = clock.elapsedTime;
      const P = latest.current;
      if (!P.pilotCameraId) controls.update();
      // adaptive quality
      frames++;
      const now = performance.now();
      if (now - statLast > 1000) {
        const fps = Math.round(frames * 1000 / (now - statLast));
        statsCb.current(fps, renderer.info.render.triangles || 0);
        if (P.settings.adaptiveQuality && P.settings.quality === 'auto') {
          const cur = renderer.getPixelRatio();
          if (fps < 26 && cur > 1) { const nr = Math.max(1, cur - 0.25); renderer.setPixelRatio(nr); try { composer?.setPixelRatio(nr); } catch {} lowFrames = 0; }
          else if (fps > 55 && cur < Math.min(window.devicePixelRatio, 2)) { const nr = Math.min(Math.min(window.devicePixelRatio, 2), cur + 0.25); renderer.setPixelRatio(nr); try { composer?.setPixelRatio(nr); } catch {} }
        }
        frames = 0; statLast = now;
      }
      stepSimulation(dt, t);
      stepParticles(dt, t);
      stepWaterClouds(t);
      stepGhosts();
      if (P.pilotCameraId) {
        const camObj = objMap.current.get(P.pilotCameraId);
        if (camObj) {
          camObj.getWorldPosition(camera.position);
          const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camObj.getWorldQuaternion(new THREE.Quaternion()));
          camera.lookAt(camera.position.clone().add(fwd));
        }
      }
      renderFrame();
    };
    animate();
    // pointer handling
    const dom = renderer.domElement;
    let downInfo: any = null; let drag: any = null;
    const setRay = (e: PointerEvent) => {
      const r = dom.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, camera); return ray;
    };
    const pickMesh = (e: PointerEvent): { id: string; point: THREE.Vector3; faceIndex: number; uv?: THREE.Vector2; obj: THREE.Object3D } | null => {
      const ray = setRay(e);
      const meshes: THREE.Object3D[] = [];
      objMap.current.forEach((o, id) => { const st = (o as any).__bf; if (st && st.kind === 'mesh' && st.geometry) meshes.push(o); });
      const hits = ray.intersectObjects(meshes, false);
      for (const h of hits) {
        const id = (h.object as any).__bfId as string;
        return { id, point: h.point.clone(), faceIndex: h.faceIndex ?? -1, uv: (h as any).uv as THREE.Vector2 | undefined, obj: h.object };
      }
      // Fallback: bone/light/camera/emitter visuals are groups of helper meshes — walk up to their owner.
      const T2 = threeRef.current;
      if (T2?.root) {
        const allHits = ray.intersectObject(T2.root, true);
        for (const h of allHits) {
          let n: THREE.Object3D | null = h.object;
          while (n && !(n as any).__bfId) n = n.parent;
          if (n) {
            const id = (n as any).__bfId as string;
            const owner = objMap.current.get(id) as THREE.Mesh | undefined;
            const st: any = (n as any).__bf;
            const targetObj = owner && st?.kind === 'mesh' ? owner : n;
            return { id, point: h.point.clone(), faceIndex: h.faceIndex ?? -1, uv: (h as any).uv as THREE.Vector2 | undefined, obj: targetObj as THREE.Object3D };
          }
        }
      }
      return null;
    };
    const localPoint = (obj: THREE.Object3D, world: THREE.Vector3) => obj.worldToLocal(world.clone());
    const displayMeshFor = (o: BFObject) => o.mesh!;
    const rebuildGeom = (obj3d: THREE.Object3D, mesh: MeshData, o: BFObject, smooth?: boolean) => {
      const meshObj = obj3d as THREE.Mesh;
      const old = meshObj.geometry;
      meshObj.geometry = buildDisplayGeometry(mesh, { smooth: smooth ?? o.smoothShading, useVertexColors: o.useVertexColors, skin: buildSkinCtx(o), skinWeights: o.skin?.weights });
      if (old) old.dispose();
      const map: number[] = []; mesh.faces.forEach((f, fi) => { for (let i = 1; i + 1 < f.length; i++) map.push(fi); });
      triToFace.current.set((obj3d as any).__bfId, map);
    };
    const buildSkinCtx = (o: BFObject): any | undefined => {
      if (!o.skin || !o.mesh) return undefined;
      const boneWorld = new Map<string, THREE.Matrix4>();
      const obj3 = objMap.current.get(o.id);
      for (const boneId of Object.keys(o.skin.weights)) { const b = objMap.current.get(boneId); if (b) boneWorld.set(boneId, b.matrixWorld.clone()); }
      const bindArr = o.skin.bindInverse[OBJECT_BIND_KEY];
      if (!bindArr || !obj3) return undefined;
      const bindObjectWorld = bindArr;
      const objectWorldInverse = obj3.matrixWorld.clone().invert();
      const bindBoneWorld: Record<string, number[]> = {};
      for (const [k, v] of Object.entries(o.skin.bindInverse)) if (k !== OBJECT_BIND_KEY) bindBoneWorld[k] = v;
      return { boneWorld, bindBoneWorld, bindObjectWorld, objectWorldInverse };
    };
    const getPaintStore = (o: BFObject) => {
      const existing = paintStore.current.get(o.id);
      if (existing) return existing;
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
      const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 512, 512);
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
      const entry = { canvas, ctx, texture }; paintStore.current.set(o.id, entry);
      if (o.material.textureDataUrl && o.material.textureKind === 'custom') {
        const img = new Image(); img.onload = () => { ctx.drawImage(img, 0, 0, 512, 512); texture.needsUpdate = true; }; img.src = o.material.textureDataUrl;
      }
      return entry;
    };
    const onDown = (e: PointerEvent) => {
      const P = latest.current;
      downInfo = { x: e.clientX, y: e.clientY, time: performance.now(), id: e.pointerId };
      if ((tc as any).axis) { drag = null; return; }
      const editModes = ['vertex', 'edge', 'face', 'sculpt', 'paint', 'weight'];
      // object mode: let TransformControls / orbit handle; picking on up (tap)
      if (P.mode === 'object') return;
      if (!editModes.includes(P.mode)) return;
      const sel = P.project.objects.find(o => o.id === P.selectedId);
      if (!sel || sel.kind !== 'mesh' || !sel.mesh) return;
      const hit = pickMesh(e);
      if (!hit || hit.id !== sel.id) return;
      const obj3 = hit.obj; const lp = localPoint(obj3, hit.point);
      controls.enabled = false;
      try { dom.setPointerCapture(e.pointerId); } catch {}
      if (P.mode === 'vertex' && (P.settings as any).selectTool === 'box' && !(e as any).__bfBoxDone) {
        const rect = document.createElement('div');
        rect.style.cssText = 'position:fixed;border:1.5px solid #f97316;background:rgba(249,115,22,.12);z-index:999;pointer-events:none;border-radius:4px';
        document.body.appendChild(rect);
        const startX = e.clientX, startY = e.clientY;
        const move = (ev: PointerEvent) => { rect.style.left = Math.min(startX, ev.clientX) + 'px'; rect.style.top = Math.min(startY, ev.clientY) + 'px'; rect.style.width = Math.abs(ev.clientX - startX) + 'px'; rect.style.height = Math.abs(ev.clientY - startY) + 'px'; };
        const up = (ev: PointerEvent) => {
          document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); rect.remove();
          const obj3 = objMap.current.get(sel.id)!;
          if (obj3) {
            const picked: number[] = [];
            const bounds = dom.getBoundingClientRect();
            sel.mesh!.vertices.forEach((v, i) => {
              const w = obj3.localToWorld(new THREE.Vector3(v[0], v[1], v[2])).project(camera);
              const sx = bounds.left + (w.x * 0.5 + 0.5) * bounds.width, sy = bounds.top + (-w.y * 0.5 + 0.5) * bounds.height;
              if (sx >= Math.min(startX, ev.clientX) && sx <= Math.max(startX, ev.clientX) && sy >= Math.min(startY, ev.clientY) && sy <= Math.max(startY, ev.clientY) && w.z >= -1 && w.z <= 1) picked.push(i);
            });
            if (picked.length) P.onEditSelection({ vertices: picked, face: null, edge: null });
          }
        };
        document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
        drag = { type: 'boxSelect', moved: false };
        return;
      }
      if (P.mode === 'vertex') {
        // nearest vertex
        let best = -1, bd = Infinity;
        sel.mesh!.vertices.forEach((v, i) => { const d = Math.hypot(v[0] - lp.x, v[1] - lp.y, v[2] - lp.z); if (d < bd) { bd = d; best = i; } });
        const selVerts = P.editSelection.vertices.includes(best) ? P.editSelection.vertices : [best];
        P.onEditSelection({ ...P.editSelection, vertices: selVerts, face: null, edge: null });
        const nrm = camera.getWorldDirection(new THREE.Vector3());
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(nrm, hit.point);
        drag = { type: 'vertex', id: sel.id, obj3, plane, startLocalVerts: sel.mesh!.vertices.map(v => [...v] as Vec3), indices: selVerts, lastPoint: hit.point.clone(), startPoint: hit.point.clone(), moved: false };
      } else if (P.mode === 'face') {
        const t2f = triToFace.current.get(sel.id) ?? [];
        const fi = t2f[hit.faceIndex] ?? -1;
        if (fi >= 0) { P.onEditSelection({ vertices: [], face: fi, edge: null }); drag = { type: 'faceTap', moved: false }; }
      } else if (P.mode === 'edge') {
        let best = '', bd = Infinity;
        const seen = new Set<string>();
        sel.mesh!.faces.forEach(f => f.forEach((a, i) => { const b = f[(i + 1) % f.length]; const k = a < b ? `${a}_${b}` : `${b}_${a}`; if (seen.has(k)) return; seen.add(k); const va = sel.mesh!.vertices[a], vb = sel.mesh!.vertices[b]; const seg = new THREE.Vector3(vb[0] - va[0], vb[1] - va[1], vb[2] - va[2]); const tt = seg.lengthSq() ? THREE.MathUtils.clamp(new THREE.Vector3(lp.x - va[0], lp.y - va[1], lp.z - va[2]).dot(seg) / seg.lengthSq(), 0, 1) : 0; const px = va[0] + seg.x * tt, py = va[1] + seg.y * tt, pz = va[2] + seg.z * tt; const d = Math.hypot(lp.x - px, lp.y - py, lp.z - pz); if (d < bd) { bd = d; best = k; } }));
        P.onEditSelection({ vertices: [], face: null, edge: best });
        drag = { type: 'edgeTap', moved: false };
      } else if (P.mode === 'sculpt') {
        const base = cloneMesh(sel.mesh!);
        const normals = vertexNormals(base);
        const worldVerts = base.vertices.map(v => obj3.localToWorld(new THREE.Vector3(...v)));
        const radius = P.settings.brushRadius;
        const affected: number[] = [];
        base.vertices.forEach((v, i) => { const d = worldVerts[i].distanceTo(hit.point); if (d <= radius) affected.push(i); });
        const mask = (sel.mask ? [...sel.mask] : base.vertices.map(() => 0));
        while (mask.length < base.vertices.length) mask.push(0);
        const nrm = camera.getWorldDirection(new THREE.Vector3());
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(nrm, hit.point);
        drag = { type: 'sculpt', id: sel.id, obj3, base, normals, affected, worldVertsStart: worldVerts, mask, plane, lastHit: hit.point.clone(), moved: false, lastLocal: lp.clone(), objStartWorld: obj3.matrixWorld.clone() };
        applySculpt(hit, e, true);
      } else if (P.mode === 'paint') {
        const store = getPaintStore(sel);
        drag = { type: 'paint', id: sel.id, store, lastUV: hit.uv ? hit.uv.clone() : null, moved: false };
        if (hit.uv) paintAt(store, hit.uv, hit.uv);
      } else if (P.mode === 'weight') {
        if (!P.activeBoneId || !sel.skin) { drag = null; controls.enabled = true; return; }
        const weights = sel.skin.weights[P.activeBoneId] ? [...sel.skin.weights[P.activeBoneId]] : sel.mesh!.vertices.map(() => 0);
        while (weights.length < sel.mesh!.vertices.length) weights.push(0);
        drag = { type: 'weight', id: sel.id, boneId: P.activeBoneId, weights, radius: P.settings.brushRadius, moved: false };
        applyWeight(hit);
      }
    };
    const paintAt = (store: any, a: THREE.Vector2, b: THREE.Vector2) => {
      const P = latest.current;
      const ctx = store.ctx; const S = store.canvas.width;
      ctx.globalAlpha = P.paintOpacity; ctx.strokeStyle = P.paintColor; ctx.fillStyle = P.paintColor;
      ctx.lineWidth = Math.max(2, P.paintSize * S); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(a.x * S, (1 - a.y) * S); ctx.lineTo(b.x * S, (1 - b.y) * S); ctx.stroke();
      ctx.globalAlpha = 1;
      store.texture.needsUpdate = true;
    };
    const applyWeight = (hit: any) => {
      const P = latest.current; if (!drag || drag.type !== 'weight') return;
      const sel = P.project.objects.find(o => o.id === drag.id)!;
      const obj3 = objMap.current.get(drag.id)!;
      sel.mesh!.vertices.forEach((v, i) => {
        const w = obj3.localToWorld(new THREE.Vector3(...v));
        const d = w.distanceTo(hit.point);
        if (d > drag.radius) return;
        const fall = 0.5 + 0.5 * Math.cos(Math.PI * (d / drag.radius));
        drag.weights[i] = THREE.MathUtils.clamp(drag.weights[i] + (P.weightValue - drag.weights[i]) * fall * Math.min(1, P.settings.brushStrength * 2), 0, 1);
      });
      drag.moved = true;
    };
    const sculptAt = (hitPointWorld: THREE.Vector3, pressure: number) => {
      const P = latest.current; if (!drag || drag.type !== 'sculpt') return;
      const tool = P.sculptTool; const strength = P.settings.brushStrength * (pressure > 0 ? 0.35 + pressure : 1);
      const obj3 = drag.obj3 as THREE.Object3D;
      const localHit = obj3.worldToLocal(hitPointWorld.clone());
      const radiusWorld = P.settings.brushRadius;
      const scaleAvg = Math.max(0.05, obj3.getWorldScale(new THREE.Vector3()).x);
      const applyAt = (centerLocal: THREE.Vector3, mirror: boolean) => {
        const centerWorld = obj3.localToWorld(centerLocal.clone());
        for (const i of drag.affected) {
          const v0 = drag.base.vertices[i];
          // current world pos of vertex (from working base)
          const cw = obj3.localToWorld(new THREE.Vector3(...v0));
          const d = cw.distanceTo(centerWorld);
          if (d > radiusWorld) continue;
          const fall = 0.5 + 0.5 * Math.cos(Math.PI * (d / radiusWorld));
          const maskF = 1 - (drag.mask[i] ?? 0) * (tool === 'mask' ? 0 : 0.9);
          const n = drag.normals[i].clone();
          const v = new THREE.Vector3(...v0);
          const amt = strength * fall * maskF;
          switch (tool) {
            case 'draw': case 'clay': v.addScaledVector(n, amt * 0.045); break;
            case 'crease': v.addScaledVector(n, -amt * 0.045); break;
            case 'inflate': v.addScaledVector(n, amt * 0.09); break;
            case 'smooth': {
              const ns = neighborsOf(drag.base, i);
              if (ns.length) { const avg = ns.reduce((s: THREE.Vector3, ni: number) => s.add(new THREE.Vector3(...drag.base.vertices[ni])), new THREE.Vector3()).multiplyScalar(1 / ns.length); v.lerp(avg, Math.min(0.9, amt * 1.4)); }
              break;
            }
            case 'flatten': {
              const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, centerLocal);
              const dist = pl.distanceToPoint(v); v.addScaledVector(n, -dist * Math.min(1, amt * 2.2)); break;
            }
            case 'pinch': v.lerp(centerLocal, Math.min(0.85, amt * 0.9)); break;
            case 'grab': {
              const deltaL = centerLocal.clone().sub(drag.lastLocal);
              v.addScaledVector(deltaL, fall * maskF); break;
            }
            case 'trim': {
              const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, centerLocal);
              const dist = pl.distanceToPoint(v); if (dist > 0) v.addScaledVector(n, -dist * Math.min(1, amt * 2.5)); break;
            }
            case 'mask': drag.mask[i] = THREE.MathUtils.clamp((drag.mask[i] ?? 0) + amt * 0.35, 0, 1); break;
            default: v.addScaledVector(n, amt * 0.045);
          }
          if (mirror) { /* mirrored verts handled by symmetric center pass */ }
          drag.base.vertices[i] = [v.x, v.y, v.z];
        }
      };
      const centers: THREE.Vector3[] = [localHit.clone()];
      const axesOn = [P.settings.sculptSymmetryX, P.settings.sculptSymmetryY, P.settings.sculptSymmetryZ];
      for (let mask = 1; mask < 8; mask++) {
        if (!axesOn.some((on, ai) => on && (mask & (1 << ai)))) continue;
        if (axesOn.some((on, ai) => !on && (mask & (1 << ai)))) continue;
        const m = localHit.clone();
        if (mask & 1) m.x = -m.x; if (mask & 2) m.y = -m.y; if (mask & 4) m.z = -m.z;
        centers.push(m);
      }
      centers.forEach((c, ci) => applyAt(c, ci > 0));
      if (tool !== 'grab') drag.lastLocal = localHit; else drag.lastLocal = localHit;
      drag.moved = true;
      rebuildGeom(obj3, drag.base, P.project.objects.find(o => o.id === drag.id)!, true);
      void scaleAvg;
    };
    const neighborsCache = new WeakMap<MeshData, { faces: MeshData['faces']; all: number[][] }>();
    const neighborsOf = (mesh: MeshData, idx: number): number[] => {
      let cached = neighborsCache.get(mesh);
      // Topology, rather than counts, defines adjacency. A new face array must
      // invalidate the cache even when the vertex/face counts are unchanged.
      if (!cached || cached.faces !== mesh.faces) {
        const sets = mesh.vertices.map(() => new Set<number>());
        mesh.faces.forEach(f => f.forEach((a, i) => { const b = f[(i + 1) % f.length]; if (!sets[a] || !sets[b]) return; sets[a].add(b); sets[b].add(a); }));
        cached = { faces: mesh.faces, all: sets.map(s => [...s]) }; neighborsCache.set(mesh, cached);
      }
      return cached.all[idx] ?? [];
    };
    const applySculpt = (hit: any, e: PointerEvent, _first = false) => { sculptAt(hit.point, (e as any).pressure ?? 0); };
    const onMove = (e: PointerEvent) => {
      const P = latest.current;
      if (!drag) return;
      if (drag.type === 'vertex') {
        const ray = setRay(e); const pt = new THREE.Vector3();
        if (!ray.ray.intersectPlane(drag.plane, pt)) return;
        const deltaWorld = pt.clone().sub(drag.startPoint);
        const obj3 = drag.obj3 as THREE.Object3D;
        // Vertex coordinates are in the object's local mesh space. Transform
        // the world delta through the parent (not through the object's own
        // rotation/scale), otherwise rotated or scaled objects drag incorrectly.
        const parent = obj3.parent;
        if (parent) parent.updateWorldMatrix(true, false);
        const parentInverse = (parent?.matrixWorld ?? new THREE.Matrix4()).clone().invert();
        const deltaLocal = deltaWorld.clone().applyMatrix4(parentInverse).sub(new THREE.Vector3().setFromMatrixPosition(parentInverse));
        const snap = P.settings.snapEnabled ? P.settings.snapStep : 0;
        const snapped: Vec3 = [snap ? Math.round(deltaLocal.x / snap) * snap : deltaLocal.x, snap ? Math.round(deltaLocal.y / snap) * snap : deltaLocal.y, snap ? Math.round(deltaLocal.z / snap) * snap : deltaLocal.z];
        const mesh = cloneMesh({ vertices: drag.startLocalVerts, faces: (P.project.objects.find(o => o.id === drag.id)!.mesh!.faces), faceUVs: P.project.objects.find(o => o.id === drag.id)!.mesh!.faceUVs, colors: P.project.objects.find(o => o.id === drag.id)!.mesh!.colors });
        for (const i of drag.indices) { const s = drag.startLocalVerts[i]; mesh.vertices[i] = [s[0] + snapped[0], s[1] + snapped[1], s[2] + snapped[2]]; }
        if (P.settings.proportionalEditing && drag.indices.length) {
          const center = drag.indices.reduce((acc: Vec3, i: number) => [acc[0] + drag.startLocalVerts[i][0], acc[1] + drag.startLocalVerts[i][1], acc[2] + drag.startLocalVerts[i][2]], [0, 0, 0] as Vec3).map(x => x / drag.indices.length) as Vec3;
          const radius = Math.max(0.05, P.settings.proportionalRadius || 1.2);
          const selSet = new Set<number>(drag.indices);
          mesh.vertices.forEach((v, vi) => {
            if (selSet.has(vi)) return;
            const sv = drag.startLocalVerts[vi];
            const d = Math.hypot(sv[0] - center[0], sv[1] - center[1], sv[2] - center[2]);
            if (d >= radius) return;
            const fall = 0.5 + 0.5 * Math.cos(Math.PI * (d / radius));
            mesh.vertices[vi] = [sv[0] + snapped[0] * fall, sv[1] + snapped[1] * fall, sv[2] + snapped[2] * fall];
          });
        }
        drag.previewMesh = mesh; drag.moved = true;
        rebuildGeom(obj3, mesh, P.project.objects.find(o => o.id === drag.id)!);
      } else if (drag.type === 'sculpt') {
        const hit = pickMesh(e); if (hit && hit.id === drag.id) sculptAt(hit.point, (e as any).pressure ?? 0);
      } else if (drag.type === 'paint') {
        const hit = pickMesh(e);
        if (hit && hit.id === drag.id && hit.uv) { if (drag.lastUV) paintAt(drag.store, drag.lastUV, hit.uv); drag.lastUV = hit.uv.clone(); drag.moved = true; }
      } else if (drag.type === 'weight') {
        const hit = pickMesh(e); if (hit && hit.id === drag.id) applyWeight(hit);
      }
    };
    const onUp = (e: PointerEvent) => {
      const P = latest.current;
      const wasDrag = drag;
      if (wasDrag) {
        if (wasDrag.type === 'vertex' && wasDrag.moved && wasDrag.previewMesh) P.onMeshCommit(wasDrag.id, wasDrag.previewMesh);
        else if (wasDrag.type === 'vertex' && !wasDrag.moved) { /* tap selected only */ }
        else if (wasDrag.type === 'sculpt' && wasDrag.moved) P.onMeshCommit(wasDrag.id, wasDrag.base, wasDrag.mask);
        else if (wasDrag.type === 'paint' && wasDrag.moved) P.onPaintTexture(wasDrag.id, wasDrag.store.canvas.toDataURL('image/png'));
        else if (wasDrag.type === 'weight' && wasDrag.moved) P.onWeightCommit(wasDrag.id, wasDrag.boneId, wasDrag.weights);
        drag = null; controls.enabled = true;
      }
      // tap select in object mode
      if (P.mode === 'object' && downInfo && downInfo.id === e.pointerId) {
        const moved = Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y);
        if (moved < 9 && performance.now() - downInfo.time < 700 && !(tc as any).axis) {
          const hit = pickMesh(e);
          if (hit) {
            // walk beginner: if hit a child visual (bone tube) maps via userData on root group; mesh hits carry id
            P.onSelect(hit.id);
          } else P.onSelect(null);
        }
      }
      downInfo = null;
    };
    dom.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    (tc as any).addEventListener('mouseUp', () => {
      const P = latest.current; const o = (tc as any).object as THREE.Object3D | undefined;
      if (!o) return; const id = (o as any).__bfId; if (!id) return;
      P.onTransform(id, { position: [o.position.x, o.position.y, o.position.z], rotation: [R2D(o.rotation.x), R2D(o.rotation.y), R2D(o.rotation.z)], scale: [o.scale.x, o.scale.y, o.scale.z] });
    });
    (tc as any).addEventListener('dragging-changed', (ev: any) => { controls.enabled = !ev.value; });
    threeRef.current.__handlers = { rebuildGeom, buildSkinCtx, getPaintStore };
    return () => {
      cancelAnimationFrame(raf); ro.disconnect();
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp);
      tc.dispose(); controls.dispose(); renderer.dispose();
      if (dom.parentElement === host) host.removeChild(dom);
      objMap.current.clear(); geoSig.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stepGhosts() {
    const T = threeRef.current; if (!T) return;
    const P = latest.current; const now = performance.now();
    for (let i = ghostsRef.current.length - 1; i >= 0; i--) {
      const g = ghostsRef.current[i]; const age = (now - g.born) / 900;
      (g.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.4 * (1 - age));
      if (age >= 1) { T.ghostGroup.remove(g.mesh); (g.mesh.geometry as any)?.dispose?.(); ghostsRef.current.splice(i, 1); }
    }
    if (P.timelinePlaying && P.trails && now - ((stepGhosts as any)._last ?? 0) > 140) {
      (stepGhosts as any)._last = now;
      const animated = new Set(P.project.keyframes.map(k => k.objectId));
      animated.forEach(id => {
        const o = objMap.current.get(id); const st: any = (o as any)?.__bf;
        if (!o || st?.kind !== 'mesh') return;
        const src = o as THREE.Mesh;
        const m = new THREE.Mesh(src.geometry, new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.35, depthWrite: false }));
        m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale); m.renderOrder = 5;
        T.ghostGroup.add(m); ghostsRef.current.push({ mesh: m, born: now });
        if (ghostsRef.current.length > 40) { const old = ghostsRef.current.shift()!; T.ghostGroup.remove(old.mesh); }
      });
    }
  }
  function stepWaterClouds(t: number) {
    const P = latest.current; if (P.settings.reduceMotion) return;
    objMap.current.forEach((o, id) => {
      const st: any = (o as any).__bf; if (!st) return;
      if (st.isWater) {
        if ((o as any).__baseY !== undefined) o.position.y = (o as any).__baseY + Math.sin(t * 0.8 + id.length) * 0.02;
        const meshObj = o as THREE.Mesh;
        const posAttr = (meshObj as any).geometry?.getAttribute?.('position') as THREE.BufferAttribute | undefined;
        if (posAttr && posAttr.count > 8) {
          for (let i = 0; i < posAttr.count; i++) {
            const x = posAttr.getX(i), z = posAttr.getZ(i);
            posAttr.setY(i, Math.sin(x * 0.55 + t * 1.4) * 0.05 + Math.cos(z * 0.45 + t * 0.9) * 0.04);
          }
          posAttr.needsUpdate = true;
          try { (meshObj as any).geometry.computeVertexNormals(); } catch {}
        }
      }
      if (st.drift) { o.position.x += 0.0035; if (o.position.x > 28) o.position.x = -28; }
    });
  }
  function stepParticles(dt: number, t: number) {
    const P = latest.current;
    particlesRef.current.forEach((rec, id) => {
      const o = objMap.current.get(id); const st: any = (o as any)?.__bf;
      if (!o || !st?.emitter?.enabled) { if (rec.points) rec.points.visible = false; return; }
      rec.points.visible = true;
      const pos = rec.geo.getAttribute('position') as THREE.BufferAttribute;
      const type = st.emitter.type as string;
      for (let i = 0; i < rec.vel.length; i++) {
        rec.life[i] -= dt;
        let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const v = rec.vel[i];
        if (rec.life[i] <= 0 || y < -0.2 || y > 5) {
          x = (Math.random() - 0.5) * 0.5; y = 0; z = (Math.random() - 0.5) * 0.5;
          if (type === 'smoke') { v.set((Math.random() - 0.5) * 0.15, 0.55 + Math.random() * 0.5, (Math.random() - 0.5) * 0.15); }
          else if (type === 'fire') { v.set((Math.random() - 0.5) * 0.5, 1.1 + Math.random() * 1.1, (Math.random() - 0.5) * 0.5); }
          else if (type === 'water') { v.set((Math.random() - 0.5) * 1.6, 2.6 + Math.random() * 1.2, (Math.random() - 0.5) * 1.6); y = 0.05; }
          else if (type === 'snow') { v.set((Math.random() - 0.5) * 0.4, -0.45 - Math.random() * 0.4, (Math.random() - 0.5) * 0.4); y = 3.4; }
          else if (type === 'bubbles') { v.set((Math.random() - 0.5) * 0.25, 0.7 + Math.random() * 0.5, (Math.random() - 0.5) * 0.25); y = 0.05; }
          else { const a = Math.random() * Math.PI * 2; v.set(Math.cos(a) * (0.8 + Math.random()), 1.4 + Math.random() * 1.6, Math.sin(a) * (0.8 + Math.random())); }
          rec.life[i] = 1.2 + Math.random() * 2.2;
        }
        if (type === 'water' || type === 'sparks') v.y -= 4.5 * dt;
        if (type === 'fire') { v.x += Math.sin(t * 13 + i) * dt * 1.6; v.z += Math.cos(t * 11 + i * 1.7) * dt * 1.6; }
        if (type === 'snow') { v.x += Math.sin(t * 2 + i) * dt * 0.25; }
        if (type === 'bubbles') { v.x += Math.sin(t * 4 + i * 2.1) * dt * 0.35; }
        if (type === 'smoke') v.x += P.project.world.wind * dt * 0.35;
        x += v.x * dt; y += v.y * dt; z += v.z * dt;
        if ((type === 'water' || type === 'bubbles' || type === 'sparks') && y < 0.02) { y = 0.02; if (type !== 'sparks') { v.y = Math.abs(v.y) * 0.25; } }
        pos.setXYZ(i, x, y, z);
      }
      pos.needsUpdate = true;
    });
  }
  function ensureParticles(o: BFObject, parent: THREE.Object3D) {
    if (!o.emitter) return;
    const existing = particlesRef.current.get(o.id);
    const N = Math.max(30, Math.min(320, Math.round(o.emitter.rate * 16)));
    if (existing && (existing.points as any).__count === N && (existing as any).__type === o.emitter.type) return;
    if (existing) { parent.remove(existing.points); existing.geo.dispose(); }
    const geo = new THREE.BufferGeometry();
    const arr = new Float32Array(N * 3); const vel: THREE.Vector3[] = []; const life: number[] = [];
    for (let i = 0; i < N; i++) { arr[i * 3] = (Math.random() - 0.5) * 0.5; arr[i * 3 + 1] = Math.random() * 2.5; arr[i * 3 + 2] = (Math.random() - 0.5) * 0.5; vel.push(new THREE.Vector3()); life.push(Math.random() * 2); }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const additive = o.emitter.type === 'fire' || o.emitter.type === 'sparks';
    const mat = new THREE.PointsMaterial({ color: new THREE.Color(o.emitter.color), size: o.emitter.size, transparent: true, opacity: o.emitter.type === 'smoke' ? 0.4 : 0.9, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true });
    const points = new THREE.Points(geo, mat); (points as any).__count = N; points.name = 'particles_' + o.id;
    parent.add(points);
    const rec: any = { points, vel, life, geo }; particlesRef.current.set(o.id, rec); rec.__type = o.emitter.type;
  }
  function initCloth(o: BFObject) {
    if (!o.mesh || !o.cloth) return;
    const verts = o.mesh.vertices;
    // infer columns: count verts with same y as first row (max y)
    const maxY = Math.max(...verts.map(v => v[1]));
    const topCount = verts.filter(v => Math.abs(v[1] - maxY) < 1e-6).length;
    const cols = topCount > 1 ? topCount : Math.round(Math.sqrt(verts.length));
    const edges = new Map<string, [number, number]>();
    o.mesh.faces.forEach(f => f.forEach((a, i) => { const b = f[(i + 1) % f.length]; const k = a < b ? `${a}_${b}` : `${b}_${a}`; edges.set(k, [a, b]); }));
    clothRef.current.set(o.id, {
      pos: verts.map(v => new THREE.Vector3(...v)), prev: verts.map(v => new THREE.Vector3(...v)),
      edges: [...edges.values()], pinned: new Set(verts.map((v, i) => Math.abs(v[1] - maxY) < 1e-6 ? i : -1).filter(i => i >= 0)),
      initial: verts.map(v => new THREE.Vector3(...v)), cols,
    });
  }
  function stepSimulation(dt: number, t: number) {
    const P = latest.current; const T = threeRef.current; if (!T) return;
    // cloth
    clothRef.current.forEach((sim, id) => {
      const o = P.project.objects.find(x => x.id === id); if (!o?.mesh) return;
      if (P.physicsPlaying) {
        const grav = P.project.world.gravity; const wind = P.project.world.wind;
        for (let i = 0; i < sim.pos.length; i++) {
          if (sim.pinned.has(i)) continue;
          const cur = sim.pos[i], prev = sim.prev[i];
          const vel = cur.clone().sub(prev).multiplyScalar(0.985);
          prev.copy(cur);
          cur.add(vel); cur.x += wind * 0.02 * dt * 8 + Math.sin(t * 2 + i * 0.4) * dt * 0.12;
          cur.y += grav * dt * dt * 1.6;
          cur.z += Math.sin(t * 2.4 + i * 0.3) * dt * 0.1;
          if (cur.y < 0.03) cur.y = 0.03;
        }
        for (let iter = 0; iter < 3; iter++) {
          for (const [a, b] of sim.edges) {
            const pa = sim.pos[a], pb = sim.pos[b];
            const delta = pb.clone().sub(pa); const dist = delta.length() || 1e-6;
            const initD = sim.initial[a].distanceTo(sim.initial[b]) || dist;
            const diff = (dist - initD) / dist * 0.5;
            if (!sim.pinned.has(a)) pa.addScaledVector(delta, diff);
            if (!sim.pinned.has(b)) pb.addScaledVector(delta, -diff);
          }
        }
        const meshObj = objMap.current.get(id) as THREE.Mesh | undefined;
        if (meshObj) {
          const simMesh: MeshData = { ...o.mesh, vertices: sim.pos.map(v => [v.x, v.y, v.z] as Vec3) };
          meshObj.geometry.dispose();
          meshObj.geometry = buildDisplayGeometry(simMesh, { smooth: o.smoothShading, useVertexColors: o.useVertexColors });
        }
      }
    });
    if (!P.physicsPlaying) return;
    // rigid bodies
    rigidRef.current.forEach((st, id) => {
      const o3 = objMap.current.get(id); if (!o3) return;
      const o = P.project.objects.find(x => x.id === id); if (!o?.physics) return;
      const grav = P.project.world.gravity * (o.physics.mass > 0 ? 1 : 0);
      st.vel.y += grav * dt;
      st.vel.x += P.project.world.wind * dt * 0.12 / Math.max(0.2, o.physics.mass);
      o3.position.addScaledVector(st.vel, dt);
      const floorY = st.radius;
      if (o3.position.y < floorY) {
        o3.position.y = floorY;
        if (Math.abs(st.vel.y) > 0.6 && st.angVel.lengthSq() === 0) st.angVel.set((Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 2.2);
        st.vel.y = -st.vel.y * o.physics.bounce;
        st.vel.x *= (1 - o.physics.friction * 0.4); st.vel.z *= (1 - o.physics.friction * 0.4);
        if (Math.abs(st.vel.y) < 0.25) st.vel.y = 0;
      }
      if (st.angVel.lengthSq() > 0.001 && o3.position.y <= floorY + 0.02) {
        o3.rotation.x += st.angVel.x * dt; o3.rotation.z += st.angVel.z * dt;
        st.angVel.multiplyScalar(1 - dt * 1.6);
      }
      if (o.physics.softBody) {
        const s = 1 + Math.sin(t * 7 + id.length * 2) * 0.07;
        o3.scale.set(st.baseScale.x * (2 - s) * 0.9 + st.baseScale.x * 0.1, st.baseScale.y * s, st.baseScale.z * (2 - s) * 0.9 + st.baseScale.z * 0.1);
      }
    });
    // simple rigid-rigid collisions (sphere impulse + positional separation)
    const entries = Array.from(rigidRef.current.entries());
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a3 = objMap.current.get(entries[i][0]); const b3 = objMap.current.get(entries[j][0]);
        if (!a3 || !b3) continue;
        const A = entries[i][1], B = entries[j][1];
        const d = b3.position.clone().sub(a3.position);
        const dist = d.length();
        const minD = A.radius + B.radius;
        if (dist > 0.0001 && dist < minD) {
          const n = d.normalize();
          const push = (minD - dist) / 2;
          a3.position.addScaledVector(n, -push); b3.position.addScaledVector(n, push);
          const rel = B.vel.clone().sub(A.vel).dot(n);
          if (rel < 0) {
            const e2 = 0.45;
            A.vel.addScaledVector(n, rel * (1 + e2) * 0.5);
            B.vel.addScaledVector(n, -rel * (1 + e2) * 0.5);
          }
        }
      }
    }
  }
  function snapshotRigids() {
    rigidRef.current.clear();
    const P = latest.current;
    simInitialRef.current.clear();
    P.project.objects.forEach(o => {
      const o3 = objMap.current.get(o.id);
      if (o3) simInitialRef.current.set(o.id, { position: [o3.position.x, o3.position.y, o3.position.z], rotation: [R2D(o3.rotation.x), R2D(o3.rotation.y), R2D(o3.rotation.z)], scale: [o3.scale.x, o3.scale.y, o3.scale.z] });
      if (o.physics?.rigid && o3) {
        o3.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(o3);
        const sphere = box.getBoundingSphere(new THREE.Sphere());
        const localR = sphere.radius / Math.max(0.2, o3.getWorldScale(new THREE.Vector3()).x);
        rigidRef.current.set(o.id, { vel: new THREE.Vector3(...(o.physics.velocity ?? [0, 0, 0])), angVel: new THREE.Vector3(), initial: o3.matrix.clone(), radius: Math.max(0.08, localR * o3.scale.y * 0.75), baseScale: o3.scale.clone() });
      }
    });
    clothRef.current.clear();
    P.project.objects.filter(o => o.cloth && o.mesh).forEach(o => initCloth(o));
  }
  const bakePhysicsLocal = () => {
    const P = latest.current;
    const transforms: Record<string, any> = {};
    rigidRef.current.forEach((_st, id) => {
      const o3 = objMap.current.get(id); if (!o3) return;
      transforms[id] = { position: [o3.position.x, o3.position.y, o3.position.z], rotation: [R2D(o3.rotation.x), R2D(o3.rotation.y), R2D(o3.rotation.z)], scale: [o3.scale.x, o3.scale.y, o3.scale.z] };
    });
    // apply transforms through onTransform (parent-local = same for roots; objects parented keep local positions as-is if no parent movement — physics objects are expected root-level)
    Object.entries(transforms).forEach(([id, t]) => P.onTransform(id, t));
    // cloth bake
    clothRef.current.forEach((sim, id) => {
      const o = P.project.objects.find(x => x.id === id); if (!o?.mesh) return;
      const mesh: MeshData = { ...o.mesh, vertices: sim.pos.map(v => [v.x, v.y, v.z] as Vec3) };
      P.onMeshCommit(id, mesh);
    });
  };
  // subscribe physics play/pause/reset
  const wasPlaying = useRef(false);
  useEffect(() => {
    if (props.physicsPlaying && !wasPlaying.current) snapshotRigids();
    if (!props.physicsPlaying && wasPlaying.current) bakePhysicsLocal();
    wasPlaying.current = props.physicsPlaying;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.physicsPlaying]);
  useEffect(() => {
    if (!props.physicsResetNonce) return;
    rigidRef.current.forEach((st, id) => {
      const o3 = objMap.current.get(id); if (!o3) return;
      const init = simInitialRef.current.get(id);
      if (init) { o3.position.set(...init.position); o3.rotation.set(D2R(init.rotation[0]), D2R(init.rotation[1]), D2R(init.rotation[2])); o3.scale.set(...init.scale); }
      st.vel.set(0, 0, 0); st.angVel.set(0, 0, 0);
      void st;
    });
    clothRef.current.forEach((sim, id) => {
      sim.pos = sim.initial.map(v => v.clone()); sim.prev = sim.initial.map(v => v.clone());
      const o = latest.current.project.objects.find(x => x.id === id); const mo = objMap.current.get(id) as THREE.Mesh | undefined;
      if (o?.mesh && mo) { mo.geometry.dispose(); mo.geometry = buildDisplayGeometry(o.mesh, { smooth: o.smoothShading, useVertexColors: o.useVertexColors }); }
    });
    bakePhysicsLocal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.physicsResetNonce]);

  // ---------- sync scene from state ----------
  useEffect(() => {
    const T = threeRef.current; if (!T) return;
    const P = props; const { scene, root, renderer, camera, controls, tc, grid } = T;
    grid.visible = P.settings.showGrid; (grid as any).scale?.setScalar?.(P.settings.gridSize / 40);
    controls.enablePan = P.settings.twoFingerPan;
    controls.touches = { ONE: P.settings.oneFingerOrbit ? THREE.TOUCH.ROTATE : null, TWO: P.settings.twoFingerPan ? THREE.TOUCH.DOLLY_PAN : THREE.TOUCH.DOLLY_ROTATE } as any;
    (controls as any).zoomToCursor = false;
    tc.setSize(P.settings.gizmoSize);
    // quality pixel ratio (auto handled in loop)
    if (P.settings.quality === 'low') renderer.setPixelRatio(1);
    else if (P.settings.quality === 'medium') renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    else if (P.settings.quality === 'high') renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.5));
    else renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = P.project.world.shadows;
    renderer.toneMapping = P.project.world.toneMapping === 'none' ? THREE.NoToneMapping : P.project.world.toneMapping === 'reinhard' ? THREE.ReinhardToneMapping : P.project.world.toneMapping === 'cineon' ? THREE.CineonToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = P.project.world.exposure;
    // background / env / fog
    const w = P.project.world;
    const chroma = w.chromaKey;
    if (chroma) { scene.background = null; renderer.setClearColor(0x000000, 0); }
    else {
      renderer.setClearColor(0x000000, 1);
      if (w.skyMode === 'gradient' && w.envPreset !== 'none') {
        if (envCache.current.preset !== 'sky_' + w.envPreset || !envCache.current.tex) {
          const pal = skyPalette(w.envPreset);
          envCache.current = { preset: 'sky_' + w.envPreset, tex: gradientEquirectTexture(pal[0], pal[1], pal[2], pal[3]) };
        }
        scene.background = envCache.current.tex;
      } else scene.background = new THREE.Color(w.background);
    }
    if (w.fogEnabled && !chroma) scene.fog = new THREE.FogExp2(new THREE.Color(w.background.length === 7 ? w.background : '#8899aa'), w.fogDensity);
    else scene.fog = null;
    if (w.envPreset === 'none') { scene.environment = null; }
    else if (w.envPreset === 'studio') {
      if (envCache.current.preset !== 'studio') {
        const pmrem = T.pmrem as THREE.PMREMGenerator;
        const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        envCache.current = { preset: 'studio', tex: envTex }; scene.environment = envTex;
      } else scene.environment = envCache.current.tex;
    } else {
      if (envCache.current.preset !== w.envPreset) {
        const pal = skyPalette(w.envPreset);
        const eq = gradientEquirectTexture(pal[0], pal[1], pal[2], pal[3]);
        const pmrem = T.pmrem as THREE.PMREMGenerator;
        const envTex = pmrem.fromEquirectangular(eq).texture;
        envCache.current = { preset: w.envPreset, tex: envTex }; scene.environment = envTex;
      } else scene.environment = envCache.current.tex;
    }
    // clear stale particles
    const liveIds = new Set(P.project.objects.map(o => o.id));
    particlesRef.current.forEach((_r, id) => { if (!liveIds.has(id)) particlesRef.current.delete(id); });
    // two-pass create/update
    const byId = new Map(P.project.objects.map(o => [o.id, o]));
    const createsCycle = (id: string, parentId?: string) => {
      const seen = new Set<string>(); let cur = parentId;
      while (cur) { if (cur === id || seen.has(cur)) return true; seen.add(cur); cur = byId.get(cur)?.parentId; }
      return false;
    };
    const desired = new Set<string>();
    // Pass 1: ensure Object3D exists with right type
    for (const o of P.project.objects) {
      desired.add(o.id);
      let obj3 = objMap.current.get(o.id);
      const wantGroup = o.kind !== 'mesh' && o.kind !== 'image';
      if (obj3 && ((obj3 as any).__bfKind !== o.kind)) { disposeNode(obj3); obj3.removeFromParent(); objMap.current.delete(o.id); obj3 = undefined; }
      if (!obj3) {
        let node: THREE.Object3D;
        if (o.kind === 'mesh' || o.kind === 'image') node = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
        else if (o.kind === 'note') { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: noteSpriteTexture(o.noteText ?? o.name), depthTest: false, transparent: true })); sp.scale.set(1.7, 0.53, 1); node = sp; }
        else node = new THREE.Group();
        (node as any).__bfId = o.id; (node as any).__bfKind = o.kind;
        objMap.current.set(o.id, node);
        obj3 = node;
      }
      (obj3 as any).__bf = o;
      (obj3 as any).__bfId = o.id;
    }
    // remove stale
    objMap.current.forEach((node, id) => { if (!desired.has(id)) { disposeNode(node); node.removeFromParent(); objMap.current.delete(id); geoSig.current.delete(id); particlesRef.current.delete(id); paintStore.current.delete(id); } });
    // Pass 2: hierarchy + transforms
    for (const o of P.project.objects) {
      const obj3 = objMap.current.get(o.id)!;
      const parentObj = o.parentId && objMap.current.has(o.parentId) && !createsCycle(o.id, o.parentId) ? objMap.current.get(o.parentId)! : root;
      if (obj3.parent !== parentObj) parentObj.add(obj3);
      if (o.kind !== 'note') {
        obj3.position.set(...o.position);
        obj3.rotation.set(D2R(o.rotation[0]), D2R(o.rotation[1]), D2R(o.rotation[2]));
        obj3.scale.set(...o.scale);
      } else {
        obj3.position.set(o.position[0], o.position[1] + 0.65, o.position[2]);
      }
      obj3.visible = o.visible;
      (obj3 as any).__baseY = o.position[1];
    }
    root.updateMatrixWorld(true);
    // Pass 3: contents (geometry/materials/lights/bones visuals)
    const isEditForSelected = (id: string) => id === P.selectedId && ['vertex', 'edge', 'face', 'sculpt', 'paint', 'weight'].includes(P.mode);
    for (const o of P.project.objects) {
      const obj3 = objMap.current.get(o.id)!;
      if (o.kind === 'mesh' && o.mesh) {
        const forEdit = isEditForSelected(o.id);
        const effMods = forEdit ? undefined : o.modifiers;
        const disp = effMods ? applyModifiersForDisplay(o.mesh, effMods) : o.mesh;
        const sig = meshSig(o, effMods, forEdit);
        const skinKey = o.skin ? Object.values(o.skin.weights).reduce((a, w) => a + w.reduce((x, y) => x + y, 0), 0).toFixed(3) : '';
        const fullSig = sig + '|' + skinKey + '|' + (o.physics?.softBody ? 'soft' : '');
        const meshNode = obj3 as THREE.Mesh;
        let needRebuild = geoSig.current.get(o.id) !== fullSig || !!o.skin;
        // cloth simulated geometry: don't rebuild from state while sim active & playing(reset handled elsewhere)
        if (o.cloth && clothRef.current.has(o.id) && P.physicsPlaying) needRebuild = false;
        if (needRebuild) {
          const buildSkin = () => {
            if (!o.skin) return undefined;
            const boneWorld = new Map<string, THREE.Matrix4>();
            for (const boneId of Object.keys(o.skin.weights)) { const b = objMap.current.get(boneId); if (b) boneWorld.set(boneId, b.matrixWorld.clone()); }
            const bindArr = o.skin.bindInverse[OBJECT_BIND_KEY]; if (!bindArr) return undefined;
            const bindBoneWorld: Record<string, number[]> = {};
            for (const [k, v] of Object.entries(o.skin.bindInverse)) if (k !== OBJECT_BIND_KEY) bindBoneWorld[k] = v;
            return { boneWorld, bindBoneWorld, bindObjectWorld: bindArr, objectWorldInverse: obj3.matrixWorld.clone().invert() };
          };
          const geo = buildDisplayGeometry(disp, { smooth: o.smoothShading || !!effMods?.subdiv, useVertexColors: o.useVertexColors, skin: buildSkin(), skinWeights: o.skin?.weights });
          const old = meshNode.geometry; meshNode.geometry = geo; if (old) old.dispose();
          geoSig.current.set(o.id, fullSig);
          const map: number[] = []; disp.faces.forEach((f, fi) => { for (let i = 1; i + 1 < f.length; i++) map.push(fi); });
          triToFace.current.set(o.id, map);
          if (o.cloth && P.physicsPlaying) initCloth(o);
        }
        // material
        const mat = ensureMaterial(meshNode, o, P);
        meshNode.material = mat;
        meshNode.castShadow = true; meshNode.receiveShadow = true;
        if (o.name === 'Ground' || o.isTerrain || o.isWater) meshNode.castShadow = false;
      } else if (o.kind === 'image' && o.mesh) {
        const meshNode = obj3 as THREE.Mesh;
        const sig = meshSig(o, undefined, false);
        if (geoSig.current.get(o.id) !== sig) { const old = meshNode.geometry; meshNode.geometry = buildDisplayGeometry(o.mesh, { smooth: false }); if (old) old.dispose(); geoSig.current.set(o.id, sig); }
        const tex = o.material.textureDataUrl ? customTextureFromDataUrl(o.material.textureDataUrl) : null;
        meshNode.material = new THREE.MeshBasicMaterial({ map: tex ?? undefined, color: tex ? 0xffffff : new THREE.Color(o.material.color), side: THREE.DoubleSide, transparent: !!tex });
      } else if (o.kind === 'light' && o.light) {
        syncLight(obj3 as THREE.Group, o, root);
      } else if (o.kind === 'camera') {
        syncCameraVisual(obj3 as THREE.Group, o);
      } else if (o.kind === 'bone') {
        syncBoneVisual(obj3 as THREE.Group, o, byId, P.selectedId);
      } else if (o.kind === 'emitter') {
        syncEmitterVisual(obj3 as THREE.Group, o);
        ensureParticles(o, obj3);
      } else if (o.kind === 'note') {
        const sp = obj3 as THREE.Sprite;
        const want = (sp.material as THREE.SpriteMaterial).map;
        if (!want || (want as any).__noteText !== (o.noteText ?? o.name)) {
          const t = noteSpriteTexture(o.noteText ?? o.name); (t as any).__noteText = o.noteText ?? o.name;
          sp.material.map = t; sp.material.needsUpdate = true;
        }
      }
    }
    // selection helpers
    updateHelpers(T, P);
    // gizmo attach
    const canGizmo = P.mode === 'object' && P.selectedId && !P.pilotCameraId;
    const selObj = canGizmo ? objMap.current.get(P.selectedId!) : undefined;
    const selState: any = selObj ? (selObj as any).__bf : null;
    if (selObj && selState && !selState.locked && selState.kind !== 'note') {
      if ((tc as any).object !== selObj) tc.attach(selObj);
      tc.setMode(P.transformMode);
      tc.enabled = true; (tc as any).visible = true;
      if (P.settings.snapEnabled && P.transformMode === 'translate') (tc as any).setTranslationSnap(P.settings.snapStep);
      else (tc as any).setTranslationSnap(null);
      if (P.settings.snapEnabled && P.transformMode === 'rotate') (tc as any).setRotationSnap(D2R(15));
      else (tc as any).setRotationSnap(null);
    } else { tc.detach(); (tc as any).visible = false; }
    // API registration
    P.apiRef.current = makeApi(T, renderer, scene, camera, controls, P);
  });

  function skyPalette(preset: string): [string, string, string, string?] {
    switch (preset) {
      case 'sunset': return ['#2b1d5a', '#e26d3d', '#f7c873', 'rgba(255,160,60,0.95)'];
      case 'day': return ['#3a7bd5', '#9fd4ff', '#dff3ff', 'rgba(255,255,230,0.95)'];
      case 'night': return ['#02040a', '#0b1530', '#1b2a4a'];
      case 'forest': return ['#274b2f', '#7fb069', '#3d5a2e'];
      case 'storm': return ['#2a3440', '#5a6b7c', '#39434e'];
      default: return ['#141b2a', '#3c4a63', '#10151f'];
    }
  }
  function ensureMaterial(meshNode: THREE.Mesh, o: BFObject, P: Props): THREE.MeshStandardMaterial {
    const m = o.material;
    let existing = meshNode.material as THREE.MeshStandardMaterial;
    const needsNew = !existing?.isMeshStandardMaterial || (existing as any).__bfId !== o.id;
    if (needsNew) { existing = new THREE.MeshStandardMaterial(); (existing as any).__bfId = o.id; meshNode.material = existing; }
    const isPaintTarget = P.mode === 'paint' && P.selectedId === o.id;
    const textureCache = (threeRef.current.__textureCache ??= new Map<string, THREE.Texture>());
    const cachedTexture = (key: string, make: () => THREE.Texture) => {
      let texture = textureCache.get(key);
      if (!texture) { texture = make(); textureCache.set(key, texture); }
      return texture;
    };
    let map: THREE.Texture | null = null;
    if (isPaintTarget) {
      const h = threeRef.current.__handlers; const store = h.getPaintStore(o); map = store.texture;
    } else if ((m.textureKind === 'custom' || m.textureKind === 'image') && m.textureDataUrl) {
      map = cachedTexture(`custom:${m.textureDataUrl}`, () => customTextureFromDataUrl(m.textureDataUrl!));
    } else if (m.textureKind !== 'none') {
      const scale = Math.max(1, Math.round(m.textureScale || 1));
      map = cachedTexture(`procedural:${m.textureKind}:${scale}`, () => proceduralTexture(m.textureKind, scale));
    }
    const key = `${m.color}|${m.metallic}|${m.roughness}|${m.emission}|${m.emissionIntensity}|${m.opacity}|${m.textureKind}|${m.textureScale}|${m.bumpScale}|${o.useVertexColors}|${o.modifiers?.wireframe}|${m.envMapIntensity}|${(m as any).clearcoat ?? 0}|${o.doubleSide ? 1 : 0}|${isPaintTarget}`;
    if ((existing as any).__matKey !== key) {
      (existing as any).__matKey = key;
      existing.color.set(m.color);
      existing.metalness = m.metallic; existing.roughness = m.roughness;
      existing.emissive.set(m.emission); existing.emissiveIntensity = m.emissionIntensity;
      existing.opacity = m.opacity; existing.transparent = m.opacity < 1;
      existing.depthWrite = m.opacity > 0.6;
      existing.vertexColors = !!o.useVertexColors && !!o.mesh?.colors;
      existing.wireframe = !!o.modifiers?.wireframe;
      existing.envMapIntensity = m.envMapIntensity * P.project.world.envIntensity * 2;
    if (((m as any).clearcoat ?? 0) > 0 && (existing as any).isMeshPhysicalMaterial) { (existing as any).clearcoat = (m as any).clearcoat; (existing as any).clearcoatRoughness = 0.25; }
    else if (((m as any).clearcoat ?? 0) <= 0 && (existing as any).isMeshPhysicalMaterial) { (existing as any).clearcoat = 0; }
    else if (((m as any).clearcoat ?? 0) > 0) {
      const phys = new THREE.MeshPhysicalMaterial(existing as any);
      phys.clearcoat = (m as any).clearcoat; phys.clearcoatRoughness = 0.25;
      (phys as any).__bfId = o.id; (phys as any).__matKey = key;
      meshNode.material = phys; existing = phys;
    }
      existing.side = o.doubleSide ? THREE.DoubleSide : THREE.FrontSide;
      existing.map = map;
      existing.bumpMap = m.bumpScale > 0 ? map : null; existing.bumpScale = m.bumpScale;
      existing.needsUpdate = true;
    } else {
      // still swap map ptr if paint started
      if (existing.map !== map) { existing.map = map; existing.needsUpdate = true; }
    }
    return existing;
  }
  function disposeNode(node: THREE.Object3D) {
    node.traverse((n: any) => { if (n.geometry) n.geometry.dispose?.(); if (n.material) { const mats = Array.isArray(n.material) ? n.material : [n.material]; mats.forEach((mm: any) => { if (mm.map && !String(mm.map.uuid).startsWith('paint')) { /* shared procedural textures kept */ } mm.dispose?.(); }); } });
  }
  function syncLight(group: THREE.Group, o: BFObject, root: THREE.Group) {
    const lp = o.light!; const type = lp.type;
    let light = (group as any).__light as THREE.Light | undefined;
    const wantCtor = type === 'sun' ? 'DirectionalLight' : type === 'point' ? 'PointLight' : 'SpotLight';
    if (!light || light.type !== wantCtor) {
      if (light) { group.remove(light); }
      light = type === 'sun' ? new THREE.DirectionalLight(lp.color, lp.intensity) : type === 'point' ? new THREE.PointLight(lp.color, lp.intensity, lp.distance || 0, 1.2) : new THREE.SpotLight(lp.color, lp.intensity, lp.distance || 0, lp.angle, 0.55, 0.6);
      (group as any).__light = light; group.add(light);
      const helperColor = new THREE.Color(0xfacc15);
      if (type === 'sun') { const h = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfde68a })); h.name = '__icon__'; group.add(h); void helperColor; }
      else if (type === 'point') { const h = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfde68a, wireframe: true })); h.name = '__icon__'; group.add(h); }
      else { const h = new THREE.Mesh(new THREE.ConeGeometry(Math.max(0.12, Math.tan(lp.angle) * 0.8), 0.36, 14, 1, true), new THREE.MeshBasicMaterial({ color: 0xfde68a, wireframe: true, transparent: true, opacity: 0.8 })); h.rotation.x = Math.PI; h.name = '__icon__'; group.add(h); }
    }
    (light as any).color.set(lp.color); (light as any).intensity = lp.intensity;
    (light as any).castShadow = lp.shadow && latest.current.project.world.shadows;
    const sh = (light as any).shadow;
    if (sh) { const size = latest.current.settings.quality === 'low' ? 512 : latest.current.settings.quality === 'high' ? 2048 : 1024; if (sh.mapSize.x !== size) { sh.mapSize.set(size, size); if (sh.map) { sh.map.dispose(); sh.map = null; } } sh.bias = -0.0004; }
    if ((light as any).isSpotLight) {
      (light as any).angle = lp.angle; (light as any).distance = lp.distance || 0;
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(group.getWorldQuaternion(new THREE.Quaternion()));
      const wp = group.getWorldPosition(new THREE.Vector3());
      (light as any).target.position.copy(wp.clone().addScaledVector(fwd, 6));
      root.add((light as any).target);
    }
    if ((light as any).isDirectionalLight) {
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(group.getWorldQuaternion(new THREE.Quaternion()));
      const wp = group.getWorldPosition(new THREE.Vector3());
      (light as any).target.position.copy(wp.clone().addScaledVector(fwd, 8));
      root.add((light as any).target);
      const cam = (light as any).shadow.camera; if (cam) { cam.left = -14; cam.right = 14; cam.top = 14; cam.bottom = -14; cam.far = 60; cam.updateProjectionMatrix(); }
    }
    if ((light as any).isPointLight) { (light as any).distance = lp.distance || 0; }
  }
  function syncCameraVisual(group: THREE.Group, o: BFObject) {
    if (!(group as any).__built) {
      (group as any).__built = true;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.55), new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true }));
      group.add(body);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.22, 12), new THREE.MeshBasicMaterial({ color: 0x7dd3fc, wireframe: true }));
      lens.rotation.x = Math.PI / 2; lens.position.z = -0.38; group.add(lens);
      const frustum = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.1, 4, 1, true), new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true, transparent: true, opacity: 0.45 }));
      frustum.rotation.x = -Math.PI / 2; frustum.rotation.y = Math.PI / 4; frustum.position.z = -0.9; group.add(frustum);
    }
    void o;
  }
  function syncBoneVisual(group: THREE.Group, o: BFObject, byId: Map<string, BFObject>, selectedId: string | null) {
    const sel = selectedId === o.id;
    const sig = o.id + '|' + (sel ? 's' : '') + '|' + P_childrenSig(o, byId);
    if ((group as any).__sig === sig) return;
    (group as any).__sig = sig;
    // clear children
    while (group.children.length) { const c = group.children.pop()!; c.traverse((n: any) => { n.geometry?.dispose?.(); n.material?.dispose?.(); }); }
    const baseMat = new THREE.MeshBasicMaterial({ color: sel ? 0xf97316 : 0xfacc15 });
    const joint = new THREE.Mesh(new THREE.SphereGeometry(sel ? 0.09 : 0.06, 12, 10), baseMat);
    group.add(joint);
    const children = [...byId.values()].filter(x => x.kind === 'bone' && x.parentId === o.id);
    for (const ch of children) {
      const tube = new THREE.Mesh(buildDisplayGeometry(tubeBetween([0, 0, 0], ch.position, sel ? 0.035 : 0.025, 6)), new THREE.MeshBasicMaterial({ color: sel ? 0xf97316 : 0xeab308 }));
      group.add(tube);
    }
    if (!children.length) {
      const tail = new THREE.Mesh(buildDisplayGeometry(tubeBetween([0, 0, 0], [0, -0.4, 0], 0.02, 6)), new THREE.MeshBasicMaterial({ color: 0xa16207 }));
      group.add(tail);
    }
  }
  function P_childrenSig(o: BFObject, byId: Map<string, BFObject>) {
    return [...byId.values()].filter(x => x.kind === 'bone' && x.parentId === o.id).map(x => x.id + x.position.join(',')).join(';');
  }
  function syncEmitterVisual(group: THREE.Group, o: BFObject) {
    if (!(group as any).__built || (group as any).__type !== o.emitter?.type) {
      (group as any).__built = true; (group as any).__type = o.emitter?.type;
      while (group.children.length) { const c = group.children.pop()!; if (!(c as any).isPoints) { c.traverse((n: any) => { n.geometry?.dispose?.(); n.material?.dispose?.(); }); } }
      const col = o.emitter?.type === 'fire' ? 0xf97316 : o.emitter?.type === 'water' ? 0x38bdf8 : o.emitter?.type === 'snow' ? 0xe2e8f0 : o.emitter?.type === 'bubbles' ? 0xa5f3fc : o.emitter?.type === 'sparks' ? 0xfacc15 : 0x9ca3af;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.34, 14), new THREE.MeshBasicMaterial({ color: col, wireframe: true }));
      group.add(cone);
    }
  }
  function updateHelpers(T: any, P: Props) {
    const { selBox, vertPoints, selVertPoints, faceHi, edgeLine } = T;
    const sel = P.project.objects.find(o => o.id === P.selectedId);
    const inEdit = !!sel && sel.kind === 'mesh' && ['vertex', 'edge', 'face'].includes(P.mode);
    if (sel && P.mode === 'object') {
      const o3 = objMap.current.get(sel.id);
      if (o3) { selBox.setFromObject(o3); selBox.visible = true; } else selBox.visible = false;
    } else selBox.visible = false;
    if (inEdit && sel?.mesh) {
      const o3 = objMap.current.get(sel.id)!;
      o3.updateMatrixWorld(true);
      const verts = sel.mesh.vertices;
      const arr = new Float32Array(verts.length * 3);
      verts.forEach((v, i) => { const p = o3.localToWorld(new THREE.Vector3(...v)); arr[i * 3] = p.x; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = p.z; });
      vertPoints.geometry.dispose(); vertPoints.geometry = new THREE.BufferGeometry();
      vertPoints.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      vertPoints.visible = true;
      const sels = P.editSelection.vertices;
      if (sels.length) {
        const sarr = new Float32Array(sels.length * 3);
        sels.forEach((vi, k) => { const p = o3.localToWorld(new THREE.Vector3(...verts[vi])); sarr[k * 3] = p.x; sarr[k * 3 + 1] = p.y; sarr[k * 3 + 2] = p.z; });
        selVertPoints.geometry.dispose(); selVertPoints.geometry = new THREE.BufferGeometry();
        selVertPoints.geometry.setAttribute('position', new THREE.BufferAttribute(sarr, 3));
        selVertPoints.visible = true;
      } else selVertPoints.visible = false;
      if (P.mode === 'face' && P.editSelection.face !== null && sel.mesh.faces[P.editSelection.face]) {
        const f = sel.mesh.faces[P.editSelection.face];
        const pts: number[] = [];
        const wp = (vi: number) => { const p = o3.localToWorld(new THREE.Vector3(...sel.mesh!.vertices[vi])); return [p.x, p.y, p.z]; };
        // offset slightly along face normal (world)
        const n = faceNormal(sel.mesh, f).transformDirection(o3.matrixWorld);
        for (let i = 1; i + 1 < f.length; i++) for (const vi of [f[0], f[i], f[i + 1]]) { const p = wp(vi); pts.push(p[0] + n.x * 0.01, p[1] + n.y * 0.01, p[2] + n.z * 0.01); }
        faceHi.geometry.dispose(); faceHi.geometry = new THREE.BufferGeometry();
        faceHi.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        faceHi.geometry.computeVertexNormals();
        faceHi.visible = true;
      } else faceHi.visible = false;
      if (P.mode === 'edge' && P.editSelection.edge) {
        const [a, b] = P.editSelection.edge.split('_').map(Number);
        const pa = o3.localToWorld(new THREE.Vector3(...sel.mesh.vertices[a])); const pb = o3.localToWorld(new THREE.Vector3(...sel.mesh.vertices[b]));
        edgeLine.geometry.dispose(); edgeLine.geometry = new THREE.BufferGeometry().setFromPoints([pa, pb]);
        edgeLine.visible = true;
      } else edgeLine.visible = false;
    } else { vertPoints.visible = false; selVertPoints.visible = false; faceHi.visible = false; edgeLine.visible = false; }
  }
  // animation evaluation
  useEffect(() => {
    const T = threeRef.current; if (!T) return;
    const P = props; const frame = P.project.currentFrame;
    const byObj = new Map<string, any[]>();
    P.project.keyframes.forEach(k => { if (!byObj.has(k.objectId)) byObj.set(k.objectId, []); byObj.get(k.objectId)!.push(k); });
    byObj.forEach((keys, id) => {
      const o3 = objMap.current.get(id); if (!o3) return;
      const sorted = [...keys].sort((a, b) => a.frame - b.frame);
      const interp = (get: (k: any) => Vec3, has: (k: any) => boolean): Vec3 | null => {
        const chan = sorted.filter(has); if (!chan.length) return null;
        if (frame <= chan[0].frame) return get(chan[0]);
        if (frame >= chan[chan.length - 1].frame) return get(chan[chan.length - 1]);
        for (let i = 0; i + 1 < chan.length; i++) {
          if (frame >= chan[i].frame && frame <= chan[i + 1].frame) {
            let t = (frame - chan[i].frame) / Math.max(1, chan[i + 1].frame - chan[i].frame);
            const mode = (chan[i] as any).interp as string | undefined;
            if (mode === 'step') t = t < 0.999 ? 0 : 1;
            else if (mode === 'smooth') t = t * t * (3 - 2 * t);
            // Catmull-Rom handles for extra-smooth motion
            const a: Vec3 = get(chan[i]), b: Vec3 = get(chan[i + 1]);
            if (mode === 'smooth' && chan[i - 1] && chan[i + 2]) {
              const p0: Vec3 = get(chan[i - 1]), p3: Vec3 = get(chan[i + 2]);
              const out: Vec3 = [0, 0, 0] as unknown as Vec3;
              for (let c = 0; c < 3; c++) {
                const t2 = t * t, t3 = t2 * t;
                out[c] = 0.5 * ((2 * a[c]) + (-p0[c] + b[c]) * t + (2 * p0[c] - 5 * a[c] + 4 * b[c] - p3[c]) * t2 + (-p0[c] + 3 * a[c] - 3 * b[c] + p3[c]) * t3);
              }
              return out;
            }
            return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
          }
        }
        return get(chan[chan.length - 1]);
      };
      const pos = interp(k => k.position, k => k.channels.includes('location'));
      const rot = interp(k => k.rotation, k => k.channels.includes('rotation'));
      const scl = interp(k => k.scale, k => k.channels.includes('scale'));
      if (pos) o3.position.set(...pos);
      if (rot) o3.rotation.set(D2R(rot[0]), D2R(rot[1]), D2R(rot[2]));
      if (scl) o3.scale.set(...scl);
    });
    threeRef.current?.root?.updateMatrixWorld(true);
    // Skinning depends on current bone matrices — rebuild skinned geometries from the posed bones.
    const handlers = (threeRef.current as any)?.__handlers;
    if (handlers) {
      P.project.objects.filter(o => o.skin && o.mesh && o.kind === 'mesh').forEach(o => {
        const o3 = objMap.current.get(o.id) as THREE.Mesh | undefined;
        if (!o3) return;
        const forEdit = o.id === P.selectedId && ['vertex', 'edge', 'face', 'sculpt', 'paint', 'weight'].includes(P.mode);
        const disp = forEdit ? o.mesh! : applyModifiersForDisplay(o.mesh!, o.modifiers);
        handlers.rebuildGeom(o3, disp, o);
      });
    }
  }, [props.project.currentFrame, props.project.keyframes, props.project.objects]);
  // motion paths (onion trajectories)
  useEffect(() => {
    const T: any = threeRef.current; const root = T?.root as THREE.Group | undefined;
    if (!root) return;
    const old = root.getObjectByName('__bfMotionPaths');
    if (old) {
      old.traverse((n: any) => { n.geometry?.dispose?.(); if (n.material) (Array.isArray(n.material) ? n.material : [n.material]).forEach((m: any) => m.dispose?.()); });
      root.remove(old);
    }
    if (!props.motionPaths) return;
    const group = new THREE.Group(); group.name = '__bfMotionPaths';
    const byObj = new Map<string, any[]>();
    props.project.keyframes.forEach(k => { if (!byObj.has(k.objectId)) byObj.set(k.objectId, []); byObj.get(k.objectId)!.push(k); });
    const evalLoc = (locKeys: any[], frame: number, fallback: Vec3): Vec3 => {
      if (frame <= locKeys[0].frame) return locKeys[0].position;
      if (frame >= locKeys[locKeys.length - 1].frame) return locKeys[locKeys.length - 1].position;
      for (let i = 0; i + 1 < locKeys.length; i++) {
        if (frame >= locKeys[i].frame && frame <= locKeys[i + 1].frame) {
          const t = (frame - locKeys[i].frame) / Math.max(1, locKeys[i + 1].frame - locKeys[i].frame);
          const a: Vec3 = locKeys[i].position, b: Vec3 = locKeys[i + 1].position;
          return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        }
      }
      return fallback;
    };
    byObj.forEach((keys, id) => {
      const o = props.project.objects.find(x => x.id === id);
      if (!o || o.parentId) return;
      const locKeys = [...keys].filter(k => k.channels.includes('location')).sort((a, b) => a.frame - b.frame);
      if (locKeys.length < 2) return;
      const pts: THREE.Vector3[] = [];
      const steps = 56;
      for (let i = 0; i <= steps; i++) {
        const f = 1 + (props.project.durationFrames - 1) * (i / steps);
        const ep = evalLoc(locKeys, f, o.position); pts.push(new THREE.Vector3(ep[0], ep[1], ep[2]));
      }
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.9 }),
      );
      group.add(line);
      locKeys.forEach(k => {
        const s = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd166 }));
        s.position.set(k.position[0], k.position[1], k.position[2]);
        group.add(s);
      });
    });
    root.add(group);
    return () => { try { root.remove(group); } catch {} };
  }, [props.motionPaths, props.project.keyframes, props.project.durationFrames, props.project.objects]);

  function makeApi(T: any, renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, controls: OrbitControls, P: Props): ViewportApi {
    return {
      snapshot: (pass?: string, cameraId?: string | null) => {
        const root = T.root as THREE.Group;
        const restoreCam = { pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov, target: controls.target.clone() };
        const saved: { mesh: THREE.Mesh; mat: any }[] = [];
        const prevBg = scene.background, prevFog = scene.fog;
        try {
          if (cameraId) frameCameraObject(cameraId, camera);
          if (pass && pass !== 'beauty') {
            root.traverse((n: any) => {
              if (n.isMesh && n.geometry) {
                saved.push({ mesh: n, mat: n.material });
                if (pass === 'depth') n.material = new THREE.MeshDepthMaterial();
                else if (pass === 'normal') n.material = new THREE.MeshNormalMaterial({ flatShading: true });
                else if (pass === 'wireframe') { const m = (n.material as THREE.Material)?.clone?.() ?? n.material; (m as any).wireframe = true; (m as any).color?.set?.(0xf97316); n.material = m; }
              }
            });
            if (pass === 'depth' || pass === 'normal') { scene.background = new THREE.Color(0x000000); scene.fog = null; }
            renderer.render(scene, camera);
            return renderer.domElement.toDataURL('image/png');
          }
          const renderFrame = (T as any).renderFrame as (() => void) | undefined;
          if (renderFrame) renderFrame(); else renderer.render(scene, camera);
          return renderer.domElement.toDataURL('image/png');
        } catch { return null; }
        finally {
          saved.forEach(s => { s.mesh.material = s.mat; });
          scene.background = prevBg; scene.fog = prevFog;
          camera.position.copy(restoreCam.pos); camera.quaternion.copy(restoreCam.quat); camera.fov = restoreCam.fov;
          controls.target.copy(restoreCam.target); camera.updateProjectionMatrix(); controls.update();
          const renderFrame = (T as any).renderFrame as (() => void) | undefined;
          if (renderFrame) renderFrame(); else renderer.render(scene, camera);
        }
      },
      getTransforms: () => {
        const out: Record<string, any> = {};
        objMap.current.forEach((o3, id) => { out[id] = { position: [o3.position.x, o3.position.y, o3.position.z], rotation: [R2D(o3.rotation.x), R2D(o3.rotation.y), R2D(o3.rotation.z)], scale: [o3.scale.x, o3.scale.y, o3.scale.z] }; });
        return out;
      },
      frame: (id?: string | null) => frameObject(id ?? P.selectedId, camera, controls, T),
      setView: (v: string) => setView(v, camera, controls),
      bakePhysics: () => bakePhysicsLocal(),
      resetSim: () => {
        const current = latest.current;
        rigidRef.current.forEach((st, id) => {
          const o3 = objMap.current.get(id), init = simInitialRef.current.get(id);
          if (o3 && init) {
            o3.position.set(...init.position); o3.rotation.set(D2R(init.rotation[0]), D2R(init.rotation[1]), D2R(init.rotation[2])); o3.scale.set(...init.scale);
            current.onTransform(id, { position: [...init.position], rotation: [...init.rotation], scale: [...init.scale] });
          }
          st.vel.set(0, 0, 0); st.angVel.set(0, 0, 0);
        });
        clothRef.current.forEach((sim, id) => {
          sim.pos = sim.initial.map(x => x.clone()); sim.prev = sim.initial.map(x => x.clone());
          const o = current.project.objects.find(x => x.id === id);
          if (o?.mesh) current.onMeshCommit(id, { ...o.mesh, vertices: sim.initial.map(v => [v.x, v.y, v.z] as Vec3) });
        });
      },
      clearPaint: (id: string) => {
        const store = paintStore.current.get(id);
        if (store) { store.ctx.fillStyle = '#ffffff'; store.ctx.fillRect(0, 0, store.canvas.width, store.canvas.height); store.texture.needsUpdate = true; }
      },
      getCanvas: () => renderer.domElement,
      // eslint-disable-next-line react-hooks/exhaustive-deps
    };
  }
  function frameCameraObject(camId: string, camera: THREE.PerspectiveCamera) {
    const o3 = objMap.current.get(camId); if (!o3) return;
    o3.getWorldPosition(camera.position);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(o3.getWorldQuaternion(new THREE.Quaternion()));
    camera.lookAt(camera.position.clone().add(fwd));
    const st: any = (o3 as any).__bf; if (st?.camera?.fov) { camera.fov = st.camera.fov; camera.updateProjectionMatrix(); }
  }
  function frameObject(id: string | null | undefined, camera: THREE.PerspectiveCamera, controls: OrbitControls, T: any) {
    const targetObj = id ? objMap.current.get(id) : undefined;
    const box = new THREE.Box3();
    if (targetObj) box.setFromObject(targetObj);
    else box.setFromObject(T.root);
    if (box.isEmpty()) { controls.target.set(0, 0.8, 0); return; }
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    controls.target.copy(sphere.center);
    const dir = camera.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1e-6) dir.set(1, 0.6, 1.2);
    dir.normalize().multiplyScalar(Math.max(2.2, sphere.radius * 2.7));
    camera.position.copy(sphere.center.clone().add(dir));
    camera.lookAt(sphere.center);
  }
  function setView(v: string, camera: THREE.PerspectiveCamera, controls: OrbitControls) {
    const c = controls.target.clone(); const d = Math.max(6, camera.position.distanceTo(c));
    const dist = Math.max(6, d);
    if (v === 'front') camera.position.set(c.x, c.y, c.z + dist);
    else if (v === 'back') camera.position.set(c.x, c.y, c.z - dist);
    else if (v === 'right') camera.position.set(c.x + dist, c.y, c.z);
    else if (v === 'left') camera.position.set(c.x - dist, c.y, c.z);
    else if (v === 'top') camera.position.set(c.x, c.y + dist, c.z + 0.001);
    else if (v === 'bottom') camera.position.set(c.x, c.y - dist, c.z);
    else camera.position.set(c.x + dist * 0.62, c.y + dist * 0.45, c.z + dist * 0.62);
    camera.lookAt(c);
  }
  return <div ref={hostRef} className="viewport-host" aria-label="3D viewport. One finger drag to orbit, pinch to zoom, tap to select." />;
}
