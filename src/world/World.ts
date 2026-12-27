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
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'default' });
    } catch (err) {
      throw new Error('webgl_unavailable');
    }
    this.renderer = renderer;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#bfe0dc');

    this.camera = new THREE.PerspectiveCamera(58, 1, 0.05, 80);
    this.camera.rotation.order = 'YXZ';

    this.plannerCam = new THREE.OrthographicCamera(-6, 6, 4, -4, 0.1, 60);
    this.plannerCam.position.set(this.camCenter.x, 22, this.camCenter.z);
    this.plannerCam.lookAt(this.camCenter.x, 0, this.camCenter.z);
    this.plannerCam.up.set(0, 0, -1);

    const hemi = new THREE.HemisphereLight(0xfff6e2, 0x6f7d63, 1.0);
    this.scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xfff1d6, 1.25);
    dir.position.set(-7, 13, 8);
    this.scene.add(dir);
    const fill = new THREE.DirectionalLight(0xdfeaf0, 0.3);
    fill.position.set(6, 7, -8);
    this.scene.add(fill);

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
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.updatePlannerCamera();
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

  private buildExterior(): void {
    const g = this.exteriorGroup;
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 70),
      new THREE.MeshLambertMaterial({ color: 0x9cb37d }),
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, -0.04, 0);
    g.add(grass);

    const sidewalk = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 2.2),
      new THREE.MeshLambertMaterial({ color: 0xd8ccb5 }),
    );
    sidewalk.rotation.x = -Math.PI / 2;
    sidewalk.position.set(0, -0.02, 4.0);
    g.add(sidewalk);

    const street = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 4.6),
      new THREE.MeshLambertMaterial({ color: 0xa9a49b }),
    );
    street.rotation.x = -Math.PI / 2;
    street.position.set(0, -0.025, 7.5);
    g.add(street);
    for (let i = -5; i <= 5; i++) {
      const dash = new THREE.Mesh(
        new THREE.PlaneGeometry(1.4, 0.14),
        new THREE.MeshBasicMaterial({ color: 0xece1c9 }),
      );
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(i * 2.6, -0.01, 7.5);
      g.add(dash);
    }

    const treePositions: [number, number, number][] = [
      [-5.6, 4.7, 1.1],
      [5.2, 4.5, 1.25],
      [8.6, 4.4, 0.95],
      [-8.8, 5.2, 1.05],
    ];
    for (const [x, z, s] of treePositions) {
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.13 * s, 0.18 * s, 1.3 * s, 8),
        new THREE.MeshLambertMaterial({ color: 0x8a6544 }),
      );
      trunk.position.y = 0.65 * s;
      tree.add(trunk);
      const crown1 = new THREE.Mesh(
        new THREE.SphereGeometry(0.75 * s, 10, 8),
        new THREE.MeshLambertMaterial({ color: 0x6c9a66 }),
      );
      crown1.position.y = 1.75 * s;
      tree.add(crown1);
      const crown2 = new THREE.Mesh(
        new THREE.SphereGeometry(0.55 * s, 10, 8),
        new THREE.MeshLambertMaterial({ color: 0x7ca873 }),
      );
      crown2.position.set(0.42 * s, 1.45 * s, 0.12 * s);
      tree.add(crown2);
      const crown3 = new THREE.Mesh(
        new THREE.SphereGeometry(0.5 * s, 10, 8),
        new THREE.MeshLambertMaterial({ color: 0x5c8a5b }),
      );
      crown3.position.set(-0.38 * s, 1.5 * s, -0.1 * s);
      tree.add(crown3);
      // planter box
      const pot = new THREE.Mesh(
        new THREE.BoxGeometry(0.8 * s, 0.42 * s, 0.8 * s),
        new THREE.MeshLambertMaterial({ color: 0xc4774d }),
      );
      pot.position.y = 0.21 * s;
      tree.add(pot);
      tree.position.set(x, 0, z);
      g.add(tree);
    }

    // sun
    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(1.6, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfff0bf }),
    );
    sun.position.set(-14, 12, 22);
    g.add(sun);

    // benches on the sidewalk
    for (const bx of [-3.2, 3.4]) {
      const bench = new THREE.Group();
      const seat = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 0.08, 0.42),
        new THREE.MeshLambertMaterial({ color: 0xa9713f }),
      );
      seat.position.y = 0.42;
      bench.add(seat);
      const back = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 0.4, 0.07),
        new THREE.MeshLambertMaterial({ color: 0xa9713f }),
      );
      back.position.set(0, 0.66, -0.2);
      bench.add(back);
      for (const sx of [-0.5, 0.5]) {
        const leg = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 0.4, 0.36),
          new THREE.MeshLambertMaterial({ color: 0x4d5c63 }),
        );
        leg.position.set(sx, 0.2, 0);
        bench.add(leg);
      }
      bench.position.set(bx, 0, 4.3);
      g.add(bench);
    }
  }

  // ------------------------------------------------------------------
  // Interior room meshes
  // ------------------------------------------------------------------

  private disposeGroup(group: THREE.Group | null): void {
    if (!group) return;
    this.scene.remove(group);
    group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const m = o.material as THREE.Material | THREE.Material[];
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }

  private buildRooms(): void {
    this.disposeGroup(this.roomGroup);
    this.roomGroup = new THREE.Group();
    this.wallsRoot = new THREE.Group();
    this.ceilingGroup = new THREE.Group();
    this.tapGroup = null;
    this.signMesh = null;
    this.expansionMesh = null;
    const st = this.core.state;
    const W = shopWidth(st);
    const expanded = st.upgrades.shopExpansion;
    const backOwned = st.upgrades.backroomDeed;
    const wallMat = new THREE.MeshLambertMaterial({ color: 0xefe2c6 });
    const trimMat = new THREE.MeshLambertMaterial({ color: 0x9a8a6f });
    const woodMat = new THREE.MeshLambertMaterial({ color: 0xb77c45 });

    const addWall = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      m.position.set(x, y, z);
      this.wallsRoot!.add(m);
      return m;
    };

    // Floors
    const shopFloorTex = woodTexture().clone();
    shopFloorTex.needsUpdate = true;
    shopFloorTex.wrapS = THREE.RepeatWrapping;
    shopFloorTex.wrapT = THREE.RepeatWrapping;
    shopFloorTex.repeat.set(W / 2, 3);
    const shopFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(W, SHOP_H),
      new THREE.MeshLambertMaterial({ map: shopFloorTex }),
    );
    shopFloor.rotation.x = -Math.PI / 2;
    shopFloor.position.set(-4 + W / 2, 0, 0);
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
      new THREE.MeshLambertMaterial({ color: 0xbfe0dc, transparent: true, opacity: 0.22, side: THREE.DoubleSide }),
    );
    glass.rotation.y = Math.PI;
    glass.position.set((winX0 + winX1) / 2, (winY0 + winY1) / 2, 3.0);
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
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.94, 2.25, 0.1), new THREE.MeshLambertMaterial({ color: 0xa9713f }));
      door.position.set(0.5, 1.125, -3.0);
      this.roomGroup.add(door);
      const handle = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshLambertMaterial({ color: 0xe3c06a }));
      handle.position.set(0.18, 1.05, -2.93);
      this.roomGroup.add(handle);
      for (const py of [0.5, 1.45]) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.62, 0.03), new THREE.MeshLambertMaterial({ color: 0x976138 }));
        panel.position.set(0.5, py, -2.94);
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
      new THREE.MeshLambertMaterial({ color: 0xf2e8d4 }),
    );
    shopCeil.rotation.x = Math.PI / 2;
    shopCeil.position.set(-4 + W / 2, SHOP_WALL_H - 0.02, 0);
    this.ceilingGroup.add(shopCeil);

    // Locked expansion panel (visible only in planner for shop when not owned)
    if (!expanded) {
      const exp = new THREE.Mesh(
        new THREE.PlaneGeometry(3, SHOP_H),
        new THREE.MeshBasicMaterial({ map: expansionTexture(), transparent: true }),
      );
      exp.rotation.x = -Math.PI / 2;
      exp.position.set(4 + 1.5, 0.02, 0);
      exp.visible = false;
      this.expansionMesh = exp;
      this.roomGroup.add(exp);
    }

    // ---------------- Backroom ----------------
    if (backOwned) {
      const backTex = backFloorTexture().clone();
      backTex.needsUpdate = true;
      backTex.wrapS = THREE.RepeatWrapping;
      backTex.wrapT = THREE.RepeatWrapping;
      backTex.repeat.set(5 / 1.6, 4 / 1.6);
      const backFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(5, 4),
        new THREE.MeshLambertMaterial({ map: backTex }),
      );
      backFloor.rotation.x = -Math.PI / 2;
      backFloor.position.set(0.5, 0.004, -5);
      this.roomGroup.add(backFloor);

      // backroom outer walls (south wall is shared shop north wall with the doorway)
      addWall(WALL_T, SHOP_WALL_H, 4, -2 - WALL_T / 2, SHOP_WALL_H / 2, -5);
      addWall(WALL_T, SHOP_WALL_H, 4, 3 + WALL_T / 2, SHOP_WALL_H / 2, -5);
      addWall(5, SHOP_WALL_H, WALL_T, 0.5, SHOP_WALL_H / 2, -7 - WALL_T / 2);

      const backCeil = new THREE.Mesh(
        new THREE.PlaneGeometry(5, 4),
        new THREE.MeshLambertMaterial({ color: 0xece1cc }),
      );
      backCeil.rotation.x = Math.PI / 2;
      backCeil.position.set(0.5, SHOP_WALL_H - 0.02, -5);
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
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.78, 0.72), new THREE.MeshLambertMaterial({ color: 0xb9b3a5 }));
      stand.position.y = 0.39;
      tap.add(stand);
      const tub = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.56), new THREE.MeshLambertMaterial({ color: 0xe6e0d3 }));
      tub.position.y = 0.82;
      tap.add(tub);
      const water = new THREE.Mesh(
        new THREE.PlaneGeometry(0.5, 0.44),
        new THREE.MeshLambertMaterial({ color: 0x7fc4cf }),
      );
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.875;
      tap.add(water);
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.44, 8), new THREE.MeshLambertMaterial({ color: 0x6f7d85 }));
      pipe.position.set(0, 1.08, -0.28);
      tap.add(pipe);
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.34, 8), new THREE.MeshLambertMaterial({ color: 0x6f7d85 }));
      spout.rotation.x = Math.PI / 2;
      spout.position.set(0, 1.28, -0.13);
      tap.add(spout);
      const knobL = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8), new THREE.MeshLambertMaterial({ color: 0xc97b56 }));
      knobL.rotation.z = Math.PI / 2;
      knobL.position.set(-0.2, 0.98, -0.3);
      tap.add(knobL);
      const knobR = knobL.clone();
      knobR.position.x = 0.2;
      tap.add(knobR);
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(0.42, 0.2),
        new THREE.MeshBasicMaterial({ map: textTexture(copy.world3d.tap, { bg: '#f6ecd8', fg: '#2e2921', size: 64 }) }),
      );
      label.position.set(0, 0.36, 0.365);
      tap.add(label);
      tap.position.set(tw.x, 0, tw.z);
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
      new THREE.MeshLambertMaterial({ color: 0x8a653f }),
    );
    signGroup.add(board);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(0.78, 0.42),
      new THREE.MeshBasicMaterial({ map: textTexture(copy.world3d.closed, { w: 384, h: 192, bg: '#f6ecd8', fg: '#3a3127', size: 84 }) }),
    );
    face.position.z = -0.03;
    face.rotation.y = Math.PI;
    face.userData.hit = { type: 'sign' };
    this.signMesh = face;
    signGroup.add(face);
    // little chain/pole above
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.36, 6), new THREE.MeshLambertMaterial({ color: 0x4d5c63 }));
    rod.position.set(0, 0.4, 0);
    signGroup.add(rod);
    signGroup.position.set(-1.25, 2.08, 2.94);
    this.signPivot = signGroup;
    this.roomGroup.add(signGroup);
    this.signOpen = null;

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
      pts.push(o.x + x, 0.03, o.z, o.x + x, 0.03, o.z + dims.h);
    }
    for (let z = 0; z <= dims.h; z++) {
      pts.push(o.x, 0.03, o.z + z, o.x + dims.w, 0.03, o.z + z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x5d5344, transparent: true, opacity: 0.38 }));
    g.add(lines);
    // highlight hovered cell
    const hl = new THREE.Mesh(
      new THREE.PlaneGeometry(0.94, 0.94),
      new THREE.MeshBasicMaterial({ color: 0x3f8a48, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    hl.rotation.x = -Math.PI / 2;
    hl.position.set(0, 0.04, 0);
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
        this.ghostHighlight.position.set(w.x, 0.04, w.z);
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
      new THREE.CylinderGeometry(0.07, 0.055, 0.12, 10),
      new THREE.MeshLambertMaterial({ color: 0xf8f2e2 }),
    );
    cup.position.y = 0.06;
    g.add(cup);
    const tea = new THREE.Mesh(
      new THREE.CylinderGeometry(0.058, 0.058, 0.012, 10),
      new THREE.MeshLambertMaterial({ color: 0x8f6a3f }),
    );
    tea.position.y = 0.122;
    g.add(tea);
    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.066, 0.06, 0.045, 10),
      new THREE.MeshLambertMaterial({ color: 0x3f7770 }),
    );
    sleeve.position.y = 0.066;
    g.add(sleeve);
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
        const mat = this.signMesh.material as THREE.MeshBasicMaterial;
        mat.map = isOpen
          ? textTexture(copy.world3d.open, { w: 384, h: 192, bg: '#2f6b5e', fg: '#fffaf0', size: 88 })
          : textTexture(copy.world3d.closed, { w: 384, h: 192, bg: '#f6ecd8', fg: '#3a3127', size: 80 });
        mat.needsUpdate = true;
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
          new THREE.MeshLambertMaterial({ color: 0xc99a64 }),
        );
        body.position.y = 0.2;
        g.add(body);
        const tape = new THREE.Mesh(
          new THREE.BoxGeometry(0.56, 0.03, 0.13),
          new THREE.MeshLambertMaterial({ color: 0xe8d7b0 }),
        );
        tape.position.y = 0.405;
        g.add(tape);
        const label = new THREE.Mesh(
          new THREE.PlaneGeometry(0.22, 0.16),
          new THREE.MeshBasicMaterial({ map: textTexture(copy.world3d.box, { bg: '#f8f0de', fg: '#5d4a32', size: 64 }) }),
        );
        label.position.set(0.1, 0.22, 0.255);
        g.add(label);
        g.traverse((o) => {
          if (o instanceof THREE.Mesh) o.userData.hit = { type: 'box', boxId: box.id };
        });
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
      const radius = 11.5;
      const height = 7.4;
      const cx = 0.8;
      const cz = -0.7;
      const x = cx + Math.sin(this.titleAngle) * radius;
      const z = cz + Math.cos(this.titleAngle) * radius;
      this.camera.position.set(x, height, z);
      this.camera.lookAt(cx, 0.7, cz);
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
    if (this.mode === 'play') {
      this.applyPlayerCamera();
      this.renderer.render(this.scene, this.camera);
    } else if (this.mode === 'planner') {
      this.renderer.render(this.scene, this.plannerCam);
    } else {
      this.applyPlayerCamera();
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose(): void {
    this.renderer.dispose();
    this.clearDynamicVisuals();
    this.disposeGroup(this.roomGroup);
    this.disposeGroup(this.exteriorGroup);
    if (this.gridGroup) this.scene.remove(this.gridGroup);
  }
}
