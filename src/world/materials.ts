import * as THREE from 'three';
import { roofTexture, sidingTexture } from './textures';

export type SurfaceKind =
  | 'wood'
  | 'plaster'
  | 'tile'
  | 'fabric'
  | 'metal'
  | 'ceramic'
  | 'foliage'
  | 'ground'
  | 'grass'
  | 'concrete'
  | 'asphalt'
  | 'paint'
  | 'skin'
  | 'paper'
  | 'leather';

export interface PbrOptions extends THREE.MeshStandardMaterialParameters {
  surface?: SurfaceKind;
  /** Multiplies the material's normal strength (defaults to the surface preset). */
  normalStrength?: number;
  /** Enables a physical clearcoat layer when set. */
  clearcoat?: number;
  clearcoatRoughness?: number;
}

let maxAnisotropy = 4;

export function setMaterialAnisotropy(value: number): void {
  maxAnisotropy = Math.max(1, Math.min(8, value));
}

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  const u = smooth(xf);
  const v = smooth(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, y * freq) * amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

const linearTextures = new Map<string, THREE.CanvasTexture>();

function linearCanvasTexture(
  key: string,
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
): THREE.CanvasTexture {
  const hit = linearTextures.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  linearTextures.set(key, tex);
  return tex;
}

interface SurfaceMaps {
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  normalScale: number;
}

const surfaceMaps = new Map<SurfaceKind, SurfaceMaps>();

function heightToNormalTexture(
  key: string,
  size: number,
  height: (u: number, v: number) => number,
  strength: number,
): THREE.CanvasTexture {
  return linearCanvasTexture(key, size, (ctx, s) => {
    const heights = new Float32Array(s * s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        heights[y * s + x] = height(x / s, y / s);
      }
    }
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const hL = heights[y * s + ((x - 1 + s) % s)];
        const hR = heights[y * s + ((x + 1) % s)];
        const hU = heights[((y - 1 + s) % s) * s + x];
        const hD = heights[((y + 1) % s) * s + x];
        const nx = (hL - hR) * strength;
        const ny = (hU - hD) * strength;
        const nz = 1;
        const len = Math.hypot(nx, ny, nz);
        const i = (y * s + x) * 4;
        img.data[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
        img.data[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
        img.data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
}

function roughnessTexture(
  key: string,
  size: number,
  rough: (u: number, v: number) => number,
): THREE.CanvasTexture {
  return linearCanvasTexture(key, size, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const v = Math.max(0, Math.min(1, rough(x / s, y / s)));
        const c = Math.round(v * 255);
        const i = (y * s + x) * 4;
        img.data[i] = c;
        img.data[i + 1] = c;
        img.data[i + 2] = c;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
}

function getSurfaceMaps(kind: SurfaceKind): SurfaceMaps {
  const hit = surfaceMaps.get(kind);
  if (hit) return hit;
  let maps: SurfaceMaps;
  switch (kind) {
    case 'wood': {
      const grain = (u: number, v: number) => {
        const warp = fbm(u * 3.2, v * 3.8, 3) * 1.8;
        const lines = Math.sin((v * 34 + warp) * Math.PI * 2) * 0.5 + 0.5;
        const fibers = fbm(u * 6 + warp * 0.3, v * 60, 2);
        const pore = hash2(Math.floor(u * 140), Math.floor(v * 52)) > 0.87 ? 0.22 : 0;
        return lines * 0.22 + fibers * 0.64 + pore;
      };
      maps = {
        normal: heightToNormalTexture('n:wood', 512, grain, 1.5),
        roughness: roughnessTexture(
          'r:wood',
          256,
          (u, v) => 0.34 + 0.17 * fbm(u * 8, v * 34, 2) + 0.05 * fbm(u * 3, v * 6, 2) + 0.02 * Math.sin(v * 70),
        ),
        normalScale: 0.28,
      };
      break;
    }
    case 'tile': {
      const tileH = (u: number, v: number) => {
        const fx = (u * 4) % 1;
        const fy = (v * 4) % 1;
        const edge = Math.min(fx, 1 - fx, fy, 1 - fy);
        return edge < 0.055 ? 0 : 0.55 + fbm(u * 14, v * 14, 2) * 0.12;
      };
      maps = {
        normal: heightToNormalTexture('n:tile', 256, tileH, 1.1),
        roughness: roughnessTexture('r:tile', 128, (u, v) => {
          const fx = (u * 4) % 1;
          const fy = (v * 4) % 1;
          const grout = Math.min(fx, 1 - fx, fy, 1 - fy) < 0.055;
          return grout ? 0.86 : 0.34 + fbm(u * 10, v * 10, 2) * 0.16;
        }),
        normalScale: 0.42,
      };
      break;
    }
    case 'fabric': {
      const weave = (u: number, v: number) => {
        const warp = Math.sin(u * Math.PI * 72) * 0.5 + 0.5;
        const weft = Math.sin(v * Math.PI * 72) * 0.5 + 0.5;
        const check = (Math.floor(u * 36 + v * 36) % 2 + Math.floor(v * 36 - u * 36 + 100) % 2) % 2;
        const slub = fbm(u * 22, v * 22, 2);
        return (check ? warp : weft) * 0.32 + slub * 0.5 + fbm(u * 60, v * 60, 2) * 0.12;
      };
      maps = {
        normal: heightToNormalTexture('n:fabric', 256, weave, 1.2),
        roughness: roughnessTexture(
          'r:fabric',
          128,
          (u, v) => 0.82 + 0.1 * fbm(u * 20, v * 20, 2) + 0.04 * Math.sin(v * 120),
        ),
        normalScale: 0.34,
      };
      break;
    }
    case 'metal': {
      const brushed = (u: number, v: number) =>
        fbm(u * 2.2, v * 70, 2) * 0.55 + fbm(u * 10, v * 8, 2) * 0.16 + (Math.abs(Math.sin(v * 160 + u * 3)) > 0.985 ? 0.2 : 0);
      maps = {
        normal: heightToNormalTexture('n:metal', 512, brushed, 0.9),
        roughness: roughnessTexture(
          'r:metal',
          256,
          (u, v) => 0.18 + 0.16 * fbm(u * 2, v * 60, 2) + 0.05 * fbm(u * 12, v * 12, 2),
        ),
        normalScale: 0.2,
      };
      break;
    }
    case 'ceramic': {
      const glaze = (u: number, v: number) =>
        fbm(u * 3, v * 3, 2) * 0.18 + Math.sin((u + v) * 42) * 0.035 + fbm(u * 12, v * 12, 2) * 0.04;
      maps = {
        normal: heightToNormalTexture('n:ceramic', 128, glaze, 0.9),
        roughness: roughnessTexture(
          'r:ceramic',
          128,
          (u, v) => 0.16 + 0.12 * fbm(u * 6, v * 6, 2) + 0.05 * Math.sin(v * 26),
        ),
        normalScale: 0.1,
      };
      break;
    }
    case 'foliage': {
      const leaves = (u: number, v: number) => {
        const clump = fbm(u * 9, v * 9, 3);
        const detail = Math.abs(Math.sin((u * 22 + fbm(u * 5, v * 5, 2) * 4) * Math.PI));
        const vein = Math.abs(Math.sin((u * 9 + v * 3) * Math.PI)) * 0.14;
        return clump * 0.58 + detail * 0.22 + vein;
      };
      maps = {
        normal: heightToNormalTexture('n:foliage', 256, leaves, 1.5),
        roughness: roughnessTexture(
          'r:foliage',
          128,
          (u, v) => 0.62 + 0.18 * fbm(u * 8, v * 8, 2) + 0.04 * Math.sin(v * 60),
        ),
        normalScale: 0.32,
      };
      break;
    }
    case 'ground': {
      const soil = (u: number, v: number) =>
        fbm(u * 10, v * 10, 3) * 0.65 + valueNoise(u * 45, v * 45) * 0.2;
      maps = {
        normal: heightToNormalTexture('n:ground', 128, soil, 2.0),
        roughness: roughnessTexture('r:ground', 64, (u, v) => 0.84 + 0.12 * fbm(u * 10, v * 10, 2)),
        normalScale: 0.5,
      };
      break;
    }
    case 'grass': {
      const blades = (u: number, v: number) =>
        fbm(u * 18, v * 18, 3) * 0.4 + hash2(Math.floor(u * 90), Math.floor(v * 90)) * 0.22;
      maps = {
        normal: heightToNormalTexture('n:grass', 128, blades, 1.5),
        roughness: roughnessTexture('r:grass', 64, (u, v) => 0.82 + 0.1 * fbm(u * 10, v * 10, 2)),
        normalScale: 0.32,
      };
      break;
    }
    case 'concrete': {
      const slab = (u: number, v: number) => {
        const fx = (u * 2) % 1;
        const edge = Math.min(fx, 1 - fx);
        return edge < 0.018 ? -0.35 : fbm(u * 12, v * 12, 3) * 0.45 + fbm(u * 35, v * 35, 2) * 0.18;
      };
      maps = {
        normal: heightToNormalTexture('n:concrete', 128, slab, 1.1),
        roughness: roughnessTexture(
          'r:concrete',
          64,
          (u, v) => 0.72 + 0.18 * fbm(u * 14, v * 14, 2),
        ),
        normalScale: 0.28,
      };
      break;
    }
    case 'asphalt': {
      const grit = (u: number, v: number) =>
        fbm(u * 24, v * 24, 3) * 0.55 + hash2(Math.floor(u * 90), Math.floor(v * 90)) * 0.35;
      maps = {
        normal: heightToNormalTexture('n:asphalt', 128, grit, 2.2),
        roughness: roughnessTexture(
          'r:asphalt',
          64,
          (u, v) => 0.68 + 0.2 * fbm(u * 15, v * 15, 2),
        ),
        normalScale: 0.4,
      };
      break;
    }
    case 'paint': {
      const coat = (u: number, v: number) => fbm(u * 5, v * 5, 2) * 0.25 + fbm(u * 16, v * 16, 2) * 0.08;
      maps = {
        normal: heightToNormalTexture('n:paint', 128, coat, 0.8),
        roughness: roughnessTexture(
          'r:paint',
          128,
          (u, v) => 0.34 + 0.14 * fbm(u * 8, v * 8, 2) + 0.04 * Math.sin(v * 18),
        ),
        normalScale: 0.08,
      };
      break;
    }
    case 'skin': {
      const pores = (u: number, v: number) => fbm(u * 22, v * 22, 2) * 0.3;
      maps = {
        normal: heightToNormalTexture('n:skin', 128, pores, 0.7),
        roughness: roughnessTexture('r:skin', 64, (u, v) => 0.48 + 0.14 * fbm(u * 8, v * 8, 2)),
        normalScale: 0.07,
      };
      break;
    }
    case 'leather': {
      const grain = (u: number, v: number) =>
        fbm(u * 26, v * 26, 3) * 0.65 + valueNoise(u * 70, v * 70) * 0.22;
      maps = {
        normal: heightToNormalTexture('n:leather', 128, grain, 1.0),
        roughness: roughnessTexture('r:leather', 64, (u, v) => 0.38 + 0.18 * fbm(u * 14, v * 14, 2)),
        normalScale: 0.16,
      };
      break;
    }
    case 'paper': {
      const fiber = (u: number, v: number) =>
        fbm(u * 15, v * 15, 3) * 0.4 + Math.abs(Math.sin(v * 50 + fbm(u * 4, v * 4, 2) * 5)) * 0.05;
      maps = {
        normal: heightToNormalTexture('n:paper', 128, fiber, 0.9),
        roughness: roughnessTexture('r:paper', 64, (u, v) => 0.7 + 0.16 * fbm(u * 10, v * 10, 2)),
        normalScale: 0.1,
      };
      break;
    }
    case 'plaster':
    default: {
      const trowel = (u: number, v: number) => Math.sin((u * 4 + Math.sin(v * 5) * 0.7) * Math.PI) * 0.05;
      const stucco = (u: number, v: number) =>
        fbm(u * 8, v * 8, 3) * 0.55 + fbm(u * 28, v * 28, 2) * 0.25 + trowel(u, v);
      maps = {
        normal: heightToNormalTexture('n:plaster', 512, stucco, 0.85),
        roughness: roughnessTexture(
          'r:plaster',
          256,
          (u, v) => 0.8 + 0.14 * fbm(u * 7, v * 7, 2),
        ),
        normalScale: 0.16,
      };
      break;
    }
  }
  surfaceMaps.set(kind, maps);
  return maps;
}

function normalizeColor(color: string | number): string {
  if (typeof color === 'string') return color.toLowerCase();
  return `#${color.toString(16).padStart(6, '0').toLowerCase()}`;
}

const WOOD_COLORS = new Set([
  '#b77c45', '#8a653f', '#a9713f', '#c99d66', '#c58b52', '#d9b887', '#976138',
  '#9b7244', '#7d5a34', '#5f4227', '#c69860', '#cda16b', '#a87b4a', '#c99a64',
  '#e8d7b0', '#b98a55', '#d7b17f', '#e2c69b', '#e9d3ad', '#c4774d', '#b98a55',
  '#ddb887', '#cfa06c', '#b58352',
]);
const METAL_COLORS = new Set([
  '#4d5c63', '#6f7d85', '#b9b3a5', '#9a9388', '#c7c9cc', '#7f7a70', '#b0a89c',
  '#e3c06a', '#9ba2a6', '#d7d0c0', '#e6e0d3',
]);
const CERAMIC_COLORS = new Set([
  '#f8f2e2', '#f0e3c4', '#e6e0d3', '#f7efd0', '#f1d79a', '#f6ecd8', '#d7efe9',
  '#fbf3df', '#e9d6ad', '#fffaf0',
]);
const FOLIAGE_COLORS = new Set([
  '#6c9a66', '#7ca873', '#5c8a5b', '#7da05b', '#5f8a58', '#739c64', '#4f7b4a',
  '#6f9b5e', '#8fbf8a', '#6f9b5e', '#5f8a58',
]);
const GROUND_COLORS = new Set([
  '#5d4631', '#4c3b27', '#75604a', '#8d5535', '#6b5a3e', '#d9cfbd', '#bfb29c',
]);
const FABRIC_COLORS = new Set([
  '#3f7770', '#346560', '#6ea39a', '#c97b56', '#c97b56', '#b85c6b', '#7a6ea8',
  '#4f7a9a', '#d9a441', '#e8c22e', '#a3432a',
]);
const SKIN_COLORS = new Set(['#f1c9a5', '#e0b088', '#c98f66', '#f6d7ba', '#a8704f', '#d9a67e', '#eec3a0', '#8d5f43']);
const PLASTER_COLORS = new Set(['#efe2c6', '#f2e8d4', '#ece1cc', '#9a8a6f', '#a99c85', '#b9ad98', '#958872']);

function inferSurface(color: string | number): SurfaceKind {
  const hex = normalizeColor(color);
  if (WOOD_COLORS.has(hex)) return 'wood';
  if (METAL_COLORS.has(hex)) return 'metal';
  if (CERAMIC_COLORS.has(hex)) return 'ceramic';
  if (FOLIAGE_COLORS.has(hex)) return 'foliage';
  if (GROUND_COLORS.has(hex)) return 'ground';
  if (FABRIC_COLORS.has(hex)) return 'fabric';
  if (SKIN_COLORS.has(hex)) return 'skin';
  if (PLASTER_COLORS.has(hex)) return 'plaster';
  return 'paint';
}

const materialCache = new Map<string, THREE.MeshStandardMaterial>();

export function pbrMaterial(color: string | number, opts: PbrOptions = {}): THREE.MeshStandardMaterial {
  const { surface, normalStrength, clearcoat, clearcoatRoughness, ...params } = opts;
  const kind = surface ?? inferSurface(color);
  const optionKey = Object.keys(params)
    .filter((k) => params[k as keyof THREE.MeshStandardMaterialParameters] !== undefined)
    .sort()
    .map((k) => `${k}:${String(params[k as keyof THREE.MeshStandardMaterialParameters])}`)
    .join(',');
  const key = `${normalizeColor(color)}|${kind}|${normalStrength ?? ''}|${optionKey}`;
  const hit = materialCache.get(key);
  if (hit) return hit;

  const maps = getSurfaceMaps(kind);
  const metalness =
    params.metalness !== undefined
      ? params.metalness
      : kind === 'metal'
        ? 0.84
        : kind === 'ceramic'
          ? 0.02
          : 0;
  const normalScaleValue = normalStrength ?? maps.normalScale;
  const base = {
    color,
    roughness: 1,
    metalness,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(normalScaleValue, normalScaleValue),
    roughnessMap: maps.roughness,
    envMapIntensity:
      kind === 'metal' ? 1.25 : kind === 'ceramic' ? 1.15 : kind === 'wood' ? 0.95 : 0.85,
    ...params,
  };
  const mat =
    clearcoat !== undefined
      ? new THREE.MeshPhysicalMaterial({ ...base, clearcoat, clearcoatRoughness: clearcoatRoughness ?? 0.2 })
      : new THREE.MeshStandardMaterial(base);
  mat.name = `${kind}:${normalizeColor(color)}`;
  // Plain standard materials can merge across colours at bake time by moving colour into vertex data.
  const mergeKeys = new Set(['metalness', 'roughness', 'envMapIntensity']);
  const simple =
    clearcoat === undefined &&
    params.vertexColors !== true &&
    params.map === undefined &&
    params.alphaMap === undefined &&
    params.emissive === undefined &&
    params.transparent === undefined &&
    params.alphaTest === undefined &&
    params.opacity === undefined &&
    params.side === undefined &&
    Object.keys(params).every((k) => params[k as keyof THREE.MeshStandardMaterialParameters] === undefined || mergeKeys.has(k));
  if (simple) {
    mat.userData.vcKey = `${kind}|${normalStrength ?? ''}|${optionKey}`;
    mat.userData.vc = { kind, normalStrength, params: { ...params } };
  }
  materialCache.set(key, mat);
  return mat;
}

/** Builds (or reuses) the white vertex-coloured variant of a plain surface material. */
export function vertexColorPbrMaterial(source: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const info = source.userData.vc as
    | { kind: SurfaceKind; normalStrength?: number; params: Record<string, unknown> }
    | undefined;
  if (!info) return source;
  return pbrMaterial('#ffffff', {
    surface: info.kind,
    ...(info.normalStrength !== undefined ? { normalStrength: info.normalStrength } : {}),
    ...(info.params as PbrOptions),
    vertexColors: true,
  });
}

const tintedMaterialCache = new Map<string, THREE.MeshStandardMaterial>();

/**
 * Creates a PBR material that uses a pre-drawn colour map plus shared
 * normal/roughness detail maps scaled to the requested tiling.
 */
export function texturedPbrMaterial(
  kind: SurfaceKind,
  colorMap: THREE.Texture,
  repeatX: number,
  repeatY: number,
  opts: PbrOptions & { clearcoat?: number; clearcoatRoughness?: number } = {},
): THREE.MeshStandardMaterial {
  const key = `${kind}|${colorMap.uuid}|${repeatX}|${repeatY}|${opts.envMapIntensity ?? ''}|${opts.normalStrength ?? ''}|${opts.clearcoat ?? ''}|${opts.clearcoatRoughness ?? ''}|${String(opts.color ?? '')}|${String(opts.roughness ?? '')}|${String(opts.metalness ?? '')}|${String(opts.emissive ?? '')}|${String(opts.emissiveIntensity ?? '')}`;
  const hit = tintedMaterialCache.get(key);
  if (hit) return hit;
  const maps = getSurfaceMaps(kind);
  const map = colorMap.clone();
  map.needsUpdate = true;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = maxAnisotropy;
  map.colorSpace = THREE.SRGBColorSpace;

  const normal = maps.normal.clone();
  normal.needsUpdate = true;
  normal.wrapS = THREE.RepeatWrapping;
  normal.wrapT = THREE.RepeatWrapping;
  normal.repeat.set(repeatX, repeatY);
  normal.anisotropy = maxAnisotropy;

  const roughness = maps.roughness.clone();
  roughness.needsUpdate = true;
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(repeatX, repeatY);
  roughness.anisotropy = maxAnisotropy;

  const { normalStrength, surface: _surface, clearcoat, clearcoatRoughness, ...rest } = opts;
  const scale = normalStrength ?? maps.normalScale;
  const params: THREE.MeshPhysicalMaterialParameters = {
    map,
    normalMap: normal,
    normalScale: new THREE.Vector2(scale, scale),
    roughnessMap: roughness,
    roughness: 1,
    metalness: kind === 'metal' ? 0.84 : 0,
    envMapIntensity: rest.envMapIntensity ?? (kind === 'metal' ? 1.2 : 1.0),
    ...rest,
  };
  const mat =
    clearcoat !== undefined
      ? new THREE.MeshPhysicalMaterial({
          ...params,
          clearcoat,
          clearcoatRoughness: clearcoatRoughness ?? 0.2,
        })
      : new THREE.MeshStandardMaterial(params);
  mat.name = `textured:${kind}`;
  tintedMaterialCache.set(key, mat);
  return mat;
}

const colorTextures = new Map<string, THREE.CanvasTexture>();

function colorCanvasTexture(
  key: string,
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
): THREE.CanvasTexture {
  const hit = colorTextures.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  colorTextures.set(key, tex);
  return tex;
}

/** Shingled roof material, tinted with the roof colour. */
export function roofMaterial(color: string): THREE.MeshStandardMaterial {
  return texturedPbrMaterial('concrete', roofTexture(), 4, 3, {
    color,
    normalStrength: 0.5,
    envMapIntensity: 0.55,
    roughness: 0.93,
  });
}

/** Clapboard house siding, tinted with the facade colour. */
export function sidingMaterial(color: string): THREE.MeshStandardMaterial {
  return texturedPbrMaterial('plaster', sidingTexture(), 2, 3, {
    color,
    normalStrength: 0.32,
    envMapIntensity: 0.7,
    roughness: 0.94,
  });
}

/** Reflective glazing shared by townhouse windows. */
export function windowGlassMaterial(): THREE.MeshStandardMaterial {
  const key = 'window-glass';
  const hit = materialCache.get(key);
  if (hit) return hit;
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#5d7d86',
    roughness: 0.1,
    metalness: 0.32,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.6,
    emissive: new THREE.Color('#3a5a5c'),
    emissiveIntensity: 0.22,
  });
  mat.name = 'window-glass';
  materialCache.set(key, mat);
  return mat;
}

export function grassGroundMaterial(repeat = 24): THREE.MeshStandardMaterial {
  const tex = colorCanvasTexture('exterior:grass', 256, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const u = x / s;
        const v = y / s;
        const n = fbm(u * 16, v * 16, 3);
        const grain = (hash2(Math.floor(u * 150), Math.floor(v * 150)) - 0.5) * 0.09;
        const shade = 0.78 + n * 0.22 + grain;
        const i = (y * s + x) * 4;
        img.data[i] = Math.round(108 * shade);
        img.data[i + 1] = Math.round(140 * shade);
        img.data[i + 2] = Math.round(82 * shade);
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  return texturedPbrMaterial('grass', tex, repeat, repeat, { normalStrength: 0.28, envMapIntensity: 0.55 });
}

export function sidewalkMaterial(repeatX = 10): THREE.MeshStandardMaterial {
  const tex = colorCanvasTexture('exterior:sidewalk', 256, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const u = x / s;
        const v = y / s;
        const n = fbm(u * 9, v * 9, 4);
        const speck = hash2(Math.floor(u * 120), Math.floor(v * 120)) * 0.12;
        const shade = 0.82 + n * 0.22 + speck;
        const i = (y * s + x) * 4;
        img.data[i] = Math.round(204 * shade);
        img.data[i + 1] = Math.round(192 * shade);
        img.data[i + 2] = Math.round(170 * shade);
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  return texturedPbrMaterial('concrete', tex, repeatX, 1, { normalStrength: 0.4, envMapIntensity: 0.7 });
}

export function asphaltMaterial(repeatX = 7, repeatY = 1.2): THREE.MeshStandardMaterial {
  const tex = colorCanvasTexture('exterior:asphalt', 256, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const u = x / s;
        const v = y / s;
        const n = fbm(u * 18, v * 18, 4) * 0.7 + hash2(Math.floor(u * 140), Math.floor(v * 140)) * 0.3;
        const shade = 0.65 + n * 0.45;
        const i = (y * s + x) * 4;
        img.data[i] = Math.round(126 * shade);
        img.data[i + 1] = Math.round(124 * shade);
        img.data[i + 2] = Math.round(119 * shade);
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  return texturedPbrMaterial('asphalt', tex, repeatX, repeatY, { normalStrength: 0.6, envMapIntensity: 0.75 });
}

const decalCache = new Map<string, THREE.MeshStandardMaterial>();

export function decalMaterial(
  map: THREE.Texture,
  opts: { emissive?: number; roughness?: number; transparent?: boolean; alphaTest?: number } = {},
): THREE.MeshStandardMaterial {
  const key = `${map.uuid}|${opts.emissive ?? 0}|${opts.roughness ?? 0.82}|${opts.transparent ?? 0}|${opts.alphaTest ?? 0}`;
  const hit = decalCache.get(key);
  if (hit) return hit;
  const maps = getSurfaceMaps('paper');
  const mat = new THREE.MeshStandardMaterial({
    map,
    roughness: opts.roughness ?? 0.82,
    roughnessMap: maps.roughness,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(0.07 * (maps.normalScale / 0.1), 0.07 * (maps.normalScale / 0.1)),
    metalness: 0,
    emissive: opts.emissive ? new THREE.Color(0xffffff) : new THREE.Color(0x000000),
    emissiveMap: opts.emissive ? map : null,
    emissiveIntensity: opts.emissive ?? 0,
    transparent: opts.transparent ?? false,
    alphaTest: opts.alphaTest ?? 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    envMapIntensity: 0.6,
  });
  mat.name = 'decal';
  decalCache.set(key, mat);
  return mat;
}

export function screenMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  return decalMaterial(map, { emissive: 0.22, roughness: 0.4 });
}

export function paperMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  return decalMaterial(map, { emissive: 0.0, roughness: 0.92 });
}

const glassMats = new Map<string, THREE.MeshPhysicalMaterial>();

export function glassMaterial(color = 0xcde8e7): THREE.MeshPhysicalMaterial {
  const key = String(color);
  const hit = glassMats.get(key);
  if (hit) return hit;
  const mat = new THREE.MeshPhysicalMaterial({
    color,
    transparent: true,
    opacity: 0.24,
    roughness: 0.04,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    envMapIntensity: 2.1,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mat.name = 'glass';
  glassMats.set(key, mat);
  return mat;
}

export function waterMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: 0x6fbac7,
    roughness: 0.06,
    metalness: 0.08,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.8,
    transparent: true,
    opacity: 0.88,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

let shadowAlpha: THREE.CanvasTexture | null = null;

function contactAlphaTexture(): THREE.CanvasTexture {
  if (shadowAlpha) return shadowAlpha;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 256, 256);
    const grad = ctx.createRadialGradient(128, 128, 6, 128, 128, 126);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.28, 'rgba(255,255,255,0.82)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.42)');
    grad.addColorStop(0.8, 'rgba(255,255,255,0.14)');
    grad.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    // Break up the soft edge slightly so the contact shadow feels natural.
    const img = ctx.getImageData(0, 0, 256, 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const i = (y * 256 + x) * 4;
        const dx = (x - 128) / 128;
        const dy = (y - 128) / 128;
        const r = Math.sqrt(dx * dx + dy * dy);
        const wobble = 1 + (fbm(dx * 3.2 + 7.1, dy * 3.2 - 2.4, 2) - 0.5) * 0.16 * r;
        img.data[i] = Math.round(img.data[i] * Math.max(0, Math.min(1, wobble)));
        img.data[i + 1] = img.data[i];
        img.data[i + 2] = img.data[i];
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  shadowAlpha = tex;
  return tex;
}

let contactMat: THREE.MeshBasicMaterial | null = null;

export function contactShadowMaterial(): THREE.MeshBasicMaterial {
  if (contactMat) return contactMat;
  contactMat = new THREE.MeshBasicMaterial({
    color: 0x1d1811,
    alphaMap: contactAlphaTexture(),
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  contactMat.name = 'contact-shadow';
  return contactMat;
}

export function texturedRugMaterial(colorMap: THREE.Texture): THREE.MeshStandardMaterial {
  const maps = getSurfaceMaps('fabric');
  const mat = new THREE.MeshStandardMaterial({
    map: colorMap,
    roughness: 1,
    roughnessMap: maps.roughness,
    normalMap: maps.normal,
    normalScale: new THREE.Vector2(0.35, 0.35),
    metalness: 0,
    envMapIntensity: 0.45,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mat.name = 'rug';
  return mat;
}

export function markShadows(root: THREE.Object3D, cast = true, receive = true): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o.userData.noShadow) return;
    const mat = o.material as THREE.Material | THREE.Material[];
    const mats = Array.isArray(mat) ? mat : [mat];
    const transparent = mats.some((m) => (m as THREE.Material & { transparent?: boolean }).transparent === true);
    const isDecal = mats.some((m) => m.name === 'decal' || m.name === 'glass' || m.name === 'contact-shadow' || m.name === 'rug');
    if (transparent || isDecal) {
      o.castShadow = false;
      o.receiveShadow = true;
      return;
    }
    o.castShadow = cast;
    o.receiveShadow = receive;
  });
}
