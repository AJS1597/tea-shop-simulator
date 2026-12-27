import * as THREE from 'three';
import type { GameCore } from '../game/core';
import { BACK_TAP, DELIVERY_MAT, blockedKey, blockedCells, footprintSize, roomDims, shopWidth } from '../game/grid';
import { ITEM_DEFS, PACK_IDS, SHOP_H } from '../game/config';
import type { ItemType, RoomId } from '../game/types';
import { copy } from '../ui/copy';
import {
  buildBot,
  buildCustomer,
  buildItem,
  canvasTexture,
  expansionTexture,
  itemVisualSignature,
  textTexture,
  woodTexture,
  backFloorTexture,
} from './builders';
import { createHdriEnvironment, type HdriEnvironment } from './environment';
import { PostFX } from './postfx';
import {
  asphaltMaterial,
  contactShadowMaterial,
  glassMaterial,
  grassGroundMaterial,
  markShadows,
  paperMaterial,
  pbrMaterial,
  screenMaterial,
  setMaterialAnisotropy,
  sidewalkMaterial,
  texturedPbrMaterial,
  waterMaterial,
  type PbrOptions,
} from './materials';

export type WorldMode = 'title' | 'play' | 'planner';

export type WorldHit =
  | { type: 'item'; uid: string }
  | { type: 'customer'; uid: string }
  | { type: 'box'; boxId: number }
  | { type: 'cup'; orderId: number }
  | { type: 'sign' }
  | { type: 'tap' };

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

export class World {
  private canvas: HTMLCanvasElement;
  private handlers: WorldHandlers;
  private renderer: THREE.WebGLRenderer;
  private postfx: PostFX;
  private hdri: HdriEnvironment;
  private renderScale = 1;
  private frameAvg = 0;
  private qualityTimer = 0;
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
  private roomGroup: THREE.Group | null = null;
  private wallsRoot: THREE.Group | null = null;
  private ceilingGroup: THREE.Group | null = null;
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
  private rackSig = '';
  private botVisuals = new Map<string, { group: THREE.Group; kind: string }>();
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
  private titleAngle = 0.9;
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
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const sunDirection = new THREE.Vector3(-9, 14, 12).normalize();
    this.hdri = createHdriEnvironment(this.renderer, sunDirection);
    this.scene = new THREE.Scene();
    this.scene.background = this.hdri.background;
    this.scene.backgroundIntensity = 0.95;
    this.scene.environment = this.hdri.envMap;
    this.scene.environmentIntensity = 0.42;
    this.scene.fog = new THREE.FogExp2(0xcfd6c8, 0.0075);

    this.camera = new THREE.PerspectiveCamera(58, 1, 0.05, 80);
    this.camera.rotation.order = 'YXZ';

    this.plannerCam = new THREE.OrthographicCamera(-6, 6, 4, -4, 0.1, 60);
    this.plannerCam.position.set(this.camCenter.x, 22, this.camCenter.z);
    this.plannerCam.lookAt(this.camCenter.x, 0, this.camCenter.z);
    this.plannerCam.up.set(0, 0, -1);

    const hemi = new THREE.HemisphereLight(0xfff1dc, 0xa49682, 0.26);
    this.scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffe8c8, 2.15);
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
    const fill = new THREE.DirectionalLight(0xcfe2ef, 0.12);
    fill.position.set(7, 5, -9);
    this.scene.add(fill);
    const shopLamp = new THREE.SpotLight(0xffdfbe, 46, 11, 1.24, 0.5, 2);
    shopLamp.position.set(-0.2, 2.64, -0.3);
    shopLamp.target.position.set(-0.2, 0, -0.3);
    shopLamp.castShadow = true;
    shopLamp.shadow.mapSize.set(1024, 1024);
    shopLamp.shadow.camera.near = 0.35;
    shopLamp.shadow.camera.far = 8;
    shopLamp.shadow.bias = -0.0004;
    shopLamp.shadow.normalBias = 0.025;
    shopLamp.shadow.radius = 3;
    this.scene.add(shopLamp.target);
    this.scene.add(shopLamp);
    const backGlow = new THREE.PointLight(0xffe4cc, 3.5, 7, 2);
    backGlow.position.set(0.5, 2.05, -5);
    this.scene.add(backGlow);
    // Soft warm bounce fill so the cream walls and ceiling stay cozy without flattening the sun shadows.
    const bounce = new THREE.PointLight(0xffd6ad, 4.5, 9, 2);
    bounce.position.set(0, 1.7, 0.8);
    this.scene.add(bounce);

    this.postfx = new PostFX(this.renderer);

    this.buildExterior();
    this.scene.add(this.exteriorGroup);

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
    this.roomSig = '';
    this.signOpen = null;
    this.sync(true);
    this.applyModeVisuals();
    this.postfx.reset();
  }

  setMode(mode: WorldMode): void {
    this.mode = mode;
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
    if (this.wallsRoot) {
      this.wallsRoot.scale.y = planning ? 0.34 : title ? 0.62 : 1;
    }
    if (this.ceilingGroup) this.ceilingGroup.visible = this.mode === 'play';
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
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25) * this.renderScale;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.postfx.setSize(w, h, dpr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.updatePlannerCamera();
    this.postfx.reset();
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

  private buildExterior(): void {
    const g = this.exteriorGroup;
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), grassGroundMaterial());
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, -0.04, 0);
    grass.receiveShadow = true;
    g.add(grass);

    const sidewalk = new THREE.Mesh(new THREE.PlaneGeometry(30, 2.2), sidewalkMaterial());
    sidewalk.rotation.x = -Math.PI / 2;
    sidewalk.position.set(0, -0.02, 4.0);
    sidewalk.receiveShadow = true;
    g.add(sidewalk);

    const street = new THREE.Mesh(new THREE.PlaneGeometry(34, 4.6), asphaltMaterial());
    street.rotation.x = -Math.PI / 2;
    street.position.set(0, -0.032, 7.5);
    street.receiveShadow = true;
    g.add(street);

    const dashMat = pbrMaterial('#ece1c9', {
      surface: 'paint',
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      envMapIntensity: 0.65,
    });
    for (let i = -5; i <= 5; i++) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.14), dashMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(i * 2.6, -0.012, 7.5);
      dash.receiveShadow = true;
      g.add(dash);
    }

    const treePositions: [number, number, number][] = [
      [-5.6, 4.7, 1.1],
      [-2.0, 4.65, 0.95],
      [8.6, 4.4, 0.95],
      [-8.8, 5.2, 1.05],
    ];
    for (const [x, z, s] of treePositions) {
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.13 * s, 0.18 * s, 1.3 * s, 10),
        pbrMaterial(0x8a6544, { surface: 'wood' }),
      );
      trunk.position.y = 0.65 * s;
      tree.add(trunk);
      const crowns: [number, number, number, number, number][] = [
        [0, 1.8, 0, 0.7, 0x6c9a66],
        [0.46, 1.48, 0.15, 0.52, 0x7ca873],
        [-0.42, 1.52, -0.12, 0.5, 0x5c8a5b],
        [0.12, 2.14, -0.18, 0.45, 0x75a36e],
        [-0.22, 1.84, 0.4, 0.44, 0x67945f],
        [0.3, 1.72, -0.38, 0.4, 0x578556],
      ];
      for (const [cx, cy, cz, cr, col] of crowns) {
        const crown = new THREE.Mesh(
          new THREE.SphereGeometry(cr * s, 14, 10),
          pbrMaterial(col, { surface: 'foliage' }),
        );
        crown.position.set(cx * s, cy * s, cz * s);
        crown.scale.y = 0.92;
        tree.add(crown);
      }

      // planter box
      const pot = new THREE.Mesh(
        new THREE.BoxGeometry(0.8 * s, 0.42 * s, 0.8 * s),
        pbrMaterial(0xc4774d, { surface: 'ground' }),
      );
      pot.position.y = 0.21 * s;
      tree.add(pot);
      tree.position.set(x, 0, z);
      markShadows(tree);
      g.add(tree);
      this.addContactShadow(g, x, 0.006, z, 0.7 * s, 0.7 * s);
    }

    // benches on the sidewalk
    for (const bx of [-3.2, 3.4]) {
      const bench = new THREE.Group();
      const seat = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 0.08, 0.42),
        pbrMaterial(0xa9713f, { surface: 'wood' }),
      );
      seat.position.y = 0.42;
      bench.add(seat);
      const back = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 0.4, 0.07),
        pbrMaterial(0xa9713f, { surface: 'wood' }),
      );
      back.position.set(0, 0.66, -0.2);
      bench.add(back);
      for (const sx of [-0.5, 0.5]) {
        const leg = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 0.4, 0.36),
          pbrMaterial(0x4d5c63, { surface: 'metal' }),
        );
        leg.position.set(sx, 0.2, 0);
        bench.add(leg);
      }
      bench.position.set(bx, 0, 4.3);
      markShadows(bench);
      g.add(bench);
      this.addContactShadow(g, bx, 0.006, 4.3, 0.72, 0.34);
    }
  }

  // ------------------------------------------------------------------
  // Interior room meshes
  // ------------------------------------------------------------------

  private disposeGroup(group: THREE.Group | null): void {
    if (!group) return;
    this.scene.remove(group);
    // Geometry and materials are cached and shared across rebuilds, so only
    // detach the old hierarchy here. This also removes stale walls/ceilings
    // with no duplicate coplanar geometry left behind.
  }

  private buildRooms(): void {
    this.disposeGroup(this.roomGroup);
    this.disposeGroup(this.wallsRoot);
    this.disposeGroup(this.ceilingGroup);
    this.roomGroup = new THREE.Group();
    this.wallsRoot = new THREE.Group();
    this.ceilingGroup = new THREE.Group();
    this.tapGroup = null;
    this.signMesh = null;
    this.expansionMesh = null;
    const floors: THREE.Mesh[] = [];
    const ceilings: THREE.Mesh[] = [];
    const st = this.core.state;
    const W = shopWidth(st);
    const expanded = st.upgrades.shopExpansion;
    const backOwned = st.upgrades.backroomDeed;
    const wallMat = pbrMaterial(0xefe2c6, { surface: 'plaster' });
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
      texturedPbrMaterial('wood', woodTexture(), W / 2, 3, { envMapIntensity: 1.05, clearcoat: 0.5, clearcoatRoughness: 0.16 }),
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
      pbrMaterial(0xf4ede0, { surface: 'plaster', envMapIntensity: 0.5 }),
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

      // Tap at BACK_TAP
      const tap = new THREE.Group();
      const tw = cellWorld('backroom', BACK_TAP.x, BACK_TAP.z);
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.78, 0.72), pbrMaterial(0xb9b3a5, { surface: 'ceramic' }));
      stand.position.y = 0.39;
      tap.add(stand);
      const tub = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.56), pbrMaterial(0xe6e0d3, { surface: 'metal' }));
      tub.position.y = 0.82;
      tap.add(tub);
      const water = new THREE.Mesh(
        new THREE.PlaneGeometry(0.5, 0.44),
        waterMaterial(),
      );
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.877;
      water.userData.noShadow = true;
      tap.add(water);
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.44, 12), pbrMaterial(0x6f7d85, { surface: 'metal' }));
      pipe.position.set(0, 1.08, -0.28);
      tap.add(pipe);
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.34, 12), pbrMaterial(0x6f7d85, { surface: 'metal' }));
      spout.rotation.x = Math.PI / 2;
      spout.position.set(0, 1.28, -0.13);
      tap.add(spout);
      const knobL = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 12), pbrMaterial(0xc97b56, { surface: 'metal' }));
      knobL.rotation.z = Math.PI / 2;
      knobL.position.set(-0.2, 0.98, -0.3);
      tap.add(knobL);
      const knobR = knobL.clone();
      knobR.position.x = 0.2;
      tap.add(knobR);
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(0.42, 0.2),
        paperMaterial(textTexture(copy.world3d.tap, { bg: '#f6ecd8', fg: '#2e2921', size: 64 })),
      );
      label.position.set(0, 0.36, 0.367);
      label.userData.noShadow = true;
      tap.add(label);
      tap.position.set(tw.x, 0, tw.z);
      this.addContactShadow(tap, 0, 0.026, 0, 0.55, 0.5);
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
    // little chain/pole above
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.36, 8), pbrMaterial(0x4d5c63, { surface: 'metal' }));
    rod.position.set(0, 0.4, 0);
    rod.castShadow = true;
    signGroup.add(rod);
    signGroup.position.set(-1.25, 2.08, 2.94);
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

    this.scene.add(this.wallsRoot);
    this.scene.add(this.roomGroup);
    this.scene.add(this.ceilingGroup);
    this.roomSig = `${W}:${backOwned}`;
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
  }

  private placeItemGroup(group: THREE.Group, item: { room: RoomId; x: number; z: number; rot: number; type: ItemType }): void {
    const { w, d } = footprintSize(item.type, item.rot as 0 | 1 | 2 | 3);
    const cw = cellWorld(item.room, item.x + (w - 1) / 2, item.z + (d - 1) / 2);
    group.position.set(cw.x, 0, cw.z);
    group.rotation.y = -item.rot * (Math.PI / 2);
  }

  private itemLocalToWorld(item: { room: RoomId; x: number; z: number; rot: number; type: ItemType }, lx: number, ly: number, lz: number): THREE.Vector3 {
    const { w, d } = footprintSize(item.type, item.rot as 0 | 1 | 2 | 3);
    const cw = cellWorld(item.room, item.x + (w - 1) / 2, item.z + (d - 1) / 2);
    const a = -item.rot * (Math.PI / 2);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    return new THREE.Vector3(cw.x + lx * cos + lz * sin, ly, cw.z - lx * sin + lz * cos);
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
    const g = new THREE.Group();
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.055, 0.12, 12),
      pbrMaterial(0xf8f2e2, { surface: 'ceramic' }),
    );
    cup.position.y = 0.06;
    g.add(cup);
    const tea = new THREE.Mesh(
      new THREE.CylinderGeometry(0.058, 0.058, 0.012, 12),
      pbrMaterial(0x8f6a3f, { surface: 'paint', envMapIntensity: 1.2 }),
    );
    tea.position.y = 0.122;
    g.add(tea);
    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.066, 0.06, 0.045, 12),
      pbrMaterial(0x3f7770, { surface: 'fabric' }),
    );
    sleeve.position.y = 0.066;
    g.add(sleeve);
    markShadows(g);
    return g;
  }

  private sync(force = false): void {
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
          const worldPos = this.itemLocalToWorld(bar, -0.24 + (idx % 4) * 0.16, 0.66, 0.5);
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

    // Customers
    const seenCust = new Set<string>();
    for (const c of rt.customers) {
      seenCust.add(c.uid);
      let vis = this.customerVisuals.get(c.uid);
      if (!vis) {
        const group = buildCustomer(c.colorIndex);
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
        };
        this.customerVisuals.set(c.uid, vis);
      }
      const p = cellWorld('shop', c.x, c.z);
      vis.group.position.set(p.x, 0, p.z);
      const dx = c.x - vis.lastX;
      const dz = c.z - vis.lastZ;
      if (Math.abs(dx) > 0.002 || Math.abs(dz) > 0.002) {
        vis.facing = Math.atan2(dx, dz);
        vis.lastX = c.x;
        vis.lastZ = c.z;
      }
      vis.group.rotation.y = vis.facing;
      // Order number label only while seated with a waiting order
      const order = c.orderId !== null ? rt.orders.find((o) => o.id === c.orderId) : undefined;
      const show = c.state === 'seated' && order !== undefined && order.state === 'waiting';
      if (vis.label) {
        vis.label.visible = show;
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
        vis = { group, kind };
        this.botVisuals.set(dock.uid, vis);
      }
      const b = rt.bots[dock.uid];
      if (b) {
        const p = cellWorld(b.room, b.x, b.z);
        vis.group.position.set(p.x, 0, p.z);
        const path = b.path;
        if (path.length > 0 && (b.state === 'moving' || b.state === 'working')) {
          const n = path[0];
          const pw = cellWorld(b.room, n.x, n.z);
          const ang = Math.atan2(pw.x - p.x, pw.z - p.z);
          if (Number.isFinite(ang)) vis.group.rotation.y = ang;
        }
      } else {
        const p = cellWorld(dock.room, dock.x, dock.z);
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
    if (this.mode !== 'play' || !this.inputEnabled || this.locked || this.lockFailed) return;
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

  private canStand(x: number, z: number): boolean {
    const st = this.core.state;
    const r = 0.24;
    const W = shopWidth(st);
    const xMax = -4 + W;
    const inShop = x >= -4 + r && x <= xMax - r && z >= -3 + r && z <= 3 - r;
    const back = st.upgrades.backroomDeed;
    const inBack = back && x >= -2 + r && x <= 3 - r && z >= -7 + r && z <= -3 - r;
    const inDoorway = back && x >= DOOR_X0 + r && x <= DOOR_X1 - r && z >= -3 - r && z <= -3 + r;
    if (!inShop && !inBack && !inDoorway) return false;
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
    if (this.mode !== 'play' || !this.inputEnabled) return;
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
      this.camera.position.set(this.player.x, 1.62, this.player.z);
      this.camera.rotation.set(this.player.pitch, this.player.yaw, 0, 'YXZ');
    } else if (this.mode === 'title') {
      const radius = 10.6;
      const height = 5.5;
      const cx = 0.8;
      const cz = -0.7;
      const x = cx + Math.sin(this.titleAngle) * radius;
      const z = cz + Math.cos(this.titleAngle) * radius;
      this.camera.position.set(x, height, z);
      this.camera.lookAt(cx, 1.35, cz);
    }
  }

  private updateTitle(dt: number): void {
    if (this.mode !== 'title') return;
    if (!this.reduceMotion) {
      this.titleAngle += dt * 0.11;
    }
  }

  // ------------------------------------------------------------------
  // Interaction raycast
  // ------------------------------------------------------------------

  getCenterHit(): WorldHit | null {
    if (this.mode !== 'play') return null;
    const targets: THREE.Object3D[] = [];
    for (const v of this.itemVisuals.values()) if (v.group.visible) targets.push(v.group);
    for (const v of this.customerVisuals.values()) targets.push(v.group);
    for (const b of this.boxVisuals) targets.push(b.group);
    if (this.rackCups) targets.push(this.rackCups);
    if (this.signMesh) targets.push(this.signMesh);
    if (this.tapGroup) targets.push(this.tapGroup);
    this.raycaster.setFromCamera(this.centerNdc, this.camera);
    this.raycaster.far = 2.95;
    const hits = this.raycaster.intersectObjects(targets, true);
    for (const h of hits) {
      if (h.distance > 2.95) continue;
      let o: THREE.Object3D | null = h.object;
      while (o) {
        const hit = o.userData.hit as WorldHit | undefined;
        if (hit) return hit;
        o = o.parent;
      }
    }
    return null;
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
      if (e.button === 0) {
        if (this.locked || this.lockFailed) {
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
    this.updatePlayer(d);
    this.sync(false);
    let activeCamera: THREE.Camera;
    if (this.mode === 'planner') {
      activeCamera = this.plannerCam;
    } else {
      this.applyPlayerCamera();
      activeCamera = this.camera;
    }
    this.postfx.render(this.scene, activeCamera, d, {
      motion: this.mode === 'play' ? 0.6 : this.mode === 'title' ? 0.25 : 0,
      reduceMotion: this.reduceMotion,
      time: this.elapsed,
    });
    this.adaptQuality(dt);
  }

  private adaptQuality(rawDt: number): void {
    if (rawDt <= 0 || rawDt > 0.25) return;
    this.frameAvg = this.frameAvg === 0 ? rawDt : this.frameAvg * 0.95 + rawDt * 0.05;
    this.qualityTimer += rawDt;
    if (this.qualityTimer < 1.5) return;
    this.qualityTimer = 0;
    let next = this.renderScale;
    if (this.frameAvg > 1 / 45 && this.renderScale > 0.65) {
      next = Math.max(0.65, this.renderScale * 0.88);
    } else if (this.frameAvg < 1 / 58 && this.renderScale < 1) {
      next = Math.min(1, this.renderScale * 1.05);
    }
    if (Math.abs(next - this.renderScale) > 0.01) {
      this.renderScale = next;
      this.resize();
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
    if (this.gridGroup) this.scene.remove(this.gridGroup);
  }
}
