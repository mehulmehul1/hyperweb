/**
 * SaveManager — localStorage persistence + upstream NilRider v2.0 text import/export.
 */

import { allLevels } from '../data/levels';
import type { LevelData } from '../data/levels';
import type { LevelInstance } from '../game/LevelInstance';
import type { hyperpoint } from '../math/hyperpoint';
import { loadAllGhosts } from './ghosts';
import type { Ghost, ManualReplay, PlanReplay } from './replay';
import { myScheme } from './replay';
import { parseSave, serializeSave } from './SaveFile';
import type { LevelSaveData, SaveFileData } from './SaveFile';

export interface SaveData {
  /** Star rating per level (0 = not played, 1–3). 14 elements. */
  levelStars: number[];
  /** Indices of unlocked levels. Always includes 0. */
  unlockedLevels: number[];
  /** Best completion time per level in seconds, or null if never completed. 14 elements. */
  bestTimes: (number | null)[];
}

const STORAGE_KEY = 'nilrider_save';
const TEXT_STORAGE_KEY = 'nilrider_save_v2_text';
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

function ensureLevelSaveEntry(data: SaveFileData, level: LevelData): LevelSaveData {
  let entry = data.levels.find((l) => l.level.name === level.name);
  if (!entry) {
    const zero = level.goals.map(() => 0);
    entry = {
      level,
      records: [[...zero], [...zero]],
      manualReplays: [],
      planReplays: [],
    };
    data.levels.push(entry);
  }
  return entry;
}

export class SaveManager {
  private memoryCache: SaveData | null = null;
  private canonicalCache: SaveFileData | null = null;
  private storageAvailable: boolean;

  constructor() {
    this.storageAvailable = isStorageAvailable();
  }

  save(data: SaveData): void {
    this.memoryCache = data;
    if (!this.storageAvailable) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Storage full or blocked — data still lives in memoryCache
    }
  }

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
      parsed.unlockedLevels = Array.from({ length: LEVEL_COUNT }, (_, i) => i);
      this.memoryCache = parsed;
      return this.memoryCache;
    } catch {
      this.memoryCache = defaultSaveData();
      return this.memoryCache;
    }
  }

  unlockLevel(index: number): SaveData {
    const data = this.load();
    if (!data.unlockedLevels.includes(index)) {
      data.unlockedLevels.push(index);
    }
    this.save(data);
    return data;
  }

  setStars(levelIndex: number, stars: number): SaveData {
    const data = this.load();
    if (levelIndex >= 0 && levelIndex < LEVEL_COUNT) {
      data.levelStars[levelIndex] = Math.max(data.levelStars[levelIndex], stars);
    }
    this.save(data);
    return data;
  }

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

  reset(): void {
    this.memoryCache = null;
    this.canonicalCache = null;
    if (!this.storageAvailable) return;
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(TEXT_STORAGE_KEY);
    } catch {
      // Silently ignore
    }
  }

  // ─── Canonical NilRider v2.0 text save/load ───────────────────

  loadCanonical(levels: LevelData[] = allLevels): SaveFileData {
    if (this.canonicalCache) return this.canonicalCache;
    if (this.storageAvailable) {
      try {
        const raw = localStorage.getItem(TEXT_STORAGE_KEY);
        if (raw) {
          this.canonicalCache = parseSave(raw, levels);
          return this.canonicalCache;
        }
      } catch {
        // Fall through to empty canonical state
      }
    }
    this.canonicalCache = { version: '2.0', levels: [], warnings: [] };
    return this.canonicalCache;
  }

  saveCanonical(data: SaveFileData): string {
    this.canonicalCache = data;
    const text = serializeSave(data);
    if (this.storageAvailable) {
      try {
        localStorage.setItem(TEXT_STORAGE_KEY, text);
      } catch {
        // Ignore storage errors
      }
    }
    return text;
  }

  exportSaveText(levels: LevelData[] = allLevels): string {
    return serializeSave(this.loadCanonical(levels));
  }

  importSaveText(text: string, levels: LevelData[] = allLevels): SaveFileData {
    const parsed = parseSave(text, levels);
    this.saveCanonical(parsed);
    return parsed;
  }

  getLevelSave(level: LevelData): LevelSaveData | undefined {
    return this.loadCanonical().levels.find((l) => l.level.name === level.name);
  }

  syncInstanceFromCanonical(inst: LevelInstance): LevelSaveData | undefined {
    const entry = this.getLevelSave(inst.data);
    if (!entry) return undefined;

    const goalCount = inst.data.goals.length;
    inst.records = [
      Array.from({ length: goalCount }, (_, i) => entry.records[0]?.[i] ?? 0),
      Array.from({ length: goalCount }, (_, i) => entry.records[1]?.[i] ?? 0),
    ];
    return entry;
  }

  recordInstanceGoal(inst: LevelInstance, gid: number, score: number, planningMode: 0 | 1): void {
    inst.recordGoal(gid, score, planningMode);
    const data = this.loadCanonical();
    const entry = ensureLevelSaveEntry(data, inst.data);
    entry.records[0] = [...inst.records[0]];
    entry.records[1] = [...inst.records[1]];
    this.saveCanonical(data);
  }

  appendManualReplay(level: LevelData, replay: ManualReplay): void {
    const data = this.loadCanonical();
    const entry = ensureLevelSaveEntry(data, level);
    entry.manualReplays.push({
      ...replay,
      cs: { ...replay.cs },
      headings: replay.headings.map((h) => [h[0], h[1]] as [number, number]),
    });
    this.saveCanonical(data);
  }

  appendPlanReplay(level: LevelData, replay: PlanReplay): void {
    const data = this.loadCanonical();
    const entry = ensureLevelSaveEntry(data, level);
    entry.planReplays.push({
      name: replay.name || 'plan',
      cs: { ...myScheme, ...replay.cs },
      plan: replay.plan.map((pt) => ({
        at: [...pt.at] as hyperpoint,
        vel: [...pt.vel] as hyperpoint,
      })),
    });
    this.saveCanonical(data);
  }

  loadGhostsForLevel(level: LevelData, wantPlan = true, wantManual = true): Ghost[] {
    const entry = this.getLevelSave(level);
    if (!entry) return [];
    return loadAllGhosts(level, entry.planReplays, entry.manualReplays, wantPlan, wantManual);
  }
}
