/// <reference lib="es2023" />
/**
 * Golden-value tests for the Nil Rider math library.
 * Run with: npx tsx src/math/__tests__/operations.test.ts
 * All tolerances are 1e-9 unless otherwise noted.
 */

import {
  M_PI, TAU, degree, point31, point30, point3, C0, C02,
  Id, Zero, cspin, rgpushxto0, gpushxto0, Inverse,
  hypot_d, dot_d, lerp, ilerp, frac, gmod, cyclefix,
  ztangent, binsearch, mat_mul, mat_mul_mm,
  det2, det3, det, cross_product, sqhypot_d, copy_matrix,
  View, setView, resetView,
} from '../index';

import type { hyperpoint, ld, transmatrix } from '../index';

const TOL: ld = 1e-9;
let pass = 0;
let fail = 0;

function ok(cond: boolean, msg: string) {
  if (cond) pass++; else { fail++; console.error(`  FAIL: ${msg}`); }
}

function close(a: ld, e: ld, msg: string, t = TOL) {
  ok(Math.abs(a - e) < t, `${msg}: expected ${e}, got ${a}`);
}

function hpClose(a: hyperpoint, e: hyperpoint, msg: string, t = TOL) {
  for (let i = 0; i < 4; i++) close(a[i], e[i], `${msg}[${i}]`, t);
}

function mxClose(actual: transmatrix, expected: transmatrix, msg: string, t = TOL) {
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++)
      close(actual[i][j], expected[i][j], `${msg}[${i}][${j}]`, t);
}

function isId(M: transmatrix, msg: string, t = TOL) { mxClose(M, Id, msg, t); }

function group(name: string, fn: () => void) {
  try { console.log(`  ${name}`); fn(); }
  catch (e) { console.error(`  ERROR in "${name}":`, e); fail++; }
}

// ─── Tests ────────────────────────────────────────────────────────

group('constants', () => {
  close(M_PI, Math.PI, 'M_PI');
  close(TAU, 2 * Math.PI, 'TAU');
  close(degree, Math.PI / 180, 'degree');
});

group('point constructors', () => {
  hpClose(point31(1, 2, 3), [1, 2, 3, 1], 'point31');
  hpClose(point30(4, 5, 6), [4, 5, 6, 0], 'point30');
  hpClose(point3(7, 8, 9), [7, 8, 9, 1], 'point3');
  hpClose(C0, [0, 0, 0, 1], 'C0');
  hpClose(C02, [0, 0, 0, 0], 'C02');
});

group('sqhypot_d / hypot_d', () => {
  close(sqhypot_d(2, [3, 4, 0, 1]), 25, 'sqhypot_d(2)');
  close(hypot_d(2, [3, 4, 0, 1]), 5, 'hypot_d(2)');
  close(sqhypot_d(3, [1, 2, 3, 1]), 14, 'sqhypot_d(3)');
  close(hypot_d(3, C02), 0, 'hypot_d(3, C02)');
});

group('dot_d', () => {
  close(dot_d(3, [1, 2, 3, 1], [4, 5, 6, 1]), 32, 'dot_d(3) [1,2,3]*[4,5,6]');
  close(dot_d(3, [1, 0, 0, 0], [0, 1, 0, 0]), 0, 'dot_d orthogonal');
});

group('cspin golden', () => {
  const s2 = Math.SQRT1_2; // √2/2
  const c30 = Math.cos(Math.PI / 6);
  const s30 = 0.5;
  const c60 = 0.5;
  const s60 = Math.sin(Math.PI / 3);

  mxClose(cspin(0, 1, Math.PI / 4), [
    [s2, s2, 0, 0],
    [-s2, s2, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ], 'cspin(0,1,PI/4)');

  mxClose(cspin(0, 2, Math.PI / 3), [
    [c60, 0, s60, 0],
    [0, 1, 0, 0],
    [-s60, 0, c60, 0],
    [0, 0, 0, 1],
  ], 'cspin(0,2,PI/3)');

  mxClose(cspin(1, 2, Math.PI / 6), [
    [1, 0, 0, 0],
    [0, c30, s30, 0],
    [0, -s30, c30, 0],
    [0, 0, 0, 1],
  ], 'cspin(1,2,PI/6)');

  isId(cspin(1, 2, 0), 'cspin(1,2,0)');
});

group('rgpushxto0', () => {
  isId(rgpushxto0(C0), 'rgpushxto0(C0)');
  const T = rgpushxto0([2, 3, 5, 1]);
  close(T[0][3], 2, 'T[0][3]');
  close(T[1][3], 3, 'T[1][3]');
  close(T[2][3], 5, 'T[2][3]');
  close(T[2][1], 2, 'T[2][1] = h[0]');
  close(T[2][0], 0, 'T[2][0] = 0');
});

group('gpushxto0', () => {
  isId(gpushxto0(C0), 'gpushxto0(C0)');
  const G = gpushxto0([2, 3, 5, 1]);
  close(G[0][3], -2, 'G[0][3]');
  close(G[1][3], -3, 'G[1][3]');
  close(G[2][3], 1, 'G[2][3] = h0*h1-h2');
  close(G[2][1], -2, 'G[2][1] = -h[0]');
});

group('rgpush/gpush inverses', () => {
  const h: hyperpoint = [1.5, -0.7, 0.3, 1];
  isId(mat_mul_mm(rgpushxto0(h), gpushxto0(h)), 'R*G=Id');
  isId(mat_mul_mm(gpushxto0(h), rgpushxto0(h)), 'G*R=Id');

  const p = mat_mul(rgpushxto0(h), C0);
  close(p[0], h[0], 'rgpush(h)*C0 x');
  close(p[1], h[1], 'rgpush(h)*C0 y');
  close(p[2], h[2], 'rgpush(h)*C0 z');

  hpClose(mat_mul(gpushxto0(h), p), C0, 'gpush(h)*(rgpush(h)*C0)=C0', 1e-10);

  const tiny: hyperpoint = [1e-10, 2e-10, 3e-10, 1];
  isId(mat_mul_mm(rgpushxto0(tiny), gpushxto0(tiny)), 'tiny R*G=Id', 1e-15);
});

group('Inverse', () => {
  isId(Inverse(Id), 'Inverse(Id)');

  const R = cspin(0, 1, Math.PI / 4);
  isId(mat_mul_mm(R, Inverse(R)), 'R*inv(R)=Id');

  const h: hyperpoint = [2, 3, 5, 1];
  mxClose(Inverse(rgpushxto0(h)), gpushxto0(h), 'Inverse(rgpush)=gpush');
  isId(mat_mul_mm(rgpushxto0(h), Inverse(rgpushxto0(h))), 'T*inv(T)=Id');

  const R2 = cspin(0, 2, Math.PI / 3);
  isId(mat_mul_mm(R2, Inverse(R2)), 'cspin*inv(cspin)=Id');
});

group('lerp/ilerp', () => {
  close(lerp(0, 10, 0.5), 5, 'lerp(0,10,0.5)');
  close(lerp(0, 10, 0), 0, 'lerp(0,10,0)');
  close(lerp(0, 10, 1), 10, 'lerp(0,10,1)');
  close(lerp(5, 7, 0.25), 5.5, 'lerp(5,7,0.25)');
  close(lerp(-5, 5, 0.5), 0, 'lerp(-5,5,0.5)');
  close(ilerp(0, 10, 5), 0.5, 'ilerp(0,10,5)');
  close(ilerp(0, 10, 0), 0, 'ilerp(0,10,0)');
  close(ilerp(0, 10, 10), 1, 'ilerp(0,10,10)');
  close(ilerp(-5, 5, 0), 0.5, 'ilerp(-5,5,0)');
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    close(ilerp(3, 8, lerp(3, 8, t)), t, `ilerp(lerp(${t}))`);
  }
});

group('frac', () => {
  close(frac(3.14), 0.14, 'frac(3.14)');
  close(frac(5.0), 0, 'frac(5.0)');
  close(frac(0), 0, 'frac(0)');
  close(frac(-1.5), 0.5, 'frac(-1.5)');
  close(frac(-2.0), 0, 'frac(-2.0)');
});

group('gmod', () => {
  close(gmod(5, 3), 2, 'gmod(5,3)');
  close(gmod(3, 3), 0, 'gmod(3,3)');
  close(gmod(0, 3), 0, 'gmod(0,3)');
  close(gmod(-1, 3), 2, 'gmod(-1,3)');
  close(gmod(-5, 3), 1, 'gmod(-5,3)');
  close(gmod(7, 2.5), 2, 'gmod(7,2.5)');
  close(gmod(-7, 2.5), 0.5, 'gmod(-7,2.5)');
  for (let i = -10; i <= 10; i++) {
    const r = gmod(i, 3);
    ok(r >= 0 && r < 3, `gmod(${i}, 3) in [0,3)`);
  }
});

group('cyclefix', () => {
  close(cyclefix(0.5, 0), 0.5, 'cyclefix(0.5,0)');
  close(cyclefix(TAU - 0.1, 0), TAU - 0.1, 'cyclefix(TAU-0.1,0)');
  // Normalizes to within one TAU of target
  close(cyclefix(4 * Math.PI, 0), TAU, 'cyclefix(2*TAU,0) = TAU (within 1 TAU)');
  close(cyclefix(-2 * Math.PI, 0), -TAU, 'cyclefix(-TAU,0) = -TAU (within 1 TAU)');
  close(cyclefix(TAU + 0.5, 0), 0.5, 'cyclefix(TAU+0.5,0) = 0.5');
  close(cyclefix(-0.5, 0), -0.5, 'cyclefix(-0.5,0) = -0.5 (within TAU of 0)');
});

group('ztangent', () => {
  hpClose(ztangent(3), [0, 0, 3, 0], 'ztangent(3)');
  hpClose(ztangent(0), [0, 0, 0, 0], 'ztangent(0)');
  hpClose(ztangent(-2.5), [0, 0, -2.5, 0], 'ztangent(-2.5)');
});

group('binsearch', () => {
  close(binsearch(0, 10, (x: ld) => x * x > 4, 50), 2, 'binsearch sqrt(4)', 1e-10);
  close(binsearch(0, 10, (x: ld) => x * x * x > 27, 50), 3, 'binsearch cbrt(27)', 1e-10);
  close(binsearch(0, 10, (x: ld) => 2 * x > 10, 50), 5, 'binsearch 2*x>10', 1e-10);
  close(binsearch(0, 10, (x: ld) => x >= 5, 50), 5, 'binsearch x>=5', 1e-10);
  // With 50 iterations, convergence is to hi or lo respectively
  close(binsearch(0, 10, () => true, 50), 0, 'binsearch always true', 1e-10);
  close(binsearch(0, 10, () => false, 50), 10, 'binsearch always false', 1e-10);
});

group('mat_mul', () => {
  hpClose(mat_mul(Id, C0), C0, 'Id*C0');
  // cspin(0,1,PI/2): T[0][0]=0, T[0][1]=1, T[1][0]=-1, T[1][1]=0
  // e0=(1,0) → (0,-1), e1=(0,1) → (1,0)
  const R = cspin(0, 1, Math.PI / 2);
  hpClose(mat_mul(R, [1, 0, 0, 1]), [0, -1, 0, 1], 'R*e0 (90° xy)', 1e-10);
  hpClose(mat_mul(R, [0, 1, 0, 1]), [1, 0, 0, 1], 'R*e1 (90° xy)', 1e-10);
});

group('mat_mul_mm', () => {
  const A = cspin(0, 1, 0.3);
  const B = cspin(1, 2, 0.4);
  const C = cspin(0, 2, 0.5);
  mxClose(mat_mul_mm(mat_mul_mm(A, B), C), mat_mul_mm(A, mat_mul_mm(B, C)), 'assoc', 1e-15);
  mxClose(mat_mul_mm(Id, A), A, 'Id*A=A');
  mxClose(mat_mul_mm(A, Id), A, 'A*Id=A');
});

group('determinant', () => {
  close(det2(Id), 1, 'det2(Id)');
  close(det3(Id), 1, 'det3(Id)');
  close(det(Id), 1, 'det(Id)');
  close(det(cspin(0, 1, 0.3)), 1, 'det(cspin)', 1e-10);

  const S: transmatrix = [[2, 0, 0, 0], [0, 3, 0, 0], [0, 0, 4, 0], [0, 0, 0, 1]];
  close(det2(S), 6, 'det2(diag)');
  close(det3(S), 24, 'det3(diag)');
  close(det(S), 24, 'det(diag)');
});

group('cross_product', () => {
  hpClose(cross_product([1, 0, 0, 0], [0, 1, 0, 0]), [0, 0, 1, 0], 'x×y=z');
  const a: hyperpoint = [1, 2, 3, 0];
  const b: hyperpoint = [4, 5, 6, 0];
  const axb = cross_product(a, b);
  const bxa = cross_product(b, a);
  for (let i = 0; i < 3; i++) close(axb[i], -bxa[i], `a×b=-(b×a)[${i}]`);
  hpClose(cross_product([1, 0, 0, 0], [1, 0, 0, 0]), [0, 0, 0, 0], 'x×x=0');
});

group('copy_matrix', () => {
  const T: transmatrix = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16]];
  const c = copy_matrix(T);
  mxClose(c, T, 'copy');
  c[0][0] = 999;
  close(T[0][0], 1, 'immutable');
});

group('View global', () => {
  isId(View, 'initial View');
  const R = cspin(0, 1, 0.5);
  setView(R);
  close(View[0][0], R[0][0], 'View after setView');
  resetView();
  isId(View, 'View after reset');
});

group('mat_mul with rgpush', () => {
  const h: hyperpoint = [1, 2, 3, 1];
  const T = rgpushxto0(h);
  const p = mat_mul(T, C0);
  close(p[0], h[0], 'T*C0 x');
  close(p[1], h[1], 'T*C0 y');
  close(p[2], h[2], 'T*C0 z');

  const vec: hyperpoint = [0.5, 0, 0, 0];
  close(mat_mul(T, vec)[3], 0, 'T*vector w=0');
});

// ─── Summary ──────────────────────────────────────────────────────

const total = pass + fail;
console.log(`\n${total} tests: ${pass} passed, ${fail} failed`);
