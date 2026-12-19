/**
 * Shared helpers for the upstream-parity suite.
 *
 * These tests compare the TypeScript port against golden JSON produced by the
 * real HyperRogue 13.1l C++ code (tools/upstream-fixtures/fixtures_main.cpp).
 * They are the burn-down list: every failing assertion is a measured
 * divergence from upstream, grouped by subsystem.
 */

import type { hyperpoint, transmatrix } from '../../math/hyperpoint';

/**
 * Load a fixture. Fixtures are imported with Vite's `?raw` suffix and parsed
 * here so the suite does not depend on resolveJsonModule or node typings.
 */
export function parseFixture<T>(raw: string, name: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch (e) {
    throw new Error(`fixture ${name} is not valid JSON: ${(e as Error).message}`);
  }
}

/** A record as emitted by the oracle: { name, in, out }. */
export interface Rec<In = unknown, Out = unknown> {
  name: string;
  in: In;
  out: Out;
}

/**
 * Relative comparison. `tol` is a relative tolerance against max(1, |expected|),
 * so absolute error matters near zero and relative error dominates for big
 * values. Upstream uses 80-bit long doubles, so exact bit equality is not the
 * goal — 1e-12 means "same algorithm, different precision".
 *
 * Throws with the actual/expected/delta in the message so a failing parity
 * assertion is self-explanatory in the vitest report.
 */
export function expectClose(actual: number, expected: number, tol: number, label: string): void {
  const delta = Math.abs(actual - expected);
  const scale = Math.max(1, Math.abs(expected));
  const rel = delta / scale;
  if (!(rel <= tol)) {
    throw new Error(
      `${label}: got ${actual}, expected ${expected} (delta ${delta}, rel ${rel} > tol ${tol})`,
    );
  }
}

export function expectHpClose(
  actual: hyperpoint,
  expected: readonly number[],
  tol: number,
  label: string,
): void {
  for (let i = 0; i < 4; i++) expectClose(actual[i], expected[i], tol, `${label}[${i}]`);
}

export function expectMatClose(
  actual: transmatrix,
  expected: readonly (readonly number[])[],
  tol: number,
  label: string,
): void {
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++)
      expectClose(actual[i][j], expected[i][j], tol, `${label}[${i}][${j}]`);
}

/** Tolerances used by the parity suite. */
export const TOL = {
  /** Same formula, different floating-point width. */
  exact: 1e-15,
  /** Iterative routines (geodesic steps, binary searches). */
  iterative: 1e-9,
  /** Long simulations: chaos-amplified differences are expected. */
  simulation: 1e-6,
} as const;
