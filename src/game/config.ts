import type {
  IngredientId,
  ItemType,
  PackId,
  PrepKind,
  RoomId,
  TasteContribution,
  UpgradeId,
} from './types';

// ---------------------------------------------------------------------------
// Sizes and timing
// ---------------------------------------------------------------------------

export const TILE = 1;
export const SHOP_START_W = 8;
export const SHOP_H = 6;
export const SHOP_EXPANDED_W = 11;
export const BACK_W = 5;
export const BACK_H = 4;
export const DAY_SECONDS = 240;
export const SPAWN_START = 6;
export const SPAWN_END = 216;
export const MAX_CUSTOMERS = 23;
export const AUTO_ORDER_INTERVAL = 15;
export const DELIVERY_SECONDS = 15;

export const MAX_CARRIED = 6;
export const MAX_PREPARED = 6;
export const MAX_BOWL = 3;
export const MAX_PLOTS = 8;
export const SHELF_CAPACITY = 12;

export const SEAT_PATIENCE = 150;
export const LINE_PATIENCE = 45;
export const QUEUE_LENGTH = 3;
export const COUCH_PATIENCE = 1.15;
export const BOOTH_PATIENCE = 1.25;
export const COZY_CUSHIONS_PATIENCE = 1.25;
export const COZY_CAP = 0.3;
export const COZY_PER_POINT = 0.015;

export const TIP_BASE = 100;
export const TIP_PER_STAR = 50;
export const TIP_SPEED_BONUS = 100;
export const TIP_SPEED_FRACTION = 0.5;

export const XP_CORRECT_BASE = 10;
export const XP_PER_STAR = 2;
export const XP_SPEED_BONUS = 4;
export const XP_WRONG = 2;
export const XP_RETAIL = 4;
export const XP_PLANT = 2;
export const XP_WATER = 1;
export const XP_HARVEST = 4;
export const MAX_WATER_XP = 6;
export const GOAL_REWARD_MONEY = 2500;
export const GOAL_REWARD_XP = 25;

export const START_MONEY = 5000;
export const CHEAT_MONEY = 1000000000;
export const START_DAY = 1;
export const DELIVERY_FEE = 200;

export const CUSTOMER_SPEED = 1.55;
export const STOCK_BOT_SPEED = 2.2;
export const SERVER_BOT_SPEED = 2.2;
export const GARDEN_BOT_SPEED = 2.0;

export const AUTO_PREP_SECONDS = 1.5;
export const AUTO_BREW_SECONDS = 2.5;
export const AUTO_CASHIER_ORDER_SECONDS = 2.5;
export const AUTO_CASHIER_PAY_SECONDS = 1.5;
export const STOCK_BOT_UNPACK_SECONDS = 1.0;
export const STOCK_BOT_RESTOCK_SECONDS = 1.0;
export const SERVER_BOT_PICKUP_SECONDS = 0.6;
export const SERVER_BOT_SERVE_SECONDS = 0.6;
export const GARDEN_BOT_WORK_SECONDS = 1.2;
export const ROBOT_QUALITY = 2;
export const DRINK_SECONDS = 7;

// ---------------------------------------------------------------------------
// Progression
// ---------------------------------------------------------------------------

export const MAX_LEVEL = 10;
export const LEVEL_XP = [0, 50, 125, 230, 365, 530, 725, 950, 1210, 1500];

export function levelForXp(xp: number): number {
  let level = 1;
  for (let i = 0; i < LEVEL_XP.length; i++) {
    if (xp >= LEVEL_XP[i]) level = i + 1;
  }
  return Math.min(level, MAX_LEVEL);
}

export function xpToNextLevel(xp: number): number {
  const level = levelForXp(xp);
  if (level >= MAX_LEVEL) return 0;
  return LEVEL_XP[level] - xp;
}

export function customersForDay(day: number, windowSign: boolean): number {
  const base = Math.min(MAX_CUSTOMERS, 3 + 2 * day);
  return windowSign ? Math.round(base * 1.15) : base;
}

export function goalForDay(total: number): { tea: number; retail: number } {
  return {
    tea: Math.max(1, Math.round(total * 0.7)),
    retail: Math.max(1, Math.round(total * 0.2)),
  };
}

export function orderPrice(specCount: number): number {
  if (specCount <= 2) return 675;
  if (specCount === 3) return 850;
  return 1125;
}

// ---------------------------------------------------------------------------
// Ingredients and packs
// ---------------------------------------------------------------------------

export interface IngredientDef {
  id: IngredientId;
  prep: PrepKind;
  unlock: number;
  taste: [number, number, number, number]; // Calming, Energizing, Sweetness, Zing
  rawCost: number;
  seedCost: number | null;
  growNights: number | null;
  color: string;
  cropColor: string;
  pack: PackId;
}

export const INGREDIENT_IDS: IngredientId[] = [
  'green',
  'chamomile',
  'lemon',
  'ginger',
  'peppermint',
  'cinnamon',
  'black',
  'vanilla',
];

export const INGREDIENTS: Record<IngredientId, IngredientDef> = {
  green: {
    id: 'green',
    prep: 'chop',
    unlock: 1,
    taste: [1, 2, 0, 0],
    rawCost: 60,
    seedCost: 50,
    growNights: 3,
    color: '#7da05b',
    cropColor: '#6f9b48',
    pack: 'gentle',
  },
  chamomile: {
    id: 'chamomile',
    prep: 'chop',
    unlock: 1,
    taste: [3, 0, 1, 0],
    rawCost: 70,
    seedCost: 50,
    growNights: 2,
    color: '#e6bd55',
    cropColor: '#f1d47c',
    pack: 'cozy',
  },
  lemon: {
    id: 'lemon',
    prep: 'press',
    unlock: 2,
    taste: [0, 2, 0, 1],
    rawCost: 50,
    seedCost: 50,
    growNights: 2,
    color: '#f0cf3f',
    cropColor: '#e8c22e',
    pack: 'lively',
  },
  ginger: {
    id: 'ginger',
    prep: 'grind',
    unlock: 3,
    taste: [0, 1, 0, 3],
    rawCost: 70,
    seedCost: 60,
    growNights: 3,
    color: '#d29a61',
    cropColor: '#7fa35a',
    pack: 'zingy',
  },
  peppermint: {
    id: 'peppermint',
    prep: 'chop',
    unlock: 4,
    taste: [1, 1, 0, 2],
    rawCost: 60,
    seedCost: 50,
    growNights: 2,
    color: '#6fbf9d',
    cropColor: '#58aa83',
    pack: 'cool',
  },
  cinnamon: {
    id: 'cinnamon',
    prep: 'grind',
    unlock: 4,
    taste: [0, 0, 2, 2],
    rawCost: 90,
    seedCost: null,
    growNights: null,
    color: '#a9613a',
    cropColor: '#a9613a',
    pack: 'sweet',
  },
  black: {
    id: 'black',
    prep: 'chop',
    unlock: 5,
    taste: [0, 3, 0, 1],
    rawCost: 70,
    seedCost: 60,
    growNights: 3,
    color: '#5d3c2c',
    cropColor: '#436b3e',
    pack: 'morning',
  },
  vanilla: {
    id: 'vanilla',
    prep: 'grind',
    unlock: 6,
    taste: [1, 0, 3, 0],
    rawCost: 120,
    seedCost: null,
    growNights: null,
    color: '#dcc39b',
    cropColor: '#dcc39b',
    pack: 'vanillaCalm',
  },
};

export const GROWABLE_IDS: IngredientId[] = INGREDIENT_IDS.filter(
  (id) => INGREDIENTS[id].growNights !== null,
);

export function prepKindForIngredient(id: IngredientId): PrepKind {
  return INGREDIENTS[id].prep;
}

export function stationTypeForPrep(kind: PrepKind): ItemType {
  if (kind === 'grind') return 'grinder';
  if (kind === 'press') return 'press';
  return 'chopping';
}

export interface PackDef {
  id: PackId;
  unlock: number;
  wholesale: number;
  retail: number;
  color: string;
}

export const PACK_IDS: PackId[] = [
  'gentle',
  'cozy',
  'lively',
  'zingy',
  'cool',
  'sweet',
  'morning',
  'vanillaCalm',
];

export const PACKS: Record<PackId, PackDef> = {
  gentle: { id: 'gentle', unlock: 1, wholesale: 200, retail: 450, color: '#8eaa68' },
  cozy: { id: 'cozy', unlock: 1, wholesale: 220, retail: 475, color: '#e2bd62' },
  lively: { id: 'lively', unlock: 2, wholesale: 220, retail: 475, color: '#e8c83e' },
  zingy: { id: 'zingy', unlock: 3, wholesale: 250, retail: 525, color: '#cf8a55' },
  cool: { id: 'cool', unlock: 4, wholesale: 240, retail: 500, color: '#68b596' },
  sweet: { id: 'sweet', unlock: 4, wholesale: 260, retail: 550, color: '#a55f3b' },
  morning: { id: 'morning', unlock: 5, wholesale: 250, retail: 525, color: '#5e3f30' },
  vanillaCalm: { id: 'vanillaCalm', unlock: 6, wholesale: 290, retail: 600, color: '#d9c29e' },
};

// ---------------------------------------------------------------------------
// Stock keys and online cases
// ---------------------------------------------------------------------------

export const FERT_KEY = 'fert';
export const rawKey = (id: IngredientId) => `raw:${id}`;
export const seedKey = (id: IngredientId) => `seed:${id}`;
export const packKey = (id: PackId) => `pack:${id}`;

export const CASE_UNITS = { raw: 5, seed: 3, fert: 2, pack: 6 } as const;
export const FERTILIZER_COST = 150;
export const FERTILIZER_PACK_UNITS = 2;

export type OnlineKind = 'raw' | 'seed' | 'fert' | 'pack';
export interface OnlineDef {
  key: string;
  kind: OnlineKind;
  refId: IngredientId | PackId | null;
  units: number;
  price: number;
  unlock: number;
  needsBackroom: boolean;
}

export function onlineDefs(): OnlineDef[] {
  const defs: OnlineDef[] = [];
  for (const id of INGREDIENT_IDS) {
    const ing = INGREDIENTS[id];
    defs.push({
      key: rawKey(id),
      kind: 'raw',
      refId: id,
      units: CASE_UNITS.raw,
      price: ing.rawCost * CASE_UNITS.raw,
      unlock: ing.unlock,
      needsBackroom: false,
    });
  }
  for (const id of GROWABLE_IDS) {
    const ing = INGREDIENTS[id];
    defs.push({
      key: seedKey(id),
      kind: 'seed',
      refId: id,
      units: CASE_UNITS.seed,
      price: (ing.seedCost ?? 0) * CASE_UNITS.seed,
      unlock: ing.unlock,
      needsBackroom: true,
    });
  }
  defs.push({
    key: FERT_KEY,
    kind: 'fert',
    refId: null,
    units: CASE_UNITS.fert,
    price: FERTILIZER_COST * CASE_UNITS.fert,
    unlock: 2,
    needsBackroom: true,
  });
  for (const id of PACK_IDS) {
    const p = PACKS[id];
    defs.push({
      key: packKey(id),
      kind: 'pack',
      refId: id,
      units: CASE_UNITS.pack,
      price: p.wholesale * CASE_UNITS.pack,
      unlock: p.unlock,
      needsBackroom: false,
    });
  }
  return defs;
}

export const ONLINE_DEFS = onlineDefs();

export function onlineCasePrice(key: string): number {
  return ONLINE_DEFS.find((d) => d.key === key)?.price ?? 0;
}

export function onlineCaseUnits(key: string): number {
  return ONLINE_DEFS.find((d) => d.key === key)?.units ?? 1;
}

// ---------------------------------------------------------------------------
// Catalog items
// ---------------------------------------------------------------------------

export type ItemCategory = 'station' | 'seating' | 'decor' | 'garden' | 'automation' | 'hidden';

export interface ItemDef {
  type: ItemType;
  cost: number;
  w: number;
  d: number;
  room: RoomId;
  unlock: number;
  sellable: boolean;
  catalog: boolean;
  blocking: boolean;
  category: ItemCategory;
  max: number | null;
  needsBackroom: boolean;
  cozy: number;
}

export const ITEM_DEFS: Record<ItemType, ItemDef> = {
  cashier: {
    type: 'cashier', cost: 8000, w: 1, d: 1, room: 'shop', unlock: 2, sellable: true,
    catalog: true, blocking: true, category: 'station', max: null, needsBackroom: false, cozy: 0,
  },
  teabar: {
    type: 'teabar', cost: 12000, w: 2, d: 1, room: 'shop', unlock: 2, sellable: true,
    catalog: true, blocking: true, category: 'station', max: null, needsBackroom: false, cozy: 0,
  },
  chopping: {
    type: 'chopping', cost: 5000, w: 1, d: 1, room: 'shop', unlock: 1, sellable: false,
    catalog: false, blocking: true, category: 'station', max: null, needsBackroom: false, cozy: 0,
  },
  grinder: {
    type: 'grinder', cost: 6000, w: 1, d: 1, room: 'shop', unlock: 3, sellable: false,
    catalog: false, blocking: true, category: 'station', max: null, needsBackroom: false, cozy: 0,
  },
  press: {
    type: 'press', cost: 6000, w: 1, d: 1, room: 'shop', unlock: 2, sellable: false,
    catalog: false, blocking: true, category: 'station', max: null, needsBackroom: false, cozy: 0,
  },
  shelf: {
    type: 'shelf', cost: 7000, w: 2, d: 1, room: 'shop', unlock: 1, sellable: true,
    catalog: true, blocking: true, category: 'station', max: null, needsBackroom: false, cozy: 0,
  },
  storage: {
    type: 'storage', cost: 0, w: 1, d: 1, room: 'shop', unlock: 1, sellable: false,
    catalog: false, blocking: true, category: 'hidden', max: 1, needsBackroom: false, cozy: 0,
  },
  table: {
    type: 'table', cost: 3500, w: 1, d: 1, room: 'shop', unlock: 1, sellable: true,
    catalog: true, blocking: true, category: 'seating', max: null, needsBackroom: false, cozy: 0,
  },
  chair: {
    type: 'chair', cost: 2000, w: 1, d: 1, room: 'shop', unlock: 1, sellable: true,
    catalog: true, blocking: true, category: 'seating', max: null, needsBackroom: false, cozy: 0,
  },
  couch: {
    type: 'couch', cost: 9000, w: 2, d: 1, room: 'shop', unlock: 2, sellable: true,
    catalog: true, blocking: true, category: 'seating', max: null, needsBackroom: false, cozy: 0,
  },
  booth: {
    type: 'booth', cost: 16000, w: 2, d: 2, room: 'shop', unlock: 4, sellable: true,
    catalog: true, blocking: true, category: 'seating', max: null, needsBackroom: false, cozy: 0,
  },
  growplot: {
    type: 'growplot', cost: 2500, w: 1, d: 1, room: 'backroom', unlock: 2, sellable: true,
    catalog: true, blocking: true, category: 'garden', max: MAX_PLOTS, needsBackroom: true, cozy: 0,
  },
  plant: {
    type: 'plant', cost: 2500, w: 1, d: 1, room: 'shop', unlock: 1, sellable: true,
    catalog: true, blocking: true, category: 'decor', max: null, needsBackroom: false, cozy: 1,
  },
  rug: {
    type: 'rug', cost: 3000, w: 2, d: 2, room: 'shop', unlock: 1, sellable: true,
    catalog: true, blocking: false, category: 'decor', max: null, needsBackroom: false, cozy: 2,
  },
  vase: {
    type: 'vase', cost: 2000, w: 1, d: 1, room: 'shop', unlock: 2, sellable: true,
    catalog: true, blocking: true, category: 'decor', max: null, needsBackroom: false, cozy: 1,
  },
  lamp: {
    type: 'lamp', cost: 3500, w: 1, d: 1, room: 'shop', unlock: 3, sellable: true,
    catalog: true, blocking: true, category: 'decor', max: null, needsBackroom: false, cozy: 1,
  },
  teaset: {
    type: 'teaset', cost: 4500, w: 1, d: 1, room: 'shop', unlock: 10, sellable: true,
    catalog: true, blocking: true, category: 'decor', max: null, needsBackroom: false, cozy: 2,
  },
  folding: {
    type: 'folding', cost: 6000, w: 2, d: 1, room: 'shop', unlock: 10, sellable: true,
    catalog: true, blocking: true, category: 'decor', max: null, needsBackroom: false, cozy: 3,
  },
  sideboard: {
    type: 'sideboard', cost: 5200, w: 2, d: 1, room: 'shop', unlock: 2, sellable: true,
    catalog: true, blocking: true, category: 'decor', max: null, needsBackroom: false, cozy: 2,
  },
  bookshelf: {
    type: 'bookshelf', cost: 6800, w: 2, d: 1, room: 'shop', unlock: 4, sellable: true,
    catalog: true, blocking: true, category: 'decor', max: null, needsBackroom: false, cozy: 2,
  },
  bench: {
    type: 'bench', cost: 4200, w: 2, d: 1, room: 'shop', unlock: 3, sellable: true,
    catalog: true, blocking: true, category: 'decor', max: null, needsBackroom: false, cozy: 2,
  },
  clock: {
    type: 'clock', cost: 5600, w: 1, d: 1, room: 'shop', unlock: 5, sellable: true,
    catalog: true, blocking: true, category: 'decor', max: null, needsBackroom: false, cozy: 2,
  },
  pouf: {
    type: 'pouf', cost: 1600, w: 1, d: 1, room: 'shop', unlock: 1, sellable: true,
    catalog: true, blocking: true, category: 'decor', max: null, needsBackroom: false, cozy: 1,
  },
  autoorder: {
    type: 'autoorder', cost: 10000, w: 1, d: 1, room: 'shop', unlock: 6, sellable: true,
    catalog: true, blocking: true, category: 'automation', max: 1, needsBackroom: false, cozy: 0,
  },
  stockbot: {
    type: 'stockbot', cost: 12000, w: 1, d: 1, room: 'shop', unlock: 6, sellable: true,
    catalog: true, blocking: true, category: 'automation', max: 1, needsBackroom: false, cozy: 0,
  },
  preprobot: {
    type: 'preprobot', cost: 19000, w: 2, d: 1, room: 'shop', unlock: 7, sellable: true,
    catalog: true, blocking: true, category: 'automation', max: 1, needsBackroom: false, cozy: 0,
  },
  serverbot: {
    type: 'serverbot', cost: 18000, w: 1, d: 1, room: 'shop', unlock: 8, sellable: true,
    catalog: true, blocking: true, category: 'automation', max: 1, needsBackroom: false, cozy: 0,
  },
  gardenbot: {
    type: 'gardenbot', cost: 15000, w: 1, d: 1, room: 'backroom', unlock: 9, sellable: true,
    catalog: true, blocking: true, category: 'automation', max: 1, needsBackroom: true, cozy: 0,
  },
};

export const CATALOG_TYPES: ItemType[] = [
  'cashier', 'teabar', 'shelf', 'table', 'chair', 'couch', 'booth',
  'growplot', 'plant', 'rug', 'vase', 'lamp', 'teaset', 'folding',
  'sideboard', 'bookshelf', 'bench', 'clock', 'pouf',
  'autoorder', 'stockbot', 'preprobot', 'serverbot', 'gardenbot',
];

export const DECOR_TYPES: ItemType[] = ['plant', 'rug', 'vase', 'lamp', 'teaset', 'folding', 'sideboard', 'bookshelf', 'bench', 'clock', 'pouf'];
export const AUTO_ITEM_TYPES: ItemType[] = ['autoorder', 'stockbot', 'preprobot', 'serverbot', 'gardenbot'];

// ---------------------------------------------------------------------------
// Upgrades
// ---------------------------------------------------------------------------

export interface UpgradeDef {
  id: UpgradeId;
  cost: number;
  level: number;
  section: 'shop' | 'backroom' | 'automation';
  requires: UpgradeId[];
}

export const UPGRADE_IDS: UpgradeId[] = [
  'cozyCushions',
  'steadyHands',
  'shopExpansion',
  'servingTray',
  'windowSign',
  'richCompost',
  'backroomDeed',
  'wateringCan',
  'autoBrewer',
  'autoCashier',
];

export const UPGRADES: Record<UpgradeId, UpgradeDef> = {
  cozyCushions: { id: 'cozyCushions', cost: 9000, level: 3, section: 'shop', requires: [] },
  steadyHands: { id: 'steadyHands', cost: 9000, level: 4, section: 'shop', requires: [] },
  shopExpansion: { id: 'shopExpansion', cost: 14000, level: 5, section: 'shop', requires: [] },
  servingTray: { id: 'servingTray', cost: 8000, level: 5, section: 'shop', requires: [] },
  windowSign: { id: 'windowSign', cost: 11000, level: 6, section: 'shop', requires: [] },
  richCompost: { id: 'richCompost', cost: 7000, level: 6, section: 'shop', requires: [] },
  backroomDeed: { id: 'backroomDeed', cost: 10000, level: 2, section: 'shop', requires: [] },
  wateringCan: { id: 'wateringCan', cost: 2000, level: 2, section: 'backroom', requires: ['backroomDeed'] },
  autoBrewer: { id: 'autoBrewer', cost: 23000, level: 8, section: 'automation', requires: [] },
  autoCashier: { id: 'autoCashier', cost: 24000, level: 9, section: 'automation', requires: [] },
};

// ---------------------------------------------------------------------------
// Taste helpers shared by config users
// ---------------------------------------------------------------------------

export function tasteOf(id: IngredientId): TasteContribution {
  const [calm, energy, sweet, zing] = INGREDIENTS[id].taste;
  return { calm, energy, sweet, zing };
}

export function ingredientIdsForLevel(level: number): IngredientId[] {
  return INGREDIENT_IDS.filter((id) => INGREDIENTS[id].unlock <= level);
}

export function packIdsForLevel(level: number): PackId[] {
  return PACK_IDS.filter((id) => PACKS[id].unlock <= level);
}

export function growableIdsForLevel(level: number): IngredientId[] {
  return GROWABLE_IDS.filter((id) => INGREDIENTS[id].unlock <= level);
}
