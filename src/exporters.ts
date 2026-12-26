import * as THREE from 'three';
import type { BFObject, BFProject, MeshData, Vec3 } from './types';
import { applyModifiersForDisplay, buildDisplayGeometry, transformMesh, worldMatrixOf, voxelRunsForMeshes as voxelRunsForMeshesImpl } from './mesh';

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export function downloadText(text: string, filename: string, mime = 'text/plain') {
  downloadBlob(new Blob([text], { type: mime }), filename);
}
function worldMeshes(objects: BFObject[], scaleFactor = 1) {
  const scale = Number.isFinite(scaleFactor) ? scaleFactor : 1;
  return objects.filter(o => o.kind === 'mesh' && o.mesh && o.visible !== false).map(o => {
    const display = applyModifiersForDisplay(o.mesh!, o.modifiers);
    // Bake the complete parent chain, then apply the export unit scale once.
    // Scaling only the object's local scale leaves parent positions/rotations
    // in the wrong units for glTF/Unity export presets.
    const world = worldMatrixOf(objects, o.id);
    const unitScale = new THREE.Matrix4().makeScale(scale, scale, scale);
    const m = transformMesh(display, unitScale.multiply(world));
    return { obj: o, mesh: m };
  });
}
export function exportSTL(objects: BFObject[], _name: string, scaleFactor = 1): Blob {
  const items = worldMeshes(objects, scaleFactor);
  let tris = 0; items.forEach(it => it.mesh.faces.forEach(f => tris += Math.max(0, f.length - 2)));
  const buf = new ArrayBuffer(84 + tris * 50); const dv = new DataView(buf);
  dv.setUint32(80, tris, true);
  let off = 84;
  const tri = (a: number[], b: number[], c: number[]) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1; n = n.map(x => x / l);
    dv.setFloat32(off, n[0], true); dv.setFloat32(off + 4, n[1], true); dv.setFloat32(off + 8, n[2], true);
    let p = off + 12;
    for (const vert of [a, b, c]) { dv.setFloat32(p, vert[0], true); dv.setFloat32(p + 4, vert[1], true); dv.setFloat32(p + 8, vert[2], true); p += 12; }
    dv.setUint16(off + 48, 0, true); off += 50;
  };
  for (const it of items) it.mesh.faces.forEach(f => { for (let i = 1; i + 1 < f.length; i++) tri(it.mesh.vertices[f[0]], it.mesh.vertices[f[i]], it.mesh.vertices[f[i + 1]]); });
  return new Blob([buf], { type: 'model/stl' });
}
export function exportOBJ(objects: BFObject[], name: string, scaleFactor = 1): string {
  const items = worldMeshes(objects, scaleFactor);
  let out = `# BlendForge export: ${name}\n`; let vo = 0; let to = 0;
  for (const it of items) {
    out += `o ${it.obj.name.replace(/\s+/g, '_')}\n`;
    it.mesh.vertices.forEach(v => { out += `v ${v[0].toFixed(6)} ${v[1].toFixed(6)} ${v[2].toFixed(6)}\n`; });
    const uvLines: string[] = []; const faceLines: string[] = [];
    it.mesh.faces.forEach((f, fi) => {
      const uvs = it.mesh.faceUVs?.[fi];
      const refs = f.map((vertexIndex, corner) => {
        const uv = uvs?.[corner] ?? [0, 0];
        uvLines.push(`vt ${uv[0].toFixed(6)} ${uv[1].toFixed(6)}`);
        // OBJ indices are one-based and independent for vertices and UVs.
        return `${vertexIndex + 1 + vo}/${uvLines.length + to}`;
      });
      faceLines.push(`f ${refs.join(' ')}`);
    });
    if (uvLines.length) out += uvLines.join('\n') + '\n';
    if (faceLines.length) out += faceLines.join('\n') + '\n';
    vo += it.mesh.vertices.length; to += uvLines.length;
  }
  return out;
}
export function buildThreeScene(project: BFProject, scaleFactor = 1): THREE.Scene {
  const scene = new THREE.Scene();
  const root = new THREE.Group(); root.name = 'BlendForge';
  const scale = Number.isFinite(scaleFactor) ? scaleFactor : 1;
  // A single scene-root scale converts every descendant, including parented
  // objects, without applying the conversion twice.
  root.scale.setScalar(scale); scene.add(root);
  const objectsById = new Map(project.objects.map(o => [o.id, o]));
  const nodes = new Map<string, THREE.Object3D>();
  const setTRS = (node: THREE.Object3D, o: BFObject) => {
    node.position.set(...o.position);
    node.rotation.set(THREE.MathUtils.degToRad(o.rotation[0]), THREE.MathUtils.degToRad(o.rotation[1]), THREE.MathUtils.degToRad(o.rotation[2]));
    node.scale.set(...o.scale);
    node.visible = o.visible !== false;
  };
  const makeNode = (o: BFObject): THREE.Object3D => {
    const existing = nodes.get(o.id); if (existing) return existing;
    let node: THREE.Object3D;
    if (o.kind === 'mesh' && o.mesh && o.visible !== false) {
      const disp = applyModifiersForDisplay(o.mesh, o.modifiers);
      const geo = buildDisplayGeometry(disp, { smooth: o.smoothShading || !!o.modifiers?.subdiv, useVertexColors: o.useVertexColors });
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(o.material.color), metalness: o.material.metallic, roughness: o.material.roughness,
        emissive: new THREE.Color(o.material.emission), emissiveIntensity: o.material.emissionIntensity,
        transparent: o.material.opacity < 1, opacity: o.material.opacity, side: o.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
        vertexColors: !!o.useVertexColors && !!o.mesh.colors, wireframe: !!o.modifiers?.wireframe, envMapIntensity: o.material.envMapIntensity,
      });
      const mesh = new THREE.Mesh(geo, mat); mesh.name = o.name; node = mesh;
    } else if (o.kind === 'light' && o.light) {
      const L = o.light.type === 'sun' ? new THREE.DirectionalLight(o.light.color, o.light.intensity) : o.light.type === 'spot' || o.light.type === 'area' ? new THREE.SpotLight(o.light.color, o.light.intensity, o.light.distance || 0, o.light.angle, 0.5) : new THREE.PointLight(o.light.color, o.light.intensity, o.light.distance || 0);
      L.name = o.name;
      if (o.light.type !== 'point') {
        // Keep the target in the light's local frame so parent transforms and
        // rotations are respected by glTF viewers.
        const tgt = new THREE.Object3D(); tgt.name = o.name + '_target'; tgt.position.set(0, 0, -6);
        L.add(tgt); (L as any).target = tgt;
      }
      node = L;
    } else if (o.kind === 'camera') {
      const c = new THREE.PerspectiveCamera(o.camera?.fov ?? 50, 16 / 9, o.camera?.clipStart ?? 0.1, o.camera?.clipEnd ?? 200);
      c.name = o.name; node = c;
    } else if (o.kind === 'image' && o.mesh && o.visible !== false) {
      const geo = buildDisplayGeometry(o.mesh, { smooth: false });
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(o.material.color), side: THREE.DoubleSide, transparent: true });
      const mesh = new THREE.Mesh(geo, mat); mesh.name = o.name; node = mesh;
    } else {
      // Keep empties and unsupported/helper nodes as transform parents. This
      // also preserves children when their parent appears later in the array.
      node = new THREE.Group(); node.name = o.kind === 'empty' ? 'g_' + o.id : o.name;
    }
    setTRS(node, o); nodes.set(o.id, node); return node;
  };
  project.objects.forEach(makeNode);
  const createsCycle = (childId: string, parentId?: string) => {
    const seen = new Set<string>(); let cur = parentId;
    while (cur) {
      if (cur === childId || seen.has(cur)) return true;
      seen.add(cur); cur = objectsById.get(cur)?.parentId;
    }
    return false;
  };
  project.objects.forEach(o => {
    const node = nodes.get(o.id); if (!node) return;
    const parent = o.parentId ? nodes.get(o.parentId) : undefined;
    (parent && !createsCycle(o.id, o.parentId) ? parent : root).add(node);
  });
  return scene;
}
export async function exportGLB(project: BFProject, binary = true, scaleFactor = 1): Promise<Blob> {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const scene = buildThreeScene(project, scaleFactor);
  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(scene, { binary }) as any;
  if (binary) {
    // GLTFExporter resolves binary output as an ArrayBuffer (not a Blob).
    if (result instanceof Blob) return result;
    return new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
  }
  const json = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
  return new Blob([json], { type: 'model/gltf+json' });
}
export async function exportFBX(project: BFProject): Promise<Blob> {
  // Minimal FBX 7.4 ASCII writer (meshes + materials + transforms).
  // three r169 no longer ships an FBX exporter, so BlendForge writes the
  // well-documented ASCII node format directly. Blender/Godot/Unity import it.
  const items = worldMeshes(project.objects);
  const hex = (c: string) => { const n = parseInt((c || '#888888').slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
  const now = new Date();
  const p2 = (n: number) => String(n).padStart(2, '0');
  const stamp = `CreationTimeStamp:  {\n\t\tYear: ${now.getUTCFullYear()}\n\t\tMonth: ${now.getUTCMonth() + 1}\n\t\tDay: ${now.getUTCDate()}\n\t\tHour: ${now.getUTCHours()}\n\t\tMinute: ${now.getUTCMinutes()}\n\t\tSecond: ${now.getUTCSeconds()}\n\t\tMillisecond: 0\n\t}`;
  let geomId = 1000; let matId = 5000; let modelId = 2000;
  const geoms: { gid: number; mid: number; oid: number; it: typeof items[number] }[] = [];
  for (const it of items) { geomId += 137; matId += 149; modelId += 151; geoms.push({ gid: geomId, mid: matId, oid: modelId, it }); }
  const fmt = (arr: number[]) => arr.map(v => Number.isFinite(v) ? v.toFixed(6) : '0').join(',');
  let objects = '';
  for (const g of geoms) {
    const { mesh, obj } = g.it;
    const verts: number[] = []; mesh.vertices.forEach(v => verts.push(v[0], v[1], v[2]));
    const polys: number[] = []; const edges: number[] = [];
    mesh.faces.forEach(f => f.forEach((vi, i) => { polys.push(i === f.length - 1 ? ~vi : vi); }));
    const edgeSet = new Set<number>();
    mesh.faces.forEach(f => f.forEach((a, i) => { const b = f[(i + 1) % f.length]; const k = a * 100000 + b; if (!edgeSet.has(k)) { edgeSet.add(k); edges.push(a, b); } }));
    const normals: number[] = [];
    mesh.faces.forEach(f => {
      const a = mesh.vertices[f[0]], b = mesh.vertices[f[1]], c = mesh.vertices[f[2]];
      const u = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], v = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
      let n = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]]; const l = Math.hypot(...n) || 1; n = n.map(x => x / l);
      f.forEach(() => normals.push(n[0], n[1], n[2]));
    });
    const uvs: number[] = [];
    mesh.faces.forEach((f, fi) => { const fu = mesh.faceUVs?.[fi]; f.forEach((_, i) => { const u = fu?.[i] ?? [0, 0]; uvs.push(u[0], u[1]); }); });
    const shininess = Math.round((1 - (obj.material.roughness ?? 0.5)) * 100);
    const diff = hex(obj.material.color); const spec = hex('#bbbbbb');
    objects += `\tGeometry: ${g.gid}, "Geometry::${obj.name}", "Mesh" {\n`
      + `\t\tVertices: *${verts.length} {\n\t\t\ta: ${fmt(verts)}\n\t\t}\n`
      + `\t\tPolygonVertexIndex: *${polys.length} {\n\t\t\ta: ${polys.join(',')}\n\t\t}\n`
      + `\t\tEdges: *${edges.length} {\n\t\t\ta: ${edges.join(',')}\n\t\t}\n`
      + `\t\tGeometryVersion: 124\n`
      + `\t\tLayerElementNormal: 0 {\n\t\t\tVersion: 101\n\t\t\tName: ""\n\t\t\tMappingInformationType: "ByPolygonVertex"\n\t\t\tReferenceInformationType: "Direct"\n\t\t\tNormals: *${normals.length} {\n\t\t\t\ta: ${fmt(normals)}\n\t\t\t}\n\t\t}\n`
      + (uvs.length ? `\t\tLayerElementUV: 0 {\n\t\t\tVersion: 101\n\t\t\tName: "UVMap"\n\t\t\tMappingInformationType: "ByPolygonVertex"\n\t\t\tReferenceInformationType: "Direct"\n\t\t\tUV: *${uvs.length} {\n\t\t\t\ta: ${fmt(uvs)}\n\t\t\t}\n\t\t}\n` : '')
      + `\t\tLayers:  {\n\t\t\tLayer: 0 {\n\t\t\t\tVersion: 100\n\t\t\t\tShading:  {\n\t\t\t\t\tType: "Lambert"\n\t\t\t\t\tRenderable: 1\n\t\t\t\t}\n\t\t\t\tMaterials:  {\n\t\t\t\t\tA: 0\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n`
      + `\tMaterial: ${g.mid}, "Material::${obj.name}Mat", "" {\n\t\tShadingModel: "phong"\n\t\tMultiLayer: 0\n\t\tProperties70:  {\n\t\t\tP: "ShadingModel", "KString", "L", "", 0\n\t\t\tP: "MultiLayer", "enum", "", "", 0\n\t\t\tP: "DiffuseColor", "ColorRGB", "A+", "",${diff.map(x => x.toFixed(4)).join(',')}\n\t\t\tP: "Diffuse", "double", "A+", "", 1\n\t\t\tP: "SpecularColor", "ColorRGB", "A+", "",${spec.join(',')}\n\t\t\tP: "Shininess", "double", "A+", "", ${shininess}\n\t\t\tP: "Opacity", "double", "A+", "", ${obj.material.opacity ?? 1}\n\t\t}\n\t}\n`
      + `\tModel: ${g.oid}, "Model::${obj.name}", "Mesh" {\n\t\tVersion: 232\n\t\tProperties70:  {\n\t\t\tP: "InheritType", "enum", "", "", 1\n\t\t\tP: "ScalingActive", "bool", "", "", 1\n\t\t\tP: "Lcl Translation", "Lcl Translation", "", "A+",0,0,0\n\t\t\tP: "Lcl Rotation", "Lcl Rotation", "", "A+",0,0,0\n\t\t\tP: "Lcl Scaling", "Lcl Scaling", "", "A+",1,1,1\n\t\t\tP: "Shading", "bool", "", "", 1\n\t\t}\n\t\tShading: T\n\t\tCulling: "CullingOff"\n\t}\n`;
  }
  let connections = '';
  for (const g of geoms) {
    connections += `\tC: "OO",${g.gid},${g.oid}\n\tC: "OO",${g.mid},${g.oid}\n\tC: "OO",${g.oid},0\n`;
  }
  const text = `; FBX 7.4.0 project file\x0aFBXHeaderExtension:  {\n\tFBXHeaderVersion: 1000\n\tFBXVersion: 7400\n\t${stamp}\n\tCreator: "BlendForge"\n}\nGlobalSettings:  {\n\tVersion: 1000\n\tProperties70:  {\n\t\tP: "UpAxis", "int", "Integer", "", 1\n\t\tP: "UpAxisSign", "int", "Integer", "", 1\n\t\tP: "FrontAxis", "int", "Integer", "", 2\n\t\tP: "FrontAxisSign", "int", "Integer", "", -1\n\t\tP: "CoordAxis", "int", "Integer", "", 0\n\t\tP: "CoordAxisSign", "int", "Integer", "", 1\n\t\tP: "OriginalUnitScaleFactor", "double", "Number", "", 1\n\t\tP: "UnitScaleFactor", "double", "Number", "", 1\n\t}\n}\nDefinitions:  {\n\tVersion: 100\n\tCount: ${geoms.length * 3 + 1}\n\tObjectType: "Model" {\n\t\tCount: ${geoms.length + 1}\n\t}\n\tObjectType: "Geometry" {\n\t\tCount: ${geoms.length}\n\t}\n\tObjectType: "Material" {\n\t\tCount: ${geoms.length}\n\t\tPropertyTemplate: "FbxSurfacematerialPhong" {\n\t\t\tProperties70:  {\n\t\t\t\tP: "ShadingModel", "KString", "L", "", "phong"\n\t\t\t}\n\t\t}\n\t}\n}\nObjects:  {\n${objects}}\nConnections:  {\n${connections}}\nTakes:  {\n\tCurrent: ""\n}\n`;
  return new Blob([text], { type: 'application/octet-stream' });
}
export async function export3MF(objects: BFObject[], name: string, scaleFactor = 1): Promise<Blob> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`);
  zip.folder('_rels')!.file('.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`);
  const items = worldMeshes(objects, scaleFactor);
  let objectsXml = '';
  items.forEach((it, idx) => {
    let verts = ''; it.mesh.vertices.forEach(v => { verts += `<vertex x="${v[0].toFixed(5)}" y="${v[1].toFixed(5)}" z="${v[2].toFixed(5)}"/>`; });
    let tris = ''; it.mesh.faces.forEach(f => { for (let i = 1; i + 1 < f.length; i++) tris += `<triangle v1="${f[0]}" v2="${f[i]}" v3="${f[i + 1]}"/>`; });
    // Each 3MF object has its own vertex list; indices must be local to it.
    objectsXml += `<object id="${idx + 1}" type="model"><mesh><vertices>${verts}</vertices><triangles>${tris}</triangles></mesh></object>`;
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>${objectsXml}</resources><build>${items.map((_, i) => `<item objectid="${i + 1}"/>`).join('')}</build></model>`;
  zip.folder('3D')!.file('3dmodel.model', model);
  return zip.generateAsync({ type: 'blob', mimeType: 'model/3mf' });
}
// ---------- importers ----------
export function parseOBJ(text: string) {
  const verts: [number, number, number][] = []; const uvs: [number, number][] = []; const faces: number[][] = []; const faceUVs: [number, number][][] = [];
  const idx = (s: string, count: number) => { const n = parseInt(s, 10); return n < 0 ? count + n + 1 : n; };
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === 'v') verts.push([parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])]);
    else if (parts[0] === 'vt') uvs.push([parseFloat(parts[1]), parseFloat(parts[2])]);
    else if (parts[0] === 'f') {
      const corners = parts.slice(1);
      const fs: number[] = []; const fus: [number, number][] = [];
      corners.forEach(c => {
        const seg = c.split('/');
        fs.push(idx(seg[0], verts.length) - 1);
        if (seg[1] && uvs.length) fus.push(uvs[idx(seg[1], uvs.length) - 1] ?? [0, 0]); else fus.push([0, 0]);
      });
      if (fs.every(i => i >= 0 && i < verts.length)) { faces.push(fs); faceUVs.push(fus); }
    }
  }
  return { vertices: verts, faces, faceUVs: uvs.length ? faceUVs : undefined };
}
export function parseSTL(data: ArrayBuffer) {
  const prefix = new TextDecoder().decode(data.slice(0, Math.min(512, data.byteLength)));
  let binarySizeValid = false;
  if (data.byteLength >= 84) {
    const count = new DataView(data).getUint32(80, true);
    binarySizeValid = 84 + count * 50 <= data.byteLength;
  }
  const startsAscii = /^\s*solid\b/i.test(prefix);
  const fullText = startsAscii ? new TextDecoder().decode(data) : '';
  // Binary STL headers are allowed to start with "solid". Prefer a complete
  // ASCII facet/vertex structure, and use the binary length as a fallback for
  // ASCII files with unusual headers or no facet keyword.
  const asciiHint = startsAscii && /\bvertex\s+/i.test(fullText) && (/\bfacet\s+normal\b/i.test(fullText) || !binarySizeValid);
  const vertsMap = new Map<string, number>(); const vertices: [number, number, number][] = []; const faces: number[][] = [];
  const getIdx = (x: number, y: number, z: number) => {
    if (![x, y, z].every(Number.isFinite)) throw new Error('STL contains a non-finite vertex');
    const k = `${x.toFixed(5)}_${y.toFixed(5)}_${z.toFixed(5)}`;
    if (!vertsMap.has(k)) { vertsMap.set(k, vertices.length); vertices.push([x, y, z]); }
    return vertsMap.get(k)!;
  };
  if (asciiHint) {
    // ASCII STL is not limited to the first 512 bytes; large files must be
    // parsed in full. Binary headers may also start with the word "solid".
    const vs: [number, number, number][] = [];
    for (const line of fullText.split(/\r?\n/)) {
      const m = line.trim().match(/^vertex\s+([\-\d.eE+]+)\s+([\-\d.eE+]+)\s+([\-\d.eE+]+)/);
      if (!m) continue;
      const v: [number, number, number] = [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])];
      if (!v.every(Number.isFinite)) throw new Error('ASCII STL contains an invalid vertex');
      vs.push(v); if (vs.length === 3) { faces.push(vs.map(p => getIdx(...p))); vs.length = 0; }
    }
  } else {
    if (data.byteLength < 84 || !binarySizeValid) throw new Error('Invalid or truncated binary STL');
    const dv = new DataView(data); const count = dv.getUint32(80, true);
    for (let i = 0; i < count; i++) {
      const off = 84 + i * 50; const tri: number[] = [];
      for (let j = 0; j < 3; j++) {
        const x = dv.getFloat32(off + 12 + j * 12, true), y = dv.getFloat32(off + 16 + j * 12, true), z = dv.getFloat32(off + 20 + j * 12, true);
        tri.push(getIdx(x, y, z));
      }
      faces.push(tri);
    }
  }
  return { vertices, faces };
}
export async function parseGLB(arrayBuffer: ArrayBuffer) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  const gltf: any = await new Promise((resolve, reject) => loader.parse(arrayBuffer, '', resolve, reject));
  const meshes: { name: string; vertices: [number, number, number][]; faces: number[][]; faceUVs?: [number, number][][] }[] = [];
  gltf.scene.traverse((node: any) => {
    if (node.isMesh && node.geometry) {
      const geo = node.geometry;
      node.updateWorldMatrix(true, false);
      const posAttr = geo.getAttribute('position'); const uvAttr = geo.getAttribute('uv');
      const verts: [number, number, number][] = [];
      const v = new THREE.Vector3();
      for (let i = 0; i < posAttr.count; i++) { v.fromBufferAttribute(posAttr, i).applyMatrix4(node.matrixWorld); verts.push([v.x, v.y, v.z]); }
      const faces: number[][] = []; const faceUVs: [number, number][][] = [];
      const pushTri = (a: number, b: number, c: number) => {
        faces.push([a, b, c]);
        if (uvAttr) faceUVs.push([[uvAttr.getX(a), uvAttr.getY(a)], [uvAttr.getX(b), uvAttr.getY(b)], [uvAttr.getX(c), uvAttr.getY(c)]]);
      };
      if (geo.index) { const idx = geo.index.array; for (let i = 0; i + 2 < idx.length; i += 3) pushTri(idx[i], idx[i + 1], idx[i + 2]); }
      else for (let i = 0; i + 2 < posAttr.count; i += 3) pushTri(i, i + 1, i + 2);
      meshes.push({ name: node.name || 'ImportedMesh', vertices: verts, faces, faceUVs: uvAttr ? faceUVs : undefined });
    }
  });
  return meshes;
}

// ---------- Roblox + multi-engine export packages ----------
function hexToRgb(c: string): [number, number, number] {
  const n = parseInt((c || '#888888').replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function xmlEsc(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
export interface RobloxExport { lua: string; rbxmx: string; voxelCount: number; runs: number; }
export function buildRobloxExport(project: BFProject): RobloxExport {
  const voxelRunsForMeshes = voxelRunsForMeshesImpl;
  const items = worldMeshes(project.objects).filter(it => it.obj.kind === 'mesh' && !it.obj.isTerrain && it.obj.name !== 'Ground' && it.obj.mesh!.vertices.length > 3).map(it => ({ mesh: it.mesh, color: hexToRgb(it.obj.material.color) as [number, number, number] }));
  let res = 34;
  let result = voxelRunsForMeshes(items, res, 4000);
  while (result.runs.length > 900 && res > 10) { res = Math.max(10, Math.floor(res * 0.72)); result = voxelRunsForMeshes(items, res, 4000); }
  const runs = result.runs.slice(0, 900);
  const name = project.name || 'BlendForgeModel';
  const luaRows = runs.map(r => {
    const cr = Math.round(r.color[0] * 255), cg = Math.round(r.color[1] * 255), cb = Math.round(r.color[2] * 255);
    return `  {x=${r.x.toFixed(3)}, y=${r.y.toFixed(3)}, z=${r.z.toFixed(3)}, sx=${r.sx.toFixed(3)}, sy=${r.sy.toFixed(3)}, sz=${r.sz.toFixed(3)}, r=${cr}, g=${cg}, b=${cb}},`;
  }).join('\n');
  const lua = `-- BlendForge -> Roblox Studio\n-- How to use: open Roblox Studio > View tab > Command Bar, paste this whole script and press Enter.\n-- (Or insert it as a Script in a plugin and run it.) It builds the model as anchored Parts in the workspace.\n-- Voxelised from the BlendForge project "${name}" (${runs.length} merged blocks).\nlocal voxels = {\n${luaRows}\n}\nlocal model = Instance.new("Model")\nmodel.Name = "${name.replace(/"/g, "'")}"\nfor _, v in ipairs(voxels) do\n  local part = Instance.new("Part")\n  part.Name = "Voxel"\n  part.Size = Vector3.new(v.sx, v.sy, v.sz)\n  part.CFrame = CFrame.new(v.x, v.y, v.z)\n  part.Color = Color3.fromRGB(v.r, v.g, v.b)\n  part.Material = Enum.Material.SmoothPlastic\n  part.Anchored = true\n  part.TopSurface = Enum.SurfaceType.Smooth\n  part.BottomSurface = Enum.SurfaceType.Smooth\n  part.Parent = model\nend\nmodel.Parent = workspace\nprint("BlendForge model imported:", model.Name, #voxels, "parts")\n`;
  let partsXml = '';
  runs.forEach((r, i) => {
    const cr = Math.round(r.color[0] * 255), cg = Math.round(r.color[1] * 255), cb = Math.round(r.color[2] * 255);
    partsXml += `    <Item class="Part" referent="RBX${i + 1}">\n      <Properties>\n        <bool name="Anchored">true</bool>\n        <Color3uint8 name="Color3uint8">${cr}, ${cg}, ${cb}</Color3uint8>\n        <CoordinateFrame name="CFrame"><X>1</X><Y>0</Y><Z>0</Z><X>0</X><Y>1</Y><Z>0</Z><X>0</X><Y>0</Y><Z>1</Z><Position><X>${r.x.toFixed(3)}</X><Y>${r.y.toFixed(3)}</Y><Z>${r.z.toFixed(3)}</Z></Position></CoordinateFrame>\n        <string name="Name">Voxel</string>\n        <Vector3 name="Size">${r.sx.toFixed(3)}, ${r.sy.toFixed(3)}, ${r.sz.toFixed(3)}</Vector3>\n      </Properties>\n    </Item>\n`;
  });
  const rbxmx = `<?xml version="1.0" encoding="utf-8"?>\n<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="4">\n  <External>nil</External>\n  <Item class="Model" referent="RBX0">\n    <Properties>\n      <string name="Name">${xmlEsc(name)}</string>\n    </Properties>\n${partsXml}  </Item>\n</roblox>\n`;
  return { lua, rbxmx, voxelCount: runs.length, runs: runs.length };
}
export async function exportEngineZip(project: BFProject): Promise<Blob> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const name = slugify(project.name || 'blendforge');
  const glb = await exportGLB(project, true, 1);
  const fbx = await exportFBX(project);
  const obj = exportOBJ(project.objects, project.name || 'model');
  const stl = exportSTL(project.objects, project.name || 'model');
  const roblox = buildRobloxExport(project);
  zip.file(name + '.glb', glb);
  zip.file(name + '.fbx', fbx);
  zip.file(name + '.obj', obj);
  zip.file(name + '.stl', stl);
  // Web viewer
  const viewer = [
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>BlendForge model viewer</title>',
    '<style>body{margin:0;background:#000;color:#fff;font-family:system-ui}canvas{display:block}#bar{position:fixed;top:10px;left:10px;background:rgba(20,20,24,.8);padding:8px 12px;border-radius:10px;border:1px solid #333}</style>',
    '<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/"}}</script>',
    '</head><body><div id="bar"><label><input type="checkbox" id="spin" checked> Auto-rotate</label> <label><input type="checkbox" id="wire"> Wireframe</label></div>',
    '<script type="module">',
    'import * as THREE from "three"; import { OrbitControls } from "three/addons/controls/OrbitControls.js"; import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";',
    'const scene=new THREE.Scene(); scene.background=new THREE.Color(0x05070d);',
    'const camera=new THREE.PerspectiveCamera(50,innerWidth/innerHeight,0.1,500); camera.position.set(7,5,9);',
    'const renderer=new THREE.WebGLRenderer({antialias:true}); renderer.setSize(innerWidth,innerHeight); document.body.appendChild(renderer.domElement);',
    'const controls=new OrbitControls(camera,renderer.domElement); controls.enableDamping=true;',
    'scene.add(new THREE.HemisphereLight(0xffffff,0x334455,1.2)); const sun=new THREE.DirectionalLight(0xffffff,2.5); sun.position.set(6,9,4); scene.add(sun);',
    'new GLTFLoader().load("model.glb", g=>{ scene.add(g.scene); const b=new THREE.Box3().setFromObject(g.scene); const s=b.getBoundingSphere(new THREE.Sphere()); controls.target.copy(s.center); camera.position.copy(s.center.clone().add(new THREE.Vector3(s.radius*1.6,s.radius,s.radius*1.6))); });',
    'let wire=false; document.getElementById("wire").onchange=e=>{wire=e.target.checked; scene.traverse(o=>{if(o.isMesh)o.material.wireframe=wire;});};',
    'addEventListener("resize",()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});',
    'renderer.setAnimationLoop(()=>{controls.autoRotate=document.getElementById("spin").checked; controls.update(); renderer.render(scene,camera);});',
    '</script></body></html>',
  ].join('\n');
  zip.file('Web/index.html', viewer);
  zip.file('Web/model.glb', glb);
  // Unity / Unreal / Godot payloads
  zip.file('Unity/Assets/BlendForge/' + name + '.fbx', fbx);
  zip.file('Unity/Assets/BlendForge/' + name + '.obj', obj);
  zip.file('Unity/README.txt', 'Unity: copy the Assets/BlendForge folder into your Unity project Assets. FBX/OBJ import natively (right-click model > Import New Asset works too). GLB needs the free glTFast package from the Unity Asset Store if you prefer it.\n');
  const unrealPy = [
    '# BlendForge -> Unreal Engine import script',
    '# Run in Unreal Editor: Window > Output Log, set filter to Python, paste this file path into exec(open(...))',
    '# or place next to the FBX and run via the editor Python console.',
    'import unreal, os',
    'HERE = os.path.dirname(os.path.abspath(__file__))',
    'FBX = os.path.join(HERE, "..", "Content", "BlendForge", "' + name + '.fbx")',
    'task = unreal.AssetImportTask()',
    'task.filename = FBX',
    'task.destination_path = "/Game/BlendForge"',
    'task.destination_name = "' + name + '"',
    'task.automated = True',
    'task.replace_existing = True',
    'task.save = True',
    'options = unreal.FbxImportUI()',
    'options.import_mesh = True',
    'options.import_materials = True',
    'task.options = options',
    'unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])',
    'unreal.log("BlendForge model imported to /Game/BlendForge")',
    '',
  ].join('\n');
  zip.file('Unreal/Content/BlendForge/' + name + '.fbx', fbx);
  zip.file('Unreal/Content/Python/import_blendforge.py', unrealPy);
  zip.file('Unreal/README.txt', 'Unreal: copy the Content folder into your project, then run Content/Python/import_blendforge.py from the editor Python console. Or drag the FBX into the Content Browser and accept the import dialog.\n');
  zip.file('Godot/' + name + '.glb', glb);
  zip.file('Godot/README.txt', 'Godot: copy model.glb into your Godot project (e.g. res://models/). Godot imports glTF/GLB natively — drag it into a scene to instance it.\n');
  // Roblox
  zip.file('Roblox/BlendForgeModel.lua', roblox.lua);
  zip.file('Roblox/BlendForgeModel.rbxmx', roblox.rbxmx);
  zip.file('Roblox/' + name + '.fbx', fbx);
  zip.file('Roblox/README.txt', 'Roblox Studio options:\n1) EASIEST: View tab > Command Bar, paste BlendForgeModel.lua and press Enter. The model appears in Workspace as anchored Parts (' + roblox.runs + ' merged voxels).\n2) Or File > Open / drag BlendForgeModel.rbxmx into Studio (Model XML).\n3) For a single smooth MeshPart: open the Asset Manager > Meshes > Import and choose the included FBX (Roblox uploads it as a mesh asset).\n');
  zip.file('README.txt', 'BlendForge engine export package for "' + (project.name || 'model') + '"\n\nFolders: Web (interactive viewer), Unity, Unreal, Godot, Roblox. Root files: .glb (universal), .fbx, .obj, .stl.\nSee each folder README. Generated by BlendForge.\n');
  return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}
function slugify(s: string): string { return (s || 'blendforge').toLowerCase().replace(/[^a-z0-9-_]+/g, '-').slice(0, 60) || 'blendforge'; }

export async function parse3MF(buf: ArrayBuffer): Promise<MeshData[]> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buf);
  const files = Object.values(zip.files).filter(f => !f.dir);
  const entry = files.find(f => /3dmodel\.model$/i.test(f.name)) ?? files.find(f => /\.model$/i.test(f.name));
  if (!entry) throw new Error('No 3D model XML found inside the 3MF archive');
  const xml = await entry.async('string');
  const unit = xml.match(/<model[^>]*\bunit="(\w+)"/)?.[1] ?? '';
  const parseBlock = (block: string): MeshData => {
    const vertices: Vec3[] = []; const faces: number[][] = [];
    const vRe = /<vertex\s+x="([\d.eE+-]+)"\s+y="([\d.eE+-]+)"\s+z="([\d.eE+-]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = vRe.exec(block))) vertices.push([parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])]);
    const tRe = /<triangle\s+v1="(\d+)"\s+v2="(\d+)"\s+v3="(\d+)"/g;
    while ((m = tRe.exec(block))) faces.push([+m[1], +m[2], +m[3]]);
    const mesh: MeshData = { vertices, faces };
    (mesh as any).__unit = unit;
    return mesh;
  };
  // Triangle indices are local to each 3MF object. Keeping objects separate
  // avoids applying one object's indices to another object's vertex array.
  const blocks = [...xml.matchAll(/<object\b[^>]*>([\s\S]*?)<\/object>/gi)].map(x => x[1]);
  const meshes = (blocks.length ? blocks : [xml]).map(parseBlock).filter(m => m.vertices.length && m.faces.length);
  if (!meshes.length) throw new Error('Empty 3MF model (no vertices/triangles found)');
  return meshes;
}
