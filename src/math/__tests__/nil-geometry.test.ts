/**
 * Golden-value tests for nil-geometry.ts.
 *
 * All tests verify against the ported HyperRogue formulas with 1e-9 tolerance.
 */

import type { hyperpoint } from '../hyperpoint';
import { C0 } from '../operations';
import {
  nmSym,
  nmHeis,
  nmHeis2,
  model_used,
  convert,
  convert_ref,
  convert_bonus,
  geodesic_step,
  sym_to_used,
} from '../nil-geometry';

// ─── Test infrastructure ──────────────────────────────────────────────

const TOL = 1e-9;

let passed = 0;
let failed = 0;
const failures: string[] = [];

function approxEq(a: hyperpoint, b: hyperpoint, tol = TOL): boolean {
  for (let i = 0; i < 4; i++) {
    if (Math.abs(a[i] - b[i]) > tol) return false;
  }
  return true;
}

function check(name: string, actual: hyperpoint, expected: hyperpoint) {
  if (approxEq(actual, expected)) {
    passed++;
  } else {
    failed++;
    failures.push(
      `${name}: got [${actual.join(', ')}], expected [${expected.join(', ')}]`,
    );
  }
}

function checkScalar(name: string, actual: number, expected: number) {
  if (Math.abs(actual - expected) <= TOL) {
    passed++;
  } else {
    failed++;
    failures.push(`${name}: got ${actual}, expected ${expected}`);
  }
}

function checkVoid(
  name: string,
  fn: () => void,
  expected: hyperpoint,
) {
  const before = [0, 0, 0, 0] as unknown as hyperpoint;
  // We can't capture "before" state for mutation tests easily with this
  // pattern, so we let the test bodies inline their checks.
}

function heading(label: string) {
  console.log(`\n  ${label}:`);
}

// ─── Tests ────────────────────────────────────────────────────────────

function testConvertSymmetry() {
  heading('convert symmetry (round-trip)');

  // Test points — pick values that produce non-trivial xy/2 terms.
  const testPoints: hyperpoint[] = [
    [1, 2, 3, 1],
    [-1.5, 2.7, -3.14, 1],
    [0, 0, 5, 1],
    [2, 0, -1, 1],
    [0, 3, 4, 1],
    [-2, -3, 1.5, 1],
  ];

  const models = [nmSym, nmHeis, nmHeis2];

  for (const h of testPoints) {
    for (const A of models) {
      for (const B of models) {
        const label = `convert(h, ${A}, ${B}) → convert(·, ${B}, ${A}) ≈ h`;
        const mid = convert(h, A, B);
        const back = convert(mid, B, A);
        check(label, back, h);
      }
    }
  }
}

function testConvertRefRoundTrip() {
  heading('convert_ref round-trip');

  const testPoints: hyperpoint[] = [
    [1, 2, 3, 1],
    [-1.5, 2.7, -3.14, 1],
    [0, 0, 5, 1],
  ];

  const models = [nmSym, nmHeis, nmHeis2];

  for (const h of testPoints) {
    for (const A of models) {
      for (const B of models) {
        const label = `convert_ref(h, ${A}, ${B}) → convert_ref(h, ${B}, ${A}) ≈ original`;
        const copy: hyperpoint = [h[0], h[1], h[2], h[3]];
        convert_ref(copy, A, B);
        convert_ref(copy, B, A);
        check(label, copy, h);
      }
    }
  }
}

function testConvertBonus() {
  heading('convert_bonus');

  // sym_to_heis_bonus(H) = H[0] * H[1] / 2
  // convert_bonus(H, from, to) = sym_to_heis_bonus(H) * (to - from)
  const p: hyperpoint = [3, 4, 10, 1];
  const bonus = p[0] * p[1] / 2; // = 6

  checkScalar('bonus(3,4,10→sym→heis)', convert_bonus(p, nmSym, nmHeis), bonus * (nmHeis - nmSym));
  checkScalar('bonus(3,4,10→heis→sym)', convert_bonus(p, nmHeis, nmSym), bonus * (nmSym - nmHeis));
  checkScalar('bonus(3,4,10→heis→heis2)', convert_bonus(p, nmHeis, nmHeis2), bonus * (nmHeis2 - nmHeis));
  checkScalar('bonus(3,4,10→sym→sym)', convert_bonus(p, nmSym, nmSym), 0);
}

function testConvertFormulas() {
  heading('convert specific model pairs');

  // Verify specific conversions with known inputs.
  // sym_to_heis_bonus(H) = H[0] * H[1] / 2
  // convert(H, A, B): H[2] += x*y/2 * (B - A)

  // nmSym (0) → nmHeis (1): z' = z + x*y/2
  const p1: hyperpoint = [2, 3, 7, 1];
  const r1 = convert(p1, nmSym, nmHeis);
  check('sym→heis', r1, [2, 3, 7 + 2 * 3 / 2, 1]);

  // nmHeis (1) → nmSym (0): z' = z - x*y/2
  const r2 = convert(r1, nmHeis, nmSym);
  check('heis→sym (back)', r2, p1);

  // nmHeis (1) → nmHeis2 (2): z' = z + x*y/2
  const p3: hyperpoint = [2, 3, 7, 1];
  const r3 = convert(p3, nmHeis, nmHeis2);
  check('heis→heis2', r3, [2, 3, 7 + 2 * 3 / 2, 1]);

  // nmHeis2 (2) → nmHeis (1): z' = z - x*y/2
  const r4 = convert(r3, nmHeis2, nmHeis);
  check('heis2→heis (back)', r4, p3);

  // nmSym → nmHeis2: z' = z + x*y/2*(2-0) = z + x*y
  const p5: hyperpoint = [2, 3, 7, 1];
  const r5 = convert(p5, nmSym, nmHeis2);
  check('sym→heis2', r5, [2, 3, 7 + 2 * 3, 1]);

  // nmHeis2 → nmSym: z' = z + x*y/2*(0-2) = z - x*y
  const r6 = convert(r5, nmHeis2, nmSym);
  check('heis2→sym (back)', r6, p5);
}

function testGeodesicStepAtOrigin() {
  heading('geodesic_step at origin');

  // At origin with unit x velocity: moves along x, no z curvature.
  const p1: hyperpoint = [0, 0, 0, 1];
  const v1: hyperpoint = [1, 0, 0, 0];
  geodesic_step(p1, v1);
  check('origin + vx', p1, [1, 0, 0, 1]);

  // At origin with unit y velocity: moves along y, no z curvature.
  const p2: hyperpoint = [0, 0, 0, 1];
  const v2: hyperpoint = [0, 1, 0, 0];
  geodesic_step(p2, v2);
  check('origin + vy', p2, [0, 1, 0, 1]);

  // At origin with unit z velocity: pure vertical.
  const p3: hyperpoint = [0, 0, 0, 1];
  const v3: hyperpoint = [0, 0, 1, 0];
  geodesic_step(p3, v3);
  check('origin + vz', p3, [0, 0, 1, 1]);

  // At origin with diagonal xy velocity: still no z because x*vy - y*vx = 0.
  const p4: hyperpoint = [0, 0, 0, 1];
  const v4: hyperpoint = [1, 1, 0, 0];
  geodesic_step(p4, v4);
  check('origin + vx+vy (diagonal)', p4, [1, 1, 0, 1]);
}

function testGeodesicStepNonOrigin() {
  heading('geodesic_step from non-origin');

  // At [1, 0, 0, 1] with velocity [0, 1, 0, 0]:
  // newX = 1+0 = 1, newY = 0+1 = 1,
  // newZ = 0+0 + (1*1 - 0*0)/2 = 0.5
  const p: hyperpoint = [1, 0, 0, 1];
  const v: hyperpoint = [0, 1, 0, 0];
  geodesic_step(p, v);
  check('from (1,0,0) + vy', p, [1, 1, 0.5, 1]);

  // At [0, 1, 0, 1] with velocity [1, 0, 0, 0]:
  // newX = 0+1 = 1, newY = 1+0 = 1,
  // newZ = 0+0 + (0*0 - 1*1)/2 = -0.5
  const p2: hyperpoint = [0, 1, 0, 1];
  const v2: hyperpoint = [1, 0, 0, 0];
  geodesic_step(p2, v2);
  check('from (0,1,0) + vx', p2, [1, 1, -0.5, 1]);
}

function testGeodesicStepNilGroupProperty() {
  heading('geodesic_step Nil group property');

  // The Nil group multiplication is:
  //   (x1,y1,z1) · (x2,y2,z2) = (x1+x2, y1+y2, z1+z2 + (x1*y2 - x2*y1)/2)
  //
  // geodesic_step(p, v) performs p ← p · v (left multiplication).
  //
  // Property: stepping with v1 then v2 should equal stepping once
  // with the group product of v1 and v2:
  //   step(step(p, v1), v2) = step(p, v1 · v2)

  function nilGroupMultiply(a: hyperpoint, b: hyperpoint): hyperpoint {
    return [
      a[0] + b[0],
      a[1] + b[1],
      a[2] + b[2] + (a[0] * b[1] - a[1] * b[0]) / 2,
      a[3] + b[3] - 1, // keep w = 1
    ];
  }

  const testCases: Array<{
    pos: hyperpoint;
    v1: hyperpoint;
    v2: hyperpoint;
  }> = [
    { pos: [0, 0, 0, 1], v1: [1, 0, 0, 0], v2: [0, 1, 0, 0] },
    { pos: [0, 0, 0, 1], v1: [1, 0, 0.5, 0], v2: [0, 1, -0.3, 0] },
    { pos: [1, 2, 3, 1], v1: [0.5, -0.3, 0.1, 0], v2: [-0.2, 0.7, 0.4, 0] },
    { pos: [-1, 3, 0, 1], v1: [2, -1, 0.5, 0], v2: [-1, 2, -0.5, 0] },
  ];

  for (let i = 0; i < testCases.length; i++) {
    const { pos, v1, v2 } = testCases[i];

    // Two sequential steps.
    const pSeq: hyperpoint = [pos[0], pos[1], pos[2], pos[3]];
    geodesic_step(pSeq, v1);
    geodesic_step(pSeq, v2);

    // Single step with combined velocity.
    const vCombined = nilGroupMultiply(v1, v2);
    const pComb: hyperpoint = [pos[0], pos[1], pos[2], pos[3]];
    geodesic_step(pComb, vCombined);

    check(`Nil group property case ${i}`, pSeq, pComb);
  }
}

function testSymToUsed() {
  heading('sym_to_used');

  // Since model_used === nmSym, sym_to_used is a no-op:
  // convert_ref(H, nmSym, nmSym) adds 0 to z.
  const p: hyperpoint = [3, 4, 5, 1];
  const result = sym_to_used(p);
  check('sym_to_used returns same reference', result, [3, 4, 5, 1]);

  // It also mutates in place (returns same array).
  const q: hyperpoint = [-1, 2, 7, 1];
  const r = sym_to_used(q);
  if (r === q) {
    passed++;
  } else {
    failed++;
    failures.push('sym_to_used should return the same reference');
  }
}

function testModelConstants() {
  heading('model constants');

  checkScalar('nmSym', nmSym, 0);
  checkScalar('nmHeis', nmHeis, 1);
  checkScalar('nmHeis2', nmHeis2, 2);
  checkScalar('model_used', model_used, nmSym);
}

// ─── Main runner ──────────────────────────────────────────────────────

function main() {
  console.log('nil-geometry.ts — golden-value tests');
  console.log(`tolerance = ${TOL}`);

  testModelConstants();
  testConvertSymmetry();
  testConvertRefRoundTrip();
  testConvertBonus();
  testConvertFormulas();
  testGeodesicStepAtOrigin();
  testGeodesicStepNonOrigin();
  testGeodesicStepNilGroupProperty();
  testSymToUsed();

  console.log(`\n─── Results ───`);
  console.log(`passed: ${passed}, failed: ${failed}`);
  if (failures.length > 0) {
    console.log('\nFailures:');
    for (const f of failures) {
      console.log(`  ✗ ${f}`);
    }
    throw new Error(`${failed} test(s) failed`);
  } else {
    console.log('All tests passed.');
  }
}

main();
