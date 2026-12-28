import { GameCore } from '../game/core';
import type { ActionError } from '../game/core';
import { createInitialState, stockOf, allShelfStock } from '../game/state';
import {
  CATALOG_TYPES,
  DELIVERY_FEE,
  FERT_KEY,
  GROWABLE_IDS,
  INGREDIENTS,
  INGREDIENT_IDS,
  ITEM_DEFS,
  MAX_CARRIED,
  MAX_LEVEL,
  MAX_PREPARED,
  ONLINE_DEFS,
  PACKS,
  PACK_IDS,
  SHELF_CAPACITY,
  UPGRADES,
  UPGRADE_IDS,
  customersForDay,
  goalForDay,
  packKey,
  rawKey,
  seedKey,
  xpToNextLevel,
} from '../game/config';
import { canUseSave, isSaveSafe, loadState, saveState } from '../game/save';
import type { IngredientId, ItemType, MiniKind, PackId, PrepKind, UpgradeId } from '../game/types';
import { seatList } from '../game/grid';
import { World } from '../world/World';
import type { PaymentView, WorldHit } from '../world/World';
import { GameAudio } from '../world/audio';
import {
  autoOrderScreen,
  completionScreen,
  creditsScreen,
  howToScreen,
  levelUpScreen,
  minigameScreen,
  onlineScreen,
  pauseScreen,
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
} from './screens';
import type {
  OnlineSectionView,
  PlannerDetailView,
  PlannerRowView,
  PlannerView,
  TeaOrderView,
  UpgradeDetailView,
  UpgradeRowView,
  UpgradeSectionView,
} from './screens';
import type { MenuItem, StockRow } from './components';
import { copy, goalLine, money } from './copy';

type ScreenFrom = 'title' | 'pause' | 'planner' | 'play' | 'completion';

type Overlay =
  | { kind: 'title'; confirming: boolean }
  | { kind: 'pause' }
  | { kind: 'howto'; from: 'title' | 'pause'; topic: string }
  | { kind: 'upgrades'; from: ScreenFrom; selected: UpgradeId | null }
  | { kind: 'online'; from: ScreenFrom; pending: Record<string, number> }
  | { kind: 'settings'; from: 'title' | 'pause'; fullscreenMessage: string }
  | { kind: 'credits'; from: 'title' | 'completion' }
  | { kind: 'summary' }
  | { kind: 'levelup'; level: number }
  | { kind: 'completion' }
  | {
      kind: 'planner';
      tab: 'catalog' | 'move' | 'sell';
      room: 'shop' | 'backroom';
      selectedType: ItemType | null;
      selectedUid: string | null;
      ghostRot: number;
      sellError: string | null;
    }
  | { kind: 'stockroom'; pending: Partial<Record<IngredientId, number>> }
  | { kind: 'shelf'; shelfUid: string; targets: Partial<Record<PackId, number>> }
  | {
      kind: 'autoorder';
      targets: Record<string, number>;
      reserve: number;
      gardenCrop: IngredientId | null;
    }
  | { kind: 'teabar'; barUid: string; orderId: number | null }
  | { kind: 'seed'; plotUid: string }
  | { kind: 'prepChooser'; prepKind: PrepKind; matches: IngredientId[]; stationUid: string }
  | { kind: 'minigame'; game: MiniKind; ingredient?: IngredientId; barUid?: string };

type PlannerOverlay = Extract<Overlay, { kind: 'planner' }>;

interface Interaction {
  prompt: string;
  blocker: boolean;
  run?: () => void;
}

interface PlannerInfo {
  hint: string;
  hintWarning: boolean;
  valid: boolean;
  seats: string | null;
}

function isQuickOverlay(ov: Overlay | null): boolean {
  if (!ov) return false;
  return (
    ov.kind === 'teabar' ||
    ov.kind === 'minigame' ||
    ov.kind === 'seed' ||
    ov.kind === 'prepChooser'
  );
}

function isSeating(type: ItemType): boolean {
  return ITEM_DEFS[type]?.category === 'seating';
}

function prepKindForStation(type: ItemType): PrepKind | null {
  if (type === 'chopping') return 'chop';
  if (type === 'grinder') return 'grind';
  if (type === 'press') return 'press';
  return null;
}

export class App {
  private core: GameCore;
  private world: World;
  private audio = new GameAudio();
  private canvas: HTMLCanvasElement;
  private hudEl: HTMLElement;
  private overlayRoot: HTMLElement;

  private overlay: Overlay | null = null;
  private lastPlanner: PlannerOverlay | null = null;
  private pendingLevelUps: number[] = [];
  private localNotice: { text: string; until: number } | null = null;
  private payUi: PaymentView | null = null;
  private payTimer: number | null = null;
  private refillActive = false;
  private refillAccum = 0;

  private storageBlocked = false;
  private savingNoticeUntil = 0;

  private simAcc = 0;
  private lastFrame = 0;
  private raf = 0;
  private hudSig = '';
  private hudPromptText = '';

  private hoverCell: { x: number; z: number } | null = null;
  private hoverItemUid: string | null = null;
  private plannerGhostValid = true;
  private plannerHintSeen = false;
  private ignoreEscapeUntil = 0;

  constructor() {
    this.canvas = document.getElementById('game') as HTMLCanvasElement;
    this.overlayRoot = document.getElementById('overlay') as HTMLElement;
    this.hudEl = document.getElementById('hud') as HTMLElement;
    this.storageBlocked = !this.probeStorage();
    const initial = loadState();
    this.core = new GameCore(initial ?? createInitialState());
    this.world = new World(this.canvas, this.core, {
      onInteract: () => this.worldAction(),
      onPlannerClick: (cell, itemUid, right) => this.plannerClick(cell, itemUid, right),
      onPlannerHover: (cell, itemUid) => this.plannerHover(cell, itemUid),
      onPlannerCancel: () => this.plannerCancel(),
      onLockLost: () => this.onLockLost(),
    });
    this.audio.setVolumes(this.core.state.settings.music, this.core.state.settings.sfx);
    this.bindGlobalEvents();
    this.setOverlay({ kind: 'title', confirming: false });
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  // ------------------------------------------------------------------
  // Boot and event wiring
  // ------------------------------------------------------------------

  private bindGlobalEvents(): void {
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.onKeyUp(e));
    window.addEventListener(
      'pointerdown',
      () => {
        this.unlockAudio();
      },
      { capture: true, passive: true },
    );
    window.addEventListener('resize', () => this.world.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.simAcc = 0;
    });
    document.addEventListener('fullscreenchange', () => {
      if (this.overlay?.kind === 'settings') this.renderOverlay();
    });
    window.addEventListener('pointerdown', (e) => {
      // pointer lock loss callback is handled by World; nothing else here
      void e;
    });
  }

  private unlockAudio(): void {
    if (!this.audio) return;
    this.audio.unlock();
    this.audio.setVolumes(this.core.state.settings.music, this.core.state.settings.sfx);
    this.audio.startMusic();
  }

  private probeStorage(): boolean {
    if (!canUseSave()) return false;
    try {
      const k = 'tea-shop-simulator-probe';
      window.localStorage.setItem(k, '1');
      window.localStorage.removeItem(k);
      return true;
    } catch {
      return false;
    }
  }

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, Math.max(0, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    if (!document.hidden) {
      if (this.shouldTick()) {
        this.simAcc += dt;
        let steps = 0;
        while (this.simAcc >= 0.1 && steps < 8) {
          this.core.tick(0.1);
          this.simAcc -= 0.1;
          steps += 1;
        }
        if (steps > 0) this.drainEvents();
        if (this.simAcc > 0.6) this.simAcc = 0;
      } else {
        this.simAcc = 0;
      }
    }
    this.updateRefill(dt);
    this.reconcilePayment();
    this.handleAutoTransitions();
    this.world.frame(dt);
    this.updateHud();
  };

  private shouldTick(): boolean {
    const phase = this.core.state.phase;
    if (phase !== 'open' && phase !== 'closing') return false;
    return this.overlay === null || isQuickOverlay(this.overlay);
  }

  // ------------------------------------------------------------------
  // Saving
  // ------------------------------------------------------------------

  private saveIfPossible(): void {
    if (!isSaveSafe(this.core.state)) return;
    const ok = saveState(this.core.state);
    if (!ok && !this.storageBlocked) {
      this.storageBlocked = true;
      this.savingNoticeUntil = performance.now() + 10000;
    }
  }

  private saveSettings(): void {
    if (!this.titleHasSave()) return;
    if (isSaveSafe(this.core.state)) {
      this.saveIfPossible();
      return;
    }
    const saved = loadState();
    if (!saved) return;
    saved.settings = { ...this.core.state.settings };
    if (!saveState(saved)) {
      this.storageBlocked = true;
    }
  }

  private titleHasSave(): boolean {
    return loadState() !== null;
  }

  // ------------------------------------------------------------------
  // Core events and transitions
  // ------------------------------------------------------------------

  private drainEvents(): void {
    const events = this.core.takeEvents();
    let ordersChanged = false;
    for (const ev of events) {
      switch (ev.type) {
        case 'levelUp': {
          const oldLevel = typeof ev.oldLevel === 'number' ? ev.oldLevel : this.core.level - 1;
          const newLevel = typeof ev.level === 'number' ? ev.level : this.core.level;
          for (let lv = oldLevel + 1; lv <= newLevel; lv++) {
            if (!this.pendingLevelUps.includes(lv)) this.pendingLevelUps.push(lv);
          }
          this.audio.play('level');
          break;
        }
        case 'brewAborted': {
          if (this.overlay?.kind === 'minigame' && this.overlay.game === 'brew') {
            this.world.cancelMini();
            this.setOverlay(null);
            this.afterOverlayClosed();
          }
          break;
        }
        case 'orderFailed':
        case 'orderCreated':
        case 'wrongTea':
          ordersChanged = true;
          this.audio.play('bad');
          break;
        case 'served':
          this.audio.play('good');
          ordersChanged = true;
          break;
        case 'paid':
          this.audio.play('bell');
          break;
        case 'boxArrived':
          this.audio.play('door');
          break;
        case 'watered':
        case 'canRefilled':
          if (!ev.byBot) this.audio.play('water');
          break;
        case 'harvested':
          if (!ev.byBot) this.audio.play('harvest');
          ordersChanged = false;
          break;
        case 'fertilized':
        case 'planted':
          if (!ev.byBot) this.audio.play('click');
          break;
        case 'cupReady':
          if (!ev.auto) this.audio.play('pour');
          break;
        case 'autoOrder':
          this.audio.play('alert');
          break;
        default:
          break;
      }
    }
    if (ordersChanged && this.overlay?.kind === 'teabar') {
      this.refreshTeabar();
    }
  }

  private afterAction(): void {
    this.world.invalidateAim();
    this.drainEvents();
    this.saveIfPossible();
    this.updateHud();
  }

  private handleAutoTransitions(): void {
    if (this.overlay) return;
    // The day ends only when the player sleeps in the car on the street.
    if (this.pendingLevelUps.length > 0 || this.canShowCompletion()) {
      this.checkCompletionAndLevels();
    }
  }

  private canShowCompletion(): boolean {
    return this.core.automationStatus().complete && !this.core.state.flags.completedSeen;
  }

  private checkCompletionAndLevels(): boolean {
    if (this.overlay) return false;
    if (this.canShowCompletion()) {
      this.setOverlay({ kind: 'completion' });
      return true;
    }
    if (this.pendingLevelUps.length > 0) {
      const level = this.pendingLevelUps.shift()!;
      this.audio.play('level');
      this.setOverlay({ kind: 'levelup', level });
      return true;
    }
    return false;
  }

  private afterOverlayClosed(): void {
    if (this.overlay) return;
    this.checkCompletionAndLevels();
  }

  private openSummaryOverlay(): void {
    const res = this.core.openSummary();
    if (!res.ok) return;
    this.drainEvents();
    this.saveIfPossible();
    this.setOverlay({ kind: 'summary' });
  }

  private closeToPlay(click: boolean): void {
    this.setOverlay(null);
    this.afterOverlayClosed();
    if (!this.overlay && click) this.world.requestLock();
  }

  private closeToPlayNoLock(): void {
    this.setOverlay(null);
    this.afterOverlayClosed();
  }

  // ------------------------------------------------------------------
  // Overlay management
  // ------------------------------------------------------------------

  private setOverlay(next: Overlay | null): void {
    const prev = this.overlay;
    if (prev && prev.kind === 'minigame' && (!next || next.kind !== 'minigame')) {
      this.world.cancelMini();
    }
    this.overlay = next;
    if (!next && this.core.canOpenSummary()) {
      // setOverlay(null) callers usually call afterOverlayClosed next; keep mode play.
    }
    if (!next) {
      this.world.setMode('play');
      this.world.setInputEnabled(true);
    } else if (next.kind === 'title') {
      this.world.setMode('title');
      this.world.setInputEnabled(false);
    } else if (next.kind === 'planner') {
      this.world.setMode('planner');
      this.world.setInputEnabled(true);
    } else if (next.kind === 'minigame') {
      // World already framed the station with a focus camera; avoid a forced sync
      // that would rebuild item visuals and orphan the animated station parts.
      this.world.setInputEnabled(true);
    } else {
      this.world.setMode('play');
      this.world.setInputEnabled(false);
    }
    if (!next) {
      this.hoverCell = null;
      this.hoverItemUid = null;
    }
    this.renderOverlay();
    this.updateHud();
  }

  private renderOverlay(): void {
    const ov = this.overlay;
    if (!ov) {
      this.overlayRoot.innerHTML = '';
      this.overlayRoot.onclick = null;
      return;
    }
    let html = '';
    switch (ov.kind) {
      case 'title':
        html = titleScreen({ hasSave: this.titleHasSave(), confirming: ov.confirming });
        break;
      case 'pause':
        html = pauseScreen();
        break;
      case 'howto':
        html = howToScreen(ov.topic, ov.from === 'pause', this.core.level);
        break;
      case 'upgrades':
        html = upgradesScreen(this.upgradesView(ov));
        break;
      case 'online':
        html = onlineScreen(this.onlineView(ov));
        break;
      case 'settings':
        html = settingsScreen({
          sensitivity: this.core.state.settings.sensitivity,
          music: this.core.state.settings.music,
          sfx: this.core.state.settings.sfx,
          fullscreen: !!document.fullscreenElement,
          reduceMotion: this.core.state.settings.reduceMotion,
          hints: this.core.state.settings.hints,
          showBack: ov.from === 'pause',
          fullscreenMessage: ov.fullscreenMessage,
        });
        break;
      case 'credits':
        html = creditsScreen(ov.from === 'completion');
        break;
      case 'summary': {
        const s = this.core.state.lastSummary;
        if (s) html = summaryScreen(s);
        break;
      }
      case 'levelup':
        html = levelUpScreen(ov.level);
        break;
      case 'completion':
        html = completionScreen();
        break;
      case 'planner':
        html = plannerScreen(this.plannerView(ov));
        break;
      case 'stockroom':
        html = stockroomScreen(this.stockroomView(ov));
        break;
      case 'shelf':
        html = shelfScreen(this.shelfView(ov));
        break;
      case 'autoorder':
        html = autoOrderScreen(this.autoOrderView(ov));
        break;
      case 'teabar':
        html = teaBarScreen(this.teabarView(ov));
        break;
      case 'seed':
        html = seedScreen({
          rows: this.seedRows(),
          closeLabel: copy.seed.close,
        });
        break;
      case 'prepChooser':
        html = prepChooserScreen(
          ov.prepKind,
          ov.matches.map((ingredient) => ({
            ingredient,
            carried: this.core.runtime.carried[ingredient] ?? 0,
          })),
        );
        break;
      case 'minigame': {
        const name = ov.game === 'brew' ? '' : copy.ingredientNames[ov.ingredient ?? 'green'];
        html = minigameScreen(ov.game, name);
        break;
      }
    }
    this.overlayRoot.innerHTML = html;
    this.overlayRoot.onclick = (e) => this.onOverlayClick(e);
    if (ov.kind === 'settings') this.bindSettingsInputs();
    if (ov.kind === 'planner') this.syncPlannerWorld();
  }

  private onOverlayClick(e: MouseEvent): void {
    const target = e.target as HTMLElement | null;
    const el = target?.closest('[data-action]') as HTMLElement | null;
    if (!el) return;
    if ((el as HTMLButtonElement).disabled) return;
    const action = el.dataset.action ?? '';
    const key = el.dataset.key;
    this.handleAction(action, key);
  }

  private bindSettingsInputs(): void {
    const sliders = this.overlayRoot.querySelectorAll<HTMLInputElement>('input[data-action="settings-range"]');
    sliders.forEach((input) => {
      input.addEventListener('input', () => {
        const key = input.dataset.key;
        if (!key) return;
        const val = Number(input.value);
        const settings = this.core.state.settings;
        if (key === 'sensitivity') settings.sensitivity = val / 100;
        else if (key === 'music') settings.music = val / 100;
        else if (key === 'sfx') settings.sfx = val / 100;
        const display = this.overlayRoot.querySelector<HTMLElement>(`[data-value-for="${key}"]`);
        if (display) display.textContent = `${Math.round(val)}%`;
        this.audio.setVolumes(settings.music, settings.sfx);
        this.saveSettings();
      });
    });
  }

  // ------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------

  private handleAction(action: string, key: string | undefined): void {
    const ov = this.overlay;
    if (!ov) return;
    this.audio.play('click');
    switch (action) {
      case 'continue':
        this.startContinue();
        return;
      case 'new-shop':
        if (ov.kind === 'title') {
          if (ov.confirming) return;
          if (this.titleHasSave()) {
            ov.confirming = true;
            this.renderOverlay();
          } else {
            this.startNewShop();
          }
        }
        return;
      case 'new-confirm':
        this.startNewShop();
        return;
      case 'new-keep':
        if (ov.kind === 'title') {
          ov.confirming = false;
          this.renderOverlay();
        }
        return;
      case 'open-howto':
        if (ov.kind === 'title' || ov.kind === 'pause') {
          this.setOverlay({ kind: 'howto', from: ov.kind === 'pause' ? 'pause' : 'title', topic: 'controls' });
        }
        return;
      case 'howto-topic':
        if (ov.kind === 'howto' && key) {
          ov.topic = key;
          this.renderOverlay();
        }
        return;
      case 'open-upgrades':
        this.openUpgrades(ov.kind === 'pause' ? 'pause' : ov.kind === 'planner' ? 'planner' : 'play');
        return;
      case 'open-online':
        this.openOnline(ov.kind === 'pause' ? 'pause' : ov.kind === 'planner' ? 'planner' : 'play');
        return;
      case 'open-settings':
        if (ov.kind === 'title' || ov.kind === 'pause') {
          this.setOverlay({ kind: 'settings', from: ov.kind === 'pause' ? 'pause' : 'title', fullscreenMessage: '' });
        }
        return;
      case 'open-credits':
        if (ov.kind === 'title') this.setOverlay({ kind: 'credits', from: 'title' });
        return;
      case 'resume':
        if (ov.kind === 'pause') this.closeToPlay(true);
        return;
      case 'quit-title':
        if (ov.kind === 'pause') this.quitToTitle();
        return;
      case 'back-origin':
        this.goOrigin(this.overlayFrom(ov), true);
        return;
      case 'close-origin':
        this.goOrigin(this.overlayFrom(ov), true);
        return;
      case 'done-origin': {
        const from = this.overlayFrom(ov);
        if (from === 'title') this.setOverlay({ kind: 'title', confirming: false });
        else if (from === 'planner') this.reopenPlanner();
        else this.closeToPlay(true);
        return;
      }
      case 'credits-back-completion':
        if (ov.kind === 'credits' && ov.from === 'completion') this.setOverlay({ kind: 'completion' });
        return;
      case 'summary-next':
        if (ov.kind === 'summary') this.startNextDay();
        return;
      case 'level-continue':
        if (ov.kind === 'levelup') this.closeToPlay(true);
        return;
      case 'completion-continue':
        if (ov.kind === 'completion') {
          this.core.state.flags.completedSeen = true;
          this.saveIfPossible();
          this.closeToPlay(true);
        }
        return;
      case 'completion-credits':
        if (ov.kind === 'completion') this.setOverlay({ kind: 'credits', from: 'completion' });
        return;
      case 'close':
        this.onCloseButton(ov);
        return;
      case 'mg-cancel':
        if (ov.kind === 'minigame') this.cancelMini(true);
        return;
      default:
        break;
    }
    if (ov.kind === 'stockroom') this.handleStockroomAction(action, key, ov);
    else if (ov.kind === 'shelf') this.handleShelfAction(action, key, ov);
    else if (ov.kind === 'online') this.handleOnlineAction(action, key, ov);
    else if (ov.kind === 'autoorder') this.handleAutoOrderAction(action, key, ov);
    else if (ov.kind === 'upgrades') this.handleUpgradesAction(action, key, ov);
    else if (ov.kind === 'settings') this.handleSettingsAction(action, key, ov);
    else if (ov.kind === 'teabar') this.handleTeabarAction(action, key, ov);
    else if (ov.kind === 'seed') this.handleSeedAction(action, key, ov);
    else if (ov.kind === 'prepChooser') this.handlePrepChooserAction(action, key, ov);
    else if (ov.kind === 'planner') this.handlePlannerAction(action, key, ov);
  }

  private overlayFrom(ov: Overlay): ScreenFrom {
    if ('from' in ov) return ov.from;
    if (ov.kind === 'title') return 'title';
    if (ov.kind === 'pause') return 'pause';
    return 'play';
  }

  private onCloseButton(ov: Overlay): void {
    if (ov.kind === 'online' || ov.kind === 'upgrades') {
      this.goOrigin(ov.from, true);
      return;
    }
    if (ov.kind === 'stockroom' || ov.kind === 'shelf' || ov.kind === 'autoorder' || ov.kind === 'teabar' || ov.kind === 'seed' || ov.kind === 'prepChooser') {
      this.closeToPlay(true);
    }
  }

  private goOrigin(from: ScreenFrom, click: boolean): void {
    if (from === 'title') {
      this.setOverlay({ kind: 'title', confirming: false });
    } else if (from === 'pause') {
      this.setOverlay({ kind: 'pause' });
    } else if (from === 'planner') {
      this.reopenPlanner();
    } else if (from === 'completion') {
      this.setOverlay({ kind: 'completion' });
    } else {
      this.closeToPlay(click);
    }
  }

  private openUpgrades(from: ScreenFrom): void {
    const visible = this.visibleUpgradeIds();
    let selected: UpgradeId | null = null;
    for (const id of visible) {
      const def = UPGRADES[id];
      if (this.core.upgradeBlock(id) === null && this.core.state.money >= def.cost) {
        selected = id;
        break;
      }
    }
    if (!selected) selected = visible[0] ?? UPGRADE_IDS[0];
    this.setOverlay({ kind: 'upgrades', from, selected });
  }

  private openOnline(from: ScreenFrom): void {
    this.setOverlay({ kind: 'online', from, pending: {} });
  }

  private openPlanner(): void {
    const ov: PlannerOverlay = {
      kind: 'planner',
      tab: 'catalog',
      room: 'shop',
      selectedType: null,
      selectedUid: null,
      ghostRot: 0,
      sellError: null,
    };
    this.lastPlanner = ov;
    this.hoverCell = null;
    this.hoverItemUid = null;
    this.plannerGhostValid = true;
    this.plannerHintSeen = true;
    this.setOverlay(ov);
  }

  private reopenPlanner(): void {
    const saved = this.lastPlanner ?? {
      kind: 'planner' as const,
      tab: 'catalog' as const,
      room: 'shop' as const,
      selectedType: null,
      selectedUid: null,
      ghostRot: 0,
      sellError: null,
    };
    this.setOverlay(saved);
  }

  private startNewShop(): void {
    const seed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) | 0;
    this.core = new GameCore(createInitialState(seed));
    this.world.setCore(this.core);
    this.pendingLevelUps = [];
    this.localNotice = null;
    this.lastPlanner = null;
    this.hoverCell = null;
    this.hoverItemUid = null;
    this.plannerHintSeen = false;
    this.storageBlocked = !this.probeStorage();
    this.audio.setVolumes(this.core.state.settings.music, this.core.state.settings.sfx);
    this.saveIfPossible();
    if (this.storageBlocked) this.savingNoticeUntil = performance.now() + 10000;
    this.setOverlay(null);
    this.world.requestLock();
  }

  private startContinue(): void {
    const loaded = loadState();
    if (!loaded) {
      this.setOverlay({ kind: 'title', confirming: false });
      return;
    }
    this.core = new GameCore(loaded);
    this.world.setCore(this.core);
    this.pendingLevelUps = [];
    this.localNotice = null;
    this.lastPlanner = null;
    this.hoverCell = null;
    this.hoverItemUid = null;
    this.plannerHintSeen = false;
    this.audio.setVolumes(this.core.state.settings.music, this.core.state.settings.sfx);
    this.storageBlocked = !this.probeStorage();
    if (this.storageBlocked) this.savingNoticeUntil = performance.now() + 10000;
    if (this.core.state.phase === 'summary' && !this.core.state.lastSummary) {
      this.core.startNextDay();
      this.saveIfPossible();
    }
    if (this.core.state.phase === 'summary' && this.core.state.lastSummary) {
      this.setOverlay({ kind: 'summary' });
    } else {
      this.setOverlay(null);
      this.world.requestLock();
      this.afterOverlayClosed();
    }
  }

  private quitToTitle(): void {
    this.clearPaymentUi();
    if (isSaveSafe(this.core.state)) this.saveIfPossible();
    const saved = loadState();
    if (saved) {
      this.core = new GameCore(saved);
      this.world.setCore(this.core);
    }
    this.pendingLevelUps = [];
    this.localNotice = null;
    this.lastPlanner = null;
    this.hoverCell = null;
    this.hoverItemUid = null;
    this.setOverlay({ kind: 'title', confirming: false });
  }

  private startNextDay(): void {
    const res = this.core.startNextDay();
    if (!res.ok) return;
    this.drainEvents();
    this.saveIfPossible();
    this.closeToPlay(true);
  }

  // ------------------------------------------------------------------
  // HUD and interaction prompts
  // ------------------------------------------------------------------

  private noticeText(key: string, orderId?: number): string | null {
    switch (key) {
      case 'orderLow':
        return orderId !== undefined ? copy.notices.orderLow(orderId) : null;
      case 'delivery':
        return copy.notices.delivery;
      case 'prepNeedsBar':
        return copy.notices.prepNeedsBar;
      case 'prepNeedsStock':
        return copy.notices.prepNeedsStock;
      case 'autoReserve':
        return copy.notices.autoReserve;
      case 'gardenNeedsSupplies':
        return copy.notices.gardenNeedsSupplies;
      default:
        return null;
    }
  }

  private tutorialBanner(): string | null {
    const st = this.core.state;
    const rt = this.core.runtime;
    if (!st.settings.hints) return null;
    if (st.day === 1 && !st.flags.tutorialDone) {
      if (st.phase === 'morning') return copy.tutorial.openShop;
      if (st.phase === 'open') {
        if (rt.payment) return copy.tutorial.pay;
        const front = st.items.some((it) => it.type === 'cashier' && this.core.frontWaiting(it.uid));
        const orders = rt.orders;
        if (orders.length === 0) return front ? copy.tutorial.takeOrder : null;
        const waiting = orders
          .filter((o) => o.state === 'waiting' && !o.fromAuto)
          .sort((a, b) => a.id - b.id);
        if (waiting.length === 0) {
          if (rt.servedTea > 0 && !front) return copy.tutorial.closeShop;
          return null;
        }
        const order = waiting[0];
        const cust = rt.customers.find((c) => c.uid === order.customerUid);
        if (rt.heldCups.some((c) => c.orderId === order.id)) {
          return cust && this.core.canServe(cust.uid) ? copy.tutorial.serve : null;
        }
        if (rt.pickupRack.some((c) => c.orderId === order.id)) return copy.tutorial.takeCup;
        if (rt.brewing && rt.brewing.orderId === order.id) return null;
        if (rt.activePrep) return null;
        if (rt.bowl.length > 0 || rt.prepared.length > 0) return copy.tutorial.mixBrew;
        if (this.core.carriedTotal() > 0) return copy.tutorial.prepare;
        return copy.tutorial.takeIngredients;
      }
      return null;
    }
    if (st.day === 2 && st.phase === 'morning' && !this.plannerHintSeen) return copy.tutorial.planner;
    if (st.phase === 'closing' && this.core.canOpenSummary()) return copy.tutorial.sleepInCar;
    return null;
  }

  private updateHud(): void {
    const now = performance.now();
    if (this.overlay) {
      this.hudEl.classList.add('is-hidden');
      this.hudEl.classList.remove('is-focus');
      this.hudSig = '';
      this.hudPromptText = '';
      return;
    }
    this.hudEl.classList.remove('is-hidden');
    const focus = this.world.isFocusActive();
    this.hudEl.classList.toggle('is-focus', focus);
    const st = this.core.state;
    const rt = this.core.runtime;
    if (this.localNotice && this.localNotice.until <= now) this.localNotice = null;

    const moneyLine =
      st.phase === 'open'
        ? `${money(st.money)} · ${copy.hud.open} · ${this.clock(rt.timeLeft)}`
        : money(st.money);

    let goal = '';
    if (st.phase === 'morning') {
      const expected = customersForDay(st.day, st.upgrades.windowSign);
      const g = goalForDay(expected);
      goal = goalLine(g.tea, g.retail);
    } else if (st.phase === 'open' || st.phase === 'closing') {
      const met = rt.servedTea >= rt.goalTea && rt.servedRetail >= rt.goalRetail;
      if (!met) goal = goalLine(rt.goalTea, rt.goalRetail);
    }

    const held = rt.heldCups.length > 0 ? copy.hud.held(rt.heldCups.map((c) => c.orderId)) : '';

    const hit = this.world.getCenterHit();
    const interaction = hit ? this.resolveInteraction(hit) : null;
    const prompt = interaction?.prompt ?? '';
    const shownPrompt = focus && prompt ? copy.hud.click(prompt.replace(/^E: /, '')) : prompt;
    this.hudPromptText = shownPrompt;

    let notice = '';
    let tutorialStyle = false;
    if (this.localNotice) {
      notice = this.localNotice.text;
    } else {
      const coreNotice = this.core.getNotice();
      const txt = coreNotice ? this.noticeText(coreNotice.key, coreNotice.orderId) : null;
      if (txt) notice = txt;
      else if (this.storageBlocked && now < this.savingNoticeUntil) notice = copy.notices.savingUnavailable;
      else if (!focus) {
        const tut = this.tutorialBanner();
        if (tut) {
          notice = tut;
          tutorialStyle = true;
        }
      }
    }

    const sig = [moneyLine, goal, notice, tutorialStyle ? '1' : '0', shownPrompt, interaction?.blocker ? '1' : '0', held, focus ? '1' : '0'].join('|');
    if (sig !== this.hudSig) {
      this.hudSig = sig;
      this.hudEl.innerHTML = `<div class="hud-money"><span class="hud-coin" aria-hidden="true"></span><span>${moneyLine}</span></div>${
        goal ? `<div class="hud-goal">${goal}</div>` : ''
      }${notice ? `<div class="hud-notice${tutorialStyle ? ' is-tutorial' : ''}">${notice}</div>` : ''}
        <div class="hud-crosshair"></div>
        ${shownPrompt ? `<div class="hud-prompt${focus ? ' is-focus' : ''}${interaction?.blocker ? ' is-blocked' : ''}">${shownPrompt}</div>` : ''}
        ${focus ? `<div class="hud-focus-tip">${copy.payment.checkoutHint}</div>` : ''}
        ${held ? `<div class="hud-held">${held}</div>` : ''}`;
    }
    if (focus) {
      const promptEl = this.hudEl.querySelector<HTMLElement>('.hud-prompt.is-focus');
      const ptr = this.world.getFocusPointer();
      if (promptEl && ptr) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        promptEl.style.left = `${Math.max(120, Math.min(vw - 140, ptr.x + 24))}px`;
        promptEl.style.top = `${Math.max(60, Math.min(vh - 70, ptr.y - 4))}px`;
      }
    }
  }

  private updateRefill(dt: number): void {
    if (!this.refillActive) return;
    if (this.overlay) {
      this.refillActive = false;
      this.refillAccum = 0;
      return;
    }
    const hit = this.world.getCenterHit();
    if (
      !hit ||
      hit.type !== 'tap' ||
      !this.core.state.upgrades.wateringCan ||
      this.core.state.canCharges >= 6
    ) {
      this.refillActive = false;
      this.refillAccum = 0;
      return;
    }
    this.refillAccum += dt;
    let changed = false;
    while (this.refillAccum >= 0.25 && this.core.state.canCharges < 6) {
      this.refillAccum -= 0.25;
      if (this.core.refillCharge()) {
        changed = true;
        this.audio.play('water');
      }
    }
    if (changed) this.afterAction();
  }

  private clock(seconds: number): string {
    const s = Math.max(0, Math.ceil(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  private enabled(label: string, run: () => void): Interaction {
    return { prompt: copy.hud.key(label), blocker: false, run };
  }

  private blocked(label: string): Interaction {
    return { prompt: label, blocker: true };
  }

  private resolveInteraction(hit: WorldHit): Interaction | null {
    const st = this.core.state;
    const rt = this.core.runtime;
    if (st.phase !== 'morning' && st.phase !== 'open' && st.phase !== 'closing') return null;

    if (hit.type === 'car') {
      if (st.phase !== 'closing') return null;
      if (!this.core.canOpenSummary()) return this.blocked(copy.prompts.customersInside);
      return this.enabled(copy.prompts.sleepInCar, () => this.openSummaryOverlay());
    }

    const p = rt.payment;
    if (p) {
      const ui = this.payUi && this.payUi.paymentId === p.id ? this.payUi : null;
      const allScanned = p.scanned.length >= p.unitCount;
      if (hit.type === 'pay-item') {
        if (p.scanned.includes(hit.unit)) return null;
        return this.enabled(copy.prompts.scanItem, () => {
          const res = this.core.scanPaymentItem(hit.unit);
          if (res.ok) {
            this.audio.play('click');
            this.afterAction();
          }
        });
      }
      if (hit.type === 'pay-card') {
        if (p.method !== 'card' || !allScanned || !ui || ui.cardTapped) return null;
        return this.enabled(copy.prompts.tapCard, () => this.tapPaymentCard());
      }
      if (hit.type === 'pay-cash') {
        if (p.method !== 'cash' || !allScanned || !ui || ui.cashTaken) return null;
        return this.enabled(copy.prompts.takeCash(copy.payment.key(p.bill)), () => this.takePaymentCash());
      }
      if (hit.type === 'pay-change') {
        if (p.method !== 'cash' || !ui || !ui.cashTaken) return null;
        return this.enabled(copy.prompts.takeChange(copy.payment.key(hit.value)), () => this.takePaymentChange(hit.value));
      }
      if (hit.type === 'pay-clear-change') {
        if (!ui || ui.tray.length === 0) return null;
        return this.enabled(copy.prompts.takeBackChange, () => this.takeBackChange());
      }
    }

    if (hit.type === 'sign') {
      if (st.phase === 'morning') {
        return this.enabled(copy.prompts.openShop, () => {
          const res = this.core.openShop();
          if (res.ok) this.audio.play('door');
          this.afterAction();
        });
      }
      if (st.phase === 'open') {
        return this.enabled(copy.prompts.closeShop, () => {
          const res = this.core.closeShop();
          if (res.ok) this.audio.play('door');
          this.afterAction();
        });
      }
      return null;
    }

    if (hit.type === 'box') {
      return this.enabled(copy.prompts.openBox, () => {
        const res = this.core.unpackBox(hit.boxId);
        if (res.ok) this.audio.play('click');
        this.afterAction();
      });
    }

    if (hit.type === 'cup') {
      if (rt.heldCups.length >= this.core.handSlots) return this.blocked(copy.prompts.handsFull);
      return this.enabled(copy.prompts.takeTea, () => {
        const res = this.core.takeFromPickup();
        if (res.ok) this.audio.play('click');
        this.afterAction();
      });
    }

    if (hit.type === 'tap') {
      if (
        st.upgrades.backroomDeed &&
        st.upgrades.wateringCan &&
        st.canCharges < 6
      ) {
        return this.enabled(copy.prompts.refillCan, () => {
          this.refillActive = true;
        });
      }
      return null;
    }

    if (hit.type === 'customer') {
      const c = rt.customers.find((x) => x.uid === hit.uid);
      if (!c) return null;
      if (this.core.canServe(c.uid)) {
        return this.enabled(copy.prompts.serveTea, () => {
          const res = this.core.serveHeldCup(c.uid);
          if (res.ok) this.audio.play(res.correct ? 'good' : 'bad');
          this.afterAction();
        });
      }
      return null;
    }

    if (hit.type === 'item') {
      const it = this.core.itemByUid(hit.uid);
      if (!it) return null;
      if (it.type === 'cashier') {
        if (it.modules.autoCashier) return null;
        const front = this.core.frontWaiting(it.uid);
        if (!front) return null;
        const label = front.kind === 'tea' ? copy.prompts.takeOrder : copy.prompts.checkout;
        return this.enabled(label, () => this.openPaymentFor(it.uid));
      }
      if (it.type === 'teabar') {
        if (this.core.barOrders().length === 0) return null;
        return this.enabled(copy.prompts.mixTea, () => this.openTeaPanel(it.uid));
      }
      const kind = prepKindForStation(it.type);
      if (kind) {
        if (rt.activePrep) return null;
        if (rt.prepared.length >= MAX_PREPARED) return this.blocked(copy.prompts.prepFull);
        const matches = INGREDIENT_IDS.filter(
          (id) =>
            INGREDIENTS[id].prep === kind &&
            INGREDIENTS[id].unlock <= this.core.level &&
            (rt.carried[id] ?? 0) > 0,
        );
        if (matches.length === 0) return this.blocked(copy.prompts.noIngredients);
        return this.enabled(copy.prepVerbs[kind], () => this.beginPrep(kind, matches, it.uid));
      }
      if (it.type === 'storage') {
        return this.enabled(copy.prompts.openStockroom, () => {
          this.setOverlay({ kind: 'stockroom', pending: {} });
        });
      }
      if (it.type === 'shelf') {
        const unlocked = PACK_IDS.filter((p) => PACKS[p].unlock <= this.core.level);
        const any = unlocked.some(
          (p) => stockOf(st, packKey(p)) > 0 || (it.shelf[p] ?? 0) > 0,
        );
        if (!any) return null;
        return this.enabled(copy.prompts.openShelf, () => this.openShelf(it.uid));
      }
      if (it.type === 'growplot') {
        const act = this.core.plotAction(it.uid);
        if (act === 'plant') {
          return this.enabled(copy.prompts.pickSeed, () => this.setOverlay({ kind: 'seed', plotUid: it.uid }));
        }
        if (act === 'harvest') {
          return this.enabled(copy.prompts.harvest, () => {
            const res = this.core.harvestPlot(it.uid);
            if (res.ok) this.audio.play('harvest');
            this.afterAction();
          });
        }
        if (act === 'water') {
          return this.enabled(copy.prompts.water(st.canCharges, 6), () => {
            const res = this.core.waterPlot(it.uid);
            if (res.ok) this.audio.play('water');
            this.afterAction();
          });
        }
        if (act === 'fertilize') {
          return this.enabled(copy.prompts.fertilize(stockOf(st, FERT_KEY)), () => {
            const res = this.core.fertilizePlot(it.uid);
            if (res.ok) this.audio.play('click');
            this.afterAction();
          });
        }
        if (act === 'can_empty') return this.blocked(copy.prompts.canEmpty);
        if (act === 'need_can') return this.blocked(copy.prompts.needCan);
        return null;
      }
      if (it.type === 'autoorder') {
        return this.enabled(copy.prompts.autoOrder, () => this.openAutoOrder());
      }
      return null;
    }
    return null;
  }

  private worldAction(): void {
    if (this.overlay || !this.core) return;
    const hit = this.world.getCenterHit();
    if (!hit) return;
    if (hit.type === 'customer') {
      const c = this.core.runtime.customers.find((x) => x.uid === hit.uid);
      if (c && c.state === 'seated' && !this.core.canServe(c.uid) && this.core.runtime.heldCups.length > 0) {
        const orderId = this.core.runtime.heldCups[0].orderId;
        this.flashNotice(copy.prompts.wrongOrder(orderId));
        return;
      }
    }
    const action = this.resolveInteraction(hit);
    if (action && !action.blocker && action.run) action.run();
  }

  private flashNotice(text: string, ms = 2400): void {
    this.localNotice = { text, until: performance.now() + ms };
    this.updateHud();
  }

  private onLockLost(): void {
    if (this.overlay !== null) return;
    this.ignoreEscapeUntil = performance.now() + 300;
    this.setOverlay({ kind: 'pause' });
  }

  // ------------------------------------------------------------------
  // Keyboard
  // ------------------------------------------------------------------

  private onKeyDown(e: KeyboardEvent): void {
    this.unlockAudio();
    if (e.code === 'Escape') {
      if (this.overlay || true) {
        e.preventDefault();
        this.handleEscape();
      }
      return;
    }
    const ov = this.overlay;
    if (ov && ov.kind === 'minigame') {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        this.world.miniKey(e.code, true, e.repeat);
      }
      return;
    }
    if (!ov) {
      if (e.repeat) return;
      if (e.code === 'KeyE') {
        e.preventDefault();
        this.worldAction();
      } else if (e.code === 'KeyB') {
        e.preventDefault();
        this.openPlanner();
      } else if (e.code === 'KeyO') {
        e.preventDefault();
        this.openOnline('play');
      } else if (e.code === 'KeyU') {
        e.preventDefault();
        this.openUpgrades('play');
      }
      return;
    }
    if (e.repeat) return;
    if (ov.kind === 'planner') {
      if (e.code === 'KeyR') {
        e.preventDefault();
        this.rotatePlannerGhost();
      } else if (e.code === 'KeyB') {
        e.preventDefault();
        this.closeToPlayNoLock();
      } else if (e.code === 'KeyO') {
        e.preventDefault();
        this.lastPlanner = ov;
        this.openOnline('planner');
      } else if (e.code === 'KeyU') {
        e.preventDefault();
        this.lastPlanner = ov;
        this.openUpgrades('planner');
      }
      return;
    }
    if (ov.kind === 'teabar') {
      if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
        const orders = this.core.barOrders().slice(0, 3);
        const pick = orders[Number(e.code.slice(-1)) - 1];
        if (pick) {
          ov.orderId = pick.id;
          this.renderOverlay();
        }
      }
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    const ov = this.overlay;
    if (!ov || ov.kind !== 'minigame') return;
    if (e.code === 'Space' || e.code === 'Enter') this.world.miniKey(e.code, false, false);
  }

  private handleEscape(): void {
    const ov = this.overlay;
    const now = performance.now();
    if (!ov) {
      if (this.core.runtime.payment) {
        this.cancelPayment();
        return;
      }
      this.setOverlay({ kind: 'pause' });
      return;
    }
    switch (ov.kind) {
      case 'title':
        if (ov.confirming) {
          ov.confirming = false;
          this.renderOverlay();
        }
        return;
      case 'pause':
        if (now < this.ignoreEscapeUntil) return;
        this.closeToPlayNoLock();
        return;
      case 'howto':
      case 'upgrades':
      case 'online':
      case 'settings':
        this.goOrigin(this.overlayFrom(ov), false);
        return;
      case 'credits':
        this.goOrigin(ov.from === 'completion' ? 'completion' : 'title', false);
        return;
      case 'planner':
        if (ov.selectedType || ov.selectedUid) {
          ov.selectedType = null;
          ov.selectedUid = null;
          ov.sellError = null;
          ov.ghostRot = 0;
          this.renderOverlay();
        } else {
          this.closeToPlayNoLock();
        }
        return;
      case 'teabar':
      case 'seed':
      case 'prepChooser':
      case 'stockroom':
      case 'shelf':
      case 'autoorder':
        this.closeToPlayNoLock();
        return;
      case 'minigame':
        this.cancelMini(false);
        return;
      case 'summary':
      case 'levelup':
      case 'completion':
        return;
    }
  }

  // ------------------------------------------------------------------
  // Mini-games
  // ------------------------------------------------------------------

  private beginPrep(kind: PrepKind, matches: IngredientId[], stationUid: string): void {
    if (matches.length === 1) this.startPrepGame(kind, matches[0], stationUid);
    else this.setOverlay({ kind: 'prepChooser', prepKind: kind, matches, stationUid });
  }

  private setMiniStatus(text: string): void {
    const el = this.overlayRoot.querySelector<HTMLElement>('#mg-status');
    if (el) el.textContent = text;
  }

  private startMini3D(game: MiniKind, stationUid: string): boolean {
    return this.world.startMini(game, stationUid, {
      onDone: (stars) => this.onMiniDone(stars),
      onSound: (name) => this.audio.play(name),
      onStatus: (text) => this.setMiniStatus(text),
    });
  }

  private startPrepGame(kind: PrepKind, ingredient: IngredientId, stationUid: string): void {
    const res = this.core.startPrep(ingredient);
    if (!res.ok) {
      this.setOverlay(null);
      this.flashNotice(res.code === 'full' ? copy.prompts.prepFull : copy.prompts.noIngredients);
      return;
    }
    if (!this.startMini3D(kind, stationUid)) {
      this.core.cancelPrep();
      this.flashNotice(copy.prompts.noIngredients);
      return;
    }
    this.setOverlay({ kind: 'minigame', game: kind, ingredient });
  }

  private onMiniDone(stars: number): void {
    const ov = this.overlay;
    if (!ov || ov.kind !== 'minigame') return;
    this.world.cancelMini();
    if (ov.game === 'brew') {
      const res = this.core.finishBrew(stars);
      if (res.ok && ov.barUid) this.world.brewSteam(ov.barUid);
    } else {
      this.core.finishPrep(stars);
    }
    this.afterAction();
    this.setOverlay(null);
    this.afterOverlayClosed();
  }

  private cancelMini(click: boolean): void {
    const ov = this.overlay;
    if (!ov || ov.kind !== 'minigame') return;
    this.world.cancelMini();
    if (ov.game === 'brew') this.core.cancelBrew();
    else this.core.cancelPrep();
    this.setOverlay(null);
    this.afterOverlayClosed();
    if (!this.overlay && click) this.world.requestLock();
  }

  // ------------------------------------------------------------------
  // Payment (diegetic: all interaction happens on the register)
  // ------------------------------------------------------------------

  private openPaymentFor(cashierUid: string): void {
    const res = this.core.openPayment(cashierUid);
    if (!res.ok) return;
    this.payUi = {
      paymentId: res.payment.id,
      cashTaken: false,
      tray: [],
      cardTapped: false,
    };
    this.world.setPaymentView(this.payUi);
    this.audio.play('click');
    this.afterAction();
  }

  private syncPaymentView(): void {
    this.world.setPaymentView(this.payUi ? { ...this.payUi, tray: [...this.payUi.tray] } : null);
    this.world.invalidateAim();
  }

  private clearPaymentTimer(): void {
    if (this.payTimer !== null) {
      window.clearTimeout(this.payTimer);
      this.payTimer = null;
    }
  }

  private clearPaymentUi(): void {
    this.clearPaymentTimer();
    this.payUi = null;
    this.world.setPaymentView(null);
  }

  private reconcilePayment(): void {
    const p = this.core.runtime.payment;
    if (this.payUi && (!p || p.id !== this.payUi.paymentId)) {
      this.clearPaymentTimer();
      this.payUi = null;
      this.world.setPaymentView(null);
    }
  }

  private cancelPayment(): void {
    this.clearPaymentUi();
    this.core.closePayment();
    this.audio.play('click');
    this.afterAction();
  }

  private tapPaymentCard(): void {
    const p = this.core.runtime.payment;
    const ui = this.payUi;
    if (!p || !ui || p.id !== ui.paymentId || p.method !== 'card' || ui.cardTapped) return;
    if (p.scanned.length < p.unitCount) return;
    ui.cardTapped = true;
    this.syncPaymentView();
    this.audio.play('click');
    this.updateHud();
    const id = p.id;
    this.clearPaymentTimer();
    this.payTimer = window.setTimeout(() => {
      this.payTimer = null;
      const cur = this.core.runtime.payment;
      if (!cur || cur.id !== id || !this.payUi || this.payUi.paymentId !== id) return;
      const res = this.core.payCard();
      if (res.ok) {
        this.audio.play('pay');
        this.world.flashRegisterPaid(cur.cashierUid, cur.total);
        this.clearPaymentUi();
        this.afterAction();
      } else {
        if (this.payUi) this.payUi.cardTapped = false;
        this.syncPaymentView();
      }
    }, 650);
  }

  private takePaymentCash(): void {
    const p = this.core.runtime.payment;
    const ui = this.payUi;
    if (!p || !ui || p.id !== ui.paymentId || p.method !== 'cash' || ui.cashTaken) return;
    if (p.scanned.length < p.unitCount) return;
    ui.cashTaken = true;
    this.syncPaymentView();
    this.audio.play('click');
    if (p.changeDue === 0) {
      const id = p.id;
      this.clearPaymentTimer();
      this.payTimer = window.setTimeout(() => {
        this.payTimer = null;
        const cur = this.core.runtime.payment;
        if (!cur || cur.id !== id || !this.payUi || this.payUi.paymentId !== id) return;
        this.finishPaymentCash(0);
      }, 480);
    }
    this.afterAction();
  }

  private takePaymentChange(value: number): void {
    const p = this.core.runtime.payment;
    const ui = this.payUi;
    if (!p || !ui || p.id !== ui.paymentId || p.method !== 'cash' || !ui.cashTaken) return;
    if (!(copy.payment.drawer as readonly number[]).includes(value)) return;
    const sum = ui.tray.reduce((a, b) => a + b, 0);
    if (sum + value > p.changeDue) {
      this.audio.play('bad');
      this.flashNotice(copy.payment.overTip);
      return;
    }
    ui.tray.push(value);
    this.syncPaymentView();
    this.audio.play('click');
    const next = sum + value;
    if (next === p.changeDue) this.finishPaymentCash(next);
    else this.afterAction();
  }

  private takeBackChange(): void {
    const ui = this.payUi;
    if (!ui || ui.tray.length === 0) return;
    ui.tray = [];
    this.syncPaymentView();
    this.audio.play('click');
    this.afterAction();
  }

  private finishPaymentCash(sum: number): void {
    const p = this.core.runtime.payment;
    if (!p) return;
    const res = this.core.payCash(sum);
    if (!res.ok) return;
    this.audio.play('pay');
    this.world.flashRegisterPaid(p.cashierUid, p.total);
    this.clearPaymentUi();
    this.afterAction();
  }

  // ------------------------------------------------------------------
  // Tea Bar
  // ------------------------------------------------------------------

  private openTeaPanel(barUid: string): void {
    const orders = this.core.barOrders().slice(0, 3);
    this.setOverlay({ kind: 'teabar', barUid, orderId: orders[0]?.id ?? null });
  }

  private refreshTeabar(): void {
    const ov = this.overlay;
    if (!ov || ov.kind !== 'teabar') return;
    const orders = this.core.barOrders().slice(0, 3);
    if (!orders.some((o) => o.id === ov.orderId)) ov.orderId = orders[0]?.id ?? null;
    this.renderOverlay();
  }

  private teabarView(ov: Extract<Overlay, { kind: 'teabar' }>): Parameters<typeof teaBarScreen>[0] {
    const orders = this.core.barOrders().slice(0, 3).sort((a, b) => a.id - b.id);
    if (!orders.some((o) => o.id === ov.orderId)) ov.orderId = orders[0]?.id ?? null;
    const selected = orders.find((o) => o.id === ov.orderId) ?? null;
    const teaOrders: TeaOrderView[] = orders.map((o) => ({
      id: o.id,
      price: o.price,
      selected: o.id === ov.orderId,
      wants: o.wants,
    }));
    const bowl = this.core.runtime.bowl.map((p, index) => ({ index, ingredient: p.ingredient, stars: p.stars }));
    const prepared = this.core.runtime.prepared.map((p, index) => ({
      index,
      ingredient: p.ingredient,
      stars: p.stars,
    }));
    const bowlEmpty = bowl.length === 0;
    let canBrew = false;
    let brewTip = '';
    if (selected && !bowlEmpty) {
      canBrew = true;
    } else if (!selected) {
      brewTip = copy.teaBar.brewTipNoOrder;
    } else {
      brewTip = copy.teaBar.brewTipEmpty;
    }
    return {
      barUid: ov.barUid,
      orders: teaOrders,
      prepared,
      bowl,
      preview: this.core.bowlWords(),
      bowlEmpty,
      canBrew,
      brewTip,
      selectedWants: selected ? selected.wants : null,
    } as Parameters<typeof teaBarScreen>[0];
  }

  private handleTeabarAction(
    action: string,
    key: string | undefined,
    ov: Extract<Overlay, { kind: 'teabar' }>,
  ): void {
    if (action === 'teabar-order' && key !== undefined) {
      const id = Number(key);
      if (this.core.barOrders().some((o) => o.id === id)) {
        ov.orderId = id;
        this.renderOverlay();
      }
    } else if (action === 'teabar-add-prep' && key !== undefined) {
      const res = this.core.addToBowl(Number(key));
      if (res.ok) this.audio.play('click');
      this.renderOverlay();
    } else if (action === 'teabar-remove-bowl' && key !== undefined) {
      this.core.removeFromBowl(Number(key));
      this.renderOverlay();
    } else if (action === 'teabar-brew') {
      if (ov.orderId === null) return;
      const res = this.core.beginBrew(ov.orderId, ov.barUid);
      if (!res.ok) return;
      if (!this.startMini3D('brew', ov.barUid)) {
        this.core.cancelBrew();
        return;
      }
      this.setOverlay({ kind: 'minigame', game: 'brew', barUid: ov.barUid });
    }
  }

  // ------------------------------------------------------------------
  // Stockroom, shelf, online store, auto-order, seed, prep chooser
  // ------------------------------------------------------------------

  private stockroomView(ov: Extract<Overlay, { kind: 'stockroom' }>): Parameters<typeof stockroomScreen>[0] {
    const st = this.core.state;
    const level = this.core.level;
    const carried = this.core.carriedTotal();
    let pendingTotal = 0;
    for (const id of INGREDIENT_IDS) pendingTotal += ov.pending[id] ?? 0;
    const rows: StockRow[] = INGREDIENT_IDS.filter((id) => INGREDIENTS[id].unlock <= level).map((id) => {
      const stock = stockOf(st, rawKey(id));
      const pending = ov.pending[id] ?? 0;
      return {
        key: id,
        name: copy.ingredientNames[id],
        sub: copy.stockroom.stock(stock),
        count: pending,
        inc: stock > pending && carried + pendingTotal < MAX_CARRIED,
        dec: pending > 0,
      };
    });
    const canApply = pendingTotal > 0 && carried + pendingTotal <= MAX_CARRIED;
    const tip =
      pendingTotal === 0
        ? copy.stockroom.emptyTip
        : carried + pendingTotal > MAX_CARRIED
          ? copy.stockroom.fullTip
          : '';
    return { rows, canApply, tip };
  }

  private handleStockroomAction(
    action: string,
    key: string | undefined,
    ov: Extract<Overlay, { kind: 'stockroom' }>,
  ): void {
    const st = this.core.state;
    if (action === 'stock-inc' || action === 'stock-dec') {
      if (!key) return;
      const id = key as IngredientId;
      if (!INGREDIENTS[id]) return;
      const cur = ov.pending[id] ?? 0;
      if (action === 'stock-inc') {
        const stock = stockOf(st, rawKey(id));
        let pendingTotal = 0;
        for (const k of INGREDIENT_IDS) pendingTotal += ov.pending[k] ?? 0;
        if (cur < stock && this.core.carriedTotal() + pendingTotal < MAX_CARRIED) {
          ov.pending[id] = cur + 1;
          this.renderOverlay();
        }
      } else if (cur > 0) {
        if (cur <= 1) delete ov.pending[id];
        else ov.pending[id] = cur - 1;
        this.renderOverlay();
      }
      return;
    }
    if (action !== 'stock-take') return;
    const amounts: Partial<Record<IngredientId, number>> = {};
    let total = 0;
    for (const k of INGREDIENT_IDS) {
      const n = ov.pending[k] ?? 0;
      if (n > 0) {
        amounts[k] = n;
        total += n;
      }
    }
    if (total === 0) return;
    const res = this.core.takeIngredients(amounts);
    if (res.ok) {
      this.audio.play('click');
      this.afterAction();
      this.closeToPlay(true);
    }
  }

  private openShelf(shelfUid: string): void {
    const shelf = this.core.itemByUid(shelfUid);
    if (!shelf || shelf.type !== 'shelf') return;
    const targets: Partial<Record<PackId, number>> = {};
    for (const p of PACK_IDS) {
      if (PACKS[p].unlock <= this.core.level) targets[p] = shelf.shelf[p] ?? 0;
    }
    this.setOverlay({ kind: 'shelf', shelfUid, targets });
  }

  private shelfView(ov: Extract<Overlay, { kind: 'shelf' }>): Parameters<typeof shelfScreen>[0] {
    const shelf = this.core.itemByUid(ov.shelfUid);
    if (!shelf || shelf.type !== 'shelf') {
      return { rows: [], fullLine: '', canApply: false, tip: copy.shelf.emptyTip };
    }
    const st = this.core.state;
    const level = this.core.level;
    const unlocked = PACK_IDS.filter((p) => PACKS[p].unlock <= level);
    const sumAll = unlocked.reduce((a, p) => a + (ov.targets[p] ?? shelf.shelf[p] ?? 0), 0);
    let currentTotal = 0;
    let canApply = false;
    const rows: StockRow[] = unlocked.map((p) => {
      const current = shelf.shelf[p] ?? 0;
      const target = ov.targets[p] ?? current;
      const storage = stockOf(st, packKey(p));
      if (target !== current) canApply = true;
      currentTotal += current;
      return {
        key: p,
        name: copy.packNames[p],
        sub: copy.shelf.sub(storage, current),
        count: target,
        inc: target < current + storage && sumAll < SHELF_CAPACITY,
        dec: target > 0,
      };
    });
    const fullLine =
      currentTotal >= SHELF_CAPACITY
        ? copy.shelf.full(currentTotal, SHELF_CAPACITY)
        : sumAll >= SHELF_CAPACITY
          ? copy.shelf.full(sumAll, SHELF_CAPACITY)
          : '';
    const tip = !canApply ? copy.shelf.emptyTip : '';
    return { rows, fullLine, canApply, tip };
  }

  private handleShelfAction(
    action: string,
    key: string | undefined,
    ov: Extract<Overlay, { kind: 'shelf' }>,
  ): void {
    const shelf = this.core.itemByUid(ov.shelfUid);
    if (!shelf || shelf.type !== 'shelf') return;
    if (action === 'shelf-inc' || action === 'shelf-dec') {
      if (!key) return;
      const p = key as PackId;
      if (!PACKS[p]) return;
      const current = shelf.shelf[p] ?? 0;
      const target = ov.targets[p] ?? current;
      if (action === 'shelf-inc') {
        const sumAll = PACK_IDS.reduce(
          (a, x) =>
            a +
            (PACKS[x].unlock <= this.core.level
              ? (ov.targets[x] ?? shelf.shelf[x] ?? 0)
              : 0),
          0,
        );
        const storage = stockOf(this.core.state, packKey(p));
        if (target < current + storage && sumAll < SHELF_CAPACITY) {
          ov.targets[p] = target + 1;
          this.renderOverlay();
        }
      } else if (target > 0) {
        ov.targets[p] = target - 1;
        this.renderOverlay();
      }
      return;
    }
    if (action !== 'shelf-apply') return;
    const map: Partial<Record<PackId, number>> = {};
    for (const x of PACK_IDS) {
      if (PACKS[x].unlock <= this.core.level) map[x] = ov.targets[x] ?? shelf.shelf[x] ?? 0;
    }
    const res = this.core.setShelfStock(ov.shelfUid, map);
    if (res.ok) {
      this.audio.play('click');
      this.afterAction();
      this.closeToPlay(true);
    }
  }

  private onlineView(ov: Extract<Overlay, { kind: 'online' }>): Parameters<typeof onlineScreen>[0] {
    const st = this.core.state;
    const level = this.core.level;
    const defs = ONLINE_DEFS.filter(
      (d) => d.unlock <= level && (!d.needsBackroom || st.upgrades.backroomDeed),
    );
    const groups: Record<'raw' | 'seeds' | 'packs', StockRow[]> = { raw: [], seeds: [], packs: [] };
    let itemsCost = 0;
    let any = false;
    for (const d of defs) {
      const count = ov.pending[d.key] ?? 0;
      if (count > 0) {
        any = true;
        itemsCost += count * d.price;
      }
      const name =
        d.kind === 'raw'
          ? copy.ingredientNames[d.refId as IngredientId]
          : d.kind === 'pack'
            ? copy.packNames[d.refId as PackId]
            : d.kind === 'fert'
              ? copy.online.fertilizerName
              : `${copy.ingredientNames[d.refId as IngredientId]} seeds`;
      const row: StockRow = {
        key: d.key,
        name,
        sub: copy.online.caseLine(d.units, money(d.price), stockOf(st, d.key)),
        count,
        inc: true,
        dec: count > 0,
      };
      if (d.kind === 'raw') groups.raw.push(row);
      else if (d.kind === 'pack') groups.packs.push(row);
      else groups.seeds.push(row);
    }
    const total = any ? itemsCost + DELIVERY_FEE : 0;
    const canOrder = any && st.money >= total;
    const tip = !any ? copy.online.nothingTip : st.money < total ? copy.online.noMoneyTip : '';
    const sections: OnlineSectionView[] = [
      { key: 'raw', label: copy.online.sections.raw, rows: groups.raw },
      { key: 'seeds', label: copy.online.sections.seeds, rows: groups.seeds },
      { key: 'packs', label: copy.online.sections.packs, rows: groups.packs },
    ];
    return { sections, primaryLabel: copy.online.primary(money(total)), canOrder, tip };
  }

  private handleOnlineAction(
    action: string,
    key: string | undefined,
    ov: Extract<Overlay, { kind: 'online' }>,
  ): void {
    if (action === 'online-inc' && key) {
      ov.pending[key] = (ov.pending[key] ?? 0) + 1;
      this.renderOverlay();
    } else if (action === 'online-dec' && key) {
      const cur = ov.pending[key] ?? 0;
      if (cur > 0) {
        if (cur <= 1) delete ov.pending[key];
        else ov.pending[key] = cur - 1;
        this.renderOverlay();
      }
    } else if (action === 'online-order') {
      const cases: Record<string, number> = {};
      for (const [k, n] of Object.entries(ov.pending)) if (n > 0) cases[k] = n;
      if (Object.keys(cases).length === 0) return;
      const res = this.core.buyOnline(cases);
      if (res.ok) {
        this.audio.play('pay');
        this.afterAction();
        this.goOrigin(ov.from, true);
      }
    }
  }

  private openAutoOrder(): void {
    const ao = this.core.state.autoOrder;
    this.setOverlay({
      kind: 'autoorder',
      targets: { ...ao.targets },
      reserve: ao.reserve,
      gardenCrop: ao.gardenCrop,
    });
  }

  private autoOrderView(ov: Extract<Overlay, { kind: 'autoorder' }>): Parameters<typeof autoOrderScreen>[0] {
    const st = this.core.state;
    const level = this.core.level;
    const defs = ONLINE_DEFS.filter(
      (d) => d.unlock <= level && (!d.needsBackroom || st.upgrades.backroomDeed),
    );
    const groups: Record<'raw' | 'seeds' | 'packs', StockRow[]> = { raw: [], seeds: [], packs: [] };
    for (const d of defs) {
      const name =
        d.kind === 'raw'
          ? copy.ingredientNames[d.refId as IngredientId]
          : d.kind === 'pack'
            ? copy.packNames[d.refId as PackId]
            : d.kind === 'fert'
              ? copy.online.fertilizerName
              : `${copy.ingredientNames[d.refId as IngredientId]} seeds`;
      const stock =
        d.kind === 'pack'
          ? stockOf(st, d.key) + allShelfStock(st, d.refId as PackId)
          : stockOf(st, d.key);
      const count = ov.targets[d.key] ?? 0;
      const row: StockRow = {
        key: d.key,
        name,
        sub: copy.autoOrder.stockLine(stock),
        count,
        inc: count < 999,
        dec: count > 0,
      };
      if (d.kind === 'raw') groups.raw.push(row);
      else if (d.kind === 'pack') groups.packs.push(row);
      else groups.seeds.push(row);
    }
    const sections: OnlineSectionView[] = [
      { key: 'raw', label: copy.autoOrder.sectionRaw, rows: groups.raw },
      { key: 'seeds', label: copy.autoOrder.sectionSeeds, rows: groups.seeds },
      { key: 'packs', label: copy.autoOrder.sectionPacks, rows: groups.packs },
    ];
    const gardenVisible = st.items.some((i) => i.type === 'gardenbot');
    const gardenOptions = GROWABLE_IDS.filter((id) => INGREDIENTS[id].unlock <= level);
    return {
      reserve: ov.reserve,
      sections,
      gardenVisible,
      gardenCrop: ov.gardenCrop,
      gardenOptions,
      gardenTip: copy.autoOrder.gardenTip,
    };
  }

  private handleAutoOrderAction(
    action: string,
    key: string | undefined,
    ov: Extract<Overlay, { kind: 'autoorder' }>,
  ): void {
    if (action === 'auto-inc' && key) {
      ov.targets[key] = Math.min(999, (ov.targets[key] ?? 0) + 1);
      this.renderOverlay();
    } else if (action === 'auto-dec' && key) {
      const cur = ov.targets[key] ?? 0;
      if (cur > 0) {
        ov.targets[key] = cur - 1;
        this.renderOverlay();
      }
    } else if (action === 'auto-reserve' && key) {
      const v = Number(key);
      if (copy.autoOrder.reserveOptions.includes(v)) {
        ov.reserve = v;
        this.renderOverlay();
      }
    } else if (action === 'auto-garden' && key) {
      if (key === 'lowest') ov.gardenCrop = null;
      else {
        const id = key as IngredientId;
        if (INGREDIENTS[id] && INGREDIENTS[id].growNights !== null && INGREDIENTS[id].unlock <= this.core.level) {
          ov.gardenCrop = id;
        }
      }
      this.renderOverlay();
    } else if (action === 'auto-save') {
      const res = this.core.setAutoOrderSettings(ov.targets, ov.reserve, ov.gardenCrop);
      if (res.ok) {
        this.audio.play('click');
        this.afterAction();
        this.closeToPlay(true);
      }
    }
  }

  private seedRows(): { crop: IngredientId; stock: number; nights: number }[] {
    const st = this.core.state;
    const level = this.core.level;
    const out: { crop: IngredientId; stock: number; nights: number }[] = [];
    for (const id of GROWABLE_IDS) {
      if (INGREDIENTS[id].unlock > level) continue;
      const stock = stockOf(st, seedKey(id));
      if (stock > 0) out.push({ crop: id, stock, nights: INGREDIENTS[id].growNights ?? 0 });
    }
    return out;
  }

  private handleSeedAction(
    action: string,
    key: string | undefined,
    ov: Extract<Overlay, { kind: 'seed' }>,
  ): void {
    if (action === 'seed-plant' && key) {
      const crop = key as IngredientId;
      if (!INGREDIENTS[crop]) return;
      const res = this.core.plantPlot(ov.plotUid, crop);
      if (res.ok) {
        this.audio.play('click');
        this.afterAction();
        this.closeToPlay(true);
      }
    }
  }

  private handlePrepChooserAction(
    action: string,
    key: string | undefined,
    ov: Extract<Overlay, { kind: 'prepChooser' }>,
  ): void {
    if (action === 'prep-choose' && key) {
      const ing = key as IngredientId;
      if (ov.matches.includes(ing)) this.startPrepGame(ov.prepKind, ing, ov.stationUid);
    }
  }

  // ------------------------------------------------------------------
  // Upgrades
  // ------------------------------------------------------------------

  private visibleUpgradeIds(): UpgradeId[] {
    const st = this.core.state;
    const level = this.core.level;
    return UPGRADE_IDS.filter((id) => {
      const def = UPGRADES[id];
      if (def.section === 'backroom') return st.upgrades.backroomDeed;
      if (def.section === 'automation') return level >= 6;
      return true;
    });
  }

  upgradeBlockShort(id: UpgradeId): ActionError | null {
    const block = this.core.upgradeBlock(id);
    if (block) return block;
    if (this.core.state.money < UPGRADES[id].cost) return 'money';
    return null;
  }

  private upgradesView(ov: Extract<Overlay, { kind: 'upgrades' }>): Parameters<typeof upgradesScreen>[0] {
    const st = this.core.state;
    const level = this.core.level;
    const ids = this.visibleUpgradeIds();
    let anyCanBuy = false;
    for (const id of ids) {
      if (this.upgradeBlockShort(id) === null) {
        anyCanBuy = true;
        break;
      }
    }
    if (!ov.selected || !ids.includes(ov.selected)) {
      ov.selected = ids.find((id) => this.upgradeBlockShort(id) === null) ?? ids[0] ?? null;
    }
    const sectionKeys: ('shop' | 'backroom' | 'automation')[] = ['shop', 'backroom', 'automation'];
    const sections: UpgradeSectionView[] = sectionKeys
      .map((sec) => {
        const rows: UpgradeRowView[] = ids
          .filter((id) => UPGRADES[id].section === sec)
          .map((id) => {
            const def = UPGRADES[id];
            const block = this.upgradeBlockShort(id);
            const tip = block && block !== 'owned' && block !== 'money' ? copy.upgradeTooltips[id] : '';
            return {
              id,
              label: copy.upgradeNames[id],
              right: st.upgrades[id] ? copy.upgrades.owned : `${money(def.cost)} · ${copy.upgrades.levelLabel(def.level)}`,
              selected: ov.selected === id,
              tip,
            };
          });
        return { key: sec, label: copy.upgradeSections[sec], rows };
      })
      .filter((s) => s.rows.length > 0);

    let detail: UpgradeDetailView | null = null;
    if (ov.selected) {
      const id = ov.selected;
      const def = UPGRADES[id];
      const owned = !!st.upgrades[id];
      const block = owned ? 'owned' : this.upgradeBlockShort(id);
      const notes: string[] = [];
      if (block === 'requires') {
        const missing = def.requires
          .filter((r) => !st.upgrades[r])
          .map((r) => copy.upgradeNames[r]);
        if (missing.length > 0) notes.push(copy.upgrades.requires(missing.join(', ')));
      } else if (block === 'need_teabar') {
        notes.push(copy.upgrades.needTeaBar);
      } else if (block === 'need_chain') {
        notes.push(copy.upgradeTooltips.autoCashier);
      } else if (block === 'money') {
        notes.push(copy.upgrades.buyTip);
      }
      detail = {
        name: copy.upgradeNames[id],
        effect: copy.upgradeEffects[id],
        priceLabel: money(def.cost),
        buyLabel: copy.btn.buy(money(def.cost)),
        owned,
        canBuy: block === null,
        notes,
      };
    }
    const levelLine = copy.upgrades.levelLine(level, xpToNextLevel(st.xp), level >= MAX_LEVEL);
    return { levelLine, sections, detail, anyCanBuy };
  }

  private handleUpgradesAction(
    action: string,
    key: string | undefined,
    ov: Extract<Overlay, { kind: 'upgrades' }>,
  ): void {
    if (action === 'upg-select' && key) {
      const id = key as UpgradeId;
      if (UPGRADES[id]) {
        ov.selected = id;
        this.renderOverlay();
      }
    } else if (action === 'upg-buy') {
      if (!ov.selected) return;
      const res = this.core.buyUpgrade(ov.selected);
      if (res.ok) {
        this.audio.play('bell');
        this.afterAction();
        this.renderOverlay();
      }
    }
  }

  // ------------------------------------------------------------------
  // Settings
  // ------------------------------------------------------------------

  private handleSettingsAction(
    action: string,
    key: string | undefined,
    ov: Extract<Overlay, { kind: 'settings' }>,
  ): void {
    if (action !== 'settings-toggle' || !key) return;
    if (key === 'reduceMotion' || key === 'hints') {
      this.core.state.settings[key] = !this.core.state.settings[key];
      this.saveSettings();
      this.renderOverlay();
    } else if (key === 'fullscreen') {
      const doc = document as Document & { fullscreenEnabled?: boolean };
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
        this.renderOverlay();
      } else if (doc.fullscreenEnabled === false || !document.documentElement.requestFullscreen) {
        ov.fullscreenMessage = copy.settings.fullscreenBlocked;
        this.renderOverlay();
      } else {
        const req = document.documentElement.requestFullscreen();
        if (req && typeof req.then === 'function') {
          req
            .then(() => {
              if (this.overlay?.kind === 'settings') this.renderOverlay();
            })
            .catch(() => {
              if (this.overlay?.kind === 'settings') {
                this.overlay.fullscreenMessage = copy.settings.fullscreenBlocked;
                this.renderOverlay();
              }
            });
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // Planner
  // ------------------------------------------------------------------

  private plannerGhostType(ov: PlannerOverlay): ItemType | null {
    if (ov.tab === 'catalog') return ov.selectedType;
    if (ov.tab === 'move' && ov.selectedUid) return this.core.itemByUid(ov.selectedUid)?.type ?? null;
    return null;
  }

  private reasonText(code: string | null): string {
    if (!code) return '';
    return copy.reasons[code] ?? code.replace(/_/g, ' ');
  }

  private currentSeats(): number {
    return seatList(this.core.state, this.core.state.items).length;
  }

  private plannerHoverInfo(
    ov: PlannerOverlay,
    cell: { x: number; z: number } | null,
    _itemUid: string | null,
  ): PlannerInfo {
    const ghostType = this.plannerGhostType(ov);
    if (ov.tab === 'catalog' && ov.selectedType) {
      let valid = false;
      let hint = '';
      let seats: string | null = null;
      if (cell) {
        const code = this.core.checkPlaceItem(ov.selectedType, ov.room, cell.x, cell.z, ov.ghostRot);
        valid = code === null;
        hint = valid ? copy.planner.placeOk : copy.planner.placeBlocked(this.reasonText(code));
        if (valid && isSeating(ov.selectedType)) {
          const n = this.core.previewSeats(ov.selectedType, ov.room, cell.x, cell.z, ov.ghostRot);
          if (n !== null) seats = copy.planner.seats(n);
        }
      }
      if (isSeating(ov.selectedType) && seats === null) seats = copy.planner.seats(this.currentSeats());
      return { hint, hintWarning: !valid, valid, seats };
    }
    if (ov.tab === 'move' && ov.selectedUid) {
      const it = this.core.itemByUid(ov.selectedUid);
      if (!it) return { hint: '', hintWarning: false, valid: true, seats: null };
      let valid = false;
      let hint = '';
      let seats: string | null = null;
      if (cell) {
        const code = this.core.checkMoveItem(ov.selectedUid, cell.x, cell.z, ov.ghostRot);
        valid = code === null;
        hint = valid ? copy.planner.placeOk : copy.planner.placeBlocked(this.reasonText(code));
        if (valid && isSeating(it.type)) {
          const n = this.core.previewSeats(it.type, ov.room, cell.x, cell.z, ov.ghostRot, ov.selectedUid);
          if (n !== null) seats = copy.planner.seats(n);
        }
      }
      if (isSeating(it.type) && seats === null) seats = copy.planner.seats(this.currentSeats());
      return { hint, hintWarning: !valid, valid, seats };
    }
    if (ov.tab === 'sell') {
      return { hint: copy.planner.sellHint, hintWarning: false, valid: true, seats: null };
    }
    void ghostType;
    return { hint: '', hintWarning: false, valid: true, seats: null };
  }

  private updatePlannerHintDom(info: PlannerInfo): void {
    const hintEl = this.overlayRoot.querySelector<HTMLElement>('#planner-hint');
    const seatsEl = this.overlayRoot.querySelector<HTMLElement>('#planner-seats');
    if (hintEl) {
      hintEl.textContent = info.hint;
      hintEl.hidden = info.hint === '';
      hintEl.classList.toggle('is-warning', info.hintWarning);
    }
    if (seatsEl) {
      seatsEl.textContent = info.seats ?? '';
      seatsEl.hidden = !info.seats;
    }
  }

  private syncPlannerWorld(): void {
    const ov = this.overlay;
    if (!ov || ov.kind !== 'planner') return;
    const type = this.plannerGhostType(ov);
    const moveUid = ov.tab === 'move' ? ov.selectedUid : null;
    const info = this.plannerHoverInfo(ov, this.hoverCell, this.hoverItemUid);
    this.plannerGhostValid = info.valid;
    this.world.setPlannerState({
      room: ov.room,
      ghostType: type,
      ghostRot: ov.ghostRot,
      moveUid,
      ghostValid: info.valid,
      activeSelection: type !== null,
    });
    this.updatePlannerHintDom(info);
  }

  private plannerView(ov: PlannerOverlay): PlannerView {
    const st = this.core.state;
    const level = this.core.level;
    const showRoomSwitch = !!st.upgrades.backroomDeed;
    const rows: PlannerRowView[] = [];
    let emptyLine = '';
    let detail: PlannerDetailView | null = null;
    const info = this.plannerHoverInfo(ov, this.hoverCell, this.hoverItemUid);

    if (ov.tab === 'catalog') {
      const pendingTypes = (Object.keys(st.pendingItems) as ItemType[]).filter(
        (t) => (st.pendingItems[t] ?? 0) > 0,
      );
      const list: ItemType[] = [];
      for (const t of [...pendingTypes, ...CATALOG_TYPES]) {
        if (list.includes(t)) continue;
        const def = ITEM_DEFS[t];
        if (!def || def.room !== ov.room) continue;
        if (!def.catalog && (st.pendingItems[t] ?? 0) <= 0) continue;
        list.push(t);
      }
      for (const t of list) {
        const def = ITEM_DEFS[t];
        const pending = st.pendingItems[t] ?? 0;
        const locked = level < def.unlock && pending <= 0;
        const right = locked
          ? copy.planner.levelGated(def.unlock)
          : pending > 0
            ? copy.planner.ownedPending
            : money(def.cost);
        rows.push({
          key: t,
          label: copy.itemNames[t],
          right,
          selected: ov.selectedType === t,
          disabled: locked,
          tip: '',
        });
      }
      emptyLine = copy.planner.catalogEmpty;
      if (ov.selectedType) {
        const def = ITEM_DEFS[ov.selectedType];
        const pending = st.pendingItems[ov.selectedType] ?? 0;
        const priceLabel = pending > 0 ? copy.planner.ownedPending : money(def.cost);
        detail = {
          title: copy.itemNames[ov.selectedType],
          meta: `${priceLabel} · ${copy.planner.size(def.w, def.d)}`,
          use: copy.itemUses[ov.selectedType],
        };
      }
    } else if (ov.tab === 'move') {
      emptyLine = copy.planner.moveEmpty;
      for (const it of st.items.filter((i) => i.room === ov.room)) {
        const inUse = this.core.itemInUse(it.uid);
        rows.push({
          key: it.uid,
          label: copy.itemNames[it.type],
          right: inUse ? copy.planner.inUse : '',
          selected: ov.selectedUid === it.uid,
          disabled: inUse,
          tip: inUse ? copy.planner.blockedTip : '',
        });
      }
      if (ov.selectedUid) {
        const it = this.core.itemByUid(ov.selectedUid);
        if (it) {
          const def = ITEM_DEFS[it.type];
          detail = {
            title: copy.itemNames[it.type],
            meta: copy.planner.size(def.w, def.d),
            use: copy.itemUses[it.type],
          };
        }
      }
    } else {
      emptyLine = copy.planner.sellEmpty;
      for (const it of st.items.filter((i) => i.room === ov.room && ITEM_DEFS[i.type].sellable)) {
        const inUse = this.core.itemInUse(it.uid);
        rows.push({
          key: it.uid,
          label: copy.itemNames[it.type],
          right: inUse ? copy.planner.inUse : '',
          selected: ov.selectedUid === it.uid,
          disabled: inUse,
          tip: inUse ? copy.planner.blockedTip : '',
        });
      }
      if (ov.selectedUid) {
        const it = this.core.itemByUid(ov.selectedUid);
        if (it) {
          const def = ITEM_DEFS[it.type];
          detail = {
            title: copy.itemNames[it.type],
            sellRefund: money(Math.floor(def.cost / 2)),
            sellError: ov.sellError ?? undefined,
          };
        }
      }
    }

    const warnings: string[] = [];
    const notice = this.core.getNotice();
    if (notice) {
      const w = copy.planner.warnings[notice.key];
      if (w) warnings.push(w);
    }
    return {
      tab: ov.tab,
      room: ov.room,
      showRoomSwitch,
      rows,
      emptyLine,
      warnings,
      detail,
      hint: info.hint,
      hintWarning: info.hintWarning,
      seats: info.seats ?? '',
    };
  }

  private requestPlannerRender(): void {
    this.renderOverlay();
  }

  private plannerHover(cell: { x: number; z: number } | null, itemUid: string | null): void {
    const ov = this.overlay;
    if (!ov || ov.kind !== 'planner') return;
    this.hoverCell = cell;
    this.hoverItemUid = itemUid;
    const info = this.plannerHoverInfo(ov, cell, itemUid);
    this.plannerGhostValid = info.valid;
    this.world.setPlannerValidity(info.valid);
    this.updatePlannerHintDom(info);
  }

  private plannerClick(cell: { x: number; z: number } | null, itemUid: string | null, right: boolean): void {
    if (right) {
      this.plannerCancel();
      return;
    }
    const ov = this.overlay;
    if (!ov || ov.kind !== 'planner') return;
    if (ov.tab === 'catalog' && ov.selectedType) {
      if (!cell) return;
      const type = ov.selectedType;
      const code = this.core.checkPlaceItem(type, ov.room, cell.x, cell.z, ov.ghostRot);
      if (code !== null) return;
      const res = this.core.tryPlaceItem(type, ov.room, cell.x, cell.z, ov.ghostRot);
      if (!res.ok) return;
      this.audio.play('click');
      const def = ITEM_DEFS[type];
      const pendingLeft = this.core.state.pendingItems[type] ?? 0;
      const count = this.core.state.items.filter((i) => i.type === type).length;
      if ((!def.catalog && pendingLeft <= 0) || (def.max !== null && count >= def.max)) {
        ov.selectedType = null;
        ov.ghostRot = 0;
      }
      this.afterAction();
      this.requestPlannerRender();
    } else if (ov.tab === 'move') {
      if (ov.selectedUid) {
        if (!cell) return;
        const code = this.core.checkMoveItem(ov.selectedUid, cell.x, cell.z, ov.ghostRot);
        if (code !== null) return;
        const res = this.core.moveItem(ov.selectedUid, cell.x, cell.z, ov.ghostRot);
        if (!res.ok) return;
        this.audio.play('click');
        ov.selectedUid = null;
        ov.ghostRot = 0;
        this.afterAction();
        this.requestPlannerRender();
      } else if (itemUid) {
        const it = this.core.itemByUid(itemUid);
        if (!it || it.room !== ov.room || this.core.itemInUse(itemUid)) return;
        ov.selectedUid = itemUid;
        ov.ghostRot = it.rot;
        ov.sellError = null;
        this.requestPlannerRender();
      }
    } else if (ov.tab === 'sell') {
      if (itemUid) {
        const it = this.core.itemByUid(itemUid);
        if (!it || it.room !== ov.room || !ITEM_DEFS[it.type].sellable || this.core.itemInUse(itemUid)) return;
        ov.selectedUid = itemUid;
        ov.sellError = null;
        this.requestPlannerRender();
      }
    }
    void itemUid;
  }

  private plannerCancel(): void {
    const ov = this.overlay;
    if (!ov || ov.kind !== 'planner') return;
    if (!ov.selectedType && !ov.selectedUid && !ov.sellError) return;
    ov.selectedType = null;
    ov.selectedUid = null;
    ov.sellError = null;
    ov.ghostRot = 0;
    this.requestPlannerRender();
  }

  private rotatePlannerGhost(): void {
    const ov = this.overlay;
    if (!ov || ov.kind !== 'planner') return;
    if (!this.plannerGhostType(ov)) return;
    ov.ghostRot = (ov.ghostRot + 1) % 4;
    this.syncPlannerWorld();
  }

  private handlePlannerAction(
    action: string,
    key: string | undefined,
    ov: PlannerOverlay,
  ): void {
    if (action === 'planner-tab' && key) {
      if (key === 'catalog' || key === 'move' || key === 'sell') {
        ov.tab = key;
        ov.selectedType = null;
        ov.selectedUid = null;
        ov.ghostRot = 0;
        ov.sellError = null;
        this.requestPlannerRender();
      }
    } else if (action === 'planner-room' && key) {
      if (key === 'backroom' && !this.core.state.upgrades.backroomDeed) return;
      if (key === 'shop' || key === 'backroom') {
        ov.room = key;
        ov.selectedType = null;
        ov.selectedUid = null;
        ov.ghostRot = 0;
        ov.sellError = null;
        this.hoverCell = null;
        this.hoverItemUid = null;
        this.requestPlannerRender();
      }
    } else if (action === 'planner-select' && key) {
      if (ov.tab === 'catalog') {
        const t = key as ItemType;
        const def = ITEM_DEFS[t];
        if (!def || def.room !== ov.room) return;
        const pending = this.core.state.pendingItems[t] ?? 0;
        if (!def.catalog && pending <= 0) return;
        if (this.core.level < def.unlock && pending <= 0) return;
        ov.selectedType = t;
        ov.selectedUid = null;
        ov.ghostRot = 0;
        ov.sellError = null;
        this.requestPlannerRender();
      } else if (ov.tab === 'move') {
        const it = this.core.itemByUid(key);
        if (!it || it.room !== ov.room || this.core.itemInUse(key)) return;
        if (ov.selectedUid === key) {
          ov.selectedUid = null;
          ov.ghostRot = 0;
        } else {
          ov.selectedUid = key;
          ov.ghostRot = it.rot;
          ov.sellError = null;
        }
        this.requestPlannerRender();
      } else if (ov.tab === 'sell') {
        const it = this.core.itemByUid(key);
        if (!it || it.room !== ov.room || !ITEM_DEFS[it.type].sellable || this.core.itemInUse(key)) return;
        ov.selectedUid = key;
        ov.sellError = null;
        this.requestPlannerRender();
      }
    } else if (action === 'planner-sell') {
      if (!ov.selectedUid) return;
      const res = this.core.sellItem(ov.selectedUid);
      if (res.ok) {
        this.audio.play('click');
        ov.selectedUid = null;
        ov.sellError = null;
        this.afterAction();
        this.requestPlannerRender();
      } else {
        ov.sellError = this.reasonText(res.code);
        this.requestPlannerRender();
      }
    } else if (action === 'planner-keep') {
      ov.selectedUid = null;
      ov.sellError = null;
      this.requestPlannerRender();
    } else if (action === 'planner-done') {
      this.closeToPlay(true);
    }
  }
}
