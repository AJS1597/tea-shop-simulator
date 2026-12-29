import type { GeneratedOrder } from './flavors';

export type IngredientId =
  | 'green'
  | 'chamomile'
  | 'lemon'
  | 'ginger'
  | 'peppermint'
  | 'cinnamon'
  | 'black'
  | 'vanilla';

export type PackId =
  | 'gentle'
  | 'cozy'
  | 'lively'
  | 'zingy'
  | 'cool'
  | 'sweet'
  | 'morning'
  | 'vanillaCalm';

export type PrepKind = 'chop' | 'grind' | 'press';
export type MiniKind = PrepKind | 'brew';

export type ItemType =
  | 'cashier'
  | 'teabar'
  | 'chopping'
  | 'grinder'
  | 'press'
  | 'shelf'
  | 'storage'
  | 'table'
  | 'chair'
  | 'couch'
  | 'booth'
  | 'growplot'
  | 'plant'
  | 'rug'
  | 'vase'
  | 'lamp'
  | 'teaset'
  | 'folding'
  | 'sideboard'
  | 'bookshelf'
  | 'bench'
  | 'clock'
  | 'pouf'
  | 'autoorder'
  | 'stockbot'
  | 'preprobot'
  | 'serverbot'
  | 'gardenbot';

export type UpgradeId =
  | 'backroomDeed'
  | 'wateringCan'
  | 'cozyCushions'
  | 'steadyHands'
  | 'shopExpansion'
  | 'servingTray'
  | 'windowSign'
  | 'richCompost'
  | 'autoBrewer'
  | 'autoCashier';

export type RoomId = 'shop' | 'backroom';
export type Rot = 0 | 1 | 2 | 3;
export type Phase = 'morning' | 'open' | 'closing' | 'summary';
export type CustomerKind = 'tea' | 'retail';

export interface Settings {
  sensitivity: number;
  music: number;
  sfx: number;
  reduceMotion: boolean;
  hints: boolean;
}

export interface PlotState {
  crop: IngredientId | null;
  /** 0 planted, 1 sprout, 2 leafy, 3 ripe. */
  stage: number;
  watered: boolean;
  fertilized: boolean;
}

export interface PlacedItem {
  uid: string;
  type: ItemType;
  room: RoomId;
  x: number;
  z: number;
  rot: Rot;
  modules: { autoBrewer?: boolean; autoCashier?: boolean };
  shelf: Partial<Record<PackId, number>>;
  plot: PlotState | null;
}

export interface Delivery {
  dueDay: number;
  dueElapsed: number;
  contents: Record<string, number>;
}

export interface Box {
  id: number;
  contents: Record<string, number>;
}

export interface DaySummary {
  day: number;
  teaSales: number;
  retailSales: number;
  tips: number;
  refunds: number;
  supplies: number;
  purchases: number;
  goalTea: number;
  goalRetail: number;
  goalMet: boolean;
  goalReward: number;
  moneyBefore: number;
  moneyAfter: number;
}

export interface GameState {
  version: number;
  seed: number;
  rng: number;
  settings: Settings;
  phase: Phase;
  day: number;
  money: number;
  xp: number;
  storage: Record<string, number>;
  items: PlacedItem[];
  nextUid: number;
  upgrades: Record<UpgradeId, boolean>;
  pendingItems: Partial<Record<ItemType, number>>;
  canCharges: number;
  autoOrder: {
    targets: Record<string, number>;
    reserve: number;
    gardenCrop: IngredientId | null;
  };
  boxes: Box[];
  nextBoxId: number;
  pendingDeliveries: Delivery[];
  orderSeq: number;
  flags: {
    tutorialDone: boolean;
    completedSeen: boolean;
    cheat: boolean;
  };
  lastSummary: DaySummary | null;
}

export interface CashierOrderView {
  uid: string;
  customerUid: string;
  kind: CustomerKind;
  total: number;
}

export interface TasteContribution {
  calm: number;
  energy: number;
  sweet: number;
  zing: number;
}

export interface PaymentLine {
  kind: 'tea' | 'pack';
  pack?: PackId;
  qty: number;
  amount: number;
}

export interface PaymentRuntime {
  id: number;
  customerUid: string;
  cashierUid: string;
  kind: CustomerKind;
  items: PaymentLine[];
  total: number;
  method: 'cash' | 'card';
  bill: number;
  changeDue: number;
  generated: GeneratedOrder | null;
  /** Number of counter items to scan before the customer presents card or cash. */
  unitCount: number;
  /** Indices of the units already scanned. */
  scanned: number[];
}
