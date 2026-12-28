import {
  AUTO_BREW_SECONDS,
  AUTO_CASHIER_ORDER_SECONDS,
  AUTO_CASHIER_PAY_SECONDS,
  AUTO_ORDER_INTERVAL,
  AUTO_PREP_SECONDS,
  BOOTH_PATIENCE,
  CASE_UNITS,
  CATALOG_TYPES,
  CUSTOMER_SPEED,
  DAY_SECONDS,
  DELIVERY_FEE,
  DELIVERY_SECONDS,
  DRINK_SECONDS,
  FERT_KEY,
  GARDEN_BOT_SPEED,
  GARDEN_BOT_WORK_SECONDS,
  GOAL_REWARD_MONEY,
  GOAL_REWARD_XP,
  GROWABLE_IDS,
  INGREDIENTS,
  INGREDIENT_IDS,
  ITEM_DEFS,
  LINE_PATIENCE,
  MAX_CUSTOMERS,
  MAX_BOWL,
  MAX_CARRIED,
  MAX_LEVEL,
  MAX_PLOTS,
  MAX_PREPARED,
  ONLINE_DEFS,
  PACKS,
  PACK_IDS,
  QUEUE_LENGTH,
  ROBOT_QUALITY,
  SERVER_BOT_PICKUP_SECONDS,
  SERVER_BOT_SERVE_SECONDS,
  SERVER_BOT_SPEED,
  SHELF_CAPACITY,
  SPAWN_END,
  SPAWN_START,
  STOCK_BOT_RESTOCK_SECONDS,
  STOCK_BOT_SPEED,
  STOCK_BOT_UNPACK_SECONDS,
  UPGRADES,
  XP_CORRECT_BASE,
  XP_HARVEST,
  XP_PER_STAR,
  XP_PLANT,
  XP_RETAIL,
  XP_SPEED_BONUS,
  TIP_SPEED_FRACTION,
  XP_WATER,
  XP_WRONG,
  MAX_WATER_XP,
  customersForDay,
  goalForDay,
  levelForXp,
  onlineCasePrice,
  onlineCaseUnits,
  packKey,
  rawKey,
  seedKey,
  stationTypeForPrep,
} from './config';
import {
  ANY_WORD,
  blendWords,
  generateOrder,
  matchesWants,
  prepForIngredient,
  rewardTip,
  unlockedIngredients,
  type BlendCounts,
  type GeneratedOrder,
} from './flavors';
import {
  BACK_DOOR,
  BACK_TAP,
  DELIVERY_MAT,
  SHOP_ENTRY,
  adjacentToType,
  cellKey,
  countType,
  findPath,
  footprint,
  inBounds,
  itemAccessCells,
  itemAt,
  itemCenter,
  layoutReach,
  nearestAccessPath,
  neighbors,
  queueCells,
  roomDims,
  seatByKey,
  seatList,
  seatPatience,
  validateLayout,
  type Cell,
  type SeatInfo,
  type ValidationCode,
} from './grid';
import { nextRandom, randomInt, randomPick } from './rng';
import {
  addStock,
  allShelfStock,
  cloneState,
  emptyPlot,
  makeItem,
  newBox,
  newUid,
  shelfTotal,
  stockOf,
  takeStock,
} from './state';
import type {
  Box,
  CustomerKind,
  GameState,
  IngredientId,
  ItemType,
  PackId,
  PaymentLine,
  PaymentRuntime,
  Phase,
  PlacedItem,
  PlotState,
  UpgradeId,
} from './types';

export type { PaymentLine, PaymentRuntime } from './types';

export type GameEvent = { type: string } & Record<string, any>;

export interface PreparedPortion {
  ingredient: IngredientId;
  stars: number;
}

export interface Cup {
  orderId: number;
  stars: number;
  auto: boolean;
  barUid: string;
  words: number[];
}

export type CustomerState =
  | 'queue'
  | 'autoPaying'
  | 'paying'
  | 'toSeat'
  | 'seated'
  | 'drinking'
  | 'leaving'
  | 'toShelf'
  | 'browsing';

export interface BasketLine {
  pack: PackId;
  qty: number;
  amount: number;
}

export interface CustomerRuntime {
  uid: string;
  kind: CustomerKind;
  state: CustomerState;
  room: 'shop';
  x: number;
  z: number;
  path: Cell[];
  colorIndex: number;
  cashierUid: string | null;
  queueCashierUid: string | null;
  seatKey: string | null;
  patience: number;
  patienceMax: number;
  orderId: number | null;
  basket: BasketLine[] | null;
  desiredPack: PackId | null;
  shelfUid: string | null;
  workTimer: number;
  drinkTimer: number;
  reserved: boolean;
}

export interface OrderRuntime {
  id: number;
  customerUid: string;
  wants: (number | null)[];
  words: number[];
  reference: BlendCounts;
  specCount: number;
  price: number;
  patience: number;
  patienceMax: number;
  state: 'waiting' | 'served' | 'failed';
  hasCup: boolean;
  fromAuto: boolean;
  autoStage: 'none' | 'prep' | 'brew';
  seatKey: string | null;
}

export type BotTask =
  | { type: 'unpack'; boxId: number }
  | { type: 'restock'; shelfUid: string; pack: PackId; qty: number }
  | { type: 'return' }
  | { type: 'pickup'; orderId: number; teabarUid: string }
  | { type: 'serve'; orderId: number }
  | { type: 'plant'; plotUid: string; crop: IngredientId }
  | { type: 'water'; plotUid: string }
  | { type: 'fertilize'; plotUid: string }
  | { type: 'harvest'; plotUid: string }
  | { type: 'refill' };

export interface BotRuntime {
  kind: 'stockbot' | 'serverbot' | 'gardenbot';
  dockUid: string;
  room: 'shop' | 'backroom';
  x: number;
  z: number;
  path: Cell[];
  state: 'idle' | 'moving' | 'working';
  timer: number;
  task: BotTask | null;
  chargeCount: number;
  lastBlocked: string | null;
  carrying: Cup | null;
  homeKey: string;
}

export interface SpawnEntry {
  at: number;
  kind: CustomerKind;
}

export interface AutoJob {
  customerUid: string;
  remaining: number;
  generated: GeneratedOrder | null;
}

export interface AutoOrderJob {
  orderId: number;
  stage: 'prep' | 'brew';
  remaining: number;
  barUid: string;
}

export interface BrewingState {
  orderId: number;
  barUid: string;
  portions: PreparedPortion[];
}

export interface PrepState {
  ingredient: IngredientId;
}

export interface Runtime {
  customers: CustomerRuntime[];
  orders: OrderRuntime[];
  carried: Partial<Record<IngredientId, number>>;
  pickupRack: Cup[];
  heldCups: Cup[];
  bowl: PreparedPortion[];
  prepared: PreparedPortion[];
  activePrep: PrepState | null;
  brewing: BrewingState | null;
  payment: PaymentRuntime | null;
  cashierQueues: Record<string, string[]>;
  queueReservations: Record<string, number>;
  autoJobs: Record<string, AutoJob>;
  autoJob: AutoOrderJob | null;
  bots: Record<string, BotRuntime>;
  spawnPlan: SpawnEntry[];
  nextSpawnIdx: number;
  spawnWaitStart: number | null;
  customersToday: number;
  goalTea: number;
  goalRetail: number;
  servedTea: number;
  servedRetail: number;
  teaSalesToday: number;
  retailSalesToday: number;
  tipsToday: number;
  refundsDue: number;
  stockSpentToday: number;
  otherSpendToday: number;
  moneyAtDayStart: number;
  waterXpToday: number;
  autoOrderTimer: number;
  autoOrderBlockedFunds: boolean;
  elapsed: number;
  timeLeft: number;
  nextCustId: number;
  nextPaymentId: number;
}

export type ActionError =
  | ValidationCode
  | 'phase'
  | 'money'
  | 'not_found'
  | 'empty'
  | 'full'
  | 'no_match'
  | 'need_can'
  | 'can_empty'
  | 'no_seed'
  | 'no_fert'
  | 'not_ripe'
  | 'already_watered'
  | 'already_fertilized'
  | 'wrong_phase'
  | 'no_order'
  | 'in_use'
  | 'owned'
  | 'level'
  | 'requires'
  | 'need_teabar'
  | 'need_chain'
  | 'not_sellable'
  | 'last_one'
  | 'has_crop'
  | 'max'
  | 'hands_full'
  | 'locked'
  | 'nothing';

export type ActionResult = { ok: true } | { ok: false; code: ActionError };

const ok: ActionResult = { ok: true };
const fail = (code: ActionError): ActionResult => ({ ok: false, code });

export class GameCore {
  state: GameState;
  runtime: Runtime;
  events: GameEvent[] = [];

  constructor(state: GameState) {
    this.state = state;
    this.runtime = this.freshRuntime();
    this.ensureCashierQueues();
  }

  private freshRuntime(): Runtime {
    const rt: Runtime = {
      customers: [],
      orders: [],
      carried: {},
      pickupRack: [],
      heldCups: [],
      bowl: [],
      prepared: [],
      activePrep: null,
      brewing: null,
      payment: null,
      cashierQueues: {},
      queueReservations: {},
      autoJobs: {},
      autoJob: null,
      bots: {},
      spawnPlan: [],
      nextSpawnIdx: 0,
      spawnWaitStart: null,
      customersToday: 0,
      goalTea: 0,
      goalRetail: 0,
      servedTea: 0,
      servedRetail: 0,
      teaSalesToday: 0,
      retailSalesToday: 0,
      tipsToday: 0,
      refundsDue: 0,
      stockSpentToday: 0,
      otherSpendToday: 0,
      moneyAtDayStart: this.state.money,
      waterXpToday: 0,
      autoOrderTimer: AUTO_ORDER_INTERVAL,
      autoOrderBlockedFunds: false,
      elapsed: 0,
      timeLeft: DAY_SECONDS,
      nextCustId: 1,
      nextPaymentId: 1,
    };
    this.ensureCashierQueuesFor(rt);
    return rt;
  }

  private ensureCashierQueues(): void {
    this.ensureCashierQueuesFor(this.runtime);
  }

  private ensureCashierQueuesFor(rt: Runtime): void {
    const ids = new Set(
      this.state.items.filter((i) => i.type === 'cashier' && i.room === 'shop').map((i) => i.uid),
    );
    for (const id of ids) {
      if (!rt.cashierQueues[id]) rt.cashierQueues[id] = [];
      if (rt.queueReservations[id] === undefined) rt.queueReservations[id] = 0;
    }
    for (const id of Object.keys(rt.cashierQueues)) {
      if (!ids.has(id)) {
        delete rt.cashierQueues[id];
        delete rt.queueReservations[id];
        delete rt.autoJobs[id];
      }
    }
  }

  private emit(type: string, data: Record<string, any> = {}): void {
    this.events.push({ type, ...data });
  }

  takeEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  get level(): number {
    return levelForXp(this.state.xp);
  }

  get handSlots(): number {
    return this.state.upgrades.servingTray ? 2 : 1;
  }

  get elapsed(): number {
    return this.runtime.elapsed;
  }

  get timeLeft(): number {
    return this.runtime.timeLeft;
  }

  isOpen(): boolean {
    return this.state.phase === 'open';
  }

  hasItem(type: ItemType): boolean {
    return this.state.items.some((i) => i.type === type);
  }

  itemByUid(uid: string): PlacedItem | undefined {
    return this.state.items.find((i) => i.uid === uid);
  }

  // -------------------------------------------------------------------------
  // Day cycle
  // -------------------------------------------------------------------------

  private buildSpawnPlan(total: number): SpawnEntry[] {
    const plan: SpawnEntry[] = [];
    for (let i = 0; i < total; i++) {
      let at = total === 1 ? SPAWN_START : SPAWN_START + ((SPAWN_END - SPAWN_START) * i) / (total - 1);
      if (i > 0) at += (nextRandom(this.state) - 0.5) * 4;
      at = Math.max(SPAWN_START, Math.min(SPAWN_END, at));
      let kind: CustomerKind = 'tea';
      if (!(this.state.day === 1 && i < 2)) {
        const shelfHasStock = this.state.items.some(
          (it) => it.type === 'shelf' && shelfTotal(it.shelf) > 0,
        );
        kind = shelfHasStock && nextRandom(this.state) < 0.3 ? 'retail' : 'tea';
      }
      plan.push({ at, kind });
    }
    return plan;
  }

  openShop(): ActionResult {
    if (this.state.phase !== 'morning') return fail('wrong_phase');
    const rt = this.runtime;
    const total = customersForDay(this.state.day, this.state.upgrades.windowSign);
    rt.customersToday = total;
    rt.spawnPlan = this.buildSpawnPlan(total);
    rt.nextSpawnIdx = 0;
    rt.spawnWaitStart = null;
    rt.elapsed = 0;
    rt.timeLeft = DAY_SECONDS;
    const plannedTea = rt.spawnPlan.filter((s) => s.kind === 'tea').length;
    const plannedRetail = rt.spawnPlan.length - plannedTea;
    const base = goalForDay(total);
    rt.goalTea = Math.min(base.tea, plannedTea);
    rt.goalRetail = Math.min(base.retail, plannedRetail);
    this.state.phase = 'open';
    this.ensureCashierQueues();
    for (const d of this.state.pendingDeliveries) {
      if (d.dueDay < this.state.day) {
        d.dueDay = this.state.day;
        d.dueElapsed = 0;
      }
    }
    this.processDeliveries(0);
    this.tickAutoOrder(0, true);
    rt.autoOrderTimer = AUTO_ORDER_INTERVAL;
    this.ensureBots();
    this.emit('open');
    return ok;
  }

  closeShop(): ActionResult {
    if (this.state.phase !== 'open') return fail('wrong_phase');
    this.beginClosing();
    return ok;
  }

  private beginClosing(): void {
    if (this.state.phase !== 'open') return;
    this.state.phase = 'closing';
    this.runtime.timeLeft = 0;
    this.runtime.elapsed = DAY_SECONDS;
    this.emit('closing');
  }

  canOpenSummary(): boolean {
    return this.state.phase === 'closing' && this.runtime.customers.length === 0 && !this.runtime.payment;
  }

  openSummary(): ActionResult {
    if (!this.canOpenSummary()) return fail('wrong_phase');
    const rt = this.runtime;
    const goalMet = rt.servedTea >= rt.goalTea && rt.servedRetail >= rt.goalRetail;
    const moneyBefore = rt.moneyAtDayStart;
    const refunds = rt.refundsDue;
    rt.refundsDue = 0;
    this.state.money = Math.max(0, this.state.money - refunds);
    let reward = 0;
    if (goalMet) {
      reward = GOAL_REWARD_MONEY;
      this.state.money += reward;
      this.grantXp(GOAL_REWARD_XP, 'goal');
    }
    this.state.lastSummary = {
      day: this.state.day,
      teaSales: rt.teaSalesToday,
      retailSales: rt.retailSalesToday,
      tips: rt.tipsToday,
      refunds,
      supplies: rt.stockSpentToday,
      purchases: rt.otherSpendToday,
      goalTea: rt.goalTea,
      goalRetail: rt.goalRetail,
      goalMet,
      goalReward: reward,
      moneyBefore,
      moneyAfter: this.state.money,
    };
    this.state.phase = 'summary';
    if (this.state.day === 1) this.state.flags.tutorialDone = true;
    this.emit('summary');
    return ok;
  }

  private applyOvernightGrowth(): void {
    for (const it of this.state.items) {
      if (it.type !== 'growplot' || !it.plot) continue;
      const plot = it.plot;
      if (!plot.crop) {
        it.plot = emptyPlot();
        continue;
      }
      if (plot.watered && plot.stage < 3) plot.stage += 1;
      plot.watered = false;
    }
  }

  private resetForNewDay(): void {
    const rt = this.runtime;
    if (rt.activePrep) {
      rt.carried[rt.activePrep.ingredient] = (rt.carried[rt.activePrep.ingredient] ?? 0) + 1;
      rt.activePrep = null;
    }
    if (rt.brewing) {
      this.returnPortions(rt.brewing.portions);
      rt.brewing = null;
    }
    rt.customers = [];
    rt.orders = [];
    rt.pickupRack = [];
    rt.heldCups = [];
    rt.payment = null;
    rt.cashierQueues = {};
    rt.queueReservations = {};
    rt.autoJobs = {};
    rt.autoJob = null;
    rt.bots = {};
    rt.spawnPlan = [];
    rt.nextSpawnIdx = 0;
    rt.spawnWaitStart = null;
    rt.customersToday = 0;
    rt.goalTea = 0;
    rt.goalRetail = 0;
    rt.servedTea = 0;
    rt.servedRetail = 0;
    rt.teaSalesToday = 0;
    rt.retailSalesToday = 0;
    rt.tipsToday = 0;
    rt.refundsDue = 0;
    rt.stockSpentToday = 0;
    rt.otherSpendToday = 0;
    rt.moneyAtDayStart = this.state.money;
    rt.waterXpToday = 0;
    rt.autoOrderTimer = AUTO_ORDER_INTERVAL;
    rt.autoOrderBlockedFunds = false;
    rt.elapsed = 0;
    rt.timeLeft = DAY_SECONDS;
    this.ensureCashierQueues();
  }

  startNextDay(): ActionResult {
    if (this.state.phase !== 'summary') return fail('wrong_phase');
    this.applyOvernightGrowth();
    this.state.day += 1;
    this.state.lastSummary = null;
    this.state.phase = 'morning';
    this.resetForNewDay();
    this.emit('dayStart', { day: this.state.day });
    return ok;
  }

  tick(dt: number): void {
    if (this.state.phase !== 'open' && this.state.phase !== 'closing') return;
    const d = Math.max(0, Math.min(dt, 0.25));
    const rt = this.runtime;
    if (this.state.phase === 'open') {
      rt.timeLeft = Math.max(0, rt.timeLeft - d);
      rt.elapsed = DAY_SECONDS - rt.timeLeft;
      this.processDeliveries(rt.elapsed);
      this.tickSpawner(rt.elapsed);
      this.tickAutoOrder(d, false);
      if (rt.timeLeft <= 0) this.beginClosing();
    } else {
      this.processDeliveries(DAY_SECONDS);
    }
    this.tickCashierAuto(d);
    this.tickCustomers(d);
    this.tickAutoPipeline(d);
    this.tickBots(d);
    this.ensureCashierQueues();
  }

  // -------------------------------------------------------------------------
  // Spawning, queues, and customer movement
  // -------------------------------------------------------------------------

  private tickSpawner(elapsed: number): void {
    const rt = this.runtime;
    for (let guard = 0; guard < 6; guard++) {
      if (rt.nextSpawnIdx >= rt.spawnPlan.length) return;
      const entry = rt.spawnPlan[rt.nextSpawnIdx];
      if (elapsed + 1e-9 < entry.at) return;
      if (this.trySpawn(entry.kind)) {
        rt.nextSpawnIdx += 1;
        rt.spawnWaitStart = null;
        continue;
      }
      if (rt.spawnWaitStart === null) rt.spawnWaitStart = elapsed;
      if (elapsed - rt.spawnWaitStart >= 20) {
        rt.nextSpawnIdx += 1;
        rt.spawnWaitStart = null;
        continue;
      }
      return;
    }
  }

  private pickCashierForSpawn(): PlacedItem | null {
    const rt = this.runtime;
    let best: PlacedItem | null = null;
    let bestScore = Infinity;
    for (const reg of this.state.items) {
      if (reg.type !== 'cashier' || reg.room !== 'shop') continue;
      const queue = rt.cashierQueues[reg.uid] ?? [];
      const reservations = rt.queueReservations[reg.uid] ?? 0;
      const pos = queue.length + reservations;
      if (pos >= QUEUE_LENGTH) continue;
      const cells = queueCells(reg);
      const target = cells[pos];
      const p = findPath(this.state, this.state.items, 'shop', SHOP_ENTRY, [target]);
      if (!p) continue;
      const score = pos * 50 + p.length;
      if (score < bestScore) {
        bestScore = score;
        best = reg;
      }
    }
    return best;
  }

  private makeCustomer(kind: CustomerKind, state: CustomerState, cashierUid: string | null): CustomerRuntime {
    const rt = this.runtime;
    const uid = `c${rt.nextCustId++}`;
    return {
      uid,
      kind,
      state,
      room: 'shop',
      x: SHOP_ENTRY.x,
      z: SHOP_ENTRY.z,
      path: [],
      colorIndex: randomInt(this.state, 8),
      cashierUid,
      queueCashierUid: null,
      seatKey: null,
      patience: LINE_PATIENCE,
      patienceMax: LINE_PATIENCE,
      orderId: null,
      basket: null,
      desiredPack: null,
      shelfUid: null,
      workTimer: 0,
      drinkTimer: 0,
      reserved: false,
    };
  }

  private availableShelfPacks(): PackId[] {
    const level = this.level;
    const out: PackId[] = [];
    for (const id of PACK_IDS) {
      if (PACKS[id].unlock > level) continue;
      if (allShelfStock(this.state, id) > 0) out.push(id);
    }
    return out;
  }

  private trySpawn(kind: CustomerKind): boolean {
    const rt = this.runtime;
    if (rt.customers.length >= MAX_CUSTOMERS) return false;
    const reg = this.pickCashierForSpawn();
    if (!reg) return false;

    if (kind === 'tea') {
      const occupied = new Set(rt.customers.map((c) => c.seatKey).filter(Boolean) as string[]);
      const freeSeats = seatList(this.state, this.state.items).filter((s) => !occupied.has(s.key));
      if (freeSeats.length === 0) return false;
      const seat = randomPick(this.state, freeSeats);
      const c = this.makeCustomer('tea', 'queue', reg.uid);
      c.seatKey = seat.key;
      rt.customers.push(c);
      c.queueCashierUid = reg.uid;
      (rt.cashierQueues[reg.uid] ??= []).push(c.uid);
      this.reflowQueue(reg.uid);
      this.emit('customerIn', { uid: c.uid, kind: 'tea' });
      return true;
    }

    const packs = this.availableShelfPacks();
    if (packs.length === 0) return false;
    const desired = randomPick(this.state, packs);
    const c = this.makeCustomer('retail', 'toShelf', reg.uid);
    c.desiredPack = desired;
    if (!this.chooseShelfForPack(c, desired)) return false;
    rt.customers.push(c);
    c.reserved = true;
    rt.queueReservations[reg.uid] = (rt.queueReservations[reg.uid] ?? 0) + 1;
    this.emit('customerIn', { uid: c.uid, kind: 'retail' });
    return true;
  }

  private chooseShelfForPack(c: CustomerRuntime, pack: PackId): boolean {
    const from: Cell = { x: Math.round(c.x), z: Math.round(c.z) };
    let best: { item: PlacedItem; path: Cell[] } | null = null;
    for (const it of this.state.items) {
      if (it.type !== 'shelf' || it.room !== 'shop') continue;
      if ((it.shelf[pack] ?? 0) <= 0) continue;
      const path = nearestAccessPath(this.state, this.state.items, it, from);
      if (path && (!best || path.length < best.path.length)) best = { item: it, path };
    }
    if (!best) return false;
    c.shelfUid = best.item.uid;
    c.state = 'toShelf';
    c.path = best.path;
    return true;
  }

  private findFallbackShelf(c: CustomerRuntime): { pack: PackId; shelfUid: string; path: Cell[] } | null {
    const level = this.level;
    const from: Cell = { x: Math.round(c.x), z: Math.round(c.z) };
    const candidates: { pack: PackId; shelfUid: string; path: Cell[] }[] = [];
    for (const it of this.state.items) {
      if (it.type !== 'shelf' || it.room !== 'shop') continue;
      for (const pack of PACK_IDS) {
        if (PACKS[pack].unlock > level) continue;
        if ((it.shelf[pack] ?? 0) <= 0) continue;
        if (it.uid === c.shelfUid && pack === c.desiredPack) continue;
        const path = nearestAccessPath(this.state, this.state.items, it, from);
        if (path) candidates.push({ pack, shelfUid: it.uid, path });
      }
    }
    if (candidates.length === 0) return null;
    // Prefer the original pack on another shelf, then the shortest walk.
    candidates.sort((a, b) => {
      const ap = a.pack === c.desiredPack ? 0 : 1;
      const bp = b.pack === c.desiredPack ? 0 : 1;
      return ap - bp || a.path.length - b.path.length;
    });
    return candidates[0];
  }

  private releaseReservation(c: CustomerRuntime): void {
    if (!c.reserved) return;
    c.reserved = false;
    if (c.cashierUid) {
      const n = this.runtime.queueReservations[c.cashierUid] ?? 0;
      this.runtime.queueReservations[c.cashierUid] = Math.max(0, n - 1);
    }
  }

  reflowQueue(cashierUid: string): void {
    const rt = this.runtime;
    const queue = rt.cashierQueues[cashierUid];
    const reg = this.itemByUid(cashierUid);
    if (!queue || !reg) return;
    const cells = queueCells(reg);
    queue.forEach((cuid, idx) => {
      const c = rt.customers.find((x) => x.uid === cuid);
      const cell = cells[idx];
      if (!c || !cell || c.state !== 'queue') return;
      const cx = Math.round(c.x);
      const cz = Math.round(c.z);
      if (c.path.length === 0 && cx === cell.x && cz === cell.z) return;
      const last = c.path[c.path.length - 1];
      if (last && last.x === cell.x && last.z === cell.z) return;
      const p = findPath(this.state, this.state.items, 'shop', { x: cx, z: cz }, [cell]);
      if (p) c.path = p;
    });
  }

  private finishShopping(c: CustomerRuntime): void {
    const shelf = c.shelfUid ? this.itemByUid(c.shelfUid) : undefined;
    const pack = c.desiredPack;
    if (!shelf || shelf.type !== 'shelf' || !pack || (shelf.shelf[pack] ?? 0) <= 0) {
      const alt = this.findFallbackShelf(c);
      if (alt) {
        c.desiredPack = alt.pack;
        c.shelfUid = alt.shelfUid;
        c.state = 'toShelf';
        c.path = alt.path;
        return;
      }
      this.emit('retailLeft', { uid: c.uid });
      this.beginLeaving(c);
      return;
    }
    const stock = shelf.shelf[pack] ?? 0;
    const qty = stock >= 2 && nextRandom(this.state) < 0.25 ? 2 : 1;
    shelf.shelf[pack] = stock - qty;
    if ((shelf.shelf[pack] ?? 0) <= 0) delete shelf.shelf[pack];
    c.basket = [{ pack, qty, amount: PACKS[pack].retail * qty }];
    c.shelfUid = null;
    c.desiredPack = null;
    this.emit('packTook', { uid: c.uid, pack, qty });

    const cashierUid = c.cashierUid;
    this.releaseReservation(c);
    if (!cashierUid || !this.runtime.cashierQueues[cashierUid]) {
      c.basket = null;
      this.beginLeaving(c);
      return;
    }
    this.runtime.cashierQueues[cashierUid].push(c.uid);
    c.queueCashierUid = cashierUid;
    c.state = 'queue';
    c.patience = LINE_PATIENCE;
    c.patienceMax = LINE_PATIENCE;
    this.reflowQueue(cashierUid);
  }

  private lineFail(c: CustomerRuntime): void {
    this.emit('lineFail', { uid: c.uid });
    this.beginLeaving(c);
  }

  private moveAgent(agent: { x: number; z: number; path: Cell[] }, speed: number, dt: number): void {
    let remaining = speed * dt;
    while (remaining > 1e-9 && agent.path.length > 0) {
      const next = agent.path[0];
      const dx = next.x - agent.x;
      const dz = next.z - agent.z;
      const dist = Math.abs(dx) + Math.abs(dz);
      if (dist <= remaining + 1e-9) {
        agent.x = next.x;
        agent.z = next.z;
        agent.path.shift();
        remaining -= dist;
      } else {
        agent.x += (dx / dist) * remaining;
        agent.z += (dz / dist) * remaining;
        remaining = 0;
      }
    }
  }

  private tickCustomers(dt: number): void {
    const rt = this.runtime;
    for (const c of [...rt.customers]) {
      if (!rt.customers.includes(c)) continue;
      if (c.state === 'leaving') {
        if (c.path.length > 0) this.moveAgent(c, CUSTOMER_SPEED, dt);
        if (c.path.length === 0) this.removeCustomer(c);
        continue;
      }

      if (c.path.length > 0) {
        this.moveAgent(c, CUSTOMER_SPEED, dt);
        if (c.path.length === 0) {
          if (c.state === 'toShelf') {
            c.state = 'browsing';
            c.workTimer = 1.0;
          } else if (c.state === 'toSeat') {
            c.state = 'seated';
            const o = rt.orders.find((x) => x.id === c.orderId);
            if (o) o.patience = o.patienceMax;
          }
        }
      }

      if (c.state === 'browsing') {
        c.workTimer -= dt;
        if (c.workTimer <= 0) this.finishShopping(c);
      } else if (c.state === 'queue') {
        c.patience -= dt;
        if (c.patience <= 0) this.lineFail(c);
      } else if (c.state === 'seated') {
        const o = rt.orders.find((x) => x.id === c.orderId);
        if (o && o.state === 'waiting') {
          o.patience -= dt;
          if (o.patience <= 0) {
            this.emit('orderFailed', { orderId: o.id, reason: 'patience' });
            this.failOrder(o, o.price);
          }
        }
      } else if (c.state === 'drinking') {
        c.drinkTimer -= dt;
        if (c.drinkTimer <= 0) {
          this.beginLeaving(c);
        }
      }
    }
  }

  private beginLeaving(c: CustomerRuntime, from?: Cell): void {
    const rt = this.runtime;
    // A shopper who leaves before paying puts the packs back where they came from.
    if (c.basket && c.basket.length > 0) {
      const shelf = c.shelfUid ? this.itemByUid(c.shelfUid) : undefined;
      for (const line of c.basket) {
        let left = line.qty;
        if (shelf && shelf.type === 'shelf') {
          const room = SHELF_CAPACITY - shelfTotal(shelf.shelf);
          const back = Math.min(left, room);
          if (back > 0) {
            shelf.shelf[line.pack] = (shelf.shelf[line.pack] ?? 0) + back;
            left -= back;
          }
        }
        if (left > 0) addStock(this.state, packKey(line.pack), left);
      }
    }
    const qid = c.queueCashierUid;
    if (qid) {
      const arr = rt.cashierQueues[qid];
      if (arr) {
        const i = arr.indexOf(c.uid);
        if (i >= 0) arr.splice(i, 1);
      }
      c.queueCashierUid = null;
      this.reflowQueue(qid);
    }
    this.releaseReservation(c);
    c.cashierUid = null;
    c.shelfUid = null;
    c.desiredPack = null;
    const start: Cell = from ?? { x: Math.round(c.x), z: Math.round(c.z) };
    c.x = start.x;
    c.z = start.z;
    c.seatKey = null;
    c.state = 'leaving';
    c.basket = null;
    c.workTimer = 0;
    c.path = findPath(this.state, this.state.items, 'shop', start, [SHOP_ENTRY]) ?? [];
  }

  private removeCustomer(c: CustomerRuntime): void {
    const rt = this.runtime;
    const i = rt.customers.indexOf(c);
    if (i >= 0) rt.customers.splice(i, 1);
    if (c.queueCashierUid) {
      const arr = rt.cashierQueues[c.queueCashierUid];
      if (arr) {
        const j = arr.indexOf(c.uid);
        if (j >= 0) arr.splice(j, 1);
      }
      const qid = c.queueCashierUid;
      c.queueCashierUid = null;
      this.reflowQueue(qid);
    }
    this.releaseReservation(c);
    for (const key of Object.keys(rt.autoJobs)) {
      if (rt.autoJobs[key].customerUid === c.uid) delete rt.autoJobs[key];
    }
    for (const o of rt.orders) {
      if (o.customerUid !== c.uid) continue;
      rt.pickupRack = rt.pickupRack.filter((cup) => cup.orderId !== o.id);
      rt.heldCups = rt.heldCups.filter((cup) => cup.orderId !== o.id);
      this.abortBrewingFor(o.id);
    }
    rt.orders = rt.orders.filter((o) => o.customerUid !== c.uid);
  }

  // -------------------------------------------------------------------------
  // Cashier and payment
  // -------------------------------------------------------------------------

  /** The front customer only when they are standing at the register and not yet paying. */
  frontWaiting(cashierUid: string): CustomerRuntime | null {
    const id = this.runtime.cashierQueues[cashierUid]?.[0];
    if (!id) return null;
    const c = this.runtime.customers.find((x) => x.uid === id);
    const reg = this.itemByUid(cashierUid);
    if (!c || !reg || reg.type !== 'cashier') return null;
    if (c.state !== 'queue' || c.path.length > 0) return null;
    const fc = queueCells(reg)[0];
    if (Math.round(c.x) !== fc.x || Math.round(c.z) !== fc.z) return null;
    return c;
  }

  private chooseBill(total: number): number {
    let bill = 2000;
    if (total <= 500) bill = 500;
    else if (total <= 1000) bill = 1000;
    if (total < 1000) {
      const next = bill === 500 ? 1000 : 2000;
      if (nextRandom(this.state) < 0.35) bill = next;
    } else if (total === 1000) {
      if (nextRandom(this.state) < 0.5) bill = 2000;
    } else {
      bill = 2000;
    }
    while (bill < total) bill += 1000;
    return bill;
  }

  openPayment(cashierUid: string): { ok: true; payment: PaymentRuntime } | { ok: false; code: ActionError } {
    const rt = this.runtime;
    if (rt.payment) return fail('in_use') as { ok: false; code: ActionError };
    const reg = this.itemByUid(cashierUid);
    if (!reg || reg.type !== 'cashier') return fail('not_found') as { ok: false; code: ActionError };
    if (reg.modules.autoCashier) return fail('wrong_phase') as { ok: false; code: ActionError };
    const c = this.frontWaiting(cashierUid);
    if (!c) return fail('nothing') as { ok: false; code: ActionError };

    let lines: PaymentLine[] = [];
    let generated: GeneratedOrder | null = null;
    if (c.kind === 'tea') {
      generated = generateOrder(this.state, unlockedIngredients(this.level));
      lines = [{ kind: 'tea', qty: 1, amount: generated.price }];
    } else {
      if (!c.basket || c.basket.length === 0) return fail('nothing') as { ok: false; code: ActionError };
      lines = c.basket.map((b) => ({ kind: 'pack', pack: b.pack, qty: b.qty, amount: b.amount }));
    }
    const total = lines.reduce((a, l) => a + l.amount, 0);
    const method: 'cash' | 'card' = nextRandom(this.state) < 0.45 ? 'card' : 'cash';
    const bill = method === 'cash' ? this.chooseBill(total) : 0;
    const changeDue = method === 'cash' ? bill - total : 0;
    const payment: PaymentRuntime = {
      id: rt.nextPaymentId++,
      customerUid: c.uid,
      cashierUid,
      kind: c.kind,
      items: lines,
      total,
      method,
      bill,
      changeDue,
      generated,
      unitCount: lines.reduce((a, l) => a + l.qty, 0),
      scanned: [],
    };
    rt.payment = payment;
    c.state = 'paying';
    this.emit('paymentOpen', { paymentId: payment.id, method });
    return { ok: true, payment };
  }

  scanPaymentItem(unit = -1): ActionResult {
    const p = this.runtime.payment;
    if (!p) return fail('nothing');
    if (p.scanned.length >= p.unitCount) return fail('nothing');
    let idx = unit;
    if (idx < 0) {
      idx = 0;
      while (idx < p.unitCount && p.scanned.includes(idx)) idx += 1;
    }
    if (!Number.isInteger(idx) || idx < 0 || idx >= p.unitCount) return fail('no_match');
    if (p.scanned.includes(idx)) return fail('no_match');
    p.scanned.push(idx);
    return ok;
  }

  closePayment(): ActionResult {
    const rt = this.runtime;
    const p = rt.payment;
    if (!p) return fail('nothing');
    const c = rt.customers.find((x) => x.uid === p.customerUid);
    if (c && c.state === 'paying') c.state = 'queue';
    rt.payment = null;
    this.emit('paymentClose');
    return ok;
  }

  payCard(): ActionResult {
    const p = this.runtime.payment;
    if (!p) return fail('nothing');
    if (p.method !== 'card') return fail('no_match');
    const c = this.runtime.customers.find((x) => x.uid === p.customerUid);
    if (!c) return fail('not_found');
    this.finalizeSale(c, p.cashierUid, p.generated, p.total, 'card');
    return ok;
  }

  payCash(selectedCents: number): ActionResult {
    const p = this.runtime.payment;
    if (!p) return fail('nothing');
    if (p.method !== 'cash') return fail('no_match');
    if (!Number.isFinite(selectedCents) || selectedCents !== p.changeDue) return fail('money');
    const c = this.runtime.customers.find((x) => x.uid === p.customerUid);
    if (!c) return fail('not_found');
    this.finalizeSale(c, p.cashierUid, p.generated, p.total, 'cash');
    return ok;
  }

  private finalizeSale(
    c: CustomerRuntime,
    cashierUid: string,
    generated: GeneratedOrder | null,
    _total: number,
    method: 'cash' | 'card' | 'auto',
  ): void {
    const rt = this.runtime;
    const reg = this.itemByUid(cashierUid);
    if (rt.payment && rt.payment.customerUid === c.uid) rt.payment = null;
    const q = rt.cashierQueues[cashierUid];
    if (q) {
      const idx = q.indexOf(c.uid);
      if (idx >= 0) q.splice(idx, 1);
    }

    if (c.kind === 'tea') {
      const gen = generated ?? generateOrder(this.state, unlockedIngredients(this.level));
      const total = gen.price;
      this.state.money += total;
      rt.teaSalesToday += total;
      const order: OrderRuntime = {
        id: this.state.orderSeq++,
        customerUid: c.uid,
        wants: gen.wants,
        words: gen.words,
        reference: gen.reference,
        specCount: gen.specCount,
        price: total,
        patience: 0,
        patienceMax: 0,
        state: 'waiting',
        hasCup: false,
        fromAuto: !!reg?.modules.autoCashier,
        autoStage: 'none',
        seatKey: c.seatKey,
      };
      rt.orders.push(order);
      c.orderId = order.id;
      c.state = 'toSeat';
      const seat = c.seatKey ? seatByKey(this.state, this.state.items, c.seatKey) : undefined;
      const from: Cell = { x: Math.round(c.x), z: Math.round(c.z) };
      const seatPath = seat ? findPath(this.state, this.state.items, 'shop', from, [seat.approach]) : null;
      if (seat && seatPath) {
        order.patienceMax = seatPatience(this.state, seat);
        order.patience = order.patienceMax;
        c.path = seatPath;
      } else {
        // No reachable seat: return the payment and let the customer leave.
        this.state.money -= total;
        rt.teaSalesToday -= total;
        rt.refundsDue += total;
        order.state = 'failed';
        order.hasCup = false;
        c.seatKey = null;
        this.beginLeaving(c);
      }
      c.cashierUid = null;
      c.queueCashierUid = null;
      this.emit('orderCreated', { orderId: order.id, fromAuto: order.fromAuto });
    } else {
      const basket = c.basket ?? [];
      const total = basket.reduce((a, b) => a + b.amount, 0);
      this.state.money += total;
      rt.retailSalesToday += total;
      rt.servedRetail += 1;
      this.grantXp(XP_RETAIL, 'retail');
      c.basket = null;
      this.beginLeaving(c);
    }
    this.reflowQueue(cashierUid);
    this.emit('paid', { kind: c.kind, method, customerUid: c.uid });
  }

  private tickCashierAuto(dt: number): void {
    const rt = this.runtime;
    for (const reg of this.state.items) {
      if (reg.type !== 'cashier' || reg.room !== 'shop' || !reg.modules.autoCashier) continue;
      let job = rt.autoJobs[reg.uid];
      if (!job) {
        const c = this.frontWaiting(reg.uid);
        if (!c) continue;
        let generated: GeneratedOrder | null = null;
        if (c.kind === 'tea') {
          generated = generateOrder(this.state, unlockedIngredients(this.level));
        } else if (!c.basket || c.basket.length === 0) {
          continue;
        }
        c.state = 'autoPaying';
        job = { customerUid: c.uid, remaining: AUTO_CASHIER_ORDER_SECONDS + AUTO_CASHIER_PAY_SECONDS, generated };
        rt.autoJobs[reg.uid] = job;
        this.emit('autoCashierStart', { cashierUid: reg.uid });
        continue;
      }
      const c = rt.customers.find((x) => x.uid === job.customerUid);
      if (!c || c.state !== 'autoPaying') {
        delete rt.autoJobs[reg.uid];
        continue;
      }
      job.remaining -= dt;
      if (job.remaining <= 0) {
        delete rt.autoJobs[reg.uid];
        this.finalizeSale(c, reg.uid, job.generated, 0, 'auto');
      }
    }
  }

  // -------------------------------------------------------------------------
  // Stockroom, prep, mixing, brewing, and serving
  // -------------------------------------------------------------------------

  carriedTotal(): number {
    let n = 0;
    for (const id of INGREDIENT_IDS) n += this.runtime.carried[id] ?? 0;
    return n;
  }

  takeIngredients(amounts: Partial<Record<IngredientId, number>>): ActionResult {
    let total = 0;
    for (const id of INGREDIENT_IDS) {
      const qty = amounts[id] ?? 0;
      if (qty < 0 || !Number.isInteger(qty)) return fail('no_match');
      if (qty === 0) continue;
      if (INGREDIENTS[id].unlock > this.level) return fail('locked');
      if (stockOf(this.state, rawKey(id)) < qty) return fail('no_match');
      total += qty;
    }
    if (total <= 0) return fail('empty');
    if (this.carriedTotal() + total > MAX_CARRIED) return fail('full');
    for (const id of INGREDIENT_IDS) {
      const qty = amounts[id] ?? 0;
      if (qty <= 0) continue;
      takeStock(this.state, rawKey(id), qty);
      this.runtime.carried[id] = (this.runtime.carried[id] ?? 0) + qty;
    }
    this.emit('tookIngredients');
    return ok;
  }

  startPrep(ingredient: IngredientId): ActionResult {
    const rt = this.runtime;
    if (rt.activePrep) return fail('in_use');
    if ((rt.carried[ingredient] ?? 0) <= 0) return fail('no_match');
    if (rt.prepared.length >= MAX_PREPARED) return fail('full');
    if ((rt.carried[ingredient] ?? 0) <= 1) delete rt.carried[ingredient];
    else rt.carried[ingredient] = (rt.carried[ingredient] ?? 0) - 1;
    rt.activePrep = { ingredient };
    this.emit('prepStart', { ingredient });
    return ok;
  }

  finishPrep(stars: number): ActionResult {
    const rt = this.runtime;
    const ap = rt.activePrep;
    if (!ap) return fail('nothing');
    const s = Math.max(1, Math.min(3, Math.round(stars)));
    rt.prepared.push({ ingredient: ap.ingredient, stars: s });
    rt.activePrep = null;
    this.emit('prepDone', { ingredient: ap.ingredient, stars: s });
    return ok;
  }

  cancelPrep(): void {
    const rt = this.runtime;
    if (!rt.activePrep) return;
    const id = rt.activePrep.ingredient;
    rt.carried[id] = (rt.carried[id] ?? 0) + 1;
    rt.activePrep = null;
    this.emit('prepCancel', { ingredient: id });
  }

  barOrders(): OrderRuntime[] {
    return this.runtime.orders.filter(
      (o) => o.state === 'waiting' && !o.hasCup && !o.fromAuto,
    );
  }

  bowlWords(): number[] {
    return blendWords(this.portionCounts(this.runtime.bowl));
  }

  private portionCounts(portions: PreparedPortion[]): BlendCounts {
    const counts: BlendCounts = {};
    for (const p of portions) counts[p.ingredient] = (counts[p.ingredient] ?? 0) + 1;
    return counts;
  }

  addToBowl(preparedIndex: number): ActionResult {
    const rt = this.runtime;
    if (preparedIndex < 0 || preparedIndex >= rt.prepared.length) return fail('not_found');
    if (rt.bowl.length >= MAX_BOWL) return fail('full');
    const [p] = rt.prepared.splice(preparedIndex, 1);
    rt.bowl.push(p);
    this.emit('bowlChange');
    return ok;
  }

  removeFromBowl(bowlIndex: number): ActionResult {
    const rt = this.runtime;
    if (bowlIndex < 0 || bowlIndex >= rt.bowl.length) return fail('not_found');
    if (rt.prepared.length >= MAX_PREPARED) return fail('full');
    const [p] = rt.bowl.splice(bowlIndex, 1);
    rt.prepared.push(p);
    this.emit('bowlChange');
    return ok;
  }

  beginBrew(orderId: number, barUid: string): ActionResult {
    const rt = this.runtime;
    if (rt.brewing) return fail('in_use');
    const bar = this.itemByUid(barUid);
    if (!bar || bar.type !== 'teabar') return fail('not_found');
    const order = rt.orders.find((o) => o.id === orderId);
    if (!order || order.state !== 'waiting' || order.hasCup || order.fromAuto) return fail('no_order');
    if (!rt.customers.some((c) => c.uid === order.customerUid)) return fail('no_order');
    if (rt.bowl.length < 1 || rt.bowl.length > MAX_BOWL) return fail('empty');
    rt.brewing = { orderId, barUid, portions: rt.bowl.splice(0, rt.bowl.length) };
    this.emit('brewStart', { orderId, barUid });
    return ok;
  }

  finishBrew(stars: number): ActionResult {
    const rt = this.runtime;
    const br = rt.brewing;
    if (!br) return fail('nothing');
    rt.brewing = null;
    const order = rt.orders.find((o) => o.id === br.orderId);
    const c = order ? rt.customers.find((x) => x.uid === order.customerUid) : undefined;
    if (!order || order.state !== 'waiting' || order.hasCup || !c || (c.state !== 'seated' && c.state !== 'toSeat')) {
      this.returnPortions(br.portions);
      this.emit('brewAborted', { orderId: br.orderId });
      return fail('no_order');
    }
    const s = Math.max(1, Math.min(3, Math.round(stars)));
    const cup: Cup = {
      orderId: order.id,
      stars: s,
      auto: false,
      barUid: br.barUid,
      words: blendWords(this.portionCounts(br.portions)),
    };
    order.hasCup = true;
    if (rt.heldCups.length < this.handSlots) rt.heldCups.push(cup);
    else rt.pickupRack.push(cup);
    this.emit('cupReady', { orderId: order.id, stars: s, auto: false });
    return ok;
  }

  cancelBrew(): void {
    const rt = this.runtime;
    if (!rt.brewing) return;
    this.returnPortions(rt.brewing.portions);
    this.emit('brewAborted', { orderId: rt.brewing.orderId });
    rt.brewing = null;
  }

  private returnPortions(portions: PreparedPortion[]): void {
    const rt = this.runtime;
    for (const p of portions) {
      if (rt.prepared.length < MAX_PREPARED) rt.prepared.push(p);
      else if (rt.bowl.length < MAX_BOWL) rt.bowl.push(p);
      else rt.carried[p.ingredient] = (rt.carried[p.ingredient] ?? 0) + 1;
    }
  }

  takeFromPickup(): ActionResult {
    const rt = this.runtime;
    if (rt.heldCups.length >= this.handSlots) return fail('hands_full');
    if (rt.pickupRack.length === 0) return fail('empty');
    const cup = rt.pickupRack.shift()!;
    rt.heldCups.push(cup);
    this.emit('cupTaken', { orderId: cup.orderId });
    return ok;
  }

  canServe(customerUid: string): boolean {
    const c = this.runtime.customers.find((x) => x.uid === customerUid);
    if (!c || c.state !== 'seated') return false;
    const order = this.runtime.orders.find((o) => o.id === c.orderId);
    if (!order || order.state !== 'waiting' || !order.hasCup) return false;
    return this.runtime.heldCups.some((cup) => cup.orderId === order.id);
  }

  serveHeldCup(customerUid: string): { ok: boolean; correct?: boolean; tip?: number; code?: ActionError } {
    const rt = this.runtime;
    const c = rt.customers.find((x) => x.uid === customerUid);
    if (!c || c.state !== 'seated') return { ok: false, code: 'no_match' };
    const order = rt.orders.find((o) => o.id === c.orderId);
    if (!order || order.state !== 'waiting') return { ok: false, code: 'no_order' };
    const idx = rt.heldCups.findIndex((cup) => cup.orderId === order.id);
    if (idx < 0) return { ok: false, code: 'no_match' };
    const [cup] = rt.heldCups.splice(idx, 1);
    return this.applyServe(cup, order, c);
  }

  private removeCupRef(cup: Cup): void {
    const rt = this.runtime;
    let i = rt.heldCups.indexOf(cup);
    if (i >= 0) rt.heldCups.splice(i, 1);
    i = rt.pickupRack.indexOf(cup);
    if (i >= 0) rt.pickupRack.splice(i, 1);
  }

  private applyServe(
    cup: Cup,
    order: OrderRuntime,
    c: CustomerRuntime,
  ): { ok: boolean; correct?: boolean; tip?: number; code?: ActionError } {
    const rt = this.runtime;
    this.removeCupRef(cup);
    if (order.state !== 'waiting' || c.state !== 'seated') return { ok: false, code: 'no_order' };
    if (matchesWants(cup.words, order.wants)) {
      const frac = order.patienceMax > 0 ? order.patience / order.patienceMax : 0;
      const tip = rewardTip(cup.stars, frac);
      this.state.money += tip;
      rt.tipsToday += tip;
      order.state = 'served';
      rt.servedTea += 1;
      c.state = 'drinking';
      c.drinkTimer = DRINK_SECONDS;
      const xp =
        XP_CORRECT_BASE +
        XP_PER_STAR * Math.max(1, Math.min(3, cup.stars)) +
        (frac >= TIP_SPEED_FRACTION ? XP_SPEED_BONUS : 0);
      this.grantXp(xp, 'serve');
      this.emit('served', { orderId: order.id, tip, stars: cup.stars, customerUid: c.uid });
      return { ok: true, correct: true, tip };
    }
    this.grantXp(XP_WRONG, 'wrong');
    this.emit('wrongTea', { orderId: order.id, customerUid: c.uid });
    this.failOrder(order, Math.floor(order.price / 2));
    return { ok: true, correct: false };
  }

  private abortBrewingFor(orderId: number): void {
    const rt = this.runtime;
    if (rt.brewing && rt.brewing.orderId === orderId) {
      this.returnPortions(rt.brewing.portions);
      rt.brewing = null;
      this.emit('brewAborted', { orderId });
    }
  }

  failOrder(order: OrderRuntime, refund: number): void {
    if (order.state !== 'waiting') return;
    const rt = this.runtime;
    order.state = 'failed';
    if (refund > 0) rt.refundsDue += refund;
    order.hasCup = false;
    order.autoStage = 'none';
    rt.pickupRack = rt.pickupRack.filter((cup) => cup.orderId !== order.id);
    rt.heldCups = rt.heldCups.filter((cup) => cup.orderId !== order.id);
    this.abortBrewingFor(order.id);
    if (rt.autoJob && rt.autoJob.orderId === order.id) rt.autoJob = null;
    const c = rt.customers.find((x) => x.uid === order.customerUid);
    if (c && (c.state === 'seated' || c.state === 'drinking')) {
      this.beginLeaving(c);
    }
  }

  // -------------------------------------------------------------------------
  // XP, levels, and free stations
  // -------------------------------------------------------------------------

  grantXp(amount: number, reason: string): void {
    if (amount <= 0) return;
    const oldLevel = this.level;
    this.state.xp += amount;
    const newLevel = this.level;
    if (newLevel <= oldLevel) return;
    for (let lv = oldLevel + 1; lv <= newLevel; lv++) {
      if (lv === 2) this.grantFreeItem('press');
      if (lv === 3) this.grantFreeItem('grinder');
    }
    this.emit('levelUp', { level: newLevel, oldLevel, reason });
  }

  private grantFreeItem(type: ItemType): void {
    if (countType(this.state.items, type) > 0) return;
    const placed = this.tryAutoPlace(type);
    if (!placed) {
      this.state.pendingItems[type] = (this.state.pendingItems[type] ?? 0) + 1;
    }
    this.emit('stationGranted', { type, placed: !!placed });
  }

  private tryAutoPlace(type: ItemType): PlacedItem | null {
    const def = ITEM_DEFS[type];
    const dims = roomDims(this.state, def.room);
    for (let z = 0; z < dims.h; z++) {
      for (let x = 0; x < dims.w; x++) {
        const it = makeItem(newUid(this.state), type, def.room, x, z, 0);
        const tentative = [...this.state.items, it];
        if (validateLayout(this.state, tentative).ok) {
          this.state.items.push(it);
          this.ensureCashierQueues();
          return it;
        }
      }
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Online Store, deliveries, and boxes
  // -------------------------------------------------------------------------

  buyOnline(cases: Record<string, number>): ActionResult {
    const id = this.state;
    let itemsCost = 0;
    const contents: Record<string, number> = {};
    for (const [key, rawN] of Object.entries(cases)) {
      if (rawN <= 0) continue;
      if (!Number.isInteger(rawN)) return fail('no_match');
      const def = ONLINE_DEFS.find((d) => d.key === key);
      if (!def) return fail('not_found');
      if (def.unlock > this.level) return fail('locked');
      if (def.needsBackroom && !this.state.upgrades.backroomDeed) return fail('room_locked');
      itemsCost += rawN * def.price;
      contents[key] = (contents[key] ?? 0) + rawN * def.units;
    }
    if (Object.keys(contents).length === 0) return fail('empty');
    const total = itemsCost + DELIVERY_FEE;
    if (this.state.money < total) return fail('money');
    this.state.money -= total;
    this.runtime.stockSpentToday += total;
    const dueElapsed =
      this.state.phase === 'open'
        ? this.runtime.elapsed + DELIVERY_SECONDS
        : this.state.phase === 'closing'
          ? DAY_SECONDS + DELIVERY_SECONDS
          : DELIVERY_SECONDS;
    this.state.pendingDeliveries.push({ dueDay: this.state.day, dueElapsed, contents });
    this.emit('orderPlaced', { total });
    void id;
    return ok;
  }

  private processDeliveries(elapsed: number): void {
    const due = this.state.pendingDeliveries.filter(
      (d) => d.dueDay < this.state.day || (d.dueDay === this.state.day && elapsed + 1e-6 >= d.dueElapsed),
    );
    if (due.length === 0) return;
    this.state.pendingDeliveries = this.state.pendingDeliveries.filter((d) => !due.includes(d));
    for (const d of due) {
      newBox(this.state, d.contents);
      this.emit('boxArrived');
    }
  }

  unpackBox(boxId: number): ActionResult {
    const i = this.state.boxes.findIndex((b) => b.id === boxId);
    if (i < 0) return fail('not_found');
    const [box] = this.state.boxes.splice(i, 1);
    for (const [key, qty] of Object.entries(box.contents)) addStock(this.state, key, qty);
    this.emit('boxUnpacked', { boxId });
    return ok;
  }

  private tickAutoOrder(dt: number, immediate: boolean): void {
    if (!this.hasItem('autoorder')) return;
    const rt = this.runtime;
    if (!immediate) {
      rt.autoOrderTimer -= dt;
      if (rt.autoOrderTimer > 0) return;
    }
    rt.autoOrderTimer = AUTO_ORDER_INTERVAL;
    this.runAutoOrder();
  }

  runAutoOrder(): void {
    const rt = this.runtime;
    rt.autoOrderBlockedFunds = false;
    const level = this.level;
    const candidates: { key: string; units: number; cost: number }[] = [];
    for (const def of ONLINE_DEFS) {
      if (def.unlock > level) continue;
      if (def.needsBackroom && !this.state.upgrades.backroomDeed) continue;
      const target = this.state.autoOrder.targets[def.key];
      if (typeof target !== 'number') continue;
      const current =
        def.kind === 'pack' ? stockOf(this.state, def.key) + allShelfStock(this.state, def.refId as PackId) : stockOf(this.state, def.key);
      if (current <= target - def.units) {
        const cases = Math.ceil((target - current) / def.units);
        if (cases > 0) candidates.push({ key: def.key, units: def.units, cost: cases * def.price });
      }
    }
    if (candidates.length === 0) return;
    const budget = this.state.money - this.state.autoOrder.reserve;
    let itemsCost = 0;
    const contents: Record<string, number> = {};
    for (const cand of candidates) {
      if (itemsCost + cand.cost + DELIVERY_FEE <= budget) {
        itemsCost += cand.cost;
        contents[cand.key] = (contents[cand.key] ?? 0) + cand.units;
      } else {
        rt.autoOrderBlockedFunds = true;
      }
    }
    if (Object.keys(contents).length === 0) return;
    const total = itemsCost + DELIVERY_FEE;
    this.state.money -= total;
    rt.stockSpentToday += total;
    this.state.pendingDeliveries.push({
      dueDay: this.state.day,
      dueElapsed: rt.elapsed + DELIVERY_SECONDS,
      contents,
    });
    this.emit('autoOrder', { total, itemsCost, fee: DELIVERY_FEE });
  }

  // -------------------------------------------------------------------------
  // Garden
  // -------------------------------------------------------------------------

  plotAction(plotUid: string): 'plant' | 'harvest' | 'water' | 'fertilize' | 'growing' | 'can_empty' | 'need_can' | 'none' {
    const it = this.itemByUid(plotUid);
    if (!it || it.type !== 'growplot' || !it.plot) return 'none';
    const p = it.plot;
    if (!p.crop) return 'plant';
    if (p.stage >= 3) return 'harvest';
    if (!p.watered) {
      if (!this.state.upgrades.wateringCan) return 'need_can';
      return this.state.canCharges > 0 ? 'water' : 'can_empty';
    }
    if (!p.fertilized && stockOf(this.state, FERT_KEY) > 0) return 'fertilize';
    return 'growing';
  }

  plantPlot(plotUid: string, crop: IngredientId): ActionResult {
    const it = this.itemByUid(plotUid);
    if (!it || it.type !== 'growplot' || !it.plot) return fail('not_found');
    if (it.plot.crop) return fail('no_match');
    if (INGREDIENTS[crop].growNights === null || INGREDIENTS[crop].unlock > this.level) return fail('no_seed');
    if (!takeStock(this.state, seedKey(crop), 1)) return fail('no_seed');
    it.plot = { crop, stage: 0, watered: false, fertilized: false };
    this.grantXp(XP_PLANT, 'plant');
    this.emit('planted', { plotUid, crop });
    return ok;
  }

  waterPlot(plotUid: string): ActionResult {
    const it = this.itemByUid(plotUid);
    if (!it || it.type !== 'growplot' || !it.plot) return fail('not_found');
    if (!it.plot.crop) return fail('empty');
    if (it.plot.watered) return fail('already_watered');
    if (!this.state.upgrades.wateringCan) return fail('need_can');
    if (this.state.canCharges <= 0) return fail('can_empty');
    this.state.canCharges -= 1;
    it.plot.watered = true;
    if (this.runtime.waterXpToday < MAX_WATER_XP) {
      this.runtime.waterXpToday += 1;
      this.grantXp(XP_WATER, 'water');
    }
    this.emit('watered', { plotUid });
    return ok;
  }

  fertilizePlot(plotUid: string): ActionResult {
    const it = this.itemByUid(plotUid);
    if (!it || it.type !== 'growplot' || !it.plot) return fail('not_found');
    const p = it.plot;
    if (!p.crop) return fail('empty');
    if (p.fertilized) return fail('already_fertilized');
    if (p.stage >= 3) return fail('not_ripe');
    if (!takeStock(this.state, FERT_KEY, 1)) return fail('no_fert');
    p.fertilized = true;
    this.emit('fertilized', { plotUid });
    return ok;
  }

  harvestPlot(plotUid: string): ActionResult {
    const it = this.itemByUid(plotUid);
    if (!it || it.type !== 'growplot' || !it.plot) return fail('not_found');
    const p = it.plot;
    if (!p.crop) return fail('empty');
    if (p.stage < 3) return fail('not_ripe');
    const bonus = this.state.upgrades.richCompost ? 3 : 2;
    const yieldQty = 4 + (p.fertilized ? bonus : 0);
    addStock(this.state, rawKey(p.crop), yieldQty);
    const crop = p.crop;
    it.plot = emptyPlot();
    this.grantXp(XP_HARVEST, 'harvest');
    this.emit('harvested', { plotUid, crop, qty: yieldQty });
    return ok;
  }

  refillCan(): ActionResult {
    if (!this.state.upgrades.wateringCan) return fail('need_can');
    this.state.canCharges = 6;
    this.emit('canRefilled', { charges: this.state.canCharges });
    return ok;
  }

  refillCharge(): boolean {
    if (!this.state.upgrades.wateringCan) return false;
    if (this.state.canCharges >= 6) return false;
    this.state.canCharges += 1;
    this.emit('canRefilled', { charges: this.state.canCharges });
    return true;
  }

  // -------------------------------------------------------------------------
  // Automation: robot bar, auto prep and brew
  // -------------------------------------------------------------------------

  private robotBar(): PlacedItem | null {
    const prep = this.state.items.find((i) => i.type === 'preprobot' && i.room === 'shop');
    if (!prep) return null;
    return (
      this.state.items.find(
        (i) =>
          i.type === 'teabar' &&
          i.room === 'shop' &&
          !!i.modules.autoBrewer &&
          adjacentToType(prep, 'teabar', this.state.items) &&
          footprint(i).some((tc) =>
            footprint(prep).some((pc) => Math.abs(tc.x - pc.x) + Math.abs(tc.z - pc.z) === 1),
          ),
      ) ?? null
    );
  }

  private tickAutoPipeline(dt: number): void {
    const rt = this.runtime;
    if (!rt.autoJob) {
      const prep = this.state.items.find((i) => i.type === 'preprobot' && i.room === 'shop');
      if (!prep) return;
      const bar = this.robotBar();
      if (!bar) return;
      const order = rt.orders
        .filter((o) => o.fromAuto && o.state === 'waiting' && !o.hasCup && o.autoStage === 'none')
        .sort((a, b) => a.id - b.id)[0];
      if (!order) return;
      let totalPortions = 0;
      for (const id of INGREDIENT_IDS) {
        const qty = order.reference[id] ?? 0;
        if (qty <= 0) continue;
        if (stockOf(this.state, rawKey(id)) < qty) return;
        totalPortions += qty;
      }
      if (totalPortions <= 0) return;
      for (const id of INGREDIENT_IDS) {
        const qty = order.reference[id] ?? 0;
        if (qty > 0) takeStock(this.state, rawKey(id), qty);
      }
      rt.autoJob = {
        orderId: order.id,
        stage: 'prep',
        remaining: totalPortions * AUTO_PREP_SECONDS,
        barUid: bar.uid,
      };
      order.autoStage = 'prep';
      this.emit('autoPrepStart', { orderId: order.id });
      return;
    }

    const job = rt.autoJob;
    const order = rt.orders.find((o) => o.id === job.orderId);
    if (!order || order.state !== 'waiting' || order.hasCup) {
      rt.autoJob = null;
      return;
    }
    const bar = this.itemByUid(job.barUid);
    if (!bar || bar.type !== 'teabar' || !bar.modules.autoBrewer) {
      rt.autoJob = null;
      return;
    }
    job.remaining -= dt;
    if (job.remaining > 0) return;
    if (job.stage === 'prep') {
      job.stage = 'brew';
      job.remaining = AUTO_BREW_SECONDS;
      order.autoStage = 'brew';
      this.emit('autoBrewStart', { orderId: order.id, barUid: job.barUid });
      return;
    }
    const cup: Cup = {
      orderId: order.id,
      stars: ROBOT_QUALITY,
      auto: true,
      barUid: job.barUid,
      words: order.words.slice(),
    };
    order.hasCup = true;
    order.autoStage = 'none';
    rt.pickupRack.push(cup);
    rt.autoJob = null;
    this.emit('cupReady', { orderId: order.id, stars: ROBOT_QUALITY, auto: true });
  }

  // -------------------------------------------------------------------------
  // Bots: shared movement and setup
  // -------------------------------------------------------------------------

  private cellOf(agent: { x: number; z: number }): Cell {
    return { x: Math.round(agent.x), z: Math.round(agent.z) };
  }

  private reachableAccess(item: PlacedItem): Cell[] {
    const reach = layoutReach(this.state, this.state.items);
    const set = item.room === 'shop' ? reach.shop : reach.back;
    return itemAccessCells(item).filter((c) => set.has(cellKey(c.x, c.z)));
  }

  private botHome(bot: BotRuntime): { cell: Cell; key: string } | null {
    const dock = this.itemByUid(bot.dockUid);
    if (!dock) return null;
    const access = this.reachableAccess(dock);
    if (access.length === 0) return null;
    return { cell: access[0], key: `${access[0].x},${access[0].z}` };
  }

  private ensureBots(): void {
    const rt = this.runtime;
    const docks = this.state.items.filter(
      (i) => i.type === 'stockbot' || i.type === 'serverbot' || i.type === 'gardenbot',
    );
    const dockIds = new Set(docks.map((d) => d.uid));
    for (const key of Object.keys(rt.bots)) {
      if (!dockIds.has(key)) delete rt.bots[key];
    }
    for (const dock of docks) {
      if (!rt.bots[dock.uid]) {
        const access = this.reachableAccess(dock);
        const home = access[0] ?? { x: dock.x, z: dock.z };
        const kind: BotRuntime['kind'] =
          dock.type === 'stockbot' ? 'stockbot' : dock.type === 'serverbot' ? 'serverbot' : 'gardenbot';
        rt.bots[dock.uid] = {
          kind,
          dockUid: dock.uid,
          room: dock.room,
          x: home.x,
          z: home.z,
          path: [],
          state: 'idle',
          timer: 0,
          task: null,
          chargeCount: 0,
          lastBlocked: null,
          carrying: null,
          homeKey: `${home.x},${home.z}`,
        };
        this.emit('botAdded', { kind, dockUid: dock.uid });
      } else {
        const bot = rt.bots[dock.uid];
        const home = this.botHome(bot);
        if (home && bot.state === 'idle' && home.key !== bot.homeKey) {
          bot.x = home.cell.x;
          bot.z = home.cell.z;
          bot.path = [];
        }
        if (home) bot.homeKey = home.key;
      }
    }
  }

  private botSpeed(kind: BotRuntime['kind']): number {
    if (kind === 'stockbot') return STOCK_BOT_SPEED;
    if (kind === 'serverbot') return SERVER_BOT_SPEED;
    return GARDEN_BOT_SPEED;
  }

  private taskWorkSeconds(task: BotTask): number {
    switch (task.type) {
      case 'unpack':
        return STOCK_BOT_UNPACK_SECONDS;
      case 'restock':
        return STOCK_BOT_RESTOCK_SECONDS;
      case 'pickup':
        return SERVER_BOT_PICKUP_SECONDS;
      case 'serve':
        return SERVER_BOT_SERVE_SECONDS;
      case 'refill':
        return 1.0;
      case 'plant':
      case 'water':
      case 'fertilize':
      case 'harvest':
        return GARDEN_BOT_WORK_SECONDS;
      default:
        return 0;
    }
  }

  private botMoveTo(bot: BotRuntime, targets: Cell[], task: BotTask): boolean {
    const path = findPath(this.state, this.state.items, bot.room, this.cellOf(bot), targets);
    if (!path) {
      bot.state = 'idle';
      bot.task = null;
      bot.path = [];
      bot.lastBlocked = task.type;
      return false;
    }
    bot.task = task;
    bot.path = path;
    bot.state = 'moving';
    bot.lastBlocked = null;
    if (path.length === 0) this.botArrived(bot);
    return true;
  }

  private botArrived(bot: BotRuntime): void {
    if (!bot.task || bot.task.type === 'return') {
      bot.task = null;
      bot.state = 'idle';
      return;
    }
    bot.state = 'working';
    bot.timer = this.taskWorkSeconds(bot.task);
  }

  private advanceBot(bot: BotRuntime, dt: number): void {
    if (bot.state === 'moving') {
      if (bot.path.length > 0) this.moveAgent(bot, this.botSpeed(bot.kind), dt);
      if (bot.path.length === 0) this.botArrived(bot);
    }
    if (bot.state === 'working') {
      bot.timer -= dt;
      if (bot.timer <= 0) {
        const task = bot.task;
        bot.task = null;
        bot.state = 'idle';
        if (task) this.finishBotTask(bot, task);
      }
    }
  }

  private botGoHome(bot: BotRuntime): void {
    const home = this.botHome(bot);
    if (!home) {
      bot.state = 'idle';
      return;
    }
    const cur = this.cellOf(bot);
    if (cur.x === home.cell.x && cur.z === home.cell.z) {
      bot.path = [];
      bot.task = null;
      bot.state = 'idle';
      return;
    }
    if (!this.botMoveTo(bot, [home.cell], { type: 'return' })) {
      bot.state = 'idle';
    }
  }

  private tickBots(dt: number): void {
    this.ensureBots();
    for (const bot of Object.values(this.runtime.bots)) {
      this.advanceBot(bot, dt);
      if (bot.state !== 'idle') continue;
      if (bot.kind === 'stockbot') this.chooseStockTask(bot);
      else if (bot.kind === 'serverbot') this.chooseServerTask(bot);
      else this.chooseGardenTask(bot);
    }
  }

  private chooseStockTask(bot: BotRuntime): void {
    const box = this.state.boxes[0];
    if (box) {
      this.botMoveTo(bot, [DELIVERY_MAT], { type: 'unpack', boxId: box.id });
      return;
    }
    const level = this.level;
    for (const shelf of this.state.items) {
      if (shelf.type !== 'shelf' || shelf.room !== 'shop') continue;
      let total = shelfTotal(shelf.shelf);
      if (total >= SHELF_CAPACITY) continue;
      const access = this.reachableAccess(shelf);
      if (access.length === 0) continue;
      const packs = PACK_IDS.filter(
        (p) => PACKS[p].unlock <= level && stockOf(this.state, packKey(p)) > 0,
      ).sort(
        (a, b) =>
          (shelf.shelf[a] ?? 0) - (shelf.shelf[b] ?? 0) || PACK_IDS.indexOf(a) - PACK_IDS.indexOf(b),
      );
      for (const pack of packs) {
        const room = SHELF_CAPACITY - total;
        const qty = Math.min(6, room, stockOf(this.state, packKey(pack)));
        if (qty <= 0) continue;
        if (this.botMoveTo(bot, access, { type: 'restock', shelfUid: shelf.uid, pack, qty })) return;
        break;
      }
    }
    this.botGoHome(bot);
  }

  private chooseServerTask(bot: BotRuntime): void {
    const rt = this.runtime;
    const cup = rt.pickupRack.find((c) => {
      if (!c.auto) return false;
      const o = rt.orders.find((x) => x.id === c.orderId);
      if (!o || o.state !== 'waiting' || !o.hasCup) return false;
      const cust = rt.customers.find((x) => x.uid === o.customerUid);
      return !!cust && cust.state === 'seated';
    });
    if (!cup) {
      this.botGoHome(bot);
      return;
    }
    let bar = this.itemByUid(cup.barUid);
    if (!bar || bar.type !== 'teabar' || bar.room !== 'shop' || !bar.modules.autoBrewer) {
      bar = this.state.items.find((i) => i.type === 'teabar' && i.modules.autoBrewer) ?? undefined;
    }
    const access = bar ? this.reachableAccess(bar) : [];
    if (!bar || access.length === 0) {
      this.botGoHome(bot);
      return;
    }
    if (!this.botMoveTo(bot, access, { type: 'pickup', orderId: cup.orderId, teabarUid: bar.uid })) {
      bot.lastBlocked = 'pickup';
    }
  }

  private gardenCropChoice(): IngredientId | null {
    const lvl = this.level;
    const chosen = this.state.autoOrder.gardenCrop;
    if (chosen && INGREDIENTS[chosen].growNights !== null && INGREDIENTS[chosen].unlock <= lvl) return chosen;
    const unlocked = GROWABLE_IDS.filter((id) => INGREDIENTS[id].unlock <= lvl);
    if (unlocked.length === 0) return null;
    return [...unlocked].sort((a, b) => stockOf(this.state, rawKey(a)) - stockOf(this.state, rawKey(b)))[0];
  }

  private tapAccessCells(): Cell[] {
    const reach = layoutReach(this.state, this.state.items);
    return neighbors(BACK_TAP.x, BACK_TAP.z).filter(
      (n) => inBounds(this.state, 'backroom', n.x, n.z) && reach.back.has(cellKey(n.x, n.z)),
    );
  }

  private chooseGardenTask(bot: BotRuntime): void {
    const plots = this.state.items.filter((i) => i.type === 'growplot' && i.room === 'backroom' && i.plot);
    if (plots.length === 0) {
      this.botGoHome(bot);
      return;
    }
    const crop = this.gardenCropChoice();
    for (const plot of plots) {
      const p = plot.plot!;
      const access = this.reachableAccess(plot);
      if (access.length === 0) continue;
      if (p.stage >= 3) {
        if (this.botMoveTo(bot, access, { type: 'harvest', plotUid: plot.uid })) return;
        continue;
      }
      if (p.crop && !p.watered) {
        if (bot.chargeCount > 0) {
          if (this.botMoveTo(bot, access, { type: 'water', plotUid: plot.uid })) return;
          continue;
        }
        const tap = this.tapAccessCells();
        if (tap.length > 0 && this.botMoveTo(bot, tap, { type: 'refill' })) return;
        continue;
      }
      if (!p.crop && crop && stockOf(this.state, seedKey(crop)) > 0) {
        if (this.botMoveTo(bot, access, { type: 'plant', plotUid: plot.uid, crop })) return;
        continue;
      }
      if (p.crop && p.watered && !p.fertilized && p.stage < 3 && stockOf(this.state, FERT_KEY) > 0) {
        if (this.botMoveTo(bot, access, { type: 'fertilize', plotUid: plot.uid })) return;
      }
    }
    this.botGoHome(bot);
  }

  private finishBotTask(bot: BotRuntime, task: BotTask): void {
    const rt = this.runtime;
    switch (task.type) {
      case 'unpack': {
        const i = this.state.boxes.findIndex((b) => b.id === task.boxId);
        if (i >= 0) {
          const [box] = this.state.boxes.splice(i, 1);
          for (const [key, qty] of Object.entries(box.contents)) addStock(this.state, key, qty);
          this.emit('boxUnpacked', { boxId: box.id, byBot: true });
        }
        break;
      }
      case 'restock': {
        const shelf = this.itemByUid(task.shelfUid);
        if (!shelf || shelf.type !== 'shelf') break;
        const room = SHELF_CAPACITY - shelfTotal(shelf.shelf);
        const qty = Math.min(task.qty, room, stockOf(this.state, packKey(task.pack)));
        if (qty <= 0) break;
        takeStock(this.state, packKey(task.pack), qty);
        shelf.shelf[task.pack] = (shelf.shelf[task.pack] ?? 0) + qty;
        this.emit('restocked', { shelfUid: shelf.uid, pack: task.pack, qty, byBot: true });
        break;
      }
      case 'pickup': {
        const idx = rt.pickupRack.findIndex((c) => c.orderId === task.orderId && c.auto);
        if (idx < 0) break;
        const cup = rt.pickupRack[idx];
        const order = rt.orders.find((o) => o.id === cup.orderId);
        const cust = order ? rt.customers.find((c) => c.uid === order.customerUid) : undefined;
        if (!order || order.state !== 'waiting' || !cust || cust.state !== 'seated') {
          rt.pickupRack.splice(idx, 1);
          break;
        }
        const seat = cust.seatKey ? seatByKey(this.state, this.state.items, cust.seatKey) : undefined;
        if (!seat) break;
        rt.pickupRack.splice(idx, 1);
        bot.carrying = cup;
        if (!this.botMoveTo(bot, [seat.approach], { type: 'serve', orderId: order.id })) {
          bot.carrying = null;
          rt.pickupRack.unshift(cup);
          bot.state = 'idle';
          bot.task = null;
        }
        break;
      }
      case 'serve': {
        const cup = bot.carrying;
        bot.carrying = null;
        if (!cup) break;
        const order = rt.orders.find((o) => o.id === cup.orderId);
        const cust = order ? rt.customers.find((c) => c.uid === order.customerUid) : undefined;
        if (order && order.state === 'waiting' && cust && cust.state === 'seated') {
          this.applyServe(cup, order, cust);
        }
        break;
      }
      case 'refill': {
        bot.chargeCount = 4;
        this.emit('botRefilled', { dockUid: bot.dockUid });
        break;
      }
      case 'plant': {
        const plot = this.itemByUid(task.plotUid);
        if (!plot || plot.type !== 'growplot' || !plot.plot || plot.plot.crop) break;
        if (INGREDIENTS[task.crop].unlock > this.level || INGREDIENTS[task.crop].growNights === null) break;
        if (!takeStock(this.state, seedKey(task.crop), 1)) break;
        plot.plot = { crop: task.crop, stage: 0, watered: false, fertilized: false };
        this.grantXp(XP_PLANT, 'plant');
        this.emit('planted', { plotUid: plot.uid, crop: task.crop, byBot: true });
        break;
      }
      case 'water': {
        const plot = this.itemByUid(task.plotUid);
        if (!plot || plot.type !== 'growplot' || !plot.plot || !plot.plot.crop) break;
        if (plot.plot.watered || bot.chargeCount <= 0) break;
        bot.chargeCount -= 1;
        plot.plot.watered = true;
        this.emit('watered', { plotUid: plot.uid, byBot: true });
        break;
      }
      case 'fertilize': {
        const plot = this.itemByUid(task.plotUid);
        if (!plot || plot.type !== 'growplot' || !plot.plot || !plot.plot.crop) break;
        if (plot.plot.fertilized || plot.plot.stage >= 3) break;
        if (!takeStock(this.state, FERT_KEY, 1)) break;
        plot.plot.fertilized = true;
        this.emit('fertilized', { plotUid: plot.uid, byBot: true });
        break;
      }
      case 'harvest': {
        const plot = this.itemByUid(task.plotUid);
        if (!plot || plot.type !== 'growplot' || !plot.plot || !plot.plot.crop || plot.plot.stage < 3) break;
        const p = plot.plot;
        const crop = p.crop;
        if (!crop) break;
        const bonus = this.state.upgrades.richCompost ? 3 : 2;
        const qty = 4 + (p.fertilized ? bonus : 0);
        addStock(this.state, rawKey(crop), qty);
        plot.plot = emptyPlot();
        this.grantXp(XP_HARVEST, 'harvest');
        this.emit('harvested', { plotUid: plot.uid, crop, qty, byBot: true });
        break;
      }
      default:
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Helpers for HUD notices and automation status
  // -------------------------------------------------------------------------

  getNotice(): { key: string; orderId?: number } | null {
    const rt = this.runtime;
    const low = rt.orders
      .filter((o) => {
        if (o.state !== 'waiting' || o.patienceMax <= 0) return false;
        const c = rt.customers.find((x) => x.uid === o.customerUid);
        return !!c && c.state === 'seated' && o.patience / o.patienceMax < 0.2;
      })
      .sort((a, b) => a.patience / a.patienceMax - b.patience / b.patienceMax)[0];
    if (low) return { key: 'orderLow', orderId: low.id };
    if (this.state.boxes.length > 0 && !this.hasItem('stockbot')) return { key: 'delivery' };
    const autoWaiting = rt.orders
      .filter((o) => o.fromAuto && o.state === 'waiting' && !o.hasCup && o.autoStage === 'none')
      .sort((a, b) => a.id - b.id);
    if (autoWaiting.length > 0 && !rt.autoJob) {
      if (!this.robotBar()) return { key: 'prepNeedsBar' };
      const order = autoWaiting[0];
      const missing = INGREDIENT_IDS.some(
        (id) => stockOf(this.state, rawKey(id)) < (order.reference[id] ?? 0),
      );
      if (missing) return { key: 'prepNeedsStock' };
    }
    if (this.hasItem('autoorder') && rt.autoOrderBlockedFunds) return { key: 'autoReserve' };
    if (this.hasItem('gardenbot')) {
      const plots = this.state.items.filter((i) => i.type === 'growplot' && i.room === 'backroom' && i.plot);
      const crop = this.gardenCropChoice();
      const seedShort =
        plots.some((p) => !p.plot!.crop) && crop !== null && stockOf(this.state, seedKey(crop)) <= 0;
      const fertShort = plots.some(
        (p) => p.plot!.crop && p.plot!.watered && !p.plot!.fertilized && p.plot!.stage < 3,
      ) && stockOf(this.state, FERT_KEY) <= 0;
      if (seedShort || fertShort) return { key: 'gardenNeedsSupplies' };
    }
    return null;
  }

  automationStatus(): {
    autoorder: boolean;
    stockbot: boolean;
    preprobot: boolean;
    autoBrewer: boolean;
    serverbot: boolean;
    autoCashier: boolean;
    gardenbot: boolean;
    backroom: boolean;
    levelTen: boolean;
    complete: boolean;
  } {
    const it = this.state.items;
    const autoorder = it.some((i) => i.type === 'autoorder');
    const stockbot = it.some((i) => i.type === 'stockbot');
    const preprobot = it.some((i) => i.type === 'preprobot');
    const autoBrewer = it.some((i) => i.type === 'teabar' && !!i.modules.autoBrewer);
    const serverbot = it.some((i) => i.type === 'serverbot');
    const autoCashier = it.some((i) => i.type === 'cashier' && !!i.modules.autoCashier);
    const gardenbot = it.some((i) => i.type === 'gardenbot');
    const backroom = !!this.state.upgrades.backroomDeed;
    const levelTen = this.level >= MAX_LEVEL;
    const allSeven = autoorder && stockbot && preprobot && autoBrewer && serverbot && autoCashier && gardenbot;
    return {
      autoorder,
      stockbot,
      preprobot,
      autoBrewer,
      serverbot,
      autoCashier,
      gardenbot,
      backroom,
      levelTen,
      complete: allSeven && backroom && levelTen,
    };
  }

  // -------------------------------------------------------------------------
  // Upgrades
  // -------------------------------------------------------------------------

  upgradeBlock(id: UpgradeId): ActionError | null {
    const def = UPGRADES[id];
    if (this.state.upgrades[id]) return 'owned';
    if (this.level < def.level) return 'level';
    for (const req of def.requires) {
      if (!this.state.upgrades[req]) return 'requires';
    }
    if (id === 'autoBrewer') {
      if (!this.state.items.some((i) => i.type === 'teabar' && !i.modules.autoBrewer)) return 'need_teabar';
    }
    if (id === 'autoCashier') {
      const prep = this.state.items.find((i) => i.type === 'preprobot' && i.room === 'shop');
      const bar = prep ? this.robotBar() : null;
      const server = this.state.items.some((i) => i.type === 'serverbot');
      const cashier = this.state.items.some((i) => i.type === 'cashier' && !i.modules.autoCashier);
      if (!prep || !bar || !server || !cashier) return 'need_chain';
    }
    return null;
  }

  buyUpgrade(id: UpgradeId): ActionResult {
    const code = this.upgradeBlock(id);
    if (code) return fail(code);
    const def = UPGRADES[id];
    if (this.state.money < def.cost) return fail('money');
    const rt = this.runtime;
    this.state.money -= def.cost;
    rt.otherSpendToday += def.cost;
    this.state.upgrades[id] = true;
    if (id === 'wateringCan') this.state.canCharges = 6;
    if (id === 'autoBrewer') {
      const bar = this.state.items.find((i) => i.type === 'teabar' && !i.modules.autoBrewer);
      if (bar) bar.modules.autoBrewer = true;
    }
    if (id === 'autoCashier') {
      const reg = this.state.items.find((i) => i.type === 'cashier' && !i.modules.autoCashier);
      if (reg) reg.modules.autoCashier = true;
    }
    this.ensureCashierQueues();
    this.emit('upgradeBought', { id });
    return ok;
  }

  // -------------------------------------------------------------------------
  // Catalog placement, moving, and selling
  // -------------------------------------------------------------------------

  itemInUse(uid: string): boolean {
    const it = this.itemByUid(uid);
    if (!it) return false;
    const rt = this.runtime;
    if (it.type === 'cashier') {
      if ((rt.cashierQueues[uid]?.length ?? 0) > 0 || (rt.queueReservations[uid] ?? 0) > 0) return true;
      if (rt.payment?.cashierUid === uid) return true;
      if (rt.autoJobs[uid]) return true;
    }
    if (rt.payment?.cashierUid === uid) return true;
    if (rt.customers.some((c) => c.seatKey && c.seatKey.startsWith(`${uid}:`))) return true;
    if (rt.customers.some((c) => c.shelfUid === uid)) return true;
    if (rt.customers.some((c) => c.cashierUid === uid)) return true;
    if (rt.brewing && rt.brewing.barUid === uid) return true;
    if (rt.autoJob && rt.autoJob.barUid === uid) return true;
    if (rt.pickupRack.some((cup) => cup.barUid === uid)) return true;
    if (rt.heldCups.some((cup) => cup.auto && cup.barUid === uid)) return true;

    for (const bot of Object.values(rt.bots)) {
      if (bot.state === 'idle') continue;
      if (bot.dockUid === uid) return true;
      const t = bot.task;
      if (!t) continue;
      if (t.type === 'restock' && t.shelfUid === uid) return true;
      if (t.type === 'pickup' && t.teabarUid === uid) return true;
      if (
        (t.type === 'plant' || t.type === 'water' || t.type === 'fertilize' || t.type === 'harvest') &&
        t.plotUid === uid
      ) {
        return true;
      }
    }
    return false;
  }

  tryPlaceItem(type: ItemType, room: 'shop' | 'backroom', x: number, z: number, rot: number): ActionResult {
    const def = ITEM_DEFS[type];
    if (!def) return fail('not_found');
    const r = (((rot % 4) + 4) % 4) as 0 | 1 | 2 | 3;
    if (!Number.isInteger(x) || !Number.isInteger(z)) return fail('bounds');
    if (room !== 'shop' && room !== 'backroom') return fail('room');
    if (def.room !== room) return fail('room');
    if (room === 'backroom' && !this.state.upgrades.backroomDeed) return fail('room_locked');
    const pending = this.state.pendingItems[type] ?? 0;
    if (!def.catalog && pending <= 0) return fail('not_sellable');
    if (this.level < def.unlock && pending <= 0) return fail('level');
    const count = countType(this.state.items, type);
    if (pending <= 0) {
      if (def.max !== null && count >= def.max) return fail('max');
      if (type === 'growplot' && count >= MAX_PLOTS) return fail('max');
      if (this.state.money < def.cost) return fail('money');
    }
    const it = makeItem(newUid(this.state), type, room, x, z, r);
    const tentative = [...this.state.items, it];
    const v = validateLayout(this.state, tentative);
    if (!v.ok) return fail(v.code);

    if (pending > 0) {
      if (pending <= 1) delete this.state.pendingItems[type];
      else this.state.pendingItems[type] = pending - 1;
    } else {
      this.state.money -= def.cost;
      this.runtime.otherSpendToday += def.cost;
    }
    this.state.items.push(it);
    this.ensureCashierQueues();
    this.emit('itemPlaced', { uid: it.uid, type });
    return ok;
  }

  moveItem(uid: string, x: number, z: number, rot: number): ActionResult {
    const it = this.itemByUid(uid);
    if (!it) return fail('not_found');
    if (this.itemInUse(uid)) return fail('in_use');
    const r = (((rot % 4) + 4) % 4) as 0 | 1 | 2 | 3;
    if (!Number.isInteger(x) || !Number.isInteger(z)) return fail('bounds');
    if (it.x === x && it.z === z && it.rot === r) return ok;
    const moved: PlacedItem = { ...it, x, z, rot: r };
    const tentative = this.state.items.map((o) => (o.uid === uid ? moved : o));
    const v = validateLayout(this.state, tentative);
    if (!v.ok) return fail(v.code);
    this.state.items = tentative;
    this.ensureCashierQueues();
    this.emit('itemMoved', { uid });
    return ok;
  }

  sellItem(uid: string): ActionResult {
    const it = this.itemByUid(uid);
    if (!it) return fail('not_found');
    const def = ITEM_DEFS[it.type];
    if (!def.sellable) return fail('not_sellable');
    if (this.itemInUse(uid)) return fail('in_use');
    if ((it.type === 'cashier' || it.type === 'teabar') && countType(this.state.items, it.type) <= 1) {
      return fail('last_one');
    }
    if (it.type === 'growplot' && it.plot?.crop) return fail('has_crop');
    const tentative = this.state.items.filter((o) => o.uid !== uid);
    const v = validateLayout(this.state, tentative);
    if (!v.ok) return fail(v.code);
    // Put shelf packs back in storage so selling a shelf never destroys stock.
    if (it.type === 'shelf') {
      for (const pack of PACK_IDS) {
        const n = it.shelf[pack] ?? 0;
        if (n > 0) addStock(this.state, packKey(pack), n);
      }
    }
    // Keep bought automation working when its station is sold.
    if (it.type === 'teabar' && it.modules.autoBrewer) {
      const next = tentative.find((o) => o.type === 'teabar' && !o.modules.autoBrewer);
      if (next) next.modules.autoBrewer = true;
    }
    if (it.type === 'cashier' && it.modules.autoCashier) {
      const next = tentative.find((o) => o.type === 'cashier' && !o.modules.autoCashier);
      if (next) next.modules.autoCashier = true;
    }
    const refund = Math.floor(def.cost / 2);
    this.state.money += refund;
    this.runtime.otherSpendToday -= refund;
    this.state.items = tentative;
    this.ensureCashierQueues();
    this.emit('itemSold', { uid, type: it.type, refund });
    return ok;
  }

  setShelfStock(shelfUid: string, targets: Partial<Record<PackId, number>>): ActionResult {
    const shelf = this.itemByUid(shelfUid);
    if (!shelf || shelf.type !== 'shelf') return fail('not_found');
    const level = this.level;
    const unlocked = PACK_IDS.filter((p) => PACKS[p].unlock <= level);
    const next: Partial<Record<PackId, number>> = {};
    let total = 0;
    for (const pack of unlocked) {
      const t = targets[pack] ?? 0;
      if (typeof t !== 'number' || !Number.isInteger(t) || t < 0) return fail('no_match');
      next[pack] = t;
      total += t;
    }
    if (total > SHELF_CAPACITY) return fail('full');
    const changes: { pack: PackId; delta: number }[] = [];
    for (const pack of unlocked) {
      const current = shelf.shelf[pack] ?? 0;
      const delta = (next[pack] ?? 0) - current;
      if (delta === 0) continue;
      if (delta > 0 && stockOf(this.state, packKey(pack)) < delta) return fail('no_match');
      changes.push({ pack, delta });
    }
    for (const ch of changes) {
      if (ch.delta < 0) addStock(this.state, packKey(ch.pack), -ch.delta);
    }
    for (const ch of changes) {
      if (ch.delta > 0) takeStock(this.state, packKey(ch.pack), ch.delta);
    }
    for (const pack of unlocked) {
      const t = next[pack] ?? 0;
      if (t > 0) shelf.shelf[pack] = t;
      else delete shelf.shelf[pack];
    }
    this.emit('shelfChanged', { shelfUid });
    return ok;
  }

  checkPlaceItem(type: ItemType, room: 'shop' | 'backroom', x: number, z: number, rot: number): string | null {
    const def = ITEM_DEFS[type];
    if (!def) return 'not_found';
    const r = (((rot % 4) + 4) % 4) as 0 | 1 | 2 | 3;
    if (!Number.isInteger(x) || !Number.isInteger(z)) return 'bounds';
    if (room !== 'shop' && room !== 'backroom') return 'room';
    if (def.room !== room) return 'room';
    if (room === 'backroom' && !this.state.upgrades.backroomDeed) return 'room_locked';
    const pending = this.state.pendingItems[type] ?? 0;
    if (!def.catalog && pending <= 0) return 'not_sellable';
    if (this.level < def.unlock && pending <= 0) return 'level';
    const count = countType(this.state.items, type);
    if (pending <= 0) {
      if (def.max !== null && count >= def.max) return 'max';
      if (type === 'growplot' && count >= MAX_PLOTS) return 'max';
      if (this.state.money < def.cost) return 'money';
    }
    const it = makeItem('preview', type, room, x, z, r);
    const v = validateLayout(this.state, [...this.state.items, it]);
    if (!v.ok) return v.code;
    return null;
  }

  checkMoveItem(uid: string, x: number, z: number, rot: number): string | null {
    const it = this.itemByUid(uid);
    if (!it) return 'not_found';
    if (this.itemInUse(uid)) return 'in_use';
    const r = (((rot % 4) + 4) % 4) as 0 | 1 | 2 | 3;
    if (!Number.isInteger(x) || !Number.isInteger(z)) return 'bounds';
    const moved: PlacedItem = { ...it, x, z, rot: r };
    const tentative = this.state.items.map((o) => (o.uid === uid ? moved : o));
    const v = validateLayout(this.state, tentative);
    if (!v.ok) return v.code;
    return null;
  }

  previewSeats(type: ItemType, room: 'shop' | 'backroom', x: number, z: number, rot: number, movingUid: string | null = null): number | null {
    const r = (((rot % 4) + 4) % 4) as 0 | 1 | 2 | 3;
    const it = makeItem('preview', type, room, x, z, r);
    const tentative = this.state.items.filter((o) => o.uid !== movingUid).concat(it);
    if (!validateLayout(this.state, tentative).ok) return null;
    return seatList(this.state, tentative).length;
  }

  setAutoOrderSettings(
    targets: Record<string, number>,
    reserve: number,
    gardenCrop: IngredientId | null,
  ): ActionResult {
    const next: Record<string, number> = {};
    for (const [key, val] of Object.entries(targets)) {
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || !Number.isInteger(val)) {
        return fail('no_match');
      }
      next[key] = Math.min(999, val);
    }
    if (![0, 3000, 6000, 10000].includes(reserve)) return fail('no_match');
    if (gardenCrop !== null) {
      const ing = INGREDIENTS[gardenCrop];
      if (!ing || ing.growNights === null || ing.unlock > this.level) return fail('no_seed');
    }
    this.state.autoOrder.targets = { ...this.state.autoOrder.targets, ...next };
    this.state.autoOrder.reserve = reserve;
    this.state.autoOrder.gardenCrop = gardenCrop;
    this.emit('autoOrderSaved');
    return ok;
  }

  // __CORE_MORE__
}
