import {
  BACK_H,
  BACK_W,
  BOOTH_PATIENCE,
  COUCH_PATIENCE,
  COZY_CAP,
  COZY_CUSHIONS_PATIENCE,
  COZY_PER_POINT,
  ITEM_DEFS,
  SHOP_EXPANDED_W,
  SHOP_H,
  SHOP_START_W,
  SEAT_PATIENCE,
} from './config';
import type { ItemType, PlacedItem, RoomId, Rot, GameState } from './types';

export interface Cell {
  x: number;
  z: number;
}

export type ValidationCode =
  | 'ok'
  | 'bounds'
  | 'fixed'
  | 'overlap'
  | 'room'
  | 'back_unreachable'
  | 'no_access'
  | 'cashier_blocked'
  | 'table_no_chair'
  | 'chair_no_table'
  | 'seat_blocked'
  | 'prep_no_teabar'
  | 'grow_limit'
  | 'room_locked';

export type Validation = { ok: true } | { ok: false; code: ValidationCode };

export const SHOP_ENTRY: Cell = { x: 3, z: 5 };
export const DELIVERY_MAT: Cell = { x: 4, z: 5 };
export const SHOP_BACK_DOOR: Cell = { x: 4, z: 0 };
export const BACK_DOOR: Cell = { x: 2, z: 3 };
export const BACK_TAP: Cell = { x: 0, z: 0 };

export const FIXED_CELLS: Record<RoomId, Cell[]> = {
  shop: [SHOP_ENTRY, DELIVERY_MAT, SHOP_BACK_DOOR],
  backroom: [BACK_DOOR, BACK_TAP],
};

export function shopWidth(state: GameState): number {
  return state.upgrades.shopExpansion ? SHOP_EXPANDED_W : SHOP_START_W;
}

export function roomDims(state: GameState, room: RoomId): { w: number; h: number } {
  return room === 'shop' ? { w: shopWidth(state), h: SHOP_H } : { w: BACK_W, h: BACK_H };
}

export function cellKey(x: number, z: number): string {
  return `${x},${z}`;
}

export function blockedKey(room: RoomId, x: number, z: number): string {
  return `${room}:${x},${z}`;
}

export function inBounds(state: GameState, room: RoomId, x: number, z: number): boolean {
  const d = roomDims(state, room);
  return x >= 0 && z >= 0 && x < d.w && z < d.h;
}

export function isFixedCell(room: RoomId, x: number, z: number): boolean {
  return FIXED_CELLS[room].some((c) => c.x === x && c.z === z);
}

/** Facing direction for rotations 0..3: south, west, north, east. */
export function rotationDir(rot: Rot): Cell {
  if (rot === 1) return { x: -1, z: 0 };
  if (rot === 2) return { x: 0, z: -1 };
  if (rot === 3) return { x: 1, z: 0 };
  return { x: 0, z: 1 };
}

export function footprintSize(type: ItemType, rot: Rot): { w: number; d: number } {
  const def = ITEM_DEFS[type];
  return rot % 2 === 0 ? { w: def.w, d: def.d } : { w: def.d, d: def.w };
}

export function footprint(item: Pick<PlacedItem, 'type' | 'x' | 'z' | 'rot'>): Cell[] {
  const { w, d } = footprintSize(item.type, item.rot);
  const cells: Cell[] = [];
  for (let dz = 0; dz < d; dz++) {
    for (let dx = 0; dx < w; dx++) cells.push({ x: item.x + dx, z: item.z + dz });
  }
  return cells;
}

export function itemCenter(item: Pick<PlacedItem, 'type' | 'x' | 'z' | 'rot'>): { x: number; z: number } {
  const { w, d } = footprintSize(item.type, item.rot);
  return { x: item.x + (w - 1) / 2, z: item.z + (d - 1) / 2 };
}

export function queueCells(item: PlacedItem): Cell[] {
  const dir = rotationDir(item.rot);
  return [1, 2, 3].map((n) => ({ x: item.x + dir.x * n, z: item.z + dir.z * n }));
}

export const NEIGHBOR_ORDER: Cell[] = [
  { x: 0, z: -1 },
  { x: 1, z: 0 },
  { x: 0, z: 1 },
  { x: -1, z: 0 },
];

export function neighbors(x: number, z: number): Cell[] {
  return NEIGHBOR_ORDER.map((o) => ({ x: x + o.x, z: z + o.z }));
}

export function itemAt(items: PlacedItem[], room: RoomId, x: number, z: number, type?: ItemType): PlacedItem | undefined {
  return items.find(
    (it) =>
      it.room === room &&
      (!type || it.type === type) &&
      footprint(it).some((c) => c.x === x && c.z === z),
  );
}

export function blockedCells(items: PlacedItem[]): Set<string> {
  const blocked = new Set<string>();
  for (const it of items) {
    if (!ITEM_DEFS[it.type].blocking) continue;
    for (const c of footprint(it)) blocked.add(blockedKey(it.room, c.x, c.z));
  }
  return blocked;
}

function walkable(
  state: GameState,
  blocked: Set<string>,
  room: RoomId,
  x: number,
  z: number,
): boolean {
  return inBounds(state, room, x, z) && !blocked.has(blockedKey(room, x, z));
}

function bfsReach(
  state: GameState,
  blocked: Set<string>,
  room: RoomId,
  starts: Cell[],
): Set<string> {
  const seen = new Set<string>();
  const queue: Cell[] = [];
  for (const s of starts) {
    if (!walkable(state, blocked, room, s.x, s.z)) continue;
    const k = cellKey(s.x, s.z);
    if (!seen.has(k)) {
      seen.add(k);
      queue.push({ x: s.x, z: s.z });
    }
  }
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (const n of neighbors(cur.x, cur.z)) {
      const k = cellKey(n.x, n.z);
      if (seen.has(k)) continue;
      if (!walkable(state, blocked, room, n.x, n.z)) continue;
      seen.add(k);
      queue.push(n);
    }
  }
  return seen;
}

export interface Reachability {
  blocked: Set<string>;
  shop: Set<string>;
  back: Set<string>;
}

export function layoutReach(state: GameState, items: PlacedItem[]): Reachability {
  const blocked = blockedCells(items);
  const shop = bfsReach(state, blocked, 'shop', [SHOP_ENTRY]);
  const back = state.upgrades.backroomDeed
    ? bfsReach(state, blocked, 'backroom', [BACK_DOOR])
    : new Set<string>();
  return { blocked, shop, back };
}

export function reachableFromEntry(state: GameState, items: PlacedItem[]): Set<string> {
  return layoutReach(state, items).shop;
}

export function itemAccessCells(item: PlacedItem): Cell[] {
  const seen = new Set<string>();
  const out: Cell[] = [];
  for (const c of footprint(item)) {
    for (const n of neighbors(c.x, c.z)) {
      const k = cellKey(n.x, n.z);
      if (seen.has(k)) continue;
      const inside = footprint(item).some((fc) => fc.x === n.x && fc.z === n.z);
      if (inside) continue;
      seen.add(k);
      out.push(n);
    }
  }
  return out;
}

function reachSetForRoom(reach: Reachability, room: RoomId): Set<string> {
  return room === 'shop' ? reach.shop : reach.back;
}

function hasReachableNeighbor(item: PlacedItem, reach: Set<string>): boolean {
  return itemAccessCells(item).some((c) => reach.has(cellKey(c.x, c.z)));
}

function tablesAdjacentToChair(chair: PlacedItem, items: PlacedItem[]): PlacedItem[] {
  const chairCell = { x: chair.x, z: chair.z };
  return items.filter(
    (it) =>
      it.room === chair.room &&
      it.type === 'table' &&
      itemAccessCells(it).some((n) => n.x === chairCell.x && n.z === chairCell.z),
  );
}

function chairApproachCells(chair: PlacedItem, items: PlacedItem[], blocked: Set<string>, reach: Set<string>): Cell[] {
  const adjTables = tablesAdjacentToChair(chair, items);
  const tableCells = new Set<string>();
  for (const t of adjTables) for (const c of footprint(t)) tableCells.add(cellKey(c.x, c.z));
  return neighbors(chair.x, chair.z).filter(
    (n) =>
      !blocked.has(blockedKey(chair.room, n.x, n.z)) &&
      !tableCells.has(cellKey(n.x, n.z)) &&
      reach.has(cellKey(n.x, n.z)),
  );
}

export function validateLayout(state: GameState, items: PlacedItem[]): Validation {
  const blocked = new Set<string>();
  const rugs = new Set<string>();

  // Footprints, bounds, room fit and overlap.
  for (const it of items) {
    const def = ITEM_DEFS[it.type];
    if (def.room !== it.room) return { ok: false, code: 'room' };
    for (const c of footprint(it)) {
      if (!inBounds(state, it.room, c.x, c.z)) return { ok: false, code: 'bounds' };
      if (isFixedCell(it.room, c.x, c.z)) return { ok: false, code: 'fixed' };
      const bk = blockedKey(it.room, c.x, c.z);
      if (def.blocking) {
        if (blocked.has(bk)) return { ok: false, code: 'overlap' };
        blocked.add(bk);
      } else {
        const ck = blockedKey(it.room, c.x, c.z);
        if (rugs.has(ck)) return { ok: false, code: 'overlap' };
        rugs.add(ck);
      }
    }
    if (it.type === 'growplot' && items.filter((x) => x.type === 'growplot').length > 8) {
      return { ok: false, code: 'grow_limit' };
    }
  }

  const shopReach = bfsReach(state, blocked, 'shop', [SHOP_ENTRY]);
  const backOwned = state.upgrades.backroomDeed;
  const backReach = backOwned ? bfsReach(state, blocked, 'backroom', [BACK_DOOR]) : new Set<string>();

  if (backOwned) {
    if (!shopReach.has(cellKey(SHOP_BACK_DOOR.x, SHOP_BACK_DOOR.z))) {
      return { ok: false, code: 'back_unreachable' };
    }
    const tapAccess = neighbors(BACK_TAP.x, BACK_TAP.z).some((n) => backReach.has(cellKey(n.x, n.z)));
    if (!tapAccess) return { ok: false, code: 'back_unreachable' };
  }

  for (const it of items) {
    const def = ITEM_DEFS[it.type];
    const reach = reachSetForRoom({ blocked, shop: shopReach, back: backReach }, it.room);
    if (it.room === 'backroom' && !backOwned) return { ok: false, code: 'room_locked' };

    switch (it.type) {
      case 'cashier': {
        for (const q of queueCells(it)) {
          if (!inBounds(state, 'shop', q.x, q.z) || !shopReach.has(cellKey(q.x, q.z))) {
            return { ok: false, code: 'cashier_blocked' };
          }
        }
        break;
      }
      case 'teabar':
      case 'chopping':
      case 'grinder':
      case 'press':
      case 'storage':
      case 'shelf':
      case 'stockbot':
      case 'serverbot': {
        if (!hasReachableNeighbor(it, shopReach)) return { ok: false, code: 'no_access' };
        break;
      }
      case 'preprobot': {
        if (!hasReachableNeighbor(it, shopReach)) return { ok: false, code: 'no_access' };
        const touchesBar = items.some(
          (o) =>
            o.type === 'teabar' &&
            o.room === 'shop' &&
            footprint(o).some((tc) => footprint(it).some((pc) => Math.abs(tc.x - pc.x) + Math.abs(tc.z - pc.z) === 1)),
        );
        if (!touchesBar) return { ok: false, code: 'prep_no_teabar' };
        break;
      }
      case 'growplot':
      case 'gardenbot': {
        if (!hasReachableNeighbor(it, reach)) return { ok: false, code: 'no_access' };
        break;
      }
      case 'table': {
        const hasChair = items.some((o) => o.type === 'chair' && o.room === it.room && tablesAdjacentToChair(o, [it]).length > 0);
        if (!hasChair) return { ok: false, code: 'table_no_chair' };
        break;
      }
      case 'chair': {
        const adj = tablesAdjacentToChair(it, items);
        if (adj.length === 0) return { ok: false, code: 'chair_no_table' };
        const approach = chairApproachCells(it, items, blocked, shopReach);
        if (approach.length === 0) return { ok: false, code: 'seat_blocked' };
        break;
      }
      case 'couch':
      case 'booth': {
        if (!hasReachableNeighbor(it, shopReach)) return { ok: false, code: 'seat_blocked' };
        break;
      }
      default:
        break;
    }
    void def;
  }
  return { ok: true };
}

export interface SeatInfo {
  key: string;
  itemUid: string;
  itemType: ItemType;
  index: number;
  approach: Cell;
  /** Grid-coordinate seat center. y is added by the view. */
  ax: number;
  az: number;
  fx: number;
  fz: number;
  comfort: number;
}

export function seatList(state: GameState, items: PlacedItem[]): SeatInfo[] {
  const reach = layoutReach(state, items);
  const seats: SeatInfo[] = [];
  for (const it of items) {
    if (it.room !== 'shop') continue;
    if (it.type === 'chair') {
      const adj = tablesAdjacentToChair(it, items);
      if (adj.length === 0) continue;
      const approachCells = chairApproachCells(it, items, reach.blocked, reach.shop);
      if (approachCells.length === 0) continue;
      const t = adj[0];
      const tc = itemCenter(t);
      const dx = tc.x - it.x;
      const dz = tc.z - it.z;
      const len = Math.hypot(dx, dz) || 1;
      seats.push({
        key: `${it.uid}:0`,
        itemUid: it.uid,
        itemType: 'chair',
        index: 0,
        approach: approachCells[0],
        ax: it.x,
        az: it.z,
        fx: dx / len,
        fz: dz / len,
        comfort: 1,
      });
    } else if (it.type === 'couch') {
      const approachCells = itemAccessCells(it).filter((c) => reach.shop.has(cellKey(c.x, c.z)));
      if (approachCells.length === 0) continue;
      const c = itemCenter(it);
      const f = rotationDir(it.rot);
      const lateral = it.rot % 2 === 0 ? { x: 1, z: 0 } : { x: 0, z: 1 };
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? -0.45 : 0.45;
        seats.push({
          key: `${it.uid}:${i}`,
          itemUid: it.uid,
          itemType: 'couch',
          index: i,
          approach: approachCells[0],
          ax: c.x + lateral.x * side,
          az: c.z + lateral.z * side,
          fx: f.x,
          fz: f.z,
          comfort: COUCH_PATIENCE,
        });
      }
    } else if (it.type === 'booth') {
      const approachCells = itemAccessCells(it).filter((c) => reach.shop.has(cellKey(c.x, c.z)));
      if (approachCells.length === 0) continue;
      const c = itemCenter(it);
      const f = rotationDir(it.rot);
      const lateral = it.rot % 2 === 0 ? { x: 1, z: 0 } : { x: 0, z: 1 };
      for (let i = 0; i < 4; i++) {
        const side = i % 2 === 0 ? -0.4 : 0.4;
        const front = i < 2 ? -0.48 : 0.48;
        seats.push({
          key: `${it.uid}:${i}`,
          itemUid: it.uid,
          itemType: 'booth',
          index: i,
          approach: approachCells[0],
          ax: c.x + lateral.x * side + f.x * front,
          az: c.z + lateral.z * side + f.z * front,
          fx: i < 2 ? f.x : -f.x,
          fz: i < 2 ? f.z : -f.z,
          comfort: BOOTH_PATIENCE,
        });
      }
    }
  }
  return seats;
}

export function seatByKey(state: GameState, items: PlacedItem[], key: string): SeatInfo | undefined {
  return seatList(state, items).find((s) => s.key === key);
}

export function decorMultiplier(state: GameState): number {
  let cozy = 0;
  for (const it of state.items) {
    if (it.room !== 'shop') continue;
    cozy += ITEM_DEFS[it.type].cozy;
  }
  return 1 + Math.min(COZY_CAP, COZY_PER_POINT * cozy);
}

export function seatPatience(
  state: GameState,
  seat: Pick<SeatInfo, 'comfort'>,
): number {
  const cushions = state.upgrades.cozyCushions ? COZY_CUSHIONS_PATIENCE : 1;
  return SEAT_PATIENCE * seat.comfort * cushions * decorMultiplier(state);
}

/**
 * BFS path from `from` to the nearest target cell. Returns the cells to walk
 * through after `from`, ending at the chosen target. Returns [] if already
 * there, or null if no target is reachable.
 */
export function findPath(
  state: GameState,
  items: PlacedItem[],
  room: RoomId,
  from: Cell,
  targets: Cell[],
): Cell[] | null {
  const blocked = blockedCells(items);
  const targetKeys = new Set<string>();
  for (const t of targets) {
    if (walkable(state, blocked, room, t.x, t.z)) targetKeys.add(cellKey(t.x, t.z));
  }
  if (targetKeys.size === 0) return null;
  if (targetKeys.has(cellKey(from.x, from.z))) return [];

  const startKey = cellKey(from.x, from.z);
  const prev = new Map<string, string | null>();
  const cells = new Map<string, Cell>();
  const queue: Cell[] = [from];
  prev.set(startKey, null);
  cells.set(startKey, from);
  let head = 0;
  let found: string | null = null;

  while (head < queue.length) {
    const cur = queue[head++];
    for (const n of neighbors(cur.x, cur.z)) {
      const k = cellKey(n.x, n.z);
      if (prev.has(k)) continue;
      if (!walkable(state, blocked, room, n.x, n.z)) continue;
      prev.set(k, cellKey(cur.x, cur.z));
      cells.set(k, n);
      if (targetKeys.has(k)) {
        found = k;
        head = queue.length;
        break;
      }
      queue.push(n);
    }
  }
  if (found === null) return null;
  const path: Cell[] = [];
  let cur: string | null = found;
  while (cur !== null) {
    const p: string | null | undefined = prev.get(cur);
    if (p === null || p === undefined) break;
    path.push(cells.get(cur)!);
    cur = p;
  }
  path.reverse();
  return path;
}

export function nearestAccessPath(
  state: GameState,
  items: PlacedItem[],
  item: PlacedItem,
  from: Cell,
): Cell[] | null {
  return findPath(state, items, item.room, from, itemAccessCells(item));
}

export function pathBetweenItems(
  state: GameState,
  items: PlacedItem[],
  fromItem: PlacedItem,
  toItem: PlacedItem,
  fromCell?: Cell,
): Cell[] | null {
  const froms = fromCell ? [fromCell] : itemAccessCells(fromItem);
  let best: Cell[] | null = null;
  for (const start of froms) {
    if (!walkable(state, blockedCells(items), fromItem.room, start.x, start.z)) continue;
    const p = nearestAccessPath(state, items, toItem, start);
    if (p && (best === null || p.length < best.length)) best = p;
  }
  return best;
}

export function adjacentToType(item: PlacedItem, type: ItemType, items: PlacedItem[]): boolean {
  return items.some(
    (o) =>
      o.room === item.room &&
      o.type === type &&
      footprint(o).some((tc) => footprint(item).some((pc) => Math.abs(tc.x - pc.x) + Math.abs(tc.z - pc.z) === 1)),
  );
}

export function countType(items: PlacedItem[], type: ItemType): number {
  return items.filter((it) => it.type === type).length;
}
