import {
  BACK_W,
  BACK_H,
  CHEAT_MONEY,
  FERT_KEY,
  INGREDIENTS,
  INGREDIENT_IDS,
  ITEM_DEFS,
  GROWABLE_IDS,
  LEVEL_XP,
  MAX_LEVEL,
  PACK_IDS,
  START_DAY,
  START_MONEY,
  UPGRADE_IDS,
  packKey,
  rawKey,
  seedKey,
} from './config';
import type {
  Box,
  GameState,
  ItemType,
  PackId,
  PlacedItem,
  Rot,
  RoomId,
  UpgradeId,
} from './types';

export const SAVE_VERSION = 1;

export function emptyPlot() {
  return { crop: null, stage: 0, watered: false, fertilized: false };
}

export function makeItem(
  uid: string,
  type: ItemType,
  room: RoomId,
  x: number,
  z: number,
  rot: Rot = 0,
): PlacedItem {
  return {
    uid,
    type,
    room,
    x,
    z,
    rot,
    modules: {},
    shelf: {},
    plot: type === 'growplot' ? emptyPlot() : null,
  };
}

export function defaultAutoTargets(): Record<string, number> {
  const targets: Record<string, number> = {};
  for (const id of INGREDIENT_IDS) targets[rawKey(id)] = 12;
  for (const id of GROWABLE_IDS) targets[seedKey(id)] = 9;
  targets[FERT_KEY] = 4;
  for (const id of PACK_IDS) targets[packKey(id)] = 12;
  return targets;
}

export function allUpgradesFalse(): Record<UpgradeId, boolean> {
  return {
    backroomDeed: false,
    wateringCan: false,
    cozyCushions: false,
    steadyHands: false,
    shopExpansion: false,
    servingTray: false,
    windowSign: false,
    richCompost: false,
    autoBrewer: false,
    autoCashier: false,
  };
}

export function createInitialState(seed = 20261226): GameState {
  const s: GameState = {
    version: SAVE_VERSION,
    seed,
    rng: seed | 0,
    settings: {
      sensitivity: 1,
      music: 0.35,
      sfx: 0.7,
      reduceMotion: false,
      hints: true,
    },
    phase: 'morning',
    day: START_DAY,
    money: START_MONEY,
    xp: 0,
    storage: {},
    items: [],
    nextUid: 1,
    upgrades: allUpgradesFalse(),
    pendingItems: {},
    canCharges: 0,
    autoOrder: {
      targets: defaultAutoTargets(),
      reserve: 3000,
      gardenCrop: null,
    },
    boxes: [],
    nextBoxId: 1,
    pendingDeliveries: [],
    orderSeq: 1,
    flags: {
      tutorialDone: false,
      completedSeen: false,
      cheat: false,
    },
    lastSummary: null,
  };

  const add = (type: ItemType, room: RoomId, x: number, z: number, rot: Rot = 0): PlacedItem => {
    const it = makeItem(`i${s.nextUid++}`, type, room, x, z, rot);
    s.items.push(it);
    return it;
  };

  add('storage', 'shop', 1, 0);
  add('teabar', 'shop', 2, 0);
  add('chopping', 'shop', 5, 0);
  const shelf = add('shelf', 'shop', 6, 0);
  shelf.shelf = { gentle: 6, cozy: 4 } satisfies Partial<Record<PackId, number>>;
  add('cashier', 'shop', 1, 2, 0);
  add('table', 'shop', 5, 2);
  add('chair', 'shop', 6, 2);
  add('chair', 'shop', 5, 3);
  add('table', 'shop', 7, 4);
  add('chair', 'shop', 7, 3);
  add('chair', 'shop', 6, 4);
  add('plant', 'shop', 0, 5);

  s.storage[rawKey('green')] = 8;
  s.storage[rawKey('chamomile')] = 8;

  return s;
}

export function applyCheat(state: GameState): void {
  state.xp = Math.max(state.xp, LEVEL_XP[MAX_LEVEL - 1]);
  state.money = CHEAT_MONEY;
  for (const id of UPGRADE_IDS) state.upgrades[id] = true;
  state.flags.cheat = true;
}

export function newUid(state: GameState): string {
  return `i${state.nextUid++}`;
}

export function newBox(state: GameState, contents: Record<string, number>): Box {
  const box: Box = { id: state.nextBoxId++, contents: { ...contents } };
  state.boxes.push(box);
  return box;
}

export function stockOf(state: GameState, key: string): number {
  return state.storage[key] ?? 0;
}

export function addStock(state: GameState, key: string, qty: number): void {
  if (qty <= 0) return;
  state.storage[key] = (state.storage[key] ?? 0) + qty;
}

export function takeStock(state: GameState, key: string, qty: number): boolean {
  if (qty <= 0) return true;
  if ((state.storage[key] ?? 0) < qty) return false;
  state.storage[key] = (state.storage[key] ?? 0) - qty;
  if (state.storage[key] <= 0) delete state.storage[key];
  return true;
}

export function shelfTotal(shelf: Partial<Record<PackId, number>>): number {
  let n = 0;
  for (const id of PACK_IDS) n += shelf[id] ?? 0;
  return n;
}

export function allShelfStock(state: GameState, pack: PackId): number {
  let n = 0;
  for (const it of state.items) {
    if (it.type === 'shelf') n += it.shelf[pack] ?? 0;
  }
  return n;
}

export function cloneState<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Fill in fields that may be missing from an older save of the same version. */
export function normalizeState(raw: unknown): GameState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<GameState>;
  if (r.version !== SAVE_VERSION) return null;
  if (typeof r.day !== 'number' || typeof r.money !== 'number' || typeof r.xp !== 'number') return null;
  if (!Array.isArray(r.items) || !r.settings || typeof r.settings !== 'object') return null;
  if (!r.upgrades || typeof r.upgrades !== 'object') return null;

  const base = createInitialState(typeof r.seed === 'number' ? r.seed : 20261226);
  const state: GameState = {
    ...base,
    ...r,
    settings: { ...base.settings, ...r.settings },
    upgrades: { ...base.upgrades, ...r.upgrades },
    storage: { ...(r.storage ?? {}) },
    items: r.items.map((it) => ({
      ...makeItem(it.uid, it.type, it.room, it.x, it.z, it.rot),
      ...it,
      modules: { ...(it.modules ?? {}) },
      shelf: { ...(it.shelf ?? {}) },
      plot: it.type === 'growplot' ? { ...emptyPlot(), ...(it.plot ?? {}) } : null,
    })),
    autoOrder: {
      targets: { ...defaultAutoTargets(), ...(r.autoOrder?.targets ?? {}) },
      reserve: typeof r.autoOrder?.reserve === 'number' ? r.autoOrder.reserve : 3000,
      gardenCrop: r.autoOrder?.gardenCrop ?? null,
    },
    boxes: Array.isArray(r.boxes) ? r.boxes : [],
    pendingDeliveries: Array.isArray(r.pendingDeliveries) ? r.pendingDeliveries : [],
    pendingItems: { ...(r.pendingItems ?? {}) },
    flags: { ...base.flags, ...(r.flags ?? {}) },
    lastSummary: r.lastSummary ? { ...r.lastSummary, purchases: r.lastSummary.purchases ?? 0 } : null,
    phase: r.phase === 'summary' ? 'summary' : 'morning',
  };
  if (!state.items.some((it) => it.type === 'cashier')) return null;
  return state;
}

export function ingredientIdsForStation(type: ItemType): string[] {
  if (type === 'chopping') return INGREDIENT_IDS.filter((id) => INGREDIENTS[id].prep === 'chop');
  if (type === 'grinder') return INGREDIENT_IDS.filter((id) => INGREDIENTS[id].prep === 'grind');
  if (type === 'press') return INGREDIENT_IDS.filter((id) => INGREDIENTS[id].prep === 'press');
  return [];
}

export function roomSizeForDef(type: ItemType): { w: number; d: number } {
  return { w: ITEM_DEFS[type].w, d: ITEM_DEFS[type].d };
}

export const BACKROOM_DIMS = { w: BACK_W, h: BACK_H };
