import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/game/state';
import { levelForXp, orderPrice, LEVEL_XP } from '../src/game/config';
import {
  blendPortionCount,
  blendWords,
  generateOrder,
  matchesWants,
  unlockedIngredients,
} from '../src/game/flavors';
import { orderPrice as priceForOrder } from '../src/game/config';

describe('taste words', () => {
  it('maps sums to words and caps at Very', () => {
    expect(blendWords({ green: 1 })).toEqual([1, 2, 0, 0]);
    expect(blendWords({ chamomile: 2 })).toEqual([5, 0, 2, 0]);
    expect(blendWords({ ginger: 3 })).toEqual([0, 3, 0, 5]);
  });

  it('prices orders by requested taste count', () => {
    expect(priceForOrder(2)).toBe(675);
    expect(priceForOrder(3)).toBe(850);
    expect(priceForOrder(4)).toBe(1125);
  });
});

describe('order generation', () => {
  it('always gives a reference blend that matches its own order', () => {
    for (let level = 1; level <= 10; level++) {
      for (let i = 0; i < 400; i++) {
        const state = createInitialState(1000 + level * 97 + i);
        const unlocked = unlockedIngredients(level);
        const order = generateOrder(state, unlocked);
        expect(blendPortionCount(order.reference)).toBeGreaterThanOrEqual(1);
        expect(blendPortionCount(order.reference)).toBeLessThanOrEqual(3);
        expect(matchesWants(blendWords(order.reference), order.wants)).toBe(true);
        const specified = order.wants.filter((w) => w !== null).length;
        expect(specified).toBeGreaterThanOrEqual(2);
        expect(specified).toBeLessThanOrEqual(4);
        expect(order.price).toBe(priceForOrder(specified));
        for (const id of Object.keys(order.reference)) {
          expect(unlocked).toContain(id);
        }
      }
    }
  });

  it('uses levels with the expected XP thresholds', () => {
    expect(LEVEL_XP.length).toBe(10);
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(50)).toBe(2);
    expect(levelForXp(1499)).toBe(9);
    expect(levelForXp(1500)).toBe(10);
    expect(levelForXp(99999)).toBe(10);
  });
});
