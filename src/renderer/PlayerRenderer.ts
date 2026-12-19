/**
 * PlayerRenderer — 1:1 port of draw_unilcycle() (timestamp.cpp:15-73) +
 * repeating ghost unicycles (nilrider.cpp:74-96).
 *
 * Geometry is built in local Nil tangent coordinates around `base = Ta * Tb * (0,0,whrad)`
 * and placed in world space via `rgpushxto0(where)` written directly to `group.matrix`
 * (`matrixAutoUpdate = false`) so the Nil shear is exact at every position.
 */

import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { PlayerState } from '../game/types';
import type { ColorScheme, Ghost } from '../save/replay';
import type { hyperpoint, transmatrix } from '../math/hyperpoint';
import { cspin, mat_mul, mat_mul_mm, point3, point31, rgpushxto0, TAU } from '../math/operations';
import { makeNilVertexNode } from './geodesic-projection';

const DEFAULT_WHEEL_RADIUS = 0.05;
const POINTS = 60;
const SPOKE_EACH = 5;

/** Convert upstream 0xRRGGBBAA color_t to 24-bit 0xRRGGBB hex for Three.js. */
function rrggbbaaToRgb(c: number): number {
  return (c >>> 8) & 0xffffff;
}

function setMatrixFromTransmatrix(m: THREE.Matrix4, T: transmatrix): void {
  m.set(
    T[0][0], T[0][1], T[0][2], T[0][3],
    T[1][0], T[1][1], T[1][2], T[1][3],
    T[2][0], T[2][1], T[2][2], T[2][3],
    T[3][0], T[3][1], T[3][2], T[3][3],
  );
}

interface UnicycleRig {
  group: THREE.Group;
  w1Pos: THREE.BufferAttribute;
  w2Pos: THREE.BufferAttribute;
  seatPos: THREE.BufferAttribute;
  postPos: THREE.BufferAttribute;
  colors: [THREE.Color, THREE.Color, THREE.Color, THREE.Color];
  mats: THREE.Material[];
  geos: THREE.BufferGeometry[];
}

function createUnicycleRig(cs: ColorScheme): UnicycleRig {
  const group = new THREE.Group();
  group.matrixAutoUpdate = false;

  const mkMat = (rrggbbaa: number) => {
    const col = new THREE.Color(rrggbbaaToRgb(rrggbbaa));
    const mat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.colorNode = uniform(col);
    mat.vertexNode = makeNilVertexNode();
    return { mat, col };
  };

  const w1M = mkMat(cs.wheel1);
  const w2M = mkMat(cs.wheel2);
  const seatM = mkMat(cs.seat);
  const postM = mkMat(cs.seatpost);

  // 12 wedges total: 6 odd (wheel1), 6 even (wheel2); each wedge = 2 sides * 5 tris * 3 verts = 30 verts
  const w1Verts = 6 * 2 * SPOKE_EACH * 3;
  const w2Verts = 6 * 2 * SPOKE_EACH * 3;
  const seatVerts = 3;
  // 2 forks * 2 quads * 2 tris * 3 verts = 24 verts
  const postVerts = 2 * 2 * 2 * 3;

  const mkMesh = (vertCount: number, mat: THREE.Material) => {
    const geo = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3);
    attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    group.add(mesh);
    return { geo, attr };
  };

  const w1 = mkMesh(w1Verts, w1M.mat);
  const w2 = mkMesh(w2Verts, w2M.mat);
  const seat = mkMesh(seatVerts, seatM.mat);
  const post = mkMesh(postVerts, postM.mat);

  return {
    group,
    w1Pos: w1.attr,
    w2Pos: w2.attr,
    seatPos: seat.attr,
    postPos: post.attr,
    colors: [w1M.col, w2M.col, seatM.col, postM.col],
    mats: [w1M.mat, w2M.mat, seatM.mat, postM.mat],
    geos: [w1.geo, w2.geo, seat.geo, post.geo],
  };
}

function updateUnicycleRig(rig: UnicycleRig, state: PlayerState, whrad: number): void {
  const Ta = cspin(0, 1, -state.headingAngle);
  const Tb = cspin(0, 2, -state.slope);
  const base = mat_mul(mat_mul_mm(Ta, Tb), point31(0, 0, whrad));

  const addPt = (x: number, y: number, z: number): [number, number, number] => {
    const off = mat_mul(Ta, point3(x, y, z));
    return [base[0] + off[0], base[1] + off[1], base[2] + off[2]];
  };

  const whpoint: [number, number, number][] = new Array(POINTS + 1);
  for (let a = 0; a < POINTS; a++) {
    const beta = (TAU * a) / POINTS + state.circpos;
    whpoint[a] = addPt(whrad * Math.sin(beta), 0, whrad * Math.cos(beta));
  }
  whpoint[POINTS] = whpoint[0];

  const hublen = whrad / 2;
  const hub: [[number, number, number], [number, number, number]] = [
    addPt(0, -hublen, 0),
    addPt(0, hublen, 0),
  ];

  const w1Arr = rig.w1Pos.array as Float32Array;
  const w2Arr = rig.w2Pos.array as Float32Array;
  let i1 = 0;
  let i2 = 0;

  const pushTri = (
    arr: Float32Array,
    idx: number,
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
  ): number => {
    arr[idx++] = p0[0]; arr[idx++] = p0[1]; arr[idx++] = p0[2];
    arr[idx++] = p1[0]; arr[idx++] = p1[1]; arr[idx++] = p1[2];
    arr[idx++] = p2[0]; arr[idx++] = p2[1]; arr[idx++] = p2[2];
    return idx;
  };

  for (let a = 0; a < POINTS; a += SPOKE_EACH) {
    const isWheel1 = (a & 1) !== 0;
    for (let side = 0; side < 2; side++) {
      const h = hub[side];
      for (let s = 0; s < SPOKE_EACH; s++) {
        if (isWheel1) {
          i1 = pushTri(w1Arr, i1, h, whpoint[a + s], whpoint[a + s + 1]);
        } else {
          i2 = pushTri(w2Arr, i2, h, whpoint[a + s], whpoint[a + s + 1]);
        }
      }
    }
  }
  rig.w1Pos.needsUpdate = true;
  rig.w2Pos.needsUpdate = true;

  // Seat triangle (timestamp.cpp:48-52)
  const seatArr = rig.seatPos.array as Float32Array;
  const s0 = addPt(hublen, 0, whrad + hublen);
  const s1 = addPt(-hublen, -hublen, whrad + hublen);
  const s2 = addPt(-hublen, hublen, whrad + hublen);
  pushTri(seatArr, 0, s0, s1, s2);
  rig.seatPos.needsUpdate = true;

  // Seatposts (timestamp.cpp:54-71)
  const postArr = rig.postPos.array as Float32Array;
  let ip = 0;
  for (const y of [hublen, -hublen]) {
    const p0 = addPt(hublen * 0.1, -y, 0);
    const p1 = addPt(hublen * -0.1, -y, 0);
    const p2 = addPt(hublen * -0.1, 0, whrad + hublen / 2);
    const p3 = addPt(hublen * 0.1, 0, whrad + hublen / 2);
    ip = pushTri(postArr, ip, p0, p1, p2);
    ip = pushTri(postArr, ip, p0, p2, p3);

    const q0 = addPt(hublen * -0.1, 0, whrad + hublen / 2);
    const q1 = addPt(hublen * 0.1, 0, whrad + hublen / 2);
    const q2 = addPt(hublen * 0.1, 0, whrad + hublen);
    const q3 = addPt(hublen * -0.1, 0, whrad + hublen);
    ip = pushTri(postArr, ip, q0, q1, q2);
    ip = pushTri(postArr, ip, q0, q2, q3);
  }
  rig.postPos.needsUpdate = true;

  // Place via Nil group push rgpushxto0(where)
  setMatrixFromTransmatrix(rig.group.matrix, rgpushxto0(state.position));
  rig.group.matrixWorldNeedsUpdate = true;
}

function disposeRig(scene: THREE.Scene, rig: UnicycleRig): void {
  scene.remove(rig.group);
  for (const g of rig.geos) g.dispose();
  for (const m of rig.mats) m.dispose();
}

export class PlayerRenderer {
  private scene: THREE.Scene;
  private mainRig: UnicycleRig | null = null;
  private ghostRigs: UnicycleRig[] = [];
  whrad = DEFAULT_WHEEL_RADIUS;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  setVisible(visible: boolean): void {
    if (this.mainRig) this.mainRig.group.visible = visible;
  }

  create(
    wheel1Color = 0xffff40ff,
    wheel2Color = 0xff4040ff,
    seatColor = 0x303030ff,
    seatpostColor = 0x303030ff,
  ): void {
    this.dispose();
    this.mainRig = createUnicycleRig({
      wheel1: wheel1Color,
      wheel2: wheel2Color,
      seat: seatColor,
      seatpost: seatpostColor,
    });
    this.scene.add(this.mainRig.group);
  }

  update(state: PlayerState): void {
    if (!this.mainRig) return;
    updateUnicycleRig(this.mainRig, state, this.whrad);
  }

  /**
   * Render repeating ghost unicycles matching nilrider.cpp:74-96.
   */
  updateGhosts(
    ghosts: Ghost[],
    currentTimer: number,
    currentPos: hyperpoint,
    ghostRepeat = 5,
  ): void {
    const gr = ghostRepeat > 0 ? ghostRepeat : 1e6;
    const needed: { state: PlayerState; cs: ColorScheme }[] = [];

    for (const g of ghosts) {
      if (g.history.length === 0) continue;
      const maxt = g.history[g.history.length - 1].timer;
      let t = currentTimer - Math.floor(currentTimer / gr) * gr;
      for (; t < maxt; t += gr) {
        let a = 0;
        let b = g.history.length;
        while (a !== b) {
          const s = (a + b) >> 1;
          if (g.history[s].timer < t) a = s + 1;
          else b = s;
        }
        if (b < g.history.length) {
          const st = g.history[b];
          const same =
            st.position[0] === currentPos[0] &&
            st.position[1] === currentPos[1] &&
            st.position[2] === currentPos[2];
          if (!same) needed.push({ state: st, cs: g.cs });
        }
      }
    }

    while (this.ghostRigs.length < needed.length) {
      const rig = createUnicycleRig(needed[this.ghostRigs.length].cs);
      this.scene.add(rig.group);
      this.ghostRigs.push(rig);
    }

    for (let i = 0; i < this.ghostRigs.length; i++) {
      const rig = this.ghostRigs[i];
      if (i < needed.length) {
        const item = needed[i];
        rig.group.visible = true;
        rig.colors[0].setHex(rrggbbaaToRgb(item.cs.wheel1));
        rig.colors[1].setHex(rrggbbaaToRgb(item.cs.wheel2));
        rig.colors[2].setHex(rrggbbaaToRgb(item.cs.seat));
        rig.colors[3].setHex(rrggbbaaToRgb(item.cs.seatpost));
        updateUnicycleRig(rig, item.state, this.whrad);
      } else {
        rig.group.visible = false;
      }
    }
  }

  dispose(): void {
    if (this.mainRig) {
      disposeRig(this.scene, this.mainRig);
      this.mainRig = null;
    }
    for (const g of this.ghostRigs) disposeRig(this.scene, g);
    this.ghostRigs = [];
  }
}
