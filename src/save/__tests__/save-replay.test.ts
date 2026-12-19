/// <reference lib="es2023" />
/**
 * Golden-value tests for the Nil Rider save/replay primitives.
 * Run with: npx tsx src/save/__tests__/save-replay.test.ts
 * All tolerances are 1e-9 unless otherwise noted.
 */

import {
  H_UNITS,
  H_MUL,
  headingToInt,
  intToHeading,
  applyRle,
  newReplayName,
  formatTimer,
  formatTimerGoal,
  makeColorScheme,
  myScheme,
  simulate,
} from '../index';
import type { PlanPoint, SimContext } from '../index';

import { awardStars, awardStarsDistance } from '../../data/goals';
import { allLevels } from '../../data/levels';
import { Player } from '../../game/Player';

import { describe, expect, it } from 'vitest';
import type { ld } from '../../math/index';

const TOL: ld = 1e-9;

function ok(cond: boolean, msg: string) {
  expect(cond, msg).toBe(true);
}

function close(a: ld, e: ld, msg: string, t = TOL) {
  ok(Math.abs(a - e) < t, `${msg}: expected ${e}, got ${a}`);
}

function eq(a: [number, number][], e: [number, number][], msg: string) {
  expect(a, msg).toEqual(e);
}

function group(name: string, fn: () => void) {
  it(name, fn);
}

// ─── Heading conversions ───────────────────────────────────────────

group('heading constants', () => {
  close(H_UNITS, 1296000, 'H_UNITS = 360*60*60');
  close(H_MUL, 1296000 / (2 * Math.PI), 'H_MUL = H_UNITS / TAU');
});

group('headingToInt', () => {
  close(headingToInt(0), 0, 'headingToInt(0)');
  close(headingToInt(Math.PI / 2), 324000, 'headingToInt(pi/2)');
  close(headingToInt(-Math.PI / 2), 972000, 'headingToInt(-pi/2) wraps to 3/4 turn');
  close(headingToInt(Math.PI), 648000, 'headingToInt(pi)');
  close(headingToInt(2 * Math.PI), 0, 'headingToInt(TAU) wraps to 0');
});

group('intToHeading', () => {
  close(intToHeading(0), 0, 'intToHeading(0)');
  close(intToHeading(324000), Math.PI / 2, 'intToHeading(324000)');
  close(
    intToHeading(headingToInt(2.5)),
    2.5,
    'headingToInt/intToHeading round-trip',
    1e-5,
  );
});

// ─── RLE encoding ──────────────────────────────────────────────────

group('applyRle', () => {
  eq(applyRle([5, 5, 5, 7, 7, 3]), [[3, 5], [2, 7], [1, 3]], 'mixed runs');
  eq(applyRle([]), [], 'empty input');
  eq(applyRle([5, 5, 5]), [[3, 5]], 'single run');
  eq(applyRle([1, 2, 1]), [[1, 1], [1, 2], [1, 1]], 'no consecutive repeats');
});

it('applyRle round-trip: expanding the pairs reproduces the stream', () => {
  const stream = [5, 5, 5, 7, 7, 3, 3, 3, 3, 0];
  const pairs = applyRle(stream);
  const expanded: number[] = [];
  for (const [n, h] of pairs) for (let i = 0; i < n; i++) expanded.push(h);
  expect(expanded).toEqual(stream);
});

// ─── Replay naming ─────────────────────────────────────────────────

group('newReplayName', () => {
  expect(newReplayName(new Date(2024, 0, 15, 9, 5, 7))).toBe('240115-090507');
  expect(newReplayName(new Date(2026, 11, 31, 23, 59, 59))).toBe('261231-235959');
});

// ─── Timer formatting ──────────────────────────────────────────────

group('formatTimer', () => {
  expect(formatTimer(75.123)).toBe('1:15.12');
  expect(formatTimer(0)).toBe('0:00.00');
  expect(formatTimer(59.999)).toBe('0:59.99');
  expect(formatTimer(60)).toBe('1:00.00');
  expect(formatTimer(600.5)).toBe('10:00.50');
  expect(formatTimer(5.123)).toBe('0:05.12');
});

group('formatTimerGoal', () => {
  const sa = awardStars(100, 38, 60);
  expect(formatTimerGoal(45, sa, false)).toBe('0:45.00 (292 stars)');
  expect(formatTimerGoal(45, sa, true)).toBe('0:45.00 (146 stars)');
  expect(formatTimerGoal(38, sa, false)).toBe('0:38.00 (400 stars)');
  expect(formatTimerGoal(38, sa, true)).toBe('0:38.00 (200 stars)');
  expect(formatTimerGoal(60, sa, false)).toBe('1:00.00 (200 stars)');
  expect(formatTimerGoal(70, sa, false)).toBe('1:10.00 (137 stars)');
  expect(formatTimerGoal(0, sa, false)).toBe('0.00m (1687 stars)');
});

group('formatTimerGoal distance award', () => {
  expect(formatTimerGoal(-8, awardStarsDistance, false)).toBe('8.00m (200 stars)');
  expect(formatTimerGoal(-0.08, awardStarsDistance, false)).toBe('0.08m (2 stars)');
});

// ─── Color schemes ─────────────────────────────────────────────────

group('makeColorScheme', () => {
  expect(makeColorScheme(1)).toEqual({
    wheel1: 0xffff40ff,
    wheel2: 0xff4040ff,
    seat: 0x303030ff,
    seatpost: 0x303030ff,
  });
  // Deterministic rng: rng() = 0.5 → floor(0.5*0x1000000) = 0x800000.
  expect(makeColorScheme(2, () => 0.5)).toEqual({
    wheel1: 0x800000ff,
    wheel2: 0x800000ff,
    seat: 0x800000ff,
    seatpost: 0x800000ff,
  });
  // rng() = 0 → color 0x000000ff.
  expect(makeColorScheme(2, () => 0)).toEqual({
    wheel1: 0x000000ff,
    wheel2: 0x000000ff,
    seat: 0x000000ff,
    seatpost: 0x000000ff,
  });
  expect(makeColorScheme(0)).toEqual({ wheel1: 0, wheel2: 0, seat: 0, seatpost: 0 });
});

group('myScheme', () => {
  expect(myScheme).toEqual(makeColorScheme(1));
});

// ─── simulate guards (planning.cpp level::simulate) ─────────────────

it('simulate returns false on empty history', () => {
  const level = allLevels[0];
  const plan: PlanPoint[] = [{ at: [0, 0, 0, 1], vel: [0, 0, 0, 0] }];
  expect(simulate({ level, plan, history: [] })).toBe(false);
});

it('simulate returns false at plan end', () => {
  const level = allLevels[0];
  const plan: PlanPoint[] = [
    { at: [0, 0, 0, 1], vel: [0, 0, 0, 0] },
    { at: [1, 0, 0, 1], vel: [0, 0, 0, 0] },
  ];
  const start = new Player();
  start.loadLevel(level);
  const atEnd = { ...start.getState(), t: plan.length - 1 };
  expect(simulate({ level, plan, history: [atEnd] })).toBe(false);
});
