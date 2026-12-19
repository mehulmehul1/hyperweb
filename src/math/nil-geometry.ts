/**
 * Nil geometry model conversion, geodesic stepping, exponential and
 * inverse exponential maps.
 *
 * Ported verbatim from HyperRogue 13.1l:
 *   - nonisotropic.cpp (namespace nilv, lines 753-887; nisot::geodesic_step)
 *   - rogueviz/nilrider/timestamp.cpp (sym_to_used)
 *
 * Coordinate models:
 *   nmSym (0)   — rotationally symmetric model of Nil (active default)
 *   nmHeis (1)  — Heisenberg model
 *   nmHeis2 (2) — alternate Heisenberg model
 */

import type { hyperpoint, transmatrix } from './hyperpoint';
import { TAU, degree, hypot_d, point3, point31 } from './operations';

// ─── Model constants ────────────────────────────────────────────────

/** Rotationally symmetric model of Nil (nonisotropic.cpp:757). */
export const nmSym = 0;

/** Heisenberg model (nonisotropic.cpp:757). */
export const nmHeis = 1;

/** Alternate Heisenberg model. */
export const nmHeis2 = 2;

/** Active model in HyperRogue / Nil Rider (nonisotropic.cpp:761). */
export const model_used = nmSym;

// ─── inverse_exp precision flags ────────────────────────────────────

/** Default precision flag for get_inverse_exp (20 bisection iterations). */
export const pNORMAL = 0;

/** Low binary-search iteration flag for get_inverse_exp (5 iterations). */
export const pfLOW_BS_ITER = 1 << 2;

// ─── Internal helpers ───────────────────────────────────────────────

/**
 * sym_to_heis_bonus — z-correction between symmetric and Heisenberg models.
 * Ported from nilv::sym_to_heis_bonus (nonisotropic.cpp:764).
 */
function sym_to_heis_bonus(H: hyperpoint): number {
  return (H[0] * H[1]) / 2;
}

// ─── Exported conversion functions ───────────────────────────────────

/**
 * convert_bonus — z delta when converting models.
 * Ported from nilv::convert_bonus (nonisotropic.cpp:768).
 */
export function convert_bonus(H: hyperpoint, from: number, to: number): number {
  return sym_to_heis_bonus(H) * (to - from);
}

/**
 * convert — convert a point between Nil models, returning a new hyperpoint.
 * Ported from nilv::convert (nonisotropic.cpp:772).
 */
export function convert(H: hyperpoint, from: number, to: number): hyperpoint {
  return [H[0], H[1], H[2] + convert_bonus(H, from, to), H[3]];
}

/**
 * convert_ref — convert a point between Nil models in place.
 * Ported from nilv::convert_ref (nonisotropic.cpp:777).
 */
export function convert_ref(H: hyperpoint, from: number, to: number): void {
  H[2] += sym_to_heis_bonus(H) * (to - from);
}

/**
 * convert_tangent_ref — convert a tangent vector `v` at point `at` between Nil models in place.
 * Ported from nilv::convert_tangent_ref (nonisotropic.cpp:781).
 */
export function convert_tangent_ref(
  at: hyperpoint,
  v: hyperpoint,
  from: number,
  to: number,
): void {
  v[2] += ((at[0] * v[1] + at[1] * v[0]) * (to - from)) / 2;
}

/**
 * convert_matrix_ref — convert a 4x4 transmatrix between Nil models in place.
 * Ported from nilv::convert_ref(transmatrix&, ld, ld) (nonisotropic.cpp:785).
 */
export function convert_matrix_ref(T: transmatrix, from: number, to: number): void {
  const at: hyperpoint = [T[0][3], T[1][3], T[2][3], T[3][3]];
  convert_ref(at, from, to);
  T[2][3] = at[2];
  for (let col = 0; col < 3; col++) {
    const v: hyperpoint = [T[0][col], T[1][col], T[2][col], T[3][col]];
    convert_tangent_ref(at, v, from, to);
    T[2][col] = v[2];
  }
}

/**
 * checked_convert — Nil-guarded convert (in Nil geometry, identical to convert).
 * Ported from nilv::checked_convert (nonisotropic.cpp:793).
 */
export function checked_convert(H: hyperpoint, from: number, to: number): hyperpoint {
  return convert(H, from, to);
}

// ─── Geodesic stepping (RK4 with Nil Christoffel Symbols) ───────────

/**
 * Nil Christoffel symbols calculation.
 * Ported verbatim from nilv::christoffel (nonisotropic.cpp:798).
 */
export function christoffel(
  pos: hyperpoint,
  vel: hyperpoint,
  tra: hyperpoint,
  model: number = model_used,
): hyperpoint {
  const c: hyperpoint = [0, 0, 0, 0];
  const x = pos[0];
  const y = pos[1];
  const mu = model;

  c[0] =
    vel[0] * tra[1] * ((y * (mu - 1)) / 4) +
    vel[1] * tra[0] * ((y * (mu - 1)) / 4) +
    vel[1] * tra[1] * ((x * (mu + 1)) / 2) +
    vel[1] * tra[2] * -0.5 +
    vel[2] * tra[1] * -0.5;

  c[1] =
    vel[0] * tra[0] * ((y * (1 - mu)) / 2) +
    vel[0] * tra[1] * ((-x * (mu + 1)) / 4) +
    vel[0] * tra[2] * 0.5 +
    vel[1] * tra[0] * ((-x * (mu + 1)) / 4) +
    vel[2] * tra[0] * 0.5;

  c[2] =
    vel[0] * tra[0] * ((x * y * (1 - mu * mu)) / 4) +
    vel[0] *
      tra[1] *
      ((-mu * mu * x * x) / 8 +
        (mu * mu * y * y) / 8 -
        (mu * x * x) / 4 -
        (mu * y * y) / 4 +
        mu / 2 -
        (x * x) / 8 +
        (y * y) / 8) +
    vel[0] * tra[2] * ((x * (mu + 1)) / 4) +
    vel[1] *
      tra[0] *
      ((-mu * mu * x * x) / 8 +
        (mu * mu * y * y) / 8 -
        (mu * x * x) / 4 -
        (mu * y * y) / 4 +
        mu / 2 -
        (x * x) / 8 +
        (y * y) / 8) +
    vel[1] * tra[1] * ((x * y * (mu * mu - 1)) / 4) +
    vel[1] * tra[2] * ((y * (1 - mu)) / 4) +
    vel[2] * tra[0] * ((x * (mu + 1)) / 4) +
    vel[2] * tra[1] * ((y * (1 - mu)) / 4);

  return c;
}

export function get_acceleration(at: hyperpoint, vel: hyperpoint): hyperpoint {
  return christoffel(at, vel, vel);
}

/**
 * geodesic_step — 4th-order Runge-Kutta (RK4) step along a Nil geodesic.
 * Ported from nisot::geodesic_step (nonisotropic.cpp).
 *
 * Mutates BOTH position `at` and velocity `vel` in place.
 */
export function geodesic_step(at: hyperpoint, vel: hyperpoint): void {
  const acc1 = get_acceleration(at, vel);

  const at2: hyperpoint = [at[0] + vel[0] / 2, at[1] + vel[1] / 2, at[2] + vel[2] / 2, 1];
  const vel2: hyperpoint = [vel[0] + acc1[0] / 2, vel[1] + acc1[1] / 2, vel[2] + acc1[2] / 2, 0];
  const acc2 = get_acceleration(at2, vel2);

  const at3: hyperpoint = [
    at[0] + vel[0] / 2 + acc1[0] / 4,
    at[1] + vel[1] / 2 + acc1[1] / 4,
    at[2] + vel[2] / 2 + acc1[2] / 4,
    1,
  ];
  const vel3: hyperpoint = [vel[0] + acc2[0] / 2, vel[1] + acc2[1] / 2, vel[2] + acc2[2] / 2, 0];
  const acc3 = get_acceleration(at3, vel3);

  const at4: hyperpoint = [
    at[0] + vel[0] + acc2[0] / 2,
    at[1] + vel[1] + acc2[1] / 2,
    at[2] + vel[2] + acc2[2] / 2,
    1,
  ];
  const vel4: hyperpoint = [vel[0] + acc3[0], vel[1] + acc3[1], vel[2] + acc3[2], 0];
  const acc4 = get_acceleration(at4, vel4);

  at[0] += vel[0] + (acc1[0] + acc2[0] + acc3[0]) / 6;
  at[1] += vel[1] + (acc1[1] + acc2[1] + acc3[1]) / 6;
  at[2] += vel[2] + (acc1[2] + acc2[2] + acc3[2]) / 6;

  vel[0] += (acc1[0] + 2 * acc2[0] + 2 * acc3[0] + acc4[0]) / 6;
  vel[1] += (acc1[1] + 2 * acc2[1] + 2 * acc3[1] + acc4[1]) / 6;
  vel[2] += (acc1[2] + 2 * acc2[2] + 2 * acc3[2] + acc4[2]) / 6;
}

// ─── sym_to_used ─────────────────────────────────────────────────────

/**
 * sym_to_used — converts from the symmetric model (nmSym) to the active model.
 * Ported from sym_to_used (rogueviz/nilrider/timestamp.cpp:11).
 */
export function sym_to_used(H: hyperpoint): hyperpoint {
  convert_ref(H, nmSym, model_used);
  return H;
}

// ─── formula_exp ─────────────────────────────────────────────────────

/**
 * formula_exp — Nil exponential map (tangent vector at origin -> point in Nil).
 * Ported verbatim from nilv::formula_exp (nonisotropic.cpp:825-845).
 */
export function formula_exp(v: hyperpoint): hyperpoint {
  if (v[0] === 0 && v[1] === 0) return point31(v[0], v[1], v[2]);

  if (v[2] === 0) return convert(point31(v[0], v[1], 0), nmSym, model_used);

  const alpha = Math.atan2(v[1], v[0]);
  const w = v[2];
  const c = Math.hypot(v[0], v[1]) / v[2];

  return convert(
    point31(
      2 * c * Math.sin(w / 2) * Math.cos(w / 2 + alpha),
      2 * c * Math.sin(w / 2) * Math.sin(w / 2 + alpha),
      w *
        (1 +
          ((c * c) / 2) *
            (1 - Math.sin(w) / w + ((1 - Math.cos(w)) / w) * Math.sin(w + 2 * alpha))),
    ),
    nmHeis,
    model_used,
  );
}

// ─── nisot::inverse_exp (the generic one used by set_view) ───────────

/**
 * inverse_exp as defined by nisot::inverse_exp (nonisotropic.cpp:1971) —
 * this is what hypgraph.cpp's set_view calls, NOT nilv::get_inverse_exp.
 *
 * For Nil, `translatable` is true (euclid || nonisotropic), so
 * zlevel(h) = h[LDIM] = h[3].
 */
export function nisot_inverse_exp(h: hyperpoint): hyperpoint {
  const res: hyperpoint = [0, 0, 0, 0];
  res[2] = h[3];
  const f = Math.exp(-res[2]);
  const hh: hyperpoint = [h[0] * f, h[1] * f, h[2] * f, h[3] * f];
  let r = Math.hypot(hh[0], hh[1]);
  if (r < 1e-6) {
    res[0] = hh[0];
    res[1] = hh[1];
  } else {
    const c = Math.acos(Math.max(-1, Math.min(1, hh[2])));
    r = c / r;
    res[0] = hh[0] * r;
    res[1] = hh[1] * r;
  }
  return res;
}

// ─── inverse_exp ─────────────────────────────────────────────────────

/**
 * inverse_exp — CPU inverse of the Nil exponential map.
 * Ported verbatim from nilv::get_inverse_exp (nonisotropic.cpp:847-887).
 *
 * Returns a tangent vector via point3(...) (w = 0).
 * Precision flag: pNORMAL (20 bisection iterations) or pfLOW_BS_ITER (5 iterations).
 */
export function inverse_exp(H_orig: hyperpoint, prec: number = pNORMAL): hyperpoint {
  const h: hyperpoint = [H_orig[0], H_orig[1], H_orig[2], H_orig[3]];

  const side = convert(h, model_used, nmSym)[2];
  convert_ref(h, model_used, nmHeis);

  if (hypot_d(2, h) < 1e-6) {
    return point3(h[0], h[1], h[2]);
  }

  let wmin: number;
  let wmax: number;
  if (side > 1e-6) {
    wmin = 0;
    wmax = TAU;
  } else if (side < -1e-6) {
    wmin = -TAU;
    wmax = 0;
  } else {
    return point3(h[0], h[1], 0);
  }

  const alpha_total = h[0] !== 0 ? Math.atan(h[1] / h[0]) : 90 * degree;

  let b: number;
  if (Math.abs(h[0]) > Math.abs(h[1])) {
    b = h[0] / 2 / Math.cos(alpha_total);
  } else {
    b = h[1] / 2 / Math.sin(alpha_total);
  }

  const s = Math.sin(2 * alpha_total);

  const max_iter = (prec & pfLOW_BS_ITER) !== 0 ? 5 : 20;

  for (let it = 0; ; it++) {
    const w = (wmin + wmax) / 2;
    const z = b * b * (s + (Math.sin(w) - w) / (Math.cos(w) - 1)) + w;

    if (it === max_iter) {
      const alpha = alpha_total - w / 2;
      const c = b / Math.sin(w / 2);
      return point3(c * w * Math.cos(alpha), c * w * Math.sin(alpha), w);
    }
    if (h[2] > z) wmin = w;
    else wmax = w;
  }
}
