/**
 * geodesic-projection.ts — Nil geometry geodesic (Fermat's principle) vertex shader.
 *
 * Implements the inverse exponential map of Nil geometry as a TSL (Three.js Shading Language)
 * node function ported from nonisotropic.cpp nilshader() (lines 889-915).
 *
 * View transform split (matches HyperRogue's Nil local-perspective pipeline):
 *   1. worldPos  = modelWorldMatrix * positionLocal
 *   2. localNil  = uNilShift * worldPos           (gpushxto0(p_cam) -> camera-centered unrotated Nil)
 *   3. tangent   = inverseExpTSL(localNil)        (if uNilGeodesic > 0.5, else localNil)
 *   4. viewPos   = uNilRot * tangent              (diag(1,-1,-1,1) * R_cam -> Three.js view space)
 *   5. clipPos   = cameraProjectionMatrix * viewPos
 *
 * Splitting uNilShift and uNilRot ensures inverse_exp runs in unrotated Nil
 * coordinates where +Z is the vertical Heisenberg fiber, regardless of camera pitch/roll.
 * When OrbitControls debug mode is active (uNilUseCustomView == 0), falls back cleanly
 * to standard cameraProjectionMatrix * modelViewMatrix * positionLocal.
 */

import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  Fn,
  float,
  vec4,
  If,
  Loop,
  abs,
  sin,
  cos,
  atan,
  uniform,
  modelWorldMatrix,
  modelViewMatrix,
  positionLocal,
  cameraProjectionMatrix,
} from 'three/tsl';

/** Camera-centered Nil shift: gpushxto0(p_cam) */
export const uNilShift = uniform(new THREE.Matrix4());

/** Camera rotation into Three.js view space: diag(1, -1, -1, 1) * R_cam */
export const uNilRot = uniform(new THREE.Matrix4());

/** 1.0 = geodesic projection (mdGeodesic), 0.0 = constant direction (mdPerspective) */
export const uNilGeodesic = uniform(1);

/** 1.0 = use Nil uNilShift/uNilRot pipeline, 0.0 = standard Three.js OrbitControls view */
export const uNilUseCustomView = uniform(1);

/** Update the shared Nil view uniforms (called once per frame by CameraController). */
export function setNilViewUniforms(
  shiftMat: THREE.Matrix4,
  rotMat: THREE.Matrix4,
  geodesic: boolean,
  useCustomView = true,
): void {
  uNilShift.value.copy(shiftMat);
  uNilRot.value.copy(rotMat);
  uNilGeodesic.value = geodesic ? 1 : 0;
  uNilUseCustomView.value = useCustomView ? 1 : 0;
}

/**
 * inverseExpTSL — GPU implementation of the Nil inverse exponential map.
 *
 * Mirrors nonisotropic.cpp nilshader() with model_used = 0 (nmSym):
 *   h[2] += h[0]*h[1]/2 * (1 - model_used)
 *   side  = h[2] - h[0]*h[1]/2
 */
export const inverseExpTSL = Fn(([h_in]: [Node<'vec4'>]) => {
  const hx = float(h_in.x).toVar('hx');
  const hy = float(h_in.y).toVar('hy');

  // Convert nmSym -> nmHeis
  const hz = float(h_in.z.add(h_in.x.mul(h_in.y).mul(0.5))).toVar('hz');
  const side = float(hz.sub(hx.mul(hy).mul(0.5))).toVar('side');

  const xyMagSq = float(hx.mul(hx).add(hy.mul(hy))).toVar('xyMagSq');

  const wmin = float(0).toVar('wmin');
  const wmax = float(0).toVar('wmax');
  const earlyReturn = float(0).toVar('earlyReturn');

  If(xyMagSq.lessThan(1e-12), () => {
    earlyReturn.assign(1);
  }).ElseIf(side.greaterThan(1e-6), () => {
    wmin.assign(0);
    wmax.assign(Math.PI * 2);
  }).ElseIf(side.lessThan(-1e-6), () => {
    wmin.assign(-Math.PI * 2);
    wmax.assign(0);
  }).Else(() => {
    earlyReturn.assign(2);
  });

  const at = float(0).toVar('at');
  If(abs(hx).greaterThan(1e-9), () => {
    at.assign(atan(hy.div(hx)));
  }).Else(() => {
    at.assign(Math.PI / 2);
  });

  const b = float(0).toVar('b');
  If(abs(hx).greaterThan(abs(hy)), () => {
    b.assign(hx.div(float(2).mul(cos(at))));
  }).Else(() => {
    b.assign(hy.div(float(2).mul(sin(at))));
  });

  const s = float(sin(at.mul(2))).toVar('s');

  // 50 bisection iterations (matches nonisotropic.cpp nilshader() verbatim)
  Loop(50, () => {
    const w = float(wmin.add(wmax).mul(0.5)).toVar('w_iter');
    const absW = float(abs(w)).toVar('absW_iter');

    const trigTerm = float(0).toVar('trigTerm');
    If(absW.lessThan(0.1), () => {
      const w2 = float(w.mul(w)).toVar('w2_t');
      const w3 = float(w2.mul(w)).toVar('w3_t');
      const w5 = float(w3.mul(w2)).toVar('w5_t');
      trigTerm.assign(w.div(3).add(w3.div(90)).add(w5.div(2520)));
    }).Else(() => {
      trigTerm.assign(sin(w).sub(w).div(cos(w).sub(1)));
    });

    const z = float(b.mul(b).mul(s.add(trigTerm)).add(w)).toVar('z_iter');

    If(hz.greaterThan(z), () => {
      wmin.assign(w);
    }).Else(() => {
      wmax.assign(w);
    });
  });

  const wFinal = float(wmin.add(wmax).mul(0.5)).toVar('wFinal');

  const rx = float(0).toVar('rx');
  const ry = float(0).toVar('ry');
  const rz = float(0).toVar('rz');

  If(earlyReturn.equal(0), () => {
    const alpha = float(at.sub(wFinal.mul(0.5))).toVar('alpha');
    const c = float(b.div(sin(wFinal.mul(0.5)))).toVar('c');
    const cw = float(c.mul(wFinal)).toVar('cw');
    rx.assign(cw.mul(cos(alpha)));
    ry.assign(cw.mul(sin(alpha)));
    rz.assign(wFinal);
  }).ElseIf(earlyReturn.equal(2), () => {
    rx.assign(hx);
    ry.assign(hy);
    rz.assign(float(0));
  }).Else(() => {
    rx.assign(hx);
    ry.assign(hy);
    rz.assign(hz);
  });

  return vec4(rx, ry, rz, float(1));
});

/**
 * makeNilVertexNode — complete vertex clip-position override for Nil geometry.
 *
 * Wrapped in Fn(): TSL's `If` is a stack statement and only works inside a
 * function scope (same reason inverseExpTSL is an Fn).
 */
export const makeNilVertexNode = Fn(() => {
  const viewPos = vec4(0, 0, 0, 1).toVar('nilViewPos');

  If(uNilUseCustomView.greaterThan(0.5), () => {
    const worldPos = modelWorldMatrix.mul(vec4(positionLocal, 1.0));
    const localNil = uNilShift.mul(worldPos);
    If(uNilGeodesic.greaterThan(0.5), () => {
      viewPos.assign(uNilRot.mul(inverseExpTSL(localNil)));
    }).Else(() => {
      viewPos.assign(uNilRot.mul(localNil));
    });
  }).Else(() => {
    viewPos.assign(modelViewMatrix.mul(vec4(positionLocal, 1.0)));
  });

  return cameraProjectionMatrix.mul(viewPos);
});
