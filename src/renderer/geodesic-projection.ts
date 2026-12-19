/**
 * geodesic-projection.ts — Nil geometry geodesic (Fermat's principle) vertex shader.
 *
 * Implements the inverse exponential map of Nil geometry as a TSL (Three.js Shading Language)
 * node function. This exact math is ported from nonisotropic.cpp nilshader() (lines 889-915).
 *
 * In Nil geometry, light travels along helical geodesics rather than Euclidean straight lines.
 * To achieve the correct non-Euclidean perspective projection, every vertex in camera space
 * must be mapped through inverse_exp() before final perspective projection.
 *
 * Usage:
 *   import { makeNilVertexNode } from './geodesic-projection';
 *   material.vertexNode = makeNilVertexNode();
 */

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
  sqrt,
  modelViewMatrix,
  positionLocal,
  cameraProjectionMatrix,
} from 'three/tsl';
import type { Node } from 'three/webgpu';

/**
 * inverseExpTSL — GPU implementation of the Nil inverse exponential map.
 *
 * Mirrors the GLSL code in nonisotropic.cpp nilshader() with model_used=0 (nmSym):
 *   h[2] += h[0]*h[1]/2 * (1 - model_used)  // for model_used=0: adds hx*hy/2
 *   side = h[2] - h[0]*h[1]/2               // = original h[2] (symmetric)
 *
 * The input vertex is in symmetric model (nmSym). We convert to Heisenberg
 * for the geodesic computation, matching the C++ approach.
 *
 * Returns geodesic coordinates (cx*w, cy*w, w, 1) for proper perspective projection.
 */
export const inverseExpTSL = Fn(([h_in]: [Node<'vec4'>]) => {
  const hx = float(h_in.x).toVar('hx');
  const hy = float(h_in.y).toVar('hy');

  // Convert from symmetric model (nmSym) to Heisenberg (nmHeis).
  // h[2] += h[0]*h[1]/2 * (1 - model_used)  — for model_used=0: adds hx*hy/2
  const hz = float(h_in.z.add(h_in.x.mul(h_in.y).mul(0.5))).toVar('hz');

  // side = hz_heis - hx*hy/2 = hz_sym (original symmetric z)
  // Used for initial range determination.
  const side = float(hz.sub(hx.mul(hy).mul(0.5))).toVar('side');

  // Early return: if xy is ~0, no warping needed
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

  // atotal = atan(hy/hx) when hx != 0, else PI/2
  const at = float(0).toVar('at');
  If(abs(hx).greaterThan(1e-9), () => {
    at.assign(atan(hy.div(hx)));
  }).Else(() => {
    at.assign(Math.PI / 2);
  });

  // b = hx/(2*cos(at)) if |hx|>|hy|, else hy/(2*sin(at))
  const b = float(0).toVar('b');
  If(abs(hx).greaterThan(abs(hy)), () => {
    b.assign(hx.div(float(2).mul(cos(at))));
  }).Else(() => {
    b.assign(hy.div(float(2).mul(sin(at))));
  });

  const s = float(sin(at.mul(2))).toVar('s');

  // Binary search: 50 iterations (matches C++ GLSL exactly)
  Loop(50, () => {
    const w = float(wmin.add(wmax).mul(0.5)).toVar('w_iter');
    const absW = float(abs(w)).toVar('absW_iter');

    // Numerical stability: Taylor series for w~0, trigonometric otherwise
    // (sin(w) - w) / (cos(w) - 1)
    const trigTerm = float(0).toVar('trigTerm');
    If(absW.lessThan(0.1), () => {
      // Taylor expansion: w/3 + w^3/90 + w^5/2520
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

  // Build result: early return cases handled by outputting original h.
  // alpha / c / cw are only valid when earlyReturn == 0 (wFinal != 0), so they
  // live inside that branch: computing c = b / sin(0) and alpha * 0 on the
  // passthrough paths would produce Inf/NaN that some GPU drivers propagate.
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
    // earlyReturn == 1: passthrough with xyz of h
    rx.assign(hx);
    ry.assign(hy);
    rz.assign(hz);
  });

  return vec4(rx, ry, rz, float(1));
});

/**
 * makeNilVertexNode — builds the complete vertex clip-position override.
 *
 * Replaces the standard Three.js vertex transform with:
 *   gl_Position = projectionMatrix * inverse_exp(modelViewMatrix * positionLocal)
 *
 * This matches the C++ Nil Rider camera projection model exactly.
 */
export function makeNilVertexNode() {
  // Transform vertex to camera (view) space
  const camSpacePos = modelViewMatrix.mul(vec4(positionLocal, 1.0));
  // Apply geodesic inverse exponential map
  const geodesicPos = inverseExpTSL(camSpacePos);
  // Final clip-space position
  return cameraProjectionMatrix.mul(geodesicPos);
}
