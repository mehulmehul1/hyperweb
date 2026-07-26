/**
 * SaveData interface — matches src/game/types.ts once that file exists.
 * Duplicated here to avoid cross-module coupling during bootstrap.
 */
export interface SaveData {
  /** Star rating per level (0 = not played, 1–3). 14 elements. */
  levelStars: number[];
  /** Indices of unlocked levels. Always includes 0. */
  unlockedLevels: number[];
  /** Best completion time per level in seconds, or null if never completed. 14 elements. */
  bestTimes: (number | null)[];
}

const STORAGE_KEY = 'nilrider_save';
const LEVEL_COUNT = 14;

function defaultSaveData(): SaveData {
  return {
    levelStars: Array.from({ length: LEVEL_COUNT }, () => 0),
    unlockedLevels: Array.from({ length: LEVEL_COUNT }, (_, i) => i),
    bestTimes: Array.from({ length: LEVEL_COUNT }, () => null),
  };
}

function isStorageAvailable(): boolean {
  try {
    const key = '__storage_test__';
    localStorage.setItem(key, '1');
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export class SaveManager {
  private memoryCache: SaveData | null = null;
  private storageAvailable: boolean;

  constructor() {
    this.storageAvailable = isStorageAvailable();
  }

  /** Serialize data to JSON and persist to localStorage. */
  save(data: SaveData): void {
    this.memoryCache = data;
    if (!this.storageAvailable) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Storage full or blocked — data still lives in memoryCache
    }
  }

  /** Read persisted data, parse, and return. Falls back to defaults. */
  load(): SaveData {
    if (this.memoryCache) return this.memoryCache;

    if (!this.storageAvailable) {
      this.memoryCache = defaultSaveData();
      return this.memoryCache;
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        this.memoryCache = defaultSaveData();
        return this.memoryCache;
      }
      const parsed = JSON.parse(raw) as SaveData;
      // Validate shape — if corrupted, reset
      if (
        !Array.isArray(parsed.levelStars) ||
        parsed.levelStars.length !== LEVEL_COUNT ||
        !Array.isArray(parsed.unlockedLevels) ||
        !Array.isArray(parsed.bestTimes) ||
        parsed.bestTimes.length !== LEVEL_COUNT
      ) {
        this.memoryCache = defaultSaveData();
        return this.memoryCache;
      }
      // Ensure all levels unlocked
      parsed.unlockedLevels = Array.from({ length: LEVEL_COUNT }, (_, i) => i);
      this.memoryCache = parsed;
      return this.memoryCache;
    } catch {
      this.memoryCache = defaultSaveData();
      return this.memoryCache;
    }
  }

  /** Unlock a level by index if not already unlocked. */
  unlockLevel(index: number): SaveData {
    const data = this.load();
    if (!data.unlockedLevels.includes(index)) {
      data.unlockedLevels.push(index);
    }
    this.save(data);
    return data;
  }

  /**
   * Set star rating for a level — keeps the higher of current and new.
   * Returns the updated data.
   */
  setStars(levelIndex: number, stars: number): SaveData {
    const data = this.load();
    if (levelIndex >= 0 && levelIndex < LEVEL_COUNT) {
      data.levelStars[levelIndex] = Math.max(data.levelStars[levelIndex], stars);
    }
    this.save(data);
    return data;
  }

  /**
   * Set best time for a level — keeps the lower (faster) time.
   * Pass `null` to clear. Returns the updated data.
   */
  setBestTime(levelIndex: number, time: number | null): SaveData {
    const data = this.load();
    if (levelIndex >= 0 && levelIndex < LEVEL_COUNT) {
      if (time === null) {
        data.bestTimes[levelIndex] = null;
      } else {
        const current = data.bestTimes[levelIndex];
        if (current === null || time < current) {
          data.bestTimes[levelIndex] = time;
        }
      }
    }
    this.save(data);
    return data;
  }

  /** Clear all persisted save data and reset in-memory cache. */
  reset(): void {
    this.memoryCache = null;
    if (!this.storageAvailable) return;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Silently ignore
    }
  }
}
