/**
 * Tests for the first-person walker mode (FpsController).
 * Run with: npx tsx src/game/__tests__/FpsController.test.ts
 * Deterministic tests only — synthetic flat 8x8 level.
 *
 * Note: Player.loadLevel() runs the C++ "start facing search" which rotates
 * headingAngle on flat levels, so tests pin headingAngle = 0 explicitly.
 */

import { describe, it, expect } from 'vitest';
import { FpsController } from '../FpsController';
import { Player } from '../Player';
import type { InputState } from '../types';
import type { LevelData } from '../../data/levels';

/**
 * Flat 8x8 synthetic level.
 * get_xy_f maps: col = floor(ilerp(0,8,h0)*8) = floor(h0),
 *                row = floor(ilerp(8,0,h1)*8) = floor(8 - h1).
 * Start = mappt(0.5, 0.5) -> (h0=0.5, h1=7.5) -> world (0.5, 7.5), row 0.
 * With yaw = 0 the walker moves toward +X.
 */
function makeLevel(rows: string[] = Array(8).fill('........')): LevelData {
  return {
    name: 'fps-test',
    hotkey: 'T',
    flags: 0,
    starsNeeded: 0,
    longdesc: 'synthetic flat level for FPS walker tests',
    minx: 0,
    miny: 8,
    maxx: 8,
    maxy: 0,
    mapTiles: rows,
    startX: 0,
    startY: 0,
    subLevels: [],
    scale: 1,
    surface: () => 0,
    goals: [],
    pixelPerBlock: 1,
  };
}

function input(over: Partial<InputState> = {}): InputState {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    cameraUp: false,
    cameraDown: false,
    fineControl: false,
    pause: false,
    reverseTime: false,
    restart: false,
    menu: false,
    select: false,
    jump: false,
    anyKey: false,
    ...over,
  };
}

function freshPlayer(level: LevelData): Player {
  const player = new Player();
  player.loadLevel(level);
  player.headingAngle = 0; // pin heading; loadLevel's facing search is level-dependent
  return player;
}

describe('FpsController', () => {
  it('walks forward along the heading yaw and mirrors state into the player', () => {
    const level = makeLevel();
    const player = freshPlayer(level);
    const startX = player.position[0];
    const startY = player.position[1];
    const fps = new FpsController();
    fps.enterFrom(player);

    fps.update(input({ up: true }), 0.1, level, player);

    expect(player.position[0]).toBeGreaterThan(startX);
    expect(player.position[1]).toBeCloseTo(startY, 6);
    expect(player.position[2]).toBeCloseTo(0, 6);
    expect(player.headingAngle).toBe(0);
    expect(player.onSurface).toBe(true);
    expect(player.vel).toBeCloseTo(0.5, 6);
  });

  it('stops at an r (rock) tile and does not cross it', () => {
    const rows = Array(8).fill('........');
    rows[7] = '..r.....'; // blocks world x=3.0 at world y≈0.5 (row 7, col 3)
    const level = makeLevel(rows);
    const player = freshPlayer(level);
    player.position = [2.5, 0.5, 0, 1];
    const fps = new FpsController();
    fps.enterFrom(player);

    // Walk toward the rock: 0.5 units/s * 0.05s = 0.025/tick; from x=2.5 the
    // block at x=3.0 is reached in ~20 ticks. 40 ticks with blocking active.
    for (let i = 0; i < 40; i++) {
      fps.update(input({ up: true }), 0.05, level, player);
    }

    expect(player.position[0]).toBeLessThan(3.0);
  });

  it('jumps on the Space edge, rises, then lands back on the surface', () => {
    const level = makeLevel();
    const player = freshPlayer(level);
    const fps = new FpsController();
    fps.enterFrom(player);

    // Tick 1: jump edge fires — walker leaves the surface (z updates next tick).
    fps.update(input({ jump: true }), 0.2, level, player);
    expect(player.onSurface).toBe(false);

    // Tick 2: airborne now — z has risen.
    fps.update(input({ jump: true }), 0.2, level, player);
    expect(player.onSurface).toBe(false);
    expect(player.position[2]).toBeGreaterThan(0);

    // Land back on the ground after enough time (holding jump must not re-fire).
    for (let i = 0; i < 6; i++) {
      fps.update(input({ jump: true }), 0.2, level, player);
    }
    expect(player.onSurface).toBe(true);
    expect(player.position[2]).toBeCloseTo(0, 5);
  });

  it('respawns at the level start after walking off the world edge', () => {
    const level = makeLevel();
    const player = freshPlayer(level);
    const fps = new FpsController();
    fps.enterFrom(player);

    // Walk +X until the walker falls off the edge (x >= 8) and respawns.
    let ticks = 0;
    while (player.position[0] > 1 && ticks < 300) {
      fps.update(input({ up: true }), 0.1, level, player);
      ticks++;
    }

    expect(ticks).toBeLessThan(300);
    expect(player.onSurface).toBe(true);
    expect(player.position[0]).toBeCloseTo(0.5, 4);
    expect(player.position[1]).toBeCloseTo(7.5, 4);
    expect(fps.yaw).toBe(0);
  });

  it('syncs yaw from the unicycle heading on enterFrom', () => {
    const player = new Player();
    player.headingAngle = 1.234;
    const fps = new FpsController();
    fps.enterFrom(player);
    expect(fps.yaw).toBe(1.234);
    expect(fps.pitch).toBe(0);
  });
});
