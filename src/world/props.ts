import * as THREE from 'three';
import { INGREDIENTS, ITEM_DEFS, PACKS, PACK_IDS } from '../game/config';
import type { IngredientId, PackId, PlacedItem, PlotState } from '../game/types';
import { copy } from '../ui/copy';
import {
  contactShadowMaterial,
  glassMaterial,
  markShadows,
  paperMaterial,
  pbrMaterial,
  screenMaterial,
  texturedRugMaterial,
} from './materials';
import { attach, bakeStatic, box, capsule, cyl, discGeo, lathe, leaf, rbox, ring, sph, torus, tube, type Place } from './modelKit';
import { canvasTexture, clockFaceTexture, rugTexture, textTexture } from './textures';

/** Placement of the live register screen, shared with the World overlay. */
export const CASHIER_REG = {
  baseX: 0.1,
  baseZ: -0.04,
  topY: 0.96,
  headLocalY: 0.3,
  headLocalZ: -0.075,
  headRotX: 0.26,
  screenLocalZ: -0.0335,
  screenW: 0.348,
  screenH: 0.228,
} as const;

// Warm, cohesive tea-shop palette shared by every model.
const OAK = '#b9824f';
const OAK_L = '#d6ac76';
const WALNUT = '#6b432b';
const WALNUT_D = '#4a2d1d';
const CREAM = '#e8d8b6';
const CREAM_L = '#f3e8d0';
const CREAM_D = '#cdb995';
const TEAL = '#2e6b63';
const TEAL_D = '#214f49';
const TEAL_L = '#79aaa1';
const BRASS = '#c9a35a';
const COPPER = '#b56a43';
const STEEL = '#a9b0b3';
const IRON = '#3c464b';
const CHAR = '#282d30';
const PORCELAIN = '#f5efe0';
const SOIL = '#4b3626';

const W: Place = { surface: 'wood' };
const WM: Place = { surface: 'wood', mat: { envMapIntensity: 1.05 } };
const M: Place = { surface: 'metal' };
const C: Place = { surface: 'ceramic' };
const F: Place = { surface: 'fabric' };
const P: Place = { surface: 'paint' };

const shadowGeo = new THREE.CircleGeometry(1, 32);
const planeGeoCache = new Map<string, THREE.PlaneGeometry>();
function planeGeo(w: number, h: number): THREE.PlaneGeometry {
  const key = `${w}:${h}`;
  let g = planeGeoCache.get(key);
  if (!g) {
    g = new THREE.PlaneGeometry(w, h);
    planeGeoCache.set(key, g);
  }
  return g;
}

function blobShadow(w: number, d: number, radiusScale = 0.62, y = 0.026): THREE.Mesh {
  const m = new THREE.Mesh(shadowGeo, contactShadowMaterial());
  m.rotation.x = -Math.PI / 2;
  m.scale.set(w * radiusScale, d * radiusScale, 1);
  m.position.y = y;
  m.userData.contactShadow = true;
  m.userData.noShadow = true;
  m.renderOrder = 2;
  return m;
}

function label(parent: THREE.Object3D, text: string, w: number, h: number, x: number, y: number, z: number, opts: { bg?: string; fg?: string; size?: number; wpx?: number; hpx?: number; rx?: number; ry?: number; border?: string } = {}): THREE.Mesh {
  const tex = textTexture(text, {
    w: opts.wpx ?? 256,
    h: opts.hpx ?? 128,
    bg: opts.bg ?? '#f6ecd8',
    fg: opts.fg ?? '#2e2921',
    size: opts.size ?? 58,
    border: opts.border ?? '',
  });
  const m = new THREE.Mesh(planeGeo(w, h), paperMaterial(tex));
  m.position.set(x, y, z);
  m.rotation.set(opts.rx ?? 0, opts.ry ?? 0, 0);
  m.userData.noShadow = true;
  parent.add(m);
  return m;
}

function screenPlane(parent: THREE.Object3D, tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number, rx = 0, ry = 0): THREE.Mesh {
  const m = new THREE.Mesh(planeGeo(w, h), screenMaterial(tex));
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, 0);
  m.userData.noShadow = true;
  parent.add(m);
  return m;
}

function readerScreenTexture(): THREE.Texture {
  return canvasTexture('pay-reader-screen', 320, 152, (ctx, w, h) => {
    ctx.fillStyle = '#0f2b27';
    ctx.fillRect(0, 0, w, h);
    const sheen = ctx.createLinearGradient(0, 0, w, h);
    sheen.addColorStop(0, 'rgba(140,210,196,0.22)');
    sheen.addColorStop(0.55, 'rgba(20,60,54,0.05)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c9a35a';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    // Contactless waves.
    ctx.strokeStyle = '#c8efe3';
    ctx.lineCap = 'round';
    for (let i = 1; i <= 3; i++) {
      ctx.lineWidth = 7 - i;
      ctx.beginPath();
      ctx.arc(48, h / 2, i * 12, -0.68, 0.68);
      ctx.stroke();
    }
    // Chip glyph.
    ctx.fillStyle = '#d9b25e';
    ctx.fillRect(92, h / 2 - 17, 42, 34);
    ctx.strokeStyle = '#a9843a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(92, h / 2);
    ctx.lineTo(134, h / 2);
    ctx.moveTo(106, h / 2 - 17);
    ctx.lineTo(106, h / 2 + 17);
    ctx.moveTo(120, h / 2 - 17);
    ctx.lineTo(120, h / 2 + 17);
    ctx.stroke();
    // Prompt and status dots.
    ctx.fillStyle = '#f2ead6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = "700 36px Georgia, 'Times New Roman', serif";
    ctx.fillText('TAP CARD', 220, h / 2 - 12);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === 0 ? '#7be0a0' : 'rgba(242,234,214,0.4)';
      ctx.beginPath();
      ctx.arc(196 + i * 22, h / 2 + 34, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function receiptTexture(): THREE.Texture {
  return canvasTexture('printer-receipt', 140, 240, (ctx, w, h) => {
    ctx.fillStyle = '#fbf6ea';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const x = Math.abs(Math.sin(i * 3.7) * 43758.5) % 1;
      const y = Math.abs(Math.sin(i * 9.1) * 12543.1) % 1;
      ctx.fillStyle = `rgba(120,100,70,${0.03 + (i % 3) * 0.015})`;
      ctx.fillRect(x * w, y * h, 2, 1);
    }
    ctx.fillStyle = '#2e6b63';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = "700 17px Georgia, 'Times New Roman', serif";
    ctx.fillText('TEA SHOP', w / 2, 22);
    ctx.fillRect(18, 34, w - 36, 2);
    ctx.fillStyle = '#5d5344';
    ctx.font = "600 11px Arial, sans-serif";
    for (let i = 0; i < 8; i++) {
      const y = 52 + i * 17;
      ctx.fillRect(16, y, 52 + (i % 3) * 14, 2);
      ctx.fillRect(w - 44, y, 26, 2);
    }
    ctx.fillRect(16, 198, w - 32, 2);
    ctx.fillStyle = '#2e2921';
    ctx.font = "700 14px Georgia, 'Times New Roman', serif";
    ctx.textAlign = 'left';
    ctx.fillText('TOTAL', 16, 218);
    ctx.textAlign = 'right';
    ctx.fillText('$11.25', w - 16, 218);
  });
}

/**
 * Forged chef's knife laid flat: one continuous piece from bolster to blade tip.
 * Group origin sits at the heel on the resting surface, blade pointing +X.
 */
export function makeChefKnife(opts: { keep?: boolean } = {}): THREE.Group {
  const g = new THREE.Group();
  g.name = 'chef-knife';
  const steel = pbrMaterial('#ccd3d5', { surface: 'metal', metalness: 0.92, roughness: 0.2, envMapIntensity: 1.5 });
  const shape = new THREE.Shape();
  shape.moveTo(0.006, 0.027);
  shape.lineTo(0.236, 0.029);
  shape.quadraticCurveTo(0.292, 0.025, 0.33, -0.005);
  shape.quadraticCurveTo(0.252, -0.025, 0.118, -0.035);
  shape.quadraticCurveTo(0.042, -0.038, 0.006, -0.031);
  shape.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.0055,
    bevelEnabled: true,
    bevelThickness: 0.0012,
    bevelSize: 0.0012,
    bevelSegments: 1,
    curveSegments: 10,
  });
  bladeGeo.rotateX(-Math.PI / 2);
  const blade = new THREE.Mesh(bladeGeo, steel);
  blade.position.y = 0.0018;
  blade.castShadow = true;
  g.add(blade);
  rbox(g, 0.145, 0.03, 0.036, 0.011, WALNUT_D, -0.073, 0.0165, 0.001, { surface: 'wood' });
  rbox(g, 0.026, 0.034, 0.05, 0.008, '#aab2b5', 0.004, 0.018, 0, { surface: 'metal' });
  for (const x of [-0.032, -0.076, -0.12]) {
    const rivet = sph(g, 0.006, BRASS, x, 0.0315, 0.001, 8, 6, { surface: 'metal' });
    rivet.scale.z = 0.6;
  }
  if (opts.keep) {
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) o.userData.keepSeparate = true;
    });
  }
  return g;
}

function addCup(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  opts: { color?: string; tea?: string; scale?: number; rot?: number; saucer?: boolean } = {},
): void {
  const s = opts.scale ?? 1;
  const color = opts.color ?? PORCELAIN;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = opts.rot ?? 0;
  g.scale.setScalar(s);
  if (opts.saucer !== false) {
    lathe(g, [[0.001, 0], [0.055, 0], [0.076, 0.006], [0.08, 0.013], [0.073, 0.016], [0.05, 0.008], [0.001, 0.01]], color, 0, 0, 0, 24, C);
  }
  lathe(
    g,
    [[0.001, 0.009], [0.033, 0.009], [0.046, 0.03], [0.058, 0.085], [0.061, 0.092], [0.054, 0.094], [0.045, 0.04], [0.028, 0.016], [0.001, 0.014]],
    color,
    0,
    0,
    0,
    24,
    C,
  );
  const tea = attach(g, discGeo(0.05, 20), opts.tea ?? '#9a5a2d', { ...P, mat: { roughness: 0.12, envMapIntensity: 1.4 } });
  tea.rotation.x = -Math.PI / 2;
  tea.position.y = 0.079;
  torus(g, 0.028, 0.007, color, 0.068, 0.06, 0, C, 6, 16);
  if (opts.saucer !== false) ring(g, 0.077, 0.004, BRASS, 0, 0.012, 0, M, 6, 24);
  parent.add(g);
}

function addTeapot(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  opts: { scale?: number; color?: string; accent?: string; rot?: number } = {},
): void {
  const s = opts.scale ?? 1;
  const body = opts.color ?? PORCELAIN;
  const accent = opts.accent ?? BRASS;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = opts.rot ?? 0;
  g.scale.setScalar(s);
  lathe(
    g,
    [[0.001, 0], [0.095, 0], [0.13, 0.012], [0.165, 0.06], [0.18, 0.14], [0.17, 0.225], [0.135, 0.285], [0.095, 0.315], [0.085, 0.335], [0.1, 0.35], [0.095, 0.365], [0.065, 0.375], [0.04, 0.38], [0.035, 0.395], [0.05, 0.4], [0.052, 0.415], [0.038, 0.425], [0.015, 0.43], [0.001, 0.43]],
    body,
    0,
    0,
    0,
    28,
    C,
  );
  ring(g, 0.176, 0.007, accent, 0, 0.115, 0, M, 6, 28);
  ring(g, 0.146, 0.005, accent, 0, 0.268, 0, M, 6, 24);
  ring(g, 0.102, 0.008, accent, 0, 0.008, 0, M, 6, 24);
  tube(g, [[0.14, 0.14, 0], [0.215, 0.165, 0], [0.275, 0.235, 0], [0.325, 0.3, 0], [0.335, 0.33, 0]], 0.03, body, C, 20, 10);
  const tip = torus(g, 0.026, 0.006, accent, 0.335, 0.33, 0, M, 6, 16);
  tip.rotation.x = Math.PI / 2;
  tube(g, [[-0.14, 0.27, 0], [-0.225, 0.3, 0], [-0.285, 0.25, 0], [-0.3, 0.165, 0], [-0.25, 0.09, 0], [-0.15, 0.07, 0]], 0.022, body, C, 22, 8);
  parent.add(g);
}

function addGlassJar(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  fill: string,
  opts: { lid?: string; fillRatio?: number; labelText?: string } = {},
): void {
  const ratio = opts.fillRatio ?? 0.72;
  const jar = new THREE.Group();
  jar.position.set(x, y, z);
  // Contents sit inside the transparent jar so reflections read as real glass.
  cyl(jar, r * 0.82, r * 0.82, h * ratio, fill, 0, h * (0.1 + ratio / 2), 0, 18, { surface: 'ground', mat: { roughness: 0.95 } });
  const glass = attach(jar, new THREE.CylinderGeometry(r * 0.84, r * 0.84, h, 20, 1, true), glassMaterial(), { noShadow: true, renderOrder: 1 });
  glass.position.y = h / 2;
  const rim = cyl(jar, r * 0.9, r * 0.9, 0.025, opts.lid ?? BRASS, 0, h + 0.008, 0, 20, M);
  rim.name = 'jar-lid';
  cyl(jar, r * 0.55, r * 0.6, 0.03, opts.lid ?? BRASS, 0, h + 0.032, 0, 16, M);
  sph(jar, r * 0.16, opts.lid ?? BRASS, 0, h + 0.06, 0, 10, 8, M);
  if (opts.labelText) label(jar, opts.labelText, r * 1.25, r * 0.72, 0, h * 0.52, r * 0.855, { size: 64, wpx: 128, hpx: 64 });
  parent.add(jar);
}

function addLeafyHerb(parent: THREE.Object3D, x: number, y: number, z: number, scale = 1, color = '#5f8a58', pot = true): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(scale);
  if (pot) {
    lathe(g, [[0.001, 0], [0.1, 0], [0.135, 0.02], [0.16, 0.16], [0.175, 0.18], [0.17, 0.21], [0.15, 0.21], [0.14, 0.18], [0.001, 0.18]], '#b9613e', 0, 0, 0, 20, { surface: 'ceramic' });
    cyl(g, 0.142, 0.142, 0.018, SOIL, 0, 0.195, 0, 18, { surface: 'ground' });
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.4;
    const tilt = 0.55 + (i % 3) * 0.23;
    const len = 0.26 + (i % 4) * 0.035;
    leaf(g, len, len * 0.42, i % 2 ? color : '#487a50', Math.cos(a) * 0.025, 0.2 + (i % 3) * 0.025, Math.sin(a) * 0.025, -a, tilt, 0, { surface: 'foliage' });
    leaf(g, len * 0.6, len * 0.28, '#7ba66b', Math.cos(a + 0.8) * 0.02, 0.21 + (i % 3) * 0.02, Math.sin(a + 0.8) * 0.02, -a - 0.8, tilt * 0.65, 0, { surface: 'foliage' });
  }
  parent.add(g);
}

function addFlower(parent: THREE.Object3D, x: number, y: number, z: number, color: string, scale = 1, tiltX = 0, tiltZ = 0, center = '#e6b84a'): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.set(tiltX, 0, tiltZ);
  g.scale.setScalar(scale);
  // Green calyx cup joins the petals to the stem below.
  const calyx = sph(g, 0.03, '#5f8a58', 0, -0.022, 0, 8, 6, { surface: 'foliage' });
  calyx.scale.set(1.05, 0.85, 1.05);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const petal = sph(g, 1, color, Math.cos(a) * 0.048, 0.002, Math.sin(a) * 0.048, 10, 6, { surface: 'foliage' });
    petal.scale.set(0.064, 0.014, 0.04);
    petal.rotation.set(0, -a, 0.16, 'YXZ');
  }
  const c = sph(g, 0.036, center, 0, 0.016, 0, 10, 6, { surface: 'foliage' });
  c.scale.y = 0.78;
  parent.add(g);
}

function addJarAndCanisterSet(parent: THREE.Object3D, baseY: number): void {
  addGlassJar(parent, -0.62, baseY, -0.08, 0.088, 0.25, '#7da05b', { labelText: 'GREEN' });
  addGlassJar(parent, -0.4, baseY, -0.08, 0.075, 0.21, '#e6bd55', { labelText: 'CALM' });
  addGlassJar(parent, -0.2, baseY, -0.08, 0.075, 0.21, '#a55f3b', { labelText: 'CHAI' });
}

// ---------------------------------------------------------------------------
// Tea bar
// ---------------------------------------------------------------------------

function buildTeaBar(g: THREE.Group, item: PlacedItem): void {
  g.add(blobShadow(1.95, 0.95, 0.58));
  // Cabinet shell with paneled doors and a fluted oak frame.
  rbox(g, 1.82, 0.08, 0.66, 0.025, TEAL_D, 0, 0.05, -0.02, P);
  rbox(g, 1.84, 0.76, 0.72, 0.04, CREAM, 0, 0.47, 0, P);
  for (const x of [-0.9, 0.9]) {
    rbox(g, 0.07, 0.79, 0.76, 0.02, OAK, x, 0.47, 0, WM);
    for (const z of [-0.32, 0.32]) rbox(g, 0.115, 0.08, 0.115, 0.018, BRASS, x, 0.055, z, M);
  }
  for (const x of [-0.43, 0.43]) {
    rbox(g, 0.8, 0.62, 0.045, 0.022, CREAM_L, x, 0.47, 0.355, P);
    rbox(g, 0.64, 0.44, 0.022, 0.02, '#dcc9a5', x, 0.47, 0.382, P);
    rbox(g, 0.56, 0.36, 0.012, 0.015, CREAM, x, 0.47, 0.396, P);
    sph(g, 0.027, BRASS, x > 0 ? 0.12 : -0.12, 0.5, 0.42, 12, 10, M);
    cyl(g, 0.018, 0.018, 0.02, BRASS, x > 0 ? 0.12 : -0.12, 0.5, 0.435, 12, { ...M, rx: Math.PI / 2 });
  }
  // Counter slab with a softened bullnose and brass edge.
  rbox(g, 1.95, 0.075, 0.88, 0.026, OAK_L, 0, 0.905, 0, WM);
  rbox(g, 1.91, 0.022, 0.84, 0.008, OAK, 0, 0.95, 0, W);
  box(g, 1.9, 0.018, 0.014, BRASS, 0, 0.9, 0.445, M);
  // Brass foot rail and brackets.
  tube(g, [[-0.78, 0.13, 0.40], [-0.4, 0.13, 0.425], [0.4, 0.13, 0.425], [0.78, 0.13, 0.40]], 0.02, BRASS, M, 20, 8);
  for (const x of [-0.64, 0.64]) {
    tube(g, [[x, 0.13, 0.41], [x, 0.16, 0.37], [x, 0.2, 0.33]], 0.014, BRASS, M, 8, 6);
  }
  // Pickup tray on its bracket shelf (rack cups sit at y = 0.66, z = 0.41).
  rbox(g, 0.74, 0.04, 0.16, 0.012, OAK, 0, 0.573, 0.405, W);
  for (const x of [-0.3, 0.3]) {
    rbox(g, 0.035, 0.16, 0.035, 0.01, IRON, x, 0.48, 0.36, P);
  }
  rbox(g, 0.68, 0.024, 0.135, 0.01, WALNUT, 0, 0.604, 0.405, W);
  for (const x of [-0.335, 0.335]) rbox(g, 0.022, 0.03, 0.145, 0.008, BRASS, x, 0.615, 0.405, M);

  // Copper kettle.
  const k = new THREE.Group();
  k.position.set(-0.66, 0.96, -0.13);
  lathe(k, [[0.001, 0], [0.15, 0], [0.175, 0.018], [0.19, 0.09], [0.185, 0.19], [0.15, 0.255], [0.1, 0.285], [0.075, 0.3], [0.09, 0.31], [0.095, 0.325], [0.07, 0.34], [0.03, 0.35], [0.035, 0.365], [0.052, 0.378], [0.048, 0.392], [0.02, 0.405]], COPPER, 0, 0, 0, 26, M);
  ring(k, 0.186, 0.01, BRASS, 0, 0.075, 0, M, 6, 26);
  ring(k, 0.154, 0.008, BRASS, 0, 0.25, 0, M, 6, 24);
  tube(k, [[0.16, 0.1, 0], [0.25, 0.125, 0], [0.315, 0.22, 0], [0.34, 0.29, 0]], 0.036, COPPER, M, 20, 10);
  const kt = torus(k, 0.036, 0.009, BRASS, 0.34, 0.29, 0, M, 6, 18);
  kt.rotation.x = Math.PI / 2;
  tube(k, [[-0.13, 0.27, 0], [-0.16, 0.4, 0], [-0.06, 0.49, 0], [0.08, 0.48, 0], [0.14, 0.38, 0], [0.1, 0.27, 0]], 0.022, WALNUT_D, W, 24, 8);
  for (const x of [-0.13, 0.1]) sph(k, 0.03, BRASS, x, 0.27, 0, 10, 8, M);
  g.add(k);

  // Espresso / brewing machine.
  const m = new THREE.Group();
  m.position.set(0.63, 0.96, -0.15);
  rbox(m, 0.36, 0.07, 0.34, 0.02, CHAR, 0, 0.035, 0, P);
  rbox(m, 0.34, 0.33, 0.31, 0.03, STEEL, 0, 0.235, 0, M);
  rbox(m, 0.36, 0.065, 0.33, 0.02, TEAL, 0, 0.43, 0, { ...P, mat: { roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.2 } });
  rbox(m, 0.23, 0.028, 0.2, 0.01, CHAR, 0, 0.07, 0.11, P);
  for (let i = 0; i < 5; i++) box(m, 0.022, 0.006, 0.17, STEEL, -0.08 + i * 0.04, 0.086, 0.11, M);
  cyl(m, 0.055, 0.062, 0.075, BRASS, -0.04, 0.265, 0.14, 18, M);
  cyl(m, 0.042, 0.042, 0.035, CHAR, -0.04, 0.215, 0.14, 16, P);
  const pf = tube(m, [[-0.04, 0.205, 0.155], [-0.04, 0.195, 0.22], [-0.02, 0.18, 0.3]], 0.02, WALNUT_D, W, 12, 8);
  void pf;
  tube(m, [[0.105, 0.3, 0.14], [0.13, 0.25, 0.17], [0.14, 0.17, 0.19], [0.14, 0.13, 0.19]], 0.012, STEEL, M, 16, 6);
  sph(m, 0.022, BRASS, 0.13, 0.17, 0.19, 10, 8, M);
  const gauge = attach(m, new THREE.CylinderGeometry(0.04, 0.04, 0.02, 20), CHAR, { ...P, rx: Math.PI / 2 });
  gauge.position.set(0.1, 0.35, 0.158);
  sph(m, 0.025, PORCELAIN, 0.1, 0.35, 0.17, 12, 8, C);
  for (const x of [-0.11, -0.04, 0.03, 0.1]) {
    cyl(m, 0.03, 0.026, 0.055, PORCELAIN, x, 0.495, -0.02, 12, C);
    torus(m, 0.022, 0.005, PORCELAIN, x + 0.03, 0.495, -0.02, C, 5, 12);
  }
  for (const x of [-0.15, 0.15]) box(m, 0.015, 0.36, 0.015, BRASS, x, 0.36, -0.01, M);
  box(m, 0.015, 0.015, 0.2, BRASS, 0, 0.545, -0.01, M);
  g.add(m);

  addTeapot(g, 0.09, 0.96, -0.2, { scale: 0.62, color: '#3f7b71', accent: BRASS, rot: 0.35 });
  for (let i = 0; i < 3; i++) addCup(g, -0.36 + i * 0.155, 0.96, 0.22 + (i === 1 ? 0.02 : 0), { tea: i === 1 ? '#b77b45' : '#93602f', rot: i * 0.7 });
  // Small counter details: tea caddy, scoop and brass bell.
  rbox(g, 0.16, 0.19, 0.16, 0.02, TEAL_D, -0.84, 1.055, 0.19, { ...P, mat: { roughness: 0.3, clearcoat: 0.5 } });
  cyl(g, 0.082, 0.082, 0.022, BRASS, -0.84, 1.162, 0.19, 18, M);
  sph(g, 0.022, BRASS, -0.84, 1.185, 0.19, 10, 8, M);
  label(g, 'TEA', 0.11, 0.055, -0.84, 1.06, 0.272, { size: 64, wpx: 128, hpx: 64, bg: '#f2e5ca' });
  const bell = lathe(g, [[0.001, 0], [0.065, 0], [0.072, 0.012], [0.06, 0.055], [0.035, 0.075], [0.012, 0.082], [0.001, 0.082]], BRASS, 0.36, 0.96, 0.33, 20, M);
  void bell;
  sph(g, 0.018, BRASS, 0.36, 1.052, 0.33, 10, 8, M);
  rbox(g, 0.14, 0.012, 0.11, 0.008, WALNUT_D, 0.36, 0.968, 0.33, W);

  if (item.modules.autoBrewer) {
    // Automatic brewer: a touch panel, status LEDs, and copper feed line.
    rbox(g, 0.3, 0.22, 0.035, 0.02, CHAR, 0.63, 0.46, 0.385, P);
    screenPlane(g, textTexture(copy.world3d.auto, { bg: '#d7efe9', fg: '#1f4b4c', size: 64 }), 0.24, 0.13, 0.63, 0.49, 0.405);
    for (let i = 0; i < 3; i++) sph(g, 0.016, i === 0 ? '#7be0a0' : i === 1 ? '#e8c22e' : '#d96b4e', 0.55 + i * 0.08, 0.39, 0.405, 10, 8, { ...P, mat: { emissive: i === 0 ? 0x2f8f55 : 0x000000, emissiveIntensity: 0.7 } });
    tube(g, [[0.63, 0.57, 0.39], [0.63, 0.64, 0.42], [0.63, 0.7, 0.36], [0.63, 0.7, 0.25], [0.63, 0.62, 0.14]], 0.018, BRASS, M, 18, 6);
  }
}

// ---------------------------------------------------------------------------
// Cashier
// ---------------------------------------------------------------------------

function buildCashier(g: THREE.Group, item: PlacedItem): void {
  g.add(blobShadow(0.95, 0.8, 0.62));
  // Counter body: dark plinth, cream cabinet, oak corner posts and brass feet.
  rbox(g, 0.84, 0.09, 0.58, 0.022, TEAL_D, 0, 0.055, 0, P);
  rbox(g, 0.86, 0.84, 0.64, 0.04, CREAM, 0, 0.46, 0, P);
  for (const x of [-0.41, 0.41]) {
    rbox(g, 0.06, 0.86, 0.68, 0.018, OAK, x, 0.47, 0, WM);
    for (const z of [-0.27, 0.27]) rbox(g, 0.09, 0.07, 0.09, 0.014, BRASS, x, 0.055, z, M);
  }
  // Customer face (south): drawer, cabinet door and brass pull.
  rbox(g, 0.7, 0.2, 0.04, 0.018, CREAM_L, 0, 0.66, 0.315, P);
  rbox(g, 0.56, 0.12, 0.016, 0.008, '#e3d4b6', 0, 0.66, 0.337, P);
  rbox(g, 0.24, 0.02, 0.03, 0.008, BRASS, 0, 0.66, 0.35, M);
  rbox(g, 0.7, 0.45, 0.04, 0.022, CREAM_L, 0, 0.34, 0.315, P);
  rbox(g, 0.56, 0.31, 0.018, 0.016, '#dcc9a5', 0, 0.34, 0.34, P);
  sph(g, 0.026, BRASS, 0.25, 0.4, 0.365, 12, 10, M);
  // Cashier face (north): two framed cupboard doors with brass knobs.
  for (const x of [-0.2, 0.2]) {
    rbox(g, 0.36, 0.52, 0.026, 0.018, CREAM_L, x, 0.42, -0.325, P);
    rbox(g, 0.27, 0.4, 0.014, 0.012, '#dcc9a5', x, 0.42, -0.343, P);
    sph(g, 0.02, BRASS, x < 0 ? -0.045 : 0.045, 0.42, -0.358, 10, 8, M);
  }
  rbox(g, 0.7, 0.035, 0.03, 0.01, OAK, 0, 0.735, -0.33, W);
  // Counter top: oak slab, lighter top and a brass inlay border.
  rbox(g, 0.95, 0.075, 0.74, 0.024, OAK_L, 0, 0.905, 0, WM);
  rbox(g, 0.91, 0.02, 0.7, 0.008, OAK, 0, 0.95, 0, W);
  box(g, 0.9, 0.016, 0.012, BRASS, 0, 0.9, 0.373, M);
  box(g, 0.9, 0.016, 0.012, BRASS, 0, 0.9, -0.373, M);
  for (const x of [-0.43, 0.43]) rbox(g, 0.008, 0.004, 0.62, 0.002, BRASS, x, 0.961, 0, M);
  for (const z of [-0.31, 0.31]) rbox(g, 0.84, 0.004, 0.008, 0.002, BRASS, 0, 0.961, z, M);

  // Register terminal, grounded on the counter top at y 0.96.
  const r = new THREE.Group();
  r.position.set(CASHIER_REG.baseX, CASHIER_REG.topY, CASHIER_REG.baseZ);
  g.add(r);
  // Cash drawer base: rounded shell, top plate, brass trim and drawer pull.
  rbox(r, 0.43, 0.08, 0.33, 0.026, '#283034', 0, 0.04, 0, P);
  rbox(r, 0.4, 0.02, 0.31, 0.012, '#3a4448', 0, 0.088, 0, P);
  rbox(r, 0.37, 0.008, 0.008, 0.003, BRASS, 0, 0.05, -0.167, M);
  rbox(r, 0.13, 0.016, 0.014, 0.005, BRASS, 0, 0.072, -0.169, M);
  for (const sx of [-0.15, 0.15]) rbox(r, 0.05, 0.026, 0.008, 0.003, '#3a4448', sx, 0.024, -0.167, P);
  // Raised keypad tray with soft-touch keys.
  rbox(r, 0.35, 0.012, 0.2, 0.01, '#2f383c', 0, 0.103, 0.025, P);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 5; col++) {
      const kc = row === 2 && col === 4 ? COPPER : row === 0 && col === 0 ? '#e0b85a' : row === 0 && col === 4 ? TEAL_L : '#ddd7c8';
      rbox(r, 0.05, 0.014, 0.042, 0.008, kc, -0.108 + col * 0.054, 0.116, -0.034 + row * 0.052, P);
    }
  }
  // Pedestal and neck sit behind the monitor, linked by a brass hinge bar.
  rbox(r, 0.21, 0.06, 0.17, 0.02, '#283034', 0, 0.128, -0.015, P);
  rbox(r, 0.16, 0.13, 0.05, 0.016, '#283034', 0, 0.21, -0.005, P);
  rbox(r, 0.14, 0.09, 0.06, 0.014, '#283034', 0, 0.275, -0.045, P);
  cyl(r, 0.023, 0.023, 0.2, BRASS, 0, 0.262, -0.058, 14, { ...M, rz: Math.PI / 2 });
  for (const sx of [-0.102, 0.102]) cyl(r, 0.03, 0.03, 0.018, BRASS, sx, 0.262, -0.058, 12, { ...M, rz: Math.PI / 2 });

  const head = new THREE.Group();
  head.position.set(0, CASHIER_REG.headLocalY, CASHIER_REG.headLocalZ);
  head.rotation.x = CASHIER_REG.headRotX;
  r.add(head);
  // Monitor shell with a recessed glass panel and a slim brass bezel.
  rbox(head, 0.404, 0.288, 0.056, 0.022, '#283034', 0, 0, 0, P);
  rbox(head, 0.36, 0.244, 0.012, 0.014, '#0c1214', 0, 0, -0.026, P);
  for (const sy of [-1, 1]) rbox(head, 0.384, 0.008, 0.014, 0.004, BRASS, 0, sy * 0.123, -0.029, M);
  for (const sx of [-1, 1]) rbox(head, 0.008, 0.244, 0.014, 0.004, BRASS, sx * 0.18, 0, -0.029, M);
  // Brass light bar and status LED on top of the monitor.
  rbox(head, 0.424, 0.03, 0.066, 0.012, BRASS, 0, 0.156, 0, M);
  sph(head, 0.007, '#8fe3b0', 0.17, 0.156, -0.034, 8, 6, { ...P, mat: { emissive: 0x2f8f55, emissiveIntensity: 0.8 } });
  // Power key below the glass.
  rbox(head, 0.05, 0.014, 0.008, 0.004, '#465257', 0, -0.132, -0.03, P);
  // Customer-facing display, badge and vent slats on the back of the monitor.
  rbox(head, 0.3, 0.115, 0.012, 0.01, '#141b1e', 0, 0.058, 0.031, P);
  const custDisplay = new THREE.Mesh(
    planeGeo(0.27, 0.088),
    screenMaterial(textTexture('TEA SHOP', { w: 320, h: 104, bg: '#143632', fg: '#f0d69a', size: 44, border: '#6f5c36' })),
  );
  custDisplay.position.set(0, 0.058, 0.0385);
  custDisplay.userData.noShadow = true;
  head.add(custDisplay);
  rbox(head, 0.14, 0.02, 0.008, 0.005, BRASS, 0, -0.018, 0.031, M);
  for (let i = 0; i < 3; i++) rbox(head, 0.24, 0.012, 0.008, 0.004, '#3a4448', 0, -0.056 - i * 0.032, 0.03, P);

  // Card reader on the counter, to the cashier's right: weighted base and angled console.
  const card = new THREE.Group();
  card.position.set(-0.34, 0.96, 0.2);
  card.rotation.y = -0.22;
  g.add(card);
  rbox(card, 0.19, 0.022, 0.23, 0.012, '#173b36', 0, 0.011, 0, P);
  rbox(card, 0.178, 0.008, 0.218, 0.006, '#21514b', 0, 0.025, 0, P);
  const face = new THREE.Group();
  face.position.set(0, 0.107, 0.005);
  face.rotation.x = -0.55;
  card.add(face);
  rbox(face, 0.168, 0.052, 0.22, 0.02, '#25564f', 0, 0, 0, { ...P, mat: { roughness: 0.28, clearcoat: 0.45, clearcoatRoughness: 0.2 } });
  // Display glass and contactless pad sit on the upper half, tilted toward the cashier.
  rbox(face, 0.148, 0.008, 0.075, 0.008, '#0d1517', 0, 0.027, 0.055, P);
  const readerScreen = new THREE.Mesh(planeGeo(0.132, 0.062), screenMaterial(readerScreenTexture()));
  readerScreen.position.set(0, 0.032, 0.055);
  readerScreen.rotation.set(-Math.PI / 2, 0, Math.PI);
  readerScreen.userData.noShadow = true;
  face.add(readerScreen);
  // Keypad: four rows of soft keys with coloured action keys on the bottom row.
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const kc = row === 3 ? (col === 0 ? COPPER : col === 1 ? '#e0b85a' : '#7fb9a8') : '#e4dccb';
      rbox(face, 0.034, 0.008, 0.022, 0.005, kc, -0.039 + col * 0.039, 0.03, -0.078 + row * 0.026, P);
    }
  }
  // Card slot at the front lip and status LEDs beside the screen.
  rbox(face, 0.1, 0.007, 0.012, 0.003, '#0b1011', 0, 0.027, -0.101, P);
  for (let i = 0; i < 3; i++) {
    sph(face, 0.006, i === 0 ? '#7be0a0' : '#9fb7ac', -0.062 + i * 0.018, 0.028, 0.004, 8, 6, { ...P, mat: { emissive: i === 0 ? 0x2f8f55 : 0x000000, emissiveIntensity: 0.75 } });
  }
  // Curled connection cable to the register.
  tube(card, [[0.06, 0.045, 0.09], [0.12, 0.024, 0.105], [0.18, 0.01, 0.075], [0.21, 0.008, 0.04]], 0.009, '#1c2426', P, 14, 6);

  // Receipt printer on the counter, to the cashier's left, with a curled slip.
  const pr = new THREE.Group();
  pr.position.set(0.38, 0.96, 0.2);
  pr.rotation.y = 0.1;
  g.add(pr);
  rbox(pr, 0.16, 0.092, 0.18, 0.028, '#333c41', 0, 0.048, 0, P);
  rbox(pr, 0.152, 0.032, 0.172, 0.014, '#4b565b', 0, 0.099, 0, P);
  rbox(pr, 0.118, 0.007, 0.022, 0.003, '#101516', 0, 0.116, -0.05, P);
  rbox(pr, 0.124, 0.006, 0.026, 0.003, BRASS, 0, 0.12, -0.056, M);
  const slipTex = receiptTexture();
  const slipLow = new THREE.Mesh(planeGeo(0.09, 0.07), paperMaterial(slipTex));
  slipLow.position.set(0, 0.148, -0.045);
  slipLow.rotation.set(-0.28, Math.PI, 0);
  slipLow.userData.noShadow = true;
  pr.add(slipLow);
  const slipCurl = new THREE.Mesh(planeGeo(0.09, 0.05), paperMaterial(slipTex));
  slipCurl.position.set(0, 0.2008, -0.0708);
  slipCurl.rotation.set(-0.7, Math.PI, 0);
  slipCurl.userData.noShadow = true;
  pr.add(slipCurl);
  sph(pr, 0.006, '#7be0a0', 0.058, 0.052, -0.092, 8, 6, { ...P, mat: { emissive: 0x2f8f55, emissiveIntensity: 0.8 } });
  rbox(pr, 0.03, 0.01, 0.008, 0.003, '#d9d5c8', -0.05, 0.052, -0.092, P);
  rbox(pr, 0.06, 0.014, 0.006, 0.003, BRASS, 0, 0.092, -0.09, M);

  // A cup on a saucer beside the register and a small brass bell in the corner.
  addCup(g, 0.38, 0.96, -0.02, { scale: 0.55, rot: 0.7 });
  lathe(g, [[0.001, 0], [0.04, 0], [0.044, 0.008], [0.036, 0.034], [0.022, 0.045], [0.008, 0.05], [0.001, 0.05]], BRASS, -0.39, 0.96, -0.29, 16, M);
  sph(g, 0.011, BRASS, -0.39, 1.015, -0.29, 8, 6, M);

  if (item.modules.autoCashier) {
    rbox(g, 0.32, 0.2, 0.035, 0.02, CHAR, -0.02, 0.47, 0.34, P);
    screenPlane(g, textTexture(copy.world3d.auto, { bg: '#d7efe9', fg: '#1f4b4c', size: 64 }), 0.26, 0.12, -0.02, 0.49, 0.36);
    for (let i = 0; i < 3; i++) sph(g, 0.016, i === 0 ? '#7be0a0' : '#d9d2bd', -0.1 + i * 0.08, 0.39, 0.36, 10, 8, { ...P, mat: { emissive: i === 0 ? 0x2f8f55 : 0x000000, emissiveIntensity: 0.7 } });
  }
}

// ---------------------------------------------------------------------------
// Seating
// ---------------------------------------------------------------------------

function buildTable(g: THREE.Group): void {
  g.add(blobShadow(0.95, 0.95, 0.58));
  // Turned pedestal and weighted base.
  lathe(g, [[0.001, 0], [0.25, 0], [0.29, 0.02], [0.27, 0.055], [0.13, 0.085], [0.075, 0.12], [0.048, 0.2], [0.06, 0.36], [0.045, 0.44], [0.07, 0.5], [0.038, 0.56], [0.06, 0.66], [0.12, 0.72], [0.17, 0.74], [0.001, 0.74]], WALNUT, 0, 0, 0, 24, WM);
  ring(g, 0.275, 0.012, BRASS, 0, 0.068, 0, M, 6, 28);
  ring(g, 0.064, 0.01, BRASS, 0, 0.48, 0, M, 6, 20);
  // Rounded table top with a routed ring and brass edge band.
  lathe(g, [[0.001, 0.752], [0.39, 0.752], [0.435, 0.762], [0.452, 0.785], [0.44, 0.81], [0.39, 0.822], [0.001, 0.822]], OAK_L, 0, 0, 0, 36, WM);
  ring(g, 0.444, 0.012, BRASS, 0, 0.775, 0, M, 8, 36);
  ring(g, 0.32, 0.007, WALNUT, 0, 0.824, 0, W, 6, 32);
  // Tea setting for two.
  addCup(g, -0.2, 0.824, 0.16, { rot: 0.5 });
  addCup(g, 0.2, 0.824, 0.18, { rot: -0.6, tea: '#b4773f' });
  addTeapot(g, 0.02, 0.824, -0.14, { scale: 0.42, color: PORCELAIN, rot: -0.4 });
  // Tiny bud vase.
  lathe(g, [[0.001, 0], [0.026, 0], [0.04, 0.035], [0.032, 0.075], [0.02, 0.1], [0.03, 0.115], [0.001, 0.115]], TEAL_L, -0.07, 0.824, 0.19, 14, C);
  cyl(g, 0.005, 0.005, 0.15, '#5f8a58', -0.07, 1.02, 0.19, 6, { surface: 'foliage' });
  addFlower(g, -0.07, 1.09, 0.19, '#e8c14c', 0.42, 0.25, 0.2);
}

function buildChair(g: THREE.Group): void {
  g.add(blobShadow(0.75, 0.75, 0.64));
  // Front turned legs.
  for (const x of [-0.22, 0.22]) {
    lathe(g, [[0.001, 0], [0.035, 0], [0.042, 0.03], [0.032, 0.12], [0.045, 0.25], [0.032, 0.36], [0.038, 0.43], [0.001, 0.43]], WALNUT, x, 0, 0.2, 14, WM);
    cyl(g, 0.035, 0.035, 0.025, BRASS, x, 0.012, 0.2, 12, M);
  }
  // Rear legs continue up into the back frame.
  for (const x of [-0.22, 0.22]) {
    lathe(g, [[0.001, 0], [0.035, 0], [0.042, 0.03], [0.032, 0.12], [0.04, 0.3], [0.04, 0.46]], WALNUT, x, 0, -0.23, 14, WM);
    rbox(g, 0.05, 0.62, 0.05, 0.018, WALNUT, x, 0.77, -0.248, { ...WM, rx: -0.1 });
    cyl(g, 0.035, 0.035, 0.025, BRASS, x, 0.012, -0.23, 12, M);
  }
  // Seat frame, cushion and piping.
  rbox(g, 0.54, 0.07, 0.52, 0.025, OAK, 0, 0.45, 0, W);
  rbox(g, 0.47, 0.09, 0.44, 0.06, TEAL_L, 0, 0.525, 0.015, F);
  ring(g, 0.21, 0.018, TEAL, 0, 0.56, 0.015, F, 6, 24).scale.set(1.05, 1, 1.02);
  // Upholstered backrest with crest rail and brass nailheads.
  const back = new THREE.Group();
  back.position.set(0, 0.79, -0.26);
  back.rotation.x = -0.1;
  rbox(back, 0.5, 0.12, 0.075, 0.03, OAK, 0, 0.25, 0, W);
  rbox(back, 0.4, 0.28, 0.065, 0.045, TEAL, 0, 0.02, 0.018, F);
  sph(back, 0.025, TEAL_D, 0, 0.02, 0.058, 12, 8, F);
  for (let i = 0; i < 7; i++) {
    const a = -1 + (i / 6) * 2;
    const px = Math.sin(a * 1.25) * 0.2;
    const py = -0.1 + Math.cos(a * 1.25) * 0.13;
    sph(back, 0.012, BRASS, px, py, 0.052, 8, 6, M);
  }
  g.add(back);
  // Stretchers.
  for (const z of [-0.23, 0.2]) {
    cyl(g, 0.022, 0.022, 0.44, WALNUT, 0, 0.2, z, 12, { ...W, rx: Math.PI / 2 });
  }
  cyl(g, 0.018, 0.018, 0.43, WALNUT, 0, 0.14, 0, 12, { ...W, rx: Math.PI / 2, rz: Math.PI / 2 });
}

function buildCouch(g: THREE.Group): void {
  g.add(blobShadow(2.0, 1.0, 0.56));
  for (const x of [-0.82, 0.82]) {
    for (const z of [-0.3, 0.3]) {
      lathe(g, [[0.001, 0], [0.045, 0], [0.055, 0.03], [0.04, 0.08], [0.055, 0.13], [0.04, 0.17], [0.001, 0.17]], WALNUT, x, 0, z, 12, WM);
      cyl(g, 0.04, 0.04, 0.02, BRASS, x, 0.01, z, 12, M);
    }
  }
  // Base and skirting.
  rbox(g, 1.88, 0.1, 0.76, 0.03, TEAL_D, 0, 0.22, 0.02, F);
  rbox(g, 1.86, 0.26, 0.74, 0.065, TEAL, 0, 0.35, 0.02, F);
  box(g, 1.84, 0.018, 0.018, BRASS, 0, 0.21, 0.39, M);
  // Two deep seat cushions.
  for (const x of [-0.44, 0.44]) {
    rbox(g, 0.85, 0.17, 0.67, 0.075, TEAL_L, x, 0.535, 0.06, F);
    rbox(g, 0.8, 0.03, 0.6, 0.014, '#8ab8af', x, 0.622, 0.06, F);
  }
  // Back frame and tufted back cushions.
  rbox(g, 1.9, 0.64, 0.18, 0.07, TEAL_D, 0, 0.68, -0.34, F);
  for (const x of [-0.44, 0.44]) {
    const c = new THREE.Group();
    c.position.set(x, 0.82, -0.235);
    c.rotation.x = -0.09;
    rbox(c, 0.83, 0.47, 0.17, 0.075, TEAL_L, 0, 0, 0, F);
    for (const bx of [-0.22, 0, 0.22]) {
      sph(c, 0.022, TEAL_D, bx, 0.02, 0.09, 10, 8, F);
    }
    g.add(c);
  }
  // Rolled arms made from capsules.
  for (const x of [-0.86, 0.86]) {
    rbox(g, 0.2, 0.44, 0.74, 0.06, TEAL_D, x, 0.47, 0.02, F);
    const roll = capsule(g, 0.105, 0.5, TEAL_L, x, 0.66, 0.02, F, 12);
    roll.rotation.x = Math.PI / 2;
    const cap = sph(g, 0.1, TEAL, x, 0.66, 0.36, 12, 8, F);
    cap.scale.set(0.9, 1.05, 0.45);
    for (let i = 0; i < 4; i++) sph(g, 0.013, BRASS, x + (x > 0 ? 0.105 : -0.105), 0.56 - i * 0.012, 0.26 - i * 0.14, 8, 6, M);
  }
  // Throw pillows and a folded blanket.
  const p1 = rbox(g, 0.36, 0.35, 0.13, 0.06, '#cf7a56', -0.68, 0.76, -0.1, { ...F, rx: -0.2, rz: 0.16, ry: 0.25 });
  void p1;
  const p2 = rbox(g, 0.33, 0.32, 0.12, 0.06, '#e0b35a', 0.69, 0.75, -0.1, { ...F, rx: -0.2, rz: -0.14, ry: -0.3 });
  void p2;
  for (const x of [-0.62, 0.6]) sph(g, 0.018, BRASS, x, 0.77, 0.0, 8, 6, M);
  rbox(g, 0.26, 0.07, 0.48, 0.03, CREAM, 0.8, 0.8, 0.04, F);
  rbox(g, 0.27, 0.025, 0.44, 0.01, '#c97b56', 0.8, 0.84, 0.04, F);
}

function buildBooth(g: THREE.Group): void {
  g.add(blobShadow(2.0, 2.0, 0.56));
  // Table with rounded corners and a brass edge.
  rbox(g, 1.0, 0.07, 0.68, 0.025, OAK_L, 0, 0.76, 0, WM);
  box(g, 0.96, 0.016, 0.014, BRASS, 0, 0.76, 0.345, M);
  box(g, 0.96, 0.016, 0.014, BRASS, 0, 0.76, -0.345, M);
  lathe(g, [[0.001, 0.02], [0.21, 0.02], [0.23, 0.05], [0.16, 0.09], [0.075, 0.12], [0.065, 0.25], [0.09, 0.45], [0.06, 0.6], [0.11, 0.7], [0.2, 0.72], [0.001, 0.72]], WALNUT, 0, 0, 0, 20, WM);
  rbox(g, 0.62, 0.05, 0.46, 0.02, WALNUT_D, 0, 0.03, 0, W);
  // Two facing upholstered benches.
  for (const sign of [-1, 1]) {
    const zc = sign * 0.69;
    const zBack = sign * 0.885;
    rbox(g, 1.78, 0.36, 0.38, 0.035, WALNUT, 0, 0.22, zc, WM);
    rbox(g, 1.8, 0.058, 0.4, 0.018, OAK, 0, 0.42, zc, W);
    rbox(g, 1.72, 0.14, 0.37, 0.055, '#c96f52', 0, 0.51, zc, F);
    rbox(g, 1.68, 0.025, 0.33, 0.012, '#df8a6a', 0, 0.585, zc, F);
    // Channel-tufted padded back facing the table.
    rbox(g, 1.8, 0.86, 0.09, 0.035, WALNUT, 0, 0.88, zBack, WM);
    for (let i = 0; i < 4; i++) {
      const x = -0.64 + i * 0.427;
      rbox(g, 0.38, 0.68, 0.09, 0.045, '#c96f52', x, 0.88, zBack - sign * 0.055, F);
      rbox(g, 0.32, 0.6, 0.025, 0.016, '#df8a6a', x, 0.88, zBack - sign * 0.11, F);
      sph(g, 0.02, WALNUT_D, x, 1.1, zBack - sign * 0.125, 8, 6, F);
      sph(g, 0.02, WALNUT_D, x, 0.66, zBack - sign * 0.125, 8, 6, F);
    }
    rbox(g, 1.84, 0.075, 0.13, 0.028, OAK, 0, 1.335, zBack, W);
    box(g, 1.76, 0.012, 0.012, BRASS, 0, 1.3, zBack - sign * 0.07, M);
    for (const x of [-0.8, 0.8]) {
      rbox(g, 0.06, 0.2, 0.06, 0.018, WALNUT_D, x, 0.08, zc, W);
    }
  }
  // Table setting: teapot, cups, condiments and a small banker lamp.
  addTeapot(g, -0.18, 0.797, -0.04, { scale: 0.52, color: '#e9dfc9', rot: 0.4 });
  addCup(g, 0.24, 0.797, 0.17, { scale: 0.92, rot: -0.5 });
  addCup(g, 0.26, 0.797, -0.18, { scale: 0.92, rot: 0.4, tea: '#b4773f' });
  cyl(g, 0.03, 0.035, 0.11, STEEL, -0.3, 0.85, 0.19, 12, M);
  sph(g, 0.035, STEEL, -0.3, 0.915, 0.19, 12, 8, M);
  cyl(g, 0.03, 0.035, 0.11, WALNUT_D, -0.3, 0.85, 0.27, 12, W);
  sph(g, 0.035, WALNUT_D, -0.3, 0.915, 0.27, 12, 8, W);
  rbox(g, 0.16, 0.07, 0.1, 0.016, OAK, 0.34, 0.83, -0.02, W);
  for (let i = 0; i < 4; i++) rbox(g, 0.025, 0.065, 0.008, 0.004, '#fbf3df', 0.29 + i * 0.032, 0.895, -0.02, P);
  // Small banker lamp with a glowing shade.
  const lamp = new THREE.Group();
  lamp.position.set(-0.36, 0.797, -0.22);
  lathe(lamp, [[0.001, 0], [0.085, 0], [0.07, 0.022], [0.02, 0.04], [0.016, 0.25], [0.014, 0.285], [0.001, 0.29]], BRASS, 0, 0, 0, 16, M);
  rbox(lamp, 0.18, 0.085, 0.12, 0.035, '#f0cd86', 0, 0.31, 0, { ...P, mat: { emissive: 0x8a5a22, emissiveIntensity: 0.8, roughness: 0.7 } });
  rbox(lamp, 0.188, 0.018, 0.128, 0.008, TEAL, 0, 0.272, 0, { ...P, mat: { emissive: 0x2e6b63, emissiveIntensity: 0.25 } });
  rbox(lamp, 0.188, 0.014, 0.128, 0.006, BRASS, 0, 0.35, 0, M);
  g.add(lamp);
}

// ---------------------------------------------------------------------------
// Preparation stations and shelving
// ---------------------------------------------------------------------------

function cartBase(g: THREE.Group, w: number, topColor = OAK_L): void {
  rbox(g, w, 0.76, 0.76, 0.04, CREAM, 0, 0.45, 0, P);
  rbox(g, w - 0.02, 0.075, 0.72, 0.022, TEAL_D, 0, 0.06, 0, P);
  rbox(g, w + 0.07, 0.065, 0.84, 0.022, topColor, 0, 0.84, 0, WM);
  for (const x of [-(w / 2 - 0.01), w / 2 - 0.01]) {
    rbox(g, 0.06, 0.8, 0.8, 0.018, OAK, x, 0.45, 0, WM);
  }
  for (const z of [-0.33, 0.33]) {
    for (const x of [-(w / 2 - 0.08), w / 2 - 0.08]) {
      rbox(g, 0.095, 0.085, 0.095, 0.018, BRASS, x, 0.045, z, M);
    }
  }
  // Front apron with a fielded panel.
  rbox(g, w - 0.2, 0.48, 0.035, 0.02, CREAM_L, 0, 0.47, 0.372, P);
  rbox(g, w - 0.34, 0.33, 0.018, 0.016, '#dcc9a5', 0, 0.47, 0.394, P);
  rbox(g, w - 0.46, 0.24, 0.012, 0.012, CREAM, 0, 0.47, 0.405, P);
}

function buildChopping(g: THREE.Group): void {
  g.add(blobShadow(0.95, 0.95, 0.63));
  cartBase(g, 0.88);
  sph(g, 0.026, BRASS, 0, 0.53, 0.42, 12, 10, M);
  const top = 0.8725;
  // Folded tea towel on the left of the counter, clear of the board.
  rbox(g, 0.21, 0.024, 0.28, 0.012, TEAL_L, -0.34, top + 0.012, 0.23, { ...F, ry: 0.14 });
  rbox(g, 0.2, 0.022, 0.27, 0.012, '#f1e5cd', -0.34, top + 0.035, 0.23, { ...F, ry: 0.14 });
  // Butcher block with a lighter cutting board.
  rbox(g, 0.57, 0.05, 0.42, 0.018, OAK_L, 0.12, 0.9, 0.07, W);
  rbox(g, 0.55, 0.012, 0.4, 0.006, '#d8b383', 0.12, 0.928, 0.07, W);
  // Chef knife: one forged piece lying flat, kept separate so the chop game can lift it.
  const knife = makeChefKnife({ keep: true });
  knife.position.set(0.02, 0.936, -0.055);
  knife.rotation.y = 0.22;
  g.add(knife);
  // Chopped greens and citrus on the front-right of the board.
  const pieces: [number, number, number, number, string][] = [
    [0.1, 0.946, 0.15, 0.042, '#6f9b48'],
    [0.17, 0.946, 0.12, 0.035, '#82ad58'],
    [0.07, 0.946, 0.2, 0.03, '#e6bd55'],
    [0.22, 0.948, 0.2, 0.03, '#d9a13d'],
    [0.15, 0.948, 0.22, 0.032, '#5f8a47'],
  ];
  for (const [x, y, z, r, c] of pieces) {
    rbox(g, r * 1.5, r, r * 1.3, 0.008, c, x, y, z, { ...P, ry: x * 12, surface: 'foliage' });
  }
  // Ceramic bowl of whole ingredients at the back-left of the counter.
  lathe(g, [[0.001, 0], [0.085, 0], [0.13, 0.03], [0.17, 0.11], [0.172, 0.12], [0.155, 0.12], [0.115, 0.04], [0.001, 0.025]], TEAL, -0.29, top, -0.25, 22, { ...C, mat: { roughness: 0.24, clearcoat: 0.5 } });
  sph(g, 0.06, '#7da05b', -0.33, top + 0.1, -0.25, 12, 8, { surface: 'foliage' });
  sph(g, 0.055, '#e6bd55', -0.25, top + 0.095, -0.22, 12, 8, { surface: 'foliage' });
  sph(g, 0.05, '#d98a3d', -0.27, top + 0.09, -0.3, 12, 8, { surface: 'foliage' });
  // Crock of fresh herb sprigs on the counter, to the right of the board.
  lathe(g, [[0.001, 0], [0.05, 0], [0.064, 0.018], [0.07, 0.105], [0.06, 0.125], [0.05, 0.125], [0.046, 0.105], [0.001, 0.095]], TEAL, 0.38, top, 0.36, 18, { ...C, mat: { roughness: 0.3, clearcoat: 0.4 } });
  ring(g, 0.064, 0.007, BRASS, 0.38, top + 0.118, 0.36, M, 5, 18);
  for (let i = 0; i < 5; i++) {
    const a = -0.85 + i * 0.42;
    const lx = 0.38 + Math.sin(a) * 0.06;
    const lz = 0.36 + Math.cos(a) * 0.03;
    tube(g, [[0.38, top + 0.1, 0.36], [0.38 + Math.sin(a) * 0.03, 1.03, 0.36 + Math.cos(a) * 0.02], [lx, 1.09, lz]], 0.006, '#5f8a58', { surface: 'foliage' }, 8, 4);
    leaf(g, 0.2, 0.085, i % 2 ? '#5f8a58' : '#739c64', lx, 1.09, lz, a, 0.62, 0.12, { surface: 'foliage' });
  }
}

function buildGrinder(g: THREE.Group): void {
  g.add(blobShadow(0.95, 0.95, 0.63));
  cartBase(g, 0.88);
  // Granite slab.
  rbox(g, 0.74, 0.045, 0.68, 0.02, '#777b7d', 0, 0.89, 0, { surface: 'concrete', mat: { roughness: 0.42, envMapIntensity: 0.8 } });
  rbox(g, 0.7, 0.02, 0.64, 0.01, '#8b8f90', 0, 0.918, 0, { surface: 'concrete' });
  sph(g, 0.026, BRASS, 0.29, 0.9, 0.34, 12, 10, M);
  // Stone mortar and pestle.
  lathe(g, [[0.001, 0], [0.13, 0], [0.155, 0.03], [0.17, 0.13], [0.166, 0.21], [0.14, 0.23], [0.13, 0.22], [0.135, 0.1], [0.1, 0.06], [0.001, 0.055]], '#8e8c84', -0.12, 0.927, 0.02, 26, { surface: 'concrete', mat: { roughness: 0.6 } });
  ring(g, 0.162, 0.012, '#74736d', -0.12, 1.147, 0.02, { surface: 'concrete' }, 6, 26);
  // Pestle pivot sits at the spice mound so the grind game can swirl it in the mortar.
  const pestleGrp = new THREE.Group();
  pestleGrp.name = 'pestle';
  pestleGrp.position.set(-0.12, 1.035, 0.02);
  const pestle = capsule(pestleGrp, 0.045, 0.32, '#a7a49a', 0.09, 0.16, 0, { surface: 'concrete', keep: true }, 12);
  pestle.rotation.z = -0.5;
  g.add(pestleGrp);
  // Ground spice mound in mortar.
  sph(g, 0.075, '#6b4a30', -0.12, 1.03, 0.02, 12, 8, { surface: 'ground' });
  // Spice jars with wooden lids.
  for (const [x, z, fill, text] of [
    [0.24, -0.17, '#b5673b', 'CHAI'],
    [0.23, 0.05, '#7b8c48', 'HERB'],
  ] as [number, number, string, string][]) {
    addGlassJar(g, x, 0.927, z, 0.072, 0.18, fill, { lid: OAK, labelText: text, fillRatio: 0.68 });
  }
  // Brass scale with a small bowl of cinnamon sticks.
  rbox(g, 0.2, 0.055, 0.16, 0.02, BRASS, -0.22, 0.94, 0.22, M);
  for (const x of [-0.28, -0.16]) cyl(g, 0.024, 0.024, 0.14, '#e9dfbf', x, 1.0375, 0.2, 14, C);
  rbox(g, 0.021, 0.032, 0.255, 0.009, '#8d5535', -0.28, 1.112, 0.2, { ...W, rx: 0.04, rz: 0.08 });
  rbox(g, 0.021, 0.032, 0.23, 0.009, '#a5653d', -0.22, 1.11, 0.19, { ...W, rx: -0.05, rz: -0.1 });
  rbox(g, 0.11, 0.035, 0.11, 0.012, '#9a5a34', 0.24, 0.94, 0.22, { ...W, ry: 0.4 });
  rbox(g, 0.09, 0.03, 0.09, 0.012, '#b06a3e', 0.26, 0.972, 0.24, { ...W, ry: 0.9 });
  // Small burlap sack and scattered beans.
  lathe(g, [[0.001, 0], [0.085, 0], [0.105, 0.04], [0.1, 0.13], [0.07, 0.17], [0.085, 0.2], [0.06, 0.21], [0.001, 0.18]], '#b89a6d', -0.29, 0.925, -0.22, 16, F);
  ring(g, 0.068, 0.012, '#8a6d46', -0.29, 1.09, -0.22, F, 6, 18);
  for (let i = 0; i < 5; i++) sph(g, 0.02, '#5d3c2c', 0.1 + (i % 3) * 0.06, 0.954, -0.22 + Math.floor(i / 3) * 0.07, 8, 6, { surface: 'ground' });
}

function buildPress(g: THREE.Group): void {
  g.add(blobShadow(0.95, 0.95, 0.63));
  cartBase(g, 0.88);
  rbox(g, 0.86, 0.03, 0.75, 0.014, OAK_L, 0, 0.888, 0, W);
  // Cast-iron citrus press.
  const pr = new THREE.Group();
  pr.position.set(-0.16, 0.9, -0.02);
  rbox(pr, 0.34, 0.1, 0.3, 0.03, IRON, 0, 0.055, 0, { ...P, mat: { roughness: 0.36 } });
  rbox(pr, 0.37, 0.035, 0.32, 0.016, BRASS, 0, 0.01, 0, M);
  rbox(pr, 0.25, 0.08, 0.22, 0.025, STEEL, 0, 0.13, 0, M);
  cyl(pr, 0.085, 0.11, 0.075, STEEL, 0, 0.155, 0.09, 22, M);
  lathe(pr, [[0.001, 0.19], [0.07, 0.19], [0.1, 0.23], [0.11, 0.3], [0.095, 0.36], [0.07, 0.38], [0.001, 0.38]], '#d9a83f', 0.01, 0, 0.095, 22, { surface: 'ceramic', mat: { roughness: 0.35 } });
  rbox(pr, 0.075, 0.55, 0.095, 0.024, IRON, -0.185, 0.34, -0.055, { ...P, mat: { roughness: 0.36 } });
  cyl(pr, 0.07, 0.07, 0.12, BRASS, -0.185, 0.37, -0.055, 18, { ...M, rz: Math.PI / 2 });
  sph(pr, 0.065, BRASS, -0.185, 0.64, -0.055, 12, 8, M);
  // Lever arm with wooden grip, mounted on the press column and kept separate for the press game.
  const arm = new THREE.Group();
  arm.name = 'lever';
  arm.position.set(-0.185, 0.64, -0.055);
  arm.rotation.z = 0.42;
  rbox(arm, 0.62, 0.055, 0.075, 0.02, IRON, 0.24, 0, 0, { ...P, mat: { roughness: 0.36 } });
  capsule(arm, 0.045, 0.22, WALNUT_D, 0.56, 0, 0, { ...W, rz: Math.PI / 2, keep: true }, 12);
  for (const c of arm.children) {
    if (c instanceof THREE.Mesh) c.userData.keepSeparate = true;
  }
  pr.add(arm);
  g.add(pr);
  // Glass jug of fresh juice, lemons and a cup.
  lathe(g, [[0.001, 0], [0.09, 0], [0.115, 0.03], [0.125, 0.14], [0.1, 0.24], [0.065, 0.27], [0.075, 0.3], [0.062, 0.3], [0.055, 0.26], [0.105, 0.14], [0.09, 0.03], [0.001, 0.03]], glassMaterial(), 0.3, 0.9, 0.02, 20, { noShadow: true, renderOrder: 1, keep: true });
  lathe(g, [[0.001, 0.025], [0.08, 0.025], [0.108, 0.05], [0.116, 0.15], [0.09, 0.17], [0.001, 0.17]], '#f0c84a', 0.3, 0.9, 0.02, 20, { ...P, mat: { roughness: 0.14, clearcoat: 0.7, clearcoatRoughness: 0.08, envMapIntensity: 1.3 } });
  torus(g, 0.07, 0.014, glassMaterial(), 0.3 + 0.135, 1.08, 0.02, { noShadow: true, keep: true, ry: 0.2 }, 6, 18);
  // Whole and cut lemons.
  for (const [x, z, y, cut] of [
    [0.22, 0.24, 0.906, 0],
    [0.33, 0.25, 0.906, 1],
    [0.1, 0.26, 0.906, 0],
    [0.4, -0.16, 0.906, 0],
  ] as [number, number, number, number][]) {
    const lem = new THREE.Group();
    lem.position.set(x, y, z);
    lem.rotation.set(0.2, x * 7, 0.15);
    if (cut) {
      lathe(lem, [[0.001, 0], [0.065, 0.01], [0.085, 0.045], [0.06, 0.045], [0.001, 0.035]], '#f2d24a', 0, 0, 0, 20, { surface: 'foliage' });
      sph(lem, 0.058, '#f7df6c', 0, 0.055, 0, 16, 8, { surface: 'foliage' }).scale.y = 0.28;
      ring(lem, 0.045, 0.006, '#fff1a8', 0, 0.075, 0, { surface: 'foliage' }, 5, 16);
    } else {
      sph(lem, 0.065, '#efca3d', 0, 0.065, 0, 12, 8, { surface: 'foliage' }).scale.set(1.15, 0.95, 0.95);
      sph(lem, 0.012, '#8a9a4b', 0.067, 0.1, 0, 8, 6, { surface: 'foliage' });
    }
    g.add(lem);
  }
  addCup(g, -0.14, 0.904, 0.3, { scale: 0.9, tea: '#e7b637', saucer: true });
  // Strainer and folded cloth.
  rbox(g, 0.2, 0.02, 0.26, 0.01, '#f1e5cd', 0.3, 0.92, 0.3, { ...F, ry: -0.2 });
  ring(g, 0.055, 0.009, STEEL, 0.3, 0.935, 0.3, M, 6, 20);
  tube(g, [[0.35, 0.935, 0.3], [0.42, 0.935, 0.28], [0.45, 0.93, 0.25]], 0.012, STEEL, M, 10, 6);
}

function packCode(pack: PackId): string {
  const codes: Record<PackId, string> = {
    gentle: 'GEN',
    cozy: 'COZY',
    lively: 'LIVE',
    zingy: 'ZING',
    cool: 'COOL',
    sweet: 'SWEET',
    morning: 'MORN',
    vanillaCalm: 'VAN',
  };
  return codes[pack];
}

function buildShelfPacks(g: THREE.Group, item: PlacedItem): void {
  const packs: PackId[] = [];
  for (const id of PACK_IDS) {
    const n = item.shelf[id] ?? 0;
    for (let i = 0; i < n && packs.length < 12; i++) packs.push(id);
  }
  const rows = [0.415, 0.95];
  packs.forEach((pack, idx) => {
    const row = Math.floor(idx / 6);
    const col = idx % 6;
    const x = -0.72 + col * 0.288;
    const y = rows[row] ?? 1.56;
    const color = PACKS[pack].color;
    const boxG = new THREE.Group();
    boxG.position.set(x, y, 0.03);
    // Rounded tea carton with lid lip and foil bands.
    rbox(boxG, 0.225, 0.205, 0.17, 0.016, color, 0, 0, 0, { ...P, mat: { roughness: 0.52, clearcoat: 0.18, clearcoatRoughness: 0.4 } });
    rbox(boxG, 0.235, 0.032, 0.18, 0.01, color, 0, 0.1, 0, P);
    box(boxG, 0.226, 0.012, 0.172, BRASS, 0, 0.074, 0, M);
    box(boxG, 0.226, 0.01, 0.172, BRASS, 0, -0.088, 0, M);
    // Label plaque with pack-specific print.
    const lab = new THREE.Group();
    lab.position.set(0, -0.008, 0.087);
    rbox(lab, 0.165, 0.115, 0.012, 0.006, '#fbf3df', 0, 0, 0, P);
    const tex = textTexture(packCode(pack), { w: 256, h: 128, bg: '#fbf3df', fg: '#3a3127', size: 58 });
    const face = new THREE.Mesh(planeGeo(0.15, 0.1), paperMaterial(tex));
    face.position.z = 0.008;
    face.userData.noShadow = true;
    lab.add(face);
    boxG.add(lab);
    g.add(boxG);
  });
}

function buildShelf(g: THREE.Group, item: PlacedItem): void {
  g.add(blobShadow(1.95, 0.95, 0.56));
  // Base, feet and side frames.
  for (const x of [-0.88, 0.88]) {
    for (const z of [-0.24, 0.24]) rbox(g, 0.12, 0.09, 0.12, 0.02, BRASS, x, 0.045, z, M);
  }
  rbox(g, 1.92, 0.1, 0.62, 0.022, WALNUT, 0, 0.13, 0, W);
  rbox(g, 1.86, 0.08, 0.56, 0.018, OAK, 0, 0.2, 0, W);
  for (const x of [-0.92, 0.92]) {
    rbox(g, 0.085, 1.86, 0.58, 0.022, OAK, x, 1.1, -0.01, WM);
    rbox(g, 0.12, 0.12, 0.64, 0.03, WALNUT_D, x, 0.1, -0.01, W);
  }
  // Recessed beadboard back.
  rbox(g, 1.76, 1.82, 0.045, 0.015, '#d9c8a8', 0, 1.1, -0.3, P);
  for (let i = 0; i < 9; i++) box(g, 0.012, 1.68, 0.012, '#c3ad86', -0.72 + i * 0.18, 1.1, -0.274, P);
  // Shelves and centre divider.
  for (const y of [0.285, 0.82, 1.36, 1.86]) {
    rbox(g, 1.78, 0.055, 0.52, 0.015, OAK_L, 0, y, -0.01, W);
    box(g, 1.72, 0.014, 0.014, WALNUT, 0, y - 0.026, 0.245, W);
  }
  rbox(g, 0.035, 1.56, 0.46, 0.012, OAK, 0.36, 1.03, -0.04, W);
  // Crown molding and teal frieze.
  rbox(g, 1.98, 0.12, 0.68, 0.03, TEAL, 0, 2.08, -0.02, { ...P, mat: { roughness: 0.42, clearcoat: 0.25 } });
  rbox(g, 2.03, 0.055, 0.72, 0.02, OAK_L, 0, 2.165, -0.02, W);
  rbox(g, 1.9, 0.05, 0.6, 0.016, WALNUT, 0, 2.02, -0.02, W);
  // Top shelf ambience: jars, cups, trailing plant.
  addGlassJar(g, -0.62, 1.39, -0.04, 0.1, 0.26, '#7da05b', { labelText: 'LEAF' });
  addGlassJar(g, -0.35, 1.39, -0.04, 0.085, 0.22, '#e6bd55', { labelText: 'CALM' });
  addTeapot(g, 0.7, 1.39, -0.04, { scale: 0.48, color: '#eadfc8', rot: -0.4 });
  for (let i = 0; i < 3; i++) addCup(g, -0.03 + i * 0.13, 1.39, 0.02, { scale: 0.76, saucer: false });
  addLeafyHerb(g, 0.2, 1.39, -0.03, 0.55, '#6d9a62', true);
  buildShelfPacks(g, item);
}

function buildStorage(g: THREE.Group): void {
  g.add(blobShadow(0.95, 0.95, 0.62));
  // Slatted wooden crate.
  const c = new THREE.Group();
  c.position.y = 0.02;
  rbox(c, 0.84, 0.07, 0.8, 0.018, WALNUT_D, 0, 0.035, 0, W);
  const slatCols = [OAK_L, OAK, '#c08f5c'];
  for (let i = 0; i < 4; i++) {
    const yy = 0.12 + i * 0.175;
    // Front and back slats run along X; side slats run along Z.
    rbox(c, 0.8, 0.15, 0.035, 0.012, slatCols[i % 3], 0, yy, 0.39, W);
    rbox(c, 0.8, 0.15, 0.035, 0.012, slatCols[(i + 1) % 3], 0, yy, -0.39, W);
    rbox(c, 0.035, 0.15, 0.74, 0.012, slatCols[(i + 2) % 3], 0.39, yy, 0, W);
    rbox(c, 0.035, 0.15, 0.74, 0.012, slatCols[(i + 3) % 3], -0.39, yy, 0, W);
  }
  for (const x of [-0.385, 0.385]) {
    for (const z of [-0.385, 0.385]) {
      rbox(c, 0.075, 0.8, 0.075, 0.016, WALNUT, x, 0.42, z, W);
      rbox(c, 0.11, 0.04, 0.11, 0.012, BRASS, x, 0.02, z, M);
      rbox(c, 0.095, 0.055, 0.095, 0.012, IRON, x, 0.805, z, P);
      sph(c, 0.013, BRASS, x + (x > 0 ? 0.035 : -0.035), 0.805, z + (z > 0 ? 0.035 : -0.035), 8, 6, M);
    }
  }
  // Rope handles.
  for (const x of [-0.405, 0.405]) {
    tube(c, [[x, 0.6, -0.11], [x + (x > 0 ? 0.065 : -0.065), 0.55, 0], [x, 0.6, 0.11]], 0.018, '#c8a876', F, 14, 7);
  }
  // Open hinged lid.
  const lid = new THREE.Group();
  lid.position.set(0, 0.81, -0.39);
  lid.rotation.x = -1.05;
  for (let i = 0; i < 4; i++) rbox(lid, 0.84, 0.035, 0.18, 0.012, slatCols[i % 3], 0, 0.015, 0.1 + i * 0.19, W);
  for (const x of [-0.35, 0, 0.35]) rbox(lid, 0.07, 0.055, 0.82, 0.014, WALNUT, x, 0.01, 0.41, W);
  for (const x of [-0.36, 0.36]) rbox(lid, 0.09, 0.04, 0.09, 0.012, BRASS, x, 0.035, 0.03, M);
  c.add(lid);
  // Fill: two plump burlap sacks with produce and a jar resting on them.
  lathe(c, [[0.001, 0.09], [0.24, 0.09], [0.3, 0.14], [0.315, 0.3], [0.3, 0.44], [0.24, 0.53], [0.15, 0.57], [0.07, 0.585], [0.001, 0.58]], '#b89a6d', -0.05, 0, -0.08, 20, F);
  ring(c, 0.2, 0.014, '#8a6d46', -0.05, 0.43, -0.08, F, 6, 20).scale.set(1, 1, 1.32);
  lathe(c, [[0.001, 0.09], [0.17, 0.09], [0.22, 0.14], [0.23, 0.28], [0.22, 0.4], [0.18, 0.47], [0.11, 0.51], [0.06, 0.525], [0.001, 0.52]], '#c2a578', 0.16, 0, 0.15, 18, F);
  ring(c, 0.15, 0.012, '#9b7c52', 0.16, 0.39, 0.15, F, 6, 18);
  for (const [x, y, z, r, col] of [
    [-0.16, 0.6, 0.04, 0.072, '#7da05b'],
    [-0.04, 0.62, -0.05, 0.064, '#8aab5e'],
    [0.02, 0.6, 0.09, 0.062, '#e6bd55'],
    [0.13, 0.57, 0.12, 0.056, '#e8c22e'],
    [-0.06, 0.585, 0.15, 0.055, '#d98a3d'],
  ] as [number, number, number, number, string][]) {
    sph(c, r, col, x, y, z, 10, 8, { surface: 'foliage' });
  }
  addGlassJar(c, 0.16, 0.525, -0.12, 0.072, 0.2, '#a55f3b', { lid: BRASS, labelText: 'CHAI' });
  // Front plinth and label plate.
  rbox(c, 0.74, 0.08, 0.035, 0.015, WALNUT_D, 0, 0.2, 0.412, W);
  label(c, copy.world3d.stock, 0.36, 0.18, 0, 0.44, 0.415, { wpx: 384, hpx: 192, size: 78, border: '#6b432b' });
  g.add(c);
}

// ---------------------------------------------------------------------------
// Decor
// ---------------------------------------------------------------------------

function buildPlant(g: THREE.Group): void {
  g.add(blobShadow(0.75, 0.75, 0.62));
  // Terracotta planter with rim, saucer and soil.
  lathe(g, [[0.001, 0], [0.22, 0], [0.255, 0.025], [0.27, 0.16], [0.3, 0.34], [0.335, 0.42], [0.33, 0.47], [0.29, 0.47], [0.275, 0.42], [0.24, 0.36], [0.001, 0.36]], '#b9613e', 0, 0.02, 0, 28, { surface: 'ceramic', mat: { roughness: 0.72 } });
  ring(g, 0.328, 0.022, '#a55435', 0, 0.46, 0, { surface: 'ceramic', mat: { roughness: 0.72 } }, 8, 28);
  cyl(g, 0.27, 0.27, 0.03, SOIL, 0, 0.455, 0, 22, { surface: 'ground' });
  // Fiddle-leaf fig: staggered stems and broad glossy leaves.
  const stems: [number, number, number, number, number][] = [
    [0, 0, 0.44, 1.62, 0.012],
    [-0.08, 0.03, 0.44, 1.32, 0.014],
    [0.1, -0.05, 0.44, 1.18, 0.014],
  ];
  for (const [sx, sz, y0, y1, r] of stems) {
    tube(g, [[sx, y0, sz], [sx + 0.02, y0 + (y1 - y0) * 0.45, sz - 0.015], [sx - 0.02, y1, sz + 0.015]], r, '#6b5335', W, 16, 6);
  }
  const leaves: [number, number, number, number, number, number, string][] = [
    [0.0, 1.58, 0.0, 0.38, 0.4, 0.36, '#6d9b5f'],
    [0.0, 1.44, 0.0, 0.56, 0.52, 0.4, '#5f8a58'],
    [0.02, 1.3, 0.0, 0.66, 0.62, 0.44, '#77a469'],
    [0.0, 1.16, -0.01, 0.72, 0.72, 0.42, '#5c8955'],
    [-0.01, 1.02, 0.0, 0.8, 0.86, 0.45, '#6f9b5e'],
    [0.01, 0.9, 0.0, 0.86, 0.96, 0.46, '#557f4f'],
    [-0.08, 1.28, 0.03, 0.32, 0.36, 0.38, '#7ba66b'],
    [-0.08, 1.16, 0.03, 0.5, 0.55, 0.4, '#67935b'],
    [-0.08, 1.02, 0.03, 0.62, 0.72, 0.42, '#5c8955'],
    [-0.07, 0.88, 0.03, 0.7, 0.84, 0.4, '#77a469'],
    [0.1, 1.14, -0.05, 0.28, 0.3, 0.36, '#78a567'],
    [0.1, 1.03, -0.05, 0.46, 0.5, 0.4, '#5f8a58'],
    [0.1, 0.9, -0.05, 0.58, 0.66, 0.42, '#6d9b5f'],
    [0.09, 0.76, -0.05, 0.66, 0.76, 0.4, '#557f4f'],
    [0.0, 1.7, 0.0, 0.16, 0.18, 0.3, '#8ab277'],
  ];
  leaves.forEach(([sx, y, sz, ry, rz, len, col], i) => {
    leaf(g, len + 0.12, len * 0.62, col, sx, y, sz, ry, rz, 0, { surface: 'foliage' });
    // Bright midrib for a crisper leaf silhouette.
    leaf(g, len * 0.82, len * 0.12, i % 2 ? '#8cb57a' : '#93ba80', sx, y + 0.002, sz, ry, rz, 0, { surface: 'foliage' });
  });
}

function buildVase(g: THREE.Group): void {
  g.add(blobShadow(0.75, 0.75, 0.62));
  // Oak plant stand with drawer and lower shelf.
  rbox(g, 0.46, 0.06, 0.42, 0.018, OAK_L, 0, 0.55, 0, WM);
  rbox(g, 0.42, 0.52, 0.38, 0.03, CREAM, 0, 0.29, 0, P);
  rbox(g, 0.36, 0.16, 0.03, 0.014, CREAM_L, 0, 0.44, 0.196, P);
  sph(g, 0.022, BRASS, 0, 0.44, 0.225, 12, 10, M);
  rbox(g, 0.34, 0.16, 0.02, 0.012, '#dcc9a5', 0, 0.24, 0.195, P);
  for (const x of [-0.2, 0.2]) {
    for (const z of [-0.17, 0.17]) {
      rbox(g, 0.055, 0.12, 0.055, 0.014, WALNUT, x, 0.06, z, W);
      rbox(g, 0.075, 0.05, 0.075, 0.012, BRASS, x, 0.025, z, M);
    }
  }
  // Curved ceramic vase with a hand-painted band.
  lathe(g, [[0.001, 0], [0.1, 0], [0.12, 0.025], [0.155, 0.12], [0.17, 0.25], [0.15, 0.36], [0.095, 0.45], [0.075, 0.5], [0.095, 0.54], [0.09, 0.565], [0.07, 0.565], [0.06, 0.52], [0.001, 0.5]], '#d78d67', 0, 0.58, 0, 26, { surface: 'ceramic', mat: { roughness: 0.22, clearcoat: 0.5, clearcoatRoughness: 0.15 } });
  ring(g, 0.167, 0.014, TEAL_D, 0, 0.74, 0, { surface: 'ceramic', mat: { roughness: 0.3 } }, 6, 26);
  ring(g, 0.108, 0.009, BRASS, 0, 1.043, 0, M, 6, 22);
  // Bouquet: curved stems, leaves and layered flowers.
  const blooms: [number, number, number, string, number][] = [
    [0.0, 1.56, 0.0, '#e8c14c', 1.1],
    [-0.21, 1.42, 0.08, '#d98a86', 0.95],
    [0.2, 1.46, -0.03, '#f1e5cc', 1.0],
    [0.09, 1.32, 0.18, '#d98a86', 0.86],
    [-0.13, 1.3, -0.14, '#e8c14c', 0.86],
    [0.25, 1.28, 0.1, '#c86f5e', 0.8],
    [-0.05, 1.22, 0.05, '#f1e5cc', 0.75],
  ];
  blooms.forEach(([bx, by, bz, color, s], i) => {
    tube(g, [[0, 1.02, 0], [bx * 0.45, 1.2 + (by - 1.2) * 0.35, bz * 0.45], [bx * 0.85, by - 0.14, bz * 0.85], [bx, by - 0.014, bz]], 0.009, '#5f8a58', { surface: 'foliage' }, 12, 5);
    leaf(g, 0.19, 0.08, i % 2 ? '#6d9b5f' : '#557f4f', bx * 0.55, 1.15 + (by - 1.2) * 0.35, bz * 0.55, i * 1.3, 0.7 + (i % 2) * 0.25, 0.2, { surface: 'foliage' });
    addFlower(g, bx, by, bz, color, s * 0.85, 0.15 + (i % 3) * 0.08, i * 0.6 - 0.3);
  });
}

function buildLamp(g: THREE.Group): void {
  g.add(blobShadow(0.68, 0.68, 0.65));
  // Weighted bronze base and turned brass column.
  lathe(g, [[0.001, 0], [0.25, 0], [0.27, 0.018], [0.255, 0.05], [0.19, 0.075], [0.085, 0.105], [0.055, 0.14], [0.001, 0.14]], '#4f4238', 0, 0, 0, 28, M);
  ring(g, 0.25, 0.012, BRASS, 0, 0.03, 0, M, 6, 28);
  lathe(g, [[0.001, 0.13], [0.045, 0.13], [0.038, 0.2], [0.03, 0.55], [0.048, 0.62], [0.03, 0.69], [0.027, 1.05], [0.05, 1.13], [0.032, 1.21], [0.026, 1.5], [0.04, 1.55], [0.001, 1.56]], BRASS, 0, 0, 0, 18, M);
  for (const y of [0.3, 0.92]) sph(g, 0.048, '#5d4a38', 0, y, 0, 10, 8, M);
  // Pleated fabric shade with top/bottom rims and inner glow.
  const outer = new THREE.Mesh(
    new THREE.CylinderGeometry(0.23, 0.37, 0.44, 36, 1, true),
    pbrMaterial('#f0d79f', { surface: 'fabric', side: THREE.DoubleSide, roughness: 0.82, emissive: 0x9a6a2c, emissiveIntensity: 0.6 }),
  );
  outer.position.y = 1.72;
  outer.userData.noShadow = true;
  outer.userData.keepSeparate = true;
  g.add(outer);
  const inner = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.35, 0.41, 28, 1, true),
    pbrMaterial('#ffe8bb', { surface: 'fabric', side: THREE.BackSide, roughness: 0.9, emissive: 0xffc56b, emissiveIntensity: 1.2 }),
  );
  inner.position.y = 1.72;
  inner.userData.noShadow = true;
  inner.userData.keepSeparate = true;
  g.add(inner);
  ring(g, 0.23, 0.012, BRASS, 0, 1.94, 0, M, 6, 32);
  ring(g, 0.37, 0.014, BRASS, 0, 1.5, 0, M, 6, 32);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    tube(g, [[Math.cos(a) * 0.23, 1.94, Math.sin(a) * 0.23], [Math.cos(a) * 0.3, 1.72, Math.sin(a) * 0.3], [Math.cos(a) * 0.37, 1.5, Math.sin(a) * 0.37]], 0.007, '#e6c98e', { surface: 'fabric' }, 10, 5);
  }
  sph(g, 0.075, '#fff0c8', 0, 1.64, 0, 12, 8, { ...P, mat: { emissive: 0xffbe63, emissiveIntensity: 1.8, roughness: 0.3 } });
  // Pull chain with brass bead.
  tube(g, [[0.11, 1.56, 0.08], [0.12, 1.4, 0.1], [0.12, 1.25, 0.1]], 0.005, BRASS, M, 10, 5);
  sph(g, 0.026, BRASS, 0.12, 1.23, 0.1, 10, 8, M);
}

function buildTeaset(g: THREE.Group): void {
  g.add(blobShadow(0.8, 0.8, 0.64));
  // Console table with lower shelf and turned legs.
  rbox(g, 0.62, 0.055, 0.54, 0.02, OAK_L, 0, 0.57, 0, WM);
  rbox(g, 0.57, 0.025, 0.49, 0.01, '#c99761', 0, 0.605, 0, W);
  for (const x of [-0.25, 0.25]) {
    for (const z of [-0.21, 0.21]) {
      lathe(g, [[0.001, 0], [0.03, 0], [0.04, 0.03], [0.028, 0.08], [0.038, 0.14], [0.026, 0.3], [0.04, 0.48], [0.03, 0.55], [0.001, 0.55]], WALNUT, x, 0, z, 14, WM);
      cyl(g, 0.033, 0.033, 0.022, BRASS, x, 0.012, z, 12, M);
    }
  }
  rbox(g, 0.52, 0.035, 0.44, 0.012, OAK, 0, 0.18, 0, W);
  // Embroidered runner.
  rbox(g, 0.5, 0.008, 0.33, 0.004, CREAM_L, 0, 0.622, 0.06, F);
  rbox(g, 0.48, 0.009, 0.025, 0.004, TEAL, 0, 0.624, -0.06, F);
  rbox(g, 0.48, 0.009, 0.025, 0.004, TEAL, 0, 0.624, 0.16, F);
  // Brass serving tray.
  lathe(g, [[0.001, 0], [0.25, 0], [0.28, 0.012], [0.285, 0.02], [0.27, 0.022], [0.24, 0.008], [0.001, 0.008]], BRASS, 0, 0.62, 0, 30, M);
  // Porcelain tea service, spaced so each piece clears its neighbours.
  addTeapot(g, -0.02, 0.63, -0.04, { scale: 0.76, color: PORCELAIN, accent: BRASS, rot: 0.35 });
  addCup(g, -0.17, 0.63, 0.1, { scale: 0.8, rot: 0.5 });
  addCup(g, 0.14, 0.63, 0.11, { scale: 0.8, rot: -0.5, tea: '#b4773f' });
  // Sugar bowl and creamer.
  lathe(g, [[0.001, 0], [0.04, 0], [0.056, 0.024], [0.06, 0.06], [0.048, 0.088], [0.054, 0.1], [0.044, 0.105], [0.032, 0.092], [0.001, 0.088]], PORCELAIN, 0.02, 0.635, 0.18, 18, C);
  sph(g, 0.018, BRASS, 0.02, 0.748, 0.18, 10, 8, M);
  lathe(g, [[0.001, 0], [0.038, 0], [0.055, 0.03], [0.06, 0.085], [0.052, 0.095], [0.045, 0.04], [0.001, 0.03]], '#d9a76a', -0.21, 0.635, -0.1, 18, { ...C, mat: { roughness: 0.3, clearcoat: 0.4 } });
  torus(g, 0.03, 0.007, PORCELAIN, -0.265, 0.7, -0.1, C, 6, 14);
  // Two-tier cake stand with pastries on the lower shelf.
  const stand = new THREE.Group();
  stand.position.set(0, 0.1975, 0.02);
  cyl(stand, 0.016, 0.028, 0.26, BRASS, 0, 0.13, 0, 14, M);
  for (const [y, r] of [[0.06, 0.115], [0.2, 0.08]] as [number, number][]) {
    lathe(stand, [[0.001, 0], [r, 0], [r + 0.012, 0.008], [r, 0.014], [0.001, 0.014]], PORCELAIN, 0, y, 0, 24, C);
    ring(stand, r + 0.008, 0.005, BRASS, 0, y + 0.012, 0, M, 5, 24);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    sph(stand, 0.033, i % 2 ? '#d98a86' : '#e8c14c', Math.cos(a) * 0.062, 0.104, Math.sin(a) * 0.062, 12, 8, { surface: 'ceramic' });
    if (i < 3) sph(stand, 0.024, i % 2 ? '#f1e5cc' : '#b56a43', Math.cos(a + 0.5) * 0.038, 0.238, Math.sin(a + 0.5) * 0.038, 12, 8, { surface: 'ceramic' });
  }
  sph(stand, 0.02, BRASS, 0, 0.272, 0, 12, 10, M);
  g.add(stand);
}

function buildFolding(g: THREE.Group): void {
  g.add(blobShadow(1.7, 0.75, 0.52));
  // Four-panel shoji screen with lattice, translucent paper and painted blossom.
  const paper = '#f3ead5';
  const panelXs = [-0.63, -0.21, 0.21, 0.63];
  panelXs.forEach((px, i) => {
    const panel = new THREE.Group();
    panel.position.set(px, 0, i % 2 === 0 ? -0.045 : 0.045);
    panel.rotation.y = i % 2 === 0 ? 0.13 : -0.13;
    for (const x of [-0.2, 0.2]) rbox(panel, 0.045, 1.58, 0.05, 0.012, WALNUT, x, 0.82, 0, W);
    for (const y of [0.06, 1.58]) rbox(panel, 0.4, 0.055, 0.055, 0.014, WALNUT, 0, y, 0, W);
    for (const z of [-0.022, 0.022]) {
      rbox(panel, 0.35, 1.455, 0.014, 0.005, paper, 0, 0.82, z, { ...P, mat: { roughness: 0.92, side: THREE.DoubleSide, emissive: 0x4a3d2c, emissiveIntensity: 0.08 } });
      for (const x of [-0.105, 0, 0.105]) rbox(panel, 0.016, 1.46, 0.018, 0.004, WALNUT, x, 0.82, z + Math.sign(z) * 0.014, W);
      for (const y of [0.35, 0.64, 0.93, 1.22, 1.48]) rbox(panel, 0.35, 0.016, 0.018, 0.004, WALNUT, 0, y, z + Math.sign(z) * 0.014, W);
    }
    // Painted branch motif visible on both faces.
    const blossomColors = ['#d98a86', '#e6a5a0', '#f1e5cc'];
    for (let b = 0; b < 4; b++) {
      const by = 0.42 + b * 0.27;
      const bx = (i % 2 === 0 ? 1 : -1) * (0.06 - b * 0.018) + 0.02 * Math.sin(b * 2 + i);
      for (const side of [-1, 1]) {
        sph(panel, 0.036, blossomColors[(b + i) % 3], bx, by, side * 0.033, 10, 6, P).scale.set(1, 0.95, 0.26);
        sph(panel, 0.014, '#e8c14c', bx, by, side * 0.04, 8, 6, P).scale.set(1, 1, 0.28);
      }
    }
    rbox(panel, 0.34, 0.045, 0.12, 0.014, WALNUT_D, 0, 0.024, 0, W);
    if (i < panelXs.length - 1) {
      for (const y of [0.4, 1.22]) cyl(panel, 0.025, 0.025, 0.07, BRASS, 0.215, y, 0, 12, M);
    }
    g.add(panel);
  });
}

// ---------------------------------------------------------------------------
// Grow plots
// ---------------------------------------------------------------------------

function addCropPlant(g: THREE.Group, crop: IngredientId, leafy: string, height: number, stage: number, tilt: number, ox = 0, oz = 0): void {
  const pg = new THREE.Group();
  pg.position.set(ox, 0.34, oz);
  pg.rotation.z = tilt;
  const stemCol = '#5f8a58';
  tube(pg, [[0, 0, 0], [0.015, height * 0.45, 0.01], [-0.01, height, 0]], Math.max(0.012, 0.018 + stage * 0.004), stemCol, { surface: 'foliage' }, 12, 6);
  const pairs = stage === 1 ? 3 : 4;
  const leafLen = stage === 1 ? 0.16 : stage === 2 ? 0.22 : 0.27;
  for (let j = 0; j < pairs; j++) {
    const y = height * (0.22 + (j / pairs) * 0.68);
    const a = j * 2.15 + ox * 9;
    leaf(pg, leafLen * (1 - j * 0.06), leafLen * 0.55, j % 2 ? leafy : '#5f8a58', 0, y, 0, -a, 0.95 - j * 0.08, 0, { surface: 'foliage' });
    leaf(pg, leafLen * 0.9, leafLen * 0.44, j % 2 ? '#6d9b5f' : leafy, 0, y + 0.015, 0, -a - 2.2, 0.88, 0, { surface: 'foliage' });
  }
  if (stage >= 2) {
    leaf(pg, leafLen * 0.8, leafLen * 0.42, '#7ba66b', 0, height * 0.96, 0, 0.4, 0.36, 0, { surface: 'foliage' });
  }
  if (stage === 3) {
    if (crop === 'chamomile') {
      for (const [fx, fy, fz] of [
        [0.04, height + 0.02, 0.03],
        [-0.12, height - 0.02, 0.06],
        [0.1, height - 0.11, -0.07],
      ] as [number, number, number][]) {
        tube(pg, [[0, 0, 0], [fx * 0.45, fy * 0.55, fz * 0.45], [fx, fy - 0.014, fz]], 0.008, '#5f8a58', { surface: 'foliage' }, 12, 5);
        addFlower(pg, fx, fy, fz, '#f8efe0', 0.62, 0.3, 0.2);
      }
    } else if (crop === 'peppermint') {
      tube(pg, [[0, 0, 0], [-0.03, height * 0.55, 0.02], [-0.06, height + 0.006, 0.04]], 0.008, '#5f8a58', { surface: 'foliage' }, 12, 5);
      tube(pg, [[0, 0, 0], [0.045, height * 0.5, -0.02], [0.09, height - 0.064, -0.04]], 0.008, '#5f8a58', { surface: 'foliage' }, 12, 5);
      addFlower(pg, -0.06, height + 0.02, 0.04, '#b784d6', 0.55, 0.2, 0.2, '#e8c14c');
      addFlower(pg, 0.09, height - 0.05, -0.04, '#c79bdc', 0.48, 0.25, -0.2, '#e8c14c');
    } else if (crop === 'lemon') {
      for (const [fx, fy, fz] of [
        [0.1, height * 0.58, 0.08],
        [-0.11, height * 0.72, 0.03],
        [0.03, height * 0.42, -0.1],
      ] as [number, number, number][]) {
        sph(pg, 0.055, '#f0cf3f', fx, fy, fz, 10, 8, { surface: 'foliage' }).scale.set(1.1, 0.95, 0.95);
      }
    } else if (crop === 'green' || crop === 'black') {
      for (let j = 0; j < 4; j++) {
        const a = j * 1.57 + 0.4;
        leaf(pg, 0.21, 0.1, j % 2 ? leafy : '#557f4f', 0, height * 0.7, 0, -a, 0.7, 0, { surface: 'foliage' });
      }
    } else {
      sph(pg, 0.06, leafy, 0.03, height * 0.78, 0.05, 12, 8, { surface: 'foliage' });
      sph(pg, 0.05, '#e8c14c', -0.04, height * 0.62, -0.04, 12, 8, { surface: 'foliage' });
    }
  }
  g.add(pg);
}

function buildGrowPlot(g: THREE.Group, item: PlacedItem): void {
  g.add(blobShadow(0.92, 0.92, 0.64));
  // Raised cedar planter with metal corner guards.
  rbox(g, 0.9, 0.26, 0.9, 0.025, '#9b7244', 0, 0.17, 0, W);
  for (const [w, d, x, z] of [
    [0.94, 0.075, 0, -0.43],
    [0.94, 0.075, 0, 0.43],
    [0.075, 0.94, -0.43, 0],
    [0.075, 0.94, 0.43, 0],
  ] as [number, number, number, number][]) {
    rbox(g, w, 0.075, d, 0.014, OAK_L, x, 0.33, z, W);
  }
  for (const x of [-0.43, 0.43]) {
    for (const z of [-0.43, 0.43]) {
      rbox(g, 0.085, 0.32, 0.085, 0.016, WALNUT, x, 0.17, z, W);
      rbox(g, 0.1, 0.035, 0.1, 0.012, BRASS, x, 0.345, z, M);
      rbox(g, 0.095, 0.045, 0.095, 0.012, BRASS, x, 0.03, z, M);
    }
  }
  box(g, 0.76, 0.045, 0.02, WALNUT_D, 0, 0.17, 0.452, W);
  // Soil.
  rbox(g, 0.8, 0.06, 0.8, 0.02, '#5d4631', 0, 0.3, 0, { surface: 'ground' });
  const p: PlotState | null = item.plot;
  if (!p || !p.crop) {
    // Empty plot still reads as a cared-for garden bed with a brass marker plate.
    rbox(g, 0.1, 0.015, 0.1, 0.004, BRASS, 0.33, 0.34, -0.33, M);
    return;
  }
  const def = INGREDIENTS[p.crop];
  const leafy = def.cropColor;
  const droop = !p.watered && p.stage < 3;
  const tilt = droop ? 0.3 : 0;
  const soil = droop ? '#75604a' : p.fertilized ? '#42301f' : '#5d4631';
  rbox(g, 0.76, 0.035, 0.76, 0.014, soil, 0, 0.332, 0, { surface: 'ground' });
  // Small crop marker stake.
  rbox(g, 0.045, 0.22, 0.02, 0.008, OAK_L, -0.37, 0.46, -0.36, { ...W, rx: 0.14, rz: 0.08 });
  label(g, def.id.slice(0, 3).toUpperCase(), 0.085, 0.05, -0.368, 0.51, -0.348, { bg: '#f2e5ca', fg: '#3a3127', size: 64, wpx: 128, hpx: 64 });
  if (p.stage === 0) {
    for (let i = 0; i < 6; i++) {
      const sx = -0.25 + (i % 3) * 0.25;
      const sz = -0.2 + Math.floor(i / 3) * 0.36;
      const sprout = new THREE.Group();
      sprout.position.set(sx, 0.325, sz);
      sprout.rotation.z = tilt * (i % 2 === 0 ? 1 : -1);
      cyl(sprout, 0.012, 0.018, 0.12, '#6d9b5f', 0, 0.06, 0, 8, { surface: 'foliage' });
      leaf(sprout, 0.11, 0.065, leafy, 0, 0.12, 0, 0.4, 0.95, 0, { surface: 'foliage' });
      leaf(sprout, 0.105, 0.06, '#77a469', 0, 0.115, 0, -2.5, 0.95, 0, { surface: 'foliage' });
      g.add(sprout);
    }
    return;
  }
  const count = p.stage === 1 ? 3 : p.stage === 2 ? 5 : 4;
  const height = p.stage === 1 ? 0.24 : p.stage === 2 ? 0.42 : 0.46;
  for (let i = 0; i < count; i++) {
    const sx = -0.24 + (i % 3) * 0.24 + (p.stage === 3 ? 0.04 : 0);
    const sz = -0.18 + Math.floor(i / 3) * 0.32;
    addCropPlant(g, p.crop, leafy, height, p.stage, tilt * (i % 2 === 0 ? 1 : -1), sx, sz);
  }
}

// ---------------------------------------------------------------------------
// Automation props
// ---------------------------------------------------------------------------

function autoOrderScreenTexture(): THREE.Texture {
  return canvasTexture('auto-order-screen', 480, 560, (ctx, w, h) => {
    ctx.fillStyle = '#f6ecd8';
    ctx.fillRect(0, 0, w, h);
    // Deep teal header band with the screen title.
    ctx.fillStyle = '#244340';
    ctx.fillRect(0, 0, w, 96);
    ctx.fillStyle = '#d7b472';
    ctx.fillRect(0, 96, w, 5);
    ctx.fillStyle = '#f2e6c8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = "700 36px Georgia, 'Times New Roman', serif";
    const title = copy.world3d.autoOrder.replace('\n', ' ').toUpperCase();
    ctx.fillText(title, w / 2, 50);
    // Order lines with prices and selection dots.
    const rows: [string, string][] = [
      ['Green Cloud', '5'],
      ['Cozy Chamomile', '5'],
      ['Lively Lemon', '6'],
      ['Zingy Ginger', '6'],
      ['Cool Mint', '6'],
      ['Sweet Chai', '6'],
    ];
    rows.forEach(([name, price], i) => {
      const y = 140 + i * 52;
      ctx.fillStyle = i === 1 ? '#2e6b63' : '#e4d7ba';
      ctx.beginPath();
      ctx.arc(48, y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3a3127';
      ctx.textAlign = 'left';
      ctx.font = "600 26px Georgia, 'Times New Roman', serif";
      ctx.fillText(name, 78, y + 2);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#8a5a2c';
      ctx.fillText(`$${price}`, w - 34, y + 2);
      ctx.fillStyle = 'rgba(90,70,40,0.14)';
      ctx.fillRect(34, y + 24, w - 68, 2);
    });
    // Order button and footer status strip.
    ctx.fillStyle = '#c9a35a';
    ctx.fillRect(56, 462, w - 112, 56);
    ctx.fillStyle = '#244340';
    ctx.textAlign = 'center';
    ctx.font = "700 26px Georgia, 'Times New Roman', serif";
    ctx.fillText('PLACE ORDER', w / 2, 491);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === 0 ? '#7be0a0' : 'rgba(36,67,64,0.3)';
      ctx.beginPath();
      ctx.arc(34 + i * 20, 540, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function buildAutoOrder(g: THREE.Group): void {
  g.add(blobShadow(0.82, 0.68, 0.64));
  // Weighted pedestal with brass feet.
  rbox(g, 0.66, 0.09, 0.5, 0.025, CHAR, 0, 0.06, 0, P);
  rbox(g, 0.6, 0.035, 0.44, 0.014, TEAL, 0, 0.12, 0, { ...P, mat: { roughness: 0.3, clearcoat: 0.5 } });
  for (const x of [-0.26, 0.26]) for (const z of [-0.19, 0.19]) cyl(g, 0.032, 0.04, 0.04, BRASS, x, 0.022, z, 12, M);
  rbox(g, 0.5, 0.56, 0.34, 0.05, TEAL, 0, 0.4, 0, { ...P, mat: { roughness: 0.32, clearcoat: 0.55, clearcoatRoughness: 0.25 } });
  rbox(g, 0.52, 0.065, 0.37, 0.025, BRASS, 0, 0.7, 0, M);
  for (let i = 0; i < 5; i++) box(g, 0.22, 0.012, 0.008, TEAL_D, 0, 0.2 + i * 0.035, 0.174, P);
  // Angled display housing with a raised glass screen.
  const screenG = new THREE.Group();
  screenG.position.set(0, 1.08, 0.025);
  rbox(screenG, 0.56, 0.68, 0.21, 0.055, CREAM_L, 0, 0, 0, P);
  rbox(screenG, 0.5, 0.58, 0.05, 0.04, CHAR, 0, 0.015, 0.107, P);
  screenPlane(screenG, autoOrderScreenTexture(), 0.43, 0.51, 0, 0.02, 0.135);
  rbox(screenG, 0.54, 0.06, 0.22, 0.025, TEAL, 0, 0.34, 0, P);
  rbox(screenG, 0.5, 0.05, 0.2, 0.02, OAK_L, 0, -0.34, 0, W);
  sph(screenG, 0.035, '#d7efe9', 0, 0.34, 0.12, 12, 8, { ...P, mat: { emissive: 0x77bfb0, emissiveIntensity: 0.6 } });
  for (const sx of [-0.287, 0.287]) rbox(screenG, 0.01, 0.5, 0.02, 0.004, BRASS, sx, 0, 0.09, M);
  g.add(screenG);
  // Card slot, receipt slot, keypad and shelf lip.
  rbox(g, 0.3, 0.1, 0.09, 0.025, CREAM, 0, 0.77, 0.21, P);
  rbox(g, 0.2, 0.008, 0.012, 0.004, CHAR, 0, 0.77, 0.262, P);
  rbox(g, 0.1, 0.008, 0.008, 0.003, '#161a1c', 0.09, 0.79, 0.264, P);
  const slip = new THREE.Mesh(planeGeo(0.13, 0.075), paperMaterial(receiptTexture()));
  slip.position.set(-0.07, 0.775, 0.276);
  slip.rotation.set(-0.35, 0, 0);
  slip.userData.noShadow = true;
  g.add(slip);
  rbox(g, 0.34, 0.025, 0.09, 0.01, OAK, 0, 0.82, 0.25, W);
  for (let i = 0; i < 4; i++) rbox(g, 0.05, 0.022, 0.035, 0.008, i === 3 ? COPPER : CREAM_L, -0.09 + i * 0.06, 0.845, 0.25, P);
  // Sensor camera, status beacon and rear cable.
  rbox(g, 0.12, 0.07, 0.1, 0.022, CHAR, 0, 1.44, 0.08, P);
  cyl(g, 0.026, 0.03, 0.035, '#1a2024', 0, 1.44, 0.14, 16, { ...P, rx: Math.PI / 2 });
  cyl(g, 0.008, 0.008, 0.16, BRASS, 0.14, 1.5, -0.03, 10, M);
  sph(g, 0.028, '#7be0a0', 0.14, 1.6, -0.03, 12, 8, { ...P, mat: { emissive: 0x35a46a, emissiveIntensity: 0.9 } });
  tube(g, [[0.2, 0.74, -0.18], [0.26, 0.5, -0.24], [0.24, 0.2, -0.22], [0.3, 0.08, -0.2]], 0.018, CHAR, P, 18, 7);
}

function buildBotDock(g: THREE.Group, accent: string): void {
  g.add(blobShadow(0.9, 0.9, 0.62));
  // Low charging pad with a glowing ring and brass contact pads.
  lathe(g, [[0.001, 0], [0.39, 0], [0.42, 0.015], [0.42, 0.075], [0.4, 0.095], [0.34, 0.105], [0.001, 0.105]], CHAR, 0, 0, 0, 32, P);
  ring(g, 0.36, 0.018, accent, 0, 0.102, 0, { ...P, mat: { emissive: accent, emissiveIntensity: 0.65, roughness: 0.35 } }, 7, 32);
  lathe(g, [[0.001, 0.1], [0.32, 0.1], [0.34, 0.11], [0.33, 0.135], [0.001, 0.135]], '#394247', 0, 0, 0, 28, P);
  ring(g, 0.24, 0.012, BRASS, 0, 0.142, 0, M, 6, 28);
  for (const [x, z] of [
    [-0.17, -0.13],
    [0.17, -0.13],
    [-0.17, 0.14],
    [0.17, 0.14],
  ] as [number, number][]) {
    rbox(g, 0.09, 0.018, 0.09, 0.008, BRASS, x, 0.15, z, M);
    sph(g, 0.018, '#7be0a0', x, 0.163, z, 10, 8, { ...P, mat: { emissive: 0x3da36c, emissiveIntensity: 0.8 } });
  }
  // Corner guides, label and charge cable.
  for (const [x, z] of [
    [-0.36, -0.36],
    [0.36, -0.36],
    [-0.36, 0.36],
    [0.36, 0.36],
  ] as [number, number][]) {
    rbox(g, 0.09, 0.16, 0.09, 0.025, '#515c62', x, 0.1, z, M);
    rbox(g, 0.07, 0.03, 0.07, 0.01, accent, x, 0.19, z, { ...P, mat: { emissive: accent, emissiveIntensity: 0.25 } });
  }
  tube(g, [[0.22, 0.075, -0.27], [0.3, 0.055, -0.34], [0.35, 0.045, -0.39], [0.28, 0.04, -0.43]], 0.02, '#24292c', P, 14, 6);
  rbox(g, 0.12, 0.038, 0.06, 0.012, '#333b3f', 0.26, 0.03, -0.44, P);
}

function buildPrepRobot(g: THREE.Group): void {
  g.add(blobShadow(1.95, 0.95, 0.58));
  // Stainless preparation counter.
  for (const x of [-0.72, 0, 0.72]) {
    for (const z of [-0.3, 0.3]) {
      rbox(g, 0.085, 0.1, 0.085, 0.02, BRASS, x, 0.05, z, M);
    }
  }
  rbox(g, 1.82, 0.08, 0.68, 0.025, CHAR, 0, 0.12, 0, P);
  rbox(g, 1.86, 0.68, 0.74, 0.045, STEEL, 0, 0.49, 0, M);
  rbox(g, 1.88, 0.065, 0.8, 0.022, '#c2c8ca', 0, 0.86, 0, { ...M, mat: { roughness: 0.25 } });
  rbox(g, 1.86, 0.06, 0.78, 0.02, OAK_L, 0, 0.905, 0, WM);
  box(g, 1.84, 0.016, 0.014, BRASS, 0, 0.878, 0.4, M);
  // Drawer fronts and handles.
  for (const x of [-0.48, 0.48]) {
    rbox(g, 0.82, 0.5, 0.035, 0.018, '#b9c0c2', x, 0.48, 0.37, M);
    rbox(g, 0.66, 0.36, 0.018, 0.012, '#aeb5b7', x, 0.48, 0.39, M);
    rbox(g, 0.28, 0.025, 0.035, 0.012, BRASS, x, 0.6, 0.42, M);
  }
  rbox(g, 0.6, 0.025, 0.04, 0.012, BRASS, 0, 0.8, 0.4, M);
  // Screen on drawer face.
  rbox(g, 0.36, 0.25, 0.045, 0.02, CHAR, 0.48, 0.45, 0.405, P);
  screenPlane(g, textTexture(copy.world3d.prep, { bg: '#d7efe9', fg: '#1f4b4c', size: 64 }), 0.3, 0.19, 0.48, 0.45, 0.43);
  for (let i = 0; i < 3; i++) sph(g, 0.015, i === 0 ? '#7be0a0' : '#d9d2bd', 0.34 + i * 0.045, 0.57, 0.43, 8, 6, { ...P, mat: { emissive: i === 0 ? 0x2f8f55 : 0x000000, emissiveIntensity: 0.7 } });
  // Articulated robot arm: pedestal, joints, tapered links, gripper.
  const arm = new THREE.Group();
  arm.position.set(-0.52, 0.935, -0.06);
  cyl(arm, 0.13, 0.16, 0.11, CHAR, 0, 0.055, 0, 20, P);
  ring(arm, 0.135, 0.018, BRASS, 0, 0.105, 0, M, 6, 20);
  cyl(arm, 0.08, 0.09, 0.18, TEAL, 0, 0.17, 0, 18, { ...P, mat: { roughness: 0.3, clearcoat: 0.5 } });
  sph(arm, 0.105, CHAR, 0, 0.28, 0, 12, 10, P);
  ring(arm, 0.106, 0.018, BRASS, 0, 0.28, 0, { ...M, mat: { roughness: 0.2, metalness: 0.9, envMapIntensity: 1.25 } }, 6, 24);
  const upper = capsule(arm, 0.065, 0.34, STEEL, -0.13, 0.44, 0, M, 12);
  upper.rotation.z = 0.52;
  sph(arm, 0.085, CHAR, -0.25, 0.61, 0, 12, 8, P);
  ring(arm, 0.086, 0.014, BRASS, -0.25, 0.61, 0, M, 6, 22);
  const fore = capsule(arm, 0.055, 0.34, STEEL, 0.02, 0.71, 0.02, M, 12);
  fore.rotation.z = -1.05;
  sph(arm, 0.07, TEAL, 0.2, 0.71, 0.03, 12, 8, { ...P, mat: { roughness: 0.3, clearcoat: 0.5 } });
  cyl(arm, 0.04, 0.045, 0.1, CHAR, 0.2, 0.63, 0.03, 14, P);
  for (const sx of [-0.045, 0.045]) {
    const finger = rbox(arm, 0.028, 0.17, 0.055, 0.012, STEEL, 0.2 + sx, 0.53, 0.03, { ...M, rz: sx > 0 ? 0.16 : -0.16 });
    void finger;
  }
  tube(arm, [[-0.05, 0.3, -0.07], [-0.15, 0.46, -0.08], [-0.23, 0.58, -0.06]], 0.015, '#24292c', P, 14, 6);
  g.add(arm);
  // Prep area: cutting board, knife, bowls of prepped ingredients.
  rbox(g, 0.68, 0.04, 0.5, 0.016, OAK_L, 0.32, 0.955, 0.05, W);
  rbox(g, 0.6, 0.012, 0.42, 0.006, '#d8b383', 0.32, 0.978, 0.05, W);
  const prepKnife = makeChefKnife();
  prepKnife.position.set(0.17, 0.985, -0.07);
  prepKnife.rotation.y = 0.22;
  g.add(prepKnife);
  const chips: [number, number, string][] = [
    [0.35, 0.0, '#7da05b'],
    [0.42, 0.08, '#e6bd55'],
    [0.29, 0.1, '#f0cf3f'],
    [0.46, -0.03, '#d98a3d'],
    [0.38, 0.14, '#6f9b48'],
    [0.5, 0.07, '#e8c22e'],
  ];
  for (const [x, z, c] of chips) rbox(g, 0.05, 0.032, 0.045, 0.01, c, x, 0.997, z, { surface: 'foliage', ry: x * 10 });
  // Ceramic prep bowls.
  for (const [x, z, c, col] of [
    [0.72, -0.16, '#e6bd55', TEAL],
    [0.72, 0.16, '#7da05b', '#d9c8a8'],
  ] as [number, number, string, string][]) {
    lathe(g, [[0.001, 0], [0.065, 0], [0.105, 0.028], [0.13, 0.085], [0.132, 0.095], [0.118, 0.095], [0.088, 0.035], [0.001, 0.02]], col, x, 0.94, z, 20, C);
    sph(g, 0.055, c, x, 1.02, z, 12, 8, { surface: 'foliage' });
    sph(g, 0.045, '#f0cf3f', x + 0.04, 1.015, z + 0.02, 12, 8, { surface: 'foliage' });
    sph(g, 0.045, '#7da05b', x - 0.03, 1.02, z - 0.03, 12, 8, { surface: 'foliage' });
  }
  // Side ingredient canisters and stacked bowls.
  for (let i = 0; i < 3; i++) {
    lathe(g, [[0.001, 0], [0.07, 0], [0.1, 0.035], [0.118, 0.08], [0.105, 0.085], [0.07, 0.03], [0.001, 0.022]], i % 2 ? TEAL_L : PORCELAIN, -0.82, 0.94 + i * 0.045, 0.23, 18, C);
  }
}

function buildRug(g: THREE.Group): void {
  // Flat woven rug with a bound edge and braided fringe on the short ends.
  rbox(g, 1.94, 0.026, 1.88, 0.012, '#7a3325', 0, 0.022, 0, { surface: 'fabric' });
  rbox(g, 1.9, 0.012, 1.84, 0.008, '#d9b577', 0, 0.038, 0, { surface: 'fabric' });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.84, 1.78), texturedRugMaterial(rugTexture()));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.0455;
  m.receiveShadow = true;
  m.userData.noShadow = true;
  g.add(m);
  for (const z of [-0.955, 0.955]) {
    for (let i = 0; i < 19; i++) {
      const x = -0.9 + i * 0.1;
      const tassel = rbox(g, 0.042, 0.016, 0.085, 0.012, i % 2 ? '#d7b47b' : '#e6c997', x, 0.02, z + Math.sign(z) * 0.03, { ...F, ry: (i % 2 ? 0.1 : -0.1) });
      tassel.castShadow = false;
      const knot = sph(g, 0.014, '#a8553c', x, 0.028, z - Math.sign(z) * 0.02, 8, 6, { surface: 'fabric' });
      knot.castShadow = false;
    }
  }
}


function buildPouf(g: THREE.Group): void {
  g.add(blobShadow(0.82, 0.82, 0.6));
  // Round velvet floor cushion with piped seam, pleats and a button tuft.
  lathe(g, [[0.001, 0], [0.3, 0], [0.39, 0.05], [0.43, 0.14], [0.41, 0.25], [0.34, 0.33], [0.22, 0.38], [0.09, 0.39], [0.001, 0.385]], '#2e6b63', 0, 0.02, 0, 32, { surface: 'fabric' });
  ring(g, 0.418, 0.018, '#e8d7b0', 0, 0.155, 0, { surface: 'fabric' }, 7, 36);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    tube(g, [[Math.cos(a) * 0.04, 0.4, Math.sin(a) * 0.04], [Math.cos(a) * 0.23, 0.36, Math.sin(a) * 0.23], [Math.cos(a) * 0.4, 0.18, Math.sin(a) * 0.4]], 0.007, '#245850', { surface: 'fabric' }, 14, 5);
  }
  sph(g, 0.05, '#d9b577', 0, 0.405, 0, 12, 10, { surface: 'fabric' }).scale.y = 0.6;
  for (const a of [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]) {
    sph(g, 0.032, '#d9b577', Math.cos(a) * 0.43, 0.1, Math.sin(a) * 0.43, 10, 8, { surface: 'fabric' });
  }
}

function buildBench(g: THREE.Group): void {
  g.add(blobShadow(1.72, 0.62, 0.55));
  // Oak window bench: low frame, turned legs, slatted back and plump cushions.
  for (const x of [-0.76, 0.76]) {
    for (const z of [-0.17, 0.17]) {
      lathe(g, [[0.001, 0], [0.042, 0], [0.056, 0.03], [0.036, 0.09], [0.05, 0.32], [0.032, 0.38], [0.001, 0.38]], WALNUT, x, 0, z, 14, WM);
    }
  }
  rbox(g, 1.82, 0.09, 0.52, 0.03, OAK, 0, 0.42, 0, WM);
  rbox(g, 1.7, 0.06, 0.46, 0.025, '#1f4b46', 0, 0.485, 0, P);
  rbox(g, 1.66, 0.12, 0.44, 0.055, '#3e8279', 0, 0.56, 0.02, { surface: 'fabric' });
  rbox(g, 1.66, 0.035, 0.44, 0.045, '#e8d7b0', 0, 0.512, 0.02, { surface: 'fabric' });
  // Slatted backrest with posts and a shaped top rail.
  for (const x of [-0.78, 0.78]) {
    rbox(g, 0.075, 0.66, 0.075, 0.02, OAK, x, 0.77, -0.22, WM);
    sph(g, 0.05, BRASS, x, 1.11, -0.22, 10, 8, M).scale.y = 0.7;
  }
  rbox(g, 1.74, 0.12, 0.085, 0.025, OAK_L, 0, 1.04, -0.22, WM);
  rbox(g, 1.74, 0.055, 0.06, 0.014, '#5c3d28', 0, 0.99, -0.22, W);
  for (const x of [-0.42, -0.14, 0.14, 0.42]) {
    rbox(g, 0.055, 0.42, 0.045, 0.012, OAK, x, 0.74, -0.22, WM);
  }
  // Two throw cushions.
  for (const [px, col, ry] of [
    [-0.45, '#d98a86', 0.16],
    [0.46, '#e8c892', -0.14],
  ] as [number, string, number][]) {
    const cushion = rbox(g, 0.42, 0.34, 0.13, 0.055, col, px, 0.84, -0.115, { surface: 'fabric', ry });
    cushion.rotation.x = -0.22;
    sph(g, 0.022, '#c9a35a', px, 0.84, -0.048, 10, 8, M).scale.z = 0.6;
  }
}

function buildBookshelf(g: THREE.Group): void {
  g.add(blobShadow(1.78, 0.48, 0.55));
  // Old-oak bookcase: moulded plinth, cupboard base, open shelves, crown and trailing ivy.
  rbox(g, 1.86, 0.12, 0.36, 0.02, WALNUT_D, 0, 0.06, 0, W);
  rbox(g, 1.78, 0.54, 0.34, 0.03, OAK, 0, 0.36, 0, WM);
  for (const x of [-0.42, 0.42]) {
    rbox(g, 0.72, 0.38, 0.02, 0.012, CREAM, x, 0.36, 0.176, P);
    rbox(g, 0.56, 0.24, 0.012, 0.008, '#dcc9a5', x, 0.36, 0.19, P);
    sph(g, 0.022, BRASS, x > 0 ? x - 0.26 : x + 0.26, 0.37, 0.205, 10, 8, M);
  }
  for (const x of [-0.86, 0.86]) {
    rbox(g, 0.09, 1.84, 0.36, 0.022, OAK, x, 1.17, 0, WM);
    rbox(g, 0.11, 0.09, 0.38, 0.02, WALNUT_D, x, 0.66, 0, W);
  }
  rbox(g, 1.68, 1.5, 0.04, 0.012, '#7d5a3a', 0, 1.34, -0.155, W);
  rbox(g, 1.92, 0.11, 0.42, 0.025, OAK_L, 0, 2.1, 0, WM);
  rbox(g, 1.8, 0.055, 0.38, 0.018, OAK, 0, 2.18, 0, WM);
  const shelfYs = [0.67, 1.01, 1.35, 1.69, 2.01];
  for (const sy of shelfYs) rbox(g, 1.68, 0.045, 0.31, 0.012, OAK_L, 0, sy, 0, WM);
  const bookCols = ['#2e6b63', '#b2533c', '#d9b577', '#37545a', '#e8d7b0', '#8a5a44', '#6f8f62', '#c47b62', '#546a73'];
  let seed = 0;
  for (let si = 0; si < shelfYs.length - 1; si++) {
    const baseY = shelfYs[si]! + 0.025;
    let x = -0.76;
    while (x < 0.74) {
      seed += 1;
      if (si === 2 && x > -0.2 && x < 0.2) {
        x = 0.22;
        continue;
      }
      const bw = 0.045 + (seed % 4) * 0.012;
      const bh = 0.25 + (seed % 5) * 0.025;
      const lean = seed % 9 === 0 ? (seed % 2 ? 0.18 : -0.18) : 0;
      const b = rbox(g, bw, bh, 0.19, 0.008, bookCols[(seed * 3) % bookCols.length]!, x + bw / 2, baseY + bh / 2, 0.015, { surface: 'paper', rz: lean });
      if (seed % 7 === 0) rbox(g, 0.018, bh * 0.55, 0.2, 0.003, '#e3c892', x + bw / 2, baseY + bh / 2, 0.018, { surface: 'paper' }).rotation.z = lean;
      void b;
      x += bw + 0.012 + (seed % 3 === 0 ? 0.02 : 0);
    }
  }
  // Horizontal stack and a brass reading pair on the middle shelf.
  for (let i = 0; i < 3; i++) {
    rbox(g, 0.32 - i * 0.03, 0.05, 0.2, 0.01, bookCols[(i + 4) % bookCols.length]!, -0.02 + i * 0.01, shelfYs[2]! + 0.052 + i * 0.052, 0.02, { surface: 'paper' });
  }
  sph(g, 0.035, BRASS, 0.06, shelfYs[2]! + 0.21, 0.03, 10, 8, M);
  // Trailing ivy on the top shelf.
  lathe(g, [[0.001, 0], [0.055, 0], [0.075, 0.018], [0.07, 0.11], [0.05, 0.135], [0.001, 0.135]], '#b9613e', -0.55, 2.235, 0.04, 16, { surface: 'ceramic' });
  cyl(g, 0.045, 0.045, 0.014, SOIL, -0.55, 2.36, 0.04, 14, { surface: 'ground' });
  for (let i = 0; i < 5; i++) {
    const fx = -0.55 + (i - 2) * 0.09;
    const fz = 0.04 + (i % 2) * 0.04;
    tube(g, [[fx, 2.36, fz], [fx + (i - 2) * 0.02, 2.48, fz + 0.03], [fx + (i - 2) * 0.04, 2.56 - (i % 2) * 0.05, fz + 0.07]], 0.006, '#4f7b4a', { surface: 'foliage' }, 10, 5);
    leaf(g, 0.14, 0.075, i % 2 ? '#6d9b5f' : '#557f4f', fx + (i - 2) * 0.02, 2.45 + (i % 2) * 0.04, fz + 0.03, i * 1.3, 0.8, 0, { surface: 'foliage' });
  }
  // Vines spilling over the front edge.
  for (let i = 0; i < 3; i++) {
    const vx = 0.45 + i * 0.13;
    tube(g, [[vx, 2.33, 0.16], [vx + 0.02, 2.16, 0.2], [vx - 0.015, 1.94 - i * 0.08, 0.21]], 0.006, '#4f7b4a', { surface: 'foliage' }, 12, 5);
    leaf(g, 0.13, 0.07, i % 2 ? '#739c64' : '#5f8a58', vx + 0.02, 2.16, 0.21, 0.6, 0.9, 0, { surface: 'foliage' });
    leaf(g, 0.12, 0.065, i % 2 ? '#5f8a58' : '#739c64', vx - 0.015, 1.98 - i * 0.08, 0.21, 2.1, -0.7, 0, { surface: 'foliage' });
  }
}

function buildSideboard(g: THREE.Group): void {
  g.add(blobShadow(1.78, 0.62, 0.56));
  // Low oak sideboard with turned legs, drawers, panelled doors and tea service on top.
  for (const x of [-0.76, 0.76]) {
    for (const z of [-0.2, 0.2]) {
      lathe(g, [[0.001, 0], [0.05, 0], [0.065, 0.035], [0.042, 0.09], [0.055, 0.19], [0.035, 0.24], [0.001, 0.24]], WALNUT, x, 0, z, 14, WM);
      cyl(g, 0.05, 0.05, 0.02, BRASS, x, 0.012, z, 14, M);
    }
  }
  rbox(g, 1.78, 0.58, 0.5, 0.035, OAK, 0, 0.52, 0, WM);
  rbox(g, 1.86, 0.065, 0.56, 0.02, OAK_L, 0, 0.835, 0, WM);
  box(g, 1.84, 0.018, 0.02, BRASS, 0, 0.8, 0.281, M);
  // Two wide drawers over two panelled doors.
  for (const x of [-0.43, 0.43]) {
    rbox(g, 0.68, 0.16, 0.03, 0.014, CREAM, x, 0.68, 0.257, P);
    rbox(g, 0.54, 0.095, 0.016, 0.008, '#dcc9a5', x, 0.68, 0.275, P);
    sph(g, 0.026, BRASS, x, 0.68, 0.29, 10, 8, M);
    rbox(g, 0.68, 0.38, 0.03, 0.014, CREAM, x, 0.39, 0.257, P);
    rbox(g, 0.54, 0.27, 0.016, 0.01, '#dcc9a5', x, 0.39, 0.275, P);
    sph(g, 0.024, BRASS, x > 0 ? x - 0.27 : x + 0.27, 0.42, 0.29, 10, 8, M);
  }
  // Embroidered runner and tea service.
  rbox(g, 1.5, 0.012, 0.4, 0.006, CREAM_L, 0, 0.874, 0.04, { surface: 'fabric' });
  rbox(g, 1.46, 0.013, 0.035, 0.006, TEAL, 0, 0.876, -0.12, { surface: 'fabric' });
  rbox(g, 1.46, 0.013, 0.035, 0.006, TEAL, 0, 0.876, 0.2, { surface: 'fabric' });
  addTeapot(g, -0.42, 0.88, -0.02, { scale: 0.58, color: PORCELAIN, accent: BRASS, rot: 0.35 });
  for (let i = 0; i < 2; i++) addCup(g, -0.06 + i * 0.22, 0.88, 0.14 - i * 0.04, { scale: 0.72, rot: 0.5 + i * 0.7, tea: i ? '#b4773f' : '#93602f' });
  addGlassJar(g, 0.4, 0.88, 0.02, 0.08, 0.22, '#7da05b', { labelText: 'TEA' });
  addGlassJar(g, 0.6, 0.88, -0.06, 0.07, 0.2, '#e6bd55', { labelText: 'CALM' });
}

function buildClock(g: THREE.Group): void {
  g.add(blobShadow(0.6, 0.5, 0.62));
  // Walnut longcase clock: plinth, glazed trunk with brass pendulum and weights, hood, dial and finial.
  rbox(g, 0.54, 0.09, 0.42, 0.025, WALNUT_D, 0, 0.045, 0, W);
  rbox(g, 0.48, 0.16, 0.38, 0.03, WALNUT, 0, 0.17, 0, WM);
  rbox(g, 0.56, 0.06, 0.44, 0.02, OAK, 0, 0.27, 0, WM);
  rbox(g, 0.42, 1.06, 0.32, 0.03, WALNUT, 0, 0.81, 0, WM);
  // Glazed trunk door with pendulum and two brass weights.
  rbox(g, 0.32, 0.82, 0.035, 0.014, '#4a2d1d', 0, 0.84, 0.17, W);
  rbox(g, 0.25, 0.74, 0.015, 0.01, '#1f2c2e', 0, 0.84, 0.192, P);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.23, 0.72), glassMaterial());
  glass.position.set(0, 0.84, 0.2);
  glass.userData.noShadow = true;
  g.add(glass);
  tube(g, [[0, 1.17, 0.11], [0, 0.6, 0.11]], 0.008, BRASS, M, 12, 6);
  const bob = cyl(g, 0.1, 0.1, 0.022, BRASS, 0, 0.52, 0.11, 26, { ...M, rx: Math.PI / 2 });
  void bob;
  ring(g, 0.06, 0.01, '#e3c06a', 0, 0.52, 0.123, M, 6, 20);
  for (const wx of [-0.075, 0.075]) {
    cyl(g, 0.032, 0.032, 0.17, BRASS, wx, 0.72, 0.11, 14, M);
    sph(g, 0.034, '#d9b577', wx, 0.82, 0.11, 10, 8, M);
    tube(g, [[wx, 1.15, 0.11], [wx, 0.82, 0.11]], 0.006, '#8a6a3a', M, 10, 5);
  }
  sph(g, 0.02, BRASS, 0.16, 0.84, 0.2, 10, 8, M);
  // Hood with dial, bezel, glass and stepped pediment.
  rbox(g, 0.54, 0.6, 0.38, 0.03, WALNUT, 0, 1.6, 0, WM);
  rbox(g, 0.64, 0.075, 0.44, 0.02, OAK_L, 0, 1.9, 0, WM);
  rbox(g, 0.52, 0.075, 0.38, 0.02, WALNUT_D, 0, 1.97, 0, W);
  rbox(g, 0.36, 0.09, 0.3, 0.02, WALNUT, 0, 2.04, 0, W);
  sph(g, 0.055, BRASS, 0, 2.14, 0, 14, 10, M);
  sph(g, 0.03, BRASS, 0, 2.23, 0, 10, 8, M);
  for (const x of [-0.28, 0.28]) sph(g, 0.035, BRASS, x, 1.99, 0, 10, 8, M);
  // Dial: printed face, brass bezel and a protective glass disc.
  const faceMat = paperMaterial(clockFaceTexture());
  const dial = new THREE.Mesh(discGeo(0.168, 40), faceMat);
  dial.position.set(0, 1.63, 0.193);
  dial.userData.noShadow = true;
  g.add(dial);
  torus(g, 0.172, 0.018, BRASS, 0, 1.63, 0.196, M, 8, 40);
  const dialGlass = new THREE.Mesh(discGeo(0.16, 36), glassMaterial());
  dialGlass.position.set(0, 1.63, 0.2);
  dialGlass.userData.noShadow = true;
  g.add(dialGlass);
  rbox(g, 0.16, 0.035, 0.025, 0.01, BRASS, 0, 1.34, 0.19, M);
  for (const x of [-0.17, 0.17]) rbox(g, 0.035, 0.5, 0.035, 0.01, WALNUT_D, x, 1.55, 0.165, W);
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
    case 'rug':
      buildRug(g);
      break;
    case 'pouf':
      buildPouf(g);
      break;
    case 'bench':
      buildBench(g);
      break;
    case 'bookshelf':
      buildBookshelf(g);
      break;
    case 'sideboard':
      buildSideboard(g);
      break;
    case 'clock':
      buildClock(g);
      break;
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
      rbox(g, 0.8, 0.8, 0.8, 0.05, OAK, 0, 0.4, 0, W);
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

const itemTemplateCache = new Map<string, THREE.Group>();

export function buildItem(item: PlacedItem): BuiltItem {
  const signature = itemVisualSignature(item);
  let template = itemTemplateCache.get(signature);
  if (!template) {
    template = bakeStatic(buildItemVisual(item));
    itemTemplateCache.set(signature, template);
  }
  const group = template.clone(true) as THREE.Group;
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) o.userData.hit = { type: 'item', uid: item.uid };
  });
  return { group, signature };
}

export function buildRackCup(): THREE.Group {
  // Takeaway cup used when an order waits on the pickup tray.
  const g = new THREE.Group();
  lathe(g, [[0.001, 0.008], [0.04, 0.008], [0.055, 0.014], [0.066, 0.075], [0.071, 0.125], [0.064, 0.128], [0.058, 0.08], [0.042, 0.022], [0.001, 0.02]], PORCELAIN, 0, 0, 0, 24, C);
  lathe(g, [[0.001, 0.078], [0.064, 0.078], [0.068, 0.096], [0.066, 0.13], [0.059, 0.132], [0.057, 0.098], [0.001, 0.098]], '#3e7d72', 0, 0, 0, 24, { ...C, mat: { roughness: 0.4, clearcoat: 0.35 } });
  ring(g, 0.064, 0.006, BRASS, 0, 0.086, 0, M, 6, 24);
  torus(g, 0.03, 0.007, PORCELAIN, 0.076, 0.075, 0, C, 6, 16);
  const tea = attach(g, discGeo(0.058, 20), '#a36434', { ...P, mat: { roughness: 0.1, envMapIntensity: 1.4 } });
  tea.rotation.x = -Math.PI / 2;
  tea.position.y = 0.129;
  markShadows(g);
  return bakeStatic(g);
}
