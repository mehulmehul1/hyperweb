/**
 * Tests for the solver's wall-clock budget and unit ladder
 * (deviations from upstream solver.cpp, which has neither and `exit(1)`s on
 * an unreachable goal).
 */

import { describe, expect, it } from 'vitest';

import { allLevels } from '../../data/levels';
import { LevelInstance } from '../LevelInstance';
import { solveLevel, solveLevelWithLadder } from '../solver';

const inst = (idx: number): LevelInstance => {
  const i = new LevelInstance(allLevels[idx]);
  i.init();
  return i;
};

describe('solver budget', () => {
  it('finds the level 0 plan at the requested unit', () => {
    const plan = solveLevel(inst(0), { goalId: 0, solverUnit: 1 });
    expect(plan).not.toBeNull();
    expect(plan!.length).toBeGreaterThan(1);
  });

  it('a too-fine unit returns null on the budget instead of running forever', () => {
    // Upstream exhausts the JS heap here (Deep Well at unit 0.25).
    const t0 = performance.now();
    const plan = solveLevel(inst(5), { goalId: 0, solverUnit: 0.25, timeBudgetMs: 200 });
    const ms = performance.now() - t0;
    expect(plan).toBeNull();
    expect(ms).toBeLessThan(5000);
  });

  it('the ladder reports a clean no-plan message within its budget', () => {
    const res = solveLevelWithLadder(inst(5), { goalId: 0, solverUnit: 1, timeBudgetMs: 300 });
    expect(res.plan).toBeNull();
    expect(res.message).toContain('no plan found');
    expect(res.message).toContain('manual spline');
    expect(res.attempts.length).toBeGreaterThan(0);
    expect(res.elapsedMs).toBeLessThan(5000);
  });

  it('the ladder stops at the first unit that produces a plan', () => {
    const res = solveLevelWithLadder(inst(0), { goalId: 0, solverUnit: 1 });
    expect(res.plan).not.toBeNull();
    expect(res.unit).toBe(1);
    expect(res.attempts).toHaveLength(1);
    expect(res.attempts[0].outcome).toBe('found');
  });
});
