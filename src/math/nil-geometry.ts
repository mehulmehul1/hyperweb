/**
 * Nil geometry model conversion and geodesic stepping.
 *
 * Ported from HyperRogue's nonisotropic.cpp (nilv and nisot namespaces)
 * and rogueviz/nilrider/timestamp.cpp (sym_to_used).
 *
 * Three coordinate models are supported:
 *   nmSym (0) — rotationally symmetric model of Nil
 *   nmHeis (1) — Heisenberg model
 *   nmHeis2 (2) — alternate Heisenberg model
 *
 * Model conversions are performed via a linear delta formula:
 *   z' = z + (x * y / 2) × (to - from)
 *
 * Geodesic stepping uses the left-multiplication formula of the Nil Lie group.
 */

import type { hyperpoint } from './hyperpoint';

// ─── Model constants ────────────────────────────────────────────────

/** Rotationally symmetric model of Nil. */
export const nmSym = 0;

/** Heisenberg model. */
export const nmHeis = 1;

/** Alternate Heisenberg model. */
export const nmHeis2 = 2;

/** The model currently in use (nmSym by default). */
export const model_used = nmSym;

// ─── Internal helpers ───────────────────────────────────────────────

/**
 * sym_to_heis_bonus — the z-correction between symmetric and Heisenberg models.
 * Ported from nilv::sym_to_heis_bonus (nonisotropic.cpp:764).
 */
function sym_to_heis_bonus(H: hyperpoint): number {
  return H[0] * H[1] / 2;
}

// ─── Exported conversion functions ───────────────────────────────────

/**
 * convert_bonus — returns the delta to add to z when converting models.
 * Ported from nilv::convert_bonus (nonisotropic.cpp:768).
 *
 * @param H   The point being converted (x, y used for bonus calculation).
 * @param from  Source model (nmSym / nmHeis / nmHeis2).
 * @param to    Target model (nmSym / nmHeis / nmHeis2).
 * @returns The adjustment to apply to H[2].
 */
export function convert_bonus(H: hyperpoint, from: number, to: number): number {
  return sym_to_heis_bonus(H) * (to - from);
}

/**
 * convert — converts a point between Nil models, returning a new point.
 * Ported from nilv::convert (nonisotropic.cpp:772).
 *
 * @param H     The point in source-model coordinates.
 * @param from  Source model constant.
 * @param to    Target model constant.
 * @returns     A new hyperpoint in target-model coordinates.
 */
export function convert(H: hyperpoint, from: number, to: number): hyperpoint {
  const result: hyperpoint = [
    H[0],
    H[1],
    H[2] + convert_bonus(H, from, to),
    H[3],
  ];
  return result;
}

/**
 * convert_ref — converts a point between Nil models in place.
 * Ported from nilv::convert_ref (nonisotropic.cpp:777).
 *
 * @param H     The point to convert (mutated in place).
 * @param from  Source model constant.
 * @param to    Target model constant.
 */
export function convert_ref(H: hyperpoint, from: number, to: number): void {
  H[2] += sym_to_heis_bonus(H) * (to - from);
}

// ─── Geodesic stepping (RK4 with Nil Christoffel Symbols) ───────────

/**
 * Nil Christoffel symbols calculation.
 * Ported from nilv::christoffel (nonisotropic.cpp:798) with model_used = nmSym (0).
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
 * Ported from nisot::geodesic_step (nonisotropic.cpp:3115).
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
 *
 * Since model_used === nmSym by default, this is effectively a no-op
 * (convert_ref with from=nmSym, to=nmSym adds zero).
 *
 * @param H  Point in symmetric-model coordinates (mutated in place).
 * @returns  The same hyperpoint reference (after in-place conversion).
 */
export function sym_to_used(H: hyperpoint): hyperpoint {
  convert_ref(H, nmSym, model_used);
  return H;
}

// ─── inverse_exp ─────────────────────────────────────────────────────

/**
 * inverse_exp — Inverse of Nil exponential map (Fermat / geodesic perspective).
 * Ported from nilv::get_inverse_exp (nonisotropic.cpp:847).
 *
 * Given a point H in Nil coordinates (camera local space), returns its
 * direction and distance vector (geodesic coordinates) for 3D perspective projection.
 */
export function inverse_exp(H_orig: hyperpoint): hyperpoint {
  const h: hyperpoint = [...H_orig] as hyperpoint;

  // Convert to Heisenberg model for calculation
  const side = convert(h, model_used, nmSym)[2];
  convert_ref(h, model_used, nmHeis);

  const hypXY = Math.hypot(h[0], h[1]);
  if (hypXY < 1e-6) {
    return [h[0], h[1], h[2], 1];
  }

  let wmin: number;
  let wmax: number;

  if (side > 1e-6) {
    wmin = 0;
    wmax = 2 * Math.PI;
  } else if (side < -1e-6) {
    wmin = -2 * Math.PI;
    wmax = 0;
  } else {
    return [h[0], h[1], 0, 1];
  }

  const alphaTotal = h[0] !== 0 ? Math.atan(h[1] / h[0]) : Math.PI / 2;

  let b: number;
  if (Math.abs(h[0]) > Math.abs(h[1])) {
    b = h[0] / (2 * Math.cos(alphaTotal));
  } else {
    b = h[1] / (2 * Math.sin(alphaTotal));
  }

  const s = Math.sin(2 * alphaTotal);

  let w = 0;
  for (let it = 0; it < 30; it++) {
    w = (wmin + wmax) / 2;
    const absW = Math.abs(w);
    const trigTerm = absW < 0.1
      ? w / 3 + (w * w * w) / 90 + (w * w * w * w * w) / 2520
      : (Math.sin(w) - w) / (Math.cos(w) - 1);
    const z = b * b * (s + trigTerm) + w;

    if (h[2] > z) {
      wmin = w;
    } else {
      wmax = w;
    }
  }

  w = (wmin + wmax) / 2;
  const alpha = alphaTotal - w / 2;
  const c = b / Math.sin(w / 2);

  return [
    c * w * Math.cos(alpha),
    c * w * Math.sin(alpha),
    w,
    1,
  ];
}

