/**
 * PlanningEngine — Ghost replay recording & playback engine matching C++ Nil Rider.
 *
 * References:
 *   - ghost struct & ghosts vector in nilrider.h (lines 131-135)
 *   - replay playback in nilrider.cpp (lines 78-96)
 *
 * Records player history frame-by-frame on level completion, and provides ghost state
 * trajectory interpolation for rendering ghost unicycles alongside the player.
 */

import type { PlayerState } from './types';

export interface GhostReplay {
  id: string;
  levelIndex: number;
  history: PlayerState[];
  color: number;
}

export class PlanningEngine {
  private ghosts: GhostReplay[] = [];
  private currentHistory: PlayerState[] = [];

  recordFrame(state: PlayerState): void {
    this.currentHistory.push({ ...state, position: [...state.position] });
  }

  saveRun(levelIndex: number, colorHex = 0x80808080): void {
    if (this.currentHistory.length === 0) return;
    this.ghosts.push({
      id: `ghost_${Date.now()}`,
      levelIndex,
      history: [...this.currentHistory],
      color: colorHex,
    });
    this.currentHistory = [];
  }

  clearCurrentRun(): void {
    this.currentHistory = [];
  }

  /**
   * Get ghost player state at given timer for levelIndex.
   */
  getGhostState(levelIndex: number, timer: number): PlayerState | null {
    const levelGhosts = this.ghosts.filter(g => g.levelIndex === levelIndex);
    if (levelGhosts.length === 0) return null;

    const ghost = levelGhosts[0];
    const history = ghost.history;
    if (history.length === 0) return null;

    // Binary search for closest frame by timer
    let low = 0;
    let high = history.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (history[mid].timer < timer) low = mid + 1;
      else high = mid;
    }

    return history[low];
  }
}
