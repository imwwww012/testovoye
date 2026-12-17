import type { StateStorage } from 'zustand/middleware';

/** Ключ снимка в localStorage. */
export const SNAPSHOT_STORAGE_KEY = 'shop-game-snapshot';
/** Версия формата снимка (для persist/migrate). */
export const SNAPSHOT_VERSION = 1;

const memoryFallback = new Map<string, string>();

export function getLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Адаптер для Zustand persist: в браузере — localStorage,
 * при его отсутствии (SSR/тесты без полифила) — память процесса.
 */
export const snapshotStateStorage: StateStorage = {
  getItem: (name) => {
    const ls = getLocalStorage();
    if (ls) return ls.getItem(name);
    return memoryFallback.get(name) ?? null;
  },
  setItem: (name, value) => {
    const ls = getLocalStorage();
    if (ls) {
      ls.setItem(name, value);
      return;
    }
    memoryFallback.set(name, value);
  },
  removeItem: (name) => {
    const ls = getLocalStorage();
    if (ls) ls.removeItem(name);
    memoryFallback.delete(name);
  },
};

/** Полностью удаляет снимок из localStorage (и резервного хранилища). */
export function clearSnapshotStorage(): void {
  snapshotStateStorage.removeItem(SNAPSHOT_STORAGE_KEY);
}
