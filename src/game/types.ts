/**
 * Shared game types for Nil Rider web port.
 *
 * Extended to match the C++ timestamp/level types exactly.
 */

import type { hyperpoint } from '../math/hyperpoint';
import type { LevelData } from '../data/levels';

// ─── Game phase ────────────────────────────────────────────────────

export const GamePhase = {
  Menu: 'menu',
  Playing: 'playing',
  Won: 'won',
  Lost: 'lost',
  Paused: 'paused',
  LevelSelect: 'level-select',
} as const;

export type GamePhase = (typeof GamePhase)[keyof typeof GamePhase];

// ─── Player state (matches C++ timestamp struct) ───────────────────

export interface PlayerState {
  /** Position in Nil world coordinates [x, y, z, 1] */
  position: hyperpoint;
  /** Current heading angle (radians) */
  headingAngle: number;
  /** Current velocity magnitude (units/sec) */
  vel: number;
  /** Circpos — wheel rotation state */
  circpos: number;
  /** Current slope angle (radians) */
  slope: number;
  /** Slope used at surface state change (for smoothing) */
  chgSlope: number;
  /** Current slope used by graphics */
  gfxSlope: number;
  /** Surface pointer (string id of current sublevel, or '') */
  onSurfaceLevel: string;
  /** When did we leave/enter surface? for smoothing gfxSlope */
  sstime: number;
  /** Velocity vector when airborne */
  flyvel: hyperpoint;
  /** How fast wheels rotate when airborne */
  circvel: number;
  /** Last time gfxSlope was computed */
  lastDraw: number;
  /** Timer in seconds */
  timer: number;
  /** Collected triangles bitmask */
  collectedTriangles: number;
  /** Completed goals bitmask */
  goals: number;
  /** Failed goals bitmask */
  failed: number;
  /** Planning spline parameter (unused in manual) */
  t: number;
  /** Whether player is on a surface */
  onSurface: boolean;
  /**
   * Time of last trampoline bounce (C++ timestamp::last_tramp).
   * Optional: old snapshots (pre-tramp-field) omit it; applyState defaults to -100.
   */
  lastTramp?: number;
  /**
   * Heading angle at the moment of last trampoline (C++ timestamp::tramp_head).
   * Optional for the same reason; applyState defaults to 0.
   */
  trampHead?: number;
}

// ─── Input state ───────────────────────────────────────────────────

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  cameraUp: boolean;
  cameraDown: boolean;
  fineControl: boolean;
  pause: boolean;
  reverseTime: boolean;
  restart: boolean;
  menu: boolean;
  select: boolean;
  /** Jump (Space) — first-person walker mode */
  jump: boolean;
  anyKey: boolean;
}

// ─── Goal result ───────────────────────────────────────────────────

export const GoalStatus = {
  None: 0,
  Success: 1,
  Failed: 2,
} as const;

export type GoalStatus = (typeof GoalStatus)[keyof typeof GoalStatus];

export interface GoalResult {
  index: number;
  color: number;
  description: string;
  status: GoalStatus;
  stars: number;
}

// ─── Game state (top-level) ────────────────────────────────────────

export interface GameState {
  phase: GamePhase;
  currentLevelIndex: number;
  level: LevelData | null;
  player: PlayerState;
  /** Total triangle count for current level */
  triangleCount: number;
  /** Triangle pickup positions */
  trianglePositions: [number, number][];
  /** Number of direction reversals */
  reversals: number;
  /** Results per goal */
  goalResults: GoalResult[];
  /** Overall star count for this attempt */
  stars: number;
  /** Stepped/blocky display mode */
  steppedDisplay: boolean;
  /** First-person walker mode (F key) */
  fpsMode: boolean;
}

// ─── Save data ─────────────────────────────────────────────────────

export interface SaveData {
  /** Per-level star ratings (max 3 per level) */
  levelStars: number[];
  /** Unlocked level indices */
  unlockedLevels: number[];
  /** Best times per level */
  bestTimes: (number | null)[];
}
