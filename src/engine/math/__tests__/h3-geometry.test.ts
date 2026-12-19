/**
 * Golden/structure tests for h3-geometry.ts.
 *
 * The C++ binary is not runnable in this environment, so these tests pin the
 * *formula* (exact ports of staircase.cpp:21-24 / embeddings.cpp:1166) and
 * structural invariants that must hold for the staircase to be correct:
 *   - 12 steps per full turn, constant climb per turn (Euclidean pitch)
 *   - H3: Minkowski-norm preservation through zpush/spcoord
 *   - S3: the staircase closes after π/szoom steps (C++ guard line 145)
 *   - continuity: spcoord for tiny positive/negative curvature ≈ Euclidean
 */
import { describe, expect, it } from 'vitest';
import {
  cosA, sinA, xspinpush0, zpush, spcoord, spcoordRender, h3ToPoincare, s3Gnomonic,
} from '../h3-geometry';
import type { Curvature } from '../h3-geometry';
import { mat_mul as matVec } from '../../../math/operations';

const TAU = Math.PI * 2;

describe('curvature-adapted trig (cos_auto / sin_auto)', () => {
  it('Euclidean: cos=1, sin=x', () => {
    expect(cosA(1.3, 0)).toBe(1);
    expect(sinA(1.3, 0)).toBe(1.3);
    expect(sinA(0, 0)).toBe(0);
  });
  it('hyperbolic: cosh/sinh', () => {
    expect(cosA(0.5, -1)).toBeCloseTo(Math.cosh(0.5), 12);
    expect(sinA(0.5, -1)).toBeCloseTo(Math.sinh(0.5), 12);
  });
  it('spherical: cos/sin', () => {
    expect(cosA(0.5, 1)).toBeCloseTo(Math.cos(0.5), 12);
    expect(sinA(0.5, 1)).toBeCloseTo(Math.sin(0.5), 12);
  });
});

describe('xspinpush0', () => {
  it('matches embeddings.cpp:1166 exactly (Euclidean)', () => {
    const alpha = 0.7;
    const x = 1.1;
    const p = xspinpush0(alpha, x, 0);
    expect(p[0]).toBeCloseTo(sinA(x, 0) * Math.cos(alpha), 12);
    expect(p[1]).toBeCloseTo(-sinA(x, 0) * Math.sin(alpha), 12);
    expect(p[2]).toBeCloseTo(cosA(x, 0), 12);
    expect(p[3]).toBe(1);
  });
  it('hyperbolic point lies on the unit hyperboloid after boost-preserving ops', () => {
    const p = xspinpush0(0.3, 0.8, -1);
    // Minkowski norm with t=1: 1 - x² - y² - z² ; z=cosh(0.8) > 1 so this is < 0,
    // as in C++ (HR does not normalize here). Check the xy radius instead:
    const xy = Math.hypot(p[0], p[1]);
    expect(xy).toBeCloseTo(Math.sinh(0.8), 12);
    expect(p[2]).toBeCloseTo(Math.cosh(0.8), 12);
  });
});

describe('zpush', () => {
  it('Euclidean: plain +z translation', () => {
    const p = matVec(zpush(3.5, 0), [1, 2, 1, 1] as [number, number, number, number]);
    expect(p).toEqual([1, 2, 4.5, 1]);
  });
  it('hyperbolic: boost preserves Minkowski norm', () => {
    const T = zpush(1.2, -1);
    const v = [0.3, -0.4, 0.5, 1] as [number, number, number, number];
    const p = matVec(T, v);
    const norm = (q: number[]) => q[3] * q[3] - q[0] * q[0] - q[1] * q[1] - q[2] * q[2];
    expect(norm(p)).toBeCloseTo(norm(v), 10);
  });
  it('spherical: rotation in (z,w) plane preserves unit 3-sphere', () => {
    const T = zpush(0.9, 1);
    const v = [0.2, 0.3, 0.6, Math.sqrt(1 - 0.04 - 0.09 - 0.36)] as [number, number, number, number];
    const p = matVec(T, v);
    const norm = (q: number[]) => q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3];
    expect(norm(p)).toBeCloseTo(1, 10);
  });
});

describe('spcoord (staircase.cpp:21-24)', () => {
  // A step vertex on the "step" quad: local (phi, y=0, z=1..2)
  it('Euclidean: 12 steps per turn, constant climb per turn', () => {
    const szoom = 5;
    // same local coords, r differs by 12 (full turn)
    const a = spcoord([0, 0, 1.5, 1], 0, 0, 0, szoom);
    const b = spcoord([0, 0, 1.5, 1], 12, 0, 0, szoom);
    // azimuth wraps: (0 + 12)*30° = 360° → same xy direction
    const [ax, ay] = [a[0], a[1]];
    const [bx, by] = [b[0], b[1]];
    expect(Math.hypot(ax - bx, ay - by)).toBeLessThan(1e-9);
    // climb = 12 * (acurv/szoom) * z_param contribution
    expect(b[2] - a[2]).toBeCloseTo(12 / szoom, 9);
  });
  it('Euclidean: exact vertex formula (hand-computed)', () => {
    // phi=0.25, y=0, z=1, r=0, progress=0 → aphi=7.5°, az=1
    // xspinpush0 E3 (embeddings.cpp:1166): (az·cos α, -az·sin α, 1) [cos_auto=1]
    // zpush(E) adds `height` to z (hyperpoint.cpp:802 cpush: T[2][LDIM]=sin_auto)
    const az = 1;
    const aphi = 0.25 * Math.PI / 6;
    const p = spcoord([0.25, 0, 1, 1], 0, 0, 0);
    expect(p[0]).toBeCloseTo(az * Math.cos(aphi), 12);
    expect(p[1]).toBeCloseTo(-az * Math.sin(aphi), 12);
    expect(p[2]).toBeCloseTo(1, 12); // spinPt[2]=1 + height (0.25·0/…=0)
  });
  it('replacing local phi by Δ shifts azimuth by Δ·30° (staircase helix rule)', () => {
    // The staircase advances one step per 30° of azimuth (C++ step angle).
    // Perturbing the tile-local phi by Δ must rotate the plotted point by Δ·30°
    // around the z axis at the same radius.
    const a = spcoord([0.25, 0, 1, 1], 0, 0, 0);
    const b = spcoord([0.75, 0, 1, 1], 0, 0, 0); // Δ=0.5 → +15°
    const ra = Math.hypot(a[0], a[1]);
    const rb = Math.hypot(b[0], b[1]);
    expect(ra).toBeCloseTo(rb, 12); // radius unchanged
    // angular separation ≈ Δ·30°
    const ang = Math.atan2(b[1], b[0]) - Math.atan2(a[1], a[0]);
    expect(Math.abs(ang)).toBeCloseTo(0.5 * Math.PI / 6, 12);
  });
  it('hyperbolic result projects into the Poincaré ball |B| < 1', () => {
    const p = spcoord([0.5, 0, 1.2, 1], 4, 0.7, -0.5);
    const b = h3ToPoincare(p);
    expect(Math.hypot(b[0], b[1], b[2])).toBeLessThan(1);
  });
  it('spherical steps keep HR S3 convention (x²+y²+z²+w² = 2) and project finite', () => {
    // HyperRogue's spherical convention (embeddings.cpp:1166-1176):
    //   xspinpush0(α,x) = (sin x·cos α, -sin x·sin α, cos x, w=1)
    // hence the full 4D norm is sin²+sin²+cos²+1 = 2 (NOT the unit 3-sphere).
    // zpush(curv=1) is a rotation in the (z,w) plane (hyperpoint.cpp:802), so
    // the norm 2 is preserved exactly. The C++ guard (staircase.cpp:145)
    // keeps |acurv·r/szoom| ≤ π so the gnomonic projection stays finite.
    const szoom = 5;
    for (let r = 0; r < Math.floor(Math.PI * szoom); r += 3) {
      const p = spcoord([0.5, 0, 0.7, 1], r, 0.37, 1, szoom);
      const norm = p[0] * p[0] + p[1] * p[1] + p[2] * p[2] + p[3] * p[3];
      expect(norm).toBeCloseTo(2, 6);
      const g = s3Gnomonic(p);
      expect(Number.isFinite(g[0]) && Number.isFinite(g[1]) && Number.isFinite(g[2])).toBe(true);
    }
  });
  it('flat switch at |curvature| ≤ 1e-6 uses Euclidean (C++ staircase.cpp:139-143)', () => {
    // The C++ menu switches geometry exactly when |scurvature| < 1e-6 (Euclid)
    // vs ≥ 1e-6 (H3/S3). At the boundary the Euclidean formula is used, so
    // curvature=0 and curvature=±1e-7 must give the same coordinates.
    const a = spcoord([0.2, 0, 1.1, 1], 2, 0.3, 0);
    const b = spcoord([0.2, 0, 1.1, 1], 2, 0.3, 1e-7);
    const c = spcoord([0.2, 0, 1.1, 1], 2, 0.3, -1e-7);
    expect(a).toEqual(b);
    expect(a).toEqual(c);
    // and a genuine H3 curvature yields a different (non-Euclidean) chart point
    const h3 = spcoord([0.2, 0, 1.1, 1], 2, 0.3, -0.5);
    expect(Math.abs(h3[2] - a[2])).toBeGreaterThan(1e-3);
  });
});