/**
 * Upstream-parity: math primitives.
 *
 * Compares src/math against math.json, produced by the real HyperRogue 13.1l
 * C++ code (tools/upstream-fixtures). Each failing assertion is a measured
 * divergence from upstream; the group name says which subsystem owns it.
 */

import { describe, expect, it } from 'vitest';

import mathRaw from '../../__fixtures__/nilrider-upstream/math.json?raw';

import { TOL, expectClose, expectHpClose, expectMatClose, parseFixture } from './_helpers';
import type { Rec } from './_helpers';

import {
  M_PI,
  TAU,
  Inverse,
  cspin,
  cyclefix,
  gradient,
  gpushxto0,
  mat_mul_mm,
  point3,
  point30,
  point31,
  rgpushxto0,
} from '../../math/operations';
import * as nil from '../../math/nil-geometry';

// ─── Fixture shape ──────────────────────────────────────────────────────────

type Hp = [number, number, number, number];

interface ConversionOut {
  convert: Hp;
  convert_bonus: number;
  convert_ref: Hp;
  tangent_in: Hp;
  convert_tangent_ref: Hp;
}

interface PushOut {
  rgpushxto0: number[][];
  gpushxto0: number[][];
  rg_inverse: number[][];
  gpush_mul_rgpush: number[][];
}

interface MathFixture {
  meta: Record<string, number | string | boolean>;
  points: { point3: Hp; point30: Hp; point31: Hp };
  conversions: Rec<{ H: Hp; from: number; to: number }, ConversionOut>[];
  pushes: Rec<Hp, PushOut>[];
  geodesic: {
    at: Hp;
    vel: Hp;
    tra: Hp;
    christoffel_self: Hp;
    christoffel: Hp;
    geodesic_step_at: Hp;
    geodesic_step_vel: Hp;
  };
  inverse_exp: Rec<Hp, { pNORMAL: Hp; pfLOW_BS_ITER: Hp }>[];
  formula_exp: Rec<Hp, { out: Hp; inverse_exp_of_out: Hp }>[];
  cyclefix: Rec<[number, number, number], { out: number }>[];
  gradient_0xFFD500FF_0xFF_i_8: { i: number; v: number; hex: string }[];
  cspin: { cspin_0_1: number[][]; cspin_0_2: number[][]; cspin_1_2: number[][] };
}

const fx = parseFixture<MathFixture>(mathRaw, 'math.json');

/** Access a symbol that upstream has but the port may not export yet. */
function exported(mod: object, name: string): unknown {
  return (mod as Record<string, unknown>)[name];
}

// ─── Tests ─────────────────────────────────────────────────────────────────

describe('upstream parity: math', () => {
  describe('meta', () => {
    it('model_used is nmSym and the model ids match upstream', () => {
      expect(nil.model_used).toBe(fx.meta.model_used);
      expect(nil.nmSym).toBe(fx.meta.nmSym);
      expect(nil.nmHeis).toBe(fx.meta.nmHeis);
    });

    it('TAU and M_PI match upstream', () => {
      expectClose(TAU, fx.meta.TAU as number, TOL.exact, 'TAU');
      expectClose(M_PI, fx.meta.M_PI as number, TOL.exact, 'M_PI');
    });

    it('records the upstream long-double width (informational)', () => {
      // Upstream uses ld = long double; the port uses JS doubles. This is the
      // precision gap every tolerance in this suite accounts for.
      expect(fx.meta.sizeof_ld).toBeGreaterThanOrEqual(8);
    });
  });

  describe('point constructors', () => {
    it('point3 keeps w = 0 (tangent vector)', () => {
      expectHpClose(point3(1, 2, 3), fx.points.point3, TOL.exact, 'point3');
    });

    it('point30 matches upstream', () => {
      expectHpClose(point30(1, 2, 3), fx.points.point30, TOL.exact, 'point30');
    });

    it('point31 keeps w = 1 (position)', () => {
      expectHpClose(point31(1, 2, 3), fx.points.point31, TOL.exact, 'point31');
    });
  });

  describe('model conversions', () => {
    for (const r of fx.conversions) {
      it(r.name, () => {
        expectHpClose(nil.convert(r.in.H, r.in.from, r.in.to), r.out.convert, TOL.exact, 'convert');
        expectClose(
          nil.convert_bonus(r.in.H, r.in.from, r.in.to),
          r.out.convert_bonus,
          TOL.exact,
          'convert_bonus',
        );
        const ref: Hp = [...r.in.H];
        nil.convert_ref(ref, r.in.from, r.in.to);
        expectHpClose(ref, r.out.convert_ref, TOL.exact, 'convert_ref');
      });
    }
  });

  describe('group push matrices', () => {
    for (const r of fx.pushes) {
      it(r.name, () => {
        const R = rgpushxto0(r.in);
        expectMatClose(R, r.out.rgpushxto0, TOL.exact, 'rgpushxto0');
        expectMatClose(gpushxto0(r.in), r.out.gpushxto0, TOL.exact, 'gpushxto0');
        expectMatClose(Inverse(R), r.out.rg_inverse, TOL.exact, 'inverse(rgpushxto0)');
        expectMatClose(mat_mul_mm(gpushxto0(r.in), R), r.out.gpush_mul_rgpush, TOL.exact, 'gpush*rgpush');
      });
    }
  });

  describe('geodesic', () => {
    it('christoffel with vel as transported vector', () => {
      const { at, vel, christoffel_self } = fx.geodesic;
      expectHpClose(
        nil.christoffel(at, vel, vel),
        christoffel_self,
        TOL.iterative,
        'christoffel(at,vel,vel)',
      );
    });

    it('christoffel with an independent transported vector', () => {
      const { at, vel, tra, christoffel } = fx.geodesic;
      expectHpClose(nil.christoffel(at, vel, tra), christoffel, TOL.iterative, 'christoffel(at,vel,tra)');
    });

    it('geodesic_step updates at and vel like upstream RK4', () => {
      const at: Hp = [...fx.geodesic.at];
      const vel: Hp = [...fx.geodesic.vel];
      nil.geodesic_step(at, vel);
      expectHpClose(at, fx.geodesic.geodesic_step_at, TOL.iterative, 'geodesic_step at');
      expectHpClose(vel, fx.geodesic.geodesic_step_vel, TOL.iterative, 'geodesic_step vel');
    });
  });

  describe('inverse_exp', () => {
    for (const r of fx.inverse_exp) {
      it(r.name, () => {
        expectHpClose(nil.inverse_exp([...r.in]), r.out.pNORMAL, TOL.iterative, 'pNORMAL');
      });
    }
  });

  describe('cyclefix', () => {
    for (const r of fx.cyclefix) {
      it(r.name, () => {
        expectClose(cyclefix(r.in[0], r.in[1]), r.out.out, TOL.exact, 'cyclefix');
      });
    }
  });

  describe('cspin', () => {
    it('cspin(0,1,a)', () => expectMatClose(cspin(0, 1, 0.7), fx.cspin.cspin_0_1, TOL.exact, 'cspin(0,1)'));
    it('cspin(0,2,a)', () => expectMatClose(cspin(0, 2, -1.1), fx.cspin.cspin_0_2, TOL.exact, 'cspin(0,2)'));
    it('cspin(1,2,a)', () => expectMatClose(cspin(1, 2, 2.5), fx.cspin.cspin_1_2, TOL.exact, 'cspin(1,2)'));
  });

  describe('gradient', () => {
    for (const g of fx.gradient_0xFFD500FF_0xFF_i_8) {
      it(`gradient(0xFFD500FF, 0xFF, 0, ${g.i}, 8) = 0x${g.hex}`, () => {
        const ts = gradient(0xFFD500FF, 0xFF, 0, g.i, 8);
        expect((ts >>> 0).toString(16).padStart(8, '0'), `gradient i=${g.i}`).toBe(g.hex);
      });
    }
  });

  describe('port gaps (symbols upstream has, the port does not)', () => {
    it('convert_tangent_ref is ported', () => {
      expect(typeof exported(nil, 'convert_tangent_ref')).toBe('function');
    });

    it('formula_exp is ported', () => {
      expect(typeof exported(nil, 'formula_exp')).toBe('function');
    });

    it('inverse_exp accepts a precision flag (pfLOW_BS_ITER)', () => {
      // Upstream: get_inverse_exp(h, flagtype prec = pNORMAL) with 5 vs 20
      // bisection steps. JS ignores an extra argument, so a port without the
      // flag returns the pNORMAL result for both calls.
      const r = fx.inverse_exp.find((x) => x.name.includes('1,0.5,2'))!;
      const withFlag = nil.inverse_exp as (h: Hp, prec?: number) => Hp;
      const low = withFlag([...r.in], fx.meta.pfLOW_BS_ITER as number);
      const normal = nil.inverse_exp([...r.in]);
      expect(low).not.toEqual(normal);
    });
  });
});
