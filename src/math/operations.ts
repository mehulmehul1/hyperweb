/**
 * HyperRogue math operations ported to TypeScript for Nil Rider.
 *
 * Core 3D homogeneous math for Nil geometry: hyperpoint construction,
 * matrix operations, rotations, Nil group push operations, utilities.
 *
 * Reference: HyperRogue 13.1l C++ engine (hyperpoint.cpp, nonisotropic.cpp, colors.cpp)
 * All operations are Nil-specific where applicable (model_used = nmSym).
 */

import type { hyperpoint, ld, transmatrix } from './hyperpoint';

// ─── Constants ───────────────────────────────────────────────────

export const M_PI: ld = Math.PI;
export const TAU: ld = 2 * Math.PI;
export const degree: ld = Math.PI / 180;

// ─── Point constructors ───────────────────────────────────────────

/** Point in homogeneous 3D space (w = 1). Matches C++ point31(x, y, z). */
export function point31(x: ld, y: ld, z: ld): hyperpoint {
  return [x, y, z, 1];
}

/** Tangent/offset vector in homogeneous 3D space (w = 0). Matches C++ point30(x, y, z). */
export function point30(x: ld, y: ld, z: ld): hyperpoint {
  return [x, y, z, 0];
}

/** 3D vector constructor (w = 0). Matches C++ point3(x, y, z) in HyperRogue (MDIM=4). */
export function point3(x: ld, y: ld, z: ld): hyperpoint {
  return [x, y, z, 0];
}

// ─── Special points ───────────────────────────────────────────────

export const C0: hyperpoint = [0, 0, 0, 1];
export const C02: hyperpoint = [0, 0, 0, 0];

// ─── Identity and zero matrix ─────────────────────────────────────

export const Id: transmatrix = [
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
  [0, 0, 0, 1],
];

export const Zero: transmatrix = [
  [0, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
];

// ─── Vector operations ────────────────────────────────────────────

export function sqhypot_d(n: number, h: hyperpoint): ld {
  let sum: ld = 0;
  for (let i = 0; i < n; i++) sum += h[i] * h[i];
  return sum;
}

export function hypot_d(n: number, h: hyperpoint): ld {
  return Math.sqrt(sqhypot_d(n, h));
}

export function dot_d(n: number, a: hyperpoint, b: hyperpoint): ld {
  let sum: ld = 0;
  for (let i = 0; i < n; i++) sum += a[i] * b[i];
  return sum;
}

// ─── Matrix-vector multiply ───────────────────────────────────────

export function mat_mul(T: transmatrix, h: hyperpoint): hyperpoint {
  const r: hyperpoint = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    let s: ld = 0;
    for (let j = 0; j < 4; j++) s += T[i][j] * h[j];
    r[i] = s;
  }
  return r;
}

// ─── Matrix-matrix multiply ───────────────────────────────────────

export function mat_mul_mm(T: transmatrix, U: transmatrix): transmatrix {
  const r: transmatrix = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      let s: ld = 0;
      for (let k = 0; k < 4; k++) s += T[i][k] * U[k][j];
      r[i][j] = s;
    }
  }
  return r;
}

// ─── Copy helper ──────────────────────────────────────────────────

export function copy_matrix(T: transmatrix): transmatrix {
  return [
    [T[0][0], T[0][1], T[0][2], T[0][3]],
    [T[1][0], T[1][1], T[1][2], T[1][3]],
    [T[2][0], T[2][1], T[2][2], T[2][3]],
    [T[3][0], T[3][1], T[3][2], T[3][3]],
  ];
}

// ─── Rotation matrices ────────────────────────────────────────────

export function cspin(i: number, j: number, alpha: ld): transmatrix {
  const T = copy_matrix(Id);
  T[i][i] = Math.cos(alpha);
  T[i][j] = Math.sin(alpha);
  T[j][i] = -Math.sin(alpha);
  T[j][j] = Math.cos(alpha);
  return T;
}

// ─── Nil group operations ─────────────────────────────────────────
//
// rgpushxto0(h) — right-group push in Nil geometry.
// Ported from nisot::translate for nil with model_used = nmSym (0):
//   T = Id
//   T[0][LDIM] = h[0], T[1][LDIM] = h[1], T[2][LDIM] = h[2]
//   T[2][1] = h[0] * (model_used + 1) / 2  (for model_used=0 => h[0]/2)
//   T[2][0] = h[1] * (model_used - 1) / 2  (for model_used=0 => -h[1]/2)
//
// In the symmetric model (nmSym), the push matrix is a faithful
// representation of the Nil group, so the inverse is simply
// gpushxto0(h) = rgpushxto0(-h).
//
// Ported from nisot::translate (nonisotropic.cpp:17-41)
// and iso_inverse with model_used = nmSym.
// ──────────────────────────────────────────────────────────────────

export function rgpushxto0(h: hyperpoint): transmatrix {
  const T = copy_matrix(Id);
  T[0][3] = h[0];
  T[1][3] = h[1];
  T[2][3] = h[2];
  T[2][1] = h[0] / 2;
  T[2][0] = -h[1] / 2;
  return T;
}

export function gpushxto0(h: hyperpoint): transmatrix {
  const U = copy_matrix(Id);
  U[0][3] = -h[0];
  U[1][3] = -h[1];
  U[2][3] = -h[2];
  U[2][1] = -h[0] / 2;
  U[2][0] = h[1] / 2;
  return U;
}

// ─── Matrix inverse (4x4 Gaussian elimination) ───────────────────┐
// Ported from hyperpoint.cpp inverse() — the MDIM==4 branch.       │
// Row-swapping for numerical stability, full-pivot elimination.    │
// Returns identity if singular.                                    │
// ─────────────────────────────────────────────────────────────────┘

export function Inverse(T: transmatrix): transmatrix {
  const T1 = copy_matrix(T);
  const T2 = copy_matrix(Id);
  const MDIM = 4;

  for (let a = 0; a < MDIM; a++) {
    let best = a;
    for (let b = a + 1; b < MDIM; b++) {
      if (Math.abs(T1[b][a]) > Math.abs(T1[best][a])) best = b;
    }
    if (best !== a) {
      for (let c = 0; c < MDIM; c++) {
        let tmp = T1[best][c];
        T1[best][c] = T1[a][c];
        T1[a][c] = tmp;
        tmp = T2[best][c];
        T2[best][c] = T2[a][c];
        T2[a][c] = tmp;
      }
    }
    if (T1[a][a] === 0) return copy_matrix(Id);
    for (let b = a + 1; b < MDIM; b++) {
      const co = -T1[b][a] / T1[a][a];
      for (let c = 0; c < MDIM; c++) {
        T1[b][c] += T1[a][c] * co;
        T2[b][c] += T2[a][c] * co;
      }
    }
  }

  for (let a = MDIM - 1; a >= 0; a--) {
    for (let b = 0; b < a; b++) {
      const co = -T1[b][a] / T1[a][a];
      for (let c = 0; c < MDIM; c++) {
        T1[b][c] += T1[a][c] * co;
        T2[b][c] += T2[a][c] * co;
      }
    }
    const co = 1 / T1[a][a];
    for (let c = 0; c < MDIM; c++) {
      T1[a][c] *= co;
      T2[a][c] *= co;
    }
  }

  return T2;
}

// ─── Interpolation ────────────────────────────────────────────────

export function lerp(a: ld, b: ld, t: ld): ld {
  return a + (b - a) * t;
}

export function ilerp(a: ld, b: ld, x: ld): ld {
  return (x - a) / (b - a);
}

// ─── Modulo / fractional helpers ──────────────────────────────────

export function frac(x: ld): ld {
  return x - Math.floor(x);
}

export function gmod(x: ld, m: ld): ld {
  return ((x % m) + m) % m;
}

/**
 * Wrap angle `phi` into [target - M_PI, target + M_PI] by multiples of TAU.
 * Ported from HyperRogue cyclefix(ld& a, ld b):
 *   while(a > b + M_PI) a -= TAU;
 *   while(a < b - M_PI) a += TAU;
 */
export function cyclefix(phi: ld, target: ld): ld {
  if (!Number.isFinite(phi) || !Number.isFinite(target)) return phi;
  while (phi > target + M_PI) phi -= TAU;
  while (phi < target - M_PI) phi += TAU;
  return phi;
}

// ─── Color interpolation (colors.cpp) ─────────────────────────────

/**
 * Per-byte fixed-point color interpolation.
 * Ported from HyperRogue colors.cpp gradient(c0, c1, v0, v, v1):
 *   int vv = int(256 * ((v - v0) / (v1 - v0)));
 *   part(c, a) = (p0 * (256 - vv) + p1 * vv + 127) >> 8;
 */
export function gradient(c0: number, c1: number, v0: ld, v: ld, v1: ld): number {
  const vv = Math.trunc(256 * ((v - v0) / (v1 - v0)));
  let c = 0;
  for (let a = 0; a < 4; a++) {
    const p0 = (c0 >>> (8 * a)) & 0xff;
    const p1 = (c1 >>> (8 * a)) & 0xff;
    const part = (p0 * (256 - vv) + p1 * vv + 127) >> 8;
    c |= (part & 0xff) << (8 * a);
  }
  return c >>> 0;
}

// ─── Tangent vectors ──────────────────────────────────────────────

export function ztangent(z: ld): hyperpoint {
  return [0, 0, z, 0];
}

// ─── Binary search ────────────────────────────────────────────────

export function binsearch(
  lo: ld,
  hi: ld,
  fn: (x: ld) => boolean,
  iterations: number,
): ld {
  for (let i = 0; i < iterations; i++) {
    const d = (lo + hi) / 2;
    // C++: break when the interval can no longer be split (checked BEFORE calling fn)
    if (lo === d || hi === d) break;
    if (fn(d)) hi = d;
    else lo = d;
  }
  return lo;
}

// ─── Determinant ──────────────────────────────────────────────────

export function det2(T: transmatrix): ld {
  return T[0][0] * T[1][1] - T[0][1] * T[1][0];
}

export function det3(T: transmatrix): ld {
  let d: ld = 0;
  for (let i = 0; i < 3; i++) d += T[0][i] * T[1][(i + 1) % 3] * T[2][(i + 2) % 3];
  for (let i = 0; i < 3; i++) d -= T[0][i] * T[1][(i + 2) % 3] * T[2][(i + 1) % 3];
  return d;
}

export function det(T: transmatrix): ld {
  const M = copy_matrix(T);
  let d: ld = 1;
  for (let a = 0; a < 4; a++) {
    let maxAt = a;
    for (let b = a; b < 4; b++) {
      if (Math.abs(M[b][a]) > Math.abs(M[maxAt][a])) maxAt = b;
    }
    if (maxAt !== a) {
      for (let c = a; c < 4; c++) {
        const tmp = M[maxAt][c];
        M[maxAt][c] = M[a][c];
        M[a][c] = -tmp;
      }
    }
    if (M[a][a] === 0) return 0;
    for (let b = a + 1; b < 4; b++) {
      const co = -M[b][a] / M[a][a];
      for (let c = a; c < 4; c++) M[b][c] += M[a][c] * co;
    }
    d *= M[a][a];
  }
  return d;
}

// ─── 3D cross product ─────────────────────────────────────────────

export function cross_product(a: hyperpoint, b: hyperpoint): hyperpoint {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
    0,
  ];
}

// ─── Global View matrix ──────────────────────────────────────────

export let View: transmatrix = copy_matrix(Id);

export function setView(T: transmatrix): void {
  View = T;
}

export function resetView(): void {
  View = copy_matrix(Id);
}
