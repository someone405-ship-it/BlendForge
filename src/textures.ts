import * as THREE from 'three';
import type { TextureKind } from './types';

const cache = new Map<string, THREE.CanvasTexture>();
function makeCanvas(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d')!; draw(ctx, size);
  return c;
}
export function proceduralTexture(kind: TextureKind, scale = 1, tint = '#ffffff'): THREE.Texture | null {
  if (kind === 'none' || kind === 'custom' || kind === 'image') return null;
  const key = `${kind}_${scale}`;
  if (cache.has(key)) return cache.get(key)!;
  const S = 512;
  let canvas: HTMLCanvasElement;
  const rnd = (seed: number) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
  switch (kind) {
    case 'checker': canvas = makeCanvas(S, (ctx, s) => { const n = 8; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { ctx.fillStyle = (x + y) % 2 ? '#20242c' : '#e8ecf1'; ctx.fillRect(x * s / n, y * s / n, s / n, s / n); } }); break;
    case 'stripes': canvas = makeCanvas(S, (ctx, s) => { const n = 10; for (let i = 0; i < n; i++) { ctx.fillStyle = i % 2 ? '#334155' : '#f1f5f9'; ctx.fillRect(0, i * s / n, s, s / n); } }); break;
    case 'noise': canvas = makeCanvas(S, (ctx, s) => { const r = rnd(42); ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, s, s); for (let i = 0; i < 9000; i++) { const g = 90 + Math.floor(r() * 90); ctx.fillStyle = `rgb(${g},${g},${g})`; ctx.fillRect(r() * s, r() * s, 2 + r() * 5, 2 + r() * 5); } ctx.strokeStyle = 'rgba(60,60,60,0.5)'; for (let i = 0; i < 14; i++) { ctx.beginPath(); let x = r() * s, y = r() * s; ctx.moveTo(x, y); for (let j = 0; j < 6; j++) { x += (r() - 0.5) * 140; y += (r() - 0.5) * 140; ctx.lineTo(x, y); } ctx.stroke(); } }); break;
    case 'brick': canvas = makeCanvas(S, (ctx, s) => { ctx.fillStyle = '#b8a894'; ctx.fillRect(0, 0, s, s); const bh = s / 10, bw = s / 4; const r = rnd(7); for (let row = 0; row < 10; row++) { const off = row % 2 ? bw / 2 : 0; for (let col = -1; col < 5; col++) { const shade = 120 + Math.floor(r() * 50); ctx.fillStyle = `rgb(${shade + 40},${Math.floor(shade * 0.55)},${Math.floor(shade * 0.42)})`; ctx.fillRect(col * bw + off + 3, row * bh + 3, bw - 6, bh - 6); } } }); break;
    case 'wood': canvas = makeCanvas(S, (ctx, s) => { ctx.fillStyle = '#9a6a3d'; ctx.fillRect(0, 0, s, s); const r = rnd(11); for (let i = 0; i < 60; i++) { const y = r() * s; ctx.strokeStyle = `rgba(${70 + r() * 40},${40 + r() * 25},15,${0.25 + r() * 0.4})`; ctx.lineWidth = 1 + r() * 3; ctx.beginPath(); ctx.moveTo(0, y); for (let x = 0; x <= s; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.02 + i) * 4); ctx.stroke(); } }); break;
    case 'windows': canvas = makeCanvas(S, (ctx, s) => { ctx.fillStyle = '#5b6672'; ctx.fillRect(0, 0, s, s); const r = rnd(3); const cols = 6, rows = 10; for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const lit = r() > 0.45; ctx.fillStyle = lit ? '#ffd97a' : '#22303e'; ctx.fillRect(10 + x * (s - 20) / cols, 10 + y * (s - 20) / rows, (s - 20) / cols - 14, (s - 20) / rows - 14); } }); break;
    case 'road': canvas = makeCanvas(S, (ctx, s) => { ctx.fillStyle = '#2b2f36'; ctx.fillRect(0, 0, s, s); ctx.fillStyle = '#e8e8e8'; ctx.fillRect(0, s * 0.06, s, 6); ctx.fillRect(0, s * 0.92, s, 6); ctx.fillStyle = '#facc15'; for (let x = 0; x < s; x += 64) ctx.fillRect(x, s / 2 - 4, 36, 8); }); break;
    default: return null;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(scale, scale);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}
export function customTextureFromDataUrl(dataUrl: string): THREE.Texture {
  let hash = 0; for (let i = 0; i < dataUrl.length; i += 97) hash = (hash * 33 + dataUrl.charCodeAt(i)) | 0;
  const key = 'custom_' + hash + '_' + dataUrl.length + '_' + dataUrl.slice(-96);
  if (cache.has(key)) return cache.get(key)!;
  const img = new Image();
  const tex = new THREE.CanvasTexture(document.createElement('canvas'));
  img.onload = () => {
    const c = tex.image as HTMLCanvasElement;
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d')!; ctx.drawImage(img, 0, 0);
    tex.needsUpdate = true;
  };
  img.src = dataUrl;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}
export function gradientEquirectTexture(top: string, mid: string, bottom: string, sunColor?: string): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, top); g.addColorStop(0.55, mid); g.addColorStop(1, bottom);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 512);
  if (sunColor) { const rg = ctx.createRadialGradient(300, 190, 5, 300, 190, 160); rg.addColorStop(0, sunColor); rg.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = rg; ctx.fillRect(0, 0, 1024, 512); }
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
export function noteSpriteTexture(text: string): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(0,0,0,0.82)'; ctx.beginPath(); ctx.roundRect(6, 6, 500, 148, 24); ctx.fill();
  ctx.strokeStyle = '#f97316'; ctx.lineWidth = 5; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 44px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const words = text.split(' '); let line = ''; let lines: string[] = [];
  for (const w of words) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > 470) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line); lines = lines.slice(0, 3);
  lines.forEach((l, i) => ctx.fillText(l, 256, 80 + (i - (lines.length - 1) / 2) * 52));
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
