// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  autoOrderScreen,
  completionScreen,
  creditsScreen,
  howToScreen,
  levelUpScreen,
  minigameScreen,
  onlineScreen,
  pauseScreen,
  paymentScreen,
  plannerScreen,
  prepChooserScreen,
  seedScreen,
  settingsScreen,
  shelfScreen,
  stockroomScreen,
  summaryScreen,
  teaBarScreen,
  titleScreen,
  upgradesScreen,
} from '../src/ui/screens';
import type { PlannerView, UpgradeDetailView } from '../src/ui/screens';
import type { StockRow } from '../src/ui/components';
import { copy } from '../src/ui/copy';
import type { DaySummary } from '../src/game/types';

const stockRow: StockRow = { key: 'green', name: 'Green Tea Leaf', sub: 'Stock 8', count: 1, inc: true, dec: true };
const stockRows = [stockRow];
const sections = [{ key: 'raw', label: 'Ingredients', rows: stockRows }];
const summary: DaySummary = {
  day: 1,
  teaSales: 2250,
  retailSales: 475,
  tips: 200,
  refunds: 0,
  supplies: 500,
  purchases: 1500,
  goalTea: 4,
  goalRetail: 1,
  goalMet: true,
  goalReward: 2500,
  moneyBefore: 5000,
  moneyAfter: 8725,
};
const upgradeDetail: UpgradeDetailView = {
  name: 'Backroom Deed',
  effect: 'Opens the backroom and the Tap behind the shop.',
  priceLabel: '$100.00',
  buyLabel: 'Buy for $100.00',
  owned: false,
  canBuy: true,
  notes: [],
};
const plannerBase: PlannerView = {
  tab: 'catalog',
  room: 'shop',
  showRoomSwitch: true,
  rows: [{ key: 'chair', label: 'Chair', right: '$20.00', selected: true }],
  emptyLine: '',
  warnings: [],
  detail: { title: 'Chair', meta: '$20.00 · 1 × 1', use: 'Needs a Table beside it.' },
  hint: 'Can place here',
  hintWarning: false,
  seats: 'Seats: 8',
};

const screens: [string, string][] = [
  ['title', titleScreen({ hasSave: true, confirming: false })],
  ['title confirm', titleScreen({ hasSave: true, confirming: true })],
  ['pause', pauseScreen()],
  ...copy.howTo.topics.map((t): [string, string] => [`howto ${t.id}`, howToScreen(t.id, true, 10)]),
  ['stockroom', stockroomScreen({ rows: stockRows, canApply: true, tip: '' })],
  ['shelf', shelfScreen({ rows: stockRows, fullLine: '', canApply: true, tip: '' })],
  ['online', onlineScreen({ sections, primaryLabel: 'Place order · $5.00', canOrder: true, tip: '' })],
  [
    'autoorder',
    autoOrderScreen({
      reserve: 3000,
      sections,
      gardenVisible: true,
      gardenCrop: null,
      gardenOptions: ['green', 'chamomile'],
      gardenTip: 'Plants the crop with the lowest raw stock.',
    }),
  ],
  [
    'upgrades buyable',
    upgradesScreen({
      levelLine: 'Level 4 · 45 to next level',
      sections: [{ key: 'shop', label: 'Shop', rows: [{ id: 'backroomDeed', label: 'Backroom Deed', right: '$100.00 · Level 2', selected: true, tip: '' }] }],
      detail: upgradeDetail,
      anyCanBuy: true,
    }),
  ],
  [
    'upgrades none',
    upgradesScreen({
      levelLine: 'Level 4 · 45 to next level',
      sections: [{ key: 'shop', label: 'Shop', rows: [{ id: 'backroomDeed', label: 'Backroom Deed', right: 'Owned', selected: true, tip: '' }] }],
      detail: { ...upgradeDetail, owned: true, canBuy: false },
      anyCanBuy: false,
    }),
  ],
  [
    'settings',
    settingsScreen({ sensitivity: 1, music: 0.35, sfx: 0.7, fullscreen: false, reduceMotion: false, hints: true, showBack: true, fullscreenMessage: '' }),
  ],
  ['summary', summaryScreen(summary)],
  ['levelup', levelUpScreen(2)],
  ['completion', completionScreen()],
  ['credits completion', creditsScreen(true)],
  ['credits title', creditsScreen(false)],
  [
    'payment cash',
    paymentScreen({ name: 'Tea', total: 1125, bill: 2000, method: 'cash', changeDue: 875, tray: [500, 100, 100, 100, 25, 25, 25], traySum: 875, remaining: 0, hint: [500, 100, 100, 100, 25, 25, 25], approved: false }),
  ],
  ['payment card', paymentScreen({ name: 'Tea', total: 1125, bill: 1125, method: 'card', changeDue: 0, tray: [], traySum: 0, remaining: 0, hint: null, approved: false })],
  [
    'teabar',
    teaBarScreen({
      barUid: 'i2',
      orders: [{ id: 1, price: 1125, selected: true, wants: [2, null, 0, 0] }],
      prepared: [{ index: 0, ingredient: 'green', stars: 3 }],
      bowl: [{ index: 0, ingredient: 'green', stars: 3 }],
      preview: [1, 2, 0, 0],
      bowlEmpty: false,
      canBrew: true,
      brewTip: '',
    }),
  ],
  ['seed', seedScreen({ rows: [{ crop: 'green', stock: 2, nights: 3 }], closeLabel: 'Close' })],
  ['prep chooser', prepChooserScreen('chop', [{ ingredient: 'green', carried: 1 }])],
  ['minigame chop', minigameScreen('chop', 'Green Tea Leaf')],
  ['minigame grind', minigameScreen('grind', 'Ginger Root')],
  ['minigame press', minigameScreen('press', 'Lemon')],
  ['minigame brew', minigameScreen('brew', '')],
  ['planner catalog', plannerScreen(plannerBase)],
  ['planner move', plannerScreen({ ...plannerBase, tab: 'move', rows: [{ key: 'i6', label: 'Table', right: '', selected: true }], detail: { title: 'Table', meta: '1 × 1', use: 'Chairs beside it make seats.' }, hint: 'Can place here' })],
  ['planner sell', plannerScreen({ ...plannerBase, tab: 'sell', detail: { title: 'Rug', sellRefund: '$15.00' }, hint: copy.planner.sellHint })],
  ['planner empty', plannerScreen({ ...plannerBase, rows: [], emptyLine: 'Nothing here yet.', detail: null, hint: '', seats: '' })],
];

function mount(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

describe('UI screens', () => {
  for (const [name, html] of screens) {
    it(`${name} has one dialog, labelled controls, and at most one primary action`, () => {
      const root = mount(html);
      expect(root.querySelectorAll('[role="dialog"]').length).toBe(1);
      expect(root.querySelectorAll('input[type="text"]').length).toBe(0);
      expect(root.querySelectorAll('a, iframe').length).toBe(0);
      const primaries = root.querySelectorAll('.btn-primary, .menu-row.is-primary');
      expect(primaries.length).toBeLessThanOrEqual(1);
      for (const btn of Array.from(root.querySelectorAll('button'))) {
        const label = (btn.getAttribute('aria-label') ?? btn.textContent ?? '').trim();
        expect(label.length, `button ${btn.getAttribute('data-action') ?? ''} needs a label`).toBeGreaterThan(0);
      }
      root.remove();
    });
  }

  it('planner shows the hint and seats lines', () => {
    const html = plannerScreen(plannerBase);
    expect(html).toContain('id="planner-hint"');
    expect(html).toContain('id="planner-seats"');
    expect(html).toContain('Can place here');
    expect(html).toContain('Seats: 8');
  });
});
