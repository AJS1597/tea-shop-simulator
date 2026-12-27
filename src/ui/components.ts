// Shared UI components. Every screen renders through these helpers.

export type ButtonVariant = 'primary' | 'plain';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function Tooltip(text: string): string {
  return text ? ` data-tip="${esc(text)}"` : '';
}

export function Notice(text: string): string {
  return text ? `<div class="notice" role="status" aria-live="polite">${esc(text)}</div>` : '';
}

export interface ButtonOpts {
  label: string;
  action: string;
  key?: string;
  variant?: ButtonVariant;
  disabled?: boolean;
  tip?: string;
  cls?: string;
  pressed?: boolean;
}

export function Button(opts: ButtonOpts): string {
  const cls = ['btn', opts.variant === 'primary' ? 'btn-primary' : 'btn-plain', opts.cls ?? '']
    .filter(Boolean)
    .join(' ');
  const disabled = opts.disabled ? ' disabled' : '';
  const tip = Tooltip(opts.tip ?? '');
  const key = opts.key !== undefined ? ` data-key="${esc(opts.key)}"` : '';
  const pressed = opts.pressed !== undefined ? ` aria-pressed="${opts.pressed ? 'true' : 'false'}"` : '';
  return `<button type="button" class="${cls}" data-action="${esc(opts.action)}"${key}${pressed}${tip}${disabled}>${esc(opts.label)}</button>`;
}

export interface RowOpts {
  label: string;
  action?: string;
  key?: string;
  cue?: 'chevron' | 'check' | '+' | 'none';
  selected?: boolean;
  right?: string;
  disabled?: boolean;
  tip?: string;
  primary?: boolean;
  cls?: string;
}

export function FullRow(opts: RowOpts): string {
  const selected = opts.selected === true;
  const cueKind = opts.cue ?? 'chevron';
  let cue = '';
  if (cueKind === 'check') cue = '✓';
  else if (cueKind === 'chevron') cue = '›';
  else if (cueKind === '+') cue = '+';
  const cls = [
    'row',
    'menu-row',
    opts.primary ? 'is-primary' : '',
    selected ? 'is-selected' : '',
    opts.disabled ? 'is-disabled' : '',
    opts.cls ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  const content = `<span class="row-main"><span class="row-label">${esc(opts.label)}</span>${
    opts.right ? `<span class="row-right">${esc(opts.right)}</span>` : ''
  }</span><span class="row-cue" aria-hidden="true">${cue}</span>`;
  if (!opts.action || opts.disabled) {
    return `<div class="${cls}"${Tooltip(opts.tip ?? '')}>${content}</div>`;
  }
  return `<button type="button" class="${cls}" data-action="${esc(opts.action)}"${
    opts.key !== undefined ? ` data-key="${esc(opts.key)}"` : ''
  }${Tooltip(opts.tip ?? '')}>${content}</button>`;
}

export interface MenuItem extends Omit<RowOpts, 'action'> {
  action: string;
}

export function MenuList(items: MenuItem[], cls = ''): string {
  return `<div class="menu-list ${cls}">${items
    .map((it) =>
      FullRow({
        ...it,
        cue: it.cue ?? (it.selected ? 'check' : 'chevron'),
      }),
    )
    .join('')}</div>`;
}

export interface TabItem {
  id: string;
  label: string;
}

export function Tabs(items: TabItem[], selected: string, action: string, cls = ''): string {
  return `<div class="tabs ${cls}" role="tablist">${items
    .map((it) => {
      const isSel = it.id === selected;
      return `<button type="button" role="tab" aria-selected="${isSel ? 'true' : 'false'}" class="tab${
        isSel ? ' is-selected' : ''
      }" data-action="${esc(action)}" data-key="${esc(it.id)}"><span class="tab-cue" aria-hidden="true">${
        isSel ? '✓' : ''
      }</span><span>${esc(it.label)}</span></button>`;
    })
    .join('')}</div>`;
}

export interface StockRow {
  key: string;
  name: string;
  sub?: string;
  count: number;
  inc: boolean;
  dec: boolean;
  tip?: string;
  cue?: string;
}

export interface StockListOpts {
  incAction: string;
  decAction: string;
  decLabel: string;
}

export function StockList(rows: StockRow[], opts: StockListOpts): string {
  return `<div class="stock-list">${rows
    .map((r) => {
      const tip = Tooltip(r.tip ?? '');
      const incDis = r.inc ? '' : ' disabled';
      const decDis = r.dec ? '' : ' disabled';
      const cue = r.cue ?? '+';
      return `<div class="stock-row"><button type="button" class="stock-main" data-action="${esc(
        opts.incAction,
      )}" data-key="${esc(r.key)}"${tip}${incDis}><span class="stock-label"><span class="stock-name">${esc(
        r.name,
      )}</span>${
        r.sub ? `<span class="stock-sub">${esc(r.sub)}</span>` : ''
      }</span><span class="stock-end"><span class="stock-count">${r.count}</span><span class="cue" aria-hidden="true">${esc(
        cue,
      )}</span></span></button><button type="button" class="stepper" data-action="${esc(
        opts.decAction,
      )}" data-key="${esc(r.key)}" aria-label="${esc(opts.decLabel)}"${decDis}>−</button></div>`;
    })
    .join('')}</div>`;
}

export interface OverlayOpts {
  html: string;
  cls?: string;
  label?: string;
}

export function Overlay(opts: OverlayOpts): string {
  return `<div class="overlay ${opts.cls ?? ''}" role="dialog" aria-modal="true"${
    opts.label ? ` aria-label="${esc(opts.label)}"` : ''
  }>${opts.html}</div>`;
}

export interface ToggleOpts {
  label: string;
  action: string;
  key: string;
  on: boolean;
  onLabel: string;
  offLabel: string;
  tip?: string;
  disabled?: boolean;
}

export function Toggle(opts: ToggleOpts): string {
  return `<div class="control-row"><span class="control-label">${esc(opts.label)}</span><button type="button" class="value-toggle${
    opts.on ? ' is-on' : ''
  }" data-action="${esc(opts.action)}" data-key="${esc(opts.key)}" aria-pressed="${
    opts.on ? 'true' : 'false'
  }"${Tooltip(opts.tip ?? '')}${opts.disabled ? ' disabled' : ''}>${esc(opts.on ? opts.onLabel : opts.offLabel)}</button></div>`;
}

export interface SliderOpts {
  id: string;
  label: string;
  action: string;
  key: string;
  min: number;
  max: number;
  step: number;
  value: number;
  display: string;
  tip?: string;
}

export function Slider(opts: SliderOpts): string {
  return `<div class="control-row slider-row"><label class="control-label" for="${esc(opts.id)}">${esc(
    opts.label,
  )}</label><input id="${esc(opts.id)}" class="slider" type="range" min="${opts.min}" max="${opts.max}" step="${
    opts.step
  }" value="${opts.value}" data-action="${esc(opts.action)}" data-key="${esc(opts.key)}"${Tooltip(
    opts.tip ?? '',
  )}><span class="slider-value" data-value-for="${esc(opts.key)}">${esc(opts.display)}</span></div>`;
}
