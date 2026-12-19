/**
 * Staircase mesh builder — port of staircase.cpp `make_staircase()`.
 *
 * For each ring r ∈ [-maxr, maxr), 8 primitives are emitted (7 rects + 1 tri,
 * staircase.cpp:170-184) with per-vertex position = spcoord(h, r, 0) and uv v.
 * We build the base mesh at progress = 0; the demo animates walking by a
 * rigid per-frame transform (see demo.ts):
 *
 *   vertex(progress) = RotZ(floor(p)·30°) ∘ zpush(−frac(p)·acurvature/szoom)
 *                      ∘ vertex(0)      (valid in E³, H³, S³ — z-rotations
 *                                         commute with zpush/boost)
 *
 * so the 12-ring periodicity of the world (progress+12 ≡ progress) costs
 * nothing per frame. Vertex counts: per ring 8·2·prec² triangles
 * (7 rects + 1 tri, each 2·prec²), i.e. 48·prec² vertices — C++ pushes every
 * triangle separately (no index sharing), which we replicate.
 *
 * `k` is the C++ atlas sub-image per primitive. C++ never uses it (the shader
 * samples the whole atlas), but the demo's "assigned" texture mode does.
 */

import { spcoordRender } from '../../engine/math/h3-geometry';
import type { hyperpoint } from '../../math/hyperpoint';

export interface StaircaseMeshData {
  positions: Float32Array;
  /** Raw uv in [0,1]² (C++: whole-atlas sampling). */
  uvs: Float32Array;
  /** Atlas sub-image index per vertex (0..15), for the assigned mode. */
  k: Uint8Array;
  vertexCount: number;
  triangles: number;
  maxr: number;
  prec: number;
  curvature: number;
}

const p31 = (x: number, y: number, z: number): hyperpoint => [x, y, z, 1];
const p30 = (x: number, y: number, z: number): hyperpoint => [x, y, z, 0];
const hp = (x: number, y: number): hyperpoint => [x, y, 1, 0];

type Prim = {
  t: 'rect' | 'tri';
  h: hyperpoint; hx: hyperpoint; hy: hyperpoint;
  v: hyperpoint; vx: hyperpoint; vy: hyperpoint;
  ix: number; iy: number;
  k: number;
};

/**
 * The 8 primitives, literal from staircase.cpp:170-184. `k` is our visual
 * assignment for the "assigned" texture mode (C++ has no per-part index):
 *   0 white glow — steps, risers, inner faces
 *   2 red        — railing posts
 *   5 brown      — railing (barrier)
 *   8 dark gray  — outer wall
 *   7 gray fade  — lower wall
 */
const PRIMITIVES: Prim[] = [
  { t: 'rect', h: p31(0, 0, 1), hx: p30(0, 0, 1), hy: p30(1, 0, 0), v: hp(0, 0), vx: hp(0.25, 0), vy: hp(0, 0.25), ix: -1, iy: -1, k: 0 }, // step
  { t: 'rect', h: p31(1, 0, 1), hx: p30(0, 0, 1), hy: p30(0, 1, 0), v: hp(0.75, 0.25), vx: hp(0.25, 0), vy: hp(0, 0.25), ix: -1, iy: -1, k: 0 }, // step connection
  { t: 'tri', h: p31(1, 0, 1), hx: p30(0, 1, 0), hy: p30(-1, 0, 0), v: hp(0.5, 0), vx: hp(0.125, 0.125), vy: hp(0, 0.125), ix: -1, iy: -1, k: 0 }, // triangle inner side
  { t: 'rect', h: p31(0, 0, 1), hx: p30(1, 1, 0), hy: p30(0, 1, 0), v: hp(0.5, 0.125), vx: hp(0.125, 0), vy: hp(0, 0.125), ix: -1, iy: -1, k: 0 }, // rectangle under triangle
  { t: 'rect', h: p31(0.45, 0, 1.1), hx: p30(0.1, 0.1, 0), hy: p30(0, -3, 0), v: hp(0, 0.5), vx: hp(0.25, 0), vy: hp(0, 0.25), ix: 2, iy: -1, k: 2 }, // barrier post
  { t: 'rect', h: p31(0.45, -3, 1), hx: p30(0, 0, 0.2), hy: p30(1, 1, 0), v: hp(0.5, 0.5), vx: hp(0.25, 0), vy: hp(0, 0.25), ix: 1, iy: -1, k: 5 }, // barrier
  { t: 'rect', h: p31(0, 0, 2), hx: p30(1, 1, 0), hy: p30(0, 12, 0), v: hp(0.25, 0.25), vx: hp(0.25, 0), vy: hp(0, 0.25), ix: -1, iy: -1, k: 8 }, // outer wall
  { t: 'rect', h: p31(0, 1, 1), hx: p30(1, 1, 0), hy: p30(0, 0, 1), v: hp(0.5, 0), vx: hp(0.25, 0), vy: hp(0, 0.25), ix: -1, iy: -1, k: 7 }, // lower wall
];

export interface BuildOptions {
  maxr: number;
  prec: number;
  curvature: number;
  szoom?: number;
}

export function buildStaircaseMesh(opts: BuildOptions): StaircaseMeshData {
  const { maxr, prec, curvature } = opts;
  const szoom = opts.szoom ?? 5;

  const acurv = Math.abs(curvature) < 1e-6 ? 1 : Math.abs(curvature);

  let tris = 0;
  for (let r = -maxr; r < maxr; r++) {
    if (curvature < -1e-6 && Math.abs(r * acurv) > 7 * 12) continue;
    if (curvature > 1e-6 && Math.abs((acurv * r) / szoom) > Math.PI) continue;
    tris += 16 * prec * prec;
  }

  const positions = new Float32Array(tris * 3 * 3);
  const uvs = new Float32Array(tris * 3 * 2);
  const k = new Uint8Array(tris * 3);

  let vi = 0; // vertex index

  const pushVertex = (h: hyperpoint, u: number, v: number, kk: number): void => {
    const [x, y, z] = spcoordRender(h, globalR, 0, curvature, szoom);
    positions[vi * 3] = x;
    positions[vi * 3 + 1] = y;
    positions[vi * 3 + 2] = z;
    uvs[vi * 2] = u;
    uvs[vi * 2 + 1] = v;
    k[vi] = kk;
    vi++;
  };

  const tri = (a: hyperpoint, b: hyperpoint, c: hyperpoint,
               ua: number, va: number, ub: number, vb: number, uc: number, vc: number,
               kk: number): void => {
    pushVertex(a, ua, va, kk);
    pushVertex(b, ub, vb, kk);
    pushVertex(c, uc, vc, kk);
  };

  // addRect / addTri ports (staircase.cpp:60-85)
  const addRect = (p: Prim): void => {
    const pts: hyperpoint[] = [];
    for (let y = 0; y <= p.iy; y++) {
      for (let x = 0; x <= p.ix; x++) {
        pts.push([
          p.h[0] + (p.hx[0] * x) / p.ix + (p.hy[0] * y) / p.iy,
          p.h[1] + (p.hx[1] * x) / p.ix + (p.hy[1] * y) / p.iy,
          p.h[2] + (p.hx[2] * x) / p.ix + (p.hy[2] * y) / p.iy,
          1,
        ]);
      }
    }
    const at = (x: number, y: number): hyperpoint => pts[y * (p.ix + 1) + x];
    const tu = (x: number, y: number): number => p.v[0] + (p.vx[0] * x) / p.ix + (p.vy[0] * y) / p.iy;
    const tv = (x: number, y: number): number => p.v[1] + (p.vx[1] * x) / p.ix + (p.vy[1] * y) / p.iy;
    for (let y = 0; y < p.iy; y++) {
      for (let x = 0; x < p.ix; x++) {
        tri(at(x, y), at(x, y + 1), at(x + 1, y), tu(x, y), tv(x, y), tu(x, y + 1), tv(x, y + 1), tu(x + 1, y), tv(x + 1, y), p.k);
        tri(at(x + 1, y + 1), at(x + 1, y), at(x, y + 1), tu(x + 1, y + 1), tv(x + 1, y + 1), tu(x + 1, y), tv(x + 1, y), tu(x, y + 1), tv(x, y + 1), p.k);
      }
    }
  };

  const addTri = (p: Prim): void => {
    const i = p.ix; // addTri uses a single subdivision count
    const pts: (hyperpoint | null)[] = [];
    for (let y = 0; y <= i; y++) {
      for (let x = 0; x <= i; x++) {
        pts.push(x + y <= i
          ? [p.h[0] + (p.hx[0] * x) / i + (p.hy[0] * y) / i,
             p.h[1] + (p.hx[1] * x) / i + (p.hy[1] * y) / i,
             p.h[2] + (p.hx[2] * x) / i + (p.hy[2] * y) / i,
             1]
          : null);
      }
    }
    const at = (x: number, y: number): hyperpoint => pts[y * (i + 1) + x]!;
    const tu = (x: number, y: number): number => p.v[0] + (p.vx[0] * x) / i + (p.vy[0] * y) / i;
    const tv = (x: number, y: number): number => p.v[1] + (p.vx[1] * x) / i + (p.vy[1] * y) / i;
    for (let y = 0; y < i; y++) {
      for (let x = 0; x < i; x++) {
        if (x + y < i) tri(at(x, y), at(x, y + 1), at(x + 1, y), tu(x, y), tv(x, y), tu(x, y + 1), tv(x, y + 1), tu(x + 1, y), tv(x + 1, y), p.k);
        if (x + y + 2 <= i) tri(at(x + 1, y + 1), at(x + 1, y), at(x, y + 1), tu(x + 1, y + 1), tv(x + 1, y + 1), tu(x + 1, y), tv(x + 1, y), tu(x, y + 1), tv(x, y + 1), p.k);
      }
    }
  };

  let globalR = 0;
  for (let r = -maxr; r < maxr; r++) {
    if (curvature < -1e-6 && Math.abs(r * acurv) > 7 * 12) continue;
    if (curvature > 1e-6 && Math.abs((acurv * r) / szoom) > Math.PI) continue;
    globalR = r;
    for (const p of PRIMITIVES) {
      const ix = p.ix < 0 ? prec : p.ix;
      const iy = p.iy < 0 ? prec : p.iy;
      if (p.t === 'rect') {
        addRect({ ...p, ix, iy });
      } else {
        addTri({ ...p, ix, iy });
      }
    }
  }

  return {
    positions,
    uvs,
    k,
    vertexCount: vi,
    triangles: tris,
    maxr,
    prec,
    curvature,
  };
}

/** C++ `global_r` value used for the mesh (rings kept by curvature culling). */
export function ringsSkipped(maxr: number, curvature: number, szoom = 5): number {
  const acurv = Math.abs(curvature) < 1e-6 ? 1 : Math.abs(curvature);
  let kept = 0;
  for (let r = -maxr; r < maxr; r++) {
    if (curvature < -1e-6 && Math.abs(r * acurv) > 7 * 12) continue;
    if (curvature > 1e-6 && Math.abs((acurv * r) / szoom) > Math.PI) continue;
    kept++;
  }
  return kept;
}