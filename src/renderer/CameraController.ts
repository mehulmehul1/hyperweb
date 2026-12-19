/**
 * CameraController — 1:1 port of HyperRogue 13.1l centerview(), set_view(),
 * rotate_view(), and shift_view() (smGeodesic via parallel transport).
 *
 * References:
 *   - timestamp::centerview (rogueviz/nilrider/timestamp.cpp:296-348)
 *   - set_view / rotate_view / shift_view (hypgraph.cpp:3491-3838)
 *   - nisot::parallel_transport (nonisotropic.cpp:3126, rk_steps = 20)
 */

import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { PlayerState } from '../game/types';
import type { LevelInstance } from '../game/LevelInstance';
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
  point3,
  ilerp,
  cyclefix,
} from '../math/operations';
import { christoffel, inverse_exp, sym_to_used } from '../math/nil-geometry';
import type { LevelData } from '../data/levels';
import { nrlPolar } from '../data/levels';
import { setNilViewUniforms } from './geodesic-projection';

/** Camera distance parameter — matches C++ whdist = 0.5 */
export const WHDIST = 0.5;

/** Eye height above surface while first-person walker mode is active. */
const EYE_HEIGHT = 0.35;

/** RK4 substeps for Nil parallel_transport — matches nonisotropic.cpp:3126 rk_steps = 20 */
export const PARALLEL_TRANSPORT_STEPS = 20;

/** C++ point3(0.001, 0, 0) etc. (w = 0) — 5 probe offsets for wall collision (timestamp.cpp:324) */
const WALL_PROBES: hyperpoint[] = [
  point3(0, 0, 0),
  point3(0.001, 0, 0),
  point3(-0.001, 0, 0),
  point3(0, -0.001, 0),
  point3(0, 0.001, 0),
];

function isLevelInstance(x: LevelInstance | LevelData | undefined): x is LevelInstance {
  return !!x && 'data' in x && 'triangles' in x && 'sublevels' in x;
}

function findLayerByName(inst: LevelInstance, name: string): LevelInstance | null {
  return inst.genLayerList().find((l) => l.data.name === name) ?? null;
}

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
 * parallelTransport — RK4 parallel transport of a world frame `T` along the
 * Nil geodesic starting at `at = T * C0` with initial tangent `T * h`.
 *
 * Ports nisot::parallel_transport(transmatrix T, hyperpoint h) in Nil:
 *   d(at)/dt   = vel
 *   d(vel)/dt  = christoffel(at, vel, vel)
 *   d(colk)/dt = christoffel(at, vel, colk)   for k = 0, 1, 2
 */
export function parallelTransport(
  T: transmatrix,
  h: hyperpoint,
  steps = PARALLEL_TRANSPORT_STEPS,
): transmatrix {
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
 * set_view — 1:1 port of hypgraph.cpp:3788-3838 set_view for Nil geometry.
 */
export function set_view(
  camera: hyperpoint,
  forward: hyperpoint,
  upward: hyperpoint,
  geodesic = true,
): transmatrix {
  const V = gpushxto0(camera);

  let fwd = mat_mul(V, forward);
  let up = mat_mul(V, upward);

  if (geodesic) {
    fwd = inverse_exp(fwd);
  } else {
    fwd = [fwd[0], fwd[1], fwd[2], 0];
  }

  if (hypot_d(3, fwd) === 0) fwd[0] = 1;
  fwd = normalize3(fwd);

  if (geodesic) {
    up = inverse_exp(up);
  } else {
    up = [up[0], up[1], up[2], 0];
  }

  const dotVal = dot_d(3, fwd, up);
  up = sub3(up, scale3(fwd, dotVal));
  if (hypot_d(3, up) === 0) return V;
  up = normalize3(up);

  const rightward = cross_product(fwd, up);

  const rotator: transmatrix = [
    [-rightward[0], -rightward[1], -rightward[2], 0],
    [-up[0], -up[1], -up[2], 0],
    [fwd[0], fwd[1], fwd[2], 0],
    [0, 0, 0, 1],
  ];

  if (det(rotator) < 0) {
    rotator[0][0] = -rotator[0][0];
    rotator[0][1] = -rotator[0][1];
    rotator[0][2] = -rotator[0][2];
  }

  return mat_mul_mm(rotator, V);
}

/**
 * shift_view — port of hypgraph.cpp:3703-3745 `get_shift_view_of(ztangent(dz), V)`.
 *
 * In geodesic mode (smGeodesic):
 *   V' = Inverse(parallelTransport(Inverse(V), -ztangent(dz)))
 * In constant-direction mode (mdPerspective / smLie):
 *   left-multiplies V by Euclidean/Nil push along +Z in view space.
 */
export function shift_view(V: transmatrix, dz: number, geodesic = true): transmatrix {
  if (dz === 0) return copy_matrix(V);
  if (geodesic) {
    const invV = Inverse(V);
    const transported = parallelTransport(invV, [0, 0, -dz, 0]);
    return Inverse(transported);
  }
  const T = copy_matrix(V);
  T[2][0] += dz * V[3][0];
  T[2][1] += dz * V[3][1];
  T[2][2] += dz * V[3][2];
  T[2][3] += dz * V[3][3];
  return T;
}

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

export interface CenterviewResult {
  view: transmatrix;
  gfxSlope: number;
  minGfxSlope: number;
  lastDraw: number;
}

/**
 * Pure port of timestamp::centerview (timestamp.cpp:309-348).
 * Signature preserves the 5-arg parity test contract:
 *   computeCenterview(playerState, level, prevMinGfxSlope, prevGfxSlope, prevLastDraw)
 */
export function computeCenterview(
  playerState: PlayerState,
  levelOrInstance: LevelInstance | LevelData | undefined,
  prevMinGfxSlope: number,
  prevGfxSlope: number,
  prevLastDraw: number,
  whdist = WHDIST,
  geodesic = true,
): CenterviewResult {
  const levInst = isLevelInstance(levelOrInstance) ? levelOrInstance : null;
  const levData = levInst ? levInst.data : (levelOrInstance as LevelData | undefined);
  const scale = levInst
    ? levInst.scale
    : levData
      ? levData.flags & nrlPolar
        ? 1
        : levData.mapTiles.length > 0
          ? Math.abs(levData.maxx - levData.minx) / levData.mapTiles[0].length
          : (levData.scale ?? 1)
      : 1;

  let surfData: LevelData | undefined = levData;
  if (levInst && playerState.onSurface && playerState.onSurfaceLevel) {
    surfData = findLayerByName(levInst, playerState.onSurfaceLevel)?.data ?? levData;
  }
  const surfaceFn = surfData?.surface ?? (() => 0);

  const w: hyperpoint = [...playerState.position] as hyperpoint;
  w[2] += 0.2 * scale;

  const eps = 1e-3;
  const cosH = Math.cos(playerState.headingAngle);
  const sinH = Math.sin(playerState.headingAngle);

  const localFwd = sym_to_used(point31(eps * cosH, eps * sinH, 0));
  const front = mat_mul(rgpushxto0(w), localFwd);

  const up: hyperpoint = [w[0], w[1], w[2] + eps, w[3]];

  const T = set_view(w, front, up, geodesic);

  let minGfxSlope = prevMinGfxSlope;
  if (prevLastDraw <= playerState.sstime) {
    minGfxSlope = prevGfxSlope;
  }

  let gfxSlope = minGfxSlope;

  if (playerState.onSurface && levData) {
    gfxSlope = binsearch(
      -90 * degree,
      Math.min(playerState.slope, minGfxSlope),
      (s: number) => {
        let testView = mat_mul_mm(cspin(1, 2, s), T);
        for (let i = 0; i < 8; i++) {
          testView = shift_view(testView, (whdist * scale) / 8, geodesic);
          const invView = Inverse(testView);
          const p = mat_mul(invView, [0, 0, 0, 1]);
          const room = p[2] - surfaceFn(p);
          if (room < 0.1 * scale) return true;
          for (const h of WALL_PROBES) {
            if (mapchar(levData, [p[0] + h[0], p[1] + h[1], p[2] + h[2], p[3] + h[3]]) === 'r') {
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

  const lastDraw = playerState.timer;

  let currentView = mat_mul_mm(cspin(1, 2, gfxSlope), T);
  currentView = shift_view(currentView, whdist * scale, geodesic);

  return { view: currentView, gfxSlope, minGfxSlope, lastDraw };
}

function toThreeMatrix4(M: transmatrix, dst: THREE.Matrix4): THREE.Matrix4 {
  return dst.set(
    M[0][0], M[0][1], M[0][2], M[0][3],
    M[1][0], M[1][1], M[1][2], M[1][3],
    M[2][0], M[2][1], M[2][2], M[2][3],
    M[3][0], M[3][1], M[3][2], M[3][3],
  );
}

export class CameraController {
  private camera: THREE.PerspectiveCamera;
  /** C++ nilrider.h:278 inline ld min_gfx_slope = +90._deg */
  minGfxSlope = Math.PI / 2;
  gfxSlope = 0;
  lastDraw = 0;
  whdist = WHDIST;
  geodesicProjection = true;
  /** Last computed upstream HyperRogue View matrix (for parity tests & debugging) */
  lastViewMatrix: transmatrix = copy_matrix(Id);

  private orbitControls?: OrbitControls;
  private isOrbitMode = false;
  private shiftMat = new THREE.Matrix4();
  private rotMat = new THREE.Matrix4();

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
   * centerview — exact port of timestamp::centerview (timestamp.cpp:296-348).
   */
  update(
    playerState: PlayerState,
    _dt: number,
    level?: LevelInstance | LevelData,
    overrideMinGfxSlope?: number,
  ): void {
    if (this.isOrbitMode && this.orbitControls) {
      this.camera.matrixAutoUpdate = true;
      this.camera.updateMatrix();
      const p = playerState.position;
      this.orbitControls.target.set(p[0], p[1], p[2]);
      this.orbitControls.update();
      setNilViewUniforms(this.shiftMat, this.rotMat, this.geodesicProjection, false);
      return;
    }
    this.camera.matrixAutoUpdate = false;

    const minSlopeIn = overrideMinGfxSlope ?? this.minGfxSlope;
    const res = computeCenterview(
      playerState,
      level,
      minSlopeIn,
      this.gfxSlope,
      this.lastDraw,
      this.whdist,
      this.geodesicProjection,
    );

    this.minGfxSlope = res.minGfxSlope;
    this.gfxSlope = res.gfxSlope;
    this.lastDraw = res.lastDraw;
    this.lastViewMatrix = res.view;

    this.applyViewMatrix(res.view);
  }

  /**
   * First-person walker camera (Extras/Debug mode).
   */
  updateFps(
    playerState: PlayerState,
    yaw: number,
    pitch: number,
    bob: number,
    level?: LevelInstance | LevelData,
  ): void {
    if (this.isOrbitMode && this.orbitControls) {
      this.camera.matrixAutoUpdate = true;
      this.camera.updateMatrix();
      const p = playerState.position;
      this.orbitControls.target.set(p[0], p[1], p[2]);
      this.orbitControls.update();
      setNilViewUniforms(this.shiftMat, this.rotMat, this.geodesicProjection, false);
      return;
    }
    this.camera.matrixAutoUpdate = false;
    const scale = isLevelInstance(level) ? level.scale : (level?.scale ?? 1);

    const w: hyperpoint = [...playerState.position] as hyperpoint;
    w[2] += EYE_HEIGHT * scale + bob;

    const eps = 1e-3;
    const cosH = Math.cos(yaw);
    const sinH = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const localFwd = sym_to_used(point31(eps * cosP * cosH, eps * cosP * sinH, eps * sinP));
    const front = mat_mul(rgpushxto0(w), localFwd);

    const up: hyperpoint = [w[0], w[1], w[2] + eps, w[3]];

    const T = set_view(w, front, up, this.geodesicProjection);
    const currentView = shift_view(T, this.whdist * scale, this.geodesicProjection);
    this.lastViewMatrix = currentView;

    this.applyViewMatrix(currentView);
  }

  /**
   * Decompose HyperRogue View into:
   *   p_cam = Inverse(V) * C0
   *   shift = gpushxto0(p_cam)            (applied BEFORE inverse_exp in shader)
   *   R_cam = V * rgpushxto0(p_cam)       (orthonormal 3x3 rotation, applied AFTER inverse_exp)
   * and convert R_cam from HyperRogue (+Z fwd, -Y up) to Three.js (-Z fwd, +Y up)
   * via left-multiplying diag(1, -1, -1, 1).
   */
  private applyViewMatrix(V: transmatrix): void {
    const invV = Inverse(V);
    const pCam: hyperpoint = [invV[0][3], invV[1][3], invV[2][3], 1];
    const shift = gpushxto0(pCam);
    const R = mat_mul_mm(V, rgpushxto0(pCam));

    const threeRot: transmatrix = [
      [R[0][0], R[0][1], R[0][2], 0],
      [-R[1][0], -R[1][1], -R[1][2], 0],
      [-R[2][0], -R[2][1], -R[2][2], 0],
      [0, 0, 0, 1],
    ];

    toThreeMatrix4(shift, this.shiftMat);
    toThreeMatrix4(threeRot, this.rotMat);
    setNilViewUniforms(this.shiftMat, this.rotMat, this.geodesicProjection, true);

    // Keep Three.js camera matrices synchronized (helpers / OrbitControls handoff)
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

  setPosition(playerState: PlayerState, level?: LevelInstance | LevelData): void {
    this.minGfxSlope = Math.PI / 2;
    this.gfxSlope = playerState.slope;
    this.lastDraw = playerState.timer;
    this.update(playerState, 0, level);
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
