/**
 * H3 / S3 geometry primitives for the staircase demo.
 *
 * Ported from HyperRogue:
 *   - `zpush(z)` = `cpush(2, z)` (hyperpoint.cpp:802-812)
 *   - `xspinpush0(alpha, x)` (embeddings.cpp:1166-1176)
 *   - curvature-adapted trig `cos_auto` / `sin_auto` (hyper.h)
 *
 * Curvature convention (matches C++ `scurvature` menu):
 *   0   → Euclidean (cube tiling)
 *   < 0 → hyperbolic 3-space, curvature = -1 hyperboloid model
 *   > 0 → spherical 3-space, curvature = +1 (unit 3-sphere)
 *
 * Rendering projections:
 *   - H3 points live in the affine chart [x,y,z,w] with Minkowski boosts
 *     applied by `zpush`; we project to the Poincaré ball by normalizing
 *     onto the unit hyperboloid (T = sqrt(1+x²+y²+z²)) then B = P/(1+T).
 *   - S3 points live on the unit 3-sphere; we use the gnomonic projection
 *     B = (x,y,z)/w.
 *   - Euclidean points pass straight through.
 */

import type { hyperpoint, ld, transmatrix } from '../../math/hyperpoint';
import { copy_matrix, Id } from '../../math/operations';

export type Curvature = -1 | 0 | 1;

/** Curvature-adapted cosine: in Euclidean geometry cos_auto(x) = 1. */
export function cosA(x: ld, c: Curvature): ld {
  if (c === 0) return 1;
  return c < 0 ? Math.cosh(x) : Math.cos(x);
}

/** Curvature-adapted sine: in Euclidean geometry sin_auto(x) = x. */
export function sinA(x: ld, c: Curvature): ld {
  if (c === 0) return x;
  return c < 0 ? Math.sinh(x) : Math.sin(x);
}

/**
 * zpush — translation along the z axis in the given 3-geometry.
 * Port of hyperpoint.cpp:802 cpush(2, alpha):
 *   T[LDIM][LDIM] = T[cid][cid] = cos_auto(alpha)
 *   T[cid][LDIM]  = sin_auto(alpha)
 *   T[LDIM][cid]  = -curvature() * sin_auto(alpha)
 * For Euclidean (curvature 0): plain +z translation.
 * For H3 (curvature -1): Minkowski boost along z.
 * For S3 (curvature +1): rotation in the (z,w) plane.
 */
export function zpush(z: ld, c: Curvature = 0): transmatrix {
  const T = copy_matrix(Id);
  if (c === 0) {
    T[2][3] = z;
  } else if (c < 0) {
    T[2][2] = Math.cosh(z);
    T[2][3] = Math.sinh(z);
    T[3][2] = Math.sinh(z);
    T[3][3] = Math.cosh(z);
  } else {
    T[2][2] = Math.cos(z);
    T[2][3] = Math.sin(z);
    T[3][2] = -Math.sin(z);
    T[3][3] = Math.cos(z);
  }
  return T;
}

/**
 * xspinpush0 — point at polar angle `x` from the z axis, azimuth `alpha`.
 * Port of embeddings.cpp:1166:
 *   h[LDIM] = cos_auto(x); h[0] = sin_auto(x) cos(alpha); h[1] = -sin_auto(x) sin(alpha)
 */
export function xspinpush0(alpha: ld, x: ld, c: Curvature = 0): hyperpoint {
  return [sinA(x, c) * Math.cos(alpha), -sinA(x, c) * Math.sin(alpha), cosA(x, c), 1];
}

/** 4x4 matrix application — local copy to avoid importing the whole ops module. */
function mat4Mul(T: transmatrix, h: hyperpoint): hyperpoint {
  const r: hyperpoint = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    let s: ld = 0;
    for (let j = 0; j < 4; j++) s += T[i][j] * h[j];
    r[i] = s;
  }
  return r;
}

/**
 * spcoord — the staircase world mapping, port of staircase.cpp:21-24.
 *
 * h = (phi, y, z) are local step coordinates:
 *   aphi = (r + phi + floor(progress)) * 30°
 *   result = zpush(acurvature * (y + r - frac(progress)) / szoom)
 *            * xspinpush0(aphi, acurvature * z)
 *
 * `progress` is the walk animation state (world shears past a fixed camera);
 * `acurvature` is |scurvature| for curved spaces, 1 for Euclidean (C++
 * staircase.cpp:139-147: `acurvature = scurvature < 0 ? -scurvature : scurvature`,
 * and `acurvature = 1` for the Euclidean branch).
 *
 * Returns the point in model coordinates:
 *   curvature 0  → plain Euclidean [x,y,z,1]
 *   curvature <0 → hyperboloid affine chart (project with h3ToPoincare)
 *   curvature >0 → unit 3-sphere (project with s3Gnomonic)
 */
export function spcoord(
  h: hyperpoint,
  r: ld,
  progress: ld,
  curvature: ld,
  szoom: ld = 5,
): hyperpoint {
  const acurv = Math.abs(curvature) < 1e-6 ? 1 : Math.abs(curvature);
  const aphi = (r + h[0] + Math.floor(progress)) * (Math.PI / 6); // 30°
  const az = acurv * h[2];
  const height = acurv * (h[1] + r - (progress - Math.floor(progress))) / szoom;
  const c: Curvature = Math.abs(curvature) < 1e-6 ? 0 : curvature < 0 ? -1 : 1;
  const spinPt = xspinpush0(aphi, az, c);
  return mat4Mul(zpush(height, c), spinPt);
}

/**
 * Project an H3 hyperboloid-chart point to the Poincaré ball (R3 coords).
 * Normalizes onto the unit hyperboloid: T = sqrt(1 + x²+y²+z²),
 * then B = P / (1 + T).
 */
export function h3ToPoincare(p: hyperpoint): [ld, ld, ld] {
  const t = Math.sqrt(1 + p[0] * p[0] + p[1] * p[1] + p[2] * p[2]);
  const div = 1 + t;
  return [p[0] / div, p[1] / div, p[2] / div];
}

/**
 * Project an S3 point (unit 3-sphere, w = cos) to R3 gnomonic:
 * B = (x, y, z) / w.
 */
export function s3Gnomonic(p: hyperpoint): [ld, ld, ld] {
  const w = p[3];
  if (Math.abs(w) < 1e-9) return [p[0], p[1], p[2]];
  return [p[0] / w, p[1] / w, p[2] / w];
}

/**
 * Render-space coordinates (R3) for a spcoord result, given the curvature.
 * This is the single projection entry point the staircase demo uses.
 */
export function spcoordRender(
  h: hyperpoint,
  r: ld,
  progress: ld,
  curvature: ld,
  szoom: ld = 5,
): [ld, ld, ld] {
  const p = spcoord(h, r, progress, curvature, szoom);
  if (Math.abs(curvature) < 1e-6) return [p[0], p[1], p[2]];
  if (curvature < 0) return h3ToPoincare(p);
  return s3Gnomonic(p);
}