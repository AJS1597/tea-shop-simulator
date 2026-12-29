import * as THREE from 'three';
import type { GameCore } from '../game/core';
import { BACK_TAP, DELIVERY_MAT, blockedKey, blockedCells, footprintSize, itemCenter, queueCells, roomDims, seatList, shopWidth, type SeatInfo } from '../game/grid';
import { ITEM_DEFS, PACKS, PACK_IDS, SHOP_H } from '../game/config';
import type { ItemType, PackId, PaymentRuntime, RoomId } from '../game/types';
import { copy } from '../ui/copy';
import {
  buildBot,
  buildCustomer,
  buildItem,
  buildRackCup,
  canvasTexture,
  expansionTexture,
  itemVisualSignature,
  textTexture,
  woodTexture,
  backFloorTexture,
} from './builders';
import { createHdriEnvironment, type HdriEnvironment } from './environment';
import { bakeStatic, box as kbox, capsule, cyl as kcyl, lathe, leaf, rbox, ring, sph, torus, tube, type Place } from './modelKit';
import { PostFX } from './postfx';
import { CASHIER_REG } from './props';
import { MINI_FOCUS, Minigame3D, type Mini3DKind, type Mini3DOptions } from './minigames3d';
import {
  asphaltMaterial,
  contactShadowMaterial,
  glassMaterial,
  grassGroundMaterial,
  markShadows,
  paperMaterial,
  pbrMaterial,
  roofMaterial,
  screenMaterial,
  setMaterialAnisotropy,
  sidewalkMaterial,
  sidingMaterial,
  texturedPbrMaterial,
  waterMaterial,
  windowGlassMaterial,
  type PbrOptions,
} from './materials';

const fmtCents = (c: number): string => `$${(Math.round(c) / 100).toFixed(2)}`;

export type WorldMode = 'title' | 'play' | 'planner';

export type WorldHit =
  | { type: 'item'; uid: string }
  | { type: 'customer'; uid: string }
  | { type: 'box'; boxId: number }
  | { type: 'cup'; orderId: number }
  | { type: 'sign' }
  | { type: 'tap' }
  | { type: 'car' }
  | { type: 'pay-item'; unit: number }
  | { type: 'pay-card' }
  | { type: 'pay-cash' }
  | { type: 'pay-change'; value: number }
  | { type: 'pay-clear-change' };

export interface PaymentView {
  paymentId: number;
  cashTaken: boolean;
  tray: number[];
  cardTapped: boolean;
}

export interface PlannerState {
  room: RoomId;
  ghostType: ItemType | null;
  ghostRot: number;
  moveUid: string | null;
  ghostValid: boolean;
  activeSelection: boolean;
}

export interface WorldHandlers {
  onInteract: () => void;
  onPlannerClick: (cell: { x: number; z: number } | null, itemUid: string | null, right: boolean) => void;
  onPlannerHover: (cell: { x: number; z: number } | null, itemUid: string | null) => void;
  onPlannerCancel: () => void;
  onLockLost: () => void;
}

interface ItemVisual {
  group: THREE.Group;
  signature: string;
}

interface CustomerVisual {
  group: THREE.Group;
  colorIndex: number;
  label: THREE.Sprite | null;
  labelOrder: number | null;
  lastX: number;
  lastZ: number;
  facing: number;
  seated: boolean;
  rig: CustomerRig | null;
  phase: number;
  walk: number;
  seed: number;
  vx: number;
  vz: number;
}

interface CustomerRig {
  root: THREE.Object3D;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
}

function customerRig(group: THREE.Object3D): CustomerRig | null {
  const root = group.getObjectByName('rig');
  const legL = group.getObjectByName('legL');
  const legR = group.getObjectByName('legR');
  const armL = group.getObjectByName('armL');
  const armR = group.getObjectByName('armR');
  if (!root || !legL || !legR || !armL || !armR) return null;
  return { root, legL, legR, armL, armR };
}

interface BoxVisual {
  group: THREE.Group;
  boxId: number;
  popTimer: number;
}

const ORIGIN: Record<RoomId, { x: number; z: number }> = {
  shop: { x: -4, z: -3 },
  backroom: { x: -2, z: -7 },
};

const SHOP_WALL_H = 2.8;
const WALL_T = 0.16;
const DOOR_X0 = 0;
const DOOR_X1 = 1;

function cellWorld(room: RoomId, x: number, z: number): { x: number; z: number } {
  const o = ORIGIN[room];
  return { x: o.x + x + 0.5, z: o.z + z + 0.5 };
}

function easeOut(t: number): number {
  return 1 - (1 - t) * (1 - t);
}

interface Pedestrian {
  group: THREE.Group;
  rig: CustomerRig | null;
  colorIndex: number;
  side: 'near' | 'far';
  x: number;
  z: number;
  dir: number;
  speed: number;
  lane: number;
  mode: 'walk' | 'enter' | 'arrive' | 'hidden';
  phase: number;
  facing: number;
  seed: number;
  arrivalUid: string | null;
  doorStage: number;
  wait: number;
}

export class World {
  private canvas: HTMLCanvasElement;
  private handlers: WorldHandlers;
  private renderer: THREE.WebGLRenderer;
  private postfx: PostFX;
  private hdri: HdriEnvironment;
  private keyLight!: THREE.DirectionalLight;
  private shopLamp!: THREE.SpotLight;
  private backGlow!: THREE.PointLight;
  private bounceLight!: THREE.PointLight;
  private fillLight!: THREE.DirectionalLight;
  private renderScale = 1;
  private frameAvg = 0;
  private qualityTimer = 0;
  private shadowTick = 0;
  private centerHitCache: WorldHit | null = null;
  private centerHitKey = '';
  private centerHitAt = 0;
  private contactGeo = new THREE.CircleGeometry(1, 24);
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private plannerCam: THREE.OrthographicCamera;
  private core: GameCore;
  private mode: WorldMode = 'title';
  private inputEnabled = false;
  private reduceMotion = false;

  // World geometry
  private exteriorGroup = new THREE.Group();
  private awningGroup: THREE.Group | null = null;
  private roomGroup: THREE.Group | null = null;
  private wallsRoot: THREE.Group | null = null;
  private ceilingGroup: THREE.Group | null = null;
  private roofGroup: THREE.Group | null = null;
  private carGroup: THREE.Group | null = null;
  private pedestrianGroup = new THREE.Group();
  private pedestrians: Pedestrian[] = [];
  private pendingArrivals = new Map<string, Pedestrian>();
  private knownCustomerUids = new Set<string>();
  private outdoorBoxes: { x0: number; x1: number; z0: number; z1: number }[] = [];
  private outdoorCircles: { x: number; z: number; r: number }[] = [];
  private steamPuffs: {
    sprite: THREE.Sprite;
    age: number;
    delay: number;
    life: number;
    vx: number;
    vy: number;
    vz: number;
    baseX: number;
    baseY: number;
    baseZ: number;
    seed: number;
  }[] = [];
  private steamTex: THREE.Texture | null = null;
  private gridGroup: THREE.Group | null = null;
  private expansionMesh: THREE.Mesh | null = null;
  private tapGroup: THREE.Group | null = null;
  private signMesh: THREE.Mesh | null = null;
  private signOpen: boolean | null = null;
  private roomSig = '';
  private gridSig = '';

  // Visual registries
  private itemVisuals = new Map<string, ItemVisual>();
  private customerVisuals = new Map<string, CustomerVisual>();
  private boxVisuals: BoxVisual[] = [];
  private rackCups: THREE.Group | null = null;
  private paymentRoot: THREE.Group | null = null;
  private paymentSig = '';
  private payView: PaymentView | null = null;
  private heldPivot: THREE.Group | null = null;
  private heldBase = new THREE.Vector3();
  private heldSpawnAt = -10;
  private payDrawer: THREE.Group | null = null;
  private payDrawerSeen = false;
  private paidFlashes = new Map<string, { total: number; until: number }>();
  private focusUid: string | null = null;
  private focusPose: { pos: THREE.Vector3; yaw: number; pitch: number } | null = null;
  private focusBlend = 0;
  private focusPointer = { x: 0, y: 0, active: false };
  private focusHoverKey = '';
  private focusHoverAt = 0;
  private focusHoverCache: WorldHit | null = null;
  private mini: Minigame3D | null = null;
  private miniUid: string | null = null;
  private pointerNdc = new THREE.Vector2();
  private payPlaneCache = new Map<string, THREE.PlaneGeometry>();
  private rackSig = '';
  private botVisuals = new Map<string, { group: THREE.Group; kind: string; vx: number; vz: number }>();
  private signPivot: THREE.Object3D | null = null;

  // Planner
  private planner: PlannerState = {
    room: 'shop',
    ghostType: null,
    ghostRot: 0,
    moveUid: null,
    ghostValid: true,
    activeSelection: false,
  };
  private ghostGroup: THREE.Group | null = null;
  private ghostKey = '';
  private ghostHighlight: THREE.Mesh | null = null;
  private hoverCell: { x: number; z: number } | null = null;
  private hoverItemUid: string | null = null;
  private camCenter = { x: 0.5, z: -1 };
  private camZoom = 1;
  private camRot = 0;

  // Player
  private player = { x: -0.5, z: 2.1, yaw: 0, pitch: 0 };
  private keys = new Set<string>();
  private locked = false;
  private lockFailed = false;
  private hadLock = false;
  private dragging: { pointerId: number; button: number; startX: number; startY: number; lastX: number; lastY: number; moved: number; onCanvas: boolean } | null = null;
  private dragDist = 0;

  // Title & timing
  private titleAngle = 0;
  private titleViewAngle = 0;
  private elapsed = 0;
  private raycaster = new THREE.Raycaster();
  private centerNdc = new THREE.Vector2(0, 0);
  private tmpV = new THREE.Vector3();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private disposalGeos: THREE.BufferGeometry[] = [];
  private disposables: { dispose: () => void }[] = [];

  constructor(canvas: HTMLCanvasElement, core: GameCore, handlers: WorldHandlers) {
    this.canvas = canvas;
    this.core = core;
    this.handlers = handlers;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        powerPreference: 'high-performance',
        stencil: false,
      });
    } catch (err) {
      throw new Error('webgl_unavailable');
    }
    this.renderer = renderer;
    setMaterialAnisotropy(renderer.capabilities.getMaxAnisotropy());
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.88;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // The scene is mostly static; refresh the sun shadow every second frame instead of every frame.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    const sunDirection = new THREE.Vector3(-9, 14, 12).normalize();
    this.hdri = createHdriEnvironment(this.renderer, sunDirection);
    this.scene = new THREE.Scene();
    this.scene.background = this.hdri.background;
    this.scene.backgroundIntensity = 0.9;
    this.scene.environment = this.hdri.envMap;
    this.scene.environmentIntensity = 0.34;
    this.scene.fog = new THREE.FogExp2(0xcfd6c8, 0.0066);

    this.camera = new THREE.PerspectiveCamera(58, 1, 0.05, 210);
    this.camera.rotation.order = 'YXZ';

    this.plannerCam = new THREE.OrthographicCamera(-6, 6, 4, -4, 0.1, 60);
    this.plannerCam.position.set(this.camCenter.x, 22, this.camCenter.z);
    this.plannerCam.lookAt(this.camCenter.x, 0, this.camCenter.z);
    this.plannerCam.up.set(0, 0, -1);

    const hemi = new THREE.HemisphereLight(0xfff0d8, 0x8f8270, 0.14);
    this.scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffe3ba, 2.55);
    dir.position.set(-9, 14, 12);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.near = 0.5;
    dir.shadow.camera.far = 42;
    dir.shadow.camera.left = -13;
    dir.shadow.camera.right = 13;
    dir.shadow.camera.top = 14;
    dir.shadow.camera.bottom = -14;
    dir.shadow.bias = -0.00035;
    dir.shadow.normalBias = 0.035;
    dir.shadow.radius = 2.5;
    dir.target.position.set(0, 0, -1);
    this.scene.add(dir.target);
    this.scene.add(dir);
    this.keyLight = dir;
    const fill = new THREE.DirectionalLight(0xcfe2ef, 0.08);
    fill.position.set(7, 5, -9);
    this.scene.add(fill);
    this.fillLight = fill;
    const shopLamp = new THREE.SpotLight(0xffdfbe, 16, 11, 1.24, 0.5, 2);
    shopLamp.position.set(-0.2, 2.64, -0.3);
    shopLamp.target.position.set(-0.2, 0, -0.3);
    shopLamp.castShadow = false;
    shopLamp.shadow.mapSize.set(1024, 1024);
    shopLamp.shadow.camera.near = 0.35;
    shopLamp.shadow.camera.far = 8;
    shopLamp.shadow.bias = -0.0004;
    shopLamp.shadow.normalBias = 0.025;
    shopLamp.shadow.radius = 3;
    this.scene.add(shopLamp.target);
    this.scene.add(shopLamp);
    this.shopLamp = shopLamp;
    const backGlow = new THREE.PointLight(0xffe4cc, 1.4, 7, 2);
    backGlow.position.set(0.5, 2.05, -5);
    this.scene.add(backGlow);
    this.backGlow = backGlow;
    // Soft warm bounce fill so the cream walls and ceiling stay cozy without flattening the sun shadows.
    const bounce = new THREE.PointLight(0xffd6ad, 1.1, 9, 2);
    bounce.position.set(0, 1.7, 0.8);
    this.scene.add(bounce);
    this.bounceLight = bounce;

    this.postfx = new PostFX(this.renderer);

    this.buildExterior();
    this.scene.add(this.exteriorGroup);
    this.initPedestrians();
    this.scene.add(this.pedestrianGroup);

    this.bindEvents();
    this.resize();
    this.setCore(core);
    this.setMode('title');
  }

  // ------------------------------------------------------------------
  // Core / mode wiring
  // ------------------------------------------------------------------

  setCore(core: GameCore): void {
    this.core = core;
    this.clearDynamicVisuals();
    this.resetPlayer();
    this.invalidateAim();
    this.shadowTick = 0;
    // Let shaders warm up before the dynamic resolution starts measuring frame time.
    this.qualityTimer = -2.5;
    this.frameAvg = 0;
    this.roomSig = '';
    this.signOpen = null;
    this.paymentSig = 'reset';
    this.payView = null;
    this.paidFlashes.clear();
    this.focusUid = null;
    this.focusPose = null;
    this.focusBlend = 0;
    this.focusHoverCache = null;
    this.focusHoverKey = '';
    this.focusPointer.active = false;
    if (this.mini) {
      this.mini.destroy();
      this.mini = null;
      this.miniUid = null;
    }
    this.payDrawer = null;
    this.payDrawerSeen = false;
    this.sync(true);
    this.applyModeVisuals();
    this.postfx.reset();
  }

  setMode(mode: WorldMode): void {
    this.mode = mode;
    if (mode !== 'play') {
      if (this.mini) {
        this.mini.destroy();
        this.mini = null;
        this.miniUid = null;
      }
      this.focusUid = null;
      this.focusPose = null;
      this.focusBlend = 0;
      this.focusHoverCache = null;
      this.focusHoverKey = '';
      this.focusPointer.active = false;
      this.canvas.style.cursor = 'default';
    }
    this.invalidateAim();
    this.shadowTick = 0;
    this.qualityTimer = -2.5;
    this.frameAvg = 0;
    if (mode === 'planner') {
      this.exitLock();
      this.camCenter = { x: 0.5, z: -1 };
      this.camZoom = 1;
      this.camRot = 0;
      this.hoverCell = null;
      this.hoverItemUid = null;
      this.updatePlannerCamera();
      this.rebuildGrid();
    }
    this.applyModeVisuals();
    this.sync(true);
    this.postfx.reset();
  }

  setInputEnabled(enabled: boolean): void {
    this.inputEnabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.exitLock();
    }
  }

  private applyModeVisuals(): void {
    const planning = this.mode === 'planner';
    const title = this.mode === 'title';
    if (this.shopLamp) {
      // The planner hides the ceiling, so soften the indoor lamp to avoid a hot spot on the floor.
      this.shopLamp.intensity = planning ? 5 : title ? 11 : 16;
      this.backGlow.intensity = planning ? 0.6 : 1.4;
      this.bounceLight.intensity = planning ? 0.5 : title ? 0.9 : 1.1;
      this.keyLight.intensity = planning ? 1.9 : title ? 2.3 : 2.55;
      this.fillLight.intensity = planning ? 0.06 : 0.08;
    }
    if (this.wallsRoot) {
      // Only the planner uses a cut-away view. The title shows the complete shop with its roof.
      this.wallsRoot.scale.y = planning ? 0.34 : 1;
    }
    // The awning belongs to the cut-away facade, so it compresses with the walls.
    if (this.awningGroup) {
      this.awningGroup.scale.y = planning ? 0.34 : 1;
    }
    // The hanging sign and ceiling are only shown in the walk-around view.
    if (this.signPivot) this.signPivot.visible = this.mode === 'play';
    if (this.ceilingGroup) this.ceilingGroup.visible = this.mode === 'play';
    // The roof covers the shop in play and on the title screen, and hides in the planner cut-away.
    if (this.roofGroup) this.roofGroup.visible = this.mode !== 'planner';
    if (this.gridGroup) this.gridGroup.visible = planning;
    if (this.expansionMesh) {
      this.expansionMesh.visible = planning && this.planner.room === 'shop' && !this.core.state.upgrades.shopExpansion;
    }
    if (title) {
      this.exteriorGroup.visible = true;
    } else {
      this.exteriorGroup.visible = true;
    }
    if (planning) {
      if (this.planner.moveUid) {
        const mv = this.itemVisuals.get(this.planner.moveUid);
        if (mv) mv.group.visible = false;
      }
    } else {
      for (const v of this.itemVisuals.values()) v.group.visible = true;
    }
    if (this.ghostGroup) this.ghostGroup.visible = planning && this.ghostKey !== '' && this.hoverCell !== null;
    if (this.ghostHighlight) this.ghostHighlight.visible = planning && this.planner.activeSelection && this.hoverCell !== null && this.ghostKey !== '';
    this.canvas.style.cursor = planning ? 'default' : 'default';
  }

  resize(): void {
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 1);
    const cw = Math.max(1, Math.floor(w * dpr));
    const ch = Math.max(1, Math.floor(h * dpr));
    // Only touch the visible canvas when its real size changes. Adaptive render
    // scale adjusts the offscreen target inside PostFX and never clears the canvas.
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
    }
    this.postfx.setSize(w, h, dpr, this.renderScale);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.updatePlannerCamera();
    this.postfx.reset();
  }

  /** Resize only the offscreen render targets after an adaptive quality change. */
  private refreshRenderScale(): void {
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 1);
    this.postfx.setSize(w, h, dpr, this.renderScale);
  }

  private updatePlannerCamera(): void {
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const aspect = w / h;
    const viewH = 11;
    this.plannerCam.left = (-viewH * aspect) / 2;
    this.plannerCam.right = (viewH * aspect) / 2;
    this.plannerCam.top = viewH / 2;
    this.plannerCam.bottom = -viewH / 2;
    this.plannerCam.zoom = this.camZoom;
    this.plannerCam.position.set(this.camCenter.x, 22, this.camCenter.z);
    this.plannerCam.up.set(Math.sin(this.camRot), 0, -Math.cos(this.camRot));
    this.plannerCam.lookAt(this.camCenter.x, 0, this.camCenter.z);
    this.plannerCam.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------
  // Static exterior
  // ------------------------------------------------------------------

  private addContactShadow(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    sx: number,
    sz: number,
  ): THREE.Mesh {
    const m = new THREE.Mesh(this.contactGeo, contactShadowMaterial());
    m.rotation.x = -Math.PI / 2;
    m.scale.set(sx, sz, 1);
    m.position.set(x, y, z);
    m.renderOrder = 2;
    m.userData.noShadow = true;
    parent.add(m);
    return m;
  }

  /**
   * The player's compact blue five-door hatchback, parked on the street.
   * It reads as a rally-bred hot hatch (bonnet scoop, roof spoiler, gold wheels) with no badges.
   */
  private buildHatchback(x: number, z: number, facing: number): THREE.Group {
    const c = new THREE.Group();
    c.position.set(x, -0.032, z);
    c.rotation.y = facing;

    const body = '#2f5fa8';
    const bodyMat = pbrMaterial(body, {
      surface: 'paint',
      roughness: 0.2,
      metalness: 0.42,
      clearcoat: 1,
      clearcoatRoughness: 0.09,
      envMapIntensity: 1.32,
      side: THREE.DoubleSide,
    });
    const darkMat = pbrMaterial('#15191c', { surface: 'ceramic', roughness: 0.86 });
    const trimMat = pbrMaterial('#1e2327', { surface: 'ceramic', roughness: 0.58 });
    const rubberMat = pbrMaterial('#131619', { surface: 'ceramic', roughness: 0.95 });
    const sidewallMat = pbrMaterial('#1b1f23', { surface: 'ceramic', roughness: 0.9 });
    const goldMat = pbrMaterial('#c69d4c', {
      surface: 'metal',
      roughness: 0.24,
      metalness: 0.92,
      envMapIntensity: 1.35,
    });
    const goldTrimMat = pbrMaterial('#e0bd72', {
      surface: 'metal',
      roughness: 0.18,
      metalness: 0.95,
      envMapIntensity: 1.5,
    });
    const chromeMat = pbrMaterial('#d7d4cb', {
      surface: 'metal',
      roughness: 0.14,
      metalness: 0.96,
      envMapIntensity: 1.6,
    });
    const glassMat = pbrMaterial('#0f2027', {
      surface: 'ceramic',
      roughness: 0.04,
      metalness: 0.38,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.8,
      side: THREE.DoubleSide,
    });
    const lensMat = pbrMaterial('#a7bbc2', {
      surface: 'ceramic',
      roughness: 0.05,
      metalness: 0.28,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.65,
      emissive: 0xd8e6ea,
      emissiveIntensity: 0.1,
    });
    const ledMat = pbrMaterial('#fff3d8', {
      surface: 'ceramic',
      roughness: 0.1,
      emissive: 0xffeacc,
      emissiveIntensity: 0.75,
    });
    const redMat = pbrMaterial('#b23028', {
      surface: 'ceramic',
      roughness: 0.16,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.4,
      emissive: 0x7a1812,
      emissiveIntensity: 0.45,
    });
    const amberMat = pbrMaterial('#d9872d', {
      surface: 'ceramic',
      roughness: 0.2,
      emissive: 0xb35f16,
      emissiveIntensity: 0.35,
    });
    const plateMat = pbrMaterial('#efe8d6', { surface: 'paint', roughness: 0.45 });

    const addGeo = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      px = 0,
      py = 0,
      pz = 0,
      rx = 0,
      ry = 0,
      rz = 0,
    ): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      m.rotation.set(rx, ry, rz);
      c.add(m);
      return m;
    };
    const quad = (pts: [number, number, number][], mat: THREE.Material): THREE.Mesh => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.computeVertexNormals();
      return addGeo(g, mat);
    };

    // ---------------------------------------------------------------
    // Sculpted lower body: loft of rounded sections from nose to tail.
    // ---------------------------------------------------------------
    const bodyRing = (yBot: number, yTop: number, w: number, n = 9): [number, number][] => {
      const N = 28;
      const yc = (yBot + yTop) / 2;
      const hh = (yTop - yBot) / 2;
      const out: [number, number][] = [];
      for (let k = 0; k < N; k++) {
        const a = (k / N) * Math.PI * 2;
        const sy = Math.sin(a);
        const cz = Math.cos(a);
        const y = yc + hh * Math.sign(sy) * Math.pow(Math.abs(sy), 2 / n);
        const z = w * Math.sign(cz) * Math.pow(Math.abs(cz), 2 / n);
        out.push([y, z]);
      }
      return out;
    };
    const loft = (stations: { x: number; ring: [number, number][] }[]): THREE.BufferGeometry => {
      const M = stations[0]!.ring.length;
      const pos: number[] = [];
      for (const st of stations) for (const [ry, rz] of st.ring) pos.push(st.x, ry, rz);
      const idx: number[] = [];
      for (let i = 0; i < stations.length - 1; i++) {
        for (let k = 0; k < M; k++) {
          const a = i * M + k;
          const b = i * M + ((k + 1) % M);
          const d = (i + 1) * M + k;
          const e = (i + 1) * M + ((k + 1) % M);
          idx.push(a, d, b, b, d, e);
        }
      }
      const cap = (ri: number, front: boolean) => {
        const st = stations[ri]!;
        const cy = st.ring.reduce((s, r) => s + r[0], 0) / M;
        const cz = st.ring.reduce((s, r) => s + r[1], 0) / M;
        const ci = pos.length / 3;
        pos.push(st.x, cy, cz);
        for (let k = 0; k < M; k++) {
          const p0 = ri * M + k;
          const p1 = ri * M + ((k + 1) % M);
          if (front) idx.push(ci, p1, p0);
          else idx.push(ci, p0, p1);
        }
      };
      cap(0, false);
      cap(stations.length - 1, true);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      return geo;
    };

    const bodyStations: [number, number, number, number][] = [
      [-2.16, 0.42, 0.64, 0.46],
      [-2.13, 0.31, 0.78, 0.67],
      [-2.07, 0.23, 0.87, 0.78],
      [-1.78, 0.19, 0.9, 0.84],
      [-1.33, 0.18, 0.92, 0.86],
      [-0.95, 0.18, 0.92, 0.825],
      [-0.1, 0.18, 0.92, 0.82],
      [0.8, 0.18, 0.92, 0.82],
      [1.18, 0.19, 0.9, 0.86],
      [1.5, 0.2, 0.88, 0.855],
      [1.78, 0.22, 0.85, 0.82],
      [2.0, 0.25, 0.8, 0.77],
      [2.1, 0.29, 0.74, 0.72],
      [2.16, 0.37, 0.64, 0.48],
    ];
    addGeo(
      loft(bodyStations.map(([sx, yb, yt, w]) => ({ x: sx, ring: bodyRing(yb, yt, w) }))),
      bodyMat,
    );

    // ---------------------------------------------------------------
    // Greenhouse: side profile with rounded bevel and tumblehome.
    // ---------------------------------------------------------------
    const cabinShape = new THREE.Shape();
    cabinShape.moveTo(-1.8, 0.82);
    cabinShape.lineTo(-1.75, 1.03);
    cabinShape.quadraticCurveTo(-1.6, 1.2, -1.4, 1.355);
    cabinShape.quadraticCurveTo(-1.32, 1.445, -1.13, 1.46);
    cabinShape.lineTo(-0.48, 1.47);
    cabinShape.quadraticCurveTo(0.04, 1.47, 0.25, 1.43);
    cabinShape.quadraticCurveTo(0.34, 1.4, 0.46, 1.29);
    cabinShape.lineTo(0.95, 0.96);
    cabinShape.quadraticCurveTo(1.03, 0.89, 1.0, 0.85);
    cabinShape.lineTo(0.9, 0.82);
    cabinShape.closePath();
    const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
      depth: 1.36,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.055,
      bevelSegments: 4,
      curveSegments: 8,
    });
    cabinGeo.translate(0, 0, -0.68);
    const cabinBase = 0.83;
    const cabinTop = 1.47;
    const cabinTumble = 0.27;
    const cabinHalfBase = 0.735;
    const cPos = cabinGeo.getAttribute('position');
    for (let i = 0; i < cPos.count; i++) {
      const py = cPos.getY(i);
      const t = Math.min(1, Math.max(0, (py - cabinBase) / (cabinTop - cabinBase)));
      cPos.setZ(i, cPos.getZ(i) * (1 - cabinTumble * t));
    }
    cPos.needsUpdate = true;
    cabinGeo.computeVertexNormals();
    addGeo(cabinGeo, bodyMat);

    const cabinHalf = (py: number): number => {
      const t = Math.min(1, Math.max(0, (py - cabinBase) / (cabinTop - cabinBase)));
      return cabinHalfBase * (1 - cabinTumble * t);
    };
    const cabinPatch = (pts: [number, number][], side: number, mat: THREE.Material, offset = 0.011) => {
      const shape = new THREE.Shape();
      pts.forEach(([px, py], i) => {
        if (i === 0) shape.moveTo(px, py);
        else shape.lineTo(px, py);
      });
      shape.closePath();
      const geo = new THREE.ShapeGeometry(shape);
      const pa = geo.getAttribute('position');
      for (let i = 0; i < pa.count; i++) {
        const py = pa.getY(i);
        pa.setZ(i, side * (cabinHalf(py) + offset));
      }
      pa.needsUpdate = true;
      geo.computeVertexNormals();
      c.add(new THREE.Mesh(geo, mat));
    };

    // Side glass panels that follow the tumblehome of the cabin.
    const frontGlass: [number, number][] = [
      [0.8, 0.95],
      [0.46, 1.25],
      [0.12, 1.375],
      [-0.08, 1.4],
      [-0.08, 0.95],
    ];
    const rearGlass: [number, number][] = [
      [-0.2, 0.95],
      [-0.2, 1.405],
      [-0.65, 1.42],
      [-0.99, 1.39],
      [-1.2, 1.06],
      [-1.1, 0.95],
    ];
    for (const side of [-1, 1]) {
      cabinPatch(frontGlass, side, glassMat);
      cabinPatch(rearGlass, side, glassMat);
      // Gloss black B-pillar trim.
      cabinPatch(
        [
          [-0.08, 0.95],
          [-0.08, 1.4],
          [-0.2, 1.405],
          [-0.2, 0.95],
        ],
        side,
        trimMat,
        0.014,
      );
      // Rubber beltline strip under the windows.
      const belt: [number, number, number][] = [];
      for (let k = 0; k <= 12; k++) {
        const bx = 0.82 - (1.94 * k) / 12;
        const by = 0.945;
        belt.push([bx, by, side * (cabinHalf(by) + 0.013)]);
      }
      tube(c, belt, 0.011, trimMat, {}, 18, 5);
      // Door handles.
      for (const hx of [-0.06, -0.82]) {
        rbox(c, 0.17, 0.034, 0.024, 0.012, bodyMat, hx, 0.84, side * 0.829, {});
      }
      // Door mirror: stalk, painted cap and glass.
      rbox(c, 0.07, 0.05, 0.12, 0.02, trimMat, 0.82, 0.92, side * 0.83, {});
      rbox(c, 0.18, 0.1, 0.14, 0.045, bodyMat, 0.77, 0.99, side * 0.9, {});
      rbox(c, 0.022, 0.07, 0.1, 0.015, lensMat, 0.677, 0.995, side * 0.915, {});
      rbox(c, 0.035, 0.018, 0.05, 0.008, amberMat, 0.85, 0.995, side * 0.93, {});
      // Side skirt and a subtle lower door crease.
      rbox(c, 2.04, 0.075, 0.05, 0.02, trimMat, -0.06, 0.205, side * 0.81, {});
      rbox(c, 3.0, 0.018, 0.018, 0.008, bodyMat, -0.05, 0.7, side * 0.832, {});
      // Roof rail.
      rbox(c, 0.92, 0.032, 0.04, 0.012, trimMat, -0.58, 1.437, side * 0.44, {});
    }

    // Windscreen and rear hatch glass.
    quad(
      [
        [0.9, 0.975, -0.6],
        [0.34, 1.385, -0.47],
        [0.34, 1.385, 0.47],
        [0.9, 0.975, 0.6],
      ],
      glassMat,
    );
    quad(
      [
        [-1.5, 1.385, -0.46],
        [-1.86, 0.99, -0.58],
        [-1.86, 0.99, 0.58],
        [-1.5, 1.385, 0.46],
      ],
      glassMat,
    );
    // Windscreen wipers.
    tube(
      c,
      [
        [0.885, 0.99, -0.44],
        [0.66, 1.16, -0.02],
        [0.4, 1.33, 0.32],
      ],
      0.012,
      trimMat,
      {},
      12,
      5,
    );
    tube(
      c,
      [
        [0.885, 0.99, 0.4],
        [0.66, 1.16, 0.74],
      ],
      0.012,
      trimMat,
      {},
      10,
      5,
    );
    // Rear wiper.
    tube(
      c,
      [
        [-1.88, 1.02, -0.04],
        [-1.755, 1.17, 0.14],
        [-1.615, 1.295, 0.34],
      ],
      0.011,
      trimMat,
      {},
      10,
      5,
    );

    // ---------------------------------------------------------------
    // Wheels: rounded tyres, gold ten-spoke rims, discs and calipers.
    // ---------------------------------------------------------------
    const wheelX = [-1.33, 1.33] as const;
    const wheelY = 0.34;
    for (const wx of wheelX) {
      for (const side of [-1, 1]) {
        // Dark wheel well and painted arch flare.
        const arch = addGeo(
          new THREE.CircleGeometry(0.425, 28),
          darkMat,
          wx,
          wheelY,
          side * 0.866,
          0,
          side === 1 ? 0 : Math.PI,
          0,
        );
        arch.renderOrder = 0;
        torus(c, 0.415, 0.042, bodyMat, wx, wheelY, side * 0.869, {}, 8, 24, Math.PI);
        // Wheel assembly.
        const wz = side * 0.8;
        torus(c, 0.245, 0.095, rubberMat, wx, wheelY, wz, {}, 10, 28);
        torus(c, 0.303, 0.014, sidewallMat, wx, wheelY, side * 0.887, {}, 6, 28);
        kcyl(c, 0.232, 0.238, 0.17, goldMat, wx, wheelY, side * 0.8, 24, { rx: Math.PI / 2 });
        torus(c, 0.225, 0.02, goldTrimMat, wx, wheelY, side * 0.887, {}, 7, 28);
        kcyl(c, 0.158, 0.158, 0.014, chromeMat, wx, wheelY, side * 0.862, 22, {
          rx: Math.PI / 2,
          surface: 'metal',
          mat: { roughness: 0.4, metalness: 0.8 },
        });
        rbox(c, 0.07, 0.14, 0.03, 0.012, redMat, wx + 0.1, wheelY + 0.04, side * 0.87, { rz: -0.5 });
        kcyl(c, 0.186, 0.186, 0.045, darkMat, wx, wheelY, side * 0.874, 22, { rx: Math.PI / 2 });
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          rbox(
            c,
            0.037,
            0.16,
            0.026,
            0.011,
            goldMat,
            wx + Math.sin(a) * 0.126,
            wheelY + Math.cos(a) * 0.126,
            side * 0.893,
            { rz: -a },
          );
        }
        kcyl(c, 0.06, 0.06, 0.05, goldMat, wx, wheelY, side * 0.888, 18, { rx: Math.PI / 2 });
        kcyl(c, 0.029, 0.029, 0.064, chromeMat, wx, wheelY, side * 0.891, 14, { rx: Math.PI / 2 });
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2 + 0.3;
          kcyl(
            c,
            0.012,
            0.012,
            0.02,
            goldTrimMat,
            wx + Math.sin(a) * 0.078,
            wheelY + Math.cos(a) * 0.078,
            side * 0.898,
            8,
            { rx: Math.PI / 2 },
          );
        }
      }
    }

    // ---------------------------------------------------------------
    // Front end: bonnet scoop, swept lamps, grille, intakes and splitter.
    // ---------------------------------------------------------------
    const scoop = new THREE.Shape();
    scoop.moveTo(1.6, 0.83);
    scoop.lineTo(1.6, 0.91);
    scoop.quadraticCurveTo(1.56, 0.955, 1.46, 0.965);
    scoop.lineTo(1.12, 0.95);
    scoop.lineTo(1.02, 0.88);
    scoop.closePath();
    const scoopGeo = new THREE.ExtrudeGeometry(scoop, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.028,
      bevelSegments: 3,
      curveSegments: 4,
    });
    scoopGeo.translate(0, 0, -0.17);
    addGeo(scoopGeo, bodyMat);
    rbox(c, 0.03, 0.046, 0.3, 0.012, darkMat, 1.624, 0.868, 0, {});
    rbox(c, 0.024, 0.014, 0.26, 0.006, trimMat, 1.634, 0.848, 0, {});
    for (const side of [-1, 1]) {
      // Bonnet vents near the windscreen.
      rbox(c, 0.085, 0.016, 0.13, 0.007, darkMat, 0.99, 0.922, side * 0.47, {});
      // Headlamp: dark housing, smoked lens, projector, DRL strip and amber corner.
      rbox(c, 0.13, 0.15, 0.35, 0.06, trimMat, 2.04, 0.705, side * 0.53, { ry: -side * 0.38 });
      rbox(c, 0.075, 0.122, 0.305, 0.055, lensMat, 2.072, 0.705, side * 0.54, { ry: -side * 0.38 });
      const proj = addGeo(new THREE.SphereGeometry(1, 14, 10), ledMat, 2.108, 0.702, side * 0.48);
      proj.scale.set(0.034, 0.06, 0.066);
      rbox(c, 0.022, 0.018, 0.16, 0.007, ledMat, 2.098, 0.755, side * 0.56, { ry: -side * 0.38 });
      rbox(c, 0.065, 0.058, 0.1, 0.022, amberMat, 2.06, 0.655, side * 0.705, { ry: -side * 0.3 });
      // Fog lamp set into the bumper corner.
      kcyl(c, 0.07, 0.07, 0.07, trimMat, 2.125, 0.385, side * 0.5, 14, { rz: Math.PI / 2 });
      kcyl(c, 0.048, 0.048, 0.025, lensMat, 2.163, 0.385, side * 0.5, 12, { rz: Math.PI / 2 });
      // Front bumper corner vent.
      rbox(c, 0.05, 0.16, 0.1, 0.025, darkMat, 2.055, 0.41, side * 0.73, { ry: side * 0.32 });
    }
    // Front grille with dark mesh slats and a chrome brow.
    rbox(c, 0.06, 0.125, 0.52, 0.025, darkMat, 2.145, 0.62, 0, {});
    for (let i = 0; i < 3; i++) {
      rbox(c, 0.024, 0.012, 0.45, 0.005, trimMat, 2.18, 0.588 + i * 0.032, 0, {});
    }
    rbox(c, 0.03, 0.026, 0.56, 0.01, chromeMat, 2.15, 0.692, 0, {});
    rbox(c, 0.018, 0.032, 0.1, 0.007, chromeMat, 2.175, 0.62, 0, {});
    // Lower intake, front splitter and number plate.
    rbox(c, 0.05, 0.125, 0.9, 0.03, darkMat, 2.145, 0.385, 0, {});
    rbox(c, 0.024, 0.016, 0.78, 0.007, trimMat, 2.175, 0.425, 0, {});
    rbox(c, 0.32, 0.035, 1.45, 0.015, trimMat, 1.99, 0.225, 0, {});
    rbox(c, 0.03, 0.028, 1.25, 0.01, bodyMat, 2.04, 0.275, 0, {});
    rbox(c, 0.025, 0.125, 0.34, 0.01, trimMat, 2.155, 0.52, 0, {});
    rbox(c, 0.018, 0.105, 0.3, 0.008, plateMat, 2.172, 0.52, 0, {});

    // ---------------------------------------------------------------
    // Rear end: hatch spoiler, lamps, diffuser, exhaust and plate.
    // ---------------------------------------------------------------
    // Integrated roof spoiler with end plates and high mounted stop lamp.
    const spoilerShape = new THREE.Shape();
    spoilerShape.moveTo(-1.68, 1.375);
    spoilerShape.lineTo(-1.66, 1.4);
    spoilerShape.lineTo(-1.32, 1.452);
    spoilerShape.lineTo(-1.26, 1.442);
    spoilerShape.lineTo(-1.33, 1.39);
    spoilerShape.closePath();
    const spoilerGeo = new THREE.ExtrudeGeometry(spoilerShape, {
      depth: 1.08,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 3,
      curveSegments: 4,
    });
    spoilerGeo.translate(0, 0, -0.54);
    addGeo(spoilerGeo, bodyMat);
    rbox(c, 0.14, 0.06, 0.045, 0.02, trimMat, -1.47, 1.405, -0.555, { rz: 0.25 });
    rbox(c, 0.14, 0.06, 0.045, 0.02, trimMat, -1.47, 1.405, 0.555, { rz: 0.25 });
    rbox(c, 0.035, 0.022, 0.24, 0.008, redMat, -1.675, 1.395, 0, {});
    // Tail lamps wrap around the rear corners.
    for (const side of [-1, 1]) {
      rbox(c, 0.09, 0.17, 0.31, 0.05, trimMat, -2.115, 0.745, side * 0.42, { ry: side * 0.32 });
      rbox(c, 0.06, 0.13, 0.25, 0.038, redMat, -2.145, 0.75, side * 0.42, { ry: side * 0.32 });
      rbox(c, 0.065, 0.05, 0.1, 0.018, lensMat, -2.158, 0.742, side * 0.32, { ry: side * 0.32 });
      rbox(c, 0.14, 0.14, 0.19, 0.045, redMat, -2.045, 0.75, side * 0.635, { ry: side * 0.35 });
    }
    // Rear diffuser and fins.
    rbox(c, 0.18, 0.125, 1.32, 0.04, trimMat, -2.075, 0.31, 0, {});
    for (const fz of [-0.34, 0, 0.34]) {
      rbox(c, 0.16, 0.09, 0.045, 0.012, darkMat, -2.13, 0.3, fz, {});
    }
    // Exhaust tip.
    kcyl(c, 0.06, 0.055, 0.18, chromeMat, -2.07, 0.305, -0.48, 16, { rz: Math.PI / 2 });
    kcyl(c, 0.045, 0.045, 0.02, darkMat, -2.17, 0.305, -0.48, 14, { rz: Math.PI / 2 });
    // Rear number plate and hatch handle.
    rbox(c, 0.025, 0.125, 0.34, 0.01, trimMat, -2.155, 0.54, 0, {});
    rbox(c, 0.018, 0.105, 0.3, 0.008, plateMat, -2.172, 0.54, 0, {});
    rbox(c, 0.04, 0.035, 0.34, 0.015, trimMat, -1.805, 0.925, 0, {});
    // Fuel flap on the right rear quarter.
    kcyl(c, 0.088, 0.088, 0.016, bodyMat, -1.62, 0.66, 0.829, 18, { rx: Math.PI / 2 });

    markShadows(c);
    // Merge the many small parts into a few material batches, but keep them out of
    // the exterior bake so the car stays a raycastable, addressable object.
    bakeStatic(c, 0);
    c.traverse((o) => {
      if (o instanceof THREE.Mesh) o.userData.keepSeparate = true;
    });
    c.userData.hit = { type: 'car' } as WorldHit;
    this.addContactShadow(c, 0, 0.04, 0, 2.05, 0.95);
    return c;
  }

  private buildExterior(): void {
    const g = this.exteriorGroup;
    this.outdoorBoxes = [];
    this.outdoorCircles = [];
    const solidBox = (x0: number, x1: number, z0: number, z1: number) => this.outdoorBoxes.push({ x0, x1, z0, z1 });
    const solidCircle = (x: number, z: number, r: number) => this.outdoorCircles.push({ x, z, r });
    const OAKC = 0xb9824f;
    const WOODP: Place = { surface: 'wood' };
    const PAINP: Place = { surface: 'paint' };
    const METP: Place = { surface: 'metal' };
    const FABP: Place = { surface: 'fabric' };
    const CERAP: Place = { surface: 'ceramic' };
    const FOLP: Place = { surface: 'foliage' };
    const CONCP: Place = { surface: 'concrete' };
    const IRONC = '#3c464b';
    // Distant scenery that never needs to render into the sun shadow map.
    const far = new THREE.Group();

    // --- Ground, sidewalk, curb and street ---
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(320, 320), grassGroundMaterial(102));
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, -0.04, 0);
    grass.receiveShadow = true;
    g.add(grass);

    const sidewalk = new THREE.Mesh(new THREE.PlaneGeometry(140, 2.2), sidewalkMaterial(40));
    sidewalk.rotation.x = -Math.PI / 2;
    sidewalk.position.set(0, -0.02, 4.0);
    sidewalk.receiveShadow = true;
    g.add(sidewalk);
    // Curb edges frame the pavement.
    rbox(g, 140, 0.1, 0.14, 0.035, '#c9bda8', 0, 0.0, 2.92, CONCP);
    rbox(g, 140, 0.11, 0.16, 0.035, '#bfb29c', 0, 0.0, 5.11, CONCP);

    const street = new THREE.Mesh(new THREE.PlaneGeometry(146, 4.8), asphaltMaterial(27, 1.2));
    street.rotation.x = -Math.PI / 2;
    street.position.set(0, -0.032, 7.52);
    street.receiveShadow = true;
    g.add(street);

    const dashMat = pbrMaterial('#ece1c9', {
      surface: 'paint',
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      envMapIntensity: 0.65,
    });
    for (let i = -27; i <= 27; i++) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.14), dashMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(i * 2.65, -0.012, 7.52);
      dash.receiveShadow = true;
      g.add(dash);
    }
    // Crosswalks keep the long street from reading as an empty strip.
    for (const cx of [11.6, -23.2, 38.4]) {
      for (let i = 0; i < 6; i++) {
        const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 3.6), dashMat);
        stripe.rotation.x = -Math.PI / 2;
        stripe.position.set(cx + i * 0.72, -0.011, 7.5);
        stripe.receiveShadow = true;
        g.add(stripe);
      }
    }

    // --- Stepping-stone path from the door to the pavement ---
    const pathStones: [number, number, number][] = [
      [-0.5, 3.38, 0.0],
      [-0.44, 3.76, 0.08],
      [-0.56, 4.14, -0.06],
      [-0.48, 4.52, 0.05],
      [-0.54, 4.9, -0.04],
    ];
    pathStones.forEach(([px, pz, ry], i) => {
      rbox(g, 0.98 - (i % 2) * 0.08, 0.055, 0.34, 0.12, i % 2 ? '#cfc3ad' : '#c7baa2', px, 0.006, pz, { ...CONCP, ry });
      rbox(g, 0.86 - (i % 2) * 0.08, 0.012, 0.27, 0.1, '#d9cdb7', px, 0.038, pz, { ...CONCP, ry });
    });

    // --- Flower beds along the shopfront ---
    const addBloom = (x: number, y: number, z: number, color: string, sc: number, parent: THREE.Object3D = g) => {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        const pet = sph(parent, 1, color, x + Math.cos(a) * 0.055 * sc, y, z + Math.sin(a) * 0.055 * sc, 8, 5, FOLP);
        pet.scale.set(0.042 * sc, 0.02 * sc, 0.07 * sc);
        pet.rotation.y = Math.PI / 2 - a;
      }
      const centre = sph(parent, 0.035 * sc, '#e8b84a', x, y + 0.014, z, 8, 5, FOLP);
      centre.scale.y = 0.7;
    };
    const flowerBed = (x0: number, x1: number, z: number, depth: number, seed: number, shrubEnds: ('l' | 'r')[] = ['l', 'r']) => {
      const w = x1 - x0;
      const cx = (x0 + x1) / 2;
      rbox(g, w, 0.1, depth, 0.045, '#59422f', cx, 0.0, z, { surface: 'ground' });
      rbox(g, w + 0.08, 0.13, 0.1, 0.04, '#c9bda7', cx, 0.03, z - depth / 2, CONCP);
      rbox(g, w + 0.08, 0.13, 0.1, 0.04, '#c9bda7', cx, 0.03, z + depth / 2, CONCP);
      for (const ex of [x0 - 0.02, x1 + 0.02]) rbox(g, 0.1, 0.13, depth + 0.08, 0.04, '#c9bda7', ex, 0.03, z, CONCP);
      const count = Math.max(5, Math.floor(w / 0.16));
      const colors = ['#d98a86', '#e8c14c', '#f5efe0', '#b58bd1', '#e19555', '#f2b7b2'];
      for (let i = 0; i < count; i++) {
        const fx = x0 + 0.12 + (i / (count - 1)) * (w - 0.24) + Math.sin(i * 4.7 + seed) * 0.035;
        const fz = z + Math.sin(i * 9.3 + seed * 2.1) * depth * 0.26;
        const h = 0.18 + (0.5 + 0.5 * Math.sin(i * 3.3 + seed)) * 0.18;
        kcyl(g, 0.009, 0.012, h, '#5f8a58', fx, h / 2, fz, 6, FOLP);
        leaf(g, 0.2, 0.1, i % 2 ? '#6d9b5f' : '#557f4f', fx, 0.08, fz, i * 1.7, 0.85, 0.2, FOLP);
        if (i % 3 === 0) leaf(g, 0.17, 0.08, '#7ba66b', fx, 0.11, fz, i * 2.3, 1.0, 0.1, FOLP);
        addBloom(fx, h + 0.02, fz, colors[(i + seed) % colors.length]!, 0.8 + (i % 3) * 0.18);
      }
      // Low clipped shrubs at the chosen ends (skip ends occupied by the topiary pots).
      const shrubXs: number[] = [];
      if (shrubEnds.includes('l')) shrubXs.push(x0 - 0.06);
      if (shrubEnds.includes('r')) shrubXs.push(x1 + 0.06);
      for (const sx of shrubXs) {
        const bush = sph(g, 0.27, '#5f8a58', sx, 0.24, z, 12, 8, FOLP);
        bush.scale.set(1.05, 0.85, 0.92);
        for (let j = 0; j < 5; j++) {
          const a = j * 1.3;
          leaf(g, 0.22, 0.12, j % 2 ? '#739c64' : '#4f7b4a', sx + Math.cos(a) * 0.16, 0.2, z + Math.sin(a) * 0.14, -a, 0.7, 0.2, FOLP);
        }
      }
    };
    flowerBed(-3.8, -1.28, 3.5, 0.36, 2, ['l']);
    flowerBed(0.28, 3.4, 3.5, 0.36, 5, ['r']);
    solidBox(-3.86, -1.22, 3.16, 3.64);
    solidBox(0.22, 3.86, 3.16, 3.64);

    // Potted topiaries flank the entrance.
    for (const [tx, sc] of [
      [-1.3, 0.92],
      [0.3, 0.92],
    ] as [number, number][]) {
      const top = new THREE.Group();
      top.position.set(tx, 0, 3.36);
      top.scale.setScalar(sc);
      lathe(top, [[0.001, 0], [0.15, 0], [0.19, 0.03], [0.23, 0.34], [0.22, 0.44], [0.25, 0.46], [0.25, 0.52], [0.21, 0.52], [0.001, 0.48]], '#b9613e', 0, 0, 0, 22, { surface: 'ceramic' });
      kcyl(top, 0.04, 0.055, 0.82, '#6b5335', 0, 0.86, 0, 10, WOODP);
      for (const [bx, by, bz, br] of [
        [0, 1.45, 0, 0.32],
        [-0.17, 1.28, 0.05, 0.24],
        [0.17, 1.3, -0.04, 0.25],
        [0.02, 1.68, 0.02, 0.22],
        [-0.08, 1.2, -0.17, 0.2],
        [0.1, 1.22, 0.17, 0.2],
      ] as [number, number, number, number][]) {
        sph(top, br, '#5f8a58', bx, by, bz, 10, 8, FOLP);
        for (let j = 0; j < 2; j++) {
          const a = j * 3.1 + bx * 9;
          leaf(top, 0.27, 0.14, j % 2 ? '#739c64' : '#4f7b4a', bx + Math.cos(a) * br * 0.7, by + 0.02, bz + Math.sin(a) * br * 0.7, -a, 0.8, 0.25, FOLP);
        }
      }
      g.add(top);
      solidCircle(tx, 3.36, 0.22 * sc);
      this.addContactShadow(g, tx, 0.02, 3.36, 0.34 * sc, 0.32 * sc);
    }

    // --- A-frame chalkboard sign on the pavement near the entrance ---
    {
      const sg = new THREE.Group();
      sg.position.set(0.98, 0, 3.86);
      sg.rotation.y = -0.14;
      for (const side of [-1, 1]) {
        const board = new THREE.Group();
        board.position.set(0, 0.5, side * 0.069);
        board.rotation.x = -side * 0.16;
        rbox(board, 0.62, 0.86, 0.045, 0.018, OAKC, 0, 0, 0, WOODP);
        rbox(board, 0.52, 0.74, 0.022, 0.012, '#dfcba3', 0, 0.0, side * 0.028, PAINP);
        const boardTex = textTexture('FRESH\nTEA\nDAILY', { w: 320, h: 480, bg: '#223f3b', fg: '#f2dfb6', size: 64 });
        const face = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.68), paperMaterial(boardTex));
        face.position.set(0, 0, side * 0.042);
        if (side < 0) face.rotation.y = Math.PI;
        face.userData.noShadow = true;
        board.add(face);
        rbox(board, 0.66, 0.055, 0.07, 0.018, OAKC, 0, 0.46, 0, WOODP);
        sg.add(board);
      }
      rbox(sg, 0.68, 0.05, 0.05, 0.018, '#6b432b', 0, 0.94, 0, WOODP);
      g.add(sg);
      solidCircle(0.98, 3.86, 0.38);
      this.addContactShadow(g, 0.98, 0.012, 3.86, 0.36, 0.3);
    }

    // --- Trees: curved trunks, layered crowns and individual leaves ---
    const tree = (x: number, z: number, sc: number, blossom: boolean, seed: number, distant = false, target: THREE.Group = g) => {
      const t = new THREE.Group();
      t.position.set(x, 0, z);
      t.scale.setScalar(sc);
      // Curved trunk and spreading branches.
      tube(t, [[0, 0, 0], [0.06, 0.5, 0.02], [-0.04, 1.1, -0.03], [0.02, 1.75, 0.03], [0, 2.25, 0]], 0.13, '#7b5a3c', WOODP, distant ? 10 : 16, distant ? 6 : 8);
      if (!distant) {
        tube(t, [[0.0, 1.55, 0], [0.42, 1.95, 0.22], [0.85, 2.2, 0.3]], 0.06, '#7b5a3c', WOODP, 10, 6);
        tube(t, [[0.0, 1.65, 0], [-0.45, 2.02, -0.18], [-0.9, 2.25, -0.32]], 0.06, '#7b5a3c', WOODP, 10, 6);
        tube(t, [[0.0, 1.8, 0], [0.12, 2.25, -0.5], [0.22, 2.55, -0.85]], 0.05, '#7b5a3c', WOODP, 10, 6);
      } else {
        tube(t, [[0.0, 1.6, 0], [0.4, 2.0, 0.2], [0.75, 2.25, 0.28]], 0.06, '#7b5a3c', WOODP, 8, 5);
      }
      kcyl(t, 0.06, 0.11, 0.28, '#8e6b47', 0, 0.11, 0, 8, WOODP);
      const greens = blossom ? ['#e7a6ae', '#f0bcc1', '#d98a98', '#f3c9cd', '#e59aa4'] : ['#6c9a66', '#7ca873', '#5c8a5b', '#86ad74', '#67945f'];
      const clusters: [number, number, number, number][] = distant
        ? [
            [0, 2.95, 0, 0.84],
            [0.62, 2.6, 0.25, 0.66],
            [-0.68, 2.62, -0.2, 0.66],
            [0.15, 2.6, 0.62, 0.6],
            [0.1, 2.6, -0.66, 0.6],
            [0.12, 3.08, 0.02, 0.56],
          ]
        : [
            [0, 2.9, 0, 0.78],
            [0.62, 2.6, 0.25, 0.6],
            [-0.68, 2.62, -0.2, 0.6],
            [0.15, 2.55, 0.62, 0.56],
            [0.1, 2.55, -0.66, 0.56],
            [0.46, 3.08, -0.42, 0.48],
            [-0.5, 2.98, 0.4, 0.5],
            [0.88, 2.28, 0.28, 0.44],
            [-0.92, 2.3, -0.3, 0.44],
            [0.2, 2.96, 0.48, 0.48],
            [-0.25, 3.02, -0.4, 0.46],
            [0.4, 2.5, -0.6, 0.4],
            [-0.42, 2.54, 0.62, 0.4],
          ];
      clusters.forEach(([cx, cy, cz, cr], i) => {
        const col = greens[(i + seed) % greens.length]!;
        const blob = sph(t, cr, col, cx, cy, cz, distant ? 10 : 14, distant ? 7 : 10, FOLP);
        blob.scale.set(1.04 - (i % 3) * 0.05, 0.82 + (i % 2) * 0.08, 1.0 - (i % 2) * 0.05);
        // Leafy edges break the round silhouette.
        const nLeaves = distant ? 2 : blossom ? 4 : 7;
        for (let j = 0; j < nLeaves; j++) {
          const a = (j / nLeaves) * Math.PI * 2 + i * 0.7 + (distant ? 1.3 : 0);
          const tilt = 0.3 + (j % 4) * 0.26;
          const lc = blossom ? greens[(i + j + 1) % greens.length]! : j % 2 ? greens[(i + j) % greens.length]! : '#93b67c';
          leaf(t, 0.44 + (j % 4) * 0.055, 0.23, lc, cx + Math.cos(a) * cr * 0.76, cy + Math.sin(j * 1.7) * cr * 0.4, cz + Math.sin(a) * cr * 0.76, -a, tilt, 0, FOLP);
        }
      });
      // Little blossom highlights on near blossom trees.
      if (blossom && !distant) {
        for (let i = 0; i < 7; i++) {
          const a = i * 2.3 + seed;
          sph(t, 0.075, i % 2 ? '#f8dfe1' : '#e48593', Math.cos(a) * 0.46, 2.64 + Math.sin(i * 1.9) * 0.26, Math.sin(a) * 0.4, 8, 6, FOLP);
        }
      }
      // Flower ring around the trunk base of near trees.
      if (!distant) {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + seed;
          const fx = Math.cos(a) * 0.38;
          const fz = Math.sin(a) * 0.38;
          kcyl(t, 0.008, 0.01, 0.13, '#5f8a58', fx, 0.08, fz, 6, FOLP);
          sph(t, 0.05, i % 2 ? '#e8c14c' : '#f5efe0', fx, 0.16, fz, 8, 6, FOLP);
        }
      }
      target.add(t);
      this.addContactShadow(target, x, 0.006, z, 0.85 * sc, 0.7 * sc);
    };
    tree(-6.7, 4.86, 1.18, false, 1);
    tree(-3.35, 4.84, 1.0, true, 2);
    tree(3.0, 4.9, 1.08, false, 3);
    tree(9.85, 4.86, 1.1, false, 4);
    solidCircle(-6.7, 4.86, 0.36);
    solidCircle(-3.35, 4.84, 0.34);
    solidCircle(3.0, 4.9, 0.36);
    tree(10.35, 1.0, 1.42, true, 5);
    tree(9.2, -4.7, 1.22, false, 6);
    tree(-6.5, -3.9, 1.28, false, 7);
    tree(13.2, -2.0, 1.18, false, 8);
    tree(12.9, -1.2, 1.05, true, 9);
    // A soft tree line wraps the far garden so the horizon reads as a park, not a bare plane.
    tree(-9.6, -7.2, 1.45, false, 11, true);
    tree(-5.2, -10.0, 1.55, false, 12, true);
    tree(-0.8, -10.6, 1.4, true, 13, true);
    tree(3.8, -10.5, 1.55, false, 14, true);
    tree(8.2, -9.8, 1.45, false, 15, true);
    tree(12.2, -9.0, 1.5, false, 16, true);
    tree(15.8, -6.4, 1.4, true, 17, true);
    tree(-9.9, -1.2, 1.35, false, 18, true);
    tree(16.0, 1.4, 1.4, true, 19, true);
    // Further tree belts north, east and west give every title view depth.
    tree(-21.5, -12.0, 1.55, false, 21, true);
    tree(-16.0, -16.5, 1.6, true, 22, true);
    tree(-8.5, -19.5, 1.5, false, 23, true);
    tree(-0.5, -20.0, 1.55, false, 24, true);
    tree(7.8, -18.0, 1.6, true, 25, true);
    tree(15.5, -16.0, 1.5, false, 26, true);
    tree(22.0, -10.5, 1.55, false, 27, true);
    tree(-22.5, -5.0, 1.5, true, 28, true);
    tree(24.0, -3.0, 1.45, false, 29, true);
    tree(-19.5, 1.0, 1.4, true, 30, true);
    tree(21.0, 1.8, 1.45, false, 31, true);
    // Tree clusters at both ends of the street hide the road's vanishing point.
    tree(-63.2, 4.0, 1.75, false, 32, true, far);
    tree(-65.4, 7.4, 1.95, true, 33, true, far);
    tree(-63.8, 10.8, 1.8, false, 34, true, far);
    tree(-66.8, 12.6, 1.9, false, 44, true, far);
    tree(63.2, 4.0, 1.8, true, 35, true, far);
    tree(65.6, 7.6, 1.95, false, 36, true, far);
    tree(63.8, 10.8, 1.75, false, 37, true, far);
    tree(66.8, 12.6, 1.9, false, 46, true, far);
    // Small street trees on the far pavement in front of the townhouses.
    tree(-18.0, 10.55, 0.86, false, 38, true);
    tree(-6.9, 10.6, 0.84, true, 39, true);
    tree(1.2, 10.58, 0.86, false, 40, true);
    tree(9.6, 10.55, 0.85, false, 41, true);
    tree(18.8, 10.6, 0.86, true, 42, true);
    tree(27.6, 10.55, 0.88, false, 43, true);
    tree(-27.6, 10.55, 0.88, true, 48, true);
    tree(-37.0, 10.58, 0.9, false, 49, true);
    tree(-46.5, 10.55, 0.88, true, 50, true);
    tree(-55.5, 10.6, 0.92, false, 51, true);
    tree(36.8, 10.55, 0.9, true, 52, true);
    tree(46.4, 10.6, 0.88, false, 53, true);
    tree(55.4, 10.55, 0.92, true, 54, true);
    // Far-side street trees are solid on the pavement that walkers and the
    // player can reach.
    for (const [tx, tz] of [
      [-18.0, 10.55],
      [-6.9, 10.6],
      [1.2, 10.58],
      [9.6, 10.55],
      [18.8, 10.6],
    ] as [number, number][]) {
      solidCircle(tx, tz, 0.24);
    }
    // Trees in the back gardens between the two rows of houses.
    tree(-38.0, 19.5, 1.55, false, 55, true, far);
    tree(-22.0, 19.8, 1.65, true, 56, true, far);
    tree(-6.0, 19.4, 1.5, false, 57, true, far);
    tree(10.0, 19.7, 1.6, true, 58, true, far);
    tree(26.0, 19.4, 1.55, false, 59, true, far);
    tree(42.0, 19.8, 1.65, true, 60, true, far);

    // --- Street lamps with warm lanterns and café festoon lights ---
    const lamp = (x: number, z: number) => {
      const l = new THREE.Group();
      l.position.set(x, 0, z);
      lathe(l, [[0.001, 0], [0.2, 0], [0.24, 0.025], [0.2, 0.09], [0.11, 0.14], [0.075, 0.24], [0.055, 0.34], [0.001, 0.34]], IRONC, 0, 0, 0, 14, METP);
      ring(l, 0.24, 0.02, '#c9a35a', 0, 0.035, 0, METP, 5, 16);
      kcyl(l, 0.045, 0.06, 2.55, IRONC, 0, 1.6, 0, 12, METP);
      ring(l, 0.07, 0.018, '#c9a35a', 0, 0.44, 0, METP, 5, 14);
      ring(l, 0.06, 0.015, '#c9a35a', 0, 2.35, 0, METP, 5, 12);
      // Lantern bracket and cap.
      tube(l, [[0, 2.86, 0], [0, 3.0, 0], [0.22, 3.1, 0], [0.34, 3.04, 0]], 0.026, IRONC, METP, 12, 6);
      lathe(l, [[0.001, 0.2], [0.1, 0.2], [0.17, 0.26], [0.21, 0.36], [0.16, 0.36], [0.1, 0.3], [0.001, 0.3]], IRONC, 0.34, 2.76, 0, 12, METP);
      const glass = lathe(l, [[0.001, 0], [0.12, 0], [0.155, 0.04], [0.175, 0.2], [0.1, 0.25], [0.001, 0.25]], '#ffe4ad', 0.34, 2.78, 0, 12, { surface: 'ceramic', mat: { emissive: 0xffb45a, emissiveIntensity: 1.5, roughness: 0.25, envMapIntensity: 0.7 } });
      void glass;
      sph(l, 0.035, '#c9a35a', 0.34, 2.84, 0, 8, 6, METP);
      sph(l, 0.055, '#c9a35a', 0.34, 3.13, 0, 10, 6, METP);
      sph(l, 0.04, IRONC, 0, 3.04, 0, 8, 6, METP);
      // Warm pool of light on the pavement.
      const pool = new THREE.Mesh(new THREE.CircleGeometry(0.8, 24), pbrMaterial('#ffd58d', { surface: 'paint', transparent: true, opacity: 0.14, depthWrite: false, emissive: 0xffb14a, emissiveIntensity: 0.3 }));
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(0.34, 0.02, 0);
      pool.userData.noShadow = true;
      pool.renderOrder = 3;
      l.add(pool);
      g.add(l);
      this.addContactShadow(g, x + 0.02, 0.008, z, 0.3, 0.28);
    };
    lamp(4.25, 4.86);
    lamp(8.8, 4.86);
    lamp(-5.7, 4.86);
    lamp(12.9, 4.86);
    solidCircle(4.25, 4.86, 0.24);
    solidCircle(-5.7, 4.86, 0.24);
    solidCircle(8.8, 4.86, 0.24);

    // Festoon lights sag between the two café lamps.
    const festoon: [number, number, number][] = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const x = 4.25 + (8.8 - 4.25) * t;
      const y = 2.98 - Math.sin(t * Math.PI) * 0.42;
      festoon.push([x, y, 4.82]);
    }
    tube(g, festoon, 0.014, '#3c464b', PAINP, 40, 6);
    for (let i = 1; i < 16; i++) {
      const t = i / 16;
      const x = 4.25 + (8.8 - 4.25) * t;
      const y = 2.98 - Math.sin(t * Math.PI) * 0.42 - 0.07;
      kcyl(g, 0.012, 0.012, 0.05, '#3c464b', x, y + 0.035, 4.82, 8, METP);
      sph(g, 0.058, '#ffe6b0', x, y - 0.035, 4.82, 14, 10, { surface: 'paint', mat: { emissive: 0xffc36a, emissiveIntensity: 1.8, roughness: 0.3 } });
    }

    // --- Café terrace: two pedestal tables, bistro chairs and parasols ---
    const bistroChair = (parent: THREE.Group, x: number, z: number, face: number) => {
      const c = new THREE.Group();
      c.position.set(x, 0, z);
      c.rotation.y = face;
      for (const [lx, lz] of [
        [-0.19, -0.18],
        [0.19, -0.18],
        [-0.19, 0.18],
        [0.19, 0.18],
      ] as [number, number][]) {
        kcyl(c, 0.018, 0.024, 0.45, '#3c464b', lx, 0.225, lz, 10, METP);
      }
      rbox(c, 0.42, 0.055, 0.4, 0.06, OAKC, 0, 0.46, 0, WOODP);
      rbox(c, 0.38, 0.045, 0.36, 0.05, '#e8d7b5', 0, 0.5, 0.005, FABP);
      // Curved back hoop with spindles at local -Z.
      tube(c, [[-0.2, 0.46, -0.19], [-0.22, 0.74, -0.24], [-0.14, 0.92, -0.27], [0, 0.96, -0.28], [0.14, 0.92, -0.27], [0.22, 0.74, -0.24], [0.2, 0.46, -0.19]], 0.022, OAKC, WOODP, 20, 8);
      for (const bx of [-0.1, 0, 0.1]) kcyl(c, 0.014, 0.016, 0.43, OAKC, bx, 0.7, -0.25, 8, WOODP);
      parent.add(c);
    };
    const cafeTable = (tx: number, tz: number, canopy: string, trim: string) => {
      const tg = new THREE.Group();
      tg.position.set(tx, 0, tz);
      lathe(tg, [[0.001, 0], [0.25, 0], [0.28, 0.025], [0.24, 0.055], [0.1, 0.09], [0.045, 0.14], [0.04, 0.62], [0.085, 0.68], [0.13, 0.7], [0.001, 0.7]], IRONC, 0, 0, 0, 22, METP);
      ring(tg, 0.27, 0.015, '#c9a35a', 0, 0.04, 0, METP, 6, 24);
      lathe(tg, [[0.001, 0.7], [0.4, 0.7], [0.47, 0.72], [0.49, 0.755], [0.46, 0.785], [0.4, 0.795], [0.001, 0.795]], OAKC, 0, 0, 0, 32, WOODP);
      ring(tg, 0.482, 0.013, '#c9a35a', 0, 0.755, 0, METP, 8, 32);
      // Small table setting.
      lathe(tg, [[0.001, 0.795], [0.045, 0.795], [0.06, 0.82], [0.07, 0.87], [0.063, 0.873], [0.054, 0.83], [0.03, 0.806], [0.001, 0.802]], '#f5efe0', -0.14, 0, 0.08, 18, CERAP);
      // The bloom belongs to the table group so it sits in the cafe vase, not inside the shop.
      addBloom(-0.14, 0.9, 0.08, trim, 0.42, tg);
      kcyl(tg, 0.008, 0.008, 0.11, '#5f8a58', -0.14, 0.855, 0.08, 6, FOLP);
      lathe(tg, [[0.001, 0.795], [0.05, 0.795], [0.065, 0.82], [0.075, 0.885], [0.068, 0.888], [0.058, 0.835], [0.032, 0.808], [0.001, 0.802]], '#3e8279', 0.15, 0, 0.1, 18, CERAP);
      // Parasol: timber pole with brass band and a scalloped canvas canopy.
      kcyl(tg, 0.028, 0.036, 2.55, '#8a653f', 0, 1.275, 0, 12, WOODP);
      ring(tg, 0.05, 0.022, '#c9a35a', 0, 1.9, 0, METP, 6, 18);
      const con = new THREE.Mesh(
        new THREE.ConeGeometry(1.06, 0.36, 24, 1, true),
        pbrMaterial(canopy, { surface: 'fabric', side: THREE.DoubleSide, roughness: 0.9 }),
      );
      con.position.y = 2.6;
      tg.add(con);
      ring(tg, 1.03, 0.04, trim, 0, 2.43, 0, FABP, 8, 32);
      // Alternating canopy panels as slightly raised ribs.
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        tube(tg, [[Math.cos(a) * 0.08, 2.79, Math.sin(a) * 0.08], [Math.cos(a) * 0.56, 2.6, Math.sin(a) * 0.56], [Math.cos(a) * 1.05, 2.43, Math.sin(a) * 1.05]], 0.011, i % 2 ? trim : canopy, FABP, 10, 5);
      }
      sph(tg, 0.075, '#c9a35a', 0, 2.86, 0, 14, 10, METP);
      kcyl(tg, 0.012, 0.02, 0.16, '#c9a35a', 0, 2.9, 0, 10, METP);
      // Chairs placed around the table.
      bistroChair(tg, -0.58, 0.15, Math.PI / 2 + 0.2);
      bistroChair(tg, 0.58, -0.05, -Math.PI / 2 + 0.15);
      bistroChair(tg, 0.05, 0.62, Math.PI + 0.3);
      g.add(tg);
      this.addContactShadow(g, tx, 0.008, tz, 0.56, 0.5);
    };
    cafeTable(5.45, 4.35, '#f0e4cc', '#3e8279');
    cafeTable(7.95, 4.35, '#3e8279', '#f0e4cc');
    solidCircle(5.45, 4.35, 0.86);
    solidCircle(7.95, 4.35, 0.86);

    // --- Upgraded park benches at the far ends of the pavement ---
    for (const bx of [-7.45, 11.35]) {
      const bench = new THREE.Group();
      bench.position.set(bx, 0, 4.25);
      for (const sx of [-0.58, 0.58]) {
        tube(bench, [[sx, 0.03, -0.25], [sx, 0.02, -0.15], [sx, 0.42, -0.2], [sx, 0.88, -0.29]], 0.03, IRONC, METP, 14, 8);
        tube(bench, [[sx, 0.42, -0.2], [sx, 0.42, 0.22], [sx, 0.4, 0.24]], 0.028, IRONC, METP, 12, 8);
        tube(bench, [[sx, 0.03, 0.22], [sx, 0.42, 0.2]], 0.028, IRONC, METP, 10, 8);
        sph(bench, 0.035, '#c9a35a', sx, 0.88, -0.29, 10, 8, METP);
      }
      for (let i = 0; i < 3; i++) rbox(bench, 1.32, 0.055, 0.13, 0.02, OAKC, 0, 0.45, -0.1 + i * 0.145, WOODP);
      for (let i = 0; i < 3; i++) rbox(bench, 1.32, 0.12, 0.045, 0.018, OAKC, 0, 0.6 + i * 0.135, -0.245 - i * 0.035, { ...WOODP, rx: -0.2 });
      g.add(bench);
      solidBox(bx - 0.76, bx + 0.76, 3.9, 4.6);
      this.addContactShadow(g, bx, 0.008, 4.25, 0.78, 0.36);
    }

    // --- White picket fence around the back garden and the east lawn ---
    const whiteFence = pbrMaterial('#efe6d2', { surface: 'paint' });
    const fenceRun = (x0: number, z0: number, x1: number, z1: number) => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      const n = Math.max(1, Math.round(len / 0.24));
      const ang = Math.atan2(dx, dz);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const px = x0 + dx * t;
        const pz = z0 + dz * t;
        rbox(g, 0.085, 0.7, 0.035, 0.018, whiteFence, px, 0.36, pz, { ...PAINP, ry: ang });
        const tip = sph(g, 1, whiteFence, px, 0.735, pz, 10, 8, PAINP);
        tip.scale.set(0.05, 0.07, 0.05);
      }
      for (const ry of [0.24, 0.52]) {
        const rail = rbox(g, 0.045, 0.07, len, 0.018, whiteFence, (x0 + x1) / 2, ry, (z0 + z1) / 2, PAINP);
        rail.rotation.y = Math.atan2(dx, dz);
      }
    };
    fenceRun(-2.7, -3.65, -2.7, -7.5);
    fenceRun(3.7, -3.65, 3.7, -7.5);
    fenceRun(-2.7, -7.5, 3.7, -7.5);
    fenceRun(7.35, 2.75, 7.35, 0.5); // keeps the café corner feeling enclosed without blocking the pavement
    fenceRun(10.9, -1.2, 10.9, -6.2);
    fenceRun(10.9, -6.2, 4.1, -6.2);

    // --- Low garden lanterns along the stepping stones (small, unlit) ---
    for (const [lx, lz] of [
      [-1.12, 3.84],
      [0.12, 4.32],
      [-1.1, 4.82],
    ] as [number, number][]) {
      lathe(g, [[0.001, 0], [0.1, 0], [0.115, 0.02], [0.09, 0.075], [0.075, 0.09], [0.09, 0.1], [0.001, 0.1]], '#4f5a5f', lx, 0.0, lz, 16, METP);
      lathe(g, [[0.001, 0.1], [0.07, 0.1], [0.085, 0.24], [0.04, 0.3], [0.001, 0.3]], '#ffe1a6', lx, 0.0, lz, 14, { surface: 'ceramic', mat: { emissive: 0xffb45a, emissiveIntensity: 0.9, roughness: 0.3 } });
      lathe(g, [[0.001, 0.3], [0.09, 0.3], [0.1, 0.32], [0.03, 0.38], [0.001, 0.4]], '#4f5a5f', lx, 0.0, lz, 14, METP);
      this.addContactShadow(g, lx, 0.007, lz, 0.14, 0.14);
      solidCircle(lx, lz, 0.12);
    }

    // --- Opposite pavement, far lamps, parked cars and a long row of townhouses ---
    const farWalk = new THREE.Mesh(new THREE.PlaneGeometry(140, 1.9), sidewalkMaterial(40));
    farWalk.rotation.x = -Math.PI / 2;
    farWalk.position.set(0, -0.02, 10.78);
    farWalk.receiveShadow = true;
    g.add(farWalk);
    rbox(g, 140, 0.11, 0.16, 0.035, '#bfb29c', 0, 0, 9.88, CONCP);
    rbox(g, 140, 0.11, 0.16, 0.035, '#bfb29c', 0, 0, 11.68, CONCP);
    // Narrow front-garden strip between the far pavement and the houses.
    const gardenStrip = new THREE.Mesh(new THREE.PlaneGeometry(140, 1.2), grassGroundMaterial(45));
    gardenStrip.rotation.x = -Math.PI / 2;
    gardenStrip.position.set(0, -0.03, 12.34);
    gardenStrip.receiveShadow = true;
    g.add(gardenStrip);

    // Small parked cars along the kerbs bring the street to life.
    const car = (x: number, z: number, bodyCol: string, facing: number) => {
      const c = new THREE.Group();
      c.position.set(x, -0.032, z);
      c.rotation.y = facing;
      const glass = '#2f444b';
      const paint: Place = {
        surface: 'paint',
        mat: { roughness: 0.3, clearcoat: 0.55, clearcoatRoughness: 0.25, envMapIntensity: 1.0 },
      };
      for (const wx of [-0.58, 0.58]) {
        for (const wz of [-0.36, 0.36]) {
          kcyl(c, 0.165, 0.165, 0.14, '#24282b', wx, 0.165, wz, 14, { ...PAINP, rx: Math.PI / 2 });
          kcyl(c, 0.085, 0.085, 0.145, '#cfccc1', wx, 0.165, wz, 10, { ...METP, rx: Math.PI / 2 });
        }
      }
      rbox(c, 1.84, 0.34, 0.8, 0.12, bodyCol, 0, 0.48, 0, paint);
      rbox(c, 0.98, 0.34, 0.7, 0.11, bodyCol, -0.06, 0.79, 0, paint);
      // Side glass and windscreens.
      kbox(c, 0.78, 0.2, 0.715, glass, -0.06, 0.8, 0, PAINP);
      kbox(c, 0.04, 0.22, 0.62, glass, 0.45, 0.79, 0, { ...PAINP, rz: -0.42 });
      kbox(c, 0.04, 0.22, 0.62, glass, -0.57, 0.79, 0, { ...PAINP, rz: 0.42 });
      // Bumpers, lights, plate and wing mirrors.
      kbox(c, 0.08, 0.11, 0.78, '#d8d3c4', 0.92, 0.37, 0, METP);
      kbox(c, 0.08, 0.11, 0.78, '#d8d3c4', -0.92, 0.37, 0, METP);
      for (const wz of [-0.27, 0.27]) {
        sph(c, 0.055, '#fff0c0', 0.93, 0.51, wz, 10, 8, { ...PAINP, mat: { emissive: 0xffd27a, emissiveIntensity: 0.5, roughness: 0.3 } });
        sph(c, 0.05, '#c64b3c', -0.93, 0.52, wz, 10, 8, { ...PAINP, mat: { emissive: 0x9a2f24, emissiveIntensity: 0.3, roughness: 0.35 } });
      }
      kbox(c, 0.02, 0.09, 0.3, '#f1ead8', 0.965, 0.36, 0, PAINP);
      for (const wz of [-0.43, 0.43]) rbox(c, 0.09, 0.06, 0.06, 0.02, bodyCol, 0.26, 0.77, wz, paint);
      g.add(c);
      this.addContactShadow(g, x, -0.026, z, 0.95, 0.45);
    };
    car(-7.4, 9.02, '#6f9d92', Math.PI);
    this.carGroup = this.buildHatchback(6.25, 6.05, 0);
    g.add(this.carGroup);
    solidBox(4.1, 8.4, 5.1, 7.0);
    car(13.6, 9.02, '#e3d5b8', Math.PI);
    car(-21.8, 6.02, '#5d7ba3', 0);
    car(23.4, 9.02, '#93a573', Math.PI);
    car(-35.2, 9.02, '#d98a5f', Math.PI);
    car(34.1, 6.02, '#dcd0b8', 0);

    lamp(-12.4, 10.2);
    lamp(10.6, 10.2);
    lamp(-31.0, 10.2);
    lamp(30.4, 10.2);
    lamp(-49.6, 10.2);
    lamp(49.2, 10.2);
    lamp(-21.5, 4.86);
    lamp(21.8, 4.86);
    lamp(31.6, 4.86);
    lamp(-31.8, 4.86);

    // Townhouses line the whole street, then a second row behind them and rolling hills
    // close the horizon from every angle.
    const townhouse = (
      hx: number,
      w: number,
      h: number,
      d: number,
      wallCol: string,
      roofCol: string,
      doorCol: string,
      awnCol: string,
      trim: string,
      hz = 14.35,
      target: THREE.Group = g,
      simple = false,
    ) => {
      const fz = hz - d / 2 - 0.02;
      kbox(target, w, h, d, sidingMaterial(wallCol), hx, h / 2, hz, PAINP);
      kbox(target, w + 0.14, 0.34, d + 0.14, '#b9af9b', hx, 0.17, hz, CONCP);
      kbox(target, w + 0.22, 0.09, d + 0.22, trim, hx, h + 0.015, hz, PAINP);
      // Floor band between storeys.
      kbox(target, w + 0.04, 0.075, 0.08, trim, hx, 2.46, fz - 0.025, PAINP);
      // Pyramidal shingled roof with deep eaves.
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4), roofMaterial(roofCol));
      roof.rotation.y = Math.PI / 4;
      roof.scale.set((w / 2 + 0.34) / 0.7071, 1.3, (d / 2 + 0.34) / 0.7071);
      roof.position.set(hx, h + 0.66, hz);
      target.add(roof);
      // Eave fascia along the street face.
      kbox(target, w + 0.38, 0.1, 0.12, trim, hx, h - 0.01, hz - d / 2 - 0.16, PAINP);
      kbox(target, 0.16, h - 0.3, 0.09, trim, hx - w / 2 - 0.06, (h - 0.3) / 2, fz - 0.02, PAINP);
      kbox(target, 0.16, h - 0.3, 0.09, trim, hx + w / 2 + 0.06, (h - 0.3) / 2, fz - 0.02, PAINP);
      // Chimney.
      kbox(target, 0.4, 1.2, 0.4, '#b06a52', hx + w * 0.22, h + 0.52, hz + d * 0.08, PAINP);
      kbox(target, 0.48, 0.09, 0.48, '#8f5542', hx + w * 0.22, h + 1.13, hz + d * 0.08, PAINP);
      kbox(target, 0.26, 0.12, 0.26, '#3c4044', hx + w * 0.22, h + 1.24, hz + d * 0.08, PAINP);
      if (!simple) {
        // Front door with frame, glazed panel, step and little canopy.
        const dx = hx - w * 0.21;
        kbox(target, 0.62, 1.2, 0.08, doorCol, dx, 0.62, fz, WOODP);
        kbox(target, 0.34, 0.4, 0.02, windowGlassMaterial(), dx, 0.86, fz - 0.045, PAINP);
        kbox(target, 0.78, 0.09, 0.11, trim, dx, 1.29, fz, PAINP);
        kbox(target, 0.94, 0.06, 0.34, trim, dx, 1.41, fz - 0.16, { ...PAINP, rx: 0.24 });
        kbox(target, 0.78, 0.09, 0.11, trim, dx, 0.04, fz - 0.22, CONCP);
        sph(target, 0.035, '#c9a35a', dx + 0.19, 0.66, fz - 0.055, 8, 6, METP);
        // Shop window with mullions, shutters, curtains and a flower box.
        const wx = hx + w * 0.22;
        kbox(target, 1.02, 0.94, 0.06, trim, wx, 1.36, fz, PAINP);
        kbox(target, 0.86, 0.78, 0.03, windowGlassMaterial(), wx, 1.36, fz - 0.035, PAINP);
        for (const sx of [-0.34, 0.34]) kbox(target, 0.14, 0.7, 0.012, '#efe2c8', wx + sx, 1.36, fz - 0.052, { ...FABP, mat: { roughness: 0.9 } });
        kbox(target, 0.045, 0.78, 0.025, trim, wx, 1.36, fz - 0.055, PAINP);
        kbox(target, 0.86, 0.045, 0.025, trim, wx, 1.36, fz - 0.055, PAINP);
        kbox(target, 1.06, 0.07, 0.1, trim, wx, 1.85, fz - 0.04, PAINP);
        for (const sx of [-0.64, 0.64]) kbox(target, 0.2, 0.86, 0.045, doorCol, wx + sx, 1.36, fz - 0.015, PAINP);
        kbox(target, 0.94, 0.13, 0.17, '#7a5335', wx, 0.84, fz - 0.09, WOODP);
        for (let i = 0; i < 4; i++) {
          sph(target, 0.075, i % 2 ? '#739c64' : '#e8c14c', wx - 0.33 + i * 0.22, 0.94, fz - 0.09, 5, 3, FOLP);
          if (i % 2 === 0) sph(target, 0.04, '#f2b7b2', wx - 0.31 + i * 0.22, 1.01, fz - 0.11, 5, 3, FOLP);
        }
        kbox(target, 1.12, 0.035, 0.44, awnCol, wx, 1.93, fz - 0.14, { ...FABP, rx: 0.38 });
      }
      // Upper floor windows with sills, shutters and curtains.
      for (const ux of [hx - w * 0.24, hx + w * 0.24]) {
        kbox(target, 0.62, 0.74, 0.06, trim, ux, h - 1.05, fz, PAINP);
        kbox(target, 0.48, 0.6, 0.03, windowGlassMaterial(), ux, h - 1.05, fz - 0.035, PAINP);
        kbox(target, 0.12, 0.54, 0.012, '#efe2c8', ux - 0.16, h - 1.05, fz - 0.052, { ...FABP, mat: { roughness: 0.9 } });
        kbox(target, 0.12, 0.54, 0.012, '#efe2c8', ux + 0.16, h - 1.05, fz - 0.052, { ...FABP, mat: { roughness: 0.9 } });
        kbox(target, 0.04, 0.6, 0.025, trim, ux, h - 1.05, fz - 0.055, PAINP);
        kbox(target, 0.48, 0.04, 0.025, trim, ux, h - 1.05, fz - 0.055, PAINP);
        kbox(target, 0.68, 0.075, 0.11, trim, ux, h - 0.66, fz - 0.035, PAINP);
        kbox(target, 0.78, 0.07, 0.12, trim, ux, h - 1.46, fz - 0.02, PAINP);
        if (!simple) for (const sx of [-0.44, 0.44]) kbox(target, 0.17, 0.66, 0.045, doorCol, ux + sx, h - 1.05, fz - 0.015, PAINP);
      }
    };
    const townStyles: [string, string, string, string][] = [
      ['#e3cfae', '#a85f47', '#2f6b63', '#3e7d78'],
      ['#a9c0ad', '#6b4a3a', '#8a653f', '#d98a5f'],
      ['#d7b28e', '#546a73', '#3e8279', '#8a653f'],
      ['#c9d4d8', '#8a5a44', '#7a5335', '#3e7d78'],
      ['#e8d7b5', '#a85f47', '#2f6b63', '#d98a5f'],
      ['#d9a58a', '#6b4a3a', '#546a73', '#3e7d78'],
      ['#b7c7b3', '#5a6a70', '#8a653f', '#8a653f'],
      ['#e3c9a2', '#a85f47', '#2f6b63', '#d98a5f'],
    ];
    let thx = -63.6;
    let ti = 0;
    while (thx < 62.5 && ti < 80) {
      const w = 3.2 + ((ti * 7) % 5) * 0.1;
      const h = 4.35 + ((ti * 5) % 7) * 0.17;
      const d = 3.0 + ((ti * 3) % 2) * 0.2;
      const s = townStyles[(ti * 3) % townStyles.length]!;
      townhouse(thx + w / 2, w, h, d, s[0], s[1], s[2], s[3], ti % 2 ? '#f3ead7' : '#efe3cd');
      thx += w + (ti % 4 === 3 ? 0.3 : 0.1);
      ti++;
    }
    // Second row of larger houses behind the first adds depth from elevated views.
    let bhx = -67;
    let bi = 0;
    while (bhx < 65 && bi < 40) {
      const w = 4.2 + ((bi * 5) % 4) * 0.35;
      const h = 5.3 + ((bi * 3) % 5) * 0.22;
      const d = 4.0;
      const s = townStyles[(bi * 5 + 2) % townStyles.length]!;
      townhouse(bhx + w / 2, w, h, d, s[0], s[1], s[2], s[3], bi % 2 ? '#efe3cd' : '#f3ead7', 25.4, far, true);
      bhx += w + (bi % 3 === 2 ? 0.9 : 0.25);
      bi++;
    }

    // --- Rolling hills close the horizon in real geometry (hazy through the fog) ---
    {
      const hill = (x: number, z: number, w: number, top: number, d: number, color: string, seg: [number, number] = [14, 8]) => {
        const m = sph(far, 1, color, x, -top * 0.5, z, seg[0], seg[1], FOLP);
        m.scale.set(w, top * 1.5, d);
        m.rotation.y = (x * 0.13 + z * 0.07) % Math.PI;
        return m;
      };
      // Near ridge: pushed further out along the street so it never sits on the road.
      const nearCols = ['#75916f', '#7a9674', '#708c6a'];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + 0.22;
        const ca = Math.cos(a);
        const rr = 60 + 44 * ca * ca + Math.sin(i * 2.3) * 4;
        const w = 15 + Math.abs(Math.sin(i * 1.3 + 0.4)) * 8;
        const top = 8 + Math.abs(Math.sin(i * 2.1 + 1.0)) * 5;
        hill(2.3 + ca * rr, -0.6 + Math.sin(a) * rr, w, top, w * 0.62, nearCols[i % nearCols.length]!);
      }
      // Middle ridge.
      const midCols = ['#88a190', '#859d8b', '#8ca594'];
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + 0.55;
        const rr = 92 + Math.sin(i * 1.9 + 0.7) * 9;
        const w = 24 + Math.abs(Math.sin(i * 2.7 + 1.3)) * 12;
        const top = 15 + Math.abs(Math.sin(i * 1.7 + 0.2)) * 8;
        hill(2.3 + Math.cos(a) * rr, -0.6 + Math.sin(a) * rr, w, top, w * 0.6, midCols[i % midCols.length]!);
      }
      // Far ridge fading into the haze.
      const farCols = ['#9fb4ae', '#a5b9b4', '#98aea8'];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + 0.15;
        const rr = 122 + Math.sin(i * 2.9) * 10;
        const w = 34 + Math.abs(Math.sin(i * 2.1 + 0.8)) * 16;
        const top = 24 + Math.abs(Math.sin(i * 1.4 + 0.6)) * 10;
        hill(2.3 + Math.cos(a) * rr, -0.6 + Math.sin(a) * rr, w, top, w * 0.6, farCols[i % farCols.length]!, [10, 6]);
      }
    }

    // --- Shrubs, boulders and fallen petals dress the lawns ---
    {
      const bush = (bx: number, bz: number, sc: number, seed: number) => {
        const cols = ['#5f8a58', '#6d9b5f', '#54804f'];
        for (let i = 0; i < 3; i++) {
          const a = i * 2.4 + seed;
          const b = sph(g, 0.55 * sc, cols[(i + seed) % 3]!, bx + Math.cos(a) * 0.36 * sc, 0.36 * sc, bz + Math.sin(a) * 0.3 * sc, 9, 6, FOLP);
          b.scale.set(1, 0.82, 1);
        }
        for (let j = 0; j < 4; j++) {
          const a = j * 1.6 + seed;
          leaf(g, 0.34, 0.17, cols[(j + 1) % 3]!, bx + Math.cos(a) * 0.62 * sc, 0.42 * sc, bz + Math.sin(a) * 0.55 * sc, -a, 0.5, 0.15, FOLP);
        }
        this.addContactShadow(g, bx, 0.006, bz, 0.85 * sc, 0.75 * sc);
      };
      const bushes: [number, number, number][] = [
        [-13.5, -5.8, 1.0],
        [14.5, -8.8, 1.1],
        [-17.0, 0.2, 0.9],
        [18.2, 2.6, 1.0],
        [7.2, -13.8, 1.2],
        [-10.0, -14.2, 1.0],
        [-25.5, -3.5, 1.15],
        [27.0, -7.5, 1.1],
        [-12.5, -21.0, 1.2],
        [13.0, -22.5, 1.25],
        [-30.0, 2.0, 1.05],
        [32.0, -1.5, 1.1],
        [3.5, -25.5, 1.2],
        [-36.0, -10.0, 1.15],
        [37.0, -12.5, 1.15],
        [-8.0, 15.9, 0.9],
        [8.4, 15.8, 0.9],
        [-16.8, 15.8, 0.9],
      ];
      bushes.forEach(([bx, bz, sc], i) => bush(bx, bz, sc, i));
      const rocks: [number, number, number][] = [
        [-14.4, -6.6, 0.42],
        [15.6, -9.5, 0.36],
        [19.0, 3.4, 0.4],
        [-26.4, -4.4, 0.46],
        [8.6, -14.9, 0.38],
        [-18.6, 0.9, 0.34],
      ];
      for (const [rx, rz, rs] of rocks) {
        const r = sph(g, rs, '#9a9386', rx, rs * 0.42, rz, 7, 5, CONCP);
        r.scale.set(1.2, 0.7, 0.95);
        r.rotation.y = rx * 0.7 + rz * 0.3;
      }
      // Fallen petals under the blossom trees.
      for (const [px, pz, n] of [
        [-3.35, 4.84, 18],
        [10.35, 1.0, 14],
        [12.9, -1.2, 12],
      ] as [number, number, number][]) {
        for (let i = 0; i < n; i++) {
          const a = i * 2.399 + px;
          const rr = 0.4 + ((i * 7) % 11) * 0.11;
          const petal = sph(g, 0.035, i % 3 === 0 ? '#f4c6cb' : i % 3 === 1 ? '#e9a3ad' : '#f8dfe1', px + Math.cos(a) * rr, 0.014, pz + Math.sin(a) * rr * 0.8, 5, 3, FOLP);
          petal.scale.set(1.5, 0.28, 1.0);
        }
      }
    }

    // --- Shopfront extras: wall menu, wall lantern and a rose trellis on the right wall ---
    {
      // The outer face of the south wall sits at z = 3.16 (zSouth + WALL_T / 2).
      const wallZ = 3 + WALL_T;
      // Framed chalkboard menu beside the window.
      rbox(g, 1.06, 0.8, 0.05, 0.02, '#6b432b', 1.35, 1.72, wallZ + 0.025, WOODP);
      rbox(g, 0.96, 0.7, 0.02, 0.01, '#223f3b', 1.35, 1.72, wallZ + 0.055, PAINP);
      const menuFace = new THREE.Mesh(
        new THREE.PlaneGeometry(0.88, 0.62),
        paperMaterial(
          textTexture("TODAY'S BREW\nEARL GREY · CHAI\nMATCHA · HERBAL", {
            w: 512,
            h: 360,
            bg: '#223f3b',
            fg: '#f2dfb6',
            size: 46,
          }),
        ),
      );
      menuFace.position.set(1.35, 1.72, wallZ + 0.068);
      menuFace.userData.noShadow = true;
      g.add(menuFace);
      // Little shelf with a potted herb under the menu.
      rbox(g, 0.92, 0.045, 0.24, 0.015, '#b9824f', 1.35, 1.06, wallZ + 0.12, WOODP);
      for (const bxp of [0.98, 1.72]) rbox(g, 0.05, 0.16, 0.14, 0.012, '#6b432b', bxp, 0.965, wallZ + 0.065, WOODP);
      lathe(g, [[0.001, 0], [0.06, 0], [0.075, 0.02], [0.085, 0.09], [0.07, 0.11], [0.06, 0.11], [0.055, 0.09], [0.001, 0.08]], '#b9613e', 1.2, 1.082, wallZ + 0.14, 16, CERAP);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        leaf(g, 0.18, 0.075, k % 2 ? '#5f8a58' : '#739c64', 1.2 + Math.sin(a) * 0.025, 1.19, wallZ + 0.14 + Math.cos(a) * 0.02, a, 0.85, 0.15, FOLP);
      }
      sph(g, 0.03, '#f5efe0', 1.212, 1.29, wallZ + 0.145, 8, 6, FOLP);
      // Brass wall lantern right of the entry door.
      tube(g, [[0.55, 2.44, wallZ], [0.55, 2.53, wallZ + 0.12], [0.55, 2.49, wallZ + 0.26]], 0.022, IRONC, METP, 12, 6);
      lathe(g, [[0.001, 0.18], [0.075, 0.18], [0.11, 0.12], [0.13, 0.04], [0.1, 0], [0.001, 0]], IRONC, 0.55, 2.34, wallZ + 0.26, 14, METP);
      lathe(g, [[0.001, 0], [0.08, 0], [0.095, 0.035], [0.085, 0.11], [0.04, 0.13], [0.001, 0.13]], '#ffe4ad', 0.55, 2.2, wallZ + 0.26, 14, { surface: 'ceramic', mat: { emissive: 0xffb45a, emissiveIntensity: 1.2, roughness: 0.3, envMapIntensity: 0.6 } });
      lathe(g, [[0.001, 0], [0.06, 0], [0.075, 0.018], [0.045, 0.05], [0.001, 0.06]], IRONC, 0.55, 2.155, wallZ + 0.26, 12, METP);
      sph(g, 0.028, '#c9a35a', 0.55, 2.51, wallZ + 0.26, 10, 8, METP);
      // Rose trellis climbing the far right of the wall.
      const tx0 = 2.12;
      const tx1 = 3.5;
      const tw = tx1 - tx0;
      for (let i = 0; i <= 7; i++) rbox(g, 0.032, 2.3, 0.032, 0.008, '#efe6d2', tx0 + (i / 7) * tw, 1.45, wallZ + 0.018, PAINP);
      for (let j = 0; j <= 8; j++) rbox(g, tw + 0.06, 0.032, 0.032, 0.008, '#efe6d2', (tx0 + tx1) / 2, 0.32 + (j / 8) * 2.26, wallZ + 0.018, PAINP);
      // Climbing foliage and roses woven through the lattice, rooted in two leafy bushes.
      const greens = ['#5f8a58', '#739c64', '#6d9b5f', '#4f7b4a'];
      for (const [bxp, sc] of [
        [tx0 + 0.28, 0.36],
        [tx1 - 0.3, 0.3],
      ] as [number, number][]) {
        const clump = sph(g, sc, '#5f8a58', bxp, sc * 0.55, wallZ + 0.16, 12, 8, FOLP);
        clump.scale.set(1.15, 0.8, 0.9);
        for (let j = 0; j < 5; j++) {
          const a = j * 1.3 + bxp;
          leaf(g, 0.24, 0.11, greens[j % greens.length]!, bxp + Math.cos(a) * 0.3, 0.34 + (j % 2) * 0.12, wallZ + 0.22, -a, 0.5, 0.2, FOLP);
        }
      }
      for (let i = 0; i < 46; i++) {
        const lx = tx0 + 0.08 + Math.abs(Math.sin(i * 3.7 + 0.6)) * (tw - 0.16);
        const ly = 0.42 + Math.abs(Math.sin(i * 1.9 + 1.3)) * 2.05;
        const lr = i * 2.2;
        leaf(g, 0.19 + (i % 3) * 0.04, 0.085, greens[i % greens.length]!, lx, ly, wallZ + 0.05, lr, 0.25, 0.1, FOLP);
        if (i % 2 === 0) leaf(g, 0.15, 0.07, greens[(i + 1) % greens.length]!, lx + 0.06, ly - 0.05, wallZ + 0.055, lr + 1.4, 0.4, 0.1, FOLP);
      }
      for (let i = 0; i < 13; i++) {
        const rx = tx0 + 0.14 + Math.abs(Math.sin(i * 5.1 + 0.3)) * (tw - 0.28);
        const ry = 0.5 + Math.abs(Math.sin(i * 2.3 + 0.9)) * 1.92;
        sph(g, 0.06, i % 2 ? '#e48593' : '#f3c0c4', rx, ry, wallZ + 0.075, 8, 6, FOLP);
        sph(g, 0.022, '#e8c14c', rx, ry + 0.01, wallZ + 0.12, 6, 4, FOLP);
      }
      // Timber flower box with blooms under the big front window.
      const wbx = -2.475;
      rbox(g, 1.76, 0.2, 0.22, 0.03, '#7a5335', wbx, 0.83, wallZ + 0.11, WOODP);
      rbox(g, 1.68, 0.05, 0.26, 0.02, '#3d6f66', wbx, 0.945, wallZ + 0.11, PAINP);
      for (const bx of [wbx - 0.55, wbx + 0.55]) rbox(g, 0.07, 0.18, 0.16, 0.02, '#6b432b', bx, 0.66, wallZ + 0.07, WOODP);
      for (let i = 0; i < 9; i++) {
        const fx = wbx - 0.82 + i * 0.205;
        leaf(g, 0.22, 0.1, i % 2 ? '#5f8a58' : '#739c64', fx, 1.02, wallZ + 0.13, i * 1.3, 0.5, 0.2, FOLP);
        leaf(g, 0.18, 0.08, i % 2 ? '#739c64' : '#4f7b4a', fx + 0.06, 1.0, wallZ + 0.2, i * 1.9 + 0.7, 0.65, 0.25, FOLP);
      }
      const bloomCols = ['#d98a86', '#e8c14c', '#f5efe0', '#b58bd1', '#e19555', '#f2b7b2'];
      for (let i = 0; i < 8; i++) {
        const fx = wbx - 0.76 + i * 0.215;
        addBloom(fx, 1.075 + (i % 2) * 0.035, wallZ + 0.15 + (i % 3) * 0.025, bloomCols[(i + 2) % bloomCols.length]!, 0.7);
      }
      // Matching wall lantern on the left of the window.
      const lx = -3.72;
      tube(g, [[lx, 2.44, wallZ], [lx, 2.53, wallZ + 0.12], [lx, 2.49, wallZ + 0.26]], 0.022, IRONC, METP, 12, 6);
      lathe(g, [[0.001, 0.18], [0.075, 0.18], [0.11, 0.12], [0.13, 0.04], [0.1, 0], [0.001, 0]], IRONC, lx, 2.34, wallZ + 0.26, 14, METP);
      lathe(g, [[0.001, 0], [0.08, 0], [0.095, 0.035], [0.085, 0.11], [0.04, 0.13], [0.001, 0.13]], '#ffe4ad', lx, 2.2, wallZ + 0.26, 14, { surface: 'ceramic', mat: { emissive: 0xffb45a, emissiveIntensity: 1.2, roughness: 0.3, envMapIntensity: 0.6 } });
      lathe(g, [[0.001, 0], [0.06, 0], [0.075, 0.018], [0.045, 0.05], [0.001, 0.06]], IRONC, lx, 2.155, wallZ + 0.26, 12, METP);
      sph(g, 0.028, '#c9a35a', lx, 2.51, wallZ + 0.26, 10, 8, METP);
    }

    // --- Striped canvas awning over the shop window and door ---
    const awning = new THREE.Group();
    {
      const x0 = -3.56;
      const x1 = 0.16;
      const strips = 13;
      const sw = (x1 - x0) / strips;
      for (let i = 0; i < strips; i++) {
        const sx = x0 + sw * (i + 0.5);
        const col = i % 2 === 0 ? '#3a7a70' : '#f1e5cb';
        rbox(awning, sw + 0.004, 0.03, 0.88, 0.012, col, sx, 2.55, 3.555, { ...FABP, rx: 0.318 });
        rbox(awning, sw + 0.004, 0.16, 0.028, 0.01, col, sx, 2.34, 3.96, FABP);
      }
      rbox(awning, x1 - x0 + 0.04, 0.045, 0.05, 0.015, '#8a653f', (x0 + x1) / 2, 2.69, 3.17, WOODP);
      rbox(awning, x1 - x0 + 0.04, 0.04, 0.05, 0.015, '#8a653f', (x0 + x1) / 2, 2.415, 3.965, WOODP);
      // Painted shop sign hung on the awning valance.
      const signX = (x0 + x1) / 2;
      rbox(awning, 1.32, 0.27, 0.035, 0.012, '#2f6b5e', signX, 2.33, 3.992, PAINP);
      const signFace = new THREE.Mesh(
        new THREE.PlaneGeometry(1.2, 0.2),
        paperMaterial(
          textTexture('TEA SHOP', { w: 512, h: 104, bg: '#f2e6c8', fg: '#234e48', size: 64, border: '#2f6b5e' }),
        ),
      );
      signFace.position.set(signX, 2.33, 4.012);
      signFace.userData.noShadow = true;
      awning.add(signFace);
    }

    markShadows(g);
    // 24 m chunks let the camera and shadow frustums cull the long street and lawns.
    bakeStatic(g, 24);

    // Distant town, hills and far trees receive light and fog but skip the shadow pass.
    markShadows(far, false, true);
    bakeStatic(far);
    g.add(far);

    // The awning stays separate so it scales with the cut-away facade in title and planner views.
    markShadows(awning);
    bakeStatic(awning);
    g.add(awning);
    this.awningGroup = awning;

  }

  // ------------------------------------------------------------------
  // Interior room meshes
  // ------------------------------------------------------------------

  private disposeGroup(group: THREE.Group | null): void {
    if (!group) return;
    this.scene.remove(group);
    group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.userData.baked) o.geometry.dispose();
    });
    // Geometry and materials are cached and shared across rebuilds, so only
    // detach the old hierarchy here. This also removes stale walls/ceilings
    // with no duplicate coplanar geometry left behind.
  }


  // ------------------------------------------------------------------
  // Interior dressing: wall art, wainscot, curtains, pendant lamps
  // ------------------------------------------------------------------

  private menuTexture(): THREE.CanvasTexture {
    return canvasTexture('art:menu', 640, 420, (ctx, w, h) => {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#223f3b');
      bg.addColorStop(1, '#1a312e');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      // Chalk dust and border.
      for (let i = 0; i < 260; i++) {
        const x = Math.abs(Math.sin(i * 3.7) * 43758.5) % 1;
        const y = Math.abs(Math.sin(i * 9.1) * 12543.1) % 1;
        ctx.fillStyle = `rgba(255,248,225,${0.015 + (i % 4) * 0.01})`;
        ctx.fillRect(x * w, y * h, 2, 2);
      }
      ctx.strokeStyle = '#d7b472';
      ctx.lineWidth = 5;
      ctx.strokeRect(16, 16, w - 32, h - 32);
      ctx.fillStyle = '#f2dfb6';
      ctx.textAlign = 'center';
      ctx.font = "700 54px Georgia, 'Times New Roman', serif";
      ctx.fillText('TEA MENU', w / 2, 82);
      ctx.strokeStyle = '#d7b472';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(w / 2 - 120, 102);
      ctx.lineTo(w / 2 + 120, 102);
      ctx.stroke();
      const rows: [string, string][] = [
        ['Green Cloud', '5'],
        ['Cozy Chamomile', '5'],
        ['Lively Lemon', '6'],
        ['Zingy Ginger', '6'],
        ['Cool Mint', '6'],
        ['Sweet Chai', '6'],
        ['Morning Black', '7'],
        ['Vanilla Calm', '7'],
      ];
      ctx.font = "500 30px Georgia, 'Times New Roman', serif";
      rows.forEach(([name, price], i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const x = col === 0 ? 56 : w / 2 + 28;
        const y = 156 + row * 58;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#f3e5c8';
        ctx.fillText(name, x, y);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#e8bf70';
        ctx.fillText(price, x + 248, y);
      });
      // Small cup flourish in the corner.
      ctx.strokeStyle = '#e8bf70';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(84, 368, 16, 0, Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(102, 360, 9, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(68, 368);
      ctx.lineTo(w - 68, 368);
      ctx.stroke();
    });
  }

  private artTexture(kind: 'botanical' | 'cup' | 'hills'): THREE.CanvasTexture {
    return canvasTexture(`art:${kind}`, 512, 588, (ctx, w, h) => {
      // Warm rag-paper ground with soft grain and an inset mat line.
      ctx.fillStyle = '#f3ead7';
      ctx.fillRect(0, 0, w, h);
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(255,255,255,0.5)');
      grad.addColorStop(0.55, 'rgba(255,250,238,0.08)');
      grad.addColorStop(1, 'rgba(180,155,120,0.28)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 200; i++) {
        const x = Math.abs(Math.sin(i * 3.71) * 43758.5) % 1;
        const y = Math.abs(Math.sin(i * 9.13) * 12543.1) % 1;
        ctx.fillStyle = `rgba(120,100,70,${0.02 + (i % 3) * 0.012})`;
        ctx.fillRect(x * w, y * h, 2, 2);
      }
      ctx.strokeStyle = 'rgba(160,135,95,0.5)';
      ctx.lineWidth = 3;
      ctx.strokeRect(24, 24, w - 48, h - 48);
      if (kind === 'botanical') {
        // Two stems with layered leaves, veins, buds and one camellia bloom.
        const stem = (x0: number, y0: number, cx1: number, cy1: number, cx2: number, cy2: number, x1: number, y1: number, lw: number) => {
          ctx.strokeStyle = '#587351';
          ctx.lineWidth = lw;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.bezierCurveTo(cx1, cy1, cx2, cy2, x1, y1);
          ctx.stroke();
        };
        stem(w * 0.5 - 24, h - 92, w * 0.5 + 8, h * 0.66, w * 0.5 - 44, h * 0.42, w * 0.54, 150, 8);
        stem(w * 0.5 - 4, h * 0.6, w * 0.62, h * 0.52, w * 0.68, h * 0.44, w * 0.7, h * 0.36, 5);
        stem(w * 0.5 + 2, h * 0.48, w * 0.36, h * 0.42, w * 0.3, h * 0.36, w * 0.3, h * 0.29, 5);
        for (let i = 0; i < 8; i++) {
          const y = 158 + i * 46;
          const left = i % 2 === 0;
          const len = 72 - (i % 3) * 8;
          const bx = w * 0.5 + (i < 4 ? 4 : -6) * (left ? -1 : 1);
          ctx.save();
          ctx.translate(bx, y);
          ctx.rotate((left ? 1 : -1) * (0.62 + (i % 2) * 0.12));
          const g = ctx.createLinearGradient(left ? -len : 0, 0, left ? 0 : len, 0);
          g.addColorStop(0, i % 2 ? '#7ea56c' : '#6d9a62');
          g.addColorStop(1, i % 2 ? '#4f7b4a' : '#557f4f');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(left ? -len : len, 0, len, 27 - (i % 3) * 2, 0, 0, Math.PI * 2);
          ctx.fill();
          // Midrib and side veins.
          ctx.strokeStyle = 'rgba(243,234,215,0.5)';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(left ? -len * 0.12 : len * 0.12, 0);
          ctx.lineTo(left ? -len * 1.86 : len * 1.86, 0);
          ctx.stroke();
          ctx.lineWidth = 1.4;
          for (let v = 0; v < 5; v++) {
            const vx = (left ? -1 : 1) * len * (0.5 + v * 0.3);
            ctx.beginPath();
            ctx.moveTo(vx, 0);
            ctx.lineTo(vx + (left ? 1 : -1) * 14, -12);
            ctx.moveTo(vx, 0);
            ctx.lineTo(vx + (left ? 1 : -1) * 14, 12);
            ctx.stroke();
          }
          ctx.restore();
        }
        // Camellia bloom at the top of the main stem.
        const fx = w * 0.54;
        const fy = 128;
        for (let p = 0; p < 6; p++) {
          const a = (p / 6) * Math.PI * 2;
          ctx.save();
          ctx.translate(fx + Math.cos(a) * 25, fy + Math.sin(a) * 25);
          ctx.rotate(a);
          ctx.fillStyle = p % 2 ? '#fdf8ee' : '#f6e7d8';
          ctx.beginPath();
          ctx.ellipse(0, 0, 30, 21, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(190,150,140,0.5)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.restore();
        }
        for (let s = 0; s < 9; s++) {
          const a = (s / 9) * Math.PI * 2;
          ctx.fillStyle = '#e6b84a';
          ctx.beginPath();
          ctx.arc(fx + Math.cos(a) * 8, fy + Math.sin(a) * 8, 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#b9812f';
        ctx.beginPath();
        ctx.arc(fx, fy, 6, 0, Math.PI * 2);
        ctx.fill();
        // Unopened buds beside the bloom.
        for (const [bx, by, r] of [[w * 0.7, h * 0.37, 10], [w * 0.3, h * 0.3, 9]] as [number, number, number][]) {
          ctx.fillStyle = '#e9c7bd';
          ctx.beginPath();
          ctx.ellipse(bx, by, r, r * 1.5, 0.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#6d9a62';
          ctx.beginPath();
          ctx.ellipse(bx + 2, by + r * 1.3, r * 0.8, r * 0.6, 0.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#9d8a6a';
        ctx.font = "italic 26px Georgia, 'Times New Roman', serif";
        ctx.textAlign = 'center';
        ctx.fillText('Camellia sinensis', w / 2, h - 40);
      } else if (kind === 'cup') {
        // Soft teal wash behind the cup.
        const wash = ctx.createRadialGradient(w / 2, h * 0.5, 20, w / 2, h * 0.5, w * 0.46);
        wash.addColorStop(0, 'rgba(122,170,160,0.28)');
        wash.addColorStop(1, 'rgba(122,170,160,0)');
        ctx.fillStyle = wash;
        ctx.beginPath();
        ctx.arc(w / 2, h * 0.5, w * 0.46, 0, Math.PI * 2);
        ctx.fill();
        // Saucer: shadow, rim, inner well and gold edge.
        ctx.fillStyle = 'rgba(70,55,35,0.18)';
        ctx.beginPath();
        ctx.ellipse(w / 2, h * 0.73, 176, 44, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#eadfc6';
        ctx.beginPath();
        ctx.ellipse(w / 2, h * 0.7, 168, 42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f8f0dd';
        ctx.beginPath();
        ctx.ellipse(w / 2, h * 0.695, 132, 31, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#c9a45c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(w / 2, h * 0.7, 160, 39, 0, 0, Math.PI * 2);
        ctx.stroke();
        // Cup body with a glossy teal gradient.
        const body = ctx.createLinearGradient(w / 2 - 110, 0, w / 2 + 110, 0);
        body.addColorStop(0, '#3f8177');
        body.addColorStop(0.35, '#2e6b63');
        body.addColorStop(0.7, '#245a53');
        body.addColorStop(1, '#1c4842');
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.moveTo(w / 2 - 116, h * 0.4);
        ctx.bezierCurveTo(w / 2 - 108, h * 0.64, w / 2 - 62, h * 0.7, w / 2, h * 0.7);
        ctx.bezierCurveTo(w / 2 + 62, h * 0.7, w / 2 + 108, h * 0.64, w / 2 + 116, h * 0.4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.beginPath();
        ctx.ellipse(w / 2 - 58, h * 0.53, 15, 54, 0.12, 0, Math.PI * 2);
        ctx.fill();
        // Rim and tea surface.
        ctx.fillStyle = '#f5efe0';
        ctx.beginPath();
        ctx.ellipse(w / 2, h * 0.4, 116, 28, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#9a5a2d';
        ctx.beginPath();
        ctx.ellipse(w / 2, h * 0.408, 100, 21, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(240,196,120,0.4)';
        ctx.beginPath();
        ctx.ellipse(w / 2 - 34, h * 0.4, 42, 7, -0.1, 0, Math.PI * 2);
        ctx.fill();
        // Handle.
        ctx.strokeStyle = '#2e6b63';
        ctx.lineWidth = 18;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(w / 2 + 120, h * 0.51, 38, -Math.PI * 0.48, Math.PI * 0.48);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.2)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(w / 2 + 120, h * 0.51, 38, -Math.PI * 0.44, 0.0);
        ctx.stroke();
        // Steam curls.
        for (let i = 0; i < 3; i++) {
          ctx.strokeStyle = 'rgba(120,96,70,0.55)';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(w / 2 - 40 + i * 40, h * 0.33);
          ctx.bezierCurveTo(w / 2 - 62 + i * 40, h * 0.27, w / 2 - 22 + i * 40, h * 0.22, w / 2 - 44 + i * 40, h * 0.15);
          ctx.stroke();
        }
        // Little leaf sprig in the corner.
        ctx.save();
        ctx.translate(w * 0.78, h * 0.82);
        ctx.rotate(-0.5);
        ctx.fillStyle = '#6d9a62';
        ctx.beginPath();
        ctx.ellipse(0, 0, 30, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#557f4f';
        ctx.beginPath();
        ctx.ellipse(-22, 13, 22, 8, 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#9d8a6a';
        ctx.font = "italic 26px Georgia, 'Times New Roman', serif";
        ctx.textAlign = 'center';
        ctx.fillText('a warm cup', w / 2, h - 40);
      } else {
        // Sky wash, sun and birds.
        const sky = ctx.createLinearGradient(0, 24, 0, h * 0.62);
        sky.addColorStop(0, '#f0e4c8');
        sky.addColorStop(0.6, '#e6d9bd');
        sky.addColorStop(1, '#d8c9a9');
        ctx.fillStyle = sky;
        ctx.fillRect(24, 24, w - 48, h * 0.64);
        const sun = ctx.createRadialGradient(w * 0.72, h * 0.22, 6, w * 0.72, h * 0.22, 92);
        sun.addColorStop(0, 'rgba(246,214,138,0.95)');
        sun.addColorStop(0.4, 'rgba(238,196,110,0.45)');
        sun.addColorStop(1, 'rgba(238,196,110,0)');
        ctx.fillStyle = sun;
        ctx.beginPath();
        ctx.arc(w * 0.72, h * 0.22, 92, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e9c578';
        ctx.beginPath();
        ctx.arc(w * 0.72, h * 0.22, 36, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(90,74,52,0.6)';
        ctx.lineWidth = 3;
        for (const [bx, by, bs] of [[w * 0.26, h * 0.18, 1], [w * 0.35, h * 0.12, 0.8], [w * 0.44, h * 0.2, 0.7]] as [number, number, number][]) {
          ctx.beginPath();
          ctx.moveTo(bx - 16 * bs, by);
          ctx.quadraticCurveTo(bx - 6 * bs, by - 10 * bs, bx, by);
          ctx.quadraticCurveTo(bx + 6 * bs, by - 10 * bs, bx + 16 * bs, by);
          ctx.stroke();
        }
        // Layered hills.
        const hills: [number, string][] = [
          [0.48, '#a9bc9b'],
          [0.57, '#8ba789'],
          [0.66, '#6d8f76'],
          [0.78, '#557b62'],
        ];
        hills.forEach(([base, color], idx) => {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(0, h);
          ctx.lineTo(0, h * base);
          ctx.bezierCurveTo(w * 0.26, h * (base - 0.15 - idx * 0.02), w * 0.62, h * (base + 0.05), w, h * (base - 0.08));
          ctx.lineTo(w, h);
          ctx.closePath();
          ctx.fill();
          // Tea bush rows following each ridge.
          ctx.fillStyle = idx % 2 ? 'rgba(243,234,215,0.32)' : 'rgba(60,92,66,0.3)';
          for (let r = 0; r < 3; r++) {
            const yy = h * (base + 0.045 + r * 0.038 + idx * 0.014);
            for (let x = 24 + r * 12; x < w - 24; x += 26) {
              const yb = yy + Math.sin((x - w * 0.5) / (w * 0.26)) * h * 0.016;
              ctx.beginPath();
              ctx.ellipse(x, yb, 11, 5, 0, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        });
        // A small tea house on the middle hill and a winding path.
        ctx.fillStyle = '#f1e5cc';
        ctx.fillRect(w * 0.62, h * 0.63, 46, 30);
        ctx.fillStyle = '#a85f47';
        ctx.beginPath();
        ctx.moveTo(w * 0.62 - 8, h * 0.63);
        ctx.lineTo(w * 0.62 + 23, h * 0.63 - 22);
        ctx.lineTo(w * 0.62 + 54, h * 0.63);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#6b4a3a';
        ctx.fillRect(w * 0.62 + 18, h * 0.63 + 13, 10, 17);
        ctx.strokeStyle = 'rgba(243,232,205,0.65)';
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(w * 0.42, h - 34);
        ctx.bezierCurveTo(w * 0.48, h * 0.8, w * 0.3, h * 0.72, w * 0.46, h * 0.64);
        ctx.stroke();
        ctx.fillStyle = '#f3ead7';
        ctx.font = "italic 27px Georgia, 'Times New Roman', serif";
        ctx.textAlign = 'center';
        ctx.fillText('the tea garden', w / 2, h - 40);
      }
    });
  }

  private framedArt(parent: THREE.Group, tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number, ry: number, frame = 0x8a653f): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    rbox(g, w + 0.12, h + 0.12, 0.055, 0.018, frame, 0, 0, 0, { surface: 'wood' });
    rbox(g, w + 0.025, h + 0.025, 0.03, 0.01, '#d7b25c', 0, 0, 0.024, { surface: 'metal' });
    const art = new THREE.Mesh(new THREE.PlaneGeometry(w, h), paperMaterial(tex));
    art.position.z = 0.043;
    art.userData.noShadow = true;
    g.add(art);
    parent.add(g);
  }

  private dressRoom(walls: THREE.Group, ceilings: THREE.Group, W: number, backOwned: boolean): void {
    const xE = -4 + W;
    const dress = new THREE.Group();
    const wains = pbrMaterial('#7d9d8e', { surface: 'paint' });
    const groove = pbrMaterial('#688a7b', { surface: 'paint' });
    const rail = pbrMaterial('#a9713f', { surface: 'wood' });
    const dark = pbrMaterial('#7a5335', { surface: 'wood' });
    const fabricCream = pbrMaterial('#e8d7b5', { surface: 'fabric' });
    const fabricTeal = pbrMaterial('#2e6b63', { surface: 'fabric' });
    const PAINP: Place = { surface: 'paint' };
    const FABP: Place = { surface: 'fabric' };
    const WOODP: Place = { surface: 'wood' };

    const horizPanel = (x0: number, x1: number, north: boolean) => {
      const len = x1 - x0;
      if (len < 0.08) return;
      const cx = (x0 + x1) / 2;
      const z = north ? -2.983 : 2.983;
      const dir = north ? 1 : -1;
      rbox(dress, len, 0.94, 0.03, 0.008, wains, cx, 0.53, z, PAINP);
      const count = Math.max(1, Math.floor((len - 0.12) / 0.27));
      for (let i = 0; i < count; i++) {
        const gx = x0 + 0.14 + (i * (len - 0.28)) / Math.max(1, count - 1);
        rbox(dress, 0.026, 0.82, 0.016, 0.006, groove, gx, 0.53, z + dir * 0.02, PAINP);
      }
      rbox(dress, len + 0.04, 0.06, 0.065, 0.016, rail, cx, 1.02, z + dir * 0.024, WOODP);
      rbox(dress, len, 0.1, 0.045, 0.014, dark, cx, 0.1, z + dir * 0.034, WOODP);
    };

    const sidePanel = (x: number, east: boolean) => {
      const dir = east ? -1 : 1;
      const xx = east ? x - 0.017 : x + 0.017;
      rbox(dress, 0.03, 0.94, 5.84, 0.008, wains, xx, 0.53, 0, PAINP);
      for (let i = 0; i < 21; i++) {
        const gz = -2.76 + i * 0.276;
        rbox(dress, 0.016, 0.82, 0.026, 0.006, groove, xx + dir * 0.02, 0.53, gz, PAINP);
      }
      rbox(dress, 0.065, 0.06, 5.88, 0.016, rail, xx + dir * 0.024, 1.02, 0, WOODP);
      rbox(dress, 0.045, 0.1, 5.84, 0.014, dark, xx + dir * 0.034, 0.1, 0, WOODP);
    };

    // Wainscot panels wrap the shop, leaving the doors and window clear.
    horizPanel(-3.94, -1.06, false);
    horizPanel(0.06, xE - 0.06, false);
    horizPanel(-3.94, -0.06, true);
    horizPanel(1.06, xE - 0.06, true);
    sidePanel(-4, false);
    sidePanel(xE, true);

    // Crown molding around the ceiling edge.
    rbox(dress, W, 0.11, 0.08, 0.025, pbrMaterial('#f2e7d0', { surface: 'plaster' }), -4 + W / 2, 2.745, 2.955, PAINP);
    rbox(dress, W, 0.11, 0.08, 0.025, pbrMaterial('#f2e7d0', { surface: 'plaster' }), -4 + W / 2, 2.745, -2.955, PAINP);
    rbox(dress, 0.08, 0.11, 5.82, 0.025, pbrMaterial('#f2e7d0', { surface: 'plaster' }), -3.955, 2.745, 0, PAINP);
    rbox(dress, 0.08, 0.11, 5.82, 0.025, pbrMaterial('#f2e7d0', { surface: 'plaster' }), xE - 0.045, 2.745, 0, PAINP);

    // Door casings: entry and back doorway.
    for (const dx of [-1, 0]) rbox(dress, 0.1, 2.42, 0.08, 0.02, rail, dx, 1.21, 2.975, WOODP);
    rbox(dress, 1.22, 0.14, 0.1, 0.025, rail, -0.5, 2.46, 2.965, WOODP);
    for (const dx of [0, 1]) rbox(dress, 0.095, 2.34, 0.075, 0.02, rail, dx, 1.17, -2.97, WOODP);
    rbox(dress, 1.2, 0.13, 0.095, 0.024, rail, 0.5, 2.37, -2.965, WOODP);

    // Window sill, curtain rod and linen curtains with teal tiebacks.
    rbox(dress, 1.95, 0.065, 0.22, 0.02, rail, -2.475, 0.955, 2.915, WOODP);
    rbox(dress, 1.86, 0.05, 0.26, 0.018, 0xb9824f, -2.475, 2.46, 2.94, { surface: 'wood' });
    const rod = kcyl(dress, 0.022, 0.022, 1.9, '#c9a35a', -2.475, 2.46, 2.94, 16, { surface: 'metal', rz: Math.PI / 2 });
    void rod;
    // Curtain rod finials at both ends of the rod.
    for (const fx of [-3.44, -1.51]) sph(dress, 0.045, '#c9a35a', fx, 2.46, 2.94, 14, 10, { surface: 'metal' });
    for (const cx of [-3.2, -1.75]) {
      // Curtain stacks sit on the glass at each side of the window.
      for (let i = 0; i < 4; i++) {
        const ox = cx + (i - 1.5) * 0.06;
        rbox(dress, 0.075, 1.42, 0.055 + (i % 2) * 0.028, 0.035, fabricCream, ox, 1.71, 2.95 - (i % 2) * 0.022, FABP);
        ring(dress, 0.03, 0.008, '#c9a35a', ox, 2.46, 2.93, { surface: 'metal' }, 5, 12).rotation.y = Math.PI / 2;
      }
      rbox(dress, 0.27, 0.055, 0.09, 0.022, fabricTeal, cx, 1.36, 2.9, FABP);
    }

    // Framed menu and prints on the walls.
    this.framedArt(dress, this.menuTexture(), 1.24, 0.82, -3.958, 1.78, -1.42, Math.PI / 2, 0x6b432b);
    this.framedArt(dress, this.artTexture('botanical'), 0.6, 0.72, -3.958, 1.8, -0.25, Math.PI / 2, 0x8a653f);
    this.framedArt(dress, this.artTexture('cup'), 0.56, 0.68, -3.958, 1.8, 0.68, Math.PI / 2, 0x8a653f);
    this.framedArt(dress, this.artTexture('hills'), 1.05, 0.78, xE - 0.022, 1.78, -0.6, -Math.PI / 2, 0x6b432b);
    // Small "TEA SHOP" plaque above the back doorway.
    const plaqueTex = textTexture('TEA SHOP', { w: 384, h: 128, bg: '#2e6b63', fg: '#f2dfb6', size: 64 });
    const plaqueArt = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.28), paperMaterial(plaqueTex));
    plaqueArt.position.set(0.5, 2.6, -2.955);
    plaqueArt.userData.noShadow = true;
    dress.add(plaqueArt);

    // Backroom: tiled backsplash, shelf with jars and a trailing plant behind the tap.
    if (backOwned) {
      const tx = -1.5;
      rbox(dress, 1.26, 1.02, 0.04, 0.01, pbrMaterial('#d9d1bf', { surface: 'tile' }), tx, 1.36, -6.974, PAINP);
      for (const sx of [-0.66, 0.66]) rbox(dress, 0.055, 1.08, 0.055, 0.016, rail, tx + sx, 1.36, -6.955, WOODP);
      rbox(dress, 1.38, 0.06, 0.065, 0.018, rail, tx, 1.895, -6.955, WOODP);
      rbox(dress, 1.38, 0.05, 0.065, 0.016, rail, tx, 0.86, -6.955, WOODP);
      rbox(dress, 1.38, 0.055, 0.3, 0.018, rail, tx, 1.94, -6.84, WOODP);
      for (const bx of [-0.5, 0.5]) {
        rbox(dress, 0.045, 0.26, 0.045, 0.012, dark, tx + bx, 1.8, -6.94, WOODP);
        rbox(dress, 0.045, 0.045, 0.24, 0.012, dark, tx + bx, 1.925, -6.84, WOODP);
      }
      // Canisters and stacked bowls on the shelf.
      const canCols = ['#c97b56', '#e8c22e', '#3e8279', '#e8d8b6'];
      for (let i = 0; i < 4; i++) {
        lathe(dress, [[0.001, 0], [0.055, 0], [0.062, 0.04], [0.062, 0.13], [0.05, 0.15], [0.001, 0.15]], canCols[i]!, tx - 0.46 + i * 0.15, 1.97, -6.84, 16, { surface: 'ceramic' });
        kcyl(dress, 0.064, 0.064, 0.026, '#c9a35a', tx - 0.46 + i * 0.15, 2.13, -6.84, 16, { surface: 'metal' });
        sph(dress, 0.02, '#c9a35a', tx - 0.46 + i * 0.15, 2.155, -6.84, 10, 8, { surface: 'metal' });
      }
      lathe(dress, [[0.001, 0], [0.06, 0], [0.095, 0.025], [0.115, 0.08], [0.105, 0.085], [0.07, 0.03], [0.001, 0.02]], '#f5efe0', tx + 0.44, 1.97, -6.84, 18, { surface: 'ceramic' });
      for (let i = 0; i < 5; i++) {
        leaf(dress, 0.22, 0.1, i % 2 ? '#5f8a58' : '#739c64', tx + 0.44, 2.04 + (i % 2) * 0.03, -6.84, i * 1.3, 0.9, 0.2, { surface: 'foliage' });
      }
      // Side wall shelf with storage crates and hanging herbs.
      for (const y of [1.45, 1.88]) {
        rbox(dress, 0.26, 0.045, 1.7, 0.014, rail, -1.94, y, -5.2, WOODP);
        for (const z of [-5.85, -4.55]) rbox(dress, 0.22, 0.035, 0.045, 0.01, dark, -1.93, y - 0.09, z, WOODP);
        for (let i = 0; i < 4; i++) {
          const crateCol = i % 2 ? '#c69461' : '#b9824f';
          rbox(dress, 0.2, 0.22, 0.3, 0.022, crateCol, -1.92, y + 0.13, -5.8 + i * 0.39, { surface: 'wood' });
          kbox(dress, 0.018, 0.225, 0.05, '#efe0c2', -1.81, y + 0.13, -5.8 + i * 0.39, { surface: 'paint' });
        }
      }
    }

    // Entry mat just inside the front door.
    rbox(dress, 0.94, 0.016, 0.56, 0.03, '#3d6b60', -0.5, 0.012, 2.42, { surface: 'fabric', cast: false });
    rbox(dress, 0.84, 0.006, 0.46, 0.02, '#c9a45c', -0.5, 0.023, 2.42, { surface: 'fabric', cast: false });
    rbox(dress, 0.76, 0.006, 0.38, 0.02, '#e7d4ae', -0.5, 0.028, 2.42, { surface: 'fabric', cast: false });
    for (let i = 0; i < 3; i++) {
      // Woven leaves lie flat in the mat instead of standing upright on it.
      leaf(dress, 0.16, 0.09, '#3d6b60', -0.5 + (i - 1) * 0.17, 0.033, 2.42, i * 2.1 + 0.4, 0, -Math.PI / 2, { surface: 'fabric' });
    }
    // Potted herbs on the front window sill.
    for (const [hx, sc, bloom] of [
      [-3.04, 0.9, '#e8c14c'],
      [-2.56, 1.05, '#d98a86'],
      [-2.08, 0.82, '#f5efe0'],
    ] as [number, number, string][]) {
      const hy = 0.988;
      lathe(dress, [[0.001, 0], [0.045, 0], [0.052, 0.012], [0.06, 0.085], [0.066, 0.095], [0.058, 0.1], [0.05, 0.085], [0.001, 0.02]], '#b56d4a', hx, hy, 2.86, 16, { surface: 'ceramic' });
      rbox(dress, 0.115, 0.018, 0.115, 0.01, '#c9a45c', hx, hy + 0.096, 2.86, { surface: 'metal', cast: false });
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        leaf(dress, 0.14 * sc, 0.06 * sc, k % 2 ? '#5f8a58' : '#739c64', hx + Math.sin(a) * 0.025, hy + 0.13, 2.86 + Math.cos(a) * 0.02, a, 0.85, 0.15, { surface: 'foliage' });
      }
      sph(dress, 0.024, bloom, hx + 0.015, hy + 0.215 * sc, 2.86 + 0.012, 10, 8, { surface: 'foliage' });
      sph(dress, 0.014, '#e8b84a', hx + 0.012, hy + 0.227 * sc, 2.86 + 0.012, 8, 6, { surface: 'foliage' });
    }
    // Wall clock on the east wall over the seating side.
    {
      const clock = new THREE.Group();
      clock.position.set(xE - 0.045, 2.1, 0.95);
      clock.rotation.y = -Math.PI / 2;
      const faceTex = canvasTexture('art:clock', 256, 256, (ctx, w, h) => {
        ctx.fillStyle = '#f6ecd8';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#b9975b';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, 116, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#3a3127';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let i = 1; i <= 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          ctx.save();
          ctx.translate(w / 2 + Math.sin(a) * 92, h / 2 - Math.cos(a) * 92);
          ctx.font = "700 26px Georgia, 'Times New Roman', serif";
          ctx.fillText(String(i), 0, 2);
          ctx.restore();
        }
        ctx.strokeStyle = '#2f2a22';
        ctx.lineCap = 'round';
        ctx.lineWidth = 9;
        ctx.beginPath();
        ctx.moveTo(w / 2, h / 2);
        ctx.lineTo(w / 2 - 38, h / 2 - 28);
        ctx.stroke();
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(w / 2, h / 2);
        ctx.lineTo(w / 2 + 62, h / 2 - 48);
        ctx.stroke();
        ctx.fillStyle = '#b9975b';
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, 12, 0, Math.PI * 2);
        ctx.fill();
      });
      rbox(clock, 0.52, 0.52, 0.055, 0.04, '#7a5335', 0, 0, 0, WOODP);
      torus(clock, 0.225, 0.03, '#c9a35a', 0, 0, 0.036, { surface: 'metal' }, 7, 30);
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.21, 28), paperMaterial(faceTex));
      face.position.z = 0.034;
      face.userData.noShadow = true;
      clock.add(face);
      dress.add(clock);
    }

    // Wall shelf with canisters and a little plant above the seating side.
    {
      const sx = xE - 0.16;
      const sz = 2.02;
      rbox(dress, 0.24, 0.045, 1.15, 0.015, rail, sx, 1.82, sz, WOODP);
      for (const bz of [-0.42, 0.42]) rbox(dress, 0.16, 0.15, 0.04, 0.012, dark, xE - 0.11, 1.72, sz + bz, WOODP);
      const jarCols = ['#c97b56', '#e8c22e', '#3e8279', '#e8d8b6'];
      for (let i = 0; i < 4; i++) {
        const jz = sz - 0.36 + i * 0.17;
        lathe(dress, [[0.001, 0], [0.05, 0], [0.056, 0.03], [0.054, 0.14], [0.042, 0.16], [0.036, 0.17], [0.001, 0.17]], jarCols[i]!, sx, 1.843, jz, 16, { surface: 'ceramic' });
        kcyl(dress, 0.052, 0.052, 0.02, '#c9a35a', sx, 2.02, jz, 14, { surface: 'metal' });
        sph(dress, 0.016, '#c9a35a', sx, 2.036, jz, 8, 6, { surface: 'metal' });
      }
      const pz = sz + 0.4;
      lathe(dress, [[0.001, 0], [0.05, 0], [0.06, 0.02], [0.065, 0.1], [0.058, 0.12], [0.001, 0.11]], '#b56d4a', sx, 1.843, pz, 16, { surface: 'ceramic' });
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        leaf(dress, 0.2, 0.085, k % 2 ? '#5f8a58' : '#739c64', sx - 0.02, 1.96, pz + Math.sin(a) * 0.025, a, 1.1 + (k % 2) * 0.5, 0.2, { surface: 'foliage' });
      }
    }

    // Woven rug under the seating cluster.
    {
      const rugTex = canvasTexture('rug:seating', 512, 448, (ctx, w, h) => {
        ctx.fillStyle = '#a85f47';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#e9d9b8';
        ctx.fillRect(14, 14, w - 28, h - 28);
        ctx.fillStyle = '#b36a50';
        ctx.fillRect(34, 34, w - 68, h - 68);
        ctx.strokeStyle = '#2e6b63';
        ctx.lineWidth = 7;
        ctx.strokeRect(46, 46, w - 92, h - 92);
        // Diamond lattice in the field.
        ctx.save();
        ctx.beginPath();
        ctx.rect(56, 56, w - 112, h - 112);
        ctx.clip();
        ctx.strokeStyle = 'rgba(240,228,201,0.42)';
        ctx.lineWidth = 2.5;
        for (let i = -h; i < w + h; i += 46) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i + h, h);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(i + h, 0);
          ctx.lineTo(i, h);
          ctx.stroke();
        }
        ctx.restore();
        // Central medallion.
        for (const [r, col] of [[78, '#2e6b63'], [60, '#e9d9b8'], [42, '#c9825f'], [20, '#2e6b63']] as [number, string][]) {
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#e9d9b8';
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.ellipse(w / 2 + Math.cos(a) * 54, h / 2 + Math.sin(a) * 54, 14, 8, a, 0, Math.PI * 2);
          ctx.fill();
        }
        // Corner fans.
        for (const [cx, cy] of [[74, 74], [w - 74, 74], [74, h - 74], [w - 74, h - 74]] as [number, number][]) {
          ctx.strokeStyle = '#2e6b63';
          ctx.lineWidth = 5;
          for (let r = 14; r <= 34; r += 10) {
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        for (let i = 0; i < 120; i++) {
          const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
          const y = (Math.sin(i * 78.233) * 12543.123) % 1;
          ctx.fillStyle = `rgba(60, 40, 25, ${0.02 + (i % 3) * 0.01})`;
          ctx.fillRect(Math.abs(x) * w, Math.abs(y) * h, 3, 1);
        }
      });
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 2.55), paperMaterial(rugTex));
      rug.rotation.x = -Math.PI / 2;
      rug.position.set(2.45, 0.012, 0.55);
      rug.receiveShadow = true;
      rug.castShadow = false;
      rug.userData.noShadow = true;
      dress.add(rug);
    }

    markShadows(dress);
    bakeStatic(dress);
    walls.add(dress);
    // Bake walls together with the wall dressing for a few draw calls.
    markShadows(walls);
    bakeStatic(walls);

    // Pendant lamps hang in the ceiling group so they hide with the ceiling in planner and title modes.
    const addPendant = (x: number, z: number, drop = 0) => {
      const metal = { surface: 'metal' as const };
      rbox(ceilings, 0.14, 0.035, 0.14, 0.03, '#c9a35a', x, 2.765, z, metal);
      tube(ceilings, [[x, 2.76, z], [x, 2.63, z], [x, 2.5 - drop, z]], 0.014, '#c9a35a', metal, 8, 6);
      kcyl(ceilings, 0.075, 0.06, 0.07, '#c9a35a', x, 2.5 - drop, z, 18, metal);
      const globe = sph(ceilings, 0.16, '#ffe8b8', x, 2.34 - drop, z, 24, 18, { surface: 'ceramic', mat: { emissive: 0xffb85c, emissiveIntensity: 1.5, roughness: 0.25, envMapIntensity: 0.6 } });
      globe.scale.y = 0.95;
      ring(ceilings, 0.135, 0.012, '#c9a35a', x, 2.44 - drop, z, metal, 6, 24);
      sph(ceilings, 0.02, '#c9a35a', x, 2.18 - drop, z, 10, 8, metal);
    };
    addPendant(-1.55, -0.35, 0.02);
    addPendant(2.35, -0.35, 0.02);
    addPendant(4.1, -0.35, 0.05);
    // Ceiling beams add depth to the ceiling.
    for (const bz of [-1.5, 0, 1.5]) {
      rbox(ceilings, W - 0.1, 0.11, 0.13, 0.02, '#7a5335', -4 + W / 2, 2.735, bz, { surface: 'wood' });
    }
    if (backOwned) {
      // Backroom pendant over the tap and a ceiling beam.
      addPendant(-1.5, -6.25, 0.08);
      rbox(ceilings, 4.9, 0.1, 0.12, 0.02, '#7a5335', 0.5, 2.735, -5, { surface: 'wood' });
    }
    markShadows(ceilings);
    bakeStatic(ceilings);
  }

  /** Second shopfront bay that appears on the wall when the shop expands east. */
  private dressExpansionFront(parent: THREE.Group): void {
    const WOODP: Place = { surface: 'wood' };
    const PAINP: Place = { surface: 'paint' };
    const GLASSP: Place = { surface: 'ceramic', mat: { roughness: 0.16, clearcoat: 0.8, clearcoatRoughness: 0.12, envMapIntensity: 1.2 } };
    const FOLP: Place = { surface: 'foliage' };
    const z = 3.165;
    const cx = 5.52;
    // Window glass, oak frame, sill and mullions.
    rbox(parent, 1.32, 1.16, 0.03, 0.01, '#5f838a', cx, 1.7, z, GLASSP);
    rbox(parent, 1.56, 0.11, 0.1, 0.02, '#b9824f', cx, 2.33, z + 0.02, WOODP);
    rbox(parent, 1.56, 0.11, 0.1, 0.02, '#b9824f', cx, 1.07, z + 0.02, WOODP);
    for (const sx of [-0.725, 0.725]) rbox(parent, 0.11, 1.37, 0.1, 0.02, '#b9824f', cx + sx, 1.7, z + 0.02, WOODP);
    rbox(parent, 0.05, 1.16, 0.06, 0.012, '#b9824f', cx, 1.7, z + 0.04, WOODP);
    rbox(parent, 1.32, 0.05, 0.06, 0.012, '#b9824f', cx, 1.7, z + 0.04, WOODP);
    rbox(parent, 1.7, 0.07, 0.22, 0.02, '#9c6d3e', cx, 0.985, z + 0.09, WOODP);
    // Painted shutters with horizontal battens.
    for (const sx of [-0.97, 0.97]) {
      rbox(parent, 0.3, 1.34, 0.05, 0.02, '#2e6b63', cx + sx, 1.7, z + 0.035, PAINP);
      for (const by of [1.22, 1.7, 2.18]) rbox(parent, 0.26, 0.06, 0.024, 0.008, '#79aaa1', cx + sx, by, z + 0.068, PAINP);
    }
    // Timber flower box with leafy greens and blooms.
    rbox(parent, 1.52, 0.2, 0.22, 0.03, '#7a5335', cx, 0.84, z + 0.13, WOODP);
    rbox(parent, 1.44, 0.05, 0.26, 0.02, '#3d6f66', cx, 0.955, z + 0.13, PAINP);
    for (const bx of [cx - 0.55, cx + 0.55]) rbox(parent, 0.07, 0.18, 0.16, 0.02, '#6b432b', bx, 0.68, z + 0.09, WOODP);
    const bloomCols = ['#d98a86', '#e8c14c', '#f5efe0', '#b58bd1', '#e19555', '#f2b7b2'];
    for (let i = 0; i < 9; i++) {
      const fx = cx - 0.66 + i * 0.165;
      leaf(parent, 0.22, 0.1, i % 2 ? '#5f8a58' : '#739c64', fx, 1.0, z + 0.15, i * 1.3, 0.45, 0.7, FOLP);
      leaf(parent, 0.17, 0.08, i % 2 ? '#739c64' : '#4f7b4a', fx + 0.05, 0.985, z + 0.2, i * 1.9 + 0.7, 0.6, 1.0, FOLP);
      const col = bloomCols[i % bloomCols.length]!;
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        const pet = sph(parent, 1, col, fx + Math.cos(a) * 0.03, 1.06 + (i % 2) * 0.025, z + 0.18 + Math.sin(a) * 0.03, 8, 5, FOLP);
        pet.scale.set(0.032, 0.014, 0.05);
        pet.rotation.y = Math.PI / 2 - a;
      }
      sph(parent, 0.024, '#e8b84a', fx, 1.072 + (i % 2) * 0.025, z + 0.18, 8, 5, FOLP).scale.y = 0.7;
    }
  }

  /**
   * Pitched tiled roof for the shop (and the backroom when owned).
   * It closes the building from outside, shows on the title screen, and hides in the planner cut-away.
   */
  private buildRoofGroup(W: number, backOwned: boolean): THREE.Group {
    const g = new THREE.Group();
    const wallTop = SHOP_WALL_H;
    const tile = pbrMaterial(0x9c5a44, { surface: 'tile' });
    const tileDark = pbrMaterial(0x7c4534, { surface: 'tile' });
    const gableWall = pbrMaterial(0xecdcba, { surface: 'plaster', side: THREE.DoubleSide });
    const RIDGE = '#7a4333';
    const WOODP: Place = { surface: 'wood' };
    const TILEP: Place = { surface: 'tile' };

    const gableAlongX = (x0: number, x1: number, z0: number, z1: number, rise: number) => {
      const over = 0.42;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const halfD = (z1 - z0) / 2 + over;
      const slope = Math.hypot(halfD, rise);
      const ang = Math.atan2(rise, halfD);
      const span = x1 - x0 + over * 2;
      for (const sd of [-1, 1]) {
        const slopeMesh = new THREE.Mesh(new THREE.BoxGeometry(span, 0.14, slope + 0.04), sd > 0 ? tile : tileDark);
        slopeMesh.rotation.x = sd * ang;
        slopeMesh.position.set(cx, wallTop + rise / 2 - 0.02, cz + sd * halfD * 0.5);
        slopeMesh.castShadow = true;
        slopeMesh.receiveShadow = true;
        g.add(slopeMesh);
      }
      kbox(g, span + 0.04, 0.17, 0.3, RIDGE, cx, wallTop + rise + 0.05, cz, TILEP);
      // Fascia boards along both eaves and a slim gutter on the street side.
      for (const sd of [-1, 1]) {
        kbox(g, span, 0.16, 0.09, 0xf2e8d2, cx, wallTop - 0.01, cz + sd * halfD, WOODP);
      }
      // Gable end walls close the roof at both ends.
      const shape = new THREE.Shape();
      shape.moveTo(-halfD, 0);
      shape.lineTo(halfD, 0);
      shape.lineTo(0, rise);
      shape.closePath();
      for (const gx of [x0 - 0.085, x1 + 0.085]) {
        const end = new THREE.Mesh(new THREE.ShapeGeometry(shape), gableWall);
        end.rotation.y = Math.PI / 2;
        end.position.set(gx, wallTop, cz);
        end.castShadow = true;
        end.receiveShadow = true;
        g.add(end);
      }
    };

    const gableAlongZ = (x0: number, x1: number, z0: number, z1: number, rise: number) => {
      const over = 0.34;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const halfW = (x1 - x0) / 2 + over;
      const slope = Math.hypot(halfW, rise);
      const ang = Math.atan2(rise, halfW);
      const span = z1 - z0;
      for (const sd of [-1, 1]) {
        const slopeMesh = new THREE.Mesh(new THREE.BoxGeometry(slope + 0.04, 0.14, span), sd > 0 ? tile : tileDark);
        slopeMesh.rotation.z = -sd * ang;
        slopeMesh.position.set(cx + sd * halfW * 0.5, wallTop + rise / 2 - 0.02, cz);
        slopeMesh.castShadow = true;
        slopeMesh.receiveShadow = true;
        g.add(slopeMesh);
      }
      kbox(g, 0.3, 0.17, span, RIDGE, cx, wallTop + rise + 0.05, cz, TILEP);
      for (const sd of [-1, 1]) kbox(g, 0.09, 0.16, span, 0xf2e8d2, cx + sd * halfW, wallTop - 0.01, cz, WOODP);
      const shape = new THREE.Shape();
      shape.moveTo(-halfW, 0);
      shape.lineTo(halfW, 0);
      shape.lineTo(0, rise);
      shape.closePath();
      for (const gz of [z0, z1]) {
        const end = new THREE.Mesh(new THREE.ShapeGeometry(shape), gableWall);
        end.position.set(cx, wallTop, gz);
        end.castShadow = true;
        end.receiveShadow = true;
        g.add(end);
      }
    };

    gableAlongX(-4, -4 + W, -3, 3, 1.78);

    // Brick chimney with two terracotta pots, set on the rear roof slope.
    const chx = -4 + W * 0.7;
    const chz = -1.42;
    kbox(g, 0.66, 2.1, 0.54, '#b06a52', chx, 4.05, chz, { surface: 'concrete' });
    kbox(g, 0.78, 0.12, 0.66, '#8f5542', chx, 5.13, chz, { surface: 'concrete' });
    kbox(g, 0.72, 0.1, 0.6, '#9a5d47', chx, 4.6, chz, { surface: 'concrete' });
    for (const ox of [-0.16, 0.16]) {
      lathe(g, [[0.001, 0], [0.11, 0], [0.115, 0.32], [0.15, 0.4], [0.14, 0.44], [0.09, 0.44], [0.08, 0.36], [0.001, 0.34]], '#c47a5a', chx + ox, 5.18, chz, 16, { surface: 'ceramic' });
    }

    if (backOwned) gableAlongZ(-2, 3, -7, -3.02, 1.42);

    markShadows(g);
    return g;
  }

  private buildRooms(): void {
    this.disposeGroup(this.roomGroup);
    this.disposeGroup(this.wallsRoot);
    this.disposeGroup(this.ceilingGroup);
    this.disposeGroup(this.roofGroup);
    this.roomGroup = new THREE.Group();
    this.wallsRoot = new THREE.Group();
    this.ceilingGroup = new THREE.Group();
    this.roofGroup = null;
    this.tapGroup = null;
    this.signMesh = null;
    this.signPivot = null;
    this.expansionMesh = null;
    const floors: THREE.Mesh[] = [];
    const ceilings: THREE.Mesh[] = [];
    const st = this.core.state;
    const W = shopWidth(st);
    const expanded = st.upgrades.shopExpansion;
    const backOwned = st.upgrades.backroomDeed;
    const wallMat = pbrMaterial(0xecdcba, { surface: 'plaster' });
    const trimMat = pbrMaterial(0x9a8a6f, { surface: 'wood' });
    const woodMat = pbrMaterial(0xb77c45, { surface: 'wood' });

    const addWall = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.wallsRoot!.add(m);
      return m;
    };

    // Floors
    const shopFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(W, SHOP_H),
      texturedPbrMaterial('wood', woodTexture(), W / 2, 3, { envMapIntensity: 0.95, clearcoat: 0.3, clearcoatRoughness: 0.22 }),
    );
    shopFloor.rotation.x = -Math.PI / 2;
    shopFloor.position.set(-4 + W / 2, 0, 0);
    shopFloor.receiveShadow = true;
    floors.push(shopFloor);
    this.roomGroup.add(shopFloor);

    // ---------------- Shop walls ----------------
    const zSouth = 3 + WALL_T / 2;
    const zNorth = -3 - WALL_T / 2;
    const xWest = -4 - WALL_T / 2;
    const xEast = -4 + W + WALL_T / 2;

    // South wall with window and entry door gap at x in [-1, 0]
    const winX0 = -3.3;
    const winX1 = -1.65;
    const winY0 = 0.95;
    const winY1 = 2.35;
    // segment left of window
    addWall(winX0 - -4, SHOP_WALL_H, WALL_T, (-4 + winX0) / 2, SHOP_WALL_H / 2, zSouth);
    // below and above window
    addWall(winX1 - winX0, winY0, WALL_T, (winX0 + winX1) / 2, winY0 / 2, zSouth);
    addWall(winX1 - winX0, SHOP_WALL_H - winY1, WALL_T, (winX0 + winX1) / 2, (SHOP_WALL_H + winY1) / 2, zSouth);
    // segment between window and entry gap (x -1.65..-1)
    addWall(-1 - winX1, SHOP_WALL_H, WALL_T, (winX1 + -1) / 2, SHOP_WALL_H / 2, zSouth);
    // lintel above entry gap
    addWall(1, SHOP_WALL_H - 2.4, WALL_T, -0.5, (SHOP_WALL_H + 2.4) / 2, zSouth);
    // segment right of entry gap
    const rightW = -4 + W - 0;
    addWall(rightW, SHOP_WALL_H, WALL_T, rightW / 2, SHOP_WALL_H / 2, zSouth);
    // window glass + frame
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(winX1 - winX0, winY1 - winY0),
      glassMaterial(),
    );
    glass.rotation.y = Math.PI;
    glass.position.set((winX0 + winX1) / 2, (winY0 + winY1) / 2, 3.006);
    glass.renderOrder = 1;
    glass.userData.noShadow = true;
    this.roomGroup.add(glass);
    for (const fxp of [winX0, (winX0 + winX1) / 2, winX1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, winY1 - winY0 + 0.1, 0.1), trimMat);
      post.position.set(fxp, (winY0 + winY1) / 2, 3.0);
      this.roomGroup.add(post);
    }
    for (const fyp of [winY0, winY1]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(winX1 - winX0 + 0.12, 0.08, 0.12), trimMat);
      bar.position.set((winX0 + winX1) / 2, fyp, 3.0);
      this.roomGroup.add(bar);
    }
    // entry door posts
    for (const dpx of [-1, 0]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.4, 0.12), woodMat);
      post.position.set(dpx, 1.2, 3.0);
      this.roomGroup.add(post);
    }

    // North wall with shared back doorway gap x in [0, 1] (when backroom owned) or closed door
    addWall(4, SHOP_WALL_H, WALL_T, -2, SHOP_WALL_H / 2, zNorth); // x -4..0
    addWall(-4 + W - 1, SHOP_WALL_H, WALL_T, (1 + (-4 + W)) / 2, SHOP_WALL_H / 2, zNorth); // x 1..W-4
    addWall(1, SHOP_WALL_H - 2.3, WALL_T, 0.5, (SHOP_WALL_H + 2.3) / 2, zNorth); // lintel
    if (backOwned) {
      // open doorway posts
      for (const px of [0, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.3, 0.2), woodMat);
        post.position.set(px, 1.15, -3.0);
        this.roomGroup.add(post);
      }
    } else {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.94, 2.25, 0.1), pbrMaterial(0xa9713f, { surface: 'wood' }));
      door.position.set(0.5, 1.125, -3.0);
      this.roomGroup.add(door);
      const handle = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), pbrMaterial(0xe3c06a, { surface: 'metal' }));
      handle.position.set(0.18, 1.05, -2.93);
      this.roomGroup.add(handle);
      for (const py of [0.5, 1.45]) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.62, 0.03), pbrMaterial(0x976138, { surface: 'wood' }));
        panel.position.set(0.5, py, -2.93);
        this.roomGroup.add(panel);
      }
    }

    // West and east walls
    addWall(WALL_T, SHOP_WALL_H, SHOP_H, xWest, SHOP_WALL_H / 2, 0);
    addWall(WALL_T, SHOP_WALL_H, SHOP_H, xEast, SHOP_WALL_H / 2, 0);

    // Baseboards (single thin strip along visible walls)
    const baseSouth = new THREE.Mesh(new THREE.BoxGeometry(W - 0.3, 0.16, 0.05), trimMat);
    baseSouth.position.set(-4 + W / 2, 0.08, 2.99);
    this.roomGroup.add(baseSouth);
    const baseWest = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, SHOP_H - 0.2), trimMat);
    baseWest.position.set(-3.97, 0.08, 0);
    this.roomGroup.add(baseWest);
    const baseEast = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, SHOP_H - 0.2), trimMat);
    baseEast.position.set(-4 + W - 0.02, 0.08, 0);
    this.roomGroup.add(baseEast);

    // Ceiling
    const shopCeil = new THREE.Mesh(
      new THREE.PlaneGeometry(W, SHOP_H),
              pbrMaterial(0xf0e4cf, { surface: 'plaster', envMapIntensity: 0.5 }),
    );
    shopCeil.rotation.x = Math.PI / 2;
    shopCeil.position.set(-4 + W / 2, SHOP_WALL_H - 0.02, 0);
    shopCeil.castShadow = true;
    shopCeil.receiveShadow = false;
    ceilings.push(shopCeil);
    this.ceilingGroup.add(shopCeil);

    // Locked expansion panel (visible only in planner for shop when not owned)
    if (!expanded) {
      const exp = new THREE.Mesh(
        new THREE.PlaneGeometry(3, SHOP_H),
        new THREE.MeshBasicMaterial({
          map: expansionTexture(),
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      );
      exp.rotation.x = -Math.PI / 2;
      exp.position.set(4 + 1.5, 0.036, 0);
      exp.visible = false;
      exp.userData.noShadow = true;
      this.expansionMesh = exp;
      this.roomGroup.add(exp);
    }

    // ---------------- Backroom ----------------
    if (backOwned) {
      const backFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(5, 4),
        texturedPbrMaterial('tile', backFloorTexture(), 5 / 1.6, 4 / 1.6, { envMapIntensity: 0.8 }),
      );
      backFloor.rotation.x = -Math.PI / 2;
      backFloor.position.set(0.5, 0.006, -5);
      backFloor.receiveShadow = true;
      floors.push(backFloor);
      this.roomGroup.add(backFloor);

      // backroom outer walls (south wall is shared shop north wall with the doorway)
      addWall(WALL_T, SHOP_WALL_H, 4, -2 - WALL_T / 2, SHOP_WALL_H / 2, -5);
      addWall(WALL_T, SHOP_WALL_H, 4, 3 + WALL_T / 2, SHOP_WALL_H / 2, -5);
      addWall(5, SHOP_WALL_H, WALL_T, 0.5, SHOP_WALL_H / 2, -7 - WALL_T / 2);

      const backCeil = new THREE.Mesh(
        new THREE.PlaneGeometry(5, 4),
        pbrMaterial(0xefe7d9, { surface: 'plaster', envMapIntensity: 0.5 }),
      );
      backCeil.rotation.x = Math.PI / 2;
      backCeil.position.set(0.5, SHOP_WALL_H - 0.02, -5);
      backCeil.castShadow = true;
      backCeil.receiveShadow = false;
      ceilings.push(backCeil);
      this.ceilingGroup.add(backCeil);

      // baseboards in the backroom
      const bbNorth = new THREE.Mesh(new THREE.BoxGeometry(4.7, 0.16, 0.05), trimMat);
      bbNorth.position.set(0.5, 0.08, -6.99);
      this.roomGroup.add(bbNorth);
      const bbWest = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 3.7), trimMat);
      bbWest.position.set(-1.97, 0.08, -5);
      this.roomGroup.add(bbWest);
      const bbEast = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 3.7), trimMat);
      bbEast.position.set(2.97, 0.08, -5);
      this.roomGroup.add(bbEast);

      // Tap at BACK_TAP: a farmhouse sink cabinet with brass gooseneck faucet and cross handles.
      const tap = new THREE.Group();
      const tw = cellWorld('backroom', BACK_TAP.x, BACK_TAP.z);
      const tapW: Place = { surface: 'wood' };
      const tapP: Place = { surface: 'paint' };
      const tapM: Place = { surface: 'metal' };
      const tapC: Place = { surface: 'ceramic' };
      const tapF: Place = { surface: 'fabric' };
      rbox(tap, 0.84, 0.08, 0.72, 0.025, '#214f49', 0, 0.055, 0, tapP);
      rbox(tap, 0.8, 0.72, 0.68, 0.04, '#e8d8b6', 0, 0.45, 0, tapP);
      for (const x of [-0.37, 0.37]) rbox(tap, 0.07, 0.76, 0.72, 0.02, '#b9824f', x, 0.45, 0, tapW);
      for (const z of [-0.28, 0.28]) for (const x of [-0.33, 0.33]) rbox(tap, 0.1, 0.08, 0.1, 0.02, '#c9a35a', x, 0.04, z, tapM);
      // Paneled doors with brass pulls.
      for (const x of [-0.19, 0.19]) {
        rbox(tap, 0.35, 0.55, 0.035, 0.02, '#f3e8d0', x, 0.45, 0.335, tapP);
        rbox(tap, 0.26, 0.4, 0.018, 0.016, '#dcc9a5', x, 0.45, 0.36, tapP);
        sph(tap, 0.025, '#c9a35a', x + (x > 0 ? -0.13 : 0.13), 0.48, 0.385, 12, 10, tapM);
      }
      // Counter, apron sink and water surface.
      rbox(tap, 0.9, 0.065, 0.8, 0.022, '#c99761', 0, 0.825, 0, tapW);
      kbox(tap, 0.86, 0.016, 0.014, '#c9a35a', 0, 0.808, 0.4, tapM);
      rbox(tap, 0.68, 0.055, 0.58, 0.03, '#f5efe0', 0, 0.855, 0.02, tapC);
      rbox(tap, 0.57, 0.022, 0.47, 0.02, '#2f5b55', 0, 0.864, 0.02, { ...tapC, mat: { roughness: 0.2, clearcoat: 0.5 } });
      const water = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.4), waterMaterial());
      water.rotation.x = -Math.PI / 2;
      water.position.set(0, 0.877, 0.02);
      water.userData.noShadow = true;
      tap.add(water);
      // Brass gooseneck faucet.
      tube(tap, [[0, 0.86, -0.27], [0, 1.05, -0.27], [0, 1.24, -0.25], [0, 1.33, -0.15], [0, 1.33, -0.04], [0, 1.26, 0.02]], 0.026, '#c9a35a', tapM, 28, 10);
      kcyl(tap, 0.045, 0.055, 0.065, '#c9a35a', 0, 0.895, -0.27, 18, tapM);
      kcyl(tap, 0.035, 0.032, 0.045, '#b08a42', 0, 1.235, 0.02, 16, tapM);
      ring(tap, 0.028, 0.008, '#b08a42', 0, 1.218, 0.02, tapM, 6, 16);
      // Hot and cold cross handles.
      for (const s of [-1, 1]) {
        kcyl(tap, 0.04, 0.048, 0.07, '#c9a35a', s * 0.25, 0.895, -0.2, 16, tapM);
        kcyl(tap, 0.016, 0.016, 0.09, '#c9a35a', s * 0.25, 0.97, -0.2, 12, tapM);
        sph(tap, 0.036, s < 0 ? '#c5574b' : '#3e7d8a', s * 0.25, 0.975, -0.2, 12, 10, tapC);
        const h1 = kcyl(tap, 0.014, 0.014, 0.19, '#c9a35a', s * 0.25, 0.985, -0.2, 12, { ...tapM, rx: Math.PI / 2 });
        const h2 = kcyl(tap, 0.014, 0.014, 0.19, '#c9a35a', s * 0.25, 0.985, -0.2, 12, { ...tapM, rz: Math.PI / 2 });
        void h1;
        void h2;
        for (const zz of [-0.095, 0.095]) sph(tap, 0.025, '#e0bb6c', s * 0.25, 0.985, -0.2 + zz, 10, 8, tapM);
      }
      // Soap pump, sponge and hanging towel.
      lathe(tap, [[0.001, 0], [0.045, 0], [0.055, 0.02], [0.052, 0.13], [0.03, 0.16], [0.028, 0.2], [0.001, 0.2]], '#3e8279', 0.33, 0.86, -0.24, 18, tapC);
      tube(tap, [[0.33, 1.05, -0.24], [0.33, 1.09, -0.24], [0.38, 1.1, -0.24], [0.4, 1.085, -0.24]], 0.012, '#c9a35a', tapM, 10, 6);
      rbox(tap, 0.18, 0.045, 0.1, 0.018, '#e8c22e', -0.3, 0.897, 0.2, tapF);
      rbox(tap, 0.18, 0.016, 0.1, 0.008, '#5f8a58', -0.3, 0.925, 0.2, tapF);
      rbox(tap, 0.24, 0.38, 0.035, 0.02, '#efe1c5', -0.26, 0.64, 0.372, tapF);
      rbox(tap, 0.245, 0.035, 0.04, 0.012, '#3e8279', -0.26, 0.53, 0.376, tapF);
      rbox(tap, 0.245, 0.022, 0.04, 0.01, '#3e8279', -0.26, 0.78, 0.376, tapF);
      sph(tap, 0.026, '#c9a35a', -0.26, 0.85, 0.392, 12, 10, tapM);
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(0.4, 0.19),
        paperMaterial(textTexture(copy.world3d.tap, { bg: '#f6ecd8', fg: '#2e2921', size: 64 })),
      );
      label.position.set(0.2, 0.68, 0.368);
      label.userData.noShadow = true;
      tap.add(label);
      tap.position.set(tw.x, 0, tw.z);
      this.addContactShadow(tap, 0, 0.026, 0, 0.58, 0.52);
      tap.traverse((o) => {
        if (o instanceof THREE.Mesh) o.userData.hit = { type: 'tap' };
      });
      this.tapGroup = tap;
      this.roomGroup.add(tap);
    }

    // ---------------- Door sign (interactive) ----------------
    const signGroup = new THREE.Group();
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.5, 0.05),
      pbrMaterial(0x8a653f, { surface: 'wood' }),
    );
    board.castShadow = true;
    board.receiveShadow = true;
    signGroup.add(board);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(0.78, 0.42),
      paperMaterial(textTexture(copy.world3d.closed, { w: 384, h: 192, bg: '#f6ecd8', fg: '#3a3127', size: 84 })),
    );
    face.position.z = -0.034;
    face.rotation.y = Math.PI;
    face.userData.hit = { type: 'sign' };
    face.userData.noShadow = true;
    this.signMesh = face;
    signGroup.add(face);
    // Ceiling hanger rod above the sign.
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.46, 8), pbrMaterial(0x4d5c63, { surface: 'metal' }));
    rod.position.set(0, 0.45, 0);
    rod.castShadow = true;
    signGroup.add(rod);
    // Hangs on the wall right of the entry door, clear of the window curtains.
    signGroup.position.set(0.62, 2.08, 2.94);
    this.signPivot = signGroup;
    this.roomGroup.add(signGroup);
    this.signOpen = null;

    markShadows(this.roomGroup);
    for (const f of floors) {
      f.castShadow = false;
      f.receiveShadow = true;
    }
    for (const c of ceilings) {
      c.castShadow = true;
      c.receiveShadow = false;
    }

    this.dressRoom(this.wallsRoot, this.ceilingGroup, W, backOwned);
    if (expanded) this.dressExpansionFront(this.roomGroup);

    this.roofGroup = this.buildRoofGroup(W, backOwned);
    this.scene.add(this.wallsRoot);
    this.scene.add(this.roomGroup);
    this.scene.add(this.ceilingGroup);
    this.scene.add(this.roofGroup);
    this.roomSig = `${W}:${backOwned ? 1 : 0}`;
    this.updateRackVisibility();
  }

  private updateRackVisibility(): void {
    if (this.rackCups) this.rackCups.visible = true;
  }

  // ------------------------------------------------------------------
  // Planner grid and ghost
  // ------------------------------------------------------------------

  private rebuildGrid(): void {
    if (this.gridGroup) {
      this.scene.remove(this.gridGroup);
      this.gridGroup.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
          const m = o.material as THREE.Material | THREE.Material[];
          if (Array.isArray(m)) m.forEach((x) => x.dispose());
          else m.dispose();
        }
      });
    }
    const g = new THREE.Group();
    const room = this.planner.room;
    const dims = roomDims(this.core.state, room);
    const o = ORIGIN[room];
    const pts: number[] = [];
    for (let x = 0; x <= dims.w; x++) {
      pts.push(o.x + x, 0.044, o.z, o.x + x, 0.044, o.z + dims.h);
    }
    for (let z = 0; z <= dims.h; z++) {
      pts.push(o.x, 0.044, o.z + z, o.x + dims.w, 0.044, o.z + z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({
        color: 0x5d5344,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    g.add(lines);
    // highlight hovered cell
    const hl = new THREE.Mesh(
      new THREE.PlaneGeometry(0.94, 0.94),
      new THREE.MeshBasicMaterial({
        color: 0x3f8a48,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    hl.rotation.x = -Math.PI / 2;
    hl.position.set(0, 0.058, 0);
    hl.visible = false;
    this.ghostHighlight = hl;
    g.add(hl);
    g.visible = this.mode === 'planner';
    this.gridGroup = g;
    this.scene.add(g);
    this.gridSig = `${room}:${dims.w}x${dims.h}`;
  }

  private ensureGhost(type: ItemType | null, rot: number): void {
    const key = type ? `${type}:${rot}` : '';
    if (key === this.ghostKey) return;
    this.ghostKey = key;
    if (this.ghostGroup) {
      this.scene.remove(this.ghostGroup);
      this.ghostGroup.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
          const m = o.material as THREE.Material | THREE.Material[];
          if (Array.isArray(m)) m.forEach((x) => x.dispose());
          else m.dispose();
        }
      });
      this.ghostGroup = null;
    }
    if (!type) return;
    const { w, d } = footprintSize(type, rot as 0 | 1 | 2 | 3);
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0x3f8a48, transparent: true, opacity: 0.42, depthWrite: false });
    const box = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, 0.82, d - 0.08), mat);
    box.position.y = 0.43;
    g.add(box);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(w - 0.04, 0.88, d - 0.04)),
      new THREE.LineBasicMaterial({ color: 0x2f6b4a }),
    );
    edges.position.y = 0.44;
    g.add(edges);
    g.visible = false;
    this.ghostGroup = g;
    this.ghostMaterials = { mat, edges: edges.material as THREE.LineBasicMaterial };
    this.scene.add(g);
  }

  private ghostMaterials: { mat: THREE.MeshBasicMaterial; edges: THREE.LineBasicMaterial } | null = null;

  private updateGhostAppearance(): void {
    const valid = this.planner.ghostValid;
    if (this.ghostMaterials) {
      this.ghostMaterials.mat.color.set(valid ? 0x3f8a48 : 0xa3432a);
      this.ghostMaterials.edges.color.set(valid ? 0x2f6b4a : 0x7a2d1c);
    }
    if (this.ghostHighlight) {
      (this.ghostHighlight.material as THREE.MeshBasicMaterial).color.set(valid ? 0x3f8a48 : 0xa3432a);
    }
  }

  setPlannerState(next: PlannerState): void {
    const roomChanged = next.room !== this.planner.room;
    const prevMove = this.planner.moveUid;
    this.planner = { ...next };
    if (this.mode !== 'planner') return;
    if (roomChanged || !this.gridGroup) this.rebuildGrid();
    if (prevMove && prevMove !== next.moveUid) {
      const prev = this.itemVisuals.get(prevMove);
      if (prev) prev.group.visible = true;
    }
    if (next.moveUid) {
      const mv = this.itemVisuals.get(next.moveUid);
      if (mv) mv.group.visible = false;
    }
    this.ensureGhost(this.planner.ghostType, this.planner.ghostRot);
    this.updateGhostAppearance();
    this.positionGhostAndHighlight();
    if (this.expansionMesh) {
      this.expansionMesh.visible = this.planner.room === 'shop' && !this.core.state.upgrades.shopExpansion;
    }
    if (this.ghostGroup) this.ghostGroup.visible = this.ghostKey !== '' && this.hoverCell !== null;
    if (this.ghostHighlight) this.ghostHighlight.visible = this.planner.activeSelection && this.hoverCell !== null && this.ghostKey !== '';
  }

  setPlannerValidity(valid: boolean): void {
    this.planner.ghostValid = valid;
    this.updateGhostAppearance();
  }

  rotatePlannerView(dir: number): void {
    if (this.mode !== 'planner') return;
    this.camRot = (((this.camRot + dir * (Math.PI / 2)) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    this.updatePlannerCamera();
    this.postfx.reset();
  }

  private positionGhostAndHighlight(): void {
    const cell = this.hoverCell;
    const validCell =
      cell !== null &&
      cell.x >= 0 &&
      cell.z >= 0 &&
      cell.x < roomDims(this.core.state, this.planner.room).w &&
      cell.z < roomDims(this.core.state, this.planner.room).h;
    if (this.ghostGroup) {
      if (cell && validCell) {
        const w = cellWorld(this.planner.room, cell.x, cell.z);
        this.ghostGroup.position.set(w.x, 0, w.z);
        this.ghostGroup.visible = this.mode === 'planner' && this.ghostKey !== '';
      } else {
        this.ghostGroup.visible = false;
      }
    }
    if (this.ghostHighlight) {
      if (cell && validCell) {
        const w = cellWorld(this.planner.room, cell.x, cell.z);
        this.ghostHighlight.position.set(w.x, 0.058, w.z);
        this.ghostHighlight.visible = this.mode === 'planner' && this.planner.activeSelection && this.ghostKey !== '';
      } else {
        this.ghostHighlight.visible = false;
      }
    }
  }

  // ------------------------------------------------------------------
  // Dynamic visual sync
  // ------------------------------------------------------------------

  private clearDynamicVisuals(): void {
    this.removePaymentRoot();
    this.paymentSig = '';
    for (const v of this.itemVisuals.values()) this.scene.remove(v.group);
    this.itemVisuals.clear();
    for (const v of this.customerVisuals.values()) this.scene.remove(v.group);
    this.customerVisuals.clear();
    for (const b of this.boxVisuals) this.scene.remove(b.group);
    this.boxVisuals = [];
    if (this.rackCups) {
      this.scene.remove(this.rackCups);
      this.rackCups = null;
    }
    this.rackSig = '';
    for (const b of this.botVisuals.values()) this.scene.remove(b.group);
    this.botVisuals.clear();
    // Release any walkers that were bringing in customers from the previous shop.
    for (const p of this.pendingArrivals.values()) {
      p.arrivalUid = null;
      p.doorStage = 0;
      if (p.mode === 'arrive' || p.mode === 'enter') p.mode = 'walk';
    }
    this.pendingArrivals.clear();
    this.knownCustomerUids.clear();
  }

  private placeItemGroup(group: THREE.Group, item: { room: RoomId; x: number; z: number; rot: number; type: ItemType }): void {
    const { w, d } = footprintSize(item.type, item.rot as 0 | 1 | 2 | 3);
    const cw = cellWorld(item.room, item.x + (w - 1) / 2, item.z + (d - 1) / 2);
    group.position.set(cw.x, 0, cw.z);
    let yaw = -item.rot * (Math.PI / 2);
    if (item.type === 'chair') {
      // A chair always faces the table it is pushed up against.
      const table = this.core.state.items.find(
        (o) => o.type === 'table' && o.room === item.room && Math.abs(o.x - item.x) + Math.abs(o.z - item.z) === 1,
      );
      if (table) yaw = Math.atan2(table.x - item.x, table.z - item.z);
    }
    group.rotation.y = yaw;
  }

  private itemLocalToWorld(item: { room: RoomId; x: number; z: number; rot: number; type: ItemType }, lx: number, ly: number, lz: number): THREE.Vector3 {
    const { w, d } = footprintSize(item.type, item.rot as 0 | 1 | 2 | 3);
    const cw = cellWorld(item.room, item.x + (w - 1) / 2, item.z + (d - 1) / 2);
    const a = -item.rot * (Math.PI / 2);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    return new THREE.Vector3(cw.x + lx * cos + lz * sin, ly, cw.z - lx * sin + lz * cos);
  }

  // ------------------------------------------------------------------
  // Diegetic checkout visuals
  // ------------------------------------------------------------------

  setPaymentView(view: PaymentView | null): void {
    this.payView = view;
    this.paymentSig = '';
    this.invalidateAim();
    if (view) {
      const p = this.core.runtime.payment;
      if (p) this.beginPaymentFocus(p.cashierUid);
    } else {
      this.endPaymentFocus();
      this.payDrawer = null;
      this.payDrawerSeen = false;
    }
  }

  /** Frame the register from the cashier side and free the cursor for direct clicks. */
  private beginPaymentFocus(cashierUid: string): void {
    if (this.focusUid === cashierUid) return;
    const item = this.core.itemByUid(cashierUid);
    if (!item || item.type !== 'cashier') return;
    const pose = this.cashierFocusPose(item);
    if (!pose) return;
    this.focusUid = cashierUid;
    this.focusPose = pose;
    this.focusHoverKey = '';
    this.focusHoverCache = null;
    this.focusPointer.active = false;
    this.keys.clear();
    this.exitLock();
    this.canvas.style.cursor = 'default';
    this.invalidateAim();
  }

  private endPaymentFocus(): void {
    if (!this.focusUid) return;
    this.focusUid = null;
    this.focusHoverKey = '';
    this.focusHoverCache = null;
    this.focusPointer.active = false;
    this.canvas.style.cursor = 'default';
  }

  // ------------------------------------------------------------------
  // First-person station minigames
  // ------------------------------------------------------------------

  startMini(kind: Mini3DKind, stationUid: string, opts: Omit<Mini3DOptions, 'steady'>): boolean {
    const item = this.core.itemByUid(stationUid);
    const visual = this.itemVisuals.get(stationUid);
    if (!item || !visual) return false;
    const pose = this.miniFocusPose(item, kind);
    if (!pose) return false;
    if (this.mini) {
      this.mini.destroy();
      this.mini = null;
    }
    this.endPaymentFocus();
    const { w, d } = footprintSize(item.type, item.rot as 0 | 1 | 2 | 3);
    const cw = cellWorld(item.room, item.x + (w - 1) / 2, item.z + (d - 1) / 2);
    const yaw = -item.rot * (Math.PI / 2);
    this.mini = new Minigame3D(
      this.scene,
      this.camera,
      this.canvas,
      visual.group,
      kind,
      { x: cw.x, z: cw.z, yaw },
      { ...opts, steady: !!this.core.state.upgrades.steadyHands },
    );
    this.miniUid = stationUid;
    this.postfx.reset();
    this.focusUid = stationUid;
    this.focusPose = pose;
    this.focusHoverKey = '';
    this.focusHoverCache = null;
    this.focusPointer.active = false;
    this.keys.clear();
    this.exitLock();
    this.canvas.style.cursor = 'default';
    this.invalidateAim();
    return true;
  }

  cancelMini(): void {
    if (this.mini) {
      this.mini.destroy();
      this.mini = null;
    }
    this.miniUid = null;
    this.endPaymentFocus();
    this.postfx.reset();
  }

  isMiniActive(): boolean {
    return this.mini !== null;
  }

  /** Release a warm plume of steam from a tea bar's teapot after a successful brew. */
  brewSteam(barUid: string): void {
    const item = this.core.itemByUid(barUid);
    if (!item || item.type !== 'teabar') return;
    const spout = this.itemLocalToWorld(item, 0.285, 1.17, -0.27);
    if (!this.steamTex) {
      this.steamTex = canvasTexture('steam-puff', 64, 64, (ctx, w, h) => {
        const gr = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        gr.addColorStop(0, 'rgba(255,250,240,0.95)');
        gr.addColorStop(0.45, 'rgba(255,250,240,0.5)');
        gr.addColorStop(1, 'rgba(255,250,240,0)');
        ctx.fillStyle = gr;
        ctx.fillRect(0, 0, w, h);
      });
    }
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.steamTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        color: 0xfff8ee,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 4;
      this.scene.add(sprite);
      this.steamPuffs.push({
        sprite,
        age: 0,
        delay: i * 0.1,
        life: 1.5 + Math.random() * 0.7,
        vx: 0.06 + Math.random() * 0.11,
        vy: 0.3 + Math.random() * 0.14,
        vz: (Math.random() - 0.5) * 0.07,
        baseX: spout.x,
        baseY: spout.y,
        baseZ: spout.z,
        seed: Math.random() * 6,
      });
    }
  }

  private updateSteam(dt: number): void {
    if (this.steamPuffs.length === 0) return;
    for (let i = this.steamPuffs.length - 1; i >= 0; i--) {
      const p = this.steamPuffs[i]!;
      p.age += dt;
      if (p.age < p.delay) continue;
      const t = (p.age - p.delay) / p.life;
      if (t >= 1) {
        this.scene.remove(p.sprite);
        (p.sprite.material as THREE.SpriteMaterial).dispose();
        this.steamPuffs.splice(i, 1);
        continue;
      }
      p.sprite.visible = true;
      const rise = t * p.vy * 1.8;
      p.sprite.position.set(
        p.baseX + t * t * p.vx * 3 + Math.sin(t * 5 + p.seed) * 0.025,
        p.baseY + rise,
        p.baseZ + t * p.vz * 2 + Math.sin(t * 4 + p.seed * 1.7) * 0.022,
      );
      const sc = 0.075 + t * 0.27;
      p.sprite.scale.set(sc, sc, 1);
      (p.sprite.material as THREE.SpriteMaterial).opacity = Math.sin(Math.PI * t) * 0.55;
    }
  }

  miniKey(code: string, down: boolean, repeat: boolean): void {
    if (this.mini) this.mini.key(code, down, repeat);
  }

  private miniFocusPose(
    item: { room: RoomId; x: number; z: number; rot: number; type: ItemType },
    kind: Mini3DKind,
  ): { pos: THREE.Vector3; yaw: number; pitch: number } | null {
    const f = MINI_FOCUS[kind];
    const look = this.itemLocalToWorld(item, f.look[0], f.look[1], f.look[2]);
    const offX = f.cam[0] - f.look[0];
    const offY = f.cam[1] - f.look[1];
    const offZ = Math.abs(f.cam[2] - f.look[2]);
    // Prefer the station's front (-z); if that side is a wall or blocked, frame from +z.
    for (const side of [-1, 1]) {
      for (const k of [1, 0.8, 0.62]) {
        const cam = this.itemLocalToWorld(
          item,
          f.look[0] + offX * k,
          f.look[1] + offY * k,
          f.look[2] + side * offZ * k,
        );
        if (!this.canStand(cam.x, cam.z)) continue;
        const dx = look.x - cam.x;
        const dy = look.y - cam.y;
        const dz = look.z - cam.z;
        const h = Math.hypot(dx, dz);
        if (h < 1e-4) continue;
        return { pos: cam, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, h) };
      }
    }
    // Last resort: use the front framing even if it lands near a wall.
    const cam = this.itemLocalToWorld(item, f.cam[0], f.cam[1], f.cam[2]);
    const dx = look.x - cam.x;
    const dy = look.y - cam.y;
    const dz = look.z - cam.z;
    const h = Math.hypot(dx, dz);
    if (h < 1e-4) return null;
    return { pos: cam, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, h) };
  }

  private cashierFocusPose(item: { room: RoomId; x: number; z: number; rot: number; type: ItemType }): { pos: THREE.Vector3; yaw: number; pitch: number } | null {
    const { w, d } = footprintSize(item.type, item.rot as 0 | 1 | 2 | 3);
    const cw = cellWorld(item.room, item.x + (w - 1) / 2, item.z + (d - 1) / 2);
    const yaw = -item.rot * (Math.PI / 2);
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const local = (lx: number, ly: number, lz: number) =>
      new THREE.Vector3(cw.x + lx * cos + lz * sin, ly, cw.z - lx * sin + lz * cos);
    // A fixed, slightly raised checkout view: the register screen, scanned items,
    // the change dish and the popped-out card or bill all stay in frame.
    const cam = local(0.02, 1.62, -1.32);
    const look = local(0.0, 0.93, -0.02);
    const dx = look.x - cam.x;
    const dy = look.y - cam.y;
    const dz = look.z - cam.z;
    const h = Math.hypot(dx, dz);
    if (h < 1e-4) return null;
    return { pos: cam, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, h) };
  }

  private updateFocus(dt: number): void {
    if (this.focusUid) {
      this.focusBlend = Math.min(1, this.focusBlend + dt / 0.3);
    } else if (this.focusPose) {
      this.focusBlend = Math.max(0, this.focusBlend - dt / 0.22);
      if (this.focusBlend <= 0) {
        this.focusPose = null;
        this.focusBlend = 0;
      }
    }
  }

  isFocusActive(): boolean {
    return this.focusUid !== null;
  }

  getFocusPointer(): { x: number; y: number } | null {
    return this.focusUid && this.focusPointer.active
      ? { x: this.focusPointer.x, y: this.focusPointer.y }
      : null;
  }

  private updateFocusPointer(clientX: number, clientY: number): void {
    this.focusPointer.x = clientX;
    this.focusPointer.y = clientY;
    this.focusPointer.active = true;
    this.invalidateAim();
  }

  flashRegisterPaid(cashierUid: string, total: number): void {
    this.paidFlashes.set(cashierUid, { total, until: performance.now() + 1800 });
    this.invalidateAim();
  }

  private payPlane(w: number, h: number): THREE.PlaneGeometry {
    const key = `${w.toFixed(3)}x${h.toFixed(3)}`;
    let g = this.payPlaneCache.get(key);
    if (!g) {
      g = new THREE.PlaneGeometry(w, h);
      this.payPlaneCache.set(key, g);
    }
    return g;
  }

  private payLabelPlane(parent: THREE.Object3D, w: number, h: number, tex: THREE.Texture, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
    const m = new THREE.Mesh(this.payPlane(w, h), paperMaterial(tex));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.userData.noShadow = true;
    m.castShadow = false;
    m.receiveShadow = false;
    parent.add(m);
    return m;
  }

  private payCheckSprite(): THREE.Sprite {
    const tex = canvasTexture('pay-checked', 128, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#3f8f62';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 56, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f6f0df';
      ctx.lineWidth = 9;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(34, 66);
      ctx.lineTo(55, 87);
      ctx.lineTo(95, 42);
      ctx.stroke();
    });
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(0.135, 0.135, 1);
    sp.renderOrder = 6;
    return sp;
  }

  private payGlowSprite(w: number, h: number): THREE.Sprite {
    const tex = canvasTexture('pay-glow', 128, 128, (ctx, cw, ch) => {
      ctx.clearRect(0, 0, cw, ch);
      const gr = ctx.createRadialGradient(cw / 2, ch / 2, 4, cw / 2, ch / 2, 62);
      gr.addColorStop(0, 'rgba(255,228,163,0.55)');
      gr.addColorStop(0.55, 'rgba(255,214,132,0.2)');
      gr.addColorStop(1, 'rgba(255,214,132,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, cw, ch);
    });
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.name = 'pay-glow';
    sp.scale.set(w, h, 1);
    sp.userData.glowBase = { w, h };
    sp.renderOrder = 2;
    return sp;
  }

  private paymentUnits(p: PaymentRuntime): { kind: 'tea' | 'pack'; pack?: PackId; amount: number; label: string }[] {
    const units: { kind: 'tea' | 'pack'; pack?: PackId; amount: number; label: string }[] = [];
    for (const l of p.items) {
      const n = Math.max(1, l.qty);
      const unitAmount = Math.round(l.amount / n);
      for (let i = 0; i < n; i++) {
        units.push({
          kind: l.kind,
          pack: l.pack,
          amount: unitAmount,
          label: l.kind === 'tea' ? copy.payment.teaName : copy.packNames[l.pack ?? 'gentle'],
        });
      }
    }
    return units;
  }

  private billTexture(bill: number): THREE.Texture {
    const label = copy.payment.key(bill);
    const words = bill >= 2000 ? 'TWENTY DOLLARS' : bill >= 1000 ? 'TEN DOLLARS' : 'FIVE DOLLARS';
    return canvasTexture(`pay-bill:${bill}`, 512, 256, (ctx, w, h) => {
      const base = bill >= 2000 ? '#86ab80' : bill >= 1000 ? '#8aa7b4' : '#adb384';
      const deep = bill >= 2000 ? '#4c7252' : bill >= 1000 ? '#4f6c78' : '#687348';
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = deep;
      ctx.lineWidth = 14;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.strokeStyle = '#f0e4c2';
      ctx.lineWidth = 4;
      ctx.strokeRect(28, 28, w - 56, h - 56);
      // Wavy security lines.
      ctx.strokeStyle = 'rgba(240,228,194,0.3)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.moveTo(150 + i * 22, 40);
        ctx.bezierCurveTo(110 + i * 30, 100, 400 - i * 24, 150, 150 + i * 20, 216);
        ctx.stroke();
      }
      // Corner medallions.
      for (const [cx, cy] of [[70, 70], [w - 70, 70], [70, h - 70], [w - 70, h - 70]] as [number, number][]) {
        ctx.fillStyle = '#f0e4c2';
        ctx.beginPath();
        ctx.arc(cx, cy, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = deep;
        ctx.font = "700 24px Georgia, 'Times New Roman', serif";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, cx, cy + 2);
      }
      // Bank name across the top.
      ctx.fillStyle = deep;
      ctx.font = "700 22px Georgia, 'Times New Roman', serif";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('HARBOR BANK', w / 2, 50);
      // Central vignette with the denomination.
      ctx.fillStyle = '#f6efd9';
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, 106, 66, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = deep;
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.fillStyle = deep;
      ctx.font = "700 78px Georgia, 'Times New Roman', serif";
      ctx.fillText(label, w / 2, h / 2 - 4);
      // Denomination words and serial number along the bottom.
      ctx.fillStyle = deep;
      ctx.font = "700 21px Arial, sans-serif";
      ctx.fillText(words, w / 2, h - 48);
      ctx.fillStyle = 'rgba(64,85,74,0.75)';
      ctx.font = "600 12px Arial, sans-serif";
      ctx.fillText(`HB ${String(bill).padStart(4, '0')} 4182`, w / 2, h - 30);
    });
  }

  private cardFaceTexture(): THREE.Texture {
    return canvasTexture('pay-card-face', 480, 300, (ctx, w, h) => {
      const roundRect = (x: number, y: number, rw: number, rh: number, r: number) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + rw - r, y);
        ctx.quadraticCurveTo(x + rw, y, x + rw, y + r);
        ctx.lineTo(x + rw, y + rh - r);
        ctx.quadraticCurveTo(x + rw, y + rh, x + rw - r, y + rh);
        ctx.lineTo(x + r, y + rh);
        ctx.quadraticCurveTo(x, y + rh, x, y + rh - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
      };
      // Deep blue card stock with a soft diagonal sheen.
      const gr = ctx.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, '#16233f');
      gr.addColorStop(0.52, '#223a63');
      gr.addColorStop(1, '#101b33');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.055)';
      ctx.beginPath();
      ctx.moveTo(0, 190);
      ctx.lineTo(w, 40);
      ctx.lineTo(w, 110);
      ctx.lineTo(0, 260);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(120,180,255,0.06)';
      ctx.beginPath();
      ctx.moveTo(0, 250);
      ctx.lineTo(w, 100);
      ctx.lineTo(w, 140);
      ctx.lineTo(0, 290);
      ctx.closePath();
      ctx.fill();
      // Bank name and card type.
      ctx.fillStyle = '#f3ead6';
      ctx.font = "700 30px Georgia, 'Times New Roman', serif";
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('HARBOR BANK', 40, 50);
      ctx.fillStyle = '#a9c4e8';
      ctx.font = "700 18px Arial, sans-serif";
      ctx.textAlign = 'right';
      ctx.fillText('CREDIT', w - 40, 50);
      // EMV chip.
      ctx.fillStyle = '#d9b25e';
      roundRect(40, 88, 62, 46, 8);
      ctx.fill();
      ctx.strokeStyle = '#a9843a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(40, 111);
      ctx.lineTo(102, 111);
      ctx.moveTo(66, 88);
      ctx.lineTo(66, 134);
      ctx.moveTo(82, 88);
      ctx.lineTo(82, 134);
      ctx.stroke();
      // Contactless symbol.
      ctx.strokeStyle = '#cfe0f7';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.arc(122, 111, i * 12, -0.62, 0.62);
        ctx.stroke();
      }
      // Card number.
      ctx.fillStyle = '#e8eef8';
      ctx.font = "600 30px 'Courier New', monospace";
      ctx.textAlign = 'left';
      ctx.fillText('4821  5590  0731  4182', 40, 188);
      // Expiry and card holder.
      ctx.fillStyle = '#93a9c7';
      ctx.font = "600 13px Arial, sans-serif";
      ctx.fillText('VALID THRU', 40, 236);
      ctx.fillText('CARD HOLDER', 200, 236);
      ctx.fillStyle = '#e8eef8';
      ctx.font = "700 22px Arial, sans-serif";
      ctx.fillText('09/29', 40, 260);
      ctx.fillText('A. MORGAN', 200, 260);
      // Payment network mark: two overlapping circles and a name.
      ctx.fillStyle = 'rgba(224,90,78,0.92)';
      ctx.beginPath();
      ctx.arc(394, 250, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(240,184,74,0.92)';
      ctx.beginPath();
      ctx.arc(422, 250, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#dbe6f5';
      ctx.font = "700 16px Arial, sans-serif";
      ctx.textAlign = 'center';
      ctx.fillText('NOVA', 408, 286);
      // Small hologram tile and a thin gold edge.
      ctx.fillStyle = 'rgba(200,220,245,0.55)';
      roundRect(w - 84, 150, 42, 30, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(201,164,92,0.85)';
      ctx.lineWidth = 4;
      roundRect(6, 6, w - 12, h - 12, 18);
      ctx.stroke();
    });
  }

  private packLabelTexture(pack: PackId | undefined, amount: number): THREE.Texture {
    const id = pack ?? 'gentle';
    return canvasTexture(`pay-pack:${id}:${amount}`, 256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#f5edda';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#b89b64';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, w - 6, h - 6);
      ctx.fillStyle = '#2f2a22';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = "700 32px Georgia, 'Times New Roman', serif";
      ctx.fillText(copy.packNames[id].toUpperCase(), w / 2, 42);
      ctx.font = "700 32px Arial, sans-serif";
      ctx.fillStyle = '#6b4a2c';
      ctx.fillText(fmtCents(amount), w / 2, 88);
    });
  }

  private buildRegisterScreen(): THREE.Mesh {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 336;
    const ctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = screenMaterial(tex);
    const m = new THREE.Mesh(this.payPlane(CASHIER_REG.screenW, CASHIER_REG.screenH), mat);
    m.name = 'reg-screen';
    // Mounted on the cashier-facing side of the register head.
    m.position.set(0, 0, CASHIER_REG.screenLocalZ);
    m.rotation.y = Math.PI;
    m.castShadow = false;
    m.receiveShadow = false;
    m.userData.noShadow = true;
    m.userData.payCanvas = canvas;
    m.userData.payCtx = ctx;
    m.userData.payTex = tex;
    m.userData.paySig = '';
    return m;
  }

  private drawRegisterScreen(mesh: THREE.Mesh, top: string, big: string, sub: string, tone: 'idle' | 'scan' | 'pay' | 'ok'): void {
    const sig = `${tone}|${top}|${big}|${sub}`;
    if (mesh.userData.paySig === sig) return;
    mesh.userData.paySig = sig;
    const canvas = mesh.userData.payCanvas as HTMLCanvasElement;
    const ctx = mesh.userData.payCtx as CanvasRenderingContext2D;
    const tex = mesh.userData.payTex as THREE.CanvasTexture;
    const w = canvas.width;
    const h = canvas.height;
    const idle = tone === 'idle';
    const ok = tone === 'ok';
    const pay = tone === 'pay';
    const bg = idle ? '#f6eedb' : ok ? '#10352a' : pay ? '#17283a' : '#12231f';
    const band = idle ? '#eadfc6' : ok ? '#0b2a21' : pay ? '#101c29' : '#0d1a17';
    const ink = idle ? '#332b20' : ok ? '#c4f7d5' : '#f6f0df';
    const accent = idle ? '#8f6b34' : ok ? '#8fe3b0' : '#e9c97a';
    const soft = idle ? '#6a563a' : ok ? '#9fd8b3' : '#a9c8be';
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    // Header band with brand row.
    ctx.fillStyle = band;
    ctx.fillRect(0, 0, w, 46);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 46, w, 3);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = accent;
    ctx.font = "700 19px Arial, sans-serif";
    ctx.fillText('TEA SHOP', 26, 24);
    ctx.textAlign = 'right';
    ctx.fillStyle = soft;
    ctx.font = "600 16px Arial, sans-serif";
    ctx.fillText('REGISTER', w - 26, 24);
    // Soft diagonal glass sheen over the content.
    ctx.fillStyle = idle ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.045)';
    ctx.beginPath();
    ctx.moveTo(0, 49);
    ctx.lineTo(w * 0.56, 49);
    ctx.lineTo(w * 0.3, h - 10);
    ctx.lineTo(0, h - 10);
    ctx.closePath();
    ctx.fill();
    ctx.textAlign = 'center';
    if (top) {
      ctx.fillStyle = accent;
      ctx.font = "700 32px Georgia, 'Times New Roman', serif";
      ctx.fillText(top, w / 2, 92);
    }
    let size = idle ? 122 : 106;
    ctx.font = `700 ${size}px Georgia, 'Times New Roman', serif`;
    while (ctx.measureText(big).width > w - 88 && size > 40) {
      size -= 6;
      ctx.font = `700 ${size}px Georgia, 'Times New Roman', serif`;
    }
    ctx.fillStyle = ink;
    ctx.fillText(big, w / 2, top ? 172 : 162);
    if (sub) {
      // Pill badge behind the status line.
      ctx.font = "700 27px Arial, sans-serif";
      const tw = Math.min(w - 80, ctx.measureText(sub).width + 54);
      ctx.fillStyle = ok ? 'rgba(143,227,176,0.16)' : 'rgba(233,201,122,0.14)';
      ctx.beginPath();
      ctx.roundRect(w / 2 - tw / 2, h - 82, tw, 44, 22);
      ctx.fill();
      ctx.fillStyle = soft;
      ctx.fillText(sub, w / 2, h - 60);
    }
    // Footer strip: status dots and a small cup mark.
    ctx.fillStyle = idle ? 'rgba(143,107,52,0.28)' : 'rgba(233,201,122,0.24)';
    ctx.fillRect(24, h - 26, w - 48, 2);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = ok ? '#7be0a0' : idle ? 'rgba(143,107,52,0.5)' : i === 0 ? '#e9c97a' : 'rgba(233,201,122,0.25)';
      ctx.beginPath();
      ctx.arc(34 + i * 20, h - 14, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = idle ? 'rgba(143,107,52,0.65)' : 'rgba(233,201,122,0.65)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(w - 40, h - 18, 6, 0, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w - 52, h - 18);
    ctx.lineTo(w - 30, h - 18);
    ctx.stroke();
    // Rounded inner border.
    ctx.strokeStyle = idle ? '#b89b64' : '#c9a45c';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(5, 5, w - 10, h - 10, 14);
    ctx.stroke();
    tex.needsUpdate = true;
  }

  private syncRegisterScreens(st: GameCore['state'], rt: GameCore['runtime']): void {
    const p = rt.payment;
    const now = performance.now();
    for (const item of st.items) {
      if (item.type !== 'cashier') continue;
      const vis = this.itemVisuals.get(item.uid);
      if (!vis) continue;
      let screen = vis.group.getObjectByName('reg-screen') as THREE.Mesh | undefined;
      if (!screen) {
        const head = new THREE.Group();
        // Same mounting as the register head inside the Cashier model, facing the cashier.
        head.position.set(
          CASHIER_REG.baseX,
          CASHIER_REG.topY + CASHIER_REG.headLocalY,
          CASHIER_REG.baseZ + CASHIER_REG.headLocalZ,
        );
        head.rotation.x = CASHIER_REG.headRotX;
        screen = this.buildRegisterScreen();
        head.add(screen);
        vis.group.add(head);
      }
      let top = '';
      let big = '';
      let sub = '';
      let tone: 'idle' | 'scan' | 'pay' | 'ok' = 'idle';
      if (item.modules.autoCashier) {
        big = copy.world3d.auto;
      } else if (p && p.cashierUid === item.uid) {
        const view = this.payView && this.payView.paymentId === p.id
          ? this.payView
          : { paymentId: p.id, cashTaken: false, tray: [], cardTapped: false };
        const units = this.paymentUnits(p);
        const scanned = units.reduce((sum, u, i) => sum + (p.scanned.includes(i) ? u.amount : 0), 0);
        const allScanned = p.scanned.length >= p.unitCount;
        if (!allScanned) {
          top = 'SCANNING';
          big = fmtCents(scanned);
          sub = `${p.scanned.length} OF ${p.unitCount} ${p.unitCount === 1 ? 'ITEM' : 'ITEMS'}`;
          tone = 'scan';
        } else if (p.method === 'card') {
          if (view.cardTapped) {
            top = 'CARD';
            big = 'APPROVED';
            sub = fmtCents(p.total);
            tone = 'ok';
          } else {
            top = 'TOTAL';
            big = fmtCents(p.total);
            sub = 'TAP CARD';
            tone = 'pay';
          }
        } else if (!view.cashTaken) {
          top = 'TOTAL';
          big = fmtCents(p.total);
          sub = `TAKE ${fmtCents(p.bill)}`;
          tone = 'pay';
        } else {
          const traySum = view.tray.reduce((a, b) => a + b, 0);
          const remaining = Math.max(0, p.changeDue - traySum);
          if (p.changeDue === 0) {
            top = 'CASH';
            big = 'PAID';
            sub = fmtCents(p.total);
            tone = 'ok';
          } else if (remaining <= 0) {
            top = 'CHANGE';
            big = 'PAID';
            sub = fmtCents(p.total);
            tone = 'ok';
          } else {
            top = 'CHANGE DUE';
            big = fmtCents(remaining);
            sub = `OF ${fmtCents(p.changeDue)}`;
            tone = 'scan';
          }
        }
      } else {
        const flash = this.paidFlashes.get(item.uid);
        if (flash && now < flash.until) {
          top = 'SALE';
          big = 'PAID';
          sub = fmtCents(flash.total);
          tone = 'ok';
        } else {
          if (flash) this.paidFlashes.delete(item.uid);
          big = copy.world3d.pay;
        }
      }
      this.drawRegisterScreen(screen, top, big, sub, tone);
    }
  }

  private removePaymentRoot(): void {
    if (this.paymentRoot) {
      this.scene.remove(this.paymentRoot);
      this.paymentRoot = null;
    }
    this.heldPivot = null;
    this.payDrawer = null;
  }

  private syncPayment(rt: GameCore['runtime']): void {
    const p = rt.payment;
    const view = p
      ? this.payView && this.payView.paymentId === p.id
        ? this.payView
        : { paymentId: p.id, cashTaken: false, tray: [], cardTapped: false }
      : null;
    const sig = p && view
      ? [
          p.id,
          p.cashierUid,
          p.method,
          p.total,
          p.bill,
          p.unitCount,
          p.scanned.join(','),
          p.items.map((l) => `${l.kind}:${l.pack ?? ''}:${l.qty}:${l.amount}`).join(';'),
          view.cashTaken ? 1 : 0,
          view.cardTapped ? 1 : 0,
          view.tray.join(','),
        ].join('|')
      : 'none';
    if (sig === this.paymentSig) return;
    this.paymentSig = sig;
    this.removePaymentRoot();
    if (p && view) {
      const root = this.buildPaymentRoot(p, view);
      this.paymentRoot = root;
      this.scene.add(root);
      this.heldPivot = (root.getObjectByName('held-pivot') as THREE.Group | undefined) ?? null;
      if (this.heldPivot) {
        this.heldBase.copy(this.heldPivot.position);
        this.heldSpawnAt = this.elapsed;
      }
    }
  }

  private updatePaymentMotion(): void {
    if (this.payDrawer) {
      if (this.reduceMotion) {
        this.payDrawer.position.z = 0;
      } else {
        this.payDrawer.position.z += (0 - this.payDrawer.position.z) * 0.2;
        if (Math.abs(this.payDrawer.position.z) < 0.0005) this.payDrawer.position.z = 0;
      }
    }
    if (!this.heldPivot || !this.paymentRoot) return;
    const cam = this.camera.position;
    this.heldPivot.updateWorldMatrix(true, false);
    this.tmpV.setFromMatrixPosition(this.heldPivot.matrixWorld);
    this.heldPivot.rotation.y = Math.atan2(cam.x - this.tmpV.x, cam.z - this.tmpV.z) - this.paymentRoot.rotation.y;
    if (this.reduceMotion) {
      this.heldPivot.position.y = this.heldBase.y;
      this.heldPivot.rotation.z = 0;
      this.heldPivot.scale.setScalar(1);
    } else {
      this.heldPivot.position.y = this.heldBase.y + Math.sin(this.elapsed * 2.4) * 0.012;
      this.heldPivot.rotation.z = Math.sin(this.elapsed * 2.0) * 0.045;
      // Quick pop-in with a soft overshoot so the new card or bill catches the eye.
      const age = Math.max(0, this.elapsed - this.heldSpawnAt);
      const t = Math.min(1, age / 0.3);
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const ease = 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
      this.heldPivot.scale.setScalar(0.55 + 0.45 * ease);
    }
    const glow = this.heldPivot.getObjectByName('pay-glow') as THREE.Sprite | undefined;
    if (glow) {
      const mat = glow.material as THREE.SpriteMaterial;
      const hovered = this.focusHoverCache?.type === 'pay-card' || this.focusHoverCache?.type === 'pay-cash';
      const goal = hovered ? 1 : 0.62;
      mat.opacity += (goal - mat.opacity) * 0.18;
      const base = glow.userData.glowBase as { w: number; h: number } | undefined;
      if (base) {
        const pulse = this.reduceMotion ? 1 : 1 + Math.sin(this.elapsed * 2.2) * 0.025;
        const beat = hovered ? 1.08 : 1;
        glow.scale.set(base.w * pulse * beat, base.h * pulse * beat, 1);
      }
    }
  }

  private heldBillPivot(root: THREE.Group, bill: number): void {
    const pivot = new THREE.Group();
    pivot.name = 'held-pivot';
    // Presented beside the register on the cashier side, clear of the card reader.
    pivot.position.set(-0.47, 1.31, -0.31);
    root.add(pivot);
    const g = new THREE.Group();
    g.userData.hit = { type: 'pay-cash' } as WorldHit;
    pivot.add(g);
    // Soft halo sits behind the note; it never cuts through the card art.
    const glow = this.payGlowSprite(0.52, 0.34);
    glow.position.set(0, 0, -0.028);
    g.add(glow);
    rbox(g, 0.36, 0.18, 0.016, 0.008, '#4f7252', 0, 0, 0, { surface: 'paint', cast: false, receive: false });
    rbox(g, 0.368, 0.188, 0.01, 0.008, '#c9a35a', 0, 0, -0.004, { surface: 'metal', cast: false, receive: false });
    const face = this.payLabelPlane(g, 0.345, 0.168, this.billTexture(bill), 0, 0, 0.009);
    face.material = screenMaterial(this.billTexture(bill));
  }

  private heldCardPivot(root: THREE.Group): void {
    const pivot = new THREE.Group();
    pivot.name = 'held-pivot';
    // Presented beside the register on the cashier side, clear of the card reader.
    pivot.position.set(-0.47, 1.31, -0.31);
    root.add(pivot);
    const g = new THREE.Group();
    g.userData.hit = { type: 'pay-card' } as WorldHit;
    pivot.add(g);
    // Soft halo sits behind the card; it never cuts through the card art.
    const glow = this.payGlowSprite(0.5, 0.32);
    glow.position.set(0, 0, -0.028);
    g.add(glow);
    rbox(g, 0.3, 0.1875, 0.016, 0.014, '#16233f', 0, 0, 0, { surface: 'ceramic', cast: false, receive: false });
    rbox(g, 0.308, 0.195, 0.01, 0.014, '#c9a35a', 0, 0, -0.004, { surface: 'metal', cast: false, receive: false });
    const face = this.payLabelPlane(g, 0.285, 0.176, this.cardFaceTexture(), 0, 0, 0.0105);
    face.material = screenMaterial(this.cardFaceTexture());
  }

  private buildCashDrawer(root: THREE.Group, p: PaymentRuntime, tray: number[]): void {
    const wood: Place = { surface: 'wood' };
    // The drawer body slides out from under the counter lip toward the cashier (-Z).
    const dr = new THREE.Group();
    dr.name = 'cash-drawer';
    dr.position.z = this.payDrawerSeen ? 0 : 0.24;
    this.payDrawerSeen = true;
    this.payDrawer = dr;
    root.add(dr);
    rbox(dr, 0.66, 0.055, 0.29, 0.018, '#3b2c23', 0, 0.685, -0.45, wood);
    rbox(dr, 0.6, 0.012, 0.23, 0.006, '#2e4c40', 0, 0.718, -0.455, { surface: 'fabric', cast: false });
    rbox(dr, 0.012, 0.02, 0.23, 0.004, '#2b211a', -0.1, 0.727, -0.455, wood);
    rbox(dr, 0.012, 0.02, 0.23, 0.004, '#2b211a', 0.1, 0.727, -0.455, wood);
    rbox(dr, 0.58, 0.02, 0.012, 0.004, '#2b211a', 0, 0.727, -0.459, wood);
    rbox(dr, 0.72, 0.19, 0.04, 0.014, '#f0e3cb', 0, 0.665, -0.6, { surface: 'paint' });
    rbox(dr, 0.16, 0.024, 0.022, 0.008, '#c9a45c', 0, 0.665, -0.625, { surface: 'metal' });
    rbox(dr, 0.72, 0.03, 0.06, 0.012, '#c89f62', 0, 0.765, -0.6, wood);
    rbox(dr, 0.03, 0.11, 0.28, 0.008, '#3b2c23', -0.335, 0.7, -0.45, wood);
    rbox(dr, 0.03, 0.11, 0.28, 0.008, '#3b2c23', 0.335, 0.7, -0.45, wood);

    const slots: [number, number, number, number, string, string][] = [
      [1, -0.2, -0.405, 0.018, '#8f5a3a', '#c98a5f'],
      [5, 0, -0.405, 0.022, '#8e989c', '#c2cbcd'],
      [10, 0.2, -0.405, 0.019, '#9ba5a8', '#d3dbdc'],
      [25, -0.2, -0.515, 0.024, '#a2acaf', '#dde4e4'],
      [100, 0, -0.515, 0.028, '#b58c3c', '#e2c070'],
      [500, 0.2, -0.515, 0.04, '#7fa57b', '#d7e5c9'],
    ];
    const hitMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const flatRz = Math.PI;
    for (const [value, x, z, r, dark, light] of slots) {
      if (value === 500) {
        rbox(dr, 0.14, 0.006, 0.065, 0.004, dark, x, 0.731, z, { surface: 'paint', cast: false });
        rbox(dr, 0.115, 0.002, 0.04, 0.002, light, x, 0.735, z, { surface: 'paint', cast: false });
        const lbl = this.payLabelPlane(
          dr,
          0.07,
          0.028,
          textTexture(copy.payment.key(500), { w: 128, h: 56, bg: '#f4ead4', fg: '#3c6e4e', size: 34, bold: true, border: '#b89b64' }),
          x,
          0.7375,
          z,
          -Math.PI / 2,
          0,
          flatRz,
        );
        lbl.userData.noShadow = true;
      } else {
        kcyl(dr, r, r, 0.008, dark, x, 0.729, z, 20, { surface: 'metal', mat: { metalness: 0.75, roughness: 0.34 }, cast: false });
        kcyl(dr, r * 0.72, r * 0.72, 0.002, light, x, 0.734, z, 20, { surface: 'metal', mat: { metalness: 0.7, roughness: 0.3 }, cast: false });
      }
      const label = copy.payment.key(value);
      const tag = this.payLabelPlane(
        dr,
        0.07,
        0.028,
        textTexture(label, { w: 128, h: 56, bg: '#f4ead4', fg: '#2e2921', size: 34, bold: true, border: '#b89b64' }),
        x,
        0.739,
        z - 0.045,
        -Math.PI / 2,
        0,
        flatRz,
      );
      tag.userData.noShadow = true;
      const hit = kbox(dr, 0.175, 0.03, 0.088, hitMat, x, 0.758, z, { cast: false, receive: false, noShadow: true });
      hit.userData.hit = { type: 'pay-change', value } as WorldHit;
    }

    // Change dish waiting on the counter for the selected pieces, on the cashier side.
    const cx = -0.29;
    const cz = -0.06;
    lathe(root, [[0.001, 0], [0.06, 0], [0.085, 0.008], [0.105, 0.02], [0.108, 0.028], [0.1, 0.032], [0.075, 0.022], [0.001, 0.02]], '#f2ead8', cx, 0.955, cz, 24, { surface: 'ceramic' });
    ring(root, 0.102, 0.005, '#c9a45c', cx, 0.982, cz, { surface: 'metal' }, 6, 24);
    // A small card by the dish tells the player what goes there.
    this.payLabelPlane(
      root,
      0.1,
      0.036,
      textTexture('CHANGE', { w: 160, h: 64, bg: '#f4ead4', fg: '#5b4529', size: 28, bold: true }),
      cx,
      0.987,
      cz - 0.132,
      -Math.PI / 2,
      0,
      flatRz,
    );
    const trayColors: Record<number, [string, string]> = {
      1: ['#8f5a3a', '#c98a5f'],
      5: ['#8e989c', '#c2cbcd'],
      10: ['#9ba5a8', '#d3dbdc'],
      25: ['#a2acaf', '#dde4e4'],
      100: ['#b58c3c', '#e2c070'],
      500: ['#7fa57b', '#d7e5c9'],
    };
    tray.forEach((value, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4) % 2;
      const layer = Math.floor(i / 8);
      const px = cx + (col - 1.5) * 0.032;
      const pz = cz + (row === 0 ? -0.018 : 0.018);
      const py = 0.974 + layer * 0.007;
      const [dark, light] = trayColors[value] ?? trayColors[25]!;
      if (value === 500) {
        rbox(root, 0.055, 0.004, 0.028, 0.002, dark, px, py + 0.004, pz, { surface: 'paint', cast: false });
      } else {
        kcyl(root, 0.015, 0.015, 0.006, dark, px, py + 0.004, pz, 16, { surface: 'metal', cast: false });
        kcyl(root, 0.0105, 0.0105, 0.002, light, px, py + 0.008, pz, 16, { surface: 'metal', cast: false });
      }
    });
    if (tray.length > 0) {
      const clearHit = kbox(root, 0.24, 0.026, 0.22, hitMat, cx, 1.02, cz, { cast: false, receive: false, noShadow: true });
      clearHit.userData.hit = { type: 'pay-clear-change' } as WorldHit;
    }
    void p;
  }

  private buildPaymentRoot(p: PaymentRuntime, view: PaymentView): THREE.Group {
    const root = new THREE.Group();
    const reg = this.core.itemByUid(p.cashierUid);
    if (reg) this.placeItemGroup(root, reg);
    const units = this.paymentUnits(p);
    const allScanned = p.scanned.length >= p.unitCount;
    const ceramic: Place = { surface: 'ceramic' };
    const paint: Place = { surface: 'paint' };

    // Counter items to scan on the cashier side of the register. Once cash is taken they are bagged and cleared away.
    if (!view.cashTaken) {
      const n = Math.max(1, units.length);
      for (let i = 0; i < n; i++) {
        const u = units[i];
        if (!u) continue;
        const scanned = p.scanned.includes(i);
        const x = 0.095 + (i - (n - 1) / 2) * 0.135;
        const z = -0.28;
        if (u.kind === 'tea') {
          const group = new THREE.Group();
          group.position.set(x, 0.955, z);
          root.add(group);
          lathe(group, [[0.001, 0], [0.072, 0], [0.092, 0.012], [0.088, 0.02], [0.068, 0.014], [0.001, 0.014]], '#f4ecda', 0, 0, 0, 20, ceramic);
          ring(group, 0.088, 0.004, '#c9a45c', 0, 0.018, 0, { surface: 'metal' }, 6, 20);
          lathe(group, [[0.001, 0.018], [0.036, 0.018], [0.058, 0.04], [0.064, 0.122], [0.056, 0.125], [0.048, 0.052], [0.031, 0.03], [0.001, 0.03]], '#f7f0e1', 0, 0, 0, 20, ceramic);
          kcyl(group, 0.051, 0.048, 0.008, '#9c5a2b', 0, 0.134, 0, 18, { surface: 'ceramic' });
          tube(group, [[0.06, 0.088, 0], [0.086, 0.086, 0], [0.087, 0.058, 0], [0.057, 0.048, 0]], 0.009, '#f7f0e1', ceramic, 8, 7);
          if (!scanned) {
            group.traverse((o) => {
              if (o instanceof THREE.Mesh) o.userData.hit = { type: 'pay-item', unit: i } as WorldHit;
            });
          } else {
            const chk = this.payCheckSprite();
            chk.position.set(x, 1.15, z);
            root.add(chk);
          }
        } else {
          const color = PACKS[u.pack ?? 'gentle'].color;
          const group = new THREE.Group();
          group.position.set(x, 0.95, z);
          root.add(group);
          rbox(group, 0.112, 0.14, 0.082, 0.012, color, 0, 0.07, 0, { surface: 'fabric' });
          rbox(group, 0.116, 0.028, 0.086, 0.008, '#e7d9bc', 0, 0.112, 0, { surface: 'fabric', cast: false });
          // Label faces the cashier.
          this.payLabelPlane(group, 0.094, 0.044, this.packLabelTexture(u.pack, u.amount), 0, 0.064, -0.0435, 0, Math.PI);
          if (!scanned) {
            group.traverse((o) => {
              if (o instanceof THREE.Mesh) o.userData.hit = { type: 'pay-item', unit: i } as WorldHit;
            });
          } else {
            const chk = this.payCheckSprite();
            chk.position.set(x, 1.165, z);
            root.add(chk);
          }
        }
      }
    }

    if (!allScanned) return root;

    if (p.method === 'card') {
      if (!view.cardTapped) this.heldCardPivot(root);
      return root;
    }
    if (!view.cashTaken) {
      this.heldBillPivot(root, p.bill);
      return root;
    }
    this.buildCashDrawer(root, p, view.tray);
    void paint;
    return root;
  }

  private makeOrderSprite(orderId: number): THREE.Sprite {
    const tex = canvasTexture(`order-label:${orderId}`, 128, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#fffaf0';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 54, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2e2921';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.fillStyle = '#2e2921';
      ctx.font = "700 68px Georgia, 'Times New Roman', serif";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(orderId), w / 2, h / 2 + 3);
    });
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sprite.scale.set(0.46, 0.46, 1);
    sprite.position.y = 1.86;
    return sprite;
  }

  private makeCupMesh(): THREE.Group {
    return buildRackCup().clone(true) as THREE.Group;
  }

  private sync(force = false, dt = 0): void {
    const core = this.core;
    const st = core.state;
    const rt = core.runtime;

    // Rebuild rooms if shape changed
    const W = shopWidth(st);
    const sig = `${W}:${st.upgrades.backroomDeed ? 1 : 0}`;
    if (sig !== this.roomSig || !this.roomGroup) {
      this.buildRooms();
      this.buildRoomsAfter();
    }

    // Sign texture when phase changes
    const isOpen = st.phase === 'open';
    if (this.signOpen !== isOpen) {
      this.signOpen = isOpen;
      if (this.signMesh) {
        this.signMesh.material = paperMaterial(
          isOpen
            ? textTexture(copy.world3d.open, { w: 384, h: 192, bg: '#2f6b5e', fg: '#fffaf0', size: 88 })
            : textTexture(copy.world3d.closed, { w: 384, h: 192, bg: '#f6ecd8', fg: '#3a3127', size: 80 }),
        );
      }
    }

    // Items
    const seenItems = new Set<string>();
    for (const item of st.items) {
      seenItems.add(item.uid);
      let vis = this.itemVisuals.get(item.uid);
      const itemSig = itemVisualSignature(item);
      if (vis && !force && vis.signature === itemSig) {
        // position update not needed unless moved; keep cheap
        this.placeItemGroup(vis.group, item);
        continue;
      }
      if (vis) {
        this.scene.remove(vis.group);
        vis = undefined;
      }
      const built = buildItem(item);
      this.placeItemGroup(built.group, item);
      built.group.visible = !(this.mode === 'planner' && this.planner.moveUid === item.uid);
      this.scene.add(built.group);
      this.itemVisuals.set(item.uid, { group: built.group, signature: built.signature });
    }
    for (const [uid, vis] of this.itemVisuals) {
      if (!seenItems.has(uid)) {
        this.scene.remove(vis.group);
        this.itemVisuals.delete(uid);
      }
    }
    this.syncRegisterScreens(st, rt);
    // Hide moved item & hide rugs under floors? no
    if (this.mode === 'planner' && this.planner.moveUid) {
      const mv = this.itemVisuals.get(this.planner.moveUid);
      if (mv) mv.group.visible = false;
    }

    // Rack cups (pickup rack on tea bars)
    const rackSig = rt.pickupRack.map((c) => `${c.orderId}:${c.auto ? 1 : 0}:${c.barUid}`).join('|');
    if (rackSig !== this.rackSig || force) {
      this.rackSig = rackSig;
      if (this.rackCups) {
        this.scene.remove(this.rackCups);
        this.rackCups = null;
      }
      if (rt.pickupRack.length > 0) {
        const group = new THREE.Group();
        const bars = new Map(st.items.filter((i) => i.type === 'teabar').map((i) => [i.uid, i]));
        let fallback = st.items.find((i) => i.type === 'teabar');
        const used = new Map<string, number>();
        for (const cup of rt.pickupRack) {
          const bar = bars.get(cup.barUid) ?? fallback;
          if (!bar) continue;
          const idx = used.get(bar.uid) ?? 0;
          used.set(bar.uid, idx + 1);
          const cg = this.makeCupMesh();
          const worldPos = this.itemLocalToWorld(bar, -0.24 + (idx % 4) * 0.16, 0.66, 0.41);
          cg.position.copy(worldPos);
          cg.traverse((o) => {
            if (o instanceof THREE.Mesh) o.userData.hit = { type: 'cup', orderId: cup.orderId };
          });
          group.add(cg);
        }
        if (group.children.length > 0) {
          this.rackCups = group;
          this.scene.add(group);
        }
      }
    }

    this.syncPayment(rt);

    // Customers
    const seenCust = new Set<string>();
    let seatMap: Map<string, SeatInfo> | null = null;
    const getSeat = (key: string): SeatInfo | undefined => {
      if (!seatMap) seatMap = new Map(seatList(st, st.items).map((x) => [x.key, x]));
      return seatMap.get(key);
    };
    for (const c of rt.customers) {
      seenCust.add(c.uid);
      if (!this.knownCustomerUids.has(c.uid)) {
        this.knownCustomerUids.add(c.uid);
        // Customers walk in from the street instead of popping in at the door.
        if (this.mode === 'play' && this.assignWalkerToCustomer(c.uid)) continue;
      }
      if (this.pendingArrivals.has(c.uid)) continue;
      const seated = (c.state === 'seated' || c.state === 'drinking') && c.seatKey !== null;
      const seat = seated && c.seatKey ? getSeat(c.seatKey) : undefined;
      let vis = this.customerVisuals.get(c.uid);
      if (vis && vis.seated !== seated) {
        // Swap between standing and seated poses while keeping the order label.
        if (vis.label) vis.label.removeFromParent();
        this.scene.remove(vis.group);
        const nextGroup = buildCustomer(c.colorIndex, seated);
        nextGroup.userData.hit = { type: 'customer', uid: c.uid };
        if (vis.label) nextGroup.add(vis.label);
        this.scene.add(nextGroup);
        vis.group = nextGroup;
        vis.seated = seated;
        vis.rig = seated ? null : customerRig(nextGroup);
        vis.walk = 0;
        vis.phase = 0;
        vis.vx = NaN;
        vis.vz = NaN;
      }
      if (!vis) {
        const group = buildCustomer(c.colorIndex, seated);
        group.userData.hit = { type: 'customer', uid: c.uid };
        const sprite = this.makeOrderSprite(c.orderId ?? 1);
        sprite.visible = false;
        group.add(sprite);
        this.scene.add(group);
        vis = {
          group,
          colorIndex: c.colorIndex,
          label: sprite,
          labelOrder: null,
          lastX: c.x,
          lastZ: c.z,
          facing: 0,
          seated,
          rig: seated ? null : customerRig(group),
          phase: 0,
          walk: 0,
          seed: ((c.uid.charCodeAt(0) || 0) % 7) * 0.9 + c.colorIndex,
          vx: NaN,
          vz: NaN,
        };
        this.customerVisuals.set(c.uid, vis);
      }
      const cellPos = cellWorld('shop', c.x, c.z);
      let px = cellPos.x;
      let pz = cellPos.z;
      if (seat) {
        // Seated customers rest on the cushion/bench at the seat center.
        const sp = cellWorld('shop', seat.ax, seat.az);
        px = sp.x;
        pz = sp.z;
      }
      // Simulation ticks at 10 Hz, so ease the drawn position toward the logical
      // cell position every frame. This removes the stop-start stepping.
      if (!Number.isFinite(vis.vx)) {
        vis.vx = px;
        vis.vz = pz;
      }
      const ox = vis.vx;
      const oz = vis.vz;
      const jump = Math.hypot(px - ox, pz - oz);
      if (seat || jump > 1.2 || dt <= 0) {
        vis.vx = px;
        vis.vz = pz;
      } else if (jump > 0.0005) {
        const k = 1 - Math.exp(-dt * 12);
        vis.vx += (px - vis.vx) * k;
        vis.vz += (pz - vis.vz) * k;
      }
      vis.group.position.set(vis.vx, 0, vis.vz);
      const dx = c.x - vis.lastX;
      const dz = c.z - vis.lastZ;
      const stepDist = Math.hypot(dx, dz);
      const moving = stepDist > 0.002;
      if (moving) {
        vis.lastX = c.x;
        vis.lastZ = c.z;
      }
      const vmdx = vis.vx - ox;
      const vmdz = vis.vz - oz;
      const vSpeed = dt > 0 ? Math.hypot(vmdx, vmdz) / dt : 0;
      const speed = Math.min(vSpeed, 2.4);
      const walking = !seat && speed > 0.2;
      let targetFacing = vis.facing;
      if (seat) {
        targetFacing = Math.atan2(seat.fx, seat.fz);
      } else if (speed > 0.12) {
        targetFacing = Math.atan2(vmdx, vmdz);
      } else if (c.path.length === 0) {
        const regUid = c.queueCashierUid ?? c.cashierUid;
        if ((c.state === 'queue' || c.state === 'paying' || c.state === 'autoPaying') && regUid) {
          const reg = this.core.itemByUid(regUid);
          if (reg) {
            const rc = itemCenter(reg);
            const rp = cellWorld('shop', rc.x, rc.z);
            targetFacing = Math.atan2(rp.x - vis.vx, rp.z - vis.vz);
          }
        } else if (c.state === 'browsing' && c.shelfUid) {
          const shelf = this.core.itemByUid(c.shelfUid);
          if (shelf) {
            const sc = itemCenter(shelf);
            const sp = cellWorld('shop', sc.x, sc.z);
            targetFacing = Math.atan2(sp.x - vis.vx, sp.z - vis.vz);
          }
        }
      }
      if (seat) {
        vis.facing = targetFacing;
      } else {
        // Ease turning so corner cuts and idles never snap the model around.
        let diff = targetFacing - vis.facing;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        vis.facing += diff * (dt > 0 ? Math.min(1, dt * (walking ? 10 : 6)) : 1);
      }
      vis.group.rotation.y = vis.facing;
      // Walk cycle: swing limbs from the rig pivots, bob and lean the body.
      vis.walk += ((walking ? 1 : 0) - vis.walk) * (dt > 0 ? Math.min(1, dt * 9) : 0);
      if (walking && dt > 0) vis.phase += speed * dt * 5.0;
      if (vis.rig) {
        const w = vis.walk;
        const swing = Math.sin(vis.phase) * w;
        vis.rig.legL.rotation.x = -swing * 0.5;
        vis.rig.legR.rotation.x = swing * 0.5;
        vis.rig.armL.rotation.x = swing * 0.36;
        vis.rig.armR.rotation.x = -swing * 0.36;
        const idle = 1 - w;
        vis.rig.root.position.y =
          -Math.abs(Math.sin(vis.phase)) * 0.024 * w + Math.sin(this.elapsed * 1.7 + vis.seed) * 0.006 * idle;
        vis.rig.root.rotation.x = 0.055 * w;
        vis.rig.root.rotation.z =
          Math.sin(vis.phase) * 0.022 * w + Math.sin(this.elapsed * 1.1 + vis.seed) * 0.01 * idle;
      }
      // Order number label only while seated with a waiting order
      const order = c.orderId !== null ? rt.orders.find((o) => o.id === c.orderId) : undefined;
      const show = c.state === 'seated' && order !== undefined && order.state === 'waiting';
      if (vis.label) {
        vis.label.visible = show && order !== undefined;
        vis.label.position.y = seated ? 1.98 : 1.86;
        if (show && order && vis.labelOrder !== order.id) {
          vis.labelOrder = order.id;
          const oldMat = vis.label.material as THREE.SpriteMaterial;
          oldMat.map?.dispose();
          oldMat.map = canvasTexture(`order-label:${order.id}`, 128, 128, (ctx, w, h) => {
            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = '#fffaf0';
            ctx.beginPath();
            ctx.arc(w / 2, h / 2, 54, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#2e2921';
            ctx.lineWidth = 7;
            ctx.stroke();
            ctx.fillStyle = '#2e2921';
            ctx.font = "700 68px Georgia, 'Times New Roman', serif";
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(order.id), w / 2, h / 2 + 3);
          });
          oldMat.needsUpdate = true;
        }
      }
    }
    for (const [uid, vis] of this.customerVisuals) {
      if (!seenCust.has(uid)) {
        this.scene.remove(vis.group);
        if (vis.label) {
          const m = vis.label.material as THREE.SpriteMaterial;
          m.map?.dispose();
          m.dispose();
        }
        this.customerVisuals.delete(uid);
      }
    }

    // Boxes on the delivery mat
    const seenBox = new Set<number>();
    const matPos = cellWorld('shop', DELIVERY_MAT.x, DELIVERY_MAT.z);
    st.boxes.forEach((box, idx) => {
      seenBox.add(box.id);
      let vis = this.boxVisuals.find((b) => b.boxId === box.id);
      if (!vis) {
        const g = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(0.55, 0.4, 0.5),
          pbrMaterial(0xc99a64, { surface: 'wood' }),
        );
        body.position.y = 0.2;
        g.add(body);
        const tape = new THREE.Mesh(
          new THREE.BoxGeometry(0.56, 0.03, 0.13),
          pbrMaterial(0xe8d7b0, { surface: 'paint' }),
        );
        tape.position.y = 0.405;
        g.add(tape);
        const label = new THREE.Mesh(
          new THREE.PlaneGeometry(0.22, 0.16),
          paperMaterial(textTexture(copy.world3d.box, { bg: '#f8f0de', fg: '#5d4a32', size: 64 })),
        );
        label.position.set(0.1, 0.22, 0.258);
        label.userData.noShadow = true;
        g.add(label);
        const shadow = this.addContactShadow(g, 0, 0.004, 0, 0.36, 0.32);
        shadow.userData.hit = undefined;
        g.traverse((o) => {
          if (o instanceof THREE.Mesh) o.userData.hit = { type: 'box', boxId: box.id };
        });
        markShadows(g);
        this.scene.add(g);
        vis = { group: g, boxId: box.id, popTimer: 0 };
        this.boxVisuals.push(vis);
      }
      const layer = idx % 3;
      const stack = Math.floor(idx / 3);
      vis.group.position.set(matPos.x + (layer - 1) * 0.06 + stack * 0.04, 0.02 + stack * 0.4, matPos.z + (layer === 1 ? 0.05 : 0));
      vis.group.rotation.y = (box.id * 0.7) % 1.2 - 0.6;
    });
    for (let i = this.boxVisuals.length - 1; i >= 0; i--) {
      if (!seenBox.has(this.boxVisuals[i].boxId)) {
        this.scene.remove(this.boxVisuals[i].group);
        this.boxVisuals.splice(i, 1);
      }
    }

    // Bots (docks show an idle bot before the first open)
    const dockItems = st.items.filter(
      (i) => i.type === 'stockbot' || i.type === 'serverbot' || i.type === 'gardenbot',
    );
    const seenBots = new Set<string>();
    for (const dock of dockItems) {
      seenBots.add(dock.uid);
      const kind = dock.type as 'stockbot' | 'serverbot' | 'gardenbot';
      let vis = this.botVisuals.get(dock.uid);
      if (vis && vis.kind !== kind) {
        this.scene.remove(vis.group);
        vis = undefined;
      }
      if (!vis) {
        const group = buildBot(kind);
        this.scene.add(group);
        vis = { group, kind, vx: NaN, vz: NaN };
        this.botVisuals.set(dock.uid, vis);
      }
      const b = rt.bots[dock.uid];
      if (b) {
        const p = cellWorld(b.room, b.x, b.z);
        if (!Number.isFinite(vis.vx) || Math.hypot(p.x - vis.vx, p.z - vis.vz) > 1.2) {
          vis.vx = p.x;
          vis.vz = p.z;
        } else {
          const k = dt > 0 ? 1 - Math.exp(-dt * 12) : 1;
          vis.vx += (p.x - vis.vx) * k;
          vis.vz += (p.z - vis.vz) * k;
        }
        vis.group.position.set(vis.vx, 0, vis.vz);
        const path = b.path;
        if (path.length > 0 && (b.state === 'moving' || b.state === 'working')) {
          const n = path[0];
          const pw = cellWorld(b.room, n.x, n.z);
          const ang = Math.atan2(pw.x - p.x, pw.z - p.z);
          if (Number.isFinite(ang)) vis.group.rotation.y = ang;
        }
      } else {
        const p = cellWorld(dock.room, dock.x, dock.z);
        vis.vx = p.x;
        vis.vz = p.z;
        vis.group.position.set(p.x, 0.1, p.z);
        vis.group.rotation.y = -dock.rot * (Math.PI / 2);
      }
    }
    for (const [uid, vis] of this.botVisuals) {
      if (!seenBots.has(uid)) {
        this.scene.remove(vis.group);
        this.botVisuals.delete(uid);
      }
    }

    // Planner ghost validity position
    if (this.mode === 'planner') {
      const plan = this.planner;
      if (plan.ghostType) {
        this.ensureGhost(plan.ghostType, plan.ghostRot);
      } else {
        this.ensureGhost(null, 0);
      }
      this.positionGhostAndHighlight();
      if (this.ghostGroup) this.ghostGroup.visible = this.ghostKey !== '' && this.hoverCell !== null;
      if (this.ghostHighlight) this.ghostHighlight.visible = plan.activeSelection && this.hoverCell !== null && this.ghostKey !== '';
    }
  }

  private buildRoomsAfter(): void {
    if (this.planner.room === 'backroom' && !this.core.state.upgrades.backroomDeed) {
      this.planner.room = 'shop';
    }
    if (this.mode === 'planner') {
      this.rebuildGrid();
    }
    this.applyModeVisuals();
  }

  // ------------------------------------------------------------------
  // Player controls
  // ------------------------------------------------------------------

  private resetPlayer(): void {
    this.player.x = -0.5;
    this.player.z = 2.1;
    this.player.yaw = 0;
    this.player.pitch = -0.06;
    this.keys.clear();
  }

  requestLock(): void {
    if (this.mode !== 'play' || !this.inputEnabled || this.locked || this.focusUid) return;
    this.lockFailed = false;
    try {
      const anyCanvas = this.canvas as HTMLCanvasElement & { requestPointerLock?: () => void | Promise<void> };
      if (typeof anyCanvas.requestPointerLock !== 'function') {
        this.lockFailed = true;
        return;
      }
      const res = anyCanvas.requestPointerLock();
      if (res && typeof (res as Promise<void>).catch === 'function') {
        (res as Promise<void>).catch(() => {
          // The pointerlockerror event handles real denials. If no event fires,
          // the next click still falls back to look-by-drag when unlocked.
          this.lockFailed = true;
        });
      }
    } catch {
      this.lockFailed = true;
    }
  }

  exitLock(): void {
    if (document.pointerLockElement === this.canvas) {
      try {
        document.exitPointerLock();
      } catch {
        // ignore
      }
    }
    this.locked = false;
  }

  onPointerUnlock(): void {
    this.hadLock = true;
  }

  // ------------------------------------------------------------------
  // Street life: pedestrians walking past, and customers walking in
  // ------------------------------------------------------------------

  private initPedestrians(): void {
    const specs: [Pedestrian['side'], number, number, number][] = [
      ['near', -6.4, 1, 1.12],
      ['near', -2.1, -1, 0.96],
      ['near', 2.4, 1, 1.2],
      ['near', 6.8, -1, 1.04],
      ['far', -7.6, 1, 1.1],
      ['far', -0.4, -1, 0.98],
      ['far', 7.2, 1, 1.16],
    ];
    for (const [side, x, dir, speed] of specs) {
      this.addPedestrian(side, x, dir, speed);
    }
  }

  private addPedestrian(side: Pedestrian['side'], x: number, dir: number, speed: number): Pedestrian {
    const colorIndex = Math.floor(Math.random() * 8);
    const group = buildCustomer(colorIndex, false);
    const lane = Math.random() * 2 - 1;
    const p: Pedestrian = {
      group,
      rig: customerRig(group),
      colorIndex,
      side,
      x,
      z: 0,
      dir,
      speed,
      lane,
      mode: 'walk',
      phase: Math.random() * 6,
      facing: dir > 0 ? Math.PI / 2 : -Math.PI / 2,
      seed: Math.random() * 6,
      arrivalUid: null,
      doorStage: 0,
      wait: 0,
    };
    p.z = this.pedLaneZ(x, side, lane);
    group.position.set(p.x, 0, p.z);
    group.rotation.y = p.facing;
    this.pedestrianGroup.add(group);
    this.pedestrians.push(p);
    return p;
  }

  private pedLaneZ(x: number, side: Pedestrian['side'], lane: number): number {
    // Walk a smooth route through waypoints. The near-side route keeps a body's
    // width clear of the bench, flower beds, street trees, garden lanterns,
    // chalkboard, cafe terrace and the parked hatchback. The far-side route
    // runs behind the street trees instead of through their trunks.
    const route = (pts: [number, number][]): number => {
      if (x <= pts[0]![0]) return pts[0]![1];
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]!;
        const b = pts[i]!;
        if (x <= b[0]) {
          const t = (x - a[0]) / (b[0] - a[0]);
          const s = t * t * (3 - 2 * t);
          return a[1] + (b[1] - a[1]) * s;
        }
      }
      return pts[pts.length - 1]![1];
    };
    if (side === 'far') {
      return 11.2 + lane * 0.03;
    }
    const near: [number, number][] = [
      [-10.6, 3.58],
      [-9.2, 3.58],
      [-8.6, 3.42], // south of the park bench
      [-6.4, 3.42],
      [-5.9, 3.62],
      [-4.6, 3.62],
      [-4.1, 4.07], // between the flower bed and the street tree
      [-2.7, 4.07],
      [-1.7, 4.33], // between the two stepping-stone lanterns
      [-0.85, 4.33],
      [0.0, 4.8], // north of the middle lantern and the chalkboard sign
      [1.9, 4.8],
      [2.9, 5.78], // around the street tree and into the road
      [3.85, 7.62], // behind the parked hatchback
      [10.2, 7.62],
    ];
    // A small lane drift keeps walkers from marching in one line, but only on
    // the open stretches where there is room for it.
    const drift = (x > -8.5 && x < -6.5) || (x > 4.2 && x < 10.2) ? lane * 0.05 : 0;
    return route(near) + drift;
  }

  private assignWalkerToCustomer(uid: string): boolean {
    const pending = this.pendingArrivals.get(uid);
    if (pending) return true;
    let best: Pedestrian | null = null;
    let bestDist = Infinity;
    for (const p of this.pedestrians) {
      if (p.side !== 'near' || p.mode !== 'walk' || p.x > 1.8) continue;
      const d = Math.abs(p.x + 0.5);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    // If every near walker is busy, send a fresh one in from the far end of the street.
    if (!best) {
      best = this.addPedestrian('near', -10.6, 1, 1.35);
    }
    best.mode = 'arrive';
    best.arrivalUid = uid;
    best.doorStage = 0;
    best.speed = Math.max(best.speed, 1.35);
    this.pendingArrivals.set(uid, best);
    return true;
  }

  private updatePedestrians(dt: number): void {
    const rt = this.core.runtime;
    // Release walkers whose customer left before reaching the door.
    if (this.pendingArrivals.size > 0) {
      for (const [uid, p] of [...this.pendingArrivals]) {
        if (!rt.customers.some((c) => c.uid === uid)) {
          p.arrivalUid = null;
          p.doorStage = 0;
          if (p.mode === 'arrive' || p.mode === 'enter') p.mode = 'walk';
          this.pendingArrivals.delete(uid);
        }
      }
    }
    const open = this.core.state.phase === 'open' && this.mode === 'play';
    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const p = this.pedestrians[i]!;
      const profile = (at: number) => this.pedLaneZ(at, p.side, p.lane);
      if (p.mode === 'hidden') {
        p.wait -= dt;
        if (p.wait <= 0) {
          p.x = p.dir > 0 ? -10.6 : 10.15;
          p.z = profile(p.x);
          p.mode = 'walk';
          p.phase = 0;
          p.group.visible = true;
        }
        continue;
      }
      let vx = 0;
      let vz = 0;
      const laneStep = (dir: number, speed: number) => {
        // Follow the clear lane profile at a steady pace.
        const slope = (profile(p.x + dir * 0.05) - profile(p.x - dir * 0.05)) / 0.1;
        const inv = 1 / Math.hypot(1, slope);
        vx = dir * inv * speed;
        vz = dir * slope * inv * speed;
        p.x += vx * dt;
        p.z = profile(p.x);
      };
      const doorSpeed = p.arrivalUid ? Math.max(1.55, p.speed * 1.3) : 1.4;
      if (p.mode === 'walk') {
        laneStep(p.dir, p.speed);
        if (p.side === 'near') {
          // Walkers on the shop side sometimes turn in through the open door.
          if (open && Math.abs(p.x + 0.5) < 0.55 && Math.random() < dt * 0.5) {
            p.mode = 'enter';
            p.doorStage = 0;
            p.arrivalUid = null;
          }
          if (p.dir > 0 && p.x > 10.15) {
            p.x = -10.6;
            p.z = profile(p.x);
          } else if (p.dir < 0 && p.x < -10.6) {
            p.x = 10.15;
            p.z = profile(p.x);
          }
        } else if (p.x > 22 || p.x < -22) {
          p.x = p.dir > 0 ? -22 : 22;
          p.z = profile(p.x);
        }
      } else if (p.doorStage === 0 && Math.abs(p.x + 0.5) > 0.07) {
        // Head for the door along the safe lane first, so nobody cuts across
        // the flower beds, lanterns or signs.
        laneStep(p.x > -0.5 ? -1 : 1, doorSpeed);
        if (Math.abs(p.x + 0.5) <= 0.07) {
          p.x = -0.5;
          p.z = profile(p.x);
        }
      } else if (p.doorStage === 0) {
        // Step off the lane along the stepping stones to the door.
        const tz = 3.66;
        const dx = -0.5 - p.x;
        const dz = tz - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.1) {
          p.doorStage = 1;
        } else {
          vx = (dx / dist) * doorSpeed;
          vz = (dz / dist) * doorSpeed;
          p.x += vx * dt;
          p.z += vz * dt;
        }
      } else {
        const tx = -0.5;
        const tz = 2.56;
        const dz = tz - p.z;
        if (dz > -0.08) {
          // Crossed the threshold: either become the customer inside, or stay a while.
          if (p.arrivalUid) {
            this.pendingArrivals.delete(p.arrivalUid);
            this.pedestrianGroup.remove(p.group);
            this.pedestrians.splice(i, 1);
            continue;
          }
          p.mode = 'hidden';
          p.wait = 8 + Math.random() * 12;
          p.doorStage = 0;
          p.group.visible = false;
          continue;
        }
        vx = (tx - p.x) * 4;
        vz = -1.35;
        p.x += vx * dt;
        p.z += vz * dt;
      }
      p.group.position.set(p.x, 0, p.z);
      const speedNow = Math.hypot(vx, vz);
      if (speedNow > 0.08) {
        const target = Math.atan2(vx, vz);
        let diff = target - p.facing;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        p.facing += diff * Math.min(1, dt * 8);
      }
      p.group.rotation.y = p.facing;
      p.phase += speedNow * dt * 5.2;
      if (p.rig) {
        const sw = Math.sin(p.phase);
        p.rig.legL.rotation.x = -sw * 0.5;
        p.rig.legR.rotation.x = sw * 0.5;
        p.rig.armL.rotation.x = sw * 0.36;
        p.rig.armR.rotation.x = -sw * 0.36;
        p.rig.root.position.y = Math.abs(Math.sin(p.phase)) * 0.022;
        p.rig.root.rotation.x = 0.05;
        p.rig.root.rotation.z = Math.sin(p.phase) * 0.02;
      }
    }
  }

  private canStand(x: number, z: number): boolean {
    const st = this.core.state;
    const r = 0.24;
    const W = shopWidth(st);
    const xMax = -4 + W;
    const inShop = x >= -4 + r && x <= xMax - r && z >= -3 + r && z <= 3 - r;
    const back = st.upgrades.backroomDeed;
    const inBack = back && x >= -2 + r && x <= 3 - r && z >= -7 + r && z <= -3 - r;
    const inDoorway = back && x >= DOOR_X0 + r && x <= DOOR_X1 - r && z >= -3 - r && z <= -3 + r;
    // Front entry gap crosses the south wall (opening x -1..0) into the street.
    const inFrontDoorway = x >= -1 + r && x <= 0 - r && z >= 2.5 && z <= 3.55;
    // Street area: near pavement, road and far pavement, with invisible walls at the ends.
    const inStreet = x >= -8.4 + r && x <= 8.4 - r && z >= 3.38 && z <= 11.3 - r;
    if (!inShop && !inBack && !inDoorway && !inFrontDoorway && !inStreet) return false;

    // Street furniture, flower beds, cafe sets and the parked car are solid.
    if (z > 3.1) {
      for (const b of this.outdoorBoxes) {
        if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) return false;
      }
      for (const c of this.outdoorCircles) {
        const dx = x - c.x;
        const dz = z - c.z;
        const rr = r + c.r;
        if (dx * dx + dz * dz < rr * rr) return false;
      }
    }

    const blocked = blockedCells(st.items);
    // tap cell obstacle
    if (back) blocked.add(blockedKey('backroom', BACK_TAP.x, BACK_TAP.z));
    // sample points around player circle
    const pts: [number, number][] = [
      [x - r, z - r],
      [x + r, z - r],
      [x - r, z + r],
      [x + r, z + r],
    ];
    for (const [px, pz] of pts) {
      if (px >= -4 && px < xMax && pz >= -3 && pz <= 3) {
        const cx = Math.floor(px + 4);
        const cz = Math.floor(pz + 3);
        if (blocked.has(blockedKey('shop', cx, cz))) return false;
      } else if (back && px >= -2 && px <= 3 && pz >= -7 && pz <= -3) {
        const cx = Math.floor(px + 2);
        const cz = Math.floor(pz + 7);
        if (blocked.has(blockedKey('backroom', cx, cz))) return false;
      }
    }
    return true;
  }

  private updatePlayer(dt: number): void {
    if (this.mode !== 'play' || !this.inputEnabled || this.focusUid) return;
    let forward = 0;
    let strafe = 0;
    if (this.keys.has('KeyW')) forward += 1;
    if (this.keys.has('KeyS')) forward -= 1;
    if (this.keys.has('KeyD')) strafe += 1;
    if (this.keys.has('KeyA')) strafe -= 1;
    if (forward !== 0 || strafe !== 0) {
      const len = Math.hypot(forward, strafe);
      forward /= len;
      strafe /= len;
      const speed = 2.9;
      const sin = Math.sin(this.player.yaw);
      const cos = Math.cos(this.player.yaw);
      // forward is -Z in camera space; strafe is +X
      const dx = (-sin * forward + cos * strafe) * speed * dt;
      const dz = (-cos * forward - sin * strafe) * speed * dt;
      const nx = this.player.x + dx;
      const nz = this.player.z + dz;
      if (this.canStand(nx, this.player.z)) this.player.x = nx;
      if (this.canStand(this.player.x, nz)) this.player.z = nz;
    }
  }

  private applyPlayerCamera(): void {
    if (this.mode === 'play') {
      if (this.focusPose && this.focusBlend > 0) {
        const t = this.focusBlend;
        const k = t * t * (3 - 2 * t);
        const x = this.player.x + (this.focusPose.pos.x - this.player.x) * k;
        const y = 1.62 + (this.focusPose.pos.y - 1.62) * k;
        const z = this.player.z + (this.focusPose.pos.z - this.player.z) * k;
        const dyaw = Math.atan2(
          Math.sin(this.focusPose.yaw - this.player.yaw),
          Math.cos(this.focusPose.yaw - this.player.yaw),
        );
        const yaw = this.player.yaw + dyaw * k;
        const pitch = this.player.pitch + (this.focusPose.pitch - this.player.pitch) * k;
        this.camera.position.set(x, y, z);
        this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
      } else {
        this.camera.position.set(this.player.x, 1.62, this.player.z);
        this.camera.rotation.set(this.player.pitch, this.player.yaw, 0, 'YXZ');
      }
    } else if (this.mode === 'title') {
      const radius = 12.9;
      const height = 6.1;
      const cx = 0.25;
      const cz = 0.35;
      const x = cx + Math.sin(this.titleViewAngle) * radius;
      const z = cz + Math.cos(this.titleViewAngle) * radius;
      this.camera.position.set(x, height, z);
      // Frame the shop to the right of the menu panel.
      this.camera.lookAt(cx - 1.25, 2.25, cz + 0.2);
    }
  }

  private updateTitle(dt: number): void {
    if (this.mode !== 'title') return;
    if (!this.reduceMotion) {
      this.titleAngle += dt * 0.075;
    }
    // Ease the camera through a slow arc across the shopfront so the menu always frames the building.
    this.titleViewAngle = Math.sin(this.titleAngle) * 0.82;
  }

  // ------------------------------------------------------------------
  // Interaction raycast
  // ------------------------------------------------------------------

  invalidateAim(): void {
    this.centerHitKey = '';
    this.centerHitCache = null;
    this.focusHoverKey = '';
    this.focusHoverCache = null;
  }

  private hitTargets(): THREE.Object3D[] {
    const targets: THREE.Object3D[] = [];
    for (const v of this.itemVisuals.values()) if (v.group.visible) targets.push(v.group);
    for (const v of this.customerVisuals.values()) targets.push(v.group);
    for (const b of this.boxVisuals) targets.push(b.group);
    if (this.rackCups) targets.push(this.rackCups);
    if (this.signMesh) targets.push(this.signMesh);
    if (this.tapGroup) targets.push(this.tapGroup);
    if (this.paymentRoot) targets.push(this.paymentRoot);
    if (this.carGroup) targets.push(this.carGroup);
    return targets;
  }

  private hitFromHits(hits: THREE.Intersection[], far: number): WorldHit | null {
    for (const h of hits) {
      if (h.distance > far) continue;
      let o: THREE.Object3D | null = h.object;
      while (o) {
        const hit = o.userData.hit as WorldHit | undefined;
        if (hit) return hit;
        o = o.parent;
      }
    }
    return null;
  }

  private pickAtClient(clientX: number, clientY: number, far: number): WorldHit | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    this.raycaster.far = far;
    return this.hitFromHits(this.raycaster.intersectObjects(this.hitTargets(), true), far);
  }

  private getFocusHit(): WorldHit | null {
    if (this.mini) {
      this.canvas.style.cursor = 'pointer';
      return null;
    }
    if (!this.focusPointer.active) {
      this.canvas.style.cursor = 'default';
      return null;
    }
    if (this.focusBlend < 0.85) return null;
    const now = performance.now();
    const key = `${Math.round(this.focusPointer.x)}:${Math.round(this.focusPointer.y)}|${this.paymentSig}`;
    if (key === this.focusHoverKey && now - this.focusHoverAt < 50) return this.focusHoverCache;
    const hit = this.pickAtClient(this.focusPointer.x, this.focusPointer.y, 4.5);
    this.focusHoverKey = key;
    this.focusHoverAt = now;
    this.focusHoverCache = hit;
    this.canvas.style.cursor = hit && hit.type.startsWith('pay-') ? 'pointer' : 'default';
    return hit;
  }

  getCenterHit(): WorldHit | null {
    if (this.mode !== 'play') return null;
    if (this.focusUid) return this.getFocusHit();
    const now = performance.now();
    const key = `${this.player.x.toFixed(2)}|${this.player.z.toFixed(2)}|${this.player.yaw.toFixed(3)}|${this.player.pitch.toFixed(3)}|${this.inputEnabled ? 1 : 0}`;
    if (key === this.centerHitKey && now - this.centerHitAt < 70) return this.centerHitCache;
    this.raycaster.setFromCamera(this.centerNdc, this.camera);
    this.raycaster.far = 2.95;
    const found = this.hitFromHits(this.raycaster.intersectObjects(this.hitTargets(), true), 2.95);
    this.centerHitKey = key;
    this.centerHitAt = now;
    this.centerHitCache = found;
    return found;
  }

  // ------------------------------------------------------------------
  // Planner picking
  // ------------------------------------------------------------------

  private pickPlanner(clientX: number, clientY: number): { cell: { x: number; z: number } | null; itemUid: string | null } {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { cell: null, itemUid: null };
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.plannerCam);
    this.raycaster.far = 100;
    // item pick first
    const itemTargets: THREE.Object3D[] = [];
    for (const [uid, v] of this.itemVisuals) {
      if (v.group.visible) itemTargets.push(v.group);
    }
    const itemHits = this.raycaster.intersectObjects(itemTargets, true);
    let itemUid: string | null = null;
    if (itemHits.length > 0) {
      const first = itemHits[0].object;
      let o: THREE.Object3D | null = first;
      while (o) {
        if (o.userData.hit && (o.userData.hit as WorldHit).type === 'item') {
          itemUid = (o.userData.hit as { type: 'item'; uid: string }).uid;
          break;
        }
        o = o.parent;
      }
    }
    // cell from ground plane
    this.tmpV.set(0, 0, 0);
    const ray = this.raycaster.ray;
    const hitPt = ray.intersectPlane(this.groundPlane, this.tmpV);
    if (!hitPt) return { cell: null, itemUid };
    const o = ORIGIN[this.planner.room];
    const cx = Math.floor(hitPt.x - o.x);
    const cz = Math.floor(hitPt.z - o.z);
    const dims = roomDims(this.core.state, this.planner.room);
    if (cx < 0 || cz < 0 || cx >= dims.w || cz >= dims.h) return { cell: null, itemUid };
    return { cell: { x: cx, z: cz }, itemUid };
  }

  private onPlannerHoverAt(clientX: number, clientY: number): void {
    const { cell, itemUid } = this.pickPlanner(clientX, clientY);
    this.hoverCell = cell;
    this.hoverItemUid = itemUid;
    this.positionGhostAndHighlight();
    if (this.ghostGroup) this.ghostGroup.visible = this.ghostKey !== '' && this.hoverCell !== null;
    if (this.ghostHighlight) this.ghostHighlight.visible = this.planner.activeSelection && this.hoverCell !== null && this.ghostKey !== '';
    this.handlers.onPlannerHover(cell, itemUid);
  }

  // ------------------------------------------------------------------
  // DOM events
  // ------------------------------------------------------------------

  private bindEvents(): void {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    c.addEventListener('pointerdown', (e) => {
      if (this.mode === 'planner') {
        e.preventDefault();
        try {
          c.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        this.dragging = {
          pointerId: e.pointerId,
          button: e.button,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          moved: 0,
          onCanvas: true,
        };
        this.onPlannerHoverAt(e.clientX, e.clientY);
        return;
      }
      if (this.mode !== 'play' || !this.inputEnabled) return;
      if (this.focusUid) {
        if (e.button === 0) {
          this.updateFocusPointer(e.clientX, e.clientY);
          if (this.mini) this.mini.pointerDown(e.clientX, e.clientY);
          else this.handlers.onInteract();
        }
        return;
      }
      if (e.button === 0) {
        if (this.locked) {
          this.handlers.onInteract();
        } else {
          this.requestLock();
          if (this.lockFailed) this.handlers.onInteract();
        }
      } else if (e.button === 2 && !this.locked) {
        this.dragging = {
          pointerId: e.pointerId,
          button: e.button,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          moved: 0,
          onCanvas: true,
        };
        try {
          c.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
    });

    c.addEventListener('pointermove', (e) => {
      if (this.mode === 'planner') {
        if (this.dragging && this.dragging.pointerId === e.pointerId) {
          const dx = e.clientX - this.dragging.lastX;
          const dy = e.clientY - this.dragging.lastY;
          this.dragging.lastX = e.clientX;
          this.dragging.lastY = e.clientY;
          this.dragging.moved += Math.hypot(dx, dy);
          if (this.dragging.moved > 4) this.panPlanner(dx, dy);
        }
        this.onPlannerHoverAt(e.clientX, e.clientY);
        return;
      }
      if (this.mode !== 'play' || !this.inputEnabled) return;
      if (this.focusUid) {
        this.updateFocusPointer(e.clientX, e.clientY);
        if (this.mini) this.mini.pointerMove(e.clientX, e.clientY);
        return;
      }
      if (this.locked) {
        this.applyLook(e.movementX || 0, e.movementY || 0);
        return;
      }
      if (this.dragging && this.dragging.button === 2) {
        const dx = e.movementX || e.clientX - this.dragging.lastX;
        const dy = e.movementY || e.clientY - this.dragging.lastY;
        this.dragging.lastX = e.clientX;
        this.dragging.lastY = e.clientY;
        this.applyLook(dx, dy);
      }
    });

    const endDrag = (e: PointerEvent) => {
      const d = this.dragging;
      if (!d || d.pointerId !== e.pointerId) return;
      this.dragging = null;
      try {
        c.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (this.mode === 'planner') {
        if (d.moved <= 4) {
          const { cell, itemUid } = this.pickPlanner(e.clientX, e.clientY);
          if (d.button === 0) this.handlers.onPlannerClick(cell, itemUid, false);
          else if (d.button === 2) this.handlers.onPlannerCancel();
        }
      }
    };
    c.addEventListener('pointerup', endDrag);
    c.addEventListener('pointercancel', () => {
      this.dragging = null;
    });
    const endMiniPointer = () => {
      if (this.mini) this.mini.pointerUp();
    };
    window.addEventListener('pointerup', endMiniPointer);
    window.addEventListener('pointercancel', endMiniPointer);

    c.addEventListener(
      'wheel',
      (e) => {
        if (this.mode !== 'planner') return;
        e.preventDefault();
        const factor = e.deltaY > 0 ? 0.9 : 1.1;
        this.camZoom = Math.max(0.65, Math.min(2.6, this.camZoom * factor));
        this.updatePlannerCamera();
      },
      { passive: false },
    );

    window.addEventListener('keydown', (e) => {
      if (this.mode === 'play' && this.inputEnabled) {
        if (!this.locked && !this.focusUid && e.code !== 'Escape') this.requestLock();
        if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
          this.keys.add(e.code);
        }
      }
      if (this.mode === 'planner' && this.inputEnabled) {
        if (e.code === 'KeyQ') this.rotatePlannerView(1);
        if (e.code === 'KeyE') this.rotatePlannerView(-1);
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.dragging = null;
    });

    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === this.canvas;
      if (this.locked) this.hadLock = true;
      if (was && !this.locked) {
        this.keys.clear();
        if (this.mode === 'play' && this.inputEnabled) {
          this.handlers.onLockLost();
        }
      }
    });
    document.addEventListener('pointerlockerror', () => {
      this.lockFailed = true;
      this.locked = false;
    });
  }

  private applyLook(dx: number, dy: number): void {
    if (this.focusUid) return;
    const sens = 0.0021 * (this.core.state.settings.sensitivity || 1);
    this.player.yaw -= dx * sens;
    this.player.pitch -= dy * sens;
    this.player.pitch = Math.max(-1.15, Math.min(1.15, this.player.pitch));
    this.player.yaw = ((this.player.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  }

  private panPlanner(dx: number, dy: number): void {
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const upp = 11 / this.camZoom / h;
    const upx = Math.sin(this.camRot);
    const upz = -Math.cos(this.camRot);
    const rightX = -upz;
    const rightZ = upx;
    this.camCenter.x += -rightX * dx * upp + upx * dy * upp;
    this.camCenter.z += -rightZ * dx * upp + upz * dy * upp;
    this.camCenter.x = Math.max(-5, Math.min(8.5, this.camCenter.x));
    this.camCenter.z = Math.max(-8, Math.min(4, this.camCenter.z));
    this.updatePlannerCamera();
  }

  // ------------------------------------------------------------------
  // Frame update
  // ------------------------------------------------------------------

  frame(dt: number): void {
    const d = Math.max(0, Math.min(0.05, dt));
    this.elapsed += d;
    this.reduceMotion = this.core.state.settings.reduceMotion;
    this.updateTitle(d);
    this.updateFocus(d);
    this.updatePlayer(d);
    this.updatePedestrians(d);
    this.updateSteam(d);
    this.sync(false, d);
    this.updatePaymentMotion();
    let activeCamera: THREE.Camera;
    if (this.mode === 'planner') {
      activeCamera = this.plannerCam;
    } else {
      this.applyPlayerCamera();
      activeCamera = this.camera;
      if (this.mini) this.mini.update(d);
    }
    // Shadow maps only move when customers or bots move; half-rate updates look the same and cost less.
    this.shadowTick += 1;
    this.renderer.shadowMap.needsUpdate = this.shadowTick % 2 === 1 || this.shadowTick < 2;
    this.postfx.render(this.scene, activeCamera, d, {
      motion: 0,
      reduceMotion: this.reduceMotion,
      time: this.elapsed,
    });
    this.adaptQuality(dt);
  }

  private adaptQuality(rawDt: number): void {
    if (rawDt <= 0 || rawDt > 0.25) return;
    this.frameAvg = this.frameAvg === 0 ? rawDt : this.frameAvg * 0.92 + rawDt * 0.08;
    this.qualityTimer += rawDt;
    // Drop resolution quickly when the frame time slips; recover slowly so it does not oscillate.
    const low = this.frameAvg > 1 / 52;
    const high = this.frameAvg < 1 / 59;
    const wait = low ? 0.75 : 2.5;
    if (this.qualityTimer < wait) return;
    this.qualityTimer = 0;
    let next = this.renderScale;
    if (low && this.renderScale > 0.55) {
      next = Math.max(0.55, this.renderScale * 0.84);
    } else if (high && this.renderScale < 1) {
      next = Math.min(1, this.renderScale * 1.04);
    }
    if (Math.abs(next - this.renderScale) > 0.01) {
      this.renderScale = next;
      this.refreshRenderScale();
    }
  }

  dispose(): void {
    this.postfx.dispose();
    this.hdri.dispose();
    this.scene.environment = null;
    this.scene.background = null;
    this.renderer.dispose();
    this.clearDynamicVisuals();
    this.disposeGroup(this.roomGroup);
    this.disposeGroup(this.exteriorGroup);
    this.disposeGroup(this.pedestrianGroup);
    this.disposeGroup(this.roofGroup);
    if (this.gridGroup) this.scene.remove(this.gridGroup);
  }
}
