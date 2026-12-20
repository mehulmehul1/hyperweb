/// <reference lib="es2023" />
/**
 * Tests for Nil Rider ghost/planning simulation.
 * Run with: npx tsx src/save/__tests__/ghosts.test.ts
 * Deterministic tests only — no physics-time assertions on real levels.
 */

import {
  getSpline,
  headingsToHistory,
  loadPlanAsGhost,
  saveManualReplay,
  headingToInt,
  myScheme,
  simulate,
} from '../index';
import type { PlanPoint, SimContext } from '../index';

import { allLevels } from '../../data/levels';
import { LevelInstance } from '../../game/LevelInstance';
import { solveLevel } from '../../game/solver';
import { Player } from '../../game/Player';
import { MAX_GHOST_TICKS, MAX_STALL_TICKS } from '../ghosts';

import { describe, expect, it } from 'vitest';
import type { hyperpoint, ld } from '../../math/index';
import type { PlayerState } from '../../game/types';

const TOL: ld = 1e-9;

function hpClose(a: hyperpoint, e: hyperpoint, msg: string, t = TOL) {
  for (let i = 0; i < 4; i++) {
    expect(Math.abs(a[i] - e[i]) < t, `${msg}[${i}]: expected ${e[i]}, got ${a[i]}`).toBe(true);
  }
}

function group(name: string, fn: () => void) {
  describe(name, fn);
}

/** Minimal PlayerState for replay tests (not physics-ticked). */
function state(timer: number, headingAngle: number, onSurface = true): PlayerState {
  return {
    position: [0, 0, 0, 1],
    headingAngle,
    vel: 0,
    circpos: 0,
    slope: 0,
    chgSlope: 0,
    gfxSlope: 0,
    onSurfaceLevel: 'test',
    sstime: -100,
    flyvel: [0, 0, 0, 0],
    circvel: 0,
    lastDraw: 0,
    timer,
    collectedTriangles: 0,
    goals: 0,
    failed: 0,
    t: 0,
    onSurface,
  };
}

// ─── Spline interpolation (planning.cpp get_spline) ────────────────

it('getSpline', () => {
  const plan: PlanPoint[] = [
    { at: [0, 0, 0, 1], vel: [2, 0, 0, 0] },
    { at: [3, 0, 0, 1], vel: [0, 0, 0, 0] },
  ];
  hpClose(getSpline(plan, 0), [0, 0, 0, 1], 't=0');
  hpClose(getSpline(plan, 1), [3, 0, 0, 1], 't=1 (last point)');
  // tf=0.5: s=u=0.5, vc=vd=0.125 → x = 3*0.5 + 2*0.125 = 1.75
  hpClose(getSpline(plan, 0.5), [1.75, 0, 0, 1], 't=0.5 cubic Hermite');
});

it('getSpline interior index', () => {
  const plan: PlanPoint[] = [
    { at: [0, 0, 0, 1], vel: [0, 0, 0, 0] },
    { at: [0, 0, 0, 1], vel: [0, 0, 0, 0] },
    { at: [2, 0, 0, 1], vel: [0, 0, 0, 0] },
  ];
  hpClose(getSpline(plan, 1.5), [1, 0, 0, 1], 't=1.5 interpolates plan[1]..plan[2]');
});

// ─── headingsToHistory (save.cpp headings_to_history) ──────────────

group('headingsToHistory', () => {
  const level = allLevels[0]; // 'Trying to be horizontal'

  it('empty replay produces empty history', () => {
    expect(headingsToHistory({ name: 'empty', cs: myScheme, headings: [] }, level)).toEqual([]);
  });

  it('single-frame replay produces one state', () => {
    const r = { name: 'one', cs: myScheme, headings: [[1, headingToInt(0)]] as [number, number][] };
    const h = headingsToHistory(r, level);
    expect(h.length).toBeGreaterThanOrEqual(1);
    expect(h[0].onSurface).toBe(true);
  });
});

// ─── loadPlanAsGhost (save.cpp load_plan_as_ghost) ─────────────────

group('loadPlanAsGhost', () => {
  it('empty plan yields just the start timestamp', () => {
    const level = allLevels[0];
    const g = loadPlanAsGhost({ name: 'empty-plan', cs: myScheme, plan: [] }, level);
    expect(g.cs).toEqual(myScheme);
    expect(g.history).toHaveLength(1);
    expect(g.history[0].onSurface).toBe(true);
  });

  it('does not mutate the caller plan', () => {
    const level = allLevels[0];
    const plan: PlanPoint[] = [];
    loadPlanAsGhost({ name: 'p', cs: myScheme, plan }, level);
    expect(plan).toEqual([]);
  });
});

// ─── Trampoline state continuity (timestamp.cpp last_tramp) ────────

group('trampoline state across simulate frames', () => {
  const level = allLevels[0];

  /** Airborne snapshot just after a trampoline bounce at timer=0 (heading 0). */
  function bouncedState(): PlayerState {
    const p = new Player();
    p.loadLevel(level);
    const base = p.getState();
    // Airborne, moving at heading ~1 rad, slightly above the surface.
    p.applyState({
      ...base,
      position: [base.position[0], base.position[1], base.position[2] + 0.05, 1],
      headingAngle: 0,
      flyvel: [5 * Math.cos(1), 5 * Math.sin(1), -1, 0],
      onSurface: false,
      sstime: 0,
      timer: 0.001,
    });
    return p.getState();
  }

  // 4-point plan far enough away that both frames stay airborne.
  const plan: PlanPoint[] = [
    { at: [0, 0, 0, 1], vel: [0, 0, 0, 0] },
    { at: [1, 0, 0, 1], vel: [0, 0, 0, 0] },
    { at: [2, 0, 0, 1], vel: [0, 0, 0, 0] },
    { at: [3, 0, 0, 1], vel: [0, 0, 0, 0] },
  ];

  it('persistent player keeps lastTramp/trampHead across frames and lerps heading', () => {
    const p = new Player();
    p.loadLevel(level);
    p.applyState(bouncedState());
    p.lastTramp = 0;
    p.trampHead = 0;
    const ctx: SimContext = { level, plan, history: [p.getState()] };

    expect(simulate(ctx, p)).toBe(true);
    // applyState does not reset trampoline state; the persistent instance keeps it.
    expect(p.lastTramp).toBe(0);
    expect(p.trampHead).toBe(0);
    // Within the 0.5s window the heading lerps from trampHead (0) toward 1 rad —
    // it must NOT have snapped to the velocity heading yet.
    const after1 = p.headingAngle;
    expect(after1).toBeGreaterThan(0);
    expect(after1).toBeLessThan(0.5);

    expect(simulate(ctx, p)).toBe(true);
    expect(p.lastTramp).toBe(0);
    const after2 = p.headingAngle;
    expect(after2).toBeGreaterThan(0);
    expect(after2).toBeLessThan(0.5);
    // The lerp progresses (moving toward 1 rad) without snapping.
    expect(after2).toBeGreaterThan(after1);
  });

  it('fresh player per frame loses trampoline state (the fixed bug)', () => {
    const ctx: SimContext = { level, plan, history: [bouncedState()] };

    // simulate(ctx) with no player constructs a new Player per call —
    // lastTramp resets to -100, so the heading snaps to the velocity heading.
    expect(simulate(ctx)).toBe(true);
    const snapped = ctx.history[ctx.history.length - 1].headingAngle;
    expect(Math.abs(snapped - 1)).toBeLessThan(0.5);
  });
});

// ─── saveManualReplay (save.cpp save_manual_replay) ────────────────

group('saveManualReplay', () => {
  it('too-short run returns null', () => {
    expect(saveManualReplay([state(4, 0)])).toBeNull();
  });

  it('encodes on-surface headings, RLE-compressed', () => {
    const r = saveManualReplay([state(6, Math.PI / 2), state(6, Math.PI / 2), state(6, 0)], 'test');
    expect(r).not.toBeNull();
    expect(r!.name).toBe('test');
    expect(r!.cs).toEqual(myScheme);
    expect(r!.headings).toEqual([
      [2, headingToInt(Math.PI / 2)],
      [1, 0],
    ]);
  });

  it('airborne frames record heading 0', () => {
    const r = saveManualReplay([state(6, Math.PI, false)], 'air');
    expect(r).not.toBeNull();
    expect(r!.headings).toEqual([[1, 0]]);
  });
});

// ─── Stall exit (deviation from upstream, which has no bound) ──────

group('stall exit', () => {
  it('a creeping plan stops after MAX_STALL_TICKS instead of growing forever', () => {
    const level = allLevels[0]; // 'Trying to be horizontal'
    const inst = new LevelInstance(level);
    inst.init();
    const plan = solveLevel(inst, { solverUnit: 1, goalId: 0 });
    expect(plan, 'solver returned no plan').not.toBeNull();

    // The bike starts at rest while the plan's first segment has zero
    // velocity: the spline parameter then creeps forward by ~1e-5 per tick
    // and upstream grinds ~45k states for this 16-point plan.
    const g = loadPlanAsGhost({ name: 'creep', cs: myScheme, plan: plan! }, level);
    expect(g.history.length).toBeGreaterThan(1);
    expect(g.history.length).toBeLessThanOrEqual(MAX_STALL_TICKS);
    expect(g.history.length).toBeLessThan(MAX_GHOST_TICKS);
  });
});
