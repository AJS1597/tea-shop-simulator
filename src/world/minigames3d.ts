import * as THREE from 'three';
import { copy } from '../ui/copy';
import type { PrepKind } from '../game/types';
import type { SoundName } from './audio';
import { textTexture } from './textures';

/**
 * First-person minigames played directly on the station models.
 * World frames the station with the same free-cursor focus camera as checkout
 * and forwards pointer/key input here. Scoring matches the original rules.
 */

export type Mini3DKind = PrepKind | 'brew';

export interface MiniFocusLocal {
  cam: [number, number, number];
  look: [number, number, number];
}

/** Camera and look-at point in station-local space. */
export const MINI_FOCUS: Record<Mini3DKind, MiniFocusLocal> = {
  chop: { cam: [0.06, 1.56, -1.14], look: [0.12, 0.95, 0.04] },
  grind: { cam: [-0.02, 1.55, -0.96], look: [-0.11, 1.07, 0.02] },
  press: { cam: [0.06, 1.6, -1.38], look: [0.03, 1.16, 0.0] },
  brew: { cam: [0.04, 1.6, -1.5], look: [0.04, 1.12, -0.12] },
};

export interface Mini3DOptions {
  steady: boolean;
  onDone: (stars: number) => void;
  onSound: (name: SoundName) => void;
  onStatus: (text: string) => void;
}

const FINISH_HOLD = 0.48;
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function kitMat(color: string | number, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.04, ...o });
}

interface PartRest {
  obj: THREE.Object3D;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  scale: THREE.Vector3;
}

export class Minigame3D {
  readonly root = new THREE.Group();
  private fx = new THREE.Group();
  private kind: Mini3DKind;
  private opts: Mini3DOptions;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private canvas: HTMLCanvasElement;
  private steadyW: number;
  private mats: THREE.Material[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private part: PartRest | null = null;
  private verdict: THREE.Sprite | null = null;
  private phase: 'move' | 'done' = 'move';
  private doneT = 0;
  private doneStars = 1;
  private doneSent = false;
  private disposed = false;
  private elapsed = 0;
  private spaceHeld = false;
  private ptrActive = false;
  private ptrClient = { x: 0, y: 0 };
  private raycaster = new THREE.Raycaster();
  private rayPlane = new THREE.Plane();
  private tmpV = new THREE.Vector3();
  private inv = new THREE.Matrix4();

  // Chop
  private chopCut = 0;
  private chopT = 0;
  private chopDur = 1.12;
  private chopZone = 0.5;
  private chopHalf = 0.075;
  private chopCore = 0.028;
  private chopPoints = 0;
  private chopVerdict = '';
  private chopVerdictT = 0;
  private chopLaneOuter: THREE.Mesh | null = null;
  private chopLaneCore: THREE.Mesh | null = null;

  // Grind
  private grindT = 0;
  private grindProgress = 0;
  private grindSamples = 0;
  private grindErr = 0;
  private grindPointerUsed = false;
  private grindLast: { x: number; z: number } | null = null;
  private grindMarker: THREE.Mesh | null = null;
  private grindBeads: THREE.MeshStandardMaterial[] = [];
  private grindCenter = { x: -0.12, z: 0.02 };
  private grindTargetR = 0.072;
  private grindRingR = 0.116;

  // Press
  private pressT = 0;
  private pressHalf = 0;
  private pressFill = 0;
  private pressHolding = false;
  private pressScores: number[] = [];
  private pressVerdict = '';
  private pressVerdictT = 0;
  private pressBand = { center: 0.62, half: 0.085, core: 0.032 };
  private pressBandMesh: THREE.Mesh | null = null;
  private pressCoreMesh: THREE.Mesh | null = null;
  private pressFillBar: THREE.Mesh | null = null;

  // Brew
  private brewT = 0;
  private brewMarker: THREE.Mesh | null = null;
  private brewCx = 0.04;
  private brewPass = 1.22;
  private brewBandHalf = 0.17;
  private brewCoreHalf = 0.055;
  private brewPuffs: { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; off: number; dx: number; dz: number }[] = [];
  private steamTex: THREE.Texture | null = null;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    canvas: HTMLCanvasElement,
    visual: THREE.Object3D,
    kind: Mini3DKind,
    placement: { x: number; z: number; yaw: number },
    opts: Mini3DOptions,
  ) {
    this.scene = scene;
    this.camera = camera;
    this.canvas = canvas;
    this.kind = kind;
    this.opts = opts;
    this.steadyW = opts.steady ? 1.25 : 1;
    this.root.name = 'minigame-3d';
    this.root.position.set(placement.x, 0, placement.z);
    this.root.rotation.y = placement.yaw;
    this.root.add(this.fx);
    scene.add(this.root);
    this.grabPart(visual, kind === 'chop' ? 'chef-knife' : kind === 'grind' ? 'pestle' : kind === 'press' ? 'lever' : '');
    if (kind === 'chop') this.setupChop();
    else if (kind === 'grind') this.setupGrind();
    else if (kind === 'press') this.setupPress();
    else this.setupBrew();
    this.opts.onStatus(this.initialStatus());
  }

  // ------------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------------

  private grabPart(visual: THREE.Object3D, name: string): void {
    if (!name) return;
    const obj = visual.getObjectByName(name);
    if (!obj) return;
    this.part = {
      obj,
      pos: obj.position.clone(),
      quat: obj.quaternion.clone(),
      scale: obj.scale.clone(),
    };
  }

  private track<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  private mat(color: string | number, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const m = kitMat(color, o);
    this.mats.push(m);
    return m;
  }

  private addBox(
    w: number,
    h: number,
    d: number,
    color: string | number,
    x: number,
    y: number,
    z: number,
    material?: THREE.MeshStandardMaterial,
  ): THREE.Mesh {
    const useMat = material ?? this.mat(color);
    const mesh = new THREE.Mesh(UNIT_BOX, useMat);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    this.fx.add(mesh);
    return mesh;
  }

  private addBall(r: number, color: string | number, x: number, y: number, z: number, material?: THREE.MeshStandardMaterial): THREE.Mesh {
    const useMat = material ?? this.mat(color);
    const mesh = new THREE.Mesh(this.track(new THREE.SphereGeometry(r, 12, 8)), useMat);
    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    this.fx.add(mesh);
    return mesh;
  }

  private showVerdict(text: string, bg = '#f6ecd8', fg = '#2a3f38'): void {
    this.hideVerdict();
    const tex = textTexture(text, { w: 640, h: 150, bg, fg, size: 70, border: bg === '#f6ecd8' ? '#c9b98f' : bg });
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
    this.mats.push(mat);
    const sp = new THREE.Sprite(mat);
    const pos: [number, number, number, number] =
      this.kind === 'chop'
        ? [0.12, 1.24, 0.06, 0.5]
        : this.kind === 'grind'
          ? [-0.1, 1.42, 0.02, 0.5]
          : this.kind === 'press'
            ? [0.04, 1.84, -0.02, 0.52]
            : [0.04, 1.72, -0.2, 0.56];
    sp.position.set(pos[0], pos[1], pos[2]);
    sp.scale.set(pos[3], pos[3] * 0.234, 1);
    sp.renderOrder = 30;
    this.fx.add(sp);
    this.verdict = sp;
  }

  private hideVerdict(): void {
    if (!this.verdict) return;
    this.fx.remove(this.verdict);
    const m = this.verdict.material as THREE.SpriteMaterial;
    this.mats = this.mats.filter((mm) => mm !== m);
    m.dispose();
    this.verdict = null;
  }

  private initialStatus(): string {
    if (this.kind === 'chop') return copy.minigames.chop.cut(1);
    if (this.kind === 'grind') return copy.minigames.grind.progress;
    if (this.kind === 'press') return copy.minigames.press.half(1);
    return '';
  }

  private finish(stars: number, label: string): void {
    if (this.phase === 'done') return;
    this.phase = 'done';
    this.doneT = 0;
    this.doneStars = clamp(Math.round(stars), 1, 3);
    this.opts.onSound('good');
    this.showVerdict(label, '#234c42', '#f6ecd8');
    this.opts.onStatus(label);
  }

  // ------------------------------------------------------------------
  // Chop
  // ------------------------------------------------------------------

  private setupChop(): void {
    this.chopPoints = 0;
    const outerMat = this.mat('#6fbb5a', {
      emissive: 0x2f6b33,
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0.8,
      roughness: 0.85,
    });
    const coreMat = this.mat('#c4ee9c', {
      emissive: 0x6ba848,
      emissiveIntensity: 0.65,
      transparent: true,
      opacity: 0.92,
      roughness: 0.85,
    });
    // Two lane guides painted across the cutting board; widths follow the timing zone.
    this.chopLaneOuter = this.addBox(1, 0.003, 0.39, '#6fbb5a', 0.12, 0.937, 0.07, outerMat);
    this.chopLaneCore = this.addBox(1, 0.004, 0.39, '#c4ee9c', 0.12, 0.9395, 0.07, coreMat);
    if (this.part) {
      const k = this.part.obj;
      // Stand the knife upright on its cutting edge, blade pointing left, handle to the right.
      k.rotation.order = 'YXZ';
      k.rotation.set(Math.PI / 2, Math.PI, 0);
      k.position.set(0.115, 0.97, 0.07);
    }
    this.setupChopCut(0);
  }

  private setupChopCut(cut: number): void {
    this.chopCut = cut;
    this.chopT = 0;
    this.chopDur = 1.12;
    this.chopZone = 0.34 + Math.random() * 0.32;
    this.chopHalf = 0.075 * this.steadyW;
    this.chopCore = 0.028 * this.steadyW;
    this.chopVerdict = '';
    this.chopVerdictT = 0;
    this.hideVerdict();
    const travel = 0.34;
    const xStart = -0.05;
    if (this.chopLaneOuter) {
      this.chopLaneOuter.position.x = xStart + this.chopZone * travel;
      this.chopLaneOuter.scale.x = this.chopHalf * 2 * travel;
    }
    if (this.chopLaneCore) {
      this.chopLaneCore.position.x = xStart + this.chopZone * travel;
      this.chopLaneCore.scale.x = this.chopCore * 2 * travel;
    }
    this.chopPlaceKnife(0);
    this.opts.onStatus(copy.minigames.chop.cut(cut + 1));
  }

  private chopPlaceKnife(pos: number): void {
    if (!this.part) return;
    const xStart = -0.05;
    const travel = 0.34;
    this.part.obj.position.set(xStart + 0.165 + clamp(pos, 0, 1) * travel, 0.97, 0.07);
  }

  private chopStrike(): void {
    if (this.phase !== 'move' || this.chopVerdict !== '') return;
    const pos = clamp(this.chopT / this.chopDur, 0, 1);
    const dist = Math.abs(pos - this.chopZone);
    let verdict: string;
    if (dist <= this.chopCore) {
      this.chopPoints += 2;
      verdict = copy.minigames.chop.perfect;
    } else if (dist <= this.chopHalf) {
      this.chopPoints += 1;
      verdict = copy.minigames.chop.good;
    } else {
      verdict = copy.minigames.chop.miss;
    }
    const miss = verdict === copy.minigames.chop.miss;
    this.opts.onSound(miss ? 'bad' : 'cut');
    this.chopVerdict = verdict;
    this.chopVerdictT = 0.4;
    this.chopPlaceKnife(pos);
    this.showVerdict(verdict, '#f6ecd8', miss ? '#8a3c2b' : '#2c5a3a');
    this.opts.onStatus(verdict);
  }

  private updateChop(dt: number): void {
    if (this.chopVerdict !== '') {
      this.chopVerdictT -= dt;
      if (this.chopVerdictT <= 0) {
        this.chopVerdict = '';
        this.hideVerdict();
        if (this.chopCut >= 2) {
          const pts = this.chopPoints;
          const stars = pts >= 5 ? 3 : pts >= 3 ? 2 : 1;
          this.finish(stars, copy.minigames.chop.done(stars));
        } else {
          this.setupChopCut(this.chopCut + 1);
        }
      }
      return;
    }
    this.chopT += dt;
    const pos = this.chopT / this.chopDur;
    this.chopPlaceKnife(Math.min(pos, 1));
    if (pos >= 1.04) {
      this.chopVerdict = copy.minigames.chop.miss;
      this.chopVerdictT = 0.3;
      this.chopPlaceKnife(1);
      this.showVerdict(copy.minigames.chop.miss, '#f6ecd8', '#8a3c2b');
      this.opts.onStatus(copy.minigames.chop.miss);
      this.opts.onSound('bad');
    }
  }

  // ------------------------------------------------------------------
  // Grind
  // ------------------------------------------------------------------

  private setupGrind(): void {
    const cx = this.grindCenter.x;
    const cz = this.grindCenter.z;
    // Target ring in the mortar mouth.
    const ringMat = this.mat('#f0e2c0', { emissive: 0x8a7a55, emissiveIntensity: 0.45, roughness: 0.5 });
    const ring = new THREE.Mesh(this.track(new THREE.TorusGeometry(this.grindTargetR, 0.0065, 8, 44)), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(cx, 1.145, cz);
    this.fx.add(ring);
    // Pointer bead that follows the cursor across the mortar.
    this.grindMarker = this.addBall(0.02, '#e2794e', cx, 1.15, cz, this.mat('#e2794e', { emissive: 0x9a3d1e, emissiveIntensity: 0.55, roughness: 0.4 }));
    this.grindMarker.visible = false;
    // Progress beads ring the guide inside the mortar mouth so they stay in view.
    const beadGeo = this.track(new THREE.SphereGeometry(0.009, 10, 8));
    const count = 26;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const bm = this.mat('#6d7c78', { roughness: 0.75, emissive: 0x000000, emissiveIntensity: 0 });
      const bead = new THREE.Mesh(beadGeo, bm);
      bead.position.set(cx + Math.cos(a) * 0.108, 1.155, cz + Math.sin(a) * 0.108);
      this.fx.add(bead);
      this.grindBeads.push(bm);
    }
    if (this.part) {
      this.part.obj.position.set(-0.12, 1.035, 0.02);
      this.part.obj.rotation.set(0, 0, 0);
    }
  }

  private grindPointerLocal(): { x: number; z: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndc = new THREE.Vector2(
      ((this.ptrClient.x - rect.left) / rect.width) * 2 - 1,
      -((this.ptrClient.y - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    this.root.updateWorldMatrix(true, false);
    this.inv.copy(this.root.matrixWorld).invert();
    const ray = this.raycaster.ray.clone().applyMatrix4(this.inv);
    this.rayPlane.set(new THREE.Vector3(0, 1, 0), -1.15);
    const hit = ray.intersectPlane(this.rayPlane, this.tmpV);
    if (!hit) return null;
    return { x: hit.x, z: hit.z };
  }

  private grindSetPestle(ox: number, oz: number): void {
    if (!this.part) return;
    this.part.obj.position.set(-0.12 + ox, 1.035, 0.02 + oz);
    this.part.obj.rotation.set(oz * 5, 0, -ox * 5);
  }

  private updateGrind(dt: number): void {
    this.grindT += dt;
    const cx = this.grindCenter.x;
    const cz = this.grindCenter.z;
    let local: { x: number; z: number } | null = null;
    if (this.ptrActive) {
      local = this.grindPointerLocal();
      if (local) {
        let dx = local.x - cx;
        let dz = local.z - cz;
        const d = Math.hypot(dx, dz);
        const maxR = 0.13;
        if (d > maxR) {
          dx = (dx / d) * maxR;
          dz = (dz / d) * maxR;
        }
        if (this.grindMarker) {
          this.grindMarker.visible = true;
          this.grindMarker.position.set(cx + dx, 1.152, cz + dz);
        }
        if (d > 0.004) this.grindSetPestle(dx * 0.34, dz * 0.34);
        const pt = { x: cx + dx, z: cz + dz };
        if (this.grindLast) {
          const step = Math.hypot(pt.x - this.grindLast.x, pt.z - this.grindLast.z);
          if (step > 0.0008) {
            this.grindPointerUsed = true;
            const dist = Math.hypot(pt.x - cx, pt.z - cz);
            this.grindErr += Math.abs(dist / this.grindRingR - 0.62);
            this.grindSamples += 1;
          }
        }
        this.grindLast = pt;
      }
    } else {
      this.grindLast = null;
      if (this.grindMarker) this.grindMarker.visible = false;
    }
    if (this.grindProgress < 1) {
      if (this.ptrActive && this.grindPointerUsed) {
        this.grindProgress = clamp(this.grindProgress + dt / 4.2, 0, 1);
      } else if (this.spaceHeld) {
        this.grindProgress = clamp(this.grindProgress + dt / 6.0, 0, 1);
        const a = this.elapsed * 7;
        this.grindSetPestle(Math.cos(a) * 0.04, Math.sin(a) * 0.04);
      } else if (!local) {
        this.grindSetPestle(0, 0);
      }
    }
    const lit = Math.floor(this.grindProgress * this.grindBeads.length);
    for (let i = 0; i < this.grindBeads.length; i++) {
      const m = this.grindBeads[i]!;
      const on = i < lit;
      m.color.set(on ? '#82d4b3' : '#6d7c78');
      m.emissive.set(on ? 0x2f8a6a : 0x000000);
      m.emissiveIntensity = on ? 0.65 : 0;
    }
    if (this.grindProgress >= 1) {
      let stars = 1;
      if (this.grindPointerUsed && this.grindSamples > 4) {
        const err = this.grindErr / this.grindSamples;
        stars = err < 0.16 ? 3 : err < 0.34 ? 2 : 1;
      }
      this.finish(stars, copy.minigames.grind.done(stars));
    } else if (this.grindT >= 15) {
      this.finish(1, copy.minigames.grind.done(1));
    }
  }

  // ------------------------------------------------------------------
  // Press
  // ------------------------------------------------------------------

  private pressBandValues(): { center: number; half: number; core: number } {
    return {
      center: 0.6 + Math.random() * 0.06,
      half: 0.085 * this.steadyW,
      core: 0.032 * this.steadyW,
    };
  }

  private setupPress(): void {
    const BOT = 1.07;
    const H = 0.46;
    const gx = 0.3;
    const gz = -0.28;
    // Small gauge stand on the back-right of the counter. Bands are thick boxes so
    // the gauge reads from either side when the station sits against a wall.
    this.addBox(0.18, 0.035, 0.12, '#4a2d1d', gx, 0.921, gz);
    this.addBox(0.035, 0.12, 0.035, '#c9a35a', gx, 0.985, gz);
    this.addBox(0.24, 0.58, 0.03, '#2e6b63', gx, 1.3, gz);
    this.addBox(0.1, 0.48, 0.05, '#f3e8d0', gx, 1.3, gz);
    // A slim top screw and dial cap give the gauge a finished head.
    this.addBox(0.05, 0.03, 0.05, '#c9a35a', gx - 0.08, 1.59, gz);
    this.addBox(0.05, 0.03, 0.05, '#c9a35a', gx + 0.08, 1.59, gz);
    this.pressBandMesh = this.addBox(0.105, 1, 0.06, '#5fae7c', gx, 1.3, gz);
    this.pressCoreMesh = this.addBox(0.075, 1, 0.066, '#a5e0b3', gx, 1.3, gz);
    this.pressFillBar = this.addBox(0.06, H, 0.074, '#d97f4f', gx, BOT, gz);
    this.pressBand = this.pressBandValues();
    this.pressScores = [];
    this.pressHalf = 0;
    this.pressFill = 0;
    this.pressHolding = false;
    this.pressT = 0;
    this.pressVerdict = '';
    this.pressVerdictT = 0;
    this.pressDrawBands();
    this.pressSyncFill();
    if (this.part) this.part.obj.rotation.z = 0.42;
  }

  private pressDrawBands(): void {
    const BOT = 1.07;
    const H = 0.46;
    const b = this.pressBand;
    const lo = clamp(b.center - b.half, 0, 1);
    const hi = clamp(b.center + b.half, 0, 1);
    const clo = clamp(b.center - b.core, 0, 1);
    const chi = clamp(b.center + b.core, 0, 1);
    if (this.pressBandMesh) {
      this.pressBandMesh.scale.y = (hi - lo) * H;
      this.pressBandMesh.position.y = BOT + ((lo + hi) / 2) * H;
    }
    if (this.pressCoreMesh) {
      this.pressCoreMesh.scale.y = (chi - clo) * H;
      this.pressCoreMesh.position.y = BOT + ((clo + chi) / 2) * H;
    }
  }

  private pressSyncFill(): void {
    const BOT = 1.07;
    const H = 0.46;
    const f = clamp(this.pressFill, 0, 1);
    if (this.pressFillBar) {
      this.pressFillBar.scale.y = Math.max(0.0001, f * H);
      this.pressFillBar.position.y = BOT + (f * H) / 2;
    }
    if (this.part) this.part.obj.rotation.z = 0.42 - 0.62 * f;
  }

  private pressHoldStart(): void {
    if (this.pressVerdictT > 0 || this.pressScores.length >= 2) return;
    this.pressHolding = true;
  }

  private pressRelease(): void {
    if (this.phase !== 'move' || !this.pressHolding || this.pressVerdictT > 0 || this.pressScores.length >= 2) return;
    this.pressHolding = false;
    const b = this.pressBand;
    const fill = this.pressFill;
    if (fill < b.center - b.half) {
      this.pressVerdict = copy.minigames.press.early;
      this.pressVerdictT = 0.55;
      this.showVerdict(copy.minigames.press.early, '#f6ecd8', '#8a3c2b');
      this.opts.onStatus(copy.minigames.press.early);
      this.pressFill = 0;
      this.pressSyncFill();
      this.opts.onSound('bad');
      return;
    }
    let score: number;
    let verdict: string;
    if (Math.abs(fill - b.center) <= b.core) {
      score = 3;
      verdict = copy.minigames.press.good;
    } else if (fill <= b.center + b.half) {
      score = 2;
      verdict = copy.minigames.press.good;
    } else {
      score = 1;
      verdict = copy.minigames.press.over;
    }
    this.opts.onSound('squeeze');
    this.pressScores.push(score);
    this.pressVerdict = verdict;
    this.pressVerdictT = 0.55;
    this.showVerdict(verdict, '#f6ecd8', score >= 2 ? '#2c5a3a' : '#8a3c2b');
    this.opts.onStatus(verdict);
  }

  private updatePress(dt: number): void {
    this.pressT += dt;
    if (this.pressScores.length >= 2) {
      this.pressVerdictT -= dt;
      if (this.pressVerdictT <= 0) {
        const avg = (this.pressScores[0]! + this.pressScores[1]!) / 2;
        const stars = clamp(Math.round(avg), 1, 3);
        this.finish(stars, copy.minigames.press.done(stars));
      }
      return;
    }
    if (this.pressVerdictT > 0) {
      this.pressVerdictT -= dt;
      if (this.pressVerdictT <= 0) {
        this.pressVerdict = '';
        this.hideVerdict();
        if (this.pressScores.length === 1) {
          this.pressHalf = 1;
          this.pressFill = 0;
          this.pressBand = this.pressBandValues();
          this.pressDrawBands();
          this.pressSyncFill();
          this.opts.onStatus(copy.minigames.press.half(2));
        } else {
          this.opts.onStatus(copy.minigames.press.half(this.pressHalf + 1));
        }
      }
      return;
    }
    if (this.pressHolding) {
      this.pressFill = clamp(this.pressFill + dt / 0.95, 0, 1);
      this.pressSyncFill();
    }
    if (this.pressT >= 16) this.finish(1, copy.minigames.press.done(1));
  }

  // ------------------------------------------------------------------
  // Brew
  // ------------------------------------------------------------------

  private setupBrew(): void {
    const cx = this.brewCx;
    const baseY = 1.44;
    const zBoard = -0.34;
    this.brewT = 0;
    // Brass posts hold the gauge above the teapot like a counter display.
    // Layers are centred on the board so the gauge reads from either side.
    this.addBox(0.04, 0.4, 0.04, '#c9a35a', cx - 0.36, 1.16, zBoard);
    this.addBox(0.04, 0.4, 0.04, '#c9a35a', cx + 0.36, 1.16, zBoard);
    this.addBox(0.84, 0.16, 0.03, '#2e6b63', cx, baseY, zBoard);
    this.addBox(0.78, 0.105, 0.05, '#f3e8d0', cx, baseY, zBoard);
    const span = 0.72;
    const zone = (u0: number, u1: number, color: string, depth: number): void => {
      const w = (u1 - u0) * span;
      const x = cx + ((u0 + u1) / 2 - 0.5) * span;
      this.addBox(w, 0.085, depth, color, x, baseY, zBoard);
    };
    zone(0, 0.33, '#c56a5b', 0.06);
    zone(0.67, 1, '#c56a5b', 0.06);
    zone(0.33, 0.67, '#5fae7c', 0.06);
    zone(0.5 - this.brewCoreHalf, 0.5 + this.brewCoreHalf, '#9bdcae', 0.066);
    this.brewMarker = this.addBox(
      0.022,
      0.14,
      0.074,
      '#fff3d6',
      cx - 0.36,
      baseY,
      zBoard,
      this.mat('#fff3d6', { emissive: 0xffe6a8, emissiveIntensity: 0.7, roughness: 0.35 }),
    );
    // Soft steam puffs rise from the teapot spout throughout the brew and during the finish hold.
    if (!this.steamTex) {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext('2d');
      if (ctx) {
        const gr = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
        gr.addColorStop(0, 'rgba(255,250,240,0.95)');
        gr.addColorStop(0.45, 'rgba(255,250,240,0.45)');
        gr.addColorStop(1, 'rgba(255,250,240,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(0, 0, 64, 64);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.steamTex = tex;
    }
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.steamTex,
        color: 0xfff8ee,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      this.mats.push(mat);
      const sprite = new THREE.Sprite(mat);
      sprite.renderOrder = 3;
      this.fx.add(sprite);
      this.brewPuffs.push({
        sprite,
        mat,
        off: i / 8,
        dx: 0.05 + Math.random() * 0.09,
        dz: (Math.random() - 0.5) * 0.07,
      });
    }
  }

  private updateBrewSteam(): void {
    const sx = 0.275;
    const sy = 1.18;
    const sz = -0.27;
    for (const p of this.brewPuffs) {
      const t = (this.elapsed * 0.42 + p.off) % 1;
      const rise = t * 0.44;
      p.sprite.position.set(
        sx + (t * t - 0.15) * p.dx + Math.sin(t * 6 + p.off * 12) * 0.018,
        sy + rise,
        sz + t * p.dz + Math.sin(t * 4.5 + p.off * 9) * 0.02,
      );
      const sc = 0.035 + t * 0.09;
      p.sprite.scale.set(sc, sc, 1);
      p.mat.opacity = Math.sin(Math.PI * t) * 0.42;
    }
  }

  private brewPos(): number {
    const total = this.brewPass * 2;
    const t = clamp(this.brewT, 0, total);
    if (t <= this.brewPass) return t / this.brewPass;
    return 1 - (t - this.brewPass) / this.brewPass;
  }

  private brewStrike(): void {
    if (this.phase !== 'move') return;
    const pos = this.brewPos();
    const d = Math.abs(pos - 0.5);
    if (d <= this.brewBandHalf) {
      const stars = d <= this.brewCoreHalf ? 3 : 2;
      this.opts.onSound('pour');
      this.finish(stars, copy.brewGame.done(stars));
    } else {
      this.opts.onSound('bad');
    }
  }

  private updateBrew(dt: number): void {
    this.brewT += dt;
    const total = this.brewPass * 2;
    const pos = this.brewPos();
    if (this.brewMarker) this.brewMarker.position.x = this.brewCx + (pos - 0.5) * 0.72;
    if (this.brewT >= total) {
      const label = copy.brewGame.oversteeped(1);
      this.opts.onSound('bad');
      this.finish(1, label);
    }
  }

  // ------------------------------------------------------------------
  // Input
  // ------------------------------------------------------------------

  private primaryDown(): void {
    if (this.phase !== 'move') return;
    if (this.kind === 'chop') this.chopStrike();
    else if (this.kind === 'brew') this.brewStrike();
    else if (this.kind === 'press') this.pressHoldStart();
  }

  pointerDown(clientX: number, clientY: number): void {
    this.ptrClient.x = clientX;
    this.ptrClient.y = clientY;
    this.ptrActive = true;
    if (this.phase !== 'move') return;
    if (this.kind === 'grind') {
      this.grindPointerUsed = false;
      this.grindLast = null;
    } else {
      this.primaryDown();
    }
  }

  pointerMove(clientX: number, clientY: number): void {
    this.ptrClient.x = clientX;
    this.ptrClient.y = clientY;
    this.ptrActive = true;
  }

  pointerUp(): void {
    this.ptrActive = false;
    if (this.kind === 'press') this.pressRelease();
  }

  key(code: string, down: boolean, repeat: boolean): void {
    if (code !== 'Space' && code !== 'Enter') return;
    if (this.kind === 'grind') {
      if (code === 'Space') this.spaceHeld = down;
      return;
    }
    if (down) {
      if (repeat) return;
      if (code === 'Space') this.spaceHeld = true;
      this.primaryDown();
      return;
    }
    if (code === 'Space') this.spaceHeld = false;
    if (this.kind === 'press') this.pressRelease();
  }

  // ------------------------------------------------------------------
  // Frame
  // ------------------------------------------------------------------

  update(dt: number): void {
    if (this.disposed || this.doneSent) return;
    this.elapsed += dt;
    if (this.kind === 'brew') this.updateBrewSteam();
    if (this.phase === 'done') {
      this.doneT += dt;
      if (this.doneT >= FINISH_HOLD) {
        this.doneSent = true;
        this.opts.onDone(this.doneStars);
      }
      return;
    }
    if (this.kind === 'chop') this.updateChop(dt);
    else if (this.kind === 'grind') this.updateGrind(dt);
    else if (this.kind === 'press') this.updatePress(dt);
    else this.updateBrew(dt);
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.part) {
      this.part.obj.position.copy(this.part.pos);
      this.part.obj.quaternion.copy(this.part.quat);
      this.part.obj.scale.copy(this.part.scale);
      this.part = null;
    }
    this.hideVerdict();
    if (this.steamTex) {
      this.steamTex.dispose();
      this.steamTex = null;
    }
    this.scene.remove(this.root);
    for (const m of this.mats) m.dispose();
    this.mats = [];
    for (const g of this.geos) g.dispose();
    this.geos = [];
  }
}
