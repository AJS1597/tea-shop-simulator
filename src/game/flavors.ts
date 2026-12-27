import {
  INGREDIENTS,
  INGREDIENT_IDS,
  TIP_BASE,
  TIP_PER_STAR,
  TIP_SPEED_BONUS,
  orderPrice,
} from './config';
import type { ItemType } from './types';
import { nextRandom, randomInt } from './rng';
import type { IngredientId, PrepKind, GameState } from './types';

export const TASTE_KEYS = ['calm', 'energy', 'sweet', 'zing'] as const;
export type TasteKey = (typeof TASTE_KEYS)[number];

/** Word index 0..5: None, A hint, A little, Some, A lot, Very. */
export const WORD_COUNT = 6;
export const ANY_WORD = -1;

export type BlendCounts = Partial<Record<IngredientId, number>>;

export function unlockedIngredients(level: number): IngredientId[] {
  return INGREDIENT_IDS.filter((id) => INGREDIENTS[id].unlock <= level);
}

export function blendWords(blend: BlendCounts): number[] {
  const totals = [0, 0, 0, 0];
  for (const id of INGREDIENT_IDS) {
    const qty = blend[id] ?? 0;
    if (!qty) continue;
    const t = INGREDIENTS[id].taste;
    for (let i = 0; i < 4; i++) totals[i] += t[i] * qty;
  }
  return totals.map((v) => Math.min(5, v));
}

export function blendPortionCount(blend: BlendCounts): number {
  let total = 0;
  for (const id of INGREDIENT_IDS) total += blend[id] ?? 0;
  return total;
}

/** wants[i] is a word 0..5, or null for Anything. */
export function matchesWants(words: number[], wants: (number | null)[]): boolean {
  for (let i = 0; i < 4; i++) {
    if (wants[i] !== null && wants[i] !== words[i]) return false;
  }
  return true;
}

export interface GeneratedOrder {
  reference: BlendCounts;
  words: number[];
  wants: (number | null)[];
  specCount: number;
  price: number;
}

/**
 * Build a tea order from a hidden valid reference blend.
 * Every generated order has at least one matching recipe: its reference blend.
 */
export function generateOrder(state: GameState, unlocked: IngredientId[]): GeneratedOrder {
  const level = unlocked.length;
  const portionCount = 1 + randomInt(state, 3); // 1..3
  const reference: BlendCounts = {};
  for (let i = 0; i < portionCount; i++) {
    const id = unlocked[randomInt(state, unlocked.length)];
    reference[id] = (reference[id] ?? 0) + 1;
  }
  const words = blendWords(reference);

  let specCount: number;
  if (level <= 2) {
    specCount = 4;
  } else {
    const roll = nextRandom(state);
    specCount = roll < 0.32 ? 2 : roll < 0.68 ? 3 : 4;
  }
  if (unlocked.length <= 2) specCount = 4;

  // Choose which tastes are requested. At least one requested taste is not "None".
  let reveal: number[] = [];
  for (let attempt = 0; attempt < 8; attempt++) {
    const indices = [0, 1, 2, 3];
    for (let i = indices.length - 1; i > 0; i--) {
      const j = randomInt(state, i + 1);
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    reveal = indices.slice(0, specCount).sort((a, b) => a - b);
    if (reveal.some((i) => words[i] > 0)) break;
  }
  const wants: (number | null)[] = [null, null, null, null];
  for (const i of reveal) wants[i] = words[i];

  return { reference, words, wants, specCount, price: orderPrice(specCount) };
}

export function orderFromState(state: GameState): GeneratedOrder {
  const unlocked = unlockedIngredients(levelForState(state));
  return generateOrder(state, unlocked);
}

export function levelForState(state: GameState): number {
  // Kept local to avoid a circular import at module load.
  const thresholds = [0, 50, 125, 230, 365, 530, 725, 950, 1210, 1500];
  let level = 1;
  for (let i = 0; i < thresholds.length; i++) {
    if (state.xp >= thresholds[i]) level = i + 1;
  }
  return Math.min(level, 10);
}

export function sumBlend(counts: BlendCounts): number {
  let n = 0;
  for (const k of INGREDIENT_IDS) n += counts[k] ?? 0;
  return n;
}

export function rewardTip(stars: number, patienceFraction: number): number {
  return (
    TIP_BASE +
    TIP_PER_STAR * Math.max(1, Math.min(3, stars)) +
    (patienceFraction >= 0.5 ? TIP_SPEED_BONUS : 0)
  );
}

export function prepForIngredient(id: IngredientId): PrepKind {
  return INGREDIENTS[id].prep;
}

export function stationForPrep(kind: PrepKind): ItemType {
  if (kind === 'grind') return 'grinder';
  if (kind === 'press') return 'press';
  return 'chopping';
}

export function ingredientWordList(id: IngredientId): number[] {
  return INGREDIENTS[id].taste.map((v) => Math.min(5, v));
}
