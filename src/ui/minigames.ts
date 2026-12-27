import { copy } from './copy';
import type { PrepKind } from '../game/types';
import type { SoundName } from '../world/audio';

export type MiniKind = PrepKind | 'brew';

export interface MiniCallbacks {
  onDone: (stars: number) => void;
  onSound: (name: SoundName) => void;
}

export interface MiniController {
  destroy: () => void;
}

type Phase = 'move' | 'pause' | 'done';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function mountMinigame(
  stage: HTMLElement,
  kind: MiniKind,
  steady: boolean,
  cb: MiniCallbacks,
): MiniController {
  let dead = false;
  let raf = 0;
  let last = 0;
  let timer: number | null = null;

  const widen = (base: number) => base * (steady ? 1.25 : 1);

  // Shared finish
  let phase: Phase = 'move';
  const finish = (stars: number, label: string) => {
    if (dead || phase === 'done') return;
    phase = 'done';
    const s = clamp(Math.round(stars), 1, 3);
    stage.innerHTML = `<div class="mg-done-label">${label}</div>`;
    cb.onSound('good');
    timer = window.setTimeout(() => {
      if (dead) return;
      cb.onDone(s);
    }, 480);
  };

  const clearStage = () => {
    stage.innerHTML = '';
  };

  // Key handling for Space
  const onKeyDown = (e: KeyboardEvent) => {
    if (dead) return;
    if (e.code !== 'Space' && e.code !== 'Enter') return;
    if (kind === 'grind') {
      if (e.code === 'Space') {
        e.preventDefault();
        spaceHeld = true;
        spaceUsed = true;
      }
      return;
    }
    e.preventDefault();
    if (e.repeat) return;
    primaryDown();
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (dead) return;
    if (e.code === 'Space') {
      spaceHeld = false;
      if (kind === 'press') primaryUp();
    }
  };
  let spaceHeld = false;
  let spaceUsed = false;
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // -----------------------------------------------------------------
  // Chop
  // -----------------------------------------------------------------
  let chopState: {
    cut: number;
    t: number;
    cutStartT: number;
    cutDur: number;
    zoneCenter: number;
    zoneHalf: number;
    coreHalf: number;
    points: number;
    verdict: string;
    verdictT: number;
    knife: HTMLElement | null;
    verdictEl: HTMLElement | null;
  } | null = null;

  const chopSetupCut = (cut: number) => {
    if (!chopState) return;
    chopState.cut = cut;
    chopState.t = 0;
    chopState.cutDur = 1.12;
    chopState.zoneCenter = 0.34 + Math.random() * 0.32;
    chopState.zoneHalf = widen(0.075);
    chopState.coreHalf = widen(0.028);
    chopState.verdict = '';
    chopState.verdictT = 0;
    const zc = (chopState.zoneCenter * 100).toFixed(2);
    const zw = (chopState.zoneHalf * 200).toFixed(2);
    const cw = (chopState.coreHalf * 200).toFixed(2);
    stage.innerHTML = `
      <div class="chop-cut-label">${copy.minigames.chop.cut(cut + 1)}</div>
      <div class="chop-track">
        <div class="chop-zone" style="left:${(chopState.zoneCenter - chopState.zoneHalf) * 100}%;width:${zw}%"></div>
        <div class="chop-zone-core" style="left:${(chopState.zoneCenter - chopState.coreHalf) * 100}%;width:${cw}%"></div>
        <div class="chop-knife" style="left:0%"></div>
      </div>
      <div class="chop-verdict"></div>`;
    chopState.knife = stage.querySelector('.chop-knife');
    chopState.verdictEl = stage.querySelector('.chop-verdict');
  };

  const mountChop = () => {
    chopState = {
      cut: 0,
      t: 0,
      cutStartT: 0,
      cutDur: 1.12,
      zoneCenter: 0.5,
      zoneHalf: 0.075,
      coreHalf: 0.028,
      points: 0,
      verdict: '',
      verdictT: 0,
      knife: null,
      verdictEl: null,
    };
    chopSetupCut(0);
  };

  const chopStrike = () => {
    if (!chopState || phase !== 'move' || chopState.verdict !== '') return;
    const pos = clamp(chopState.t / chopState.cutDur, 0, 1);
    const dist = Math.abs(pos - chopState.zoneCenter);
    let verdict: string;
    if (dist <= chopState.coreHalf) {
      chopState.points += 2;
      verdict = copy.minigames.chop.perfect;
    } else if (dist <= chopState.zoneHalf) {
      chopState.points += 1;
      verdict = copy.minigames.chop.good;
    } else {
      verdict = copy.minigames.chop.miss;
    }
    cb.onSound(verdict === copy.minigames.chop.miss ? 'bad' : 'cut');
    chopState.verdict = verdict;
    chopState.verdictT = 0.4;
    if (chopState.verdictEl) chopState.verdictEl.textContent = verdict;
    // stop knife movement
    chopState.t = chopState.cutDur;
  };

  const chopUpdate = (dt: number) => {
    if (!chopState || phase !== 'move') return;
    if (chopState.verdict !== '') {
      chopState.verdictT -= dt;
      if (chopState.verdictT <= 0) {
        if (chopState.cut >= 2) {
          const pts = chopState.points;
          const stars = pts >= 5 ? 3 : pts >= 3 ? 2 : 1;
          finish(stars, copy.minigames.chop.done(stars));
        } else {
          chopSetupCut(chopState.cut + 1);
        }
      }
      return;
    }
    chopState.t += dt;
    const pos = chopState.t / chopState.cutDur;
    if (chopState.knife) chopState.knife.style.left = `${clamp(pos, 0, 1) * 100}%`;
    if (pos >= 1.04) {
      // automatic miss at the end of the pass
      chopState.verdict = copy.minigames.chop.miss;
      chopState.verdictT = 0.3;
      if (chopState.verdictEl) chopState.verdictEl.textContent = copy.minigames.chop.miss;
      if (chopState.knife) chopState.knife.style.left = '100%';
      cb.onSound('bad');
    }
  };

  // -----------------------------------------------------------------
  // Grind
  // -----------------------------------------------------------------
  let grindState: {
    t: number;
    progress: number;
    samples: number;
    errorSum: number;
    pointerActive: boolean;
    pointerUsed: boolean;
    pointerInside: boolean;
    lastPX: number;
    lastPY: number;
    moved: number;
    dot: HTMLElement | null;
    fill: HTMLElement | null;
  } | null = null;

  const mountGrind = () => {
    grindState = {
      t: 0,
      progress: 0,
      samples: 0,
      errorSum: 0,
      pointerActive: false,
      pointerUsed: false,
      pointerInside: false,
      lastPX: 0,
      lastPY: 0,
      moved: 0,
      dot: null,
      fill: null,
    };
    stage.innerHTML = `
      <div class="grind-ring"><div class="grind-ring-inner"></div></div>
      <div class="grind-center-label">${copy.minigames.grind.progress}</div>
      <div class="grind-dot"></div>
      <div class="grind-progress"><div class="grind-progress-fill"></div></div>`;
    grindState.dot = stage.querySelector('.grind-dot');
    grindState.fill = stage.querySelector('.grind-progress-fill');
    positionGrindDot(0.5, 0.5);
  };

  const positionGrindDot = (nx: number, ny: number) => {
    if (!grindState?.dot) return;
    grindState.dot.style.left = `${50 + (nx - 0.5) * 60}%`;
    grindState.dot.style.top = `${50 + (ny - 0.5) * 60}%`;
  };

  const stagePoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = stage.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const grindPointerMove = (clientX: number, clientY: number) => {
    if (!grindState || phase !== 'move') return;
    const rect = stage.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const p = stagePoint(clientX, clientY);
    const dx = p.x - cx;
    const dy = p.y - cy;
    const ringR = Math.min(rect.width, rect.height) * 0.36 + 8;
    const dist = Math.hypot(dx, dy);
    const nxp = clamp(p.x / Math.max(1, rect.width), 0, 1);
    const nyp = clamp(p.y / Math.max(1, rect.height), 0, 1);
    positionGrindDot(nxp, nyp);
    if (!grindState.pointerActive) return;
    const movedPx = Math.hypot(clientX - grindState.lastPX, clientY - grindState.lastPY);
    grindState.lastPX = clientX;
    grindState.lastPY = clientY;
    if (movedPx > 0.4) {
      grindState.pointerUsed = true;
      grindState.moved += movedPx;
      const ratio = dist / ringR;
      const err = Math.abs(ratio - 0.62);
      grindState.errorSum += err;
      grindState.samples += 1;
    }
  };

  const grindUpdate = (dt: number) => {
    if (!grindState || phase !== 'move') return;
    grindState.t += dt;
    if (grindState.pointerActive && grindState.pointerUsed) {
      grindState.progress += dt / 4.2;
    } else if (spaceHeld) {
      grindState.progress += dt / 6.0;
    }
    grindState.progress = clamp(grindState.progress, 0, 1);
    if (grindState.fill) grindState.fill.style.width = `${grindState.progress * 100}%`;
    if (grindState.progress >= 1) {
      let stars = 1;
      if (grindState.pointerUsed && grindState.samples > 4) {
        const err = grindState.errorSum / grindState.samples;
        stars = err < 0.16 ? 3 : err < 0.34 ? 2 : 1;
      }
      finish(stars, copy.minigames.grind.done(stars));
    } else if (grindState.t >= 15) {
      finish(1, copy.minigames.grind.done(1));
    }
  };

  // -----------------------------------------------------------------
  // Press
  // -----------------------------------------------------------------
  let pressState: {
    half: number;
    fill: number;
    holding: boolean;
    scores: number[];
    verdict: string;
    verdictT: number;
    doneAll: boolean;
    fillEl: HTMLElement | null;
    verdictEl: HTMLElement | null;
    halfEl: HTMLElement | null;
    t: number;
  } | null = null;
  let pressBand = { center: 0.62, half: 0.09, core: 0.04 };

  const pressBandValues = () => {
    const center = 0.6 + Math.random() * 0.06;
    const half = widen(0.085);
    const core = widen(0.032);
    return { center, half, core };
  };

  const mountPress = () => {
    pressBand = pressBandValues();
    pressState = {
      half: 0,
      fill: 0,
      holding: false,
      scores: [],
      verdict: '',
      verdictT: 0,
      doneAll: false,
      fillEl: null,
      verdictEl: null,
      halfEl: null,
      t: 0,
    };
    drawPressStage();
  };

  const drawPressStage = () => {
    if (!pressState) return;
    const band = pressBand;
    const lo = clamp(band.center - band.half, 0, 1);
    const hi = clamp(band.center + band.half, 0, 1);
    const clo = clamp(band.center - band.core, 0, 1);
    const chi = clamp(band.center + band.core, 0, 1);
    stage.innerHTML = `
      <div class="press-juice-label">${copy.minigames.press.squeeze}</div>
      <div class="press-half-label"></div>
      <div class="press-track">
        <div class="press-band" style="top:${(1 - hi) * 100}%;height:${(hi - lo) * 100}%"></div>
        <div class="press-band-core" style="top:${(1 - chi) * 100}%;height:${(chi - clo) * 100}%"></div>
        <div class="press-fill" style="height:0%"></div>
      </div>
      <div class="press-line" style="top:0%;display:none"></div>`;
    pressState.fillEl = stage.querySelector('.press-fill');
    pressState.verdictEl = stage.querySelector('.press-half-label');
    if (pressState.verdictEl) pressState.verdictEl.textContent = copy.minigames.press.half(pressState.half + 1);
  };

  const pressRelease = () => {
    if (!pressState || phase !== 'move' || !pressState.holding || pressState.verdictT > 0 || pressState.scores.length >= 2) return;
    pressState.holding = false;
    const band = pressBand;
    const fill = pressState.fill;
    if (fill < band.center - band.half) {
      // Too early: allow another squeeze on this half.
      pressState.verdict = copy.minigames.press.early;
      pressState.verdictT = 0.55;
      if (pressState.verdictEl) pressState.verdictEl.textContent = copy.minigames.press.early;
      pressState.fill = 0;
      if (pressState.fillEl) pressState.fillEl.style.height = '0%';
      cb.onSound('bad');
      return;
    }
    let score: number;
    if (Math.abs(fill - band.center) <= band.core) {
      score = 3;
      pressState.verdict = copy.minigames.press.good;
    } else if (fill <= band.center + band.half) {
      score = 2;
      pressState.verdict = copy.minigames.press.good;
    } else {
      score = 1;
      pressState.verdict = copy.minigames.press.over;
    }
    cb.onSound('squeeze');
    pressState.scores.push(score);
    pressState.verdictT = 0.55;
    if (pressState.verdictEl) pressState.verdictEl.textContent = pressState.verdict;
  };

  const pressUpdate = (dt: number) => {
    if (!pressState || phase !== 'move') return;
    pressState.t += dt;
    if (pressState.scores.length >= 2) {
      pressState.verdictT -= dt;
      if (pressState.verdictT <= 0) {
        const avg = (pressState.scores[0] + pressState.scores[1]) / 2;
        const stars = clamp(Math.round(avg), 1, 3);
        finish(stars, copy.minigames.press.done(stars));
      }
      return;
    }
    if (pressState.verdictT > 0) {
      pressState.verdictT -= dt;
      if (pressState.verdictT <= 0) {
        pressState.verdict = '';
        if (pressState.scores.length === 1) {
          pressState.half = 1;
          pressState.fill = 0;
          pressBand = pressBandValues();
          drawPressStage();
        } else if (pressState.verdictEl) {
          pressState.verdictEl.textContent = copy.minigames.press.half(pressState.half + 1);
        }
      }
      return;
    }
    if (pressState.holding) {
      pressState.fill = clamp(pressState.fill + dt / 0.95, 0, 1);
      if (pressState.fillEl) pressState.fillEl.style.height = `${pressState.fill * 100}%`;
    }
    if (pressState.t >= 16) {
      finish(1, copy.minigames.press.done(1));
    }
  };

  // -----------------------------------------------------------------
  // Brew
  // -----------------------------------------------------------------
  let brewState: {
    t: number;
    passes: number;
    marker: HTMLElement | null;
    resultEl: HTMLElement | null;
    bandLo: number;
    bandHi: number;
    coreLo: number;
    coreHi: number;
    passDur: number;
  } | null = null;

  const mountBrew = () => {
    const bandHalf = 0.17;
    const coreHalf = 0.055;
    brewState = {
      t: 0,
      passes: 2,
      marker: null,
      resultEl: null,
      bandLo: 0.5 - bandHalf,
      bandHi: 0.5 + bandHalf,
      coreLo: 0.5 - coreHalf,
      coreHi: 0.5 + coreHalf,
      passDur: 1.22,
    };
    stage.innerHTML = `
      <div class="brew-label">${copy.brewGame.title}</div>
      <div class="brew-track">
        <div class="brew-zone brew-zone-left" style="left:0%;width:${brewState.bandLo * 100}%"></div>
        <div class="brew-zone brew-zone-center" style="left:${brewState.bandLo * 100}%;width:${(brewState.bandHi - brewState.bandLo) * 100}%"></div>
        <div class="brew-zone-core" style="left:${brewState.coreLo * 100}%;width:${(brewState.coreHi - brewState.coreLo) * 100}%"></div>
        <div class="brew-zone brew-zone-right" style="left:${brewState.bandHi * 100}%;width:${(1 - brewState.bandHi) * 100}%"></div>
      </div>
      <div class="brew-marker" style="left:0%"></div>
      <div class="brew-result"></div>`;
    brewState.marker = stage.querySelector('.brew-marker');
    brewState.resultEl = stage.querySelector('.brew-result');
  };

  const brewPos = (): number => {
    if (!brewState) return 0;
    const total = brewState.passDur * 2;
    const t = clamp(brewState.t, 0, total);
    if (t <= brewState.passDur) {
      return t / brewState.passDur;
    }
    return 1 - (t - brewState.passDur) / brewState.passDur;
  };

  const brewStrike = () => {
    if (!brewState || phase !== 'move') return;
    const pos = brewPos();
    const d = Math.abs(pos - 0.5);
    const bandHalf = brewState.bandHi - 0.5;
    const coreHalf = brewState.coreHi - 0.5;
    if (d <= bandHalf) {
      const stars = d <= coreHalf ? 3 : 2;
      cb.onSound('pour');
      finish(stars, copy.brewGame.done(stars));
    } else {
      cb.onSound('bad');
    }
  };

  const brewUpdate = (dt: number) => {
    if (!brewState || phase !== 'move') return;
    brewState.t += dt;
    const total = brewState.passDur * 2;
    const pos = brewPos();
    if (brewState.marker) brewState.marker.style.left = `${pos * 100}%`;
    if (brewState.t >= total) {
      if (brewState.resultEl) brewState.resultEl.textContent = copy.brewGame.oversteeped(1);
      cb.onSound('bad');
      finish(1, copy.brewGame.oversteeped(1));
    }
  };

  // -----------------------------------------------------------------
  // Input wiring
  // -----------------------------------------------------------------
  const primaryDown = () => {
    if (kind === 'chop') chopStrike();
    else if (kind === 'brew') brewStrike();
          else if (kind === 'press') {
      if (pressState && phase === 'move' && pressState.scores.length < 2 && pressState.verdictT <= 0) {
        pressState.holding = true;
      }
    } else if (kind === 'grind') {
      if (grindState) grindState.pointerActive = true;
    }
  };
  const primaryUp = () => {
    if (kind === 'press') pressRelease();
    else if (kind === 'grind') {
      if (grindState) grindState.pointerActive = false;
    }
  };

  const onStagePointerDown = (e: PointerEvent) => {
    if (dead || phase !== 'move') return;
    e.preventDefault();
    try {
      stage.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (kind === 'grind' && grindState) {
      grindState.lastPX = e.clientX;
      grindState.lastPY = e.clientY;
      grindState.pointerActive = true;
      grindState.pointerUsed = false;
      grindPointerMove(e.clientX, e.clientY);
    } else {
      primaryDown();
    }
  };
  const onStagePointerMove = (e: PointerEvent) => {
    if (kind === 'grind') grindPointerMove(e.clientX, e.clientY);
  };
  const onStagePointerUp = (e: PointerEvent) => {
    if (dead) return;
    if (kind === 'grind') {
      if (grindState) grindState.pointerActive = false;
    } else if (kind === 'press') {
      primaryUp();
    }
    try {
      stage.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };
  const onWindowPointerUp = () => {
    if (kind === 'press') primaryUp();
    if (kind === 'grind' && grindState) grindState.pointerActive = false;
  };
  stage.addEventListener('pointerdown', onStagePointerDown);
  stage.addEventListener('pointermove', onStagePointerMove);
  stage.addEventListener('pointerup', onStagePointerUp);
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', onWindowPointerUp);

  // -----------------------------------------------------------------
  // Mount & loop
  // -----------------------------------------------------------------
  if (kind === 'chop') mountChop();
  else if (kind === 'grind') mountGrind();
  else if (kind === 'press') mountPress();
  else mountBrew();

  const update = (now: number) => {
    if (dead) return;
    if (!last) last = now;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (phase === 'move') {
      if (kind === 'chop') chopUpdate(dt);
      else if (kind === 'grind') grindUpdate(dt);
      else if (kind === 'press') pressUpdate(dt);
      else brewUpdate(dt);
    }
    if (!dead) raf = requestAnimationFrame(update);
  };
  raf = requestAnimationFrame(update);

  return {
    destroy() {
      if (dead) return;
      dead = true;
      cancelAnimationFrame(raf);
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      stage.removeEventListener('pointerdown', onStagePointerDown);
      stage.removeEventListener('pointermove', onStagePointerMove);
      stage.removeEventListener('pointerup', onStagePointerUp);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
      clearStage();
    },
  };
}
