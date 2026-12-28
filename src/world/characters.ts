import * as THREE from 'three';
import { contactShadowMaterial, markShadows, pbrMaterial } from './materials';
import { attach, bakeStatic, box, capsule, cyl, discGeo, lathe, leaf, rbox, ring, sph, torus, tube, type Place } from './modelKit';

// ---------------------------------------------------------------------------
// Character casting palette
// ---------------------------------------------------------------------------

interface Outfit {
  skin: string;
  hair: string;
  top: string;
  topDark: string;
  legs: string;
  skirt: string | null;
  shoes: string;
  accent: string;
  shirt: boolean;
  apron: boolean;
  scarf: boolean;
  coat: boolean;
  glasses: boolean;
  bag: boolean;
  freckles: boolean;
  style: 'bob' | 'bun' | 'long' | 'crop' | 'pony' | 'puffs' | 'beanie' | 'beret';
  pattern?: 'stripe' | 'dots';
}

const OUTFITS: Outfit[] = [
  {
    skin: '#f3c9a4', hair: '#4a2f22', top: '#d87858', topDark: '#b65f46', legs: '#39465a', skirt: null,
    shoes: '#6a452d', accent: '#f0dfbf', shirt: true, apron: true, scarf: false, coat: false, glasses: false, bag: false, freckles: true, style: 'bob', pattern: 'dots',
  },
  {
    skin: '#e3b189', hair: '#2b211c', top: '#3e8279', topDark: '#2c615a', legs: '#e3b189', skirt: '#d9a94f',
    shoes: '#6e4630', accent: '#f1e5cb', shirt: false, apron: false, scarf: false, coat: false, glasses: true, bag: false, freckles: false, style: 'bun', pattern: 'stripe',
  },
  {
    skin: '#c99067', hair: '#5d3923', top: '#7f9f6d', topDark: '#607f54', legs: '#8a6b4e', skirt: null,
    shoes: '#53392b', accent: '#e8d4ad', shirt: true, apron: false, scarf: false, coat: false, glasses: false, bag: true, freckles: false, style: 'long',
  },
  {
    skin: '#f6d7ba', hair: '#a06a3a', top: '#dfb055', topDark: '#bd8d3d', legs: '#4d443b', skirt: null,
    shoes: '#5c402d', accent: '#b6543e', shirt: false, apron: false, scarf: true, coat: false, glasses: false, bag: false, freckles: true, style: 'crop', pattern: 'dots',
  },
  {
    skin: '#a97352', hair: '#1f1a18', top: '#8a70a2', topDark: '#6c5585', legs: '#3f4854', skirt: null,
    shoes: '#463229', accent: '#e3bd68', shirt: false, apron: false, scarf: false, coat: false, glasses: false, bag: false, freckles: false, style: 'pony',
  },
  {
    skin: '#d9a67e', hair: '#3a2a21', top: '#6d9fc2', topDark: '#4c7d9f', legs: '#e7d9bc', skirt: null,
    shoes: '#7a5538', accent: '#f4ead6', shirt: true, apron: false, scarf: false, coat: false, glasses: false, bag: false, freckles: false, style: 'puffs', pattern: 'stripe',
  },
  {
    skin: '#8f6146', hair: '#241d19', top: '#ba6c4f', topDark: '#965037', legs: '#6b6c4c', skirt: null,
    shoes: '#3f2e24', accent: '#d8b472', shirt: false, apron: false, scarf: false, coat: true, glasses: false, bag: false, freckles: false, style: 'beanie',
  },
  {
    skin: '#efc4a0', hair: '#c58c4f', top: '#f0e3ce', topDark: '#d7c7ad', legs: '#efc4a0', skirt: '#cf7f91',
    shoes: '#6b4634', accent: '#3e8279', shirt: true, apron: false, scarf: false, coat: false, glasses: false, bag: false, freckles: true, style: 'beret', pattern: 'dots',
  },
];

const INK = '#3b2a23';
const HAIRP: Place = { surface: 'fabric', mat: { roughness: 0.46, envMapIntensity: 0.7 } };

// ---------------------------------------------------------------------------
// Human builder
// ---------------------------------------------------------------------------

function hairMass(g: THREE.Group, color: string, r = 0.19, zOff = -0.075, y = 1.195): void {
  // Hair volume sits behind the face, tucked under the hair cap so no seam shows on the crown.
  sph(g, r, color, 0, y, zOff, 12, 10, HAIRP).scale.set(1.02, 0.98, 0.9);
}

function hairCap(g: THREE.Group, color: string, radius = 0.2, y = 1.225, theta = 0.35): void {
  const cap = attach(g, new THREE.SphereGeometry(radius, 20, 12, 0, Math.PI * 2, 0, Math.PI * theta), color, HAIRP);
  cap.position.set(0, y, -0.006);
}

function hairTuft(g: THREE.Group, color: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, rz = 0, ry = 0, rx = 0): void {
  const t = sph(g, 1, color, x, y, z, 10, 8, HAIRP);
  t.scale.set(sx, sy, sz);
  t.rotation.set(rx, ry, rz);
}

function buildHair(g: THREE.Group, o: Outfit): void {
  const hair = o.hair;
  hairCap(g, hair);
  hairMass(g, hair);
  switch (o.style) {
    case 'bob': {
      // Chin-length bob with inward-curving ends and a side-swept fringe.
      for (const s of [-1, 1]) {
        const lock = sph(g, 1, hair, s * 0.155, 1.155, 0.0, 12, 10, { surface: 'fabric' });
        lock.scale.set(0.09, 0.17, 0.125);
        lock.rotation.z = s * 0.12;
        const tip = sph(g, 1, hair, s * 0.14, 1.045, 0.015, 18, 12, { surface: 'fabric' });
        tip.scale.set(0.085, 0.06, 0.11);
        tip.rotation.z = -s * 0.25;
      }
      hairTuft(g, hair, -0.062, 1.335, 0.118, 0.11, 0.058, 0.062, 0.42);
      hairTuft(g, hair, 0.052, 1.348, 0.115, 0.115, 0.055, 0.06, -0.32);
      hairTuft(g, hair, 0.0, 1.33, 0.13, 0.045, 0.05, 0.05, 0.05);
      hairTuft(g, hair, 0.14, 1.26, 0.085, 0.05, 0.105, 0.052, -0.2);
      break;
    }
    case 'bun': {
      // Neat top bun with a wrapped tie and soft swept fringe.
      hairTuft(g, hair, 0, 1.46, -0.055, 0.095, 0.088, 0.095);
      ring(g, 0.068, 0.018, o.accent, 0, 1.405, -0.055, { surface: 'fabric' }, 6, 16);
      hairTuft(g, hair, -0.045, 1.335, 0.118, 0.12, 0.065, 0.062, 0.35);
      hairTuft(g, hair, 0.075, 1.338, 0.112, 0.095, 0.055, 0.058, -0.4);
      hairTuft(g, hair, 0.155, 1.24, 0.07, 0.055, 0.105, 0.06, -0.15);
      hairTuft(g, hair, -0.16, 1.22, 0.055, 0.05, 0.11, 0.06, 0.12);
      break;
    }
    case 'long': {
      // Long waves with a centre part, face-framing locks and hair below the shoulders.
      hairTuft(g, hair, 0, 1.09, -0.09, 0.17, 0.23, 0.105);
      for (const s of [-1, 1]) {
        const lock = sph(g, 1, hair, s * 0.155, 1.1, 0.005, 12, 10, { surface: 'fabric' });
        lock.scale.set(0.08, 0.24, 0.115);
        lock.rotation.z = s * 0.1;
        hairTuft(g, hair, s * 0.13, 0.9, 0.02, 0.075, 0.085, 0.095, s * 0.3);
        hairTuft(g, hair, s * 0.07, 1.345, 0.115, 0.1, 0.06, 0.062, s * 0.55);
      }
      hairTuft(g, hair, 0, 1.1, 0.09, 0.07, 0.2, 0.05);
      break;
    }
    case 'crop': {
      // Tousled short crop with a lifted quiff.
      hairTuft(g, hair, -0.08, 1.35, 0.105, 0.09, 0.07, 0.075, 0.38, 0.2);
      hairTuft(g, hair, 0.0, 1.365, 0.105, 0.095, 0.075, 0.075, 0.1, -0.1);
      hairTuft(g, hair, 0.085, 1.345, 0.095, 0.085, 0.065, 0.07, -0.35, -0.2);
      hairTuft(g, hair, 0.15, 1.28, 0.03, 0.05, 0.1, 0.08, -0.1);
      hairTuft(g, hair, 0.02, 1.385, 0.02, 0.09, 0.06, 0.09, -0.2);
      for (const s of [-1, 1]) hairTuft(g, hair, s * 0.17, 1.24, 0.015, 0.035, 0.09, 0.095, 0);
      break;
    }
    case 'pony': {
      // High ponytail swinging down one side with a coral hair tie.
      hairTuft(g, hair, 0, 1.375, 0.108, 0.125, 0.07, 0.065, 0.12);
      hairTuft(g, hair, -0.085, 1.34, 0.113, 0.1, 0.06, 0.062, 0.42);
      hairTuft(g, hair, 0.075, 1.335, 0.115, 0.08, 0.055, 0.058, -0.35);
      const tie = torus(g, 0.05, 0.017, o.accent, 0.17, 1.33, -0.07, { surface: 'fabric' }, 7, 20);
      tie.rotation.set(0.2, 0.5, 0.6);
      const pony = sph(g, 1, hair, 0.245, 1.2, -0.105, 12, 10, { surface: 'fabric' });
      pony.scale.set(0.085, 0.2, 0.1);
      pony.rotation.z = 0.38;
      hairTuft(g, hair, 0.27, 1.035, -0.1, 0.075, 0.085, 0.085, 0.2);
      break;
    }
    case 'puffs': {
      // Two round puff buns with a soft scalloped fringe.
      for (const s of [-1, 1]) {
        hairTuft(g, hair, s * 0.132, 1.45, -0.035, 0.105, 0.1, 0.105);
        hairTuft(g, hair, s * 0.105, 1.385, -0.025, 0.085, 0.07, 0.09);
        ring(g, 0.05, 0.014, o.accent, s * 0.125, 1.385, -0.035, { surface: 'fabric' }, 6, 18).rotation.z = s * 0.7;
      }
      hairTuft(g, hair, -0.07, 1.332, 0.118, 0.085, 0.058, 0.06, 0.25);
      hairTuft(g, hair, 0.02, 1.34, 0.12, 0.085, 0.055, 0.06, 0.0);
      hairTuft(g, hair, 0.095, 1.328, 0.113, 0.08, 0.055, 0.058, -0.25);
      break;
    }
    case 'beanie': {
      // Soft knit beanie: folded cuff, rounded crown with fine ribs and a pom-pom.
      const wool = o.accent;
      const cuff = attach(g, new THREE.CylinderGeometry(0.206, 0.212, 0.085, 28, 1, false), o.topDark, { surface: 'fabric', mat: { roughness: 0.95 } });
      cuff.position.set(0, 1.315, -0.014);
      cuff.rotation.x = -0.06;
      ring(g, 0.209, 0.012, wool, 0, 1.282, -0.014, { surface: 'fabric', mat: { roughness: 0.95 } }, 6, 28);
      lathe(g, [[0.001, -0.02], [0.203, -0.02], [0.2, 0.02], [0.183, 0.06], [0.15, 0.095], [0.105, 0.12], [0.05, 0.133], [0.001, 0.136]], wool, 0, 1.365, -0.014, 28, { surface: 'fabric', mat: { roughness: 0.95 } });
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        tube(g, [[ca * 0.198, 1.385, sa * 0.198 - 0.014], [ca * 0.172, 1.44, sa * 0.172 - 0.014], [ca * 0.115, 1.482, sa * 0.115 - 0.014]], 0.006, wool, { surface: 'fabric' }, 6, 4);
      }
      sph(g, 0.055, wool, 0, 1.515, -0.014, 12, 8, { surface: 'fabric' });
      // Short fringe showing under the cuff.
      hairTuft(g, hair, -0.075, 1.262, 0.155, 0.085, 0.045, 0.05, 0.3);
      hairTuft(g, hair, 0.055, 1.266, 0.155, 0.09, 0.044, 0.05, -0.2);
      hairTuft(g, hair, -0.13, 1.255, 0.105, 0.04, 0.07, 0.065, 0.1);
      break;
    }
    case 'beret': {
      // Tilted wool beret over a wavy bob.
      for (const s of [-1, 1]) {
        const lock = sph(g, 1, hair, s * 0.158, 1.145, 0.0, 12, 10, { surface: 'fabric' });
        lock.scale.set(0.085, 0.17, 0.12);
        hairTuft(g, hair, s * 0.135, 1.035, 0.015, 0.08, 0.065, 0.105);
      }
      hairTuft(g, hair, -0.06, 1.33, 0.12, 0.1, 0.058, 0.062, 0.4);
      hairTuft(g, hair, 0.07, 1.335, 0.115, 0.09, 0.055, 0.06, -0.3);
      const beret = o.accent;
      const b = sph(g, 1, beret, 0.035, 1.4, -0.022, 24, 16, { surface: 'fabric', mat: { roughness: 0.92 } });
      b.scale.set(0.222, 0.074, 0.202);
      b.rotation.z = -0.18;
      b.rotation.x = -0.08;
      cyl(g, 0.011, 0.013, 0.028, beret, 0.06, 1.478, -0.024, 10, { surface: 'fabric', rz: -0.2 });
      torus(g, 0.192, 0.015, o.topDark, 0.03, 1.368, -0.02, { surface: 'fabric' }, 7, 26).rotation.set(Math.PI / 2 - 0.1, 0, -0.18);
      break;
    }
  }
}

function buildFace(g: THREE.Group, o: Outfit): void {
  const skin = o.skin;
  // Head, jaw volume, cheeks and ears.
  const head = sph(g, 0.18, skin, 0, 1.205, 0.012, 22, 14, { surface: 'skin' });
  head.scale.set(1.0, 1.09, 0.96);
  for (const s of [-1, 1]) {
    const ear = sph(g, 1, skin, s * 0.178, 1.2, 0.0, 10, 8, { surface: 'skin' });
    ear.scale.set(0.035, 0.055, 0.04);
    // Inner ear dimple.
    sph(g, 1, '#d99b7e', s * 0.198, 1.2, 0.008, 10, 8, { surface: 'skin' }).scale.set(0.015, 0.032, 0.022);
  }
  // Eyes: warm whites, coloured irises, pupils and a bright catchlight.
  const irisColor = ['#5b7c53', '#6d4a33', '#4e7f8c', '#6b8a3f', '#5a4635', '#3c7780', '#4a362b', '#557f6b'][OUTFITS.indexOf(o) % 8] ?? '#5b7c53';
  for (const s of [-1, 1]) {
    const ex = s * 0.067;
    const sc = sph(g, 1, '#fff8ec', ex, 1.22, 0.155, 12, 10, { surface: 'ceramic', mat: { roughness: 0.18, clearcoat: 0.6, envMapIntensity: 1.2 } });
    sc.scale.set(0.038, 0.046, 0.019);
    const iris = sph(g, 1, irisColor, ex, 1.218, 0.169, 12, 10, { surface: 'ceramic', mat: { roughness: 0.12, clearcoat: 0.8 } });
    iris.scale.set(0.025, 0.031, 0.012);
    const pupil = sph(g, 1, '#181412', ex, 1.218, 0.177, 10, 8, { surface: 'ceramic' });
    pupil.scale.set(0.015, 0.02, 0.006);
    // Mirror the catchlights so both eyes look the same way.
    sph(g, 0.0085, '#ffffff', ex - s * 0.007, 1.23, 0.184, 10, 8, { ...PLACE_GLOW });
    sph(g, 0.0045, '#ffffff', ex + s * 0.007, 1.211, 0.183, 8, 6, { ...PLACE_GLOW });
    // Upper lash line gives the eyes definition.
    tube(g, [[ex - 0.033, 1.241, 0.157], [ex, 1.253, 0.169], [ex + 0.033, 1.243, 0.157]], 0.006, INK, { surface: 'fabric' }, 10, 5);
    // Eyebrows.
    const brow = rbox(g, 0.06, 0.013, 0.024, 0.007, o.hair, ex, 1.281, 0.163, { surface: 'fabric' });
    brow.rotation.z = -s * 0.1;
    brow.rotation.y = s * 0.18;
    // Soft blush.
    const blush = sph(g, 1, '#e9a08d', s * 0.102, 1.15, 0.134, 10, 8, { surface: 'skin', mat: { roughness: 0.9 } });
    blush.scale.set(0.028, 0.016, 0.007);
    blush.rotation.y = s * 0.5;
    if (o.freckles) {
      for (let f = 0; f < 3; f++) {
        sph(g, 0.0045, '#c48d6c', s * (0.09 + f * 0.012), 1.163 - (f % 2) * 0.008, 0.146 - f * 0.006, 8, 6, { surface: 'skin' });
      }
    }
  }
  // Nose and smiling mouth.
  const nose = sph(g, 1, skin, 0, 1.172, 0.178, 12, 8, { surface: 'skin' });
  nose.scale.set(0.022, 0.027, 0.025);
  tube(g, [[-0.052, 1.122, 0.149], [-0.026, 1.106, 0.166], [0, 1.1, 0.171], [0.026, 1.106, 0.166], [0.052, 1.122, 0.149]], 0.0085, '#8a4a3e', { surface: 'skin', mat: { roughness: 0.55 } }, 14, 6);
  tube(g, [[-0.018, 1.092, 0.163], [0, 1.087, 0.167], [0.018, 1.092, 0.163]], 0.006, '#d78e7a', { surface: 'skin', mat: { roughness: 0.6 } }, 8, 5);
  // Optional round glasses and earrings.
  if (o.glasses) {
    for (const s of [-1, 1]) {
      const ring = torus(g, 0.052, 0.006, '#4a3529', s * 0.069, 1.22, 0.183, { surface: 'paint', mat: { roughness: 0.35 } }, 7, 24);
      void ring;
      tube(g, [[s * 0.121, 1.225, 0.17], [s * 0.16, 1.225, 0.1], [s * 0.178, 1.21, 0.015]], 0.006, '#4a3529', { surface: 'paint' }, 10, 5);
    }
    tube(g, [[-0.018, 1.225, 0.188], [0, 1.232, 0.193], [0.018, 1.225, 0.188]], 0.007, '#4a3529', { surface: 'paint' }, 8, 5);
  }
  if (o.style === 'bun' || o.style === 'long' || o.style === 'beret') {
    for (const s of [-1, 1]) sph(g, 0.018, '#e3bd68', s * 0.19, 1.155, 0.005, 10, 8, { surface: 'metal', mat: { metalness: 0.85 } });
  }
}

const PLACE_GLOW: Place = { surface: 'paint', mat: { roughness: 0.2, emissive: 0xffffff, emissiveIntensity: 0.55 } };

function buildPerson(g: THREE.Group, o: Outfit, idx: number, seated = false): void {
  // Seated customers rest on the chair; the chair already draws the ground shadow.
  if (!seated) {
    const sh = new THREE.Mesh(new THREE.CircleGeometry(1, 28), contactShadowMaterial());
    sh.rotation.x = -Math.PI / 2;
    sh.scale.set(0.48, 0.42, 1);
    sh.position.y = 0.024;
    sh.renderOrder = 2;
    sh.userData.noShadow = true;
    g.add(sh);
  }

  const hasSkirt = o.skirt !== null;
  const legColor = hasSkirt ? o.skin : o.legs;

  // Standing customers use a rig: the upper body sits in one group and each
  // leg and arm hangs from its own hip or shoulder pivot for the walk cycle.
  const rig = new THREE.Group();
  rig.name = 'rig';
  if (!seated) g.add(rig);
  const legGroups: THREE.Group[] = [];
  const armGroups: THREE.Group[] = [];

  // Shoes and legs.
  const legSurface = hasSkirt ? 'skin' : 'fabric';
  if (!seated) {
    for (const s of [-1, 1]) {
      const x = s * 0.088;
      const lg = new THREE.Group();
      lg.name = s < 0 ? 'legL' : 'legR';
      legGroups.push(lg);
      // Sole, upper and toe cap.
      rbox(lg, 0.118, 0.026, 0.235, 0.012, '#3c2e25', x, 0.018, 0.035, { surface: 'paint' });
      const shoe = rbox(lg, 0.108, 0.075, 0.215, 0.036, o.shoes, x, 0.062, 0.03, { surface: 'leather', mat: { roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 } });
      shoe.castShadow = true;
      sph(lg, 1, o.shoes, x, 0.06, 0.12, 10, 8, { surface: 'wood', mat: { roughness: 0.45 } }).scale.set(0.05, 0.032, 0.05);
      rbox(lg, 0.085, 0.018, 0.035, 0.008, o.topDark, x, 0.093, 0.025, { surface: 'fabric' });
      if (o.style === 'beanie' || o.style === 'crop') {
        // Ankle boots with a cuff.
        cyl(lg, 0.064, 0.068, 0.11, o.shoes, x, 0.13, -0.005, 16, { surface: 'paint' });
        ring(lg, 0.061, 0.012, o.shoes, x, 0.183, -0.005, { surface: 'paint' }, 6, 20);
      }
      // Legs: trouser capsules or bare legs under a skirt.
      if (hasSkirt) {
        const calf = capsule(lg, 0.052, 0.2, o.skin, x, 0.34, -0.005, { surface: 'skin' }, 12);
        calf.castShadow = true;
        cyl(lg, 0.056, 0.06, 0.055, o.accent, x, 0.19, -0.005, 16, { surface: 'fabric' });
      } else {
        const leg = capsule(lg, 0.064, 0.24, o.legs, x, 0.33, -0.005, { surface: 'fabric' }, 14);
        leg.castShadow = true;
        // Pressed crease on the trousers.
        rbox(lg, 0.014, 0.24, 0.008, 0.004, o.legs, x, 0.34, 0.062, { surface: 'fabric' });
        cyl(lg, 0.059, 0.063, 0.05, o.legs, x, 0.2, -0.005, 16, { surface: 'fabric' });
      }
    }
  } else {
    // Bent seated legs: thighs rest on the chair cushion, shins drop to the floor.
    for (const s of [-1, 1]) {
      const x = s * 0.088;
      const thigh = capsule(g, 0.062, 0.2, legColor, x, 0.6, 0.115, { surface: legSurface, rx: Math.PI / 2 }, 10);
      thigh.castShadow = true;
      sph(g, 1, legColor, x, 0.59, 0.265, 10, 8, { surface: legSurface }).scale.set(0.064, 0.064, 0.064);
      const shin = capsule(g, 0.05, 0.31, legColor, x, 0.32, 0.275, { surface: legSurface }, 10);
      shin.castShadow = true;
      if (hasSkirt) cyl(g, 0.054, 0.058, 0.055, o.accent, x, 0.185, 0.272, 14, { surface: 'fabric' });
      rbox(g, 0.112, 0.08, 0.2, 0.036, o.shoes, x, 0.075, 0.315, { surface: 'leather', mat: { roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 } });
      rbox(g, 0.114, 0.024, 0.205, 0.01, '#3c2e25', x, 0.026, 0.315, { surface: 'paint' });
      sph(g, 1, o.shoes, x, 0.068, 0.385, 10, 8, { surface: 'wood', mat: { roughness: 0.45 } }).scale.set(0.052, 0.03, 0.05);
    }
  }

  // Upper body sits on the chair cushion when seated, or in the rig when standing.
  const body = new THREE.Group();
  if (seated) {
    body.position.y = 0.07;
    g.add(body);
  }
  // Hips and lower body.
  if (hasSkirt) {
    if (seated) {
      // Lap skirt drapes over the thighs while seated.
      const skirt = lathe(body, [[0.001, 0.47], [0.255, 0.47], [0.27, 0.5], [0.235, 0.6], [0.185, 0.665], [0.001, 0.665]], o.skirt!, 0, 0, 0.075, 24, { surface: 'fabric' });
      skirt.scale.z = 0.88;
      ring(body, 0.19, 0.012, o.topDark, 0, 0.665, 0, { surface: 'fabric' }, 6, 20).scale.set(1, 0.88, 1);
    } else {
      // Swishy A-line skirt with a waistband and folded hem.
      const skirt = lathe(body, [[0.001, 0.32], [0.3, 0.32], [0.31, 0.34], [0.255, 0.5], [0.195, 0.65], [0.185, 0.67], [0.001, 0.67]], o.skirt!, 0, 0, 0, 28, { surface: 'fabric' });
      skirt.scale.z = 0.7;
      ring(body, 0.302, 0.012, o.topDark, 0, 0.33, 0, { surface: 'fabric' }, 6, 20).scale.set(1, 0.7, 1);
      // Vertical pleat shading.
      for (let i = 0; i < 8; i++) {
        const a = -0.95 + i * 0.27;
        tube(body, [[Math.sin(a) * 0.19, 0.66, Math.cos(a) * 0.185 * 0.7], [Math.sin(a) * 0.265, 0.46, Math.cos(a) * 0.25 * 0.7], [Math.sin(a) * 0.305, 0.335, Math.cos(a) * 0.3 * 0.7]], 0.006, o.topDark, { surface: 'fabric' }, 8, 4);
      }
    }
    rbox(body, 0.34, 0.11, 0.21, 0.06, o.top, 0, 0.59, 0, { surface: 'fabric' });
  } else {
    rbox(body, 0.34, 0.16, 0.21, 0.075, o.top, 0, 0.56, 0, { surface: 'fabric' });
    // Belt sits around the outside of the torso with a proud brass buckle.
    rbox(body, 0.388, 0.036, 0.244, 0.014, o.shoes, 0, 0.645, 0, { surface: 'leather' });
    rbox(body, 0.05, 0.042, 0.016, 0.008, '#d7b25c', 0, 0.645, 0.129, { surface: 'metal' });
    rbox(body, 0.028, 0.024, 0.012, 0.005, o.shoes, 0, 0.645, 0.139, { surface: 'leather' });
  }

  // Torso: rounded knitwear with softly tailored shoulder caps.
  const torso = rbox(body, 0.38, 0.44, 0.235, 0.11, o.top, 0, 0.78, 0, { surface: 'fabric' });
  torso.castShadow = true;
  sph(body, 1, o.top, -0.168, 0.938, 0, 12, 8, { surface: 'fabric' }).scale.set(0.052, 0.062, 0.084);
  sph(body, 1, o.top, 0.168, 0.938, 0, 12, 8, { surface: 'fabric' }).scale.set(0.052, 0.062, 0.084);
  // Ribbed hem wraps the bottom edge of the jumper so it reads as knit trim.
  rbox(body, 0.386, 0.048, 0.242, 0.02, o.topDark, 0, 0.58, 0, { surface: 'fabric' });
  for (let i = 0; i < 9; i++) rbox(body, 0.007, 0.034, 0.006, 0.002, o.topDark, -0.16 + i * 0.04, 0.58, 0.123, { surface: 'fabric' });

  // Knit patterns: stripes on some sweaters, tiny dots on others.
  if (o.pattern === 'stripe') {
    for (const y of [0.68, 0.79, 0.9]) {
      rbox(body, 0.386, 0.034, 0.242, 0.108, o.accent, 0, y, 0, { surface: 'fabric' });
    }
  } else if (o.pattern === 'dots') {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 5; c++) {
        const x = -0.13 + c * 0.065 + (r % 2) * 0.03;
        if (Math.abs(x) > 0.155) continue;
        sph(body, 1, o.accent, x, 0.67 + r * 0.085, 0.115 - Math.abs(x) * 0.08, 10, 6, { surface: 'fabric' }).scale.set(0.012, 0.012, 0.007);
      }
    }
  }

  // Collars and shirts.
  if (o.shirt) {
    // Blouse collar points and button placket.
    for (const s of [-1, 1]) {
      const col = rbox(body, 0.085, 0.028, 0.095, 0.014, o.accent, s * 0.058, 0.992, 0.075, { surface: 'fabric' });
      col.rotation.set(-0.28, 0, s * 0.38);
    }
    rbox(body, 0.032, 0.34, 0.018, 0.01, o.topDark, 0, 0.79, 0.117, { surface: 'fabric' });
    for (let i = 0; i < 4; i++) sph(body, 0.012, o.accent, 0, 0.67 + i * 0.08, 0.131, 10, 8, { surface: 'ceramic' });
  } else {
    // Soft crew neck.
    ring(body, 0.078, 0.026, o.topDark, 0, 1.005, 0.01, { surface: 'fabric' }, 6, 18).scale.set(1, 0.82, 1);
  }

  // Apron for the café regular.
  if (o.apron) {
    const apronCol = '#efe1c5';
    // Soft canvas pinafore: rounded skirt panel, curved bib, waist tie and brass buttons.
    const panel = lathe(body, [[0.001, 0.36], [0.27, 0.36], [0.285, 0.385], [0.25, 0.52], [0.205, 0.62], [0.001, 0.62]], apronCol, 0, 0, 0.0, 26, { surface: 'fabric' });
    panel.scale.z = 0.58;
    panel.position.z = 0.075;
    // Rounded bib tapers into the waist tie.
    rbox(body, 0.15, 0.15, 0.026, 0.045, apronCol, 0, 0.875, 0.123, { surface: 'fabric' });
    rbox(body, 0.185, 0.055, 0.03, 0.022, apronCol, 0, 0.655, 0.13, { surface: 'fabric' });
    ring(body, 0.208, 0.014, apronCol, 0, 0.628, 0, { surface: 'fabric' }, 6, 20).scale.set(1, 1, 0.72);
    // Small tied bow at the back of the apron.
    sph(body, 0.026, apronCol, 0, 0.632, -0.168, 10, 8, { surface: 'fabric' });
    for (const s of [-1, 1]) rbox(body, 0.04, 0.09, 0.012, 0.01, apronCol, s * 0.028, 0.582, -0.168, { surface: 'fabric', rz: s * 0.22 });
    for (const s of [-1, 1]) {
      tube(body, [[s * 0.063, 0.955, 0.125], [s * 0.095, 1.02, 0.045], [s * 0.095, 0.98, -0.105]], 0.015, apronCol, { surface: 'fabric' }, 12, 6);
      sph(body, 0.017, '#d7b25c', s * 0.065, 0.945, 0.14, 10, 8, { surface: 'metal' });
    }
    // Patch pocket with a stitched seam.
    rbox(body, 0.13, 0.095, 0.018, 0.028, '#e3d1ae', 0, 0.54, 0.135, { surface: 'fabric' });
    box(body, 0.11, 0.008, 0.006, '#c9b48e', 0, 0.578, 0.146, { surface: 'fabric' });
  }

  // Coat lapels and buttons.
  if (o.coat) {
    rbox(body, 0.41, 0.26, 0.255, 0.085, o.top, 0, 0.5, 0, { surface: 'fabric' });
    rbox(body, 0.31, 0.16, 0.025, 0.035, o.topDark, 0, 0.56, 0.135, { surface: 'fabric' });
    for (const s of [-1, 1]) {
      const lapel = rbox(body, 0.11, 0.24, 0.03, 0.014, o.topDark, s * 0.075, 0.9, 0.105, { surface: 'fabric' });
      lapel.rotation.z = -s * 0.34;
      lapel.rotation.y = s * 0.18;
    }
    for (let i = 0; i < 5; i++) sph(body, 0.018, '#d7b25c', 0, 0.89 - i * 0.085, 0.132 - (i > 2 ? 0.012 : 0), 12, 8, { surface: 'metal' });
    // Pockets with flaps.
    for (const s of [-1, 1]) {
      rbox(body, 0.1, 0.075, 0.025, 0.014, o.topDark, s * 0.115, 0.65, 0.126, { surface: 'fabric' });
    }
  }

  // Scarf with a hanging tail and fringe.
  if (o.scarf) {
    ring(body, 0.086, 0.045, o.accent, 0, 1.02, 0.005, { surface: 'fabric' }, 8, 20).scale.set(1, 0.86, 1);
    ring(body, 0.09, 0.035, o.accent, 0, 1.05, 0.002, { surface: 'fabric' }, 6, 18).scale.set(1, 0.84, 1);
    const tail = rbox(body, 0.11, 0.31, 0.045, 0.025, o.accent, 0.075, 0.84, 0.14, { surface: 'fabric' });
    tail.rotation.z = 0.12;
    for (let i = 0; i < 5; i++) tube(body, [[0.065 + i * 0.024, 0.69 - (i > 2 ? 0 : 0.0), 0.14], [0.06 + i * 0.025, 0.64, 0.145]], 0.008, o.accent, { surface: 'fabric' }, 5, 4);
    rbox(body, 0.115, 0.022, 0.05, 0.012, o.topDark, 0.047, 0.95, 0.14, { surface: 'fabric', rz: 0.12 });
  }

  // Shoulder tote bag.
  if (o.bag) {
    tube(body, [[0.155, 0.985, 0.02], [0.235, 0.865, 0.05], [0.285, 0.7, 0.055], [0.285, 0.62, 0.055]], 0.017, '#a77b4d', { surface: 'fabric' }, 16, 6);
    rbox(body, 0.105, 0.245, 0.25, 0.04, '#d8bd8c', 0.305, 0.49, 0.025, { surface: 'fabric' });
    rbox(body, 0.11, 0.05, 0.255, 0.02, '#c2a371', 0.305, 0.598, 0.025, { surface: 'fabric' });
    // Tiny leaf badge.
    leaf(body, 0.095, 0.055, '#3e8279', 0.358, 0.475, 0.025, Math.PI / 2, 0, 0, { surface: 'fabric' }).rotation.x = -Math.PI / 2;
    sph(body, 0.018, '#d7b25c', 0.358, 0.505, 0.025, 10, 8, { surface: 'metal' });
  }

  // Neck (added before the head so the collar tucks neatly under the chin).
  cyl(body, 0.058, 0.066, 0.1, o.skin, 0, 1.02, 0.005, 18, { surface: 'skin' });

  // Arms with bent elbows, cuffs and softly shaped hands. Standing arms hang
  // closer to the sides so they swing naturally instead of reaching forward.
  for (const s of [-1, 1]) {
    const armHost = seated ? body : new THREE.Group();
    if (!seated) {
      armHost.name = s < 0 ? 'armL' : 'armR';
      armGroups.push(armHost);
    }
    const pts: [number, number, number][] = seated
      ? [
          [s * 0.18, 0.93, 0.0],
          [s * 0.225, 0.86, 0.015],
          [s * 0.24, 0.76, 0.05],
          [s * 0.22, 0.69, 0.12],
        ]
      : [
          [s * 0.178, 0.93, 0.0],
          [s * 0.204, 0.86, 0.006],
          [s * 0.216, 0.778, 0.02],
          [s * 0.208, 0.7, 0.064],
        ];
    const arm = tube(armHost, pts, seated ? 0.058 : 0.054, o.top, { surface: 'fabric' }, 20, 10);
    arm.castShadow = true;
    // Sleeve cuff.
    const cuff = cyl(
      armHost,
      seated ? 0.056 : 0.052,
      seated ? 0.05 : 0.047,
      0.05,
      o.topDark,
      seated ? s * 0.22 : s * 0.208,
      seated ? 0.69 : 0.693,
      seated ? 0.122 : 0.068,
      16,
      { surface: 'fabric' },
    );
    cuff.rotation.x = 1.05;
    cuff.rotation.z = s * 0.08;
    // Hand with thumb.
    const hand = sph(
      armHost,
      1,
      o.skin,
      seated ? s * 0.215 : s * 0.206,
      seated ? 0.645 : 0.65,
      seated ? 0.165 : 0.104,
      12,
      10,
      { surface: 'skin' },
    );
    hand.scale.set(seated ? 0.045 : 0.036, seated ? 0.058 : 0.048, seated ? 0.05 : 0.042);
    hand.rotation.x = 0.4;
    const thumb = capsule(
      armHost,
      0.016,
      0.036,
      o.skin,
      seated ? s * 0.182 : s * 0.177,
      seated ? 0.647 : 0.649,
      seated ? 0.195 : 0.132,
      { ...PoseThumb, surface: 'skin' },
      8,
    );
    thumb.rotation.set(0.4, 0, s * -0.6);
  }

  // Head and hair.
  buildFace(body, o);
  buildHair(body, o);

  if (!seated) {
    // Bake each rigid part on its own, then shift its meshes so the group pivot
    // sits at the hip or shoulder joint. This keeps the limbs animated cheaply.
    const parts: { grp: THREE.Group; px: number; py: number; pz: number }[] = [
      { grp: body, px: 0, py: 0, pz: 0 },
    ];
    for (const lg of legGroups) {
      const s = lg.name === 'legL' ? -1 : 1;
      parts.push({ grp: lg, px: s * 0.088, py: 0.56, pz: -0.005 });
    }
    for (const ag of armGroups) {
      const s = ag.name === 'armL' ? -1 : 1;
      parts.push({ grp: ag, px: s * 0.17, py: 0.94, pz: 0 });
    }
    const shift = new THREE.Vector3();
    for (const { grp, px, py, pz } of parts) {
      markShadows(grp);
      bakeStatic(grp);
      if (px !== 0 || py !== 0 || pz !== 0) {
        shift.set(px, py, pz);
        for (const child of grp.children) {
          if (child instanceof THREE.Mesh) child.position.sub(shift);
        }
        grp.position.copy(shift);
      }
      rig.add(grp);
    }
  }
}

const PoseThumb: Place = { surface: 'skin' };

const customerTemplates = new Map<string, THREE.Group>();

export function buildCustomer(colorIndex: number, seated = false): THREE.Group {
  const idx = ((colorIndex % 8) + 8) % 8;
  const key = `${idx}:${seated ? 'seat' : 'stand'}`;
  let template = customerTemplates.get(key);
  if (!template) {
    const g = new THREE.Group();
    buildPerson(g, OUTFITS[idx]!, idx, seated);
    if (seated) {
      // Seated poses stay rigid, so the whole model bakes into one mesh.
      markShadows(g);
      bakeStatic(g);
    }
    template = g;
    customerTemplates.set(key, template);
  }
  return template.clone(true) as THREE.Group;
}

// ---------------------------------------------------------------------------
// Robots
// ---------------------------------------------------------------------------

type BotKind = 'stockbot' | 'serverbot' | 'gardenbot';

function addBotCup(g: THREE.Group, x: number, y: number, z: number, color: string): void {
  lathe(g, [[0.001, 0], [0.042, 0], [0.058, 0.03], [0.064, 0.085], [0.057, 0.088], [0.05, 0.038], [0.03, 0.012], [0.001, 0.01]], color, x, y, z, 20, { surface: 'ceramic' });
  const tea = attach(g, discGeo(0.052, 18), '#a66a36', { ...PoseThumb, mat: { roughness: 0.14 } });
  tea.rotation.x = -Math.PI / 2;
  tea.position.set(x, y + 0.081, z);
  torus(g, 0.03, 0.007, color, x + 0.068, y + 0.055, z, { surface: 'ceramic' }, 6, 16);
}

function buildRobotVisual(g: THREE.Group, kind: BotKind): void {
  const accent = kind === 'stockbot' ? '#e8c22e' : kind === 'serverbot' ? '#6fc3b6' : '#8fbf8a';
  const accentDark = kind === 'stockbot' ? '#b38e16' : kind === 'serverbot' ? '#448b82' : '#5f8d5d';
  // Contact shadow.
  const sh = new THREE.Mesh(new THREE.CircleGeometry(1, 28), contactShadowMaterial());
  sh.rotation.x = -Math.PI / 2;
  sh.scale.set(0.39, 0.36, 1);
  sh.position.y = 0.026;
  sh.renderOrder = 2;
  sh.userData.noShadow = true;
  g.add(sh);

  // Four rubber wheels with brass hubs and tread rings.
  for (const x of [-0.255, 0.255]) {
    for (const z of [-0.16, 0.16]) {
      const tire = attach(g, new THREE.CylinderGeometry(0.085, 0.085, 0.07, 18), '#25292b', { surface: 'paint', mat: { roughness: 0.85 }, rz: Math.PI / 2 });
      tire.position.set(x, 0.088, z);
      const hub = attach(g, new THREE.CylinderGeometry(0.05, 0.05, 0.078, 14), accentDark, { surface: 'metal', rz: Math.PI / 2 });
      hub.position.set(x, 0.088, z);
      const cap = attach(g, new THREE.CylinderGeometry(0.023, 0.023, 0.086, 16), '#d7b25c', { surface: 'metal', rz: Math.PI / 2 });
      cap.position.set(x, 0.088, z);
    }
  }

  // Chassis, body shell and skid skirt.
  rbox(g, 0.5, 0.075, 0.42, 0.03, '#3c464b', 0, 0.165, 0, { surface: 'paint' });
  rbox(g, 0.48, 0.24, 0.42, 0.1, '#efe6d2', 0, 0.34, 0, { surface: 'ceramic', mat: { roughness: 0.28, clearcoat: 0.65, clearcoatRoughness: 0.2, envMapIntensity: 1.1 } });
  rbox(g, 0.5, 0.052, 0.44, 0.025, accent, 0, 0.225, 0, { surface: 'paint', mat: { roughness: 0.3, clearcoat: 0.55 } });
  rbox(g, 0.4, 0.055, 0.34, 0.03, '#d9ceb8', 0, 0.5, 0, { surface: 'ceramic', mat: { roughness: 0.35 } });
  // Side vents.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) rbox(g, 0.012, 0.075, 0.14, 0.006, '#4c565b', s * 0.242, 0.34, -0.02 + i * 0.04, { surface: 'paint' });
    // Round ear sensors.
    const ear = attach(g, new THREE.CylinderGeometry(0.055, 0.055, 0.045, 16), accentDark, { surface: 'metal', rz: Math.PI / 2 });
    ear.position.set(s * 0.255, 0.4, 0);
    const earCap = attach(g, new THREE.CylinderGeometry(0.026, 0.026, 0.055, 16), '#d7b25c', { surface: 'metal', rz: Math.PI / 2 });
    earCap.position.set(s * 0.255, 0.4, 0);
  }

  // Face visor: glossy dark glass, glowing eyes and a small curved smile.
  rbox(g, 0.36, 0.205, 0.07, 0.055, '#2d3538', 0, 0.395, 0.195, { surface: 'paint', mat: { roughness: 0.25, clearcoat: 0.6 } });
  rbox(g, 0.31, 0.155, 0.022, 0.045, '#112325', 0, 0.398, 0.228, { surface: 'ceramic', mat: { roughness: 0.08, clearcoat: 1, envMapIntensity: 1.6 } });
  for (const s of [-1, 1]) {
    const eye = rbox(g, 0.042, 0.07, 0.016, 0.02, accent, s * 0.074, 0.41, 0.244, { surface: 'paint', mat: { emissive: parseInt(accent.slice(1), 16), emissiveIntensity: 1.15, roughness: 0.25 } });
    eye.rotation.z = s * -0.06;
    // Cheek glow.
    sph(g, 1, accent, s * 0.12, 0.355, 0.241, 10, 6, { surface: 'paint', mat: { emissive: parseInt(accent.slice(1), 16), emissiveIntensity: 0.45 } }).scale.set(0.014, 0.008, 0.006);
  }
  tube(g, [[-0.045, 0.36, 0.244], [-0.022, 0.344, 0.249], [0, 0.34, 0.251], [0.022, 0.344, 0.249], [0.045, 0.36, 0.244]], 0.007, accent, { surface: 'paint', mat: { emissive: parseInt(accent.slice(1), 16), emissiveIntensity: 1.0 } }, 12, 6);
  // Waist badge light and status strip.
  torus(g, 0.035, 0.01, '#d7b25c', 0, 0.145, 0.23, { surface: 'metal' }, 6, 22);
  sph(g, 0.018, accent, 0, 0.145, 0.246, 10, 8, { surface: 'paint', mat: { emissive: parseInt(accent.slice(1), 16), emissiveIntensity: 1.1 } });
  rbox(g, 0.18, 0.03, 0.02, 0.01, '#31393c', 0, 0.57, 0.18, { surface: 'paint' });
  for (let i = 0; i < 4; i++) sph(g, 0.007, i < 3 ? accent : '#4c565b', -0.06 + i * 0.04, 0.57, 0.193, 8, 6, { surface: 'paint', mat: { emissive: i < 3 ? parseInt(accent.slice(1), 16) : 0x000000, emissiveIntensity: 0.8 } });

  // Antenna.
  cyl(g, 0.008, 0.01, 0.2, '#4c565b', 0.17, 0.61, -0.1, 10, { surface: 'metal' });
  sph(g, 0.034, accent, 0.17, 0.72, -0.1, 10, 8, { surface: 'paint', mat: { emissive: parseInt(accent.slice(1), 16), emissiveIntensity: 0.7 } });
  torus(g, 0.022, 0.008, '#4c565b', 0.17, 0.545, -0.1, { surface: 'metal' }, 6, 16).rotation.x = Math.PI / 2;

  // Shared side arms: rounded stubs that hold each robot's tool.
  for (const s of [-1, 1]) {
    sph(g, 0.062, accentDark, s * 0.19, 0.355, 0.105, 12, 8, { surface: 'paint' });
    tube(g, [[s * 0.185, 0.355, 0.1], [s * 0.225, 0.34, 0.155], [s * 0.24, 0.33, 0.22], [s * 0.215, 0.33, 0.275]], 0.034, '#8d979b', { surface: 'metal' }, 14, 8);
    const claw = sph(g, 0.042, '#3c464b', s * 0.21, 0.33, 0.29, 12, 10, { surface: 'paint' });
    claw.scale.set(1, 0.9, 0.8);
  }

  if (kind === 'stockbot') {
    // Parcel crate carried on the back rack.
    rbox(g, 0.36, 0.045, 0.3, 0.015, '#8b979c', 0, 0.53, -0.02, { surface: 'metal' });
    rbox(g, 0.34, 0.22, 0.28, 0.03, '#c69461', 0, 0.66, -0.05, { surface: 'wood' });
    rbox(g, 0.345, 0.03, 0.1, 0.01, '#ead8b4', 0, 0.775, -0.05, { surface: 'paint' });
    rbox(g, 0.14, 0.17, 0.19, 0.02, '#e3c493', -0.03, 0.86, -0.07, { surface: 'wood', ry: 0.18 });
    rbox(g, 0.03, 0.175, 0.195, 0.008, '#f3e5c8', -0.03, 0.862, -0.07, { surface: 'paint', ry: 0.18 });
    for (const s of [-1, 1]) rbox(g, 0.03, 0.24, 0.29, 0.01, '#5f6870', s * 0.165, 0.66, -0.05, { surface: 'metal' });
    sph(g, 0.022, '#7be0a0', 0.14, 0.65, 0.17, 10, 8, { surface: 'paint', mat: { emissive: 0x3da36c, emissiveIntensity: 0.8 } });
  } else if (kind === 'serverbot') {
    // Waiter tray held above one shoulder with a teapot and cups.
    tube(g, [[0.21, 0.54, -0.02], [0.24, 0.68, -0.01], [0.16, 0.75, 0.05], [0.06, 0.76, 0.09]], 0.024, '#8d979b', { surface: 'metal' }, 16, 8);
    const tray = attach(g, new THREE.CylinderGeometry(0.21, 0.19, 0.035, 28), '#b9824f', { surface: 'wood' });
    tray.position.set(0.0, 0.775, 0.07);
    ring(g, 0.208, 0.011, '#d7b25c', 0, 0.795, 0.07, { surface: 'metal' }, 6, 20);
    // Teapot.
    lathe(g, [[0.001, 0], [0.055, 0], [0.078, 0.025], [0.085, 0.085], [0.065, 0.12], [0.038, 0.13], [0.036, 0.14], [0.05, 0.15], [0.028, 0.165], [0.001, 0.165]], '#f5efe0', -0.06, 0.795, 0.03, 22, { surface: 'ceramic' });
    tube(g, [[0.05, 0.89, 0.03], [0.1, 0.9, 0.03], [0.13, 0.925, 0.03]], 0.016, '#f5efe0', { surface: 'ceramic' }, 12, 8);
    tube(g, [[-0.05, 0.905, 0.03], [-0.105, 0.925, 0.03], [-0.115, 0.855, 0.03], [-0.05, 0.835, 0.03]], 0.013, '#f5efe0', { surface: 'ceramic' }, 14, 7);
    sph(g, 0.019, '#d7b25c', -0.06, 0.965, 0.03, 10, 8, { surface: 'metal' });
    addBotCup(g, 0.09, 0.795, 0.12, '#f5efe0');
    addBotCup(g, 0.035, 0.795, 0.155, '#79aaa1');
    // Bow tie and little service towel.
    for (const s of [-1, 1]) {
      const wing = rbox(g, 0.085, 0.06, 0.025, 0.015, accent, s * 0.048, 0.53, 0.205, { surface: 'fabric' });
      wing.rotation.z = s * 0.28;
    }
    sph(g, 0.026, accentDark, 0, 0.53, 0.215, 12, 8, { surface: 'fabric' });
  } else {
    // Garden bot: water tank, hose, spray wand and a seedling emblem.
    rbox(g, 0.32, 0.05, 0.26, 0.02, '#4a5559', 0, 0.55, -0.09, { surface: 'paint' });
    lathe(g, [[0.001, 0], [0.11, 0], [0.13, 0.03], [0.13, 0.24], [0.115, 0.29], [0.075, 0.31], [0.06, 0.33], [0.065, 0.35], [0.045, 0.36], [0.001, 0.365]], '#5e9fa0', 0, 0.56, -0.11, 22, { surface: 'ceramic', mat: { roughness: 0.25, clearcoat: 0.6 } });
    ring(g, 0.13, 0.012, '#e8c22e', 0, 0.67, -0.11, { surface: 'paint' }, 6, 22);
    cyl(g, 0.064, 0.064, 0.04, '#d7b25c', 0, 0.93, -0.11, 18, { surface: 'metal' });
    sph(g, 0.03, '#d7b25c', 0, 0.965, -0.11, 12, 8, { surface: 'metal' });
    // Hose runs from the tank, around the base and into the right claw so it meets the wand.
    tube(g, [[-0.12, 0.64, -0.1], [-0.27, 0.52, -0.02], [-0.3, 0.24, 0.06], [-0.14, 0.16, 0.22], [0.08, 0.17, 0.27], [0.215, 0.31, 0.285]], 0.02, '#3f6f68', { surface: 'paint' }, 24, 8);
    // Watering wand held in the right claw.
    tube(g, [[0.215, 0.33, 0.29], [0.3, 0.45, 0.29], [0.37, 0.55, 0.3], [0.43, 0.63, 0.29]], 0.022, '#3f6f68', { surface: 'paint' }, 18, 8);
    lathe(g, [[0.001, 0], [0.04, 0.01], [0.09, 0.09], [0.095, 0.1], [0.075, 0.1], [0.03, 0.03], [0.001, 0.025]], '#6fc3b6', 0.43, 0.63, 0.29, 18, { surface: 'paint' }).rotation.z = -0.8;
    // Leaf emblem.
    leaf(g, 0.1, 0.06, '#5f9d5e', -0.03, 0.29, 0.242, Math.PI / 2, 0.5, 0, { surface: 'fabric' }).rotation.x = -0.2;
    sph(g, 0.016, '#e8c22e', 0.0, 0.3, 0.247, 10, 8, { surface: 'paint' });
  }
}

const botTemplates = new Map<BotKind, THREE.Group>();

export function buildBot(kind: BotKind): THREE.Group {
  let template = botTemplates.get(kind);
  if (!template) {
    const g = new THREE.Group();
    buildRobotVisual(g, kind);
    markShadows(g);
    template = bakeStatic(g);
    botTemplates.set(kind, template);
  }
  return template.clone(true) as THREE.Group;
}
