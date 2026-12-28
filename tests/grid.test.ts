import { describe, expect, it } from 'vitest';
import { createInitialState, makeItem } from '../src/game/state';
import {
  cellKey,
  layoutReach,
  queueCells,
  seatList,
  validateLayout,
} from '../src/game/grid';
import { SHOP_ENTRY } from '../src/game/grid';

describe('default layout', () => {
  it('passes placement validation', () => {
    const state = createInitialState();
    const result = validateLayout(state, state.items);
    expect(result).toEqual({ ok: true });
  });

  it('has four seats, two tables and a reachable queue', () => {
    const state = createInitialState();
    const seats = seatList(state, state.items);
    expect(seats.length).toBe(4);
    const reach = layoutReach(state, state.items);
    const cashier = state.items.find((i) => i.type === 'cashier')!;
    for (const q of queueCells(cashier)) {
      expect(reach.shop.has(cellKey(q.x, q.z))).toBe(true);
    }
  });

  it('allows a lone chair or table and counts seats only for pairs', () => {
    const state = createInitialState();
    const extraChair = makeItem('x1', 'chair', 'shop', 3, 2);
    expect(validateLayout(state, [...state.items, extraChair])).toEqual({ ok: true });
    expect(seatList(state, [...state.items, extraChair]).length).toBe(4);
    const tableOnly = createInitialState();
    tableOnly.items = tableOnly.items.filter((i) => i.type !== 'chair' && i.type !== 'table');
    tableOnly.items.push(makeItem('t1', 'table', 'shop', 5, 2));
    expect(validateLayout(tableOnly, tableOnly.items)).toEqual({ ok: true });
    expect(seatList(tableOnly, tableOnly.items).length).toBe(0);
  });

  it('rejects blocking the main aisle to the backroom', () => {
    const state = createInitialState();
    state.upgrades.backroomDeed = true;
    // Fill the shop with plants except a small pocket that cuts the back door off.
    for (let z = 1; z <= 4; z++) {
      state.items.push(makeItem(`b${z}`, 'plant', 'shop', 4, z));
    }
    state.items.push(makeItem('b0', 'plant', 'shop', 4, 0));
    const result = validateLayout(state, state.items);
    expect(result.ok).toBe(false);
  });

  it('keeps the entry reachable', () => {
    const state = createInitialState();
    const reach = layoutReach(state, state.items);
    expect(reach.shop.has(cellKey(SHOP_ENTRY.x, SHOP_ENTRY.z))).toBe(true);
  });
});
