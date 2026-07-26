/**
 * Surface height functions for all 14 Nil Rider levels.
 *
 * Ported from HyperRogue rogueviz/nilrider/levels.cpp lines 55-973.
 * Each function takes a hyperpoint [x, y, z, w] and returns the surface
 * height (z-coordinate) at that (x, y) position.
 *
 * The complex_surface class builds surfaces from block-based paths
 * (spiral, Hilbert curve) using Nil geometry push operations.
 */

import type { hyperpoint, ld, transmatrix } from '../math/hyperpoint';
import {
  point30,
  point31,
  C0,
  Id,
  copy_matrix,
  mat_mul as matMul,
  mat_mul_mm,
  rgpushxto0,
  gpushxto0,
  hypot_d,
  cyclefix,
  binsearch,
  M_PI,
  TAU,
  degree,
} from '../math/operations';

// ─── Nil model constants ─────────────────────────────────────────

/** Symmetric model identifier */
const nmSym = 0;

/** Heisenberg model identifier */
const nmHeis = 1;

/** Current model used (default: symmetric) */
const model_used = nmSym;

// ─── Hyperpoint helpers ──────────────────────────────────────────

/** Element-wise subtraction: a - b */
function hSub(a: hyperpoint, b: hyperpoint): hyperpoint {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]];
}

/** Element-wise addition: a + b */
function hAdd(a: hyperpoint, b: hyperpoint): hyperpoint {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];
}

/** Scalar multiplication: h * s */
function hScale(h: hyperpoint, s: ld): hyperpoint {
  return [h[0] * s, h[1] * s, h[2] * s, h[3] * s];
}

// ─── Nil model conversion ────────────────────────────────────────

/**
 * Symmetric-to-Heisenberg bonus: H[0] * H[1] / 2
 * Ported from C++ nilv::sym_to_heis_bonus
 */
function symToHeisBonus(H: hyperpoint): ld {
  return H[0] * H[1] / 2;
}

/**
 * Model conversion bonus: adds the z-offset when converting between models.
 * Ported from C++ nilv::convert_bonus(H, from, to)
 */
function convertBonus(H: hyperpoint, from: ld, to: ld): ld {
  return symToHeisBonus(H) * (to - from);
}

// ─── Basic surface functions ─────────────────────────────────────

/**
 * Heisenberg Zero surface: z = -x*y/2
 * Ported from C++ f_heisenberg0: convert_bonus(h, nmHeis, model_used)
 */
export function fHeisenberg0(h: hyperpoint): ld {
  return convertBonus(h, nmHeis, model_used);
}

/**
 * Rotating plane surface: z = 0 (flat horizontal plane)
 * Ported from C++ rot_plane: convert_bonus(h, nmSym, model_used)
 */
export function rotPlane(h: hyperpoint): ld {
  return convertBonus(h, nmSym, model_used);
}

/**
 * Deep Well surface: z = x^2 + y^2 (paraboloid)
 * Ported from C++ f_rot_well: rot_plane(h) + h[0]*h[0] + h[1]*h[1]
 */
export function fRotWell(h: hyperpoint): ld {
  return rotPlane(h) + h[0] * h[0] + h[1] * h[1];
}

/**
 * Long Track surface: z = x*y/2 (saddle)
 * Ported from C++ long_x: rot_plane(h) + h[0]*h[1]/2
 */
export function longX(h: hyperpoint): ld {
  return rotPlane(h) + h[0] * h[1] / 2;
}

// ─── Cycloid functions ───────────────────────────────────────────

/**
 * Cycloid function: for x in [0, TAU], returns y in [0, 2].
 * Uses binary search to solve x = alpha - sin(alpha) for alpha.
 * Ported from C++ cycloid(ld x).
 */
export function cycloid(x: ld): ld {
  const alpha = binsearch(0, TAU, (a: ld) => {
    const ax = a - Math.sin(a);
    return ax >= x;
  }, 20);
  return 1 - Math.cos(alpha);
}

/**
 * Periodic cycloid wave for brachistochrone surface.
 * Ported from C++ cycloid_wave(ld x).
 */
export function cycloidWave(x: ld): ld {
  const i = Math.floor(x);
  const xf = x - i;
  return cycloid(xf * TAU) * ((i & 1) ? -1 : 1) / TAU;
}

// ─── Brachistochrone surface ─────────────────────────────────────

/**
 * Brachistochrone surface for the cycloid slalom level.
 * Ported from C++ brachistochrone(h).
 */
export function brachistochrone(h: hyperpoint): ld {
  return longX(h) - cycloidWave(h[0] / 63) * 63 + h[1] * h[1] / 5;
}

// ─── Geodesic surfaces ───────────────────────────────────────────

/**
 * Helical geodesic surface at variable radius.
 * Ported from C++ geodesics_0(h).
 */
export function geodesics0(h: hyperpoint): ld {
  const r = hypot_d(2, h);
  const phi = Math.atan2(h[1], h[0]);
  const z = (phi / TAU) * (M_PI * r * r + TAU);
  return z + rotPlane(h);
}

/**
 * Helical geodesic surface at fixed radius r=4.
 * Ported from C++ geodesics_at_4(h).
 */
export function geodesicsAt4(h: hyperpoint): ld {
  const r = 4;
  const phi = Math.atan2(h[1], h[0]);
  const z = (phi / TAU) * (M_PI * r * r + TAU);
  return z + rotPlane(h);
}

// ─── Bumpy surface ───────────────────────────────────────────────

/**
 * Bumpy ride surface with sinusoidal perturbations.
 * Ported from C++ f_bumpy(h).
 */
export function fBumpy(h: hyperpoint): ld {
  const a = h[0] * 2 + h[1];
  const b = h[1] * 2 - h[0];
  return rotPlane(h) + h[0] * h[1] / 2 + Math.sin(a * 1.5) * Math.sin(b * 1.5) / 3;
}

// ─── Ski jump surface ────────────────────────────────────────────

/**
 * Ski jump surface: steep ramp followed by flat runout.
 * Ported from C++ lambda in skijump level definition.
 */
export function skiJumpSurface(h: hyperpoint): ld {
  if (h[0] > 4.6) return h[0] * h[1] / 2;
  return h[0] * h[1] / 2 + 4 * (4.5 - h[0]) + 1 / (5 - h[0]);
}

// ─── Complex surface (spiral / Hilbert) ──────────────────────────

/**
 * Relative displacement vector for complex_surface block operations.
 * Ported from C++ complex_surface::rel(x, y).
 */
function csRel(x: number, y: number): hyperpoint {
  return point30(x, y, 0);
}

/**
 * Complex surface builder for spiral and Hilbert curve levels.
 *
 * Ported from C++ complex_surface class (levels.cpp lines 645-792).
 * Builds a surface by composing Nil geometry push operations along a path.
 */
class ComplexSurface {
  cur: hyperpoint;
  blocks: Map<string, (h: hyperpoint) => ld> = new Map();

  constructor(h: hyperpoint) {
    this.cur = [...h] as hyperpoint;
  }

  /** Block key from grid coordinates */
  private blockKey(ax: number, ay: number): string {
    return `${ax},${ay}`;
  }

  /** Get or set surface function at grid position */
  private at(h: hyperpoint): (h: hyperpoint) => ld {
    const ax = Math.floor(h[0] / 4);
    const ay = Math.floor(h[1] / 4);
    const key = this.blockKey(ax, ay);
    const existing = this.blocks.get(key);
    if (existing) return existing;
    // Return a default that will be replaced
    return () => 0;
  }

  private setAt(h: hyperpoint, fn: (h: hyperpoint) => ld): void {
    const ax = Math.floor(h[0] / 4);
    const ay = Math.floor(h[1] / 4);
    this.blocks.set(this.blockKey(ax, ay), fn);
  }

  /**
   * Flat push: translation to point (h[0], h[1], 0) in Nil geometry.
   * Ported from C++ complex_surface::flatpush(h).
   */
  static flatpush(h: hyperpoint): transmatrix {
    // In Nil with model_used == 0 (symmetric), convert is identity
    // rgpushxto0 applies the Nil group translation
    return rgpushxto0(point31(h[0], h[1], 0));
  }

  /**
   * Horizontal push: flatpush with y=0, z=0.
   * Ported from C++ complex_surface::hpush(h).
   */
  static hpush(h: hyperpoint): transmatrix {
    return ComplexSurface.flatpush(point31(h[0], 0, 0));
  }

  /**
   * Vertical push: flatpush with x=0, z=0.
   * Ported from C++ complex_surface::vpush(h).
   */
  static vpush(h: hyperpoint): transmatrix {
    return ComplexSurface.flatpush(point31(0, h[1], 0));
  }

  /**
   * Spin a point around a center with interpolation.
   * Ported from C++ complex_surface::spin_around(h, start, ctr, dir).
   */
  static spinAround(
    h: hyperpoint,
    start: hyperpoint,
    ctr: hyperpoint,
    dir: ld,
  ): hyperpoint {
    const h1raw = hSub(h, ctr);
    const d = hypot_d(2, h1raw);
    const r = 2;
    const h1scaled = hScale(h1raw, r / d);
    let phi = Math.atan2(h1scaled[1], h1scaled[0]) + 90 * degree;
    const phis = Math.atan2(
      (start[1] - ctr[1]),
      (start[0] - ctr[0]),
    ) + 90 * degree;
    phi = cyclefix(phi, phis);

    /** Parametric arc point */
    const z = (a: ld): hyperpoint =>
      point31(
        r * Math.sin(a),
        -r * Math.cos(a),
        (r * r / 2) * (a - Math.sin(a) * Math.cos(a)),
      );

    // Compute h2: project h onto start's axes
    const h2: hyperpoint = [...h];
    if (start[0] === ctr[0]) {
      h2[1] = start[1];
    } else {
      h2[0] = start[0];
    }

    // pre = rgpushxto0(start) * flatpush(h2-start) * flatpush(h-h2) * C0
    const pre = (() => {
      const temp1 = matMul(ComplexSurface.flatpush(hSub(h, h2)), C0);
      const temp2 = matMul(ComplexSurface.flatpush(hSub(h2, start)), temp1);
      return matMul(rgpushxto0(start), temp2);
    })();

    // last = rgpushxto0(start) * gpushxto0(z(phis)) * rgpushxto0(z(phis + dir*90°)) * C0
    const last = (() => {
      const temp1 = matMul(rgpushxto0(z(phis + dir * 90 * degree)), C0);
      const temp2 = matMul(gpushxto0(z(phis)), temp1);
      return matMul(rgpushxto0(start), temp2);
    })();

    // Compute h3: project h onto last's axes
    const h3: hyperpoint = [...h];
    if (start[0] !== ctr[0]) {
      h3[1] = last[1];
    } else {
      h3[0] = last[0];
    }

    // post = rgpushxto0(last) * flatpush(h3-last) * flatpush(h-h3) * C0
    const post = (() => {
      const temp1 = matMul(ComplexSurface.flatpush(hSub(h, h3)), C0);
      const temp2 = matMul(ComplexSurface.flatpush(hSub(h3, last)), temp1);
      return matMul(rgpushxto0(last), temp2);
    })();

    // Interpolate z-values
    const p = (1 + Math.sin((phi - phis) * 2 - 90 * degree)) / 2;
    const result: hyperpoint = [pre[0], pre[1], pre[2], pre[3]];
    result[2] = pre[2] + (post[2] - pre[2]) * p;
    return result;
  }

  /** Move right by 2 blocks. Ported from C++ right_block(). */
  rightBlock(): void {
    const c: hyperpoint = [...this.cur];
    const f = (h: hyperpoint): hyperpoint => {
      const temp1 = matMul(ComplexSurface.vpush(hSub(h, c)), C0);
      const temp2 = matMul(ComplexSurface.hpush(hSub(h, c)), temp1);
      return matMul(rgpushxto0(c), temp2);
    };
    this.setAt(hAdd(c, csRel(2, 0)), (h: hyperpoint) => f(h)[2]);
    this.cur = f(hAdd(c, csRel(4, 0)));
  }

  /** Move left by 2 blocks. Ported from C++ left_block(). */
  leftBlock(): void {
    const c: hyperpoint = [...this.cur];
    const f = (h: hyperpoint): hyperpoint => {
      const temp1 = matMul(ComplexSurface.vpush(hSub(h, c)), C0);
      const temp2 = matMul(ComplexSurface.hpush(hSub(h, c)), temp1);
      return matMul(rgpushxto0(c), temp2);
    };
    this.setAt(hAdd(c, csRel(-2, 0)), (h: hyperpoint) => f(h)[2]);
    this.cur = f(hAdd(c, csRel(-4, 0)));
  }

  /** Move up by 2 blocks. Ported from C++ up_block(). */
  upBlock(): void {
    const c: hyperpoint = [...this.cur];
    const f = (h: hyperpoint): hyperpoint => {
      const temp1 = matMul(ComplexSurface.hpush(hSub(h, c)), C0);
      const temp2 = matMul(ComplexSurface.vpush(hSub(h, c)), temp1);
      return matMul(rgpushxto0(c), temp2);
    };
    this.setAt(hAdd(c, csRel(0, 2)), (h: hyperpoint) => f(h)[2]);
    this.cur = f(hAdd(c, csRel(0, 4)));
  }

  /** Move down by 2 blocks. Ported from C++ down_block(). */
  downBlock(): void {
    const c: hyperpoint = [...this.cur];
    const f = (h: hyperpoint): hyperpoint => {
      const temp1 = matMul(ComplexSurface.hpush(hSub(h, c)), C0);
      const temp2 = matMul(ComplexSurface.vpush(hSub(h, c)), temp1);
      return matMul(rgpushxto0(c), temp2);
    };
    this.setAt(hAdd(c, csRel(0, -2)), (h: hyperpoint) => f(h)[2]);
    this.cur = f(hAdd(c, csRel(0, -4)));
  }

  /** Turn counterclockwise (up). Ported from C++ turn_up_block(). */
  turnUpBlock(): void {
    const c: hyperpoint = [...this.cur];
    const f = (h: hyperpoint): hyperpoint =>
      ComplexSurface.spinAround(h, c, hAdd(c, csRel(0, 2)), 1);
    this.setAt(hAdd(c, csRel(2, 0)), (h: hyperpoint) => f(h)[2]);
    this.cur = f(hAdd(c, csRel(2, 2)));
  }

  /** Turn counterclockwise (left). Ported from C++ turn_left_block(). */
  turnLeftBlock(): void {
    const c: hyperpoint = [...this.cur];
    const f = (h: hyperpoint): hyperpoint =>
      ComplexSurface.spinAround(h, c, hAdd(c, csRel(-2, 0)), 1);
    this.setAt(hAdd(c, csRel(0, 2)), (h: hyperpoint) => f(h)[2]);
    this.cur = f(hAdd(c, csRel(-2, 2)));
  }

  /** Turn counterclockwise (down). Ported from C++ turn_down_block(). */
  turnDownBlock(): void {
    const c: hyperpoint = [...this.cur];
    const f = (h: hyperpoint): hyperpoint =>
      ComplexSurface.spinAround(h, c, hAdd(c, csRel(0, -2)), 1);
    this.setAt(hAdd(c, csRel(-2, 0)), (h: hyperpoint) => f(h)[2]);
    this.cur = f(hAdd(c, csRel(-2, -2)));
  }

  /** Turn counterclockwise (right). Ported from C++ turn_right_block(). */
  turnRightBlock(): void {
    const c: hyperpoint = [...this.cur];
    const f = (h: hyperpoint): hyperpoint =>
      ComplexSurface.spinAround(h, c, hAdd(c, csRel(2, 0)), 1);
    this.setAt(hAdd(c, csRel(0, -2)), (h: hyperpoint) => f(h)[2]);
    this.cur = f(hAdd(c, csRel(2, -2)));
  }

  /** Turn clockwise (up). Ported from C++ turn_up_block2(). */
  turnUpBlock2(): void {
    const c: hyperpoint = [...this.cur];
    const f = (h: hyperpoint): hyperpoint =>
      ComplexSurface.spinAround(h, c, hAdd(c, csRel(0, 2)), -1);
    this.setAt(hAdd(c, csRel(-2, 0)), (h: hyperpoint) => f(h)[2]);
    this.cur = f(hAdd(c, csRel(-2, 2)));
  }

  /** Turn clockwise (left). Ported from C++ turn_left_block2(). */
  turnLeftBlock2(): void {
    const c: hyperpoint = [...this.cur];
    const f = (h: hyperpoint): hyperpoint =>
      ComplexSurface.spinAround(h, c, hAdd(c, csRel(-2, 0)), -1);
    this.setAt(hAdd(c, csRel(0, -2)), (h: hyperpoint) => f(h)[2]);
    this.cur = f(hAdd(c, csRel(-2, -2)));
  }

  /** Turn clockwise (down). Ported from C++ turn_down_block2(). */
  turnDownBlock2(): void {
    const c: hyperpoint = [...this.cur];
    const f = (h: hyperpoint): hyperpoint =>
      ComplexSurface.spinAround(h, c, hAdd(c, csRel(0, -2)), -1);
    this.setAt(hAdd(c, csRel(2, 0)), (h: hyperpoint) => f(h)[2]);
    this.cur = f(hAdd(c, csRel(2, -2)));
  }

  /** Turn clockwise (right). Ported from C++ turn_right_block2(). */
  turnRightBlock2(): void {
    const c: hyperpoint = [...this.cur];
    const f = (h: hyperpoint): hyperpoint =>
      ComplexSurface.spinAround(h, c, hAdd(c, csRel(2, 0)), -1);
    this.setAt(hAdd(c, csRel(0, 2)), (h: hyperpoint) => f(h)[2]);
    this.cur = f(hAdd(c, csRel(2, 2)));
  }

  /** Get surface height at point h. Ported from C++ complex_surface::get(h). */
  get(h: hyperpoint): ld {
    const ax = Math.floor(h[0] / 4);
    const ay = Math.floor(h[1] / 4);
    const key = this.blockKey(ax, ay);
    const fn = this.blocks.get(key);
    if (fn) return fn(h);
    return 0;
  }
}

// ─── Spiral surface singleton ────────────────────────────────────

let _spiral: ComplexSurface | null = null;

function getSpiral(): ComplexSurface {
  if (!_spiral) {
    _spiral = new ComplexSurface(point31(-4, 2, 0));
    _spiral.rightBlock();
    _spiral.rightBlock();
    _spiral.rightBlock();
    _spiral.rightBlock();
    _spiral.turnUpBlock();
    _spiral.upBlock();
    _spiral.upBlock();
    _spiral.turnLeftBlock();
    _spiral.leftBlock();
    _spiral.leftBlock();
    _spiral.turnDownBlock();
    _spiral.downBlock();
    _spiral.turnRightBlock();
    _spiral.rightBlock();
    _spiral.turnUpBlock();
    _spiral.turnLeftBlock();
    _spiral.leftBlock();
  }
  return _spiral;
}

/**
 * Square Spiral surface.
 * Ported from C++ spiral_level(h).
 */
export function spiralLevel(h: hyperpoint): ld {
  return getSpiral().get(h);
}

// ─── Hilbert surface singleton ───────────────────────────────────

let _hilbert: ComplexSurface | null = null;

function getHilbert(): ComplexSurface {
  if (!_hilbert) {
    _hilbert = new ComplexSurface(point31(2, 0, 0));
    _hilbert.upBlock();
    _hilbert.turnRightBlock2();
    _hilbert.turnDownBlock2();
    _hilbert.turnRightBlock();
    _hilbert.rightBlock();
    _hilbert.turnUpBlock();
    _hilbert.turnLeftBlock();
    _hilbert.turnUpBlock2();
    _hilbert.turnRightBlock2();
    _hilbert.turnUpBlock();
    _hilbert.turnLeftBlock();
    _hilbert.leftBlock();
    _hilbert.turnDownBlock();
    _hilbert.turnLeftBlock2();
    _hilbert.turnUpBlock2();
    _hilbert.upBlock();
  }
  return _hilbert;
}

/**
 * Hilbert Curve surface.
 * Ported from C++ hilbert_level(h).
 */
export function hilbertLevel(h: hyperpoint): ld {
  return getHilbert().get(h);
}
