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
  gradient,
  ztangent,
  binsearch,
  det2, det3, det,
  cross_product,
  View, setView, resetView,
} from './operations';

export {
  nmSym, nmHeis, nmHeis2, model_used,
  pNORMAL, pfLOW_BS_ITER,
  convert_bonus, convert, convert_ref,
  convert_tangent_ref, convert_matrix_ref, checked_convert,
  christoffel, get_acceleration, geodesic_step,
  sym_to_used, formula_exp, inverse_exp,
} from './nil-geometry';
