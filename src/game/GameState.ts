/**
 * GameStateManager — top-level game state for Nil Rider.
 *
 * Extended to pass through full PlayerState including heading, slope, etc.
 */

import type { hyperpoint } from '../math/hyperpoint';
import { hypot_d } from '../math/operations';
import { allLevels } from '../data/levels';
import { eGoalResult } from '../data/goals';
import type { CheckerParam, Goal } from '../data/goals';
import type { LevelData } from '../data/levels';
import { GamePhase, GoalStatus } from './types';
import type { GameState, GoalResult, InputState } from './types';
import { InputManager } from './InputManager';
import { Player } from './Player';

const MAX_TILE_OFFSET_TRIES = 8;
const OFFSET_STEP = 0.5;

export class GameStateManager {
  inputManager: InputManager;
  player: Player;

  phase: GamePhase = GamePhase.Playing;
  currentLevelIndex = 0;
  level: LevelData | null = null;

  timer = 0;
  collectedTriangles = 0;
  triangleCount = 0;
  trianglePositions: [number, number][] = [];
  goalResults: GoalResult[] = [];
  reversals = 0;
  steppedDisplay = false;

  constructor() {
    this.inputManager = new InputManager();
    this.player = new Player();
  }

  loadLevel(levelIndex: number): void {
    this.currentLevelIndex = levelIndex;
    this.level = allLevels[levelIndex];

    this.player.loadLevel(this.level);

    this.timer = 0;
    this.collectedTriangles = 0;
    this.phase = GamePhase.Playing;
    this.reversals = 0;

    this.trianglePositions = this.computeTrianglePositions(this.level);
    this.triangleCount = this.trianglePositions.length;

    this.goalResults = this.level.goals.map((goal, i) => ({
      index: i,
      color: goal.color,
      description: goal.desc,
      status: GoalStatus.None,
      stars: 0,
    }));
  }

  update(dt: number, input: InputState): void {
    if (this.phase !== GamePhase.Playing || !this.level) return;

    if (input.restart) {
      this.loadLevel(this.currentLevelIndex);
      return;
    }

    // 1. Update player physics (computes slope & advances timer internally)
    this.player.update(input, dt, this.level);
    this.timer = this.player.timer;

    // 3. Check for triangle collection
    this.checkTriangleCollection();

    // 4. Check for reversals
    this.detectReversals();

    // 5. Evaluate goals
    this.evaluateGoals();
  }

  private checkTriangleCollection(): void {
    const px = this.player.position[0];
    const py = this.player.position[1];
    for (let i = 0; i < this.trianglePositions.length; i++) {
      if (this.collectedTriangles & (1 << i)) continue;
      const [tx, ty] = this.trianglePositions[i];
      const dx = px - tx;
      const dy = py - ty;
      if (dx * dx + dy * dy < 0.25) {
        this.collectedTriangles |= (1 << i);
        this.player.collectedTriangles = this.collectedTriangles;
      }
    }
  }

  private detectReversals(): void {
    const vel = this.player.vel;
    const prevVel = Math.sqrt(
      this.player.prevVelocity[0] ** 2 +
      this.player.prevVelocity[1] ** 2 +
      this.player.prevVelocity[2] ** 2,
    );
    if (prevVel > 0.01 && vel > 0.01) {
      const prevDot = dot_d(3, this.player.prevVelocity, this.player.refDir);
      const currDot = this.player.flyvel[0] * this.player.refDir[0] +
        this.player.flyvel[1] * this.player.refDir[1] +
        this.player.flyvel[2] * this.player.refDir[2];
      if ((prevDot >= 0) !== (currDot >= 0)) {
        this.reversals++;
      }
    }
  }

  private computeTrianglePositions(level: LevelData): [number, number][] {
    const { mapTiles, minx, maxx, miny, maxy } = level;
    if (!mapTiles || mapTiles.length === 0) return [];

    const rows = mapTiles.length;
    const cols = mapTiles[0].length;
    const positions: [number, number][] = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (mapTiles[r][c] === '*') {
          const pt = this.player.mappt(level, c + 0.5, r + 0.5);
          positions.push([pt[0], pt[1]]);
        }
      }
    }

    // Fallback if no '*' tiles in layout
    if (positions.length === 0 && level.goals.length > 0) {
      const N = level.goals.length;
      for (let i = 0; i < N; i++) {
        const t = (i + 1) / (N + 1);
        const wx = minx + (maxx - minx) * t;
        const wy = miny + (maxy - miny) * t;
        positions.push([wx, wy]);
      }
    }

    return positions;
  }

  private isTileEmpty(x: number, y: number, level: LevelData): boolean {
    const { minx, maxx, miny, maxy, mapTiles } = level;
    if (!mapTiles || mapTiles.length === 0) return false;

    const rows = mapTiles.length;
    const cols = mapTiles[0].length;
    const rangeX = maxx - minx;
    if (rangeX === 0) return false;

    const nx = (x - minx) / rangeX;
    let ny: number;
    if (miny <= maxy) {
      ny = (y - miny) / (maxy - miny);
    } else {
      ny = (y - maxy) / (miny - maxy);
    }

    const col = Math.floor(nx * cols);
    const row = Math.floor(ny * rows);

    if (col < 0 || col >= cols || row < 0 || row >= rows) return true;
    return mapTiles[row][col] === ' ';
  }

  private distToStart(x: number, y: number, sx: number, sy: number): number {
    const dx = x - sx;
    const dy = y - sy;
    return Math.sqrt(dx * dx + dy * dy);
  }

  private evaluateGoals(): void {
    if (!this.level) return;

    const vel = hypot_d(3, this.player.flyvel);

    const param: CheckerParam = {
      t: {
        timer: this.timer,
        collected_triangles: this.collectedTriangles,
        vel,
        on_surface: this.player.onSurface,
        where: [...this.player.position] as [number, number, number, number],
      },
      l: {
        triangles: new Array(this.triangleCount),
      },
      rev: this.reversals,
    };

    let anyFailed = false;
    let allDone = true;

    for (let i = 0; i < this.level.goals.length; i++) {
      const goal = this.level.goals[i];
      const resultCode = goal.check(param);

      if (resultCode === eGoalResult.grFailed) {
        this.goalResults[i] = {
          index: i, color: goal.color, description: goal.desc,
          status: GoalStatus.Failed, stars: 0,
        };
        anyFailed = true;
      } else if (resultCode === eGoalResult.grSuccess) {
        const starCount = goal.sa(this.timer);
        this.goalResults[i] = {
          index: i, color: goal.color, description: goal.desc,
          status: GoalStatus.Success, stars: starCount,
        };
      } else {
        allDone = false;
      }
    }

    if (anyFailed) {
      this.phase = GamePhase.Lost;
    } else if (allDone && this.level.goals.length > 0) {
      this.phase = GamePhase.Won;
    }
  }

  getState(): GameState {
    const goalResults = this.goalResults;
    const totalStars = goalResults.reduce((sum, r) => sum + (r ? r.stars : 0), 0);

    return {
      phase: this.phase,
      currentLevelIndex: this.currentLevelIndex,
      level: this.level,
      player: this.player.getState(),
      triangleCount: this.triangleCount,
      trianglePositions: this.trianglePositions.map(p => [p[0], p[1]] as [number, number]),
      reversals: this.reversals,
      goalResults,
      stars: totalStars,
      steppedDisplay: this.steppedDisplay,
    };
  }
}

// Helper needed for reversal detection
function dot_d(dims: number, a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < dims; i++) sum += a[i] * b[i];
  return sum;
}
