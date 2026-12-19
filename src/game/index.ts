/**
 * Game module barrel export for Nil Rider.
 *
 * Re-exports the three top-level game engine classes and all shared types
 * so consumers (main.ts, etc.) only need a single import path.
 */

export { InputManager } from './InputManager';
export { Player } from './Player';
export { GameStateManager } from './GameState';
export { LevelInstance } from './LevelInstance';

export { GamePhase, GoalStatus } from './types';
export type {
  GameState,
  PlayerState,
  InputState,
  GoalResult,
  SaveData,
} from './types';

export type { TriangleData, StatueData } from './LevelInstance';
