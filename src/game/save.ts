import type { GameState } from './types';
import { cloneState, normalizeState } from './state';

export const SAVE_KEY = 'tea-shop-simulator-save-v1';

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function canUseSave(): boolean {
  return storage() !== null;
}

export function saveState(state: GameState): boolean {
  const store = storage();
  if (!store) return false;
  try {
    const copy = cloneState(state);
    store.setItem(SAVE_KEY, JSON.stringify(copy));
    return true;
  } catch {
    return false;
  }
}

export function loadState(): GameState | null {
  const store = storage();
  if (!store) return null;
  try {
    const text = store.getItem(SAVE_KEY);
    if (!text) return null;
    return normalizeState(JSON.parse(text));
  } catch {
    return null;
  }
}

export function hasSave(): boolean {
  const store = storage();
  if (!store) return false;
  try {
    return store.getItem(SAVE_KEY) !== null;
  } catch {
    return false;
  }
}

export function clearSave(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(SAVE_KEY);
  } catch {
    // Ignore blocked storage.
  }
}

/** The game only saves outside an open day. */
export function isSaveSafe(state: Pick<GameState, 'phase'>): boolean {
  return state.phase === 'morning' || state.phase === 'summary';
}
