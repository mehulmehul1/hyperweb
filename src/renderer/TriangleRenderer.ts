import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { color } from 'three/tsl';
import type { hyperpoint, transmatrix } from '../math/hyperpoint';
import type { TriangleData } from '../game/LevelInstance';
import {
  C0,
  cspin,
  degree,
  gmod,
  gpushxto0,
  lerp,
  mat_mul,
  mat_mul_mm,
  point31,
  rgpushxto0,
} from '../math/operations';
import { makeNilVertexNode } from './geodesic-projection';

const NILRIDER_TEMPO = 562;
const NILRIDER_SHIFT = 2633;

interface Brick {
  co: [number, number, number];
  walls: number;
  location: hyperpoint;
  faceVerts: number[][];
}

function hLerp(a: hyperpoint, b: hyperpoint, t: number): hyperpoint {
  return [
    lerp(a[0], b[0], t),
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t),
    lerp(a[3], b[3], t),
  ];
}

function ctangent(c: number, v: number): hyperpoint {
  const h: hyperpoint = [0, 0, 0, 0];
  h[c] = v;
  return h;
}

function hAdd(a: hyperpoint, b: hyperpoint): hyperpoint {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];
}

function hSub(a: hyperpoint, b: hyperpoint): hyperpoint {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]];
}

let cachedMiniGeos: THREE.BufferGeometry[] | null = null;

function getMiniTriangleGeometries(): THREE.BufferGeometry[] {
  if (cachedMiniGeos) return cachedMiniGeos;

  const toIso = mat_mul_mm(
    cspin(1, 2, Math.atan(1 / Math.SQRT2)),
    cspin(0, 2, 45 * degree),
  );

  const bricks: Brick[] = [];
  let lastCo: [number, number, number] = [0, 0, 3];
  let lastLoc: hyperpoint = [...C0] as hyperpoint;

  const placeBrick = (x: number, y: number, z: number, which: number): void => {
    const co: [number, number, number] = [x, y, z];
    const rel: hyperpoint = point31(co[0] - lastCo[0], co[1] - lastCo[1], co[2] - lastCo[2]);
    const location = mat_mul(rgpushxto0(lastLoc), mat_mul(toIso, rel));

    const vertices: hyperpoint[] = new Array(8);
    for (let a = 0; a < 8; a++) {
      const h: hyperpoint = [
        a & 1 ? 0.5 : -0.5,
        a & 2 ? 0.5 : -0.5,
        a & 4 ? 0.5 : -0.5,
        1,
      ];
      vertices[a] = mat_mul(toIso, h);
    }

    const root: [number, number, number] = [co[0], co[1], co[2]];
    const next: [number, number, number] = [co[0], co[1], co[2]];
    let rootLoc: hyperpoint = [...location] as hyperpoint;
    let nextLoc: hyperpoint = [...location] as hyperpoint;

    for (let c = 0; c < 3; c++) {
      while (root[c] % 6 !== 0) {
        root[c]--;
        rootLoc = mat_mul(rgpushxto0(rootLoc), mat_mul(toIso, hSub(C0, ctangent(c, 1))));
      }
      while (next[c] % 6 !== 0) {
        next[c]++;
        nextLoc = mat_mul(rgpushxto0(nextLoc), mat_mul(toIso, hAdd(C0, ctangent(c, 1))));
      }
    }

    const mvertices = vertices.map((v) => [...v] as hyperpoint);

    for (let c = 0; c < 3; c++) {
      if (co[c] % 6 !== 0) {
        for (let a = 0; a < 8; a++) {
          if (a & (1 << c)) {
            const b = a ^ (1 << c);
            const p0 = (gmod(co[c], 6) - 1) / 5;
            const p1 = gmod(co[c], 6) / 5;

            const start = mvertices[a];
            let end = mat_mul(
              mat_mul_mm(gpushxto0(rootLoc), rgpushxto0(nextLoc)),
              mvertices[b],
            );
            end = mat_mul(gpushxto0(start), end);

            const pre = mat_mul_mm(
              mat_mul_mm(gpushxto0(location), rgpushxto0(rootLoc)),
              rgpushxto0(start),
            );
            vertices[b] = mat_mul(pre, hLerp(C0, end, p0));
            vertices[a] = mat_mul(pre, hLerp(C0, end, p1));
          }
        }
      }
    }

    lastLoc = location;
    lastCo = co;

    const faceVerts: number[][] = [[], [], [], [], [], []];
    for (let di = 0; di < 6; di++) {
      const hs: hyperpoint[] = [];
      for (let a = 0; a < 4; a++) {
        let b = a;
        let id = 0;
        for (let c = 0; c < 3; c++) {
          if (c === di) id += 1 << c;
          else if (c !== di - 3) {
            if (b & 1) id += 1 << c;
            b >>= 1;
          }
        }
        hs.push(vertices[id]);
      }
      const tmp = hs[2];
      hs[2] = hs[3];
      hs[3] = tmp;

      const ctr: hyperpoint = [
        (hs[0][0] + hs[1][0] + hs[2][0] + hs[3][0]) / 4,
        (hs[0][1] + hs[1][1] + hs[2][1] + hs[3][1]) / 4,
        (hs[0][2] + hs[1][2] + hs[2][2] + hs[3][2]) / 4,
        1,
      ];
      hs.push(hs[0]);

      for (let a = 0; a < 4; a++) {
        const p0 = ctr;
        const p1 = hs[a + 1];
        const p2 = hs[a];
        faceVerts[di].push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
      }
    }

    bricks.push({ co, walls: which, location, faceVerts });
  };

  placeBrick(0, 0, 4, 0);
  placeBrick(0, 0, 5, 0);
  placeBrick(0, 0, 5, 0);
  placeBrick(0, 0, 4, 63 - 9 * 4);
  placeBrick(0, 0, 3, 63 - 9 * 4);
  placeBrick(0, 0, 2, 63 - 9 * 4);
  placeBrick(0, 0, 1, 63 - 9 * 4);
  placeBrick(0, 0, 0, 63 - 4 - 1);
  placeBrick(1, 0, 0, 63 - 9 * 1);
  placeBrick(2, 0, 0, 63 - 9 * 1);
  placeBrick(3, 0, 0, 63 - 9 * 1);
  placeBrick(4, 0, 0, 63 - 9 * 1);
  placeBrick(5, 0, 0, 63 - 9 * 1);
  placeBrick(6, 0, 0, 63 - 8 - 2);
  placeBrick(6, 1, 0, 63 - 9 * 2);
  placeBrick(6, 2, 0, 63 - 9 * 2);
  placeBrick(6, 3, 0, 63 - 9 * 2);
  placeBrick(6, 4, 0, 63 - 9 * 2);
  placeBrick(6, 5, 0, 63 - 9 * 2);
  placeBrick(6, 6, 0, 63 - 16 - 32);
  placeBrick(6, 6, -1, 63 - 9 * 4);

  let midz = 0;
  for (const b of bricks) midz += b.location[2];
  midz /= bricks.length;
  for (const b of bricks) b.location[2] -= midz;

  const ctr: hyperpoint = [0, 0, 0, 0];
  for (const b of bricks) {
    ctr[0] += b.location[0];
    ctr[1] += b.location[1];
    ctr[2] += b.location[2];
    ctr[3] += b.location[3];
  }
  ctr[0] /= ctr[3];
  ctr[1] /= ctr[3];
  ctr[2] /= ctr[3];
  ctr[3] = 1;

  const B = gpushxto0(ctr);
  const sca = 0.18;
  const geos: THREE.BufferGeometry[] = [];

  for (let f = 0; f < 6; f++) {
    const out: number[] = [];
    for (const b of bricks) {
      if (!((1 << f) & b.walls)) continue;
      const BV = mat_mul_mm(B, rgpushxto0(b.location));
      const verts = b.faceVerts[f];
      for (let i = 0; i < verts.length; i += 3) {
        const p = mat_mul(BV, [verts[i], verts[i + 1], verts[i + 2], 1]);
        out.push(p[0] * sca, p[1] * sca, p[2] * sca * sca);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    geos.push(geo);
  }

  cachedMiniGeos = geos;
  return geos;
}

function setMatrixFromTransmatrix(m: THREE.Matrix4, T: transmatrix): void {
  m.set(
    T[0][0], T[0][1], T[0][2], T[0][3],
    T[1][0], T[1][1], T[1][2], T[1][3],
    T[2][0], T[2][1], T[2][2], T[2][3],
    T[3][0], T[3][1], T[3][2], T[3][3],
  );
}

interface TriInstance {
  group: THREE.Group;
  pushWhere: transmatrix;
}

export class TriangleRenderer {
  private scene: THREE.Scene;
  private tris: TriInstance[] = [];
  private root: THREE.Group | null = null;
  private ownedMaterials: THREE.Material[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  loadTriangles(triangles: TriangleData[]): void {
    this.dispose();

    const geos = getMiniTriangleGeometries();
    const root = new THREE.Group();

    for (const t of triangles) {
      const triGroup = new THREE.Group();
      triGroup.matrixAutoUpdate = false;
      const pushWhere = rgpushxto0(t.where);
      setMatrixFromTransmatrix(triGroup.matrix, pushWhere);
      triGroup.matrixWorldNeedsUpdate = true;

      for (let f = 0; f < 6; f++) {
        const mat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
        mat.colorNode = color((t.colors[f] >>> 8) & 0xffffff);
        mat.vertexNode = makeNilVertexNode();
        this.ownedMaterials.push(mat);

        const mesh = new THREE.Mesh(geos[f], mat);
        mesh.frustumCulled = false;
        triGroup.add(mesh);
      }

      root.add(triGroup);
      this.tris.push({ group: triGroup, pushWhere });
    }

    this.root = root;
    this.scene.add(root);
  }

  createTriangleMeshes(
    positions: [number, number][],
    surfaceFn: (h: hyperpoint) => number,
  ): void {
    const fake: TriangleData[] = positions.map(([px, py]) => {
      const h: hyperpoint = [px, py, 0, 1];
      h[2] = surfaceFn(h);
      return {
        where: h,
        x: 0,
        y: 0,
        which: null as unknown as TriangleData['which'],
        colors: [0xffd500ff, 0xdfba00ff, 0xbf9f00ff, 0x9f8500ff, 0x806a00ff, 0x605000ff, 0xffd500ff],
      };
    });
    this.loadTriangles(fake);
  }

  update(timer: number, collectedMask: number): void {
    if (!this.root) return;

    const tim = (timer * 1000 - NILRIDER_SHIFT) / NILRIDER_TEMPO;
    const spinM = cspin(0, 1, (tim * Math.PI) / 6);
    const lift = Math.abs(0.2 * Math.sin(tim * Math.PI));
    const liftSpin = mat_mul_mm(rgpushxto0([0, 0, lift, 1]), spinM);

    for (let i = 0; i < this.tris.length; i++) {
      const t = this.tris[i];
      const collected = (collectedMask & (1 << i)) !== 0;
      t.group.visible = !collected;
      if (!collected) {
        const M = mat_mul_mm(t.pushWhere, liftSpin);
        setMatrixFromTransmatrix(t.group.matrix, M);
        t.group.matrixWorldNeedsUpdate = true;
      }
    }
  }

  dispose(): void {
    if (this.root) {
      this.scene.remove(this.root);
      this.root = null;
    }
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedMaterials = [];
    this.tris = [];
  }
}
