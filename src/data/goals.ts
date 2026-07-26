/**
 * Goal checkers, star awarders, and goal types for Nil Rider levels.
 *
 * Ported from HyperRogue rogueviz/nilrider/levels.cpp lines 6-408
 * and nilrider.h lines 108-127.
 */

import { ilerp } from '../math/operations';

// ─── Goal result constants ───────────────────────────────────────

/** Goal check result */
export const eGoalResult = {
  grNone: 0,
  grSuccess: 1,
  grFailed: 2,
} as const;

/** Type for goal result values */
export type eGoalResult = (typeof eGoalResult)[keyof typeof eGoalResult];

// ─── Minimal runtime types (filled by LevelInstance later) ────────

/** Minimal timestamp fields needed by goal checkers */
export interface TimestampLike {
  timer: number;
  collected_triangles: number;
  vel: number;
  on_surface: boolean;
  where: [number, number, number, number];
}

/** Minimal level fields needed by goal checkers */
export interface LevelLike {
  triangles: unknown[];
}

/** Parameter passed to goal checker functions */
export interface CheckerParam {
  t: TimestampLike;
  l: LevelLike;
  rev: number;
}

// ─── Type aliases ────────────────────────────────────────────────

/** Goal checker function type */
export type GoalChecker = (c: CheckerParam) => eGoalResult;

/** Star awarder function type: maps time/distance to star count */
export type StarAwarder = (t: number) => number;

// ─── Goal type ───────────────────────────────────────────────────

/** A single goal within a level */
export interface Goal {
  color: number;
  desc: string;
  check: GoalChecker;
  achievementName: string;
  leaderboardName: string;
  sa: StarAwarder;
}

// ─── Helper: all triangles collected ─────────────────────────────

/**
 * Check if all triangles in the level have been collected.
 *
 * Ported from C++: `bool all(checkerparam c) { return c.t->collected_triangles == Flag(isize(c.l->triangles))-1; }`
 * Flag(n) = 1 << n, so Flag(N) - 1 is a bitmask with N bits set.
 */
export function all(c: CheckerParam): boolean {
  return c.t.collected_triangles === (1 << c.l.triangles.length) - 1;
}

// ─── Goal checker factories ──────────────────────────────────────

/**
 * Basic check: succeed if all triangles collected, timer ≤ limit, and reversals ≤ rev_limit.
 *
 * Ported from C++ `basic_check(ld time_limit, ld rev_limit)`.
 */
export function basicCheck(timeLimit: number, revLimit: number): GoalChecker {
  return (c: CheckerParam) => {
    if (c.t.timer > timeLimit || c.rev > revLimit) return eGoalResult.grFailed;
    if (all(c)) return eGoalResult.grSuccess;
    return eGoalResult.grNone;
  };
}

/**
 * Any check: succeed if any triangle collected, timer ≤ limit, reversals ≤ rev_limit.
 *
 * Ported from C++ `get_any(ld time_limit, ld rev_limit)`.
 */
export function getAny(timeLimit: number, revLimit: number): GoalChecker {
  return (c: CheckerParam) => {
    if (c.t.timer > timeLimit || c.rev > revLimit) return eGoalResult.grFailed;
    if (c.t.collected_triangles) return eGoalResult.grSuccess;
    return eGoalResult.grNone;
  };
}

/**
 * Ordered check: triangles must be collected in order (consecutive bits).
 *
 * Ported from C++ `get_ordered(ld time_limit, ld rev_limit)`.
 */
export function getOrdered(timeLimit: number, revLimit: number): GoalChecker {
  return (c: CheckerParam) => {
    if (c.t.timer > timeLimit || c.rev > revLimit) return eGoalResult.grFailed;
    if (c.t.collected_triangles & (c.t.collected_triangles + 1)) return eGoalResult.grFailed;
    if (all(c)) return eGoalResult.grSuccess;
    return eGoalResult.grNone;
  };
}

/**
 * Y-plus check: succeed if y ≥ 0, all collected, timer ≤ limit, reversals ≤ rev_limit.
 *
 * Ported from C++ `yplus_check(ld time_limit, ld rev_limit)`.
 */
export function yplusCheck(timeLimit: number, revLimit: number): GoalChecker {
  return (c: CheckerParam) => {
    if (c.t.timer > timeLimit || c.rev > revLimit) return eGoalResult.grFailed;
    if (c.t.where[1] < 0) return eGoalResult.grFailed;
    if (all(c)) return eGoalResult.grSuccess;
    return eGoalResult.grNone;
  };
}

/**
 * Full stop check: succeed if all collected, vel === 0, timer ≤ limit, reversals ≤ rev_limit.
 *
 * Ported from C++ `fullstop_check(ld time_limit, ld rev_limit)`.
 */
export function fullstopCheck(timeLimit: number, revLimit: number): GoalChecker {
  return (c: CheckerParam) => {
    if (c.t.timer > timeLimit || c.rev > revLimit) return eGoalResult.grFailed;
    if (all(c) && c.t.vel === 0) return eGoalResult.grSuccess;
    return eGoalResult.grNone;
  };
}

/**
 * Ski check: succeed if on_surface and where[0] >= 8.
 *
 * Ported from C++ `eGoalResult ski_check(checkerparam c)`.
 */
export function skiCheck(c: CheckerParam): eGoalResult {
  if (c.t.on_surface && c.t.where[0] >= 8) return eGoalResult.grSuccess;
  return eGoalResult.grNone;
}

// ─── Star awarders ───────────────────────────────────────────────

/**
 * Create a star awarder based on time thresholds.
 *
 * Ported from C++ `award_stars(double mul, double t1, double t2)`.
 *
 * Formula:
 * - t = ilerp(t2, t1, t)
 * - if t < 0: t = 1/(1-t) - 1
 * - else: t = t*t
 * - t = (t + 1) * mul
 */
export function awardStars(mul: number, t1: number, t2: number): StarAwarder {
  return (t: number) => {
    t = ilerp(t2, t1, t);
    if (t < 0) {
      t = 1 / (1 - t) - 1;
    } else {
      t *= t;
    }
    t += 1;
    t *= mul;
    return t;
  };
}

/**
 * Distance-based star awarder.
 *
 * Ported from C++ `award_stars_distance(ld t)`.
 */
export function awardStarsDistance(t: number): number {
  return -100 * t / 8;
}
