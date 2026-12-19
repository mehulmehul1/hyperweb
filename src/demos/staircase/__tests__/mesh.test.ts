import { describe, expect, it } from 'vitest';
import { buildStaircaseMesh, ringsSkipped } from '../mesh';
import { cGradient, subImageUV } from '../texture';
import { spcoord, h3ToPoincare, spcoordRender } from '../../../engine/math/h3-geometry';
import type { hyperpoint, transmatrix } from '../../../math/hyperpoint';

const approx = (a: number, b: number, eps = 1e-9): boolean => Math.abs(a - b) < eps;
const vecEq = (a: number[], b: number[], eps = 1e-9): boolean =>
  a.length === b.length && a.every((v, i) => approx(v, b[i], eps));

/** RotZ about the C++ z axis (staircase vertical). */
function rotZ(theta: number): transmatrix {
  const c = Math.cos(theta), s = Math.sin(theta);
  return [
    [c, -s, 0, 0],
    [s, c, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
}

function matMul(T: transmatrix, h: hyperpoint): hyperpoint {
  const r: number[] = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) r[i] += T[i][j] * h[j];
  return [r[0], r[1], r[2], r[3]];
}

describe('gradient (colors.cpp:79 port)', () => {
  it('interpolates per byte', () => {
    // 0 → 0x804000 at v = midpoint (dir -1..1)
    const mid = cGradient(0, 0x804000, -1, 0, 1);
    expect((mid >> 0) & 0xff).toBe(0x40); // R
    expect((mid >> 8) & 0xff).toBe(0x20); // G
    expect((mid >> 16) & 0xff).toBe(0x00); // B
    expect((mid >> 24) & 0xff).toBe(0x00); // A (0 in C++ too)
  });

  it('saturates at the endpoints with rounding like C++', () => {
    const end = cGradient(0, 0xffd500, 0, 1, 1);
    expect((end & 0xff) & 0xff).toBe(0x00);
    expect((end >> 8) & 0xff).toBe(0xd5);
    expect((end >> 16) & 0xff).toBe(0xff);
  });
});

describe('subImageUV grid layout (staircase.cpp:101-103)', () => {
  it('maps k to the 4×4 grid rows/columns', () => {
    expect(subImageUV(0, 0.5, 0.5)).toEqual([0.125, 0.125]);
    expect(subImageUV(2, 0.5, 0.5)).toEqual([0.625, 0.125]); // (k&3)=2
    expect(subImageUV(8, 0.5, 0.5)).toEqual([0.125, 0.625]); // (k>>2)=2
    expect(subImageUV(12, 0.5, 0.5)).toEqual([0.125, 0.875]);
  });
});

describe('basic spcoord goldens (staircase.cpp:21-24, Euclid)', () => {
  it('step origin at r=0 stays at (0,0,1)', () => {
    const p = spcoord([0, 0, 1, 1], 0, 0, 0);
    expect(vecEq([p[0], p[1], p[2]], [0, 0, 1])).toBe(true);
  });

  it('ring r=1 is ring r=0 rotated 30° and pushed up acurv/szoom', () => {
    // hand-computed: spinPt(30°, z=1) = (cos30°, −sin30°, 1), then zpush(1/5)
    const p = spcoord([0, 0, 1, 1], 1, 0, 0);
    expect(vecEq([p[0], p[1], p[2]], [Math.cos(Math.PI / 6), -Math.sin(Math.PI / 6), 1.2], 1e-12)).toBe(true);
  });

  it('general ring rotation identity: spcoord(h,r+1) = RotZ(30°)·zpush(1/5)·spcoord(h,r)', () => {
    for (const curvature of [0, -0.3, 0.25]) {
      const h: hyperpoint = [0.4, 0.7, 1.3, 1];
      const acurv = Math.abs(curvature) < 1e-6 ? 1 : Math.abs(curvature);
      const a = spcoord(h, 5, 0, curvature);
      const b = spcoord(h, 6, 0, curvature);
      const expected = matMul(rotZ(Math.PI / 6), matMul(zpushM(acurv / 5, curvature), a));
      for (let i = 0; i < 4; i++) expect(approx(b[i], expected[i], 1e-9)).toBe(true);
    }
  });
});

/** zpush by scalar (h3-geometry port) — for composing with spcoord output. */
function zpushM(z: number, curvature: number): transmatrix {
  if (Math.abs(curvature) < 1e-6) {
    const T: number[][] = [
      [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, z], [0, 0, 0, 1],
    ];
    return T as transmatrix;
  }
  const c = curvature < 0 ? Math.cosh(z) : Math.cos(z);
  const s = curvature < 0 ? Math.sinh(z) : Math.sin(z);
  if (curvature > 0) {
    return [
      [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, c, s], [0, 0, -s, c],
    ] as unknown as transmatrix;
  }
  return [
    [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, c, s], [0, 0, s, c],
  ] as unknown as transmatrix;
}

describe('mesh construction (make_staircase port)', () => {
  it('vertex and triangle counts: 2·maxr rings × 16·prec² tris', () => {
    for (const [maxr, prec] of [[3, 2], [10, 1], [5, 4]] as const) {
      const m = buildStaircaseMesh({ maxr, prec, curvature: 0 });
      expect(m.triangles).toBe(2 * maxr * 16 * prec * prec);
      expect(m.vertexCount).toBe(m.triangles * 3);
      expect(m.positions.length).toBe(m.vertexCount * 3);
      expect(m.uvs.length).toBe(m.vertexCount * 2);
      expect(m.k.length).toBe(m.vertexCount);
    }
  });

  it('primitive → sub-image mapping per ring (assigned mode)', () => {
    const m = buildStaircaseMesh({ maxr: 1, prec: 2, curvature: 0 });
    // Each of the 8 primitives per ring has 2·prec²·3 = 24 vertices (prec=2).
    const perPrim = 2 * 2 * 2 * 3;
    const expected = [0, 0, 0, 0, 2, 5, 8, 7];
    for (let j = 0; j < 8; j++) {
      for (let v = 0; v < perPrim; v++) {
        expect(m.k[j * perPrim + v]).toBe(expected[j]);
      }
    }
  });

  it('every ring repeats the same primitive uv range', () => {
    const m = buildStaircaseMesh({ maxr: 2, prec: 2, curvature: 0 });
    const perRing = m.vertexCount / 4;
    for (let i = 0; i < perRing; i++) {
      expect(m.uvs[i * 2]).toBe(m.uvs[(i + perRing) * 2]);
      expect(m.uvs[i * 2 + 1]).toBe(m.uvs[(i + perRing) * 2 + 1]);
    }
  });

  it('Euclidean ring r sits at axial height r/szoom (+1 from cos_auto)', () => {
    const m = buildStaircaseMesh({ maxr: 2, prec: 1, curvature: 0 });
    // step primitive: h=(0,0,1) → first vertex of each ring: ring r → z = 1 + r/5
    const perRing = m.vertexCount / 4;
    const axial = (r: number): number => {
      // rings are emitted from r=-maxr upward; ring r is (r + maxr)-th
      const idx = (r + 2) * perRing;
      return m.positions[idx * 3 + 2];
    };
    expect(axial(-2)).toBeCloseTo(1 - 2 / 5, 10);
    expect(axial(0)).toBeCloseTo(1, 10);
    expect(axial(1)).toBeCloseTo(1 + 1 / 5, 10);
  });

  it('the world is 12-periodic in progress (staircase.cpp:21-24)', () => {
    // progress+12 → aphi+360° and same frac → identical point (all curvatures)
    const h: hyperpoint = [0.3, 0.6, 1.4, 1];
    for (const curvature of [0, -0.3, 0.25]) {
      const a = spcoord(h, 3, 0.7, curvature);
      const b = spcoord(h, 3, 12.7, curvature);
      for (let i = 0; i < 4; i++) expect(approx(a[i], b[i], 1e-9)).toBe(true);
    }
  });
});

describe('curvature culling (staircase.cpp:162-165)', () => {
  it('keeps all rings in Euclid', () => {
    expect(ringsSkipped(10, 0)).toBe(20);
    expect(buildStaircaseMesh({ maxr: 10, prec: 1, curvature: 0 }).triangles).toBe(20 * 16);
  });

  it('hyperbolic culls |r·acurv| > 7·12', () => {
    const kept = ringsSkipped(20, -1);
    // keep |r|·1 ≤ 84 → r ∈ [-20,20) all pass... need bigger maxr to see culling
    expect(kept).toBe(40);
    const kept2 = ringsSkipped(100, -1);
    // |r| ≤ 84 → 169 rings
    expect(kept2).toBe(169);
  });

  it('spherical culls |acurv·r/szoom| > π', () => {
    const kept = ringsSkipped(100, 1, 5);
    // |r|/5 ≤ π → r ∈ [-15,16) → 31 rings
    expect(kept).toBe(31);
  });
});

describe('hyperbolic log-spiral signature', () => {
  it('Poincaré ring radii converge (the demo’s premise)', () => {
    const radius = (r: number): number => {
      const p = spcoordRender([0.5, 0.5, 1.5, 1], r, 0, -0.3);
      return Math.hypot(p[0], p[1]);
    };
    const rs = [0, 4, 8, 12, 16].map((r) => radius(r));
    // distances between consecutive rings shrink as r grows — the spiral
    // crowds toward the Poincaré horizon instead of receding linearly.
    const gaps = [1, 2, 3, 4].map((i) => rs[i + 1] - rs[i]);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeLessThan(gaps[i - 1]);
    // and Euclidean rings keep a constant 0.2 axial step
    const eu = [0, 1, 2].map((r) => spcoordRender([0.5, 0.5, 1.5, 1], r, 0, 0)[2]);
    expect(eu[1] - eu[0]).toBeCloseTo(0.2, 10);
    expect(eu[2] - eu[1]).toBeCloseTo(0.2, 10);
  });
});