import { Button, FullRow, MenuList, Overlay, Slider, StockList, Tabs, Toggle, Tooltip } from './components';
import type { MenuItem, StockRow } from './components';
import { copy, money, signedMoney, wordForPoints } from './copy';
import { tasteIconSvg } from './icons';
import type { DaySummary, IngredientId, MiniKind, PrepKind, UpgradeId } from '../game/types';
import { INGREDIENTS } from '../game/config';

// ---------------------------------------------------------------------------
// Title, pause, how to play
// ---------------------------------------------------------------------------

export function titleScreen(props: { hasSave: boolean; confirming: boolean }): string {
  if (props.confirming) {
    return Overlay({
      cls: 'is-title',
      label: copy.title,
      html: `<div class="panel is-title-panel"><div class="title-head"><h1 class="title-heading">${copy.title}</h1><p class="title-tagline">${copy.titleTagline}</p></div><div class="title-confirm"><p>${copy.titleMenu.confirm}</p><div class="actions-row is-left">${Button({
        label: copy.btn.startOver,
        action: 'new-confirm',
        variant: 'primary',
      })}${Button({ label: copy.btn.keepShop, action: 'new-keep', variant: 'plain' })}</div></div></div>`,
    });
  }
  const items: MenuItem[] = [];
  if (props.hasSave) {
    items.push({ label: copy.titleMenu.continue, action: 'continue', primary: true, cue: 'chevron' });
    items.push({ label: copy.titleMenu.newShop, action: 'new-shop' });
  } else {
    items.push({ label: copy.titleMenu.newShop, action: 'new-shop', primary: true, cue: 'chevron' });
  }
  items.push({ label: copy.titleMenu.howToPlay, action: 'open-howto' });
  items.push({ label: copy.titleMenu.settings, action: 'open-settings' });
  items.push({ label: copy.titleMenu.credits, action: 'open-credits' });
  return Overlay({
    cls: 'is-title',
    label: copy.title,
    html: `<div class="panel is-title-panel"><div class="title-head"><h1 class="title-heading">${copy.title}</h1><p class="title-tagline">${copy.titleTagline}</p></div>${MenuList(
      items,
      'title-menu',
    )}</div>`,
  });
}

export function pauseScreen(): string {
  const items: MenuItem[] = [
    { label: copy.pause.howToPlay, action: 'open-howto' },
    { label: copy.pause.upgrades, action: 'open-upgrades' },
    { label: copy.pause.onlineStore, action: 'open-online' },
    { label: copy.pause.settings, action: 'open-settings' },
  ];
  const html = `<div class="panel"><h2>${copy.pause.heading}</h2>${Button({
    label: copy.btn.resume,
    action: 'resume',
    variant: 'primary',
    cls: 'is-full',
  })}${MenuList(items)}<div class="row-group-gap"></div>${FullRow({
    label: copy.pause.quit,
    action: 'quit-title',
    tip: copy.pause.quitTip,
    cue: 'chevron',
  })}</div>`;
  return Overlay({ cls: '', label: copy.pause.heading, html });
}

export function howToScreen(topic: string, showBack: boolean, level: number): string {
  const topics = copy.howTo.topics;
  const index = Math.max(0, topics.findIndex((t) => t.id === topic));
  const selected = topics[index]?.id ?? 'controls';
  const items: MenuItem[] = topics.map((t) => ({
    label: t.label,
    action: 'howto-topic',
    key: t.id,
    selected: t.id === selected,
  }));
  let content = '';
  if (selected === 'taste') {
    const unlocked = (Object.keys(copy.ingredientNames) as IngredientId[]).filter(
      (id) => INGREDIENTS[id].unlock <= level,
    );
    content = `<div class="taste-guide">${unlocked
      .map((id) => {
        const ing = INGREDIENTS[id];
        const words = ing.taste
          .map(
            (pts, i) =>
              `<span class="taste-word">${tasteIconSvg(i)}<span>${copy.tasteNames[i]}: ${wordForPoints(pts)}</span></span>`,
          )
          .join('');
        return `<div class="taste-guide-row"><span class="taste-guide-name">${copy.ingredientNames[id]}</span><span class="taste-guide-words">${words}</span><span class="taste-guide-station">${copy.stationNames[ing.prep]}</span></div>`;
      })
      .join('')}</div>`;
  } else {
    const steps = (copy.howTo.steps[selected] ?? []).map((s) => `<li>${s}</li>`).join('');
    const boxes = copy.howTo.diagrams[selected] ?? [];
    const diagram = boxes
      .map((label, i) => `<span class="howto-box">${label}</span>${i < boxes.length - 1 ? '<span class="howto-arrow" aria-hidden="true">→</span>' : ''}`)
      .join('');
    const tip = copy.howTo.topicTips[selected] ?? '';
    content = `<h2${Tooltip(tip)}>${copy.howTo.topicHeading[selected] ?? selected}</h2><ol class="howto-steps">${steps}</ol><div class="howto-diagram">${diagram}</div>`;
  }
  const actions = `${showBack ? Button({ label: copy.btn.back, action: 'back-origin' }) : ''}${Button({
    label: copy.howTo.done,
    action: 'done-origin',
    variant: 'primary',
  })}`;
  const html = `<div class="panel is-howto"><div class="panel-head"><h2>${copy.howTo.heading}</h2></div><div class="howto-layout"><div class="howto-topics">${MenuList(
    items,
  )}</div><div class="howto-content">${content}</div></div><div class="actions-row">${actions}</div></div>`;
  return Overlay({ label: copy.howTo.heading, html });
}

// ---------------------------------------------------------------------------
// Stockroom, shelf, online store, auto-order
// ---------------------------------------------------------------------------

export function stockroomScreen(props: {
  rows: StockRow[];
  canApply: boolean;
  tip: string;
}): string {
  const html = `<div class="panel"><h2>${copy.stockroom.heading}</h2>${StockList(props.rows, {
    incAction: 'stock-inc',
    decAction: 'stock-dec',
    decLabel: copy.stockroom.decLabel,
  })}<div class="actions-row">${Button({ label: copy.btn.close, action: 'close' })}${Button({
    label: copy.stockroom.primary,
    action: 'stock-take',
    variant: 'primary',
    disabled: !props.canApply,
    tip: props.tip,
  })}</div></div>`;
  return Overlay({ label: copy.stockroom.heading, html });
}

export function shelfScreen(props: {
  rows: StockRow[];
  fullLine: string;
  canApply: boolean;
  tip: string;
}): string {
  const html = `<div class="panel"><div class="panel-head"><h2>${copy.shelf.heading}</h2>${
    props.fullLine ? `<span class="shelf-full-line">${props.fullLine}</span>` : ''
  }</div>${StockList(props.rows, {
    incAction: 'shelf-inc',
    decAction: 'shelf-dec',
    decLabel: copy.shelf.decLabel,
  })}<div class="actions-row">${Button({ label: copy.btn.close, action: 'close' })}${Button({
    label: copy.shelf.primary,
    action: 'shelf-apply',
    variant: 'primary',
    disabled: !props.canApply,
    tip: props.tip,
  })}</div></div>`;
  return Overlay({ label: copy.shelf.heading, html });
}

export interface OnlineSectionView {
  key: string;
  label: string;
  rows: StockRow[];
}

export function onlineScreen(props: {
  sections: OnlineSectionView[];
  primaryLabel: string;
  canOrder: boolean;
  tip: string;
}): string {
  const sections = props.sections
    .filter((s) => s.rows.length > 0)
    .map(
      (s) =>
        `<div class="panel-section"><h3 class="section-heading">${s.label}</h3>${StockList(s.rows, {
          incAction: 'online-inc',
          decAction: 'online-dec',
          decLabel: copy.online.decLabel,
        })}</div>`,
    )
    .join('');
  const html = `<div class="panel is-wide"><h2>${copy.online.heading}</h2>${sections}<div class="actions-row">${Button({
    label: copy.btn.close,
    action: 'close',
  })}${Button({
    label: props.primaryLabel,
    action: 'online-order',
    variant: 'primary',
    disabled: !props.canOrder,
    tip: props.tip,
  })}</div></div>`;
  return Overlay({ label: copy.online.heading, html });
}

export function autoOrderScreen(props: {
  reserve: number;
  sections: OnlineSectionView[];
  gardenVisible: boolean;
  gardenCrop: IngredientId | null;
  gardenOptions: IngredientId[];
  gardenTip: string;
}): string {
  const reserveTabs = Tabs(
    copy.autoOrder.reserveOptions.map((v, i) => ({ id: String(v), label: copy.autoOrder.reserveValues[i] })),
    String(props.reserve),
    'auto-reserve',
  );
  const sections = props.sections
    .filter((s) => s.rows.length > 0)
    .map(
      (s) =>
        `<div class="panel-section"><h3 class="section-heading">${s.label}</h3>${StockList(s.rows, {
          incAction: 'auto-inc',
          decAction: 'auto-dec',
          decLabel: copy.autoOrder.decLabel,
        })}</div>`,
    )
    .join('');
  const gardenRow = props.gardenVisible
    ? `<div class="panel-section"><h3 class="section-heading"${Tooltip(props.gardenTip)}>${copy.autoOrder.gardenRow}</h3>${Tabs(
        [
          { id: 'lowest', label: copy.autoOrder.gardenLowest },
          ...props.gardenOptions.map((id) => ({ id, label: copy.ingredientNames[id] })),
        ],
        props.gardenCrop ?? 'lowest',
        'auto-garden',
      )}</div>`
    : '';
  const html = `<div class="panel is-wide"><h2>${copy.autoOrder.heading}</h2><div class="control-row"><span class="control-label">${copy.autoOrder.reserveLabel}</span>${reserveTabs}</div>${sections}${gardenRow}<div class="actions-row">${Button(
    { label: copy.btn.close, action: 'close' },
  )}${Button({ label: copy.autoOrder.save, action: 'auto-save', variant: 'primary' })}</div></div>`;
  return Overlay({ label: copy.autoOrder.heading, html });
}

// ---------------------------------------------------------------------------
// Upgrades
// ---------------------------------------------------------------------------

export interface UpgradeRowView {
  id: UpgradeId;
  label: string;
  right: string;
  selected: boolean;
  tip: string;
}

export interface UpgradeSectionView {
  key: string;
  label: string;
  rows: UpgradeRowView[];
}

export interface UpgradeDetailView {
  name: string;
  effect: string;
  priceLabel: string;
  buyLabel: string;
  owned: boolean;
  canBuy: boolean;
  notes: string[];
}

export function upgradesScreen(props: {
  levelLine: string;
  sections: UpgradeSectionView[];
  detail: UpgradeDetailView | null;
  anyCanBuy: boolean;
}): string {
  const list = props.sections
    .filter((s) => s.rows.length > 0)
    .map((s) => {
      const items: MenuItem[] = s.rows.map((r) => ({
        label: r.label,
        action: 'upg-select',
        key: r.id,
        right: r.right,
        selected: r.selected,
        tip: r.tip,
      }));
      return `<div class="panel-section"><h3 class="section-heading">${s.label}</h3>${MenuList(items)}</div>`;
    })
    .join('');
  const detail = props.detail;
  const detailHtml = detail
    ? `<div class="upgrades-detail"><h3>${detail.name}</h3><p>${detail.effect}</p>${detail.notes
        .map((n) => `<div class="upgrade-requires">${n}</div>`)
        .join('')}</div>`
    : '';
  let actionButtons = '';
  if (detail) {
    if (detail.canBuy) {
      actionButtons += Button({
        label: detail.buyLabel,
        action: 'upg-buy',
        variant: 'primary',
        disabled: false,
      });
    } else {
      actionButtons += Button({
        label: detail.owned ? copy.upgrades.owned : detail.buyLabel,
        action: 'upg-buy',
        variant: 'plain',
        disabled: true,
      });
    }
  }
  actionButtons += Button({
    label: copy.btn.close,
    action: 'close-origin',
    variant: props.anyCanBuy ? 'plain' : 'primary',
  });
  const html = `<div class="panel is-wide"><div class="panel-head"><h2>${copy.upgrades.heading}</h2><span class="subtle">${props.levelLine}</span></div><div class="upgrades-layout"><div class="upgrades-list">${list}</div>${detailHtml}</div><div class="actions-row is-split">${Button(
    { label: copy.btn.back, action: 'back-origin' },
  )}<div class="actions-row">${actionButtons}</div></div></div>`;
  return Overlay({ label: copy.upgrades.heading, html });
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export function settingsScreen(props: {
  sensitivity: number;
  music: number;
  sfx: number;
  fullscreen: boolean;
  reduceMotion: boolean;
  hints: boolean;
  showBack: boolean;
  fullscreenMessage: string;
}): string {
  const pct = (n: number) => `${Math.round(n)}%`;
  const html = `<div class="panel"><h2>${copy.settings.heading}</h2><div class="settings-list">${Slider({
    id: 'set-look',
    label: copy.settings.lookSpeed,
    action: 'settings-range',
    key: 'sensitivity',
    min: 40,
    max: 200,
    step: 5,
    value: Math.round(props.sensitivity * 100),
    display: pct(props.sensitivity * 100),
    tip: copy.settings.lookTip,
  })}${Slider({
    id: 'set-music',
    label: copy.settings.music,
    action: 'settings-range',
    key: 'music',
    min: 0,
    max: 100,
    step: 5,
    value: Math.round(props.music * 100),
    display: pct(props.music * 100),
  })}${Slider({
    id: 'set-sfx',
    label: copy.settings.sound,
    action: 'settings-range',
    key: 'sfx',
    min: 0,
    max: 100,
    step: 5,
    value: Math.round(props.sfx * 100),
    display: pct(props.sfx * 100),
  })}${Toggle({
    label: copy.settings.fullscreen,
    action: 'settings-toggle',
    key: 'fullscreen',
    on: props.fullscreen,
    onLabel: copy.settings.on,
    offLabel: copy.settings.off,
  })}${Toggle({
    label: copy.settings.reduceMotion,
    action: 'settings-toggle',
    key: 'reduceMotion',
    on: props.reduceMotion,
    onLabel: copy.settings.on,
    offLabel: copy.settings.off,
    tip: copy.settings.reduceTip,
  })}${Toggle({
    label: copy.settings.hints,
    action: 'settings-toggle',
    key: 'hints',
    on: props.hints,
    onLabel: copy.settings.on,
    offLabel: copy.settings.off,
    tip: copy.settings.hintsTip,
  })}</div>${props.fullscreenMessage ? `<div class="warning-line">${props.fullscreenMessage}</div>` : ''}<div class="actions-row is-split">${
    props.showBack ? Button({ label: copy.btn.back, action: 'back-origin' }) : '<span></span>'
  }${Button({ label: copy.settings.done, action: 'done-origin', variant: 'primary' })}</div></div>`;
  return Overlay({ label: copy.settings.heading, html });
}

// ---------------------------------------------------------------------------
// Summary, level up, completion, credits
// ---------------------------------------------------------------------------

export function summaryScreen(s: DaySummary): string {
  const net = s.moneyAfter - s.moneyBefore;
  const refundPart = s.refunds > 0 ? signedMoney(-s.refunds) : money(0);
  const suppliesPart = s.supplies > 0 ? signedMoney(-s.supplies) : money(0);
  const purchases = s.purchases ?? 0;
  const rows: [string, string, string?][] = [
    [copy.summary.sales, money(s.teaSales + s.retailSales)],
    [copy.summary.tips, money(s.tips)],
    [copy.summary.refunds, refundPart],
    [copy.summary.supplies, suppliesPart],
  ];
  if (purchases !== 0) rows.push([copy.summary.purchases, signedMoney(-purchases)]);
  if (s.goalMet && s.goalReward > 0) {
    rows.push([copy.summary.goal, copy.summary.goalMet(signedMoney(s.goalReward)), 'is-met']);
  } else {
    rows.push([copy.summary.goal, copy.summary.goalNotMet, 'is-not-met']);
  }
  const html = `<div class="panel"><h2>${copy.summary.heading(s.day)}</h2><div class="summary-anchor${
    net < 0 ? ' is-negative' : ''
  }">${signedMoney(net)}</div><div class="summary-rows">${rows
    .map(
      ([label, value, cls]) =>
        `<div class="summary-row"><span>${label}</span><span class="value ${cls ?? ''}">${value}</span></div>`,
    )
    .join('')}</div><div class="actions-row">${Button({
    label: copy.summary.startNextDay,
    action: 'summary-next',
    variant: 'primary',
  })}</div></div>`;
  return Overlay({ label: copy.summary.heading(s.day), html });
}

export function levelUpScreen(level: number): string {
  const unlocks = copy.levelUnlocks[level] ?? [];
  const tip = copy.levelTooltips[level] ?? '';
  const rows = unlocks.map((u) => `<li${Tooltip(tip)}><span>${u}</span></li>`).join('');
  const html = `<div class="panel"><h2>${copy.levelUp.heading(level)}</h2><div><div class="subtle">${copy.levelUp.nowAvailable}</div><ul class="level-list">${rows}</ul></div><div class="actions-row">${Button(
    { label: copy.levelUp.continue, action: 'level-continue', variant: 'primary' },
  )}</div></div>`;
  return Overlay({ label: copy.levelUp.heading(level), html });
}

export function completionScreen(): string {
  const html = `<div class="panel"><h2>${copy.completion.heading}</h2><p>${copy.completion.line}</p><div class="actions-row">${Button(
    { label: copy.completion.credits, action: 'completion-credits' },
  )}${Button({ label: copy.completion.continue, action: 'completion-continue', variant: 'primary' })}</div></div>`;
  return Overlay({ label: copy.completion.heading, html });
}

export function creditsScreen(returnToCompletion: boolean): string {
  const lines = copy.credits.lines.map((l) => `<p>${l}</p>`).join('');
  const html = `<div class="panel credits-panel"><h2>${copy.credits.heading}</h2><div class="credits-lines">${lines}</div><div class="actions-row">${Button(
    { label: copy.credits.back, action: returnToCompletion ? 'credits-back-completion' : 'back-origin', variant: 'primary' },
  )}</div></div>`;
  return Overlay({ label: copy.credits.heading, html });
}

// ---------------------------------------------------------------------------
// Payment
// ---------------------------------------------------------------------------

export interface PaymentView {
  name: string;
  total: number;
  bill: number;
  method: 'cash' | 'card';
  changeDue: number;
  tray: number[];
  traySum: number;
  remaining: number;
  hint: number[] | null;
  approved: boolean;
}

export function paymentScreen(v: PaymentView): string {
  const head = `<div class="panel pay-panel"><h2>${copy.payment.heading}</h2><div class="pay-rows"><div class="pay-row"><span>${v.name}</span></div><div class="pay-row"><span>${copy.payment.total}</span><span class="value">${money(v.total)}</span></div>`;
  if (v.method === 'card') {
    const body = `${head}</div><div class="pay-card-stage${v.approved ? ' is-approved' : ''}">${
      v.approved ? copy.payment.approved : copy.payment.tapHint
    }</div><div class="actions-row">${Button({
      label: v.approved ? copy.payment.approved : copy.payment.tapCard,
      action: 'pay-card',
      variant: 'primary',
      disabled: v.approved,
    })}</div></div>`;
    return Overlay({ cls: 'is-quick', label: copy.payment.heading, html: body });
  }
  const drawer = copy.payment.drawer
    .map((c) => {
      const disabled = c > v.remaining;
      return `<button type="button" class="denom-btn" data-action="pay-add" data-key="${c}"${
        disabled ? ' disabled' : ''
      }>${copy.payment.key(c)}</button>`;
    })
    .join('');
  const trayPieces = v.tray
    .map(
      (c, i) =>
        `<button type="button" class="tray-piece" data-action="pay-remove" data-key="${i}" aria-label="${copy.payment.key(
          c,
        )}">${copy.payment.key(c)}</button>`,
    )
    .join('');
  const hintLine = v.hint
    ? `<div class="pay-hint">${copy.payment.hintLabel} ${v.hint.map((c) => copy.payment.key(c)).join(' · ')}</div>`
    : '';
  const canGive = v.traySum === v.changeDue;
  const body = `${head}<div class="pay-row"><span>${copy.payment.billHanded}</span><span class="value">${money(
    v.bill,
  )}</span></div></div><div><div class="pay-anchor-label">${copy.payment.changeDue}</div><div class="pay-anchor">${money(
    v.changeDue,
  )}</div></div><div class="drawer">${drawer}</div><div><div class="tray-head"><span>${copy.payment.tray}</span><span>${money(
    v.traySum,
  )}</span></div><div class="tray">${
    trayPieces || `<span class="tray-empty">${copy.payment.emptyTray}</span>`
  }</div></div>${hintLine}<div class="actions-row">${Button({
    label: copy.btn.clear,
    action: 'pay-clear',
    disabled: v.tray.length === 0,
  })}${Button({ label: copy.btn.hint, action: 'pay-hint' })}${Button({
    label: copy.payment.giveChange,
    action: 'pay-give',
    variant: 'primary',
    disabled: !canGive,
    tip: copy.payment.chooseTip,
  })}</div></div>`;
  return Overlay({ cls: 'is-quick', label: copy.payment.heading, html: body });
}

// ---------------------------------------------------------------------------
// Tea Bar
// ---------------------------------------------------------------------------

export interface TeaOrderView {
  id: number;
  price: number;
  selected: boolean;
  wants: (number | null)[];
}

export interface TeaPrepView {
  index: number;
  ingredient: IngredientId;
  stars: number;
}

export interface TeaBarView {
  barUid: string;
  orders: TeaOrderView[];
  prepared: TeaPrepView[];
  bowl: TeaPrepView[];
  preview: number[];
  bowlEmpty: boolean;
  canBrew: boolean;
  brewTip: string;
}

function ingredientEffect(id: IngredientId): string {
  const ing = INGREDIENTS[id];
  const parts = ing.taste
    .map((pts, i) => (pts > 0 ? copy.teaBar.tasteEffect(copy.tasteNames[i], wordForPoints(pts)) : ''))
    .filter(Boolean);
  return parts.join(', ');
}

function wantRow(i: number, previewWord: string, wants: (number | null)[] | null): string {
  const label = copy.tasteNames[i];
  if (!wants) {
    return `<div class="want-row"><span class="want-name">${tasteIconSvg(i)}<span>${label}</span></span><span class="want-value">${previewWord}</span></div>`;
  }
  const want = wants[i];
  if (want === null) {
    return `<div class="want-row is-any"><span class="want-name">${tasteIconSvg(i)}<span>${label}</span></span><span class="want-value">${previewWord} · ${copy.teaBar.anything}</span></div>`;
  }
  const wantWord = wordForPoints(want);
  const match = previewWord === wantWord;
  return `<div class="want-row ${match ? 'is-match' : 'is-miss'}"><span class="want-name">${tasteIconSvg(
    i,
  )}<span>${label}</span></span><span class="want-value">${previewWord} · ${
    match ? '✓' : copy.teaBar.wants(wantWord)
  }</span></div>`;
}

export function teaBarScreen(v: TeaBarView): string {
  const selected = v.orders.find((o) => o.selected) ?? null;
  const orderItems: MenuItem[] = v.orders.map((o) => ({
    label: copy.teaBar.orderRow(o.id, money(o.price)),
    action: 'teabar-order',
    key: String(o.id),
    selected: o.selected,
  }));
  const orderListHtml = v.orders.length
    ? `<div${Tooltip(copy.teaBar.keyTip)}>${MenuList(orderItems)}</div>`
    : `<div class="empty-line"${Tooltip(copy.teaBar.noOrdersTip)}>${copy.teaBar.noOrders}</div>`;
  const wantsHtml = selected
    ? `<div class="wants-list">${[0, 1, 2, 3]
        .map((i) => wantRow(i, '', selected.wants))
        .join('')}</div>`
    : '';
  const preparedHtml = v.prepared.length
    ? v.prepared
        .map(
          (p) =>
            `<button type="button" class="portion-row" data-action="teabar-add-prep" data-key="${p.index}"${
              v.bowl.length >= 3 ? ' disabled' : ''
            }${Tooltip(copy.teaBar.addEffectTip(ingredientEffect(p.ingredient)))}><span>${copy.ingredientNames[p.ingredient]}</span><span class="portion-end"><span>${copy.teaBar.stars(
              p.stars,
            )}</span><span class="cue" aria-hidden="true">+</span></span></button>`,
        )
        .join('')
    : `<div class="empty-line">${copy.teaBar.preparedEmpty}</div>`;
  const bowlHtml = v.bowl.length
    ? v.bowl
        .map(
          (p) =>
            `<button type="button" class="portion-row" data-action="teabar-remove-bowl" data-key="${p.index}"${Tooltip(
              copy.teaBar.removeEffectTip(ingredientEffect(p.ingredient)),
            )}><span>${copy.ingredientNames[p.ingredient]}</span><span class="portion-end"><span>${copy.teaBar.stars(
              p.stars,
            )}</span><span class="cue" aria-hidden="true">−</span></span></button>`,
        )
        .join('')
    : `<div class="empty-line">${copy.teaBar.bowlEmpty}</div>`;
  const previewHtml = v.bowlEmpty
    ? `<div class="empty-line">${copy.teaBar.blendEmpty}</div>`
    : `<div class="wants-list">${[0, 1, 2, 3]
        .map((i) => wantRow(i, wordForPoints(v.preview[i] ?? 0), selected ? selected.wants : null))
        .join('')}</div>`;
  const html = `<div class="panel is-wide"><h2>${copy.teaBar.heading}</h2><div class="teabar-layout"><div class="teabar-col"><h3 class="section-heading">${copy.teaBar.orders}</h3><div class="teabar-orders">${orderListHtml}</div>${
    selected ? `<h3 class="section-heading">${copy.teaBar.wantsTitle}</h3>${wantsHtml}` : ''
  }</div><div class="teabar-col"><h3 class="section-heading">${copy.teaBar.blendTitle}</h3>${previewHtml}<h3 class="section-heading">${copy.teaBar.bowlTitle}</h3>${bowlHtml}<h3 class="section-heading">${copy.teaBar.preparedTitle}</h3>${preparedHtml}</div></div><div class="actions-row">${Button(
    { label: copy.teaBar.close, action: 'close' },
  )}${Button({
    label: copy.teaBar.brew,
    action: 'teabar-brew',
    variant: 'primary',
    disabled: !v.canBrew,
    tip: v.brewTip,
  })}</div></div>`;
  return Overlay({ cls: 'is-quick', label: copy.teaBar.heading, html });
}

// ---------------------------------------------------------------------------
// Seed chooser, prep chooser, mini-game shell
// ---------------------------------------------------------------------------

export function seedScreen(props: { rows: { crop: IngredientId; stock: number; nights: number }[]; closeLabel: string }): string {
  const items: MenuItem[] = props.rows.map((r) => ({
    label: copy.ingredientNames[r.crop],
    action: 'seed-plant',
    key: r.crop,
    right: copy.seed.rowSub(r.nights, r.stock),
  }));
  const body = props.rows.length
    ? MenuList(items)
    : `<div class="empty-line"${Tooltip(copy.seed.emptyTip)}>${copy.seed.empty}</div>`;
  const html = `<div class="panel"><h2>${copy.seed.heading}</h2>${body}<div class="actions-row">${Button({
    label: props.closeLabel,
    action: 'close',
  })}</div></div>`;
  return Overlay({ cls: 'is-quick', label: copy.seed.heading, html });
}

export function prepChooserScreen(kind: PrepKind, rows: { ingredient: IngredientId; carried: number }[]): string {
  const items: MenuItem[] = rows.map((r) => ({
    label: copy.ingredientNames[r.ingredient],
    action: 'prep-choose',
    key: r.ingredient,
  }));
  const html = `<div class="panel"><h2>${copy.prepChooser.heading(kind)}</h2>${MenuList(items)}<div class="actions-row">${Button(
    { label: copy.prepChooser.close, action: 'close' },
  )}</div></div>`;
  return Overlay({ cls: 'is-quick', label: copy.prepChooser.heading(kind), html });
}

export function minigameScreen(game: MiniKind, ingredientName: string): string {
  let heading = '';
  let instruction = '';
  if (game === 'chop') {
    heading = copy.minigames.chop.title(ingredientName);
    instruction = copy.minigames.chop.instruction;
  } else if (game === 'grind') {
    heading = copy.minigames.grind.title(ingredientName);
    instruction = `${copy.minigames.grind.instruction} ${copy.minigames.grind.keys}`;
  } else if (game === 'press') {
    heading = copy.minigames.press.title(ingredientName);
    instruction = copy.minigames.press.instruction;
  } else {
    heading = copy.brewGame.title;
    instruction = copy.brewGame.instruction;
  }
  const html = `<div class="mg-hud"><div class="mg-hud-head"><span class="mg-hud-title">${heading}</span><span class="mg-hud-inst">${instruction}</span></div><div class="mg-hud-status" id="mg-status"></div><div class="mg-hud-actions">${Button(
    { label: copy.minigames.cancel, action: 'mg-cancel' },
  )}</div></div>`;
  return Overlay({ cls: 'is-hud', label: heading, html });
}

// ---------------------------------------------------------------------------
// Planner
// ---------------------------------------------------------------------------

export interface PlannerRowView {
  key: string;
  label: string;
  right?: string;
  selected?: boolean;
  disabled?: boolean;
  tip?: string;
}

export interface PlannerDetailView {
  title: string;
  meta?: string;
  use?: string;
  warning?: string;
  sellRefund?: string;
  sellError?: string;
}

export interface PlannerView {
  tab: 'move' | 'sell';
  room: 'shop' | 'backroom';
  showRoomSwitch: boolean;
  rows: PlannerRowView[];
  emptyLine: string;
  warnings: string[];
  detail: PlannerDetailView | null;
  hint: string;
  hintWarning: boolean;
  seats: string;
}

export function plannerScreen(v: PlannerView): string {
  const tabItems = [
    { id: 'move', label: copy.planner.tabs.move },
    { id: 'sell', label: copy.planner.tabs.sell },
  ];
  const roomItems = [
    { id: 'shop', label: copy.planner.rooms.shop },
    { id: 'backroom', label: copy.planner.rooms.backroom },
  ];
  const items: MenuItem[] = v.rows.map((r) => ({
    label: r.label,
    action: 'planner-select',
    key: r.key,
    right: r.right,
    selected: r.selected,
    disabled: r.disabled,
    tip: r.tip,
    cue: r.disabled ? 'none' : r.selected ? 'check' : 'chevron',
  }));
  const listHtml = items.length ? MenuList(items, 'planner-list') : `<div class="empty-line">${v.emptyLine}</div>`;
  let detailHtml = '';
  if (v.detail) {
    const d = v.detail;
    detailHtml = `<div class="planner-detail"><div class="planner-detail-name">${d.title}</div>${
      d.meta ? `<div class="planner-detail-meta">${d.meta}</div>` : ''
    }${d.use ? `<div class="planner-detail-use">${d.use}</div>` : ''}${
      d.warning ? `<div class="planner-detail-warning">${d.warning}</div>` : ''
    }${
      d.sellRefund
        ? `<div class="planner-detail-use">${copy.planner.sellDesc(d.sellRefund)}</div><div class="actions-row is-left">${Button(
            { label: copy.btn.sellFor(d.sellRefund), action: 'planner-sell', key: 'sell-confirm' },
          )}${Button({ label: copy.btn.keep, action: 'planner-keep' })}</div>`
        : ''
    }${d.sellError ? `<div class="planner-detail-warning">${d.sellError}</div>` : ''}</div>`;
  }
  const warningsHtml = v.warnings.length
    ? `<div class="planner-warnings">${v.warnings.map((w) => `<div class="planner-warning">${w}</div>`).join('')}</div>`
    : '';
  const html = `<div class="planner-top"><div class="planner-title">${copy.planner.heading}</div><div class="planner-tabs">${Tabs(
    tabItems,
    v.tab,
    'planner-tab',
  )}</div>${
    v.showRoomSwitch ? `<div class="planner-rooms">${Tabs(roomItems, v.room, 'planner-room')}</div>` : ''
  }</div>${warningsHtml}<div class="planner-left">${listHtml}${detailHtml}</div><div class="planner-seats" id="planner-seats"${
    v.seats ? '' : ' hidden'
  }>${v.seats}</div><div class="planner-hint${v.hintWarning ? ' is-warning' : ''}" id="planner-hint"${
    v.hint ? '' : ' hidden'
  }>${v.hint}</div><div class="planner-done-wrap">${Button(
    { label: copy.planner.done, action: 'planner-done', variant: 'primary' },
  )}</div>`;
  return Overlay({ cls: 'is-planner', label: copy.planner.heading, html });
}

