/**
 * CameraController Ã¢â‚¬â€ exact 1-to-1 port of centerview() & set_view() from Nil Rider.
 *
 * References:
 *   - timestamp::centerview (timestamp.cpp lines 296-348)
 *   - set_view (hypgraph.cpp line 3788)
 *
 * Implements non-Euclidean perspective view matrix computation:
 *   1. w = where, w[2] += 0.2 * scale
 *   2. front = rgpushxto0(w) * point31(1e-3*cos(heading), 1e-3*sin(heading), 0)
 *   3. up = w + (0, 0, 1e-3)
 *   4. set_view(w, front, up) -> Nil rotator * gpushxto0(camera)
 *   5. Terrain collision binary search for gfx_slope (8-step ray march checking room < 0.1)
 *   6. rotate_view(cspin(1, 2, gfx_slope))
 *   7. shift_view(ztangent(whdist * scale))
 *   8. Direct assignment to camera.matrixWorldInverse
 */

import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { PlayerState } from '../game/types';
import type { hyperpoint, transmatrix } from '../math/hyperpoint';
import {
  gpushxto0,
  rgpushxto0,
  Inverse,
  mat_mul,
  mat_mul_mm,
  det,
  copy_matrix,
  Id,
  cross_product,
  hypot_d,
  dot_d,
  cspin,
  binsearch,
  lerp,
  degree,
  point31,
  point30,
  point3,
  ilerp,
  cyclefix,
} from '../math/operations';
import { christoffel, inverse_exp, sym_to_used } from '../math/nil-geometry';
import type { LevelData } from '../data/levels';
import { nrlPolar } from '../data/levels';

/** Camera distance parameter Ã¢â‚¬â€ matches C++ whdist = 0.5 */
const WHDIST = 0.5;
/**
 * Eye height above the surface while first-person walker mode is active.
 * World is toy-scale (unicycle wheel 0.05, default camera rides at +0.2):
 * 0.35 reads as a standing person just above the default seated view.
 */
const EYE_HEIGHT = 0.35;
function normalize3(h: hyperpoint): hyperpoint {
  const len = hypot_d(3, h);
  if (len === 0) return [1, 0, 0, h[3]];
  return [h[0] / len, h[1] / len, h[2] / len, h[3]];
}

function sub3(a: hyperpoint, b: hyperpoint): hyperpoint {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]];
}

function scale3(a: hyperpoint, s: number): hyperpoint {
  return [a[0] * s, a[1] * s, a[2] * s, a[3]];
}

function add3(a: hyperpoint, b: hyperpoint, s: number): hyperpoint {
  return [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s, a[3]];
}

/**
 * set_view Ã¢â‚¬â€ port of hypgraph.cpp:3788-3837 set_view for Nil geometry.
 *
 * Upstream builds the rotator by ROWS (rotator[2] = forward, rotator[1] = -upward,
 * rotator[0] = -rightward) and left-multiplies the inverse camera push. The
 * `shiftless(...)` wrapper only carries a z-shift, which is 0 at this call site,
 * so it is the identity here.
 */
export function set_view(
  camera: hyperpoint,
  forwardIn: hyperpoint,
  upwardIn: hyperpoint,
): transmatrix {
  const V = gpushxto0(camera);

  let fwd = mat_mul(V, forwardIn);
  let up = mat_mul(V, upwardIn);

  // pmodel == mdGeodesic for Nil
  // pmodel == mdGeodesic; hr::inverse_exp dispatches to nilv::get_inverse_exp for Nil
  fwd = inverse_exp(fwd);
  if (hypot_d(3, fwd) === 0) fwd[0] = 1;
  fwd = normalize3(fwd);

  up = inverse_exp(up);
  const dotVal = dot_d(3, fwd, up);
  up = sub3(up, scale3(fwd, dotVal));
  if (hypot_d(3, up) < 1e-9) return V;
  up = normalize3(up);

  const rightward = cross_product(fwd, up);

  const rotator: transmatrix = copy_matrix(Id);
  for (let k = 0; k < 3; k++) {
    rotator[2][k] = fwd[k];
    rotator[1][k] = -up[k];
    rotator[0][k] = -rightward[k];
  }

  if (det(rotator) < 0) {
    for (let k = 0; k < 3; k++) rotator[0][k] = -rotator[0][k];
  }

  return mat_mul_mm(rotator, Inverse(rgpushxto0(camera)));
}

/**
 * parallelTransport Ã¢â‚¬â€ RK4 parallel transport of a world frame `T` along the Nil
 * geodesic starting at `at = T * C0` with initial tangent `T * h`.
 *
 * Ports nisot::parallel_transport(transmatrix T, hyperpoint h) in Nil:
 *   d(at)/dt   = vel
 *   d(vel)/dt  = christoffel(at, vel, vel)
 *   d(colk)/dt = christoffel(at, vel, colk)   for k = 0, 1, 2
 */
export const RK_STEPS = 20;

export function parallelTransport(T: transmatrix, h: hyperpoint, steps = RK_STEPS): transmatrix {
  const at: hyperpoint = [T[0][3], T[1][3], T[2][3], 1];
  const hVec: hyperpoint = [h[0], h[1], h[2], 0];
  let vel: hyperpoint = mat_mul(T, hVec);
  const cols: [hyperpoint, hyperpoint, hyperpoint] = [
    [T[0][0], T[1][0], T[2][0], 0],
    [T[0][1], T[1][1], T[2][1], 0],
    [T[0][2], T[1][2], T[2][2], 0],
  ];

  const dt = 1 / steps;
  vel = [vel[0] * dt, vel[1] * dt, vel[2] * dt, 0];

  for (let s = 0; s < steps; s++) {
    // Stage 1
    const v1 = vel;
    const a1 = christoffel(at, v1, v1);
    const k1: [hyperpoint, hyperpoint, hyperpoint] = [
      christoffel(at, v1, cols[0]),
      christoffel(at, v1, cols[1]),
      christoffel(at, v1, cols[2]),
    ];

    // Stage 2
    const at2 = add3(at, v1, 0.5);
    const v2 = add3(v1, a1, 0.5);
    const a2 = christoffel(at2, v2, v2);
    const k2: [hyperpoint, hyperpoint, hyperpoint] = [
      christoffel(at2, v2, add3(cols[0], k1[0], 0.5)),
      christoffel(at2, v2, add3(cols[1], k1[1], 0.5)),
      christoffel(at2, v2, add3(cols[2], k1[2], 0.5)),
    ];

    // Stage 3
    const at3 = add3(at, v2, 0.5);
    const v3 = add3(v1, a2, 0.5);
    const a3 = christoffel(at3, v3, v3);
    const k3: [hyperpoint, hyperpoint, hyperpoint] = [
      christoffel(at3, v3, add3(cols[0], k2[0], 0.5)),
      christoffel(at3, v3, add3(cols[1], k2[1], 0.5)),
      christoffel(at3, v3, add3(cols[2], k2[2], 0.5)),
    ];

    // Stage 4
    const at4 = add3(at, v3, 1);
    const v4 = add3(v1, a3, 1);
    const a4 = christoffel(at4, v4, v4);
    const k4: [hyperpoint, hyperpoint, hyperpoint] = [
      christoffel(at4, v4, add3(cols[0], k3[0], 1)),
      christoffel(at4, v4, add3(cols[1], k3[1], 1)),
      christoffel(at4, v4, add3(cols[2], k3[2], 1)),
    ];

    for (let i = 0; i < 3; i++) {
      at[i] += (v1[i] + 2 * v2[i] + 2 * v3[i] + v4[i]) / 6;
      vel[i] += (a1[i] + 2 * a2[i] + 2 * a3[i] + a4[i]) / 6;
      for (let c = 0; c < 3; c++) {
        cols[c][i] += (k1[c][i] + 2 * k2[c][i] + 2 * k3[c][i] + k4[c][i]) / 6;
      }
    }
  }

  return [
    [cols[0][0], cols[1][0], cols[2][0], at[0]],
    [cols[0][1], cols[1][1], cols[2][1], at[1]],
    [cols[0][2], cols[1][2], cols[2][2], at[2]],
    [0, 0, 0, 1],
  ];
}

/**
 * shift_view: shifts the view matrix along the view-space z-axis by dz.
 *
 * Upstream shift_view(ztangent(d)) routes to smGeodesic:
 *   V = iview_inverse(nisot::parallel_transport(view_inverse(V), -H))
 * which is not a plain translation in Nil.
 */
function shift_view(V: transmatrix, dz: number): transmatrix {
  if (dz === 0) return copy_matrix(V);
  const invV = Inverse(V);
  const transported = parallelTransport(invV, [0, 0, -dz, 0]);
  return Inverse(transported);
}

/**
 * mapchar Ã¢â‚¬â€ port of level::mapchar (level.cpp:519-527) + get_xy_f
 * (level.cpp:510-518) used by the centerview wall-collision check.
 * Returns the ASCII map tile character at hyperpoint h ('r' = castle wall).
 */
function mapchar(level: LevelData, h: hyperpoint): string {
  if (!level.mapTiles || level.mapTiles.length === 0) return '!';

  let h0 = h[0];
  let h1 = h[1];
  if (level.flags & nrlPolar) {
    h0 = Math.atan2(h[0], h[1]);
    h1 = Math.hypot(h[0], h[1]);
    const bar = (level.minx + level.maxx) / 2;
    h0 = cyclefix(h0, bar);
  }

  const tY = level.mapTiles.length;
  const tX = level.mapTiles[0].length;
  const x = Math.floor(ilerp(level.minx, level.maxx, h0) * tX);
  const y = Math.floor(ilerp(level.miny, level.maxy, h1) * tY);
  if (x < 0 || y < 0 || x >= tX || y >= tY) return '!';
  return level.mapTiles[y][x];
}

/** C++ point3(0.001,0,0) etc. Ã¢â‚¬â€ the 5 probe offsets for wall collision */
const WALL_PROBES: hyperpoint[] = [
  [0, 0, 0, 1],
  [0.001, 0, 0, 1],
  [-0.001, 0, 0, 1],
  [0, -0.001, 0, 1],
  [0, 0.001, 0, 1],
];

export interface CenterviewResult {
  view: transmatrix;
  gfxSlope: number;
  minGfxSlope: number;
  lastDraw: number;
}

/**
 * Pure port of timestamp::centerview (timestamp.cpp:309-348).
 *
 * Returns the exact upstream HyperRogue View matrix plus the updated slope
 * scalars, so the parity suite can compare against the C++ fixture directly.
 */
export function computeCenterview(
  playerState: PlayerState,
  level: LevelData | undefined,
  prevMinGfxSlope: number,
  prevGfxSlope: number,
  prevLastDraw: number,
  whdist = WHDIST,
): CenterviewResult {
  const scale = level?.scale ?? 1;
  const surfaceFn = level?.surface ?? (() => 0);

  const w: hyperpoint = [...playerState.position] as hyperpoint;
  w[2] += 0.2 * scale;

  const eps = 1e-3;
  const cosH = Math.cos(playerState.headingAngle);
  const sinH = Math.sin(playerState.headingAngle);

  const localFwd = sym_to_used(point31(eps * cosH, eps * sinH, 0));
  const front = mat_mul(rgpushxto0(w), localFwd);

  const up: hyperpoint = [...w] as hyperpoint;
  up[2] += eps;

  // Compute base View matrix
  const T = set_view(w, front, up);

  let minGfxSlope = prevMinGfxSlope;
  if (prevLastDraw <= playerState.sstime) {
    minGfxSlope = prevGfxSlope;
  }

  let gfxSlope = minGfxSlope;

  if (playerState.onSurface && level) {
    gfxSlope = binsearch(
      -90 * degree,
      Math.min(playerState.slope, minGfxSlope),
      (s: number) => {
        let testView = mat_mul_mm(cspin(1, 2, s), T);
        for (let i = 0; i < 8; i++) {
          testView = shift_view(testView, (whdist * scale) / 8);
          const invView = Inverse(testView);
          const p = mat_mul(invView, [0, 0, 0, 1]);
          const room = p[2] - surfaceFn(p);
          if (room < 0.1 * scale) return true;
          // C++ centerview wall check (timestamp.cpp): 5 probe points, hit on 'r'
          for (const h of WALL_PROBES) {
            if (mapchar(level, [p[0] + h[0], p[1] + h[1], p[2] + h[2], p[3]]) === 'r') {
              return true;
            }
          }
        }
        return false;
      },
      10,
    );
  }

  if (playerState.timer < playerState.sstime + 1) {
    const tRatio = playerState.timer - playerState.sstime;
    const smoothT = tRatio * tRatio * (3 - 2 * tRatio);
    gfxSlope = lerp(playerState.chgSlope, gfxSlope, smoothT);
  }

  // Final View matrix: T -> rotate_view(cspin(1, 2, gfxSlope)) -> shift_view(whdist * scale)
  let view = mat_mul_mm(cspin(1, 2, gfxSlope), T);
  view = shift_view(view, whdist * scale);

  return { view, gfxSlope, minGfxSlope, lastDraw: playerState.timer };
}

export class CameraController {
  private camera: THREE.PerspectiveCamera;
  // C++ nilrider.h:278 inline ld min_gfx_slope = +90._deg;
  private minGfxSlope = Math.PI / 2;
  private gfxSlope = 0;
  /** Last View matrix written to the camera (exposed for upstream-parity tests). */
  viewMatrix: transmatrix | null = null;
  private lastDraw = 0;
  private orbitControls?: OrbitControls;
  private isOrbitMode = false;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    camera.matrixAutoUpdate = false;
  }

  enableOrbitControls(domElement: HTMLElement): void {
    if (this.orbitControls) return;
    this.orbitControls = new OrbitControls(this.camera, domElement);
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.05;
    this.orbitControls.maxDistance = 100;
    this.orbitControls.minDistance = 0.1;
  }

  setOrbitMode(enabled: boolean): void {
    this.isOrbitMode = enabled;
    if (this.orbitControls) {
      this.orbitControls.enabled = enabled;
    }
  }

  toggleOrbitMode(): boolean {
    this.setOrbitMode(!this.isOrbitMode);
    return this.isOrbitMode;
  }

  getOrbitMode(): boolean {
    return this.isOrbitMode;
  }


  /**
   * centerview Ã¢â‚¬â€ exact port of timestamp::centerview (timestamp.cpp lines 296-348).
   */
  update(playerState: PlayerState, dt: number, level?: LevelData): void {
    if (this.isOrbitMode && this.orbitControls) {
      this.camera.matrixAutoUpdate = true;
      this.camera.updateMatrix();
      const p = playerState.position;
      this.orbitControls.target.set(p[0], p[1], p[2]);
      this.orbitControls.update();
      return;
    }
    this.camera.matrixAutoUpdate = false;

    const res = computeCenterview(
      playerState,
      level,
      this.minGfxSlope,
      this.gfxSlope,
      this.lastDraw,
    );
    this.minGfxSlope = res.minGfxSlope;
    this.gfxSlope = res.gfxSlope;
    this.lastDraw = res.lastDraw;
    this.viewMatrix = res.view;
    this.applyViewMatrix(res.view);
  }

  /**
   * First-person walker camera: follow the FPS head position and mouse look.
   * Mirror of update(), minus unicycle slope/rolling Ã¢â‚¬â€ the eye simply rides
   * the walker's exact position (surface height + eye height), pitched by
   * the current look direction. cspin(1,2,0): no unicycle gfxSlope roll.
   */
  updateFps(
    playerState: PlayerState,
    yaw: number,
    pitch: number,
    bob: number,
    level?: LevelData,
  ): void {
    if (this.isOrbitMode && this.orbitControls) {
      this.camera.matrixAutoUpdate = true;
      this.camera.updateMatrix();
      const p = playerState.position;
      this.orbitControls.target.set(p[0], p[1], p[2]);
      this.orbitControls.update();
      return;
    }
    this.camera.matrixAutoUpdate = false;
    const scale = level?.scale ?? 1;

    const w: hyperpoint = [...playerState.position] as hyperpoint;
    w[2] += EYE_HEIGHT * scale + bob;

    const eps = 1e-3;
    const cosH = Math.cos(yaw);
    const sinH = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const localFwd = sym_to_used(point31(eps * cosP * cosH, eps * cosP * sinH, eps * sinP));
    const front = mat_mul(rgpushxto0(w), localFwd);

    const up: hyperpoint = [...w] as hyperpoint;
    up[2] += eps;

    // Compute base View matrix
    const T = set_view(w, front, up);

    // Final View matrix: T -> rotate_view(cspin(1, 2, 0)) -> shift_view(whdist * scale)
    let currentView = mat_mul_mm(cspin(1, 2, 0), T);
    currentView = shift_view(currentView, WHDIST * scale);

    this.viewMatrix = currentView;
    this.applyViewMatrix(currentView);
  }

  /** Current smoothed slope used by the camera (C++ timestamp::gfx_slope). */
  getGfxSlope(): number {
    return this.gfxSlope;
  }

  /**
   * Write the computed Nil View matrix into Three.js camera internals.
   *
   * HyperRogue is Z-up with a left-handed view; three.js is Y-up. Upstream's
   * View is converted by left-multiplying diag(1, -1, -1, 1) (see
   * CameraController of the upstream pack / hypgraph.cpp view conventions).
   */
  private applyViewMatrix(V: transmatrix): void {
    const cam = this.camera;
    const m = cam.matrixWorldInverse;

    m.set(
      V[0][0], V[0][1], V[0][2], V[0][3],
      -V[1][0], -V[1][1], -V[1][2], -V[1][3],
      -V[2][0], -V[2][1], -V[2][2], -V[2][3],
      V[3][0], V[3][1], V[3][2], V[3][3],
    );

    cam.matrixWorld.copy(m).invert();
    cam.matrixAutoUpdate = false;
    cam.matrixWorldNeedsUpdate = false;
  }

  setPosition(playerState: PlayerState, level?: LevelData): void {
    this.minGfxSlope = playerState.slope;
    this.gfxSlope = playerState.slope;
    this.lastDraw = playerState.timer;
    this.update(playerState, 0, level);
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
