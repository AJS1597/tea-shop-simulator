import * as THREE from 'three';
import { ITEM_DEFS, PACKS, PACK_IDS, INGREDIENTS } from '../game/config';
import type { PlacedItem, PlotState, PackId } from '../game/types';
import { copy } from '../ui/copy';
import {
  contactShadowMaterial,
  markShadows,
  pbrMaterial,
  paperMaterial,
  screenMaterial,
  texturedRugMaterial,
  type PbrOptions,
} from './materials';

const textureCache = new Map<string, THREE.CanvasTexture>();

export function canvasTexture(
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const hit = textureCache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  textureCache.set(key, tex);
  return tex;
}

export function textTexture(
  text: string,
  opts: { w?: number; h?: number; bg?: string; fg?: string; size?: number; bold?: boolean; border?: string } = {},
): THREE.CanvasTexture {
  const w = opts.w ?? 256;
  const h = opts.h ?? 128;
  const bg = opts.bg ?? '#f6ecd8';
  const fg = opts.fg ?? '#2e2921';
  const size = opts.size ?? Math.floor(h * 0.46);
  const bold = opts.bold ?? true;
  const border = opts.border ?? '';
  const key = `txt:${text}:${w}:${h}:${bg}:${fg}:${size}:${bold}:${border}`;
  return canvasTexture(key, w, h, (ctx) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = Math.max(2, h * 0.05);
      ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
    }
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${bold ? '700' : '500'} ${size}px Georgia, 'Times New Roman', serif`;
    const lines = text.split('\n');
    const lh = size * 1.15;
    const startY = h / 2 - ((lines.length - 1) * lh) / 2;
    lines.forEach((line, i) => {
      ctx.fillText(line, w / 2, startY + i * lh, w * 0.9);
    });
  });
}

export function woodTexture(): THREE.CanvasTexture {
  return canvasTexture('wood-floor', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c99d66';
    ctx.fillRect(0, 0, w, h);
    const plankH = 32;
    for (let row = 0; row < h / plankH; row++) {
      const y = row * plankH;
      ctx.fillStyle = row % 2 === 0 ? '#c69860' : '#cda16b';
      ctx.fillRect(0, y, w, plankH);
      ctx.fillStyle = '#a87b4a';
      ctx.fillRect(0, y, w, 2);
      const offset = (row % 3) * 70;
      for (let x = offset; x < w; x += 128) {
        ctx.fillRect(x, y, 2, plankH);
      }
      ctx.fillStyle = 'rgba(122, 82, 42, 0.18)';
      ctx.fillRect(18, y + 9 + (row % 2) * 6, 54, 2);
      ctx.fillRect(148, y + 19 - (row % 2) * 4, 70, 2);
    }
  });
}

export function backFloorTexture(): THREE.CanvasTexture {
  return canvasTexture('back-floor', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#b9ad98';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#a99c85';
    for (let y = 0; y < h; y += 64) {
      for (let x = 0; x < w; x += 64) {
        if ((x / 64 + y / 64) % 2 === 0) ctx.fillRect(x, y, 64, 64);
      }
    }
    ctx.strokeStyle = '#958872';
    ctx.lineWidth = 2;
    for (let i = 0; i <= w; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(w, i);
      ctx.stroke();
    }
  });
}

export function rugTexture(): THREE.CanvasTexture {
  return canvasTexture('rug', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c97b56';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#f1dfbf';
    ctx.lineWidth = 12;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.strokeStyle = '#3f7770';
    ctx.lineWidth = 5;
    ctx.strokeRect(40, 40, w - 80, h - 80);
    ctx.fillStyle = '#f1dfbf';
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const cx = 78 + i * 50;
        const cy = 78 + j * 50;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 13);
        ctx.lineTo(cx + 13, cy);
        ctx.lineTo(cx, cy + 13);
        ctx.lineTo(cx - 13, cy);
        ctx.closePath();
        ctx.fill();
      }
    }
  });
}

export function expansionTexture(): THREE.CanvasTexture {
  return canvasTexture('expansion', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#d9cfbd';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#bfb29c';
    ctx.lineWidth = 18;
    for (let i = -h; i < w + h; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(251,245,231,0.9)';
    ctx.fillRect(w / 2 - 170, h / 2 - 34, 340, 68);
    ctx.fillStyle = '#5d5344';
    ctx.font = "700 40px Georgia, 'Times New Roman', serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(copy.world3d.expansion, w / 2, h / 2 + 2);
  });
}

const geometryCache = new Map<string, THREE.BufferGeometry>();
const contactGeo = new THREE.CircleGeometry(1, 24);

function cachedBox(w: number, h: number, d: number): THREE.BufferGeometry {
  const key = `b:${w}:${h}:${d}`;
  let g = geometryCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    geometryCache.set(key, g);
  }
  return g;
}

function cachedCyl(rt: number, rb: number, h: number, seg: number): THREE.BufferGeometry {
  const key = `c:${rt}:${rb}:${h}:${seg}`;
  let g = geometryCache.get(key);
  if (!g) {
    g = new THREE.CylinderGeometry(rt, rb, h, seg);
    geometryCache.set(key, g);
  }
  return g;
}

function cachedSphere(r: number, ws: number, hs: number): THREE.BufferGeometry {
  const key = `s:${r}:${ws}:${hs}`;
  let g = geometryCache.get(key);
  if (!g) {
    g = new THREE.SphereGeometry(r, ws, hs);
    geometryCache.set(key, g);
  }
  return g;
}

function cachedCone(r: number, h: number, seg: number): THREE.BufferGeometry {
  const key = `k:${r}:${h}:${seg}`;
  let g = geometryCache.get(key);
  if (!g) {
    g = new THREE.ConeGeometry(r, h, seg);
    geometryCache.set(key, g);
  }
  return g;
}

function lambert(color: string | number, extra: PbrOptions = {}): THREE.MeshStandardMaterial {
  return pbrMaterial(color, extra);
}

function box(
  w: number,
  h: number,
  d: number,
  color: string | number,
  x: number,
  y: number,
  z: number,
  extra: PbrOptions = {},
): THREE.Mesh {
  const m = new THREE.Mesh(cachedBox(w, h, d), lambert(color, extra));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function cyl(
  rt: number,
  rb: number,
  h: number,
  color: string | number,
  x: number,
  y: number,
  z: number,
  seg = 12,
  extra: PbrOptions = {},
): THREE.Mesh {
  const m = new THREE.Mesh(cachedCyl(rt, rb, h, seg), lambert(color, extra));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function sph(
  r: number,
  color: string | number,
  x: number,
  y: number,
  z: number,
  ws = 10,
  hs = 8,
  extra: PbrOptions = {},
): THREE.Mesh {
  const m = new THREE.Mesh(cachedSphere(r, ws, hs), lambert(color, extra));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function cone(r: number, h: number, color: string | number, x: number, y: number, z: number, seg = 10): THREE.Mesh {
  const m = new THREE.Mesh(cachedCone(r, h, seg), lambert(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function blobShadow(w: number, d: number, radiusScale = 0.62): THREE.Mesh {
  const m = new THREE.Mesh(contactGeo, contactShadowMaterial());
  m.rotation.x = -Math.PI / 2;
  m.scale.set(w * radiusScale, d * radiusScale, 1);
  m.position.y = 0.026;
  m.userData.contactShadow = true;
  m.userData.noShadow = true;
  m.renderOrder = 2;
  return m;
}

function plaque(text: string, w: number, h: number, x: number, y: number, z: number, bg = '#f6ecd8', fg = '#2e2921'): THREE.Mesh {
  const tex = textTexture(text, { w: 256, h: 128, bg, fg, size: 58 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), paperMaterial(tex));
  m.position.set(x, y, z);
  m.userData.noShadow = true;
  return m;
}

function buildShelfPacks(g: THREE.Group, item: PlacedItem): void {
  const packs: PackId[] = [];
  for (const id of PACK_IDS) {
    const n = item.shelf[id] ?? 0;
    for (let i = 0; i < n && packs.length < 12; i++) packs.push(id);
  }
  // shelf boards at y 0.38, 0.92, 1.46; display on lower two boards
  const rows = [0.48, 1.02];
  packs.forEach((pack, idx) => {
    const row = Math.floor(idx / 6);
    const col = idx % 6;
    const x = -0.74 + col * 0.295;
    const y = rows[row] ?? 1.56;
    const color = PACKS[pack].color;
    g.add(box(0.24, 0.2, 0.24, color, x, y, 0.02));
    const label = plaque(copy.world3d.tea, 0.2, 0.1, x, y + 0.005, 0.148, '#fbf3df', '#3a3127');
    g.add(label);
  });
}

function buildTeaBar(g: THREE.Group, item: PlacedItem): void {
  g.add(blobShadow(1.95, 0.95, 0.56));
  g.add(box(1.9, 0.88, 0.82, '#e6cba1', 0, 0.44, 0));
  g.add(box(1.98, 0.1, 0.9, '#a9713f', 0, 0.93, 0));
  g.add(box(1.9, 0.12, 0.84, '#3f7770', 0, 0.06, 0));
  // kettle
  g.add(cyl(0.19, 0.22, 0.3, '#4d5c63', -0.62, 1.14, -0.1));
  g.add(cyl(0.07, 0.09, 0.15, '#4d5c63', -0.42, 1.18, -0.1));
  g.add(box(0.17, 0.04, 0.05, '#4d5c63', -0.82, 1.2, -0.1));
  g.add(sph(0.045, '#9b6b3f', -0.62, 1.31, -0.1, 8, 6));
  // cups
  for (let i = 0; i < 3; i++) {
    g.add(cyl(0.065, 0.05, 0.09, '#f8f2e2', -0.18 + i * 0.17, 1.03, 0.14));
  }
  // bowl
  g.add(cyl(0.2, 0.14, 0.12, '#3f7770', 0.12, 1.04, -0.12));
  const bowlTop = cyl(0.17, 0.17, 0.02, '#66a39c', 0.12, 1.105, -0.12);
  g.add(bowlTop);
  // brewing stand with spout
  g.add(box(0.32, 0.5, 0.26, '#b9b3a5', 0.72, 1.23, -0.18));
  g.add(box(0.14, 0.1, 0.14, '#4d5c63', 0.72, 1.53, -0.18));
  g.add(cyl(0.035, 0.035, 0.22, '#4d5c63', 0.72, 1.33, 0.08));
  g.children[g.children.length - 1].rotation.x = Math.PI / 2.4;
  // pickup rack tray on the front edge
  g.add(box(0.7, 0.05, 0.18, '#c58b52', 0.0, 0.58, 0.5));
  g.add(box(0.62, 0.04, 0.14, '#8a653f', 0.0, 0.62, 0.5));
  if (item.modules.autoBrewer) {
    g.add(box(0.38, 0.34, 0.3, '#2f6b6e', 0.38, 1.15, -0.14));
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.26, 0.16),
      screenMaterial(textTexture(copy.world3d.auto, { bg: '#d7efe9', fg: '#1f4b4c', size: 64 })),
    );
    screen.position.set(0.38, 1.17, 0.024);
    screen.userData.noShadow = true;
    g.add(screen);
    g.add(cyl(0.025, 0.025, 0.2, '#2f6b6e', 0.38, 1.42, -0.14));
  }
}

function buildCashier(g: THREE.Group, item: PlacedItem): void {
  g.add(blobShadow(0.95, 0.8, 0.62));
  g.add(box(0.88, 0.92, 0.68, '#e9d3ad', 0, 0.46, 0));
  g.add(box(0.94, 0.09, 0.74, '#a9713f', 0, 0.95, 0));
  g.add(box(0.88, 0.1, 0.7, '#3f7770', 0, 0.05, 0));
  // register
  g.add(box(0.38, 0.24, 0.2, '#4d5c63', 0.12, 1.12, -0.08));
  const screenTex = item.modules.autoCashier
    ? textTexture(copy.world3d.auto, { bg: '#d7efe9', fg: '#1f4b4c', size: 64 })
    : textTexture(copy.world3d.pay, { bg: '#f6ecd8', fg: '#3a3127', size: 64 });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.16), screenMaterial(screenTex));
  screen.position.set(0.12, 1.16, 0.058);
  screen.rotation.x = -0.22;
  screen.userData.noShadow = true;
  g.add(screen);
  // card reader
  g.add(box(0.16, 0.05, 0.2, '#2f6b6e', -0.24, 1.02, 0.16));
  g.add(box(0.12, 0.12, 0.05, '#4d5c63', -0.24, 1.08, 0.2));
  if (item.modules.autoCashier) {
    g.add(box(0.38, 0.05, 0.24, '#6fc3b6', 0.12, 1.26, -0.08));
  }
}

function buildTable(g: THREE.Group): void {
  g.add(blobShadow(0.95, 0.95, 0.55));
  g.add(cyl(0.44, 0.44, 0.08, '#b77c45', 0, 0.74, 0, 16));
  g.add(cyl(0.07, 0.09, 0.7, '#8a653f', 0, 0.38, 0, 10));
  g.add(cyl(0.26, 0.3, 0.06, '#8a653f', 0, 0.03, 0, 12));
}

function buildChair(g: THREE.Group): void {
  g.add(blobShadow(0.75, 0.75, 0.62));
  g.add(box(0.56, 0.09, 0.56, '#d7b17f', 0, 0.46, 0));
  g.add(box(0.48, 0.07, 0.48, '#3f7770', 0, 0.53, 0));
  // backrest at local -Z
  g.add(box(0.56, 0.56, 0.08, '#b77c45', 0, 0.8, -0.25));
  for (const [x, z] of [
    [-0.23, -0.23],
    [0.23, -0.23],
    [-0.23, 0.23],
    [0.23, 0.23],
  ]) {
    g.add(box(0.07, 0.44, 0.07, '#8a653f', x, 0.22, z));
  }
}

function buildCouch(g: THREE.Group): void {
  g.add(blobShadow(2.0, 1.0, 0.54));
  g.add(box(1.9, 0.42, 0.82, '#3f7770', 0, 0.27, 0));
  g.add(box(1.9, 0.62, 0.2, '#346560', 0, 0.66, -0.33));
  g.add(box(0.2, 0.56, 0.84, '#346560', -0.87, 0.47, 0));
  g.add(box(0.2, 0.56, 0.84, '#346560', 0.87, 0.47, 0));
  g.add(box(0.78, 0.14, 0.64, '#6ea39a', -0.38, 0.56, 0.03));
  g.add(box(0.78, 0.14, 0.64, '#6ea39a', 0.38, 0.56, 0.03));
}

function buildBooth(g: THREE.Group): void {
  g.add(blobShadow(2.0, 2.0, 0.56));
  // table
  g.add(box(1.0, 0.08, 0.72, '#b77c45', 0, 0.76, 0));
  g.add(box(0.18, 0.7, 0.18, '#8a653f', 0, 0.37, 0));
  // two benches facing each other along z
  for (const sign of [-1, 1]) {
    g.add(box(1.75, 0.42, 0.42, '#e2c69b', 0, 0.3, sign * 0.72));
    g.add(box(1.6, 0.12, 0.36, '#c97b56', 0, 0.56, sign * 0.72));
    g.add(box(1.78, 0.85, 0.16, '#b77c45', 0, 0.88, sign * 0.92));
  }
}

function buildChopping(g: THREE.Group): void {
  g.add(blobShadow(0.95, 0.95, 0.6));
  g.add(box(0.86, 0.78, 0.86, '#d9b887', 0, 0.39, 0));
  g.add(box(0.9, 0.08, 0.9, '#b77c45', 0, 0.82, 0));
  g.add(box(0.6, 0.05, 0.44, '#e9d6ad', 0, 0.885, 0.04));
  // knife
  g.add(box(0.34, 0.03, 0.1, '#c7c9cc', 0.14, 0.93, 0.02));
  g.add(box(0.16, 0.05, 0.08, '#4d3a2b', -0.14, 0.93, 0.02));
  // greens
  g.add(sph(0.06, '#7da05b', 0.16, 0.94, -0.14, 8, 6));
  g.add(sph(0.05, '#e6bd55', -0.12, 0.93, -0.16, 8, 6));
}

function buildGrinder(g: THREE.Group): void {
  g.add(blobShadow(0.95, 0.95, 0.6));
  g.add(box(0.84, 0.7, 0.84, '#d9b887', 0, 0.35, 0));
  g.add(box(0.9, 0.08, 0.9, '#b77c45', 0, 0.74, 0));
  g.add(cyl(0.24, 0.18, 0.24, '#9a9388', 0, 0.94, 0, 14));
  g.add(cyl(0.19, 0.19, 0.03, '#7f7a70', 0, 1.06, 0, 14));
  const pestle = cyl(0.055, 0.07, 0.34, '#b0a89c', 0.12, 1.14, -0.02, 10);
  pestle.rotation.z = -0.5;
  g.add(pestle);
  g.add(sph(0.06, '#8b6d4d', -0.26, 0.83, 0.14, 8, 6));
}

function buildPress(g: THREE.Group): void {
  g.add(blobShadow(0.95, 0.95, 0.6));
  g.add(box(0.84, 0.66, 0.84, '#d9b887', 0, 0.33, 0));
  g.add(box(0.9, 0.08, 0.9, '#b77c45', 0, 0.7, 0));
  // press base and lever
  g.add(box(0.36, 0.12, 0.3, '#4d5c63', -0.1, 0.8, 0.06));
  g.add(box(0.08, 0.6, 0.1, '#4d5c63', -0.28, 0.98, 0.06));
  const lever = box(0.5, 0.08, 0.1, '#6f7d85', -0.06, 1.16, 0.06);
  lever.rotation.z = -0.35;
  g.add(lever);
  g.add(sph(0.15, '#f0cf3f', 0.26, 0.91, 0.06, 12, 8));
  g.add(cyl(0.11, 0.11, 0.17, '#f7efd0', 0.26, 0.91, 0.06, 12));
  g.add(cyl(0.07, 0.09, 0.1, '#f8f2e2', -0.02, 0.86, 0.24, 10));
}

function buildShelf(g: THREE.Group, item: PlacedItem): void {
  g.add(blobShadow(1.95, 0.95, 0.55));
  g.add(box(1.92, 0.1, 0.64, '#8a653f', 0, 0.05, 0));
  g.add(box(0.1, 1.95, 0.62, '#b77c45', -0.91, 1.02, -0.02));
  g.add(box(0.1, 1.95, 0.62, '#b77c45', 0.91, 1.02, -0.02));
  g.add(box(1.92, 0.08, 0.56, '#8a653f', 0, 1.98, -0.04));
  g.add(box(1.78, 1.85, 0.06, '#d9b887', 0, 1.02, -0.29));
  for (const y of [0.34, 0.88, 1.42]) {
    g.add(box(1.8, 0.06, 0.54, '#b77c45', 0, y, -0.02));
  }
  g.add(box(1.94, 0.12, 0.66, '#3f7770', 0, 2.06, -0.04));
  buildShelfPacks(g, item);
}

function buildStorage(g: THREE.Group): void {
  g.add(blobShadow(0.95, 0.95, 0.62));
  g.add(box(0.86, 0.74, 0.86, '#b98a55', 0, 0.37, 0));
  g.add(box(0.9, 0.09, 0.9, '#8a653f', 0, 0.78, 0));
  for (const x of [-0.3, 0.3]) {
    g.add(box(0.06, 0.74, 0.9, '#9b7244', x, 0.37, 0));
  }
  g.add(box(0.86, 0.08, 0.05, '#6f5233', 0, 0.47, 0.435));
  const label = plaque(copy.world3d.stock, 0.42, 0.21, 0, 0.25, 0.442, '#f6ecd8', '#3a3127');
  g.add(label);
  // open lid flap
  g.add(box(0.86, 0.06, 0.8, '#c99a64', 0, 0.92, -0.32));
  g.add(sph(0.11, '#7da05b', -0.16, 0.9, 0.08, 8, 6));
  g.add(sph(0.1, '#e6bd55', 0.12, 0.88, -0.02, 8, 6));
}

function buildPlant(g: THREE.Group): void {
  g.add(blobShadow(0.75, 0.75, 0.62));
  g.add(cyl(0.3, 0.2, 0.42, '#c4774d', 0, 0.21, 0, 12));
  g.add(cyl(0.27, 0.27, 0.06, '#8d5535', 0, 0.43, 0, 12));
  g.add(cyl(0.04, 0.055, 0.7, '#6b5a3e', 0, 0.78, 0, 8));
  g.add(sph(0.32, '#5f8a58', 0, 1.24, 0, 10, 8));
  g.add(sph(0.24, '#739c64', -0.24, 1.07, 0.08, 10, 8));
  g.add(sph(0.22, '#4f7b4a', 0.23, 1.12, -0.08, 10, 8));
  g.add(sph(0.2, '#6f9b5e', 0.04, 1.48, 0.03, 10, 8));
}

function buildVase(g: THREE.Group): void {
  g.add(blobShadow(0.7, 0.7, 0.6));
  g.add(box(0.5, 0.56, 0.5, '#d9b887', 0, 0.28, 0));
  g.add(box(0.56, 0.06, 0.56, '#b77c45', 0, 0.58, 0));
  g.add(cyl(0.14, 0.2, 0.42, '#c4774d', 0, 0.82, 0, 12));
  g.add(cyl(0.11, 0.13, 0.08, '#a95f3a', 0, 1.06, 0, 12));
  const flowers: [number, number, string][] = [
    [-0.1, 0.02, '#e8c22e'],
    [0.06, -0.08, '#d98a86'],
    [0.12, 0.06, '#f0e3c4'],
  ];
  for (const [x, z, c] of flowers) {
    g.add(cyl(0.015, 0.015, 0.36, '#5f8a58', x * 0.5, 1.23, z * 0.5, 6));
    g.add(sph(0.07, c, x * 1.4, 1.42, z * 1.4, 8, 6));
  }
}

function buildLamp(g: THREE.Group): void {
  g.add(blobShadow(0.65, 0.65, 0.65));
  g.add(cyl(0.26, 0.3, 0.06, '#4d5c63', 0, 0.03, 0, 14));
  g.add(cyl(0.035, 0.035, 1.5, '#6f7d85', 0, 0.79, 0, 8));
  g.add(cyl(0.26, 0.36, 0.42, '#f1d79a', 0, 1.66, 0, 14, { emissive: 0x6e5c2f, emissiveIntensity: 0.25 }));
  g.add(cyl(0.27, 0.27, 0.03, '#c9a35a', 0, 1.88, 0, 14));
}

function buildTeaset(g: THREE.Group): void {
  g.add(blobShadow(0.8, 0.8, 0.6));
  g.add(box(0.62, 0.5, 0.62, '#d9b887', 0, 0.25, 0));
  g.add(box(0.68, 0.06, 0.68, '#b77c45', 0, 0.53, 0));
  g.add(cyl(0.34, 0.34, 0.04, '#3f6f68', 0, 0.58, 0, 16));
  g.add(sph(0.17, '#3f6f68', 0, 0.78, 0, 12, 10));
  g.add(cyl(0.05, 0.08, 0.06, '#2f5752', 0, 0.98, 0, 10));
  g.add(sph(0.035, '#2f5752', 0, 1.05, 0, 8, 6));
  g.add(box(0.16, 0.06, 0.06, '#3f6f68', 0.21, 0.82, 0));
  g.add(cyl(0.06, 0.045, 0.09, '#f0e3c4', 0.21, 0.65, 0.18, 10));
  g.add(cyl(0.06, 0.045, 0.09, '#f0e3c4', -0.2, 0.65, 0.16, 10));
}

function buildFolding(g: THREE.Group): void {
  g.add(blobShadow(1.7, 0.75, 0.5));
  const panelXs = [-0.6, 0, 0.6];
  const panelRot = [0.16, 0, -0.16];
  panelXs.forEach((px, i) => {
    const panel = new THREE.Group();
    panel.position.set(px, 0, i === 1 ? 0.04 : -0.04);
    panel.rotation.y = panelRot[i];
    panel.add(box(0.56, 1.5, 0.05, '#7d5a34', 0, 0.78, 0));
    panel.add(box(0.44, 1.22, 0.065, '#efe3c8', 0, 0.8, 0));
    panel.add(box(0.56, 0.08, 0.08, '#5f4227', 0, 1.56, 0));
    panel.add(sph(0.07, '#3f6f68', 0, 1.14, 0.05, 8, 6));
    g.add(panel);
  });
}

function buildGrowPlot(g: THREE.Group, item: PlacedItem): void {
  g.add(blobShadow(0.92, 0.92, 0.62));
  g.add(box(0.9, 0.3, 0.9, '#9b7244', 0, 0.15, 0));
  g.add(box(0.96, 0.08, 0.12, '#7d5a34', 0, 0.34, -0.42));
  g.add(box(0.96, 0.08, 0.12, '#7d5a34', 0, 0.34, 0.42));
  g.add(box(0.12, 0.08, 0.96, '#7d5a34', -0.42, 0.34, 0));
  g.add(box(0.12, 0.08, 0.96, '#7d5a34', 0.42, 0.34, 0));
  g.add(box(0.8, 0.06, 0.8, '#5d4631', 0, 0.29, 0));
  const p: PlotState | null = item.plot;
  if (!p || !p.crop) return;
  const def = INGREDIENTS[p.crop];
  const leafy = def.cropColor;
  const droop = !p.watered && p.stage < 3;
  const tilt = droop ? 0.28 : 0;
  const soil = droop ? '#75604a' : p.fertilized ? '#4c3b27' : '#5d4631';
  g.add(box(0.76, 0.02, 0.76, soil, 0, 0.33, 0));
  if (p.stage === 0) {
    for (let i = 0; i < 5; i++) {
      const sx = -0.24 + (i % 3) * 0.24;
      const sz = -0.16 + Math.floor(i / 3) * 0.3;
      const sprout = cyl(0.02, 0.025, 0.16, leafy, sx, 0.41, sz, 6);
      sprout.rotation.z = tilt;
      g.add(sprout);
    }
    return;
  }
  const count = p.stage === 1 ? 3 : p.stage === 2 ? 5 : 4;
  const height = p.stage === 1 ? 0.24 : p.stage === 2 ? 0.42 : 0.5;
  for (let i = 0; i < count; i++) {
    const sx = -0.24 + (i % 3) * 0.24 + (p.stage === 3 ? 0.04 : 0);
    const sz = -0.18 + Math.floor(i / 3) * 0.34;
    const plantGroup = new THREE.Group();
    plantGroup.position.set(sx, 0.34, sz);
    plantGroup.rotation.z = tilt * (i % 2 === 0 ? 1 : -1);
    const stem = cyl(0.025, 0.04, height, '#5f8a58', 0, height / 2, 0, 7);
    plantGroup.add(stem);
    if (p.stage === 1) {
      plantGroup.add(sph(0.1, leafy, 0, height, 0, 8, 6));
    } else {
      plantGroup.add(sph(0.14, leafy, -0.09, height * 0.86, 0.02, 8, 6));
      plantGroup.add(sph(0.14, leafy, 0.1, height * 0.9, -0.03, 8, 6));
      plantGroup.add(sph(0.12, leafy, 0, height + 0.08, 0.02, 8, 6));
    }
    if (p.stage === 3) {
      plantGroup.add(sph(0.09, p.crop === 'lemon' ? '#f0cf3f' : def.cropColor, 0.04, height * 0.62, 0.12, 8, 6));
      if (p.crop === 'chamomile' || p.crop === 'peppermint') {
        plantGroup.add(sph(0.055, p.crop === 'chamomile' ? '#f8efe0' : '#b784d6', -0.08, height * 0.98, 0.08, 8, 6));
      }
    }
    g.add(plantGroup);
  }
}

function buildAutoOrder(g: THREE.Group): void {
  g.add(blobShadow(0.8, 0.65, 0.62));
  g.add(box(0.62, 1.42, 0.46, '#3f7770', 0, 0.71, 0));
  g.add(box(0.7, 0.12, 0.54, '#2f5a55', 0, 1.46, 0));
  g.add(box(0.74, 0.08, 0.58, '#4d5c63', 0, 0.04, 0));
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.46, 0.62),
    screenMaterial(textTexture(copy.world3d.autoOrder, { bg: '#f6ecd8', fg: '#244340', size: 60 })),
  );
  screen.position.set(0, 0.98, 0.238);
  screen.userData.noShadow = true;
  g.add(screen);
  g.add(box(0.3, 0.14, 0.08, '#d9b887', 0, 0.52, 0.25));
  for (let i = 0; i < 3; i++) g.add(box(0.05, 0.03, 0.02, '#e8c22e', -0.08 + i * 0.08, 0.52, 0.3));
  g.add(cyl(0.02, 0.02, 0.34, '#4d5c63', 0.2, 1.68, -0.1, 6));
  g.add(sph(0.045, '#c97b56', 0.2, 1.87, -0.1, 8, 6));
}

function buildBotDock(g: THREE.Group, accent: string): void {
  g.add(blobShadow(0.88, 0.88, 0.6));
  g.add(box(0.8, 0.12, 0.8, '#4d5c63', 0, 0.06, 0));
  g.add(box(0.7, 0.04, 0.7, accent, 0, 0.13, 0));
  for (const [x, z] of [
    [-0.34, -0.34],
    [0.34, -0.34],
    [-0.34, 0.34],
    [0.34, 0.34],
  ]) {
    g.add(cyl(0.04, 0.05, 0.24, '#6f7d85', x, 0.14, z, 8));
  }
  g.add(box(0.32, 0.03, 0.08, '#f0cf3f', 0, 0.16, 0.26));
}

function buildPrepRobot(g: THREE.Group): void {
  g.add(blobShadow(1.95, 0.95, 0.56));
  g.add(box(1.84, 0.86, 0.8, '#d7d0c0', 0, 0.43, 0));
  g.add(box(1.9, 0.09, 0.86, '#6f7d85', 0, 0.9, 0));
  g.add(box(1.82, 0.12, 0.82, '#2f6b6e', 0, 0.06, 0));
  // robot arm
  g.add(cyl(0.11, 0.14, 0.26, '#4d5c63', -0.52, 1.08, -0.06, 10));
  const arm1 = box(0.12, 0.56, 0.12, '#6f7d85', -0.4, 1.38, -0.02);
  arm1.rotation.z = -0.55;
  g.add(arm1);
  const arm2 = box(0.5, 0.1, 0.1, '#6f7d85', -0.06, 1.6, 0.04);
  arm2.rotation.z = 0.18;
  g.add(arm2);
  g.add(box(0.16, 0.12, 0.16, '#2f6b6e', 0.22, 1.56, 0.04));
  // tray and prepped pieces
  g.add(box(0.78, 0.06, 0.44, '#c58b52', 0.46, 0.97, 0.1));
  g.add(sph(0.07, '#7da05b', 0.28, 1.03, 0.12, 8, 6));
  g.add(sph(0.065, '#e6bd55', 0.46, 1.03, 0.06, 8, 6));
  g.add(sph(0.06, '#f0cf3f', 0.62, 1.03, 0.13, 8, 6));
  // screen
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.34, 0.22),
    screenMaterial(textTexture(copy.world3d.prep, { bg: '#d7efe9', fg: '#1f4b4c', size: 64 })),
  );
  screen.position.set(0.58, 0.52, 0.408);
  screen.userData.noShadow = true;
  g.add(screen);
}

function buildItemVisual(item: PlacedItem): THREE.Group {
  const g = new THREE.Group();
  switch (item.type) {
    case 'teabar':
      buildTeaBar(g, item);
      break;
    case 'cashier':
      buildCashier(g, item);
      break;
    case 'table':
      buildTable(g);
      break;
    case 'chair':
      buildChair(g);
      break;
    case 'couch':
      buildCouch(g);
      break;
    case 'booth':
      buildBooth(g);
      break;
    case 'chopping':
      buildChopping(g);
      break;
    case 'grinder':
      buildGrinder(g);
      break;
    case 'press':
      buildPress(g);
      break;
    case 'shelf':
      buildShelf(g, item);
      break;
    case 'storage':
      buildStorage(g);
      break;
    case 'growplot':
      buildGrowPlot(g, item);
      break;
    case 'plant':
      buildPlant(g);
      break;
    case 'vase':
      buildVase(g);
      break;
    case 'lamp':
      buildLamp(g);
      break;
    case 'teaset':
      buildTeaset(g);
      break;
    case 'folding':
      buildFolding(g);
      break;
    case 'rug': {
      const tex = rugTexture();
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.94, 1.94), texturedRugMaterial(tex));
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.018;
      m.receiveShadow = true;
      m.userData.noShadow = true;
      g.add(m);
      break;
    }
    case 'autoorder':
      buildAutoOrder(g);
      break;
    case 'stockbot':
      buildBotDock(g, '#e8c22e');
      break;
    case 'serverbot':
      buildBotDock(g, '#6fc3b6');
      break;
    case 'gardenbot':
      buildBotDock(g, '#8fbf8a');
      break;
    case 'preprobot':
      buildPrepRobot(g);
      break;
    default:
      g.add(box(0.8, 0.8, 0.8, '#b98a55', 0, 0.4, 0));
      break;
  }
  let hasContactShadow = false;
  g.traverse((o) => {
    if (o.userData.contactShadow) hasContactShadow = true;
  });
  if (!hasContactShadow && item.type !== 'rug') {
    const def = ITEM_DEFS[item.type];
    if (def) g.add(blobShadow(def.w * 0.96, def.d * 0.96, 0.62));
  }
  markShadows(g);
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.userData.hit = { type: 'item', uid: item.uid };
    }
  });
  return g;
}

export function itemVisualSignature(item: PlacedItem): string {
  const def = ITEM_DEFS[item.type];
  const shelf = PACK_IDS.map((p) => item.shelf[p] ?? 0).join(',');
  const plot = item.plot ? `${item.plot.crop ?? ''}:${item.plot.stage}:${item.plot.watered ? 1 : 0}:${item.plot.fertilized ? 1 : 0}` : '';
  return `${item.type}:${def.w}x${def.d}:${item.modules.autoBrewer ? 1 : 0}:${item.modules.autoCashier ? 1 : 0}:${shelf}:${plot}`;
}

export interface BuiltItem {
  group: THREE.Group;
  signature: string;
}

export function buildItem(item: PlacedItem): BuiltItem {
  const group = buildItemVisual(item);
  return { group, signature: itemVisualSignature(item) };
}

// ---------------------------------------------------------------------------
// Character and bot meshes
// ---------------------------------------------------------------------------

const SHIRTS = ['#c97b56', '#3f7770', '#d9a441', '#7a6ea8', '#5f8a58', '#b85c6b', '#4f7a9a', '#a9713f'];
const PANTS = ['#4a463f', '#5a5148', '#3f4d5a', '#56483c', '#454b40', '#4d4352', '#3d4f57', '#5b4a3a'];
const SKINS = ['#f1c9a5', '#e0b088', '#c98f66', '#f6d7ba', '#a8704f', '#d9a67e', '#eec3a0', '#8d5f43'];
const HAIRS = ['#3a2a1e', '#5a3a24', '#1f1c19', '#8a5a32', '#6b4a2e', '#c9a35a', '#2e2921', '#4d3a2b'];

export function buildCustomer(colorIndex: number): THREE.Group {
  const idx = ((colorIndex % 8) + 8) % 8;
  const g = new THREE.Group();
  const shadow = new THREE.Mesh(contactGeo, contactShadowMaterial());
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(0.55, 0.55, 1);
  shadow.position.y = 0.024;
  shadow.userData.noShadow = true;
  shadow.renderOrder = 2;
  g.add(shadow);
  // legs
  g.add(cyl(0.07, 0.075, 0.44, PANTS[idx], -0.09, 0.25, 0, 8, { surface: 'fabric' }));
  g.add(cyl(0.07, 0.075, 0.44, PANTS[idx], 0.09, 0.25, 0, 8, { surface: 'fabric' }));
  // body
  g.add(cyl(0.2, 0.24, 0.52, SHIRTS[idx], 0, 0.74, 0, 10, { surface: 'fabric' }));
  // arms
  const armL = cyl(0.055, 0.06, 0.42, SHIRTS[idx], -0.27, 0.76, 0, 8, { surface: 'fabric' });
  armL.rotation.z = 0.2;
  g.add(armL);
  const armR = cyl(0.055, 0.06, 0.42, SHIRTS[idx], 0.27, 0.76, 0, 8, { surface: 'fabric' });
  armR.rotation.z = -0.2;
  g.add(armR);
  // head
  g.add(sph(0.18, SKINS[idx], 0, 1.18, 0, 12, 10, { surface: 'skin' }));
  // hair cap
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.19, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    pbrMaterial(HAIRS[idx], { surface: 'fabric' }),
  );
  hair.position.set(0, 1.21, 0);
  hair.castShadow = true;
  hair.receiveShadow = true;
  g.add(hair);
  markShadows(g);
  return g;
}

export function buildBot(kind: 'stockbot' | 'serverbot' | 'gardenbot'): THREE.Group {
  const g = new THREE.Group();
  const accent = kind === 'stockbot' ? '#e8c22e' : kind === 'serverbot' ? '#6fc3b6' : '#8fbf8a';
  const shadow = new THREE.Mesh(contactGeo, contactShadowMaterial());
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(0.48, 0.48, 1);
  shadow.position.y = 0.024;
  shadow.userData.noShadow = true;
  shadow.renderOrder = 2;
  g.add(shadow);
  // wheels
  g.add(cyl(0.08, 0.08, 0.07, '#2e2921', -0.2, 0.09, 0.16, 8));
  g.add(cyl(0.08, 0.08, 0.07, '#2e2921', 0.2, 0.09, 0.16, 8));
  g.add(cyl(0.08, 0.08, 0.07, '#2e2921', -0.2, 0.09, -0.16, 8));
  g.add(cyl(0.08, 0.08, 0.07, '#2e2921', 0.2, 0.09, -0.16, 8));
  // body
  g.add(box(0.5, 0.36, 0.44, '#d7d0c0', 0, 0.3, 0));
  g.add(box(0.54, 0.08, 0.48, accent, 0, 0.46, 0));
  g.add(sph(0.055, '#2e2921', -0.14, 0.36, 0.24, 8, 6));
  g.add(sph(0.055, '#2e2921', 0.14, 0.36, 0.24, 8, 6));
  g.add(cyl(0.015, 0.015, 0.24, '#4d5c63', 0.16, 0.6, -0.12, 6));
  g.add(sph(0.04, accent, 0.16, 0.74, -0.12, 8, 6));
  if (kind === 'serverbot') {
    g.add(box(0.44, 0.05, 0.3, '#c58b52', 0, 0.53, 0.02));
    g.add(cyl(0.07, 0.055, 0.11, '#f8f2e2', 0, 0.6, 0.05, 10));
  }
  if (kind === 'gardenbot') {
    g.add(cyl(0.08, 0.1, 0.2, '#3f7770', 0, 0.58, -0.06, 10));
    const nozzle = cyl(0.025, 0.035, 0.26, '#3f7770', 0.16, 0.62, -0.02, 8);
    nozzle.rotation.z = -0.9;
    g.add(nozzle);
  }
  if (kind === 'stockbot') {
    g.add(box(0.3, 0.14, 0.26, '#c58b52', 0, 0.58, 0));
  }
  markShadows(g);
  return g;
}
