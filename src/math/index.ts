/**
 * Math module for Nil Rider web port.
 *
 * Re-exports all types and operations.
 */

export { type hyperpoint, type ld, type transmatrix } from './hyperpoint';

export {
  M_PI, TAU, degree,
  point31, point30, point3,
  C0, C02,
  Id, Zero,
  sqhypot_d, hypot_d, dot_d,
  mat_mul, mat_mul_mm, copy_matrix,
  cspin,
  rgpushxto0, gpushxto0,
  Inverse,
  lerp, ilerp,
  frac, gmod, cyclefix,
  ztangent,
  binsearch,
  det2, det3, det,
  cross_product,
  View, setView, resetView,
} from './operations';
