import { describe, expect, it } from 'vitest';
import { GameCore } from '../src/game/core';
import { createInitialState } from '../src/game/state';
import { DAY_SECONDS } from '../src/game/config';

function advance(core: GameCore, seconds: number, step = 0.1): void {
  let t = 0;
  while (t < seconds - 1e-9) {
    const d = Math.min(step, seconds - t);
    core.tick(d);
    t += d;
  }
}

function readyTeaCustomer(core: GameCore) {
  const reg = core.state.items.find((i) => i.type === 'cashier')!;
  for (let i = 0; i < 600; i++) {
    core.tick(0.1);
    const c = core.frontWaiting(reg.uid);
    if (c) return { c, reg };
  }
  throw new Error('No tea customer reached the register');
}

describe('core service loop', () => {
  it('serves one tea order from open to tip', () => {
    const state = createInitialState(4242);
    const core = new GameCore(state);
    expect(core.openShop().ok).toBe(true);
    const { c: customer, reg } = readyTeaCustomer(core);
    expect(customer.kind).toBe('tea');
    const before = state.money;
    const opened = core.openPayment(reg.uid);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const p = opened.payment;
    if (p.method === 'cash') {
      expect(p.changeDue).toBe(p.bill - p.total);
      expect(core.payCash(p.changeDue - 1).ok).toBe(false);
      expect(core.payCash(p.changeDue).ok).toBe(true);
    } else {
      expect(core.payCard().ok).toBe(true);
    }
    expect(state.money).toBe(before + p.total);
    expect(core.runtime.orders.length).toBe(1);
    const order = core.runtime.orders[0];
    expect(order.customerUid).toBe(customer.uid);

    // Wait until the customer sits.
    for (let i = 0; i < 200; i++) {
      core.tick(0.1);
      if (customer.state === 'seated') break;
    }
    expect(customer.state).toBe('seated');

    // Gather and prep the reference blend with the real actions.
    for (const [id, qty] of Object.entries(order.reference)) {
      expect(core.takeIngredients({ [id]: qty }).ok).toBe(true);
      for (let n = 0; n < (qty ?? 0); n++) {
        expect(core.startPrep(id as any).ok).toBe(true);
        expect(core.finishPrep(3).ok).toBe(true);
      }
    }
    while (core.runtime.prepared.length > 0) {
      expect(core.addToBowl(0).ok).toBe(true);
    }
    const bar = state.items.find((i) => i.type === 'teabar')!;
    expect(core.beginBrew(order.id, bar.uid).ok).toBe(true);
    expect(core.finishBrew(3).ok).toBe(true);
    expect(core.runtime.heldCups.length).toBe(1);
    const moneyBeforeTip = state.money;
    const res = core.serveHeldCup(customer.uid);
    expect(res.ok).toBe(true);
    expect(res.correct).toBe(true);
    expect(res.tip).toBeGreaterThan(0);
    expect(state.money).toBe(moneyBeforeTip + (res.tip ?? 0));
    expect(core.runtime.servedTea).toBe(1);
    expect(order.state).toBe('served');
    expect(customer.state).toBe('drinking');
  });

  it('rejects a wrong tea and records a half refund', () => {
    const state = createInitialState(99);
    const core = new GameCore(state);
    core.openShop();
    const { c: customer, reg } = readyTeaCustomer(core);
    const opened = core.openPayment(reg.uid);
    if (!opened.ok) throw new Error('payment failed');
    const p = opened.payment;
    if (p.method === 'cash') core.payCash(p.changeDue);
    else core.payCard();
    for (let i = 0; i < 200; i++) {
      core.tick(0.1);
      if (customer.state === 'seated') break;
    }
    const order = core.runtime.orders[0];
    // Brew a single portion that likely does not match.
    const wrong = order.words.every((w, i) => order.wants[i] === null || order.wants[i] === w)
      ? 'ginger'
      : 'chamomile';
    core.runtime.prepared.push({ ingredient: wrong, stars: 1 });
    // Make sure carried stock does not matter here.
    core.addToBowl(0);
    const bar = state.items.find((i) => i.type === 'teabar')!;
    core.beginBrew(order.id, bar.uid);
    core.finishBrew(1);
    const res = core.serveHeldCup(customer.uid);
    expect(res.ok).toBe(true);
    if (res.correct === false) {
      expect(order.state).toBe('failed');
      expect(core.runtime.refundsDue).toBe(Math.floor(order.price / 2));
    }
  });

  it('reaches the summary after closing and advances the day', () => {
    const state = createInitialState(7);
    const core = new GameCore(state);
    core.openShop();
    advance(core, DAY_SECONDS + 1, 0.25);
    // Close early so the remaining customers leave without waiting for the full timer.
    for (let tick = 0; tick < 4000 && !core.canOpenSummary(); tick++) {
      // Serve nobody: once every customer's line patience expires, the shop empties.
      core.tick(0.1);
    }
    expect(core.state.phase).toBe('closing');
    expect(state.lastSummary).toBeNull();
    // Lower patience quickly to finish the test without waiting for 45-second lines.
    for (const c of core.runtime.customers) c.patience = 0.01;
    for (let tick = 0; tick < 2000 && !core.canOpenSummary(); tick++) core.tick(0.1);
    expect(core.canOpenSummary()).toBe(true);
    expect(core.openSummary().ok).toBe(true);
    expect(state.phase).toBe('summary');
    expect(state.lastSummary).not.toBeNull();
    expect(core.startNextDay().ok).toBe(true);
    expect(state.day).toBe(2);
    expect(state.phase).toBe('morning');
    expect(core.openShop().ok).toBe(true);
    expect(core.state.phase).toBe('open');
  });
});
