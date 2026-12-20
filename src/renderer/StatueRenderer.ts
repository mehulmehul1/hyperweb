import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { texture as textureTSL, uv } from 'three/tsl';
import type { LevelData } from '../data/levels';
import { nrlPolar } from '../data/levels';
import type { LevelInstance } from '../game/LevelInstance';
import { bcols, submaps, pixel_per_block } from '../data/colors';
import type { hyperpoint, transmatrix } from '../math/hyperpoint';
import {
  lerp,
  mat_mul,
  mat_mul_mm,
  rgpushxto0,
  cspin,
  degree,
  point31,
  point3,
  M_PI,
  TAU,
} from '../math/operations';
import { formula_exp, inverse_exp, sym_to_used } from '../math/nil-geometry';
import { makeNilVertexNode } from './geodesic-projection';

function isLevelInstance(x: LevelInstance | LevelData): x is LevelInstance {
  return 'data' in x && 'sublevels' in x;
}

function setMatrixFromTransmatrix(m: THREE.Matrix4, T: transmatrix): void {
  m.set(
    T[0][0], T[0][1], T[0][2], T[0][3],
    T[1][0], T[1][1], T[1][2], T[1][3],
    T[2][0], T[2][1], T[2][2], T[2][3],
    T[3][0], T[3][1], T[3][2], T[3][3],
  );
}

let cachedBallGeo: THREE.BufferGeometry | null = null;
let cachedGeoGeo: THREE.BufferGeometry | null = null;

function openGrid(x: number, y: number): boolean {
  const ym = y & 3;
  const xm = x & 3;
  return ym === 1 || ym === 2 || xm === 0 || xm === 3;
}

function closedGrid(x: number, y: number): boolean {
  const ym = y & 3;
  const xm = x & 3;
  return ym === 0 || ym === 3 || xm === 0 || xm === 3;
}

function addStatueMesh(
  out: number[],
  uvs: number[],
  grid: (x: number, y: number) => boolean,
  f: (lon: number, lat: number) => hyperpoint,
): void {
  const pt = (x: number, y: number): void => {
    const lon = (x * TAU) / 32;
    const lat = (y * TAU) / 64;
    const h = f(lon, lat);
    out.push(h[0], h[1], h[2]);
    // Parametrise the statue surface with the (lon, lat) grid it was built
    // from, so the 'o' / 'x' tile artwork wraps around it.
    uvs.push(x / 32 + 0.5, (y + 16) / 32);
  };
  for (let y = -16; y < 16; y++) {
    for (let x = -16; x < 16; x++) {
      if (!grid(x, y)) continue;
      pt(x, y);
      pt(x, y + 1);
      pt(x + 1, y);
      pt(x + 1, y);
      pt(x, y + 1);
      pt(x + 1, y + 1);
    }
  }
}

function getBallGeometry(): THREE.BufferGeometry {
  if (cachedBallGeo) return cachedBallGeo;
  const verts: number[] = [];
  const uvs: number[] = [];
  addStatueMesh(verts, uvs, openGrid, (lon, lat) =>
    formula_exp(
      point3(
        Math.cos(lat) * Math.sin(lon) * 0.5,
        Math.cos(lat) * Math.cos(lon) * 0.5,
        Math.sin(lat) * 0.5,
      ),
    ),
  );
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  cachedBallGeo = geo;
  return geo;
}

function getGeostatueGeometry(): THREE.BufferGeometry {
  if (cachedGeoGeo) return cachedGeoGeo;
  const verts: number[] = [];
  const uvs: number[] = [];
  const baseIh = inverse_exp(point31(0, 1e-6, 8));
  for (let i = 0; i < 8; i++) {
    const ih = mat_mul(cspin(0, 1, (i * TAU) / 8), baseIh);
    addStatueMesh(verts, uvs, closedGrid, (lon, lat) => {
      const scaledLat = lat * 0.75;
      const t = 0.5 + scaledLat / M_PI;
      const h = formula_exp([ih[0] * t, ih[1] * t, ih[2] * t, 0]);
      return mat_mul(
        rgpushxto0(h),
        sym_to_used(point31(Math.sin(lon) * 0.1, Math.cos(lon) * 0.1, 0)),
      );
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  cachedGeoGeo = geo;
  return geo;
}

/**
 * Build a 16x16 texture from one of the level's ASCII block submaps, mapping
 * every character through `bcols` (0xRRGGBBAA). This is the same source art the
 * terrain texture is generated from, so the structures drawn on top of a block
 * stay visually consistent with the floor under them.
 */
function makeSubmapTexture(ch: string, tint: [number, number, number] = [1, 1, 1]): THREE.CanvasTexture {
  const rows = submaps[ch] ?? [];
  const size = pixel_per_block;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const row = rows[y] ?? '';
    for (let x = 0; x < size; x++) {
      const col = bcols[row[x] ?? ' '] ?? 0xff000000;
      const idx = (y * size + x) * 4;
      data[idx + 0] = Math.round(((col >>> 16) & 0xff) * tint[0]);
      data[idx + 1] = Math.round(((col >>> 8) & 0xff) * tint[1]);
      data[idx + 2] = Math.round((col & 0xff) * tint[2]);
      data[idx + 3] = (col >>> 24) & 0xff;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  return tex;
}

/** The castle wall texture: the 'b' brick submap, tinted by the 0xC02020FF poly color. */
function makeCastleTexture(): THREE.CanvasTexture {
  return makeSubmapTexture('b', [0xc0 / 255, 0x20 / 255, 0x20 / 255]);
}

export class StatueRenderer {
  private scene: THREE.Scene;
  private group: THREE.Group | null = null;
  private castleTexture: THREE.CanvasTexture | null = null;
  private ownedGeos: THREE.BufferGeometry[] = [];
  private ownedMats: THREE.Material[] = [];
  private ownedTextures: THREE.Texture[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  loadLevel(levelOrInst: LevelInstance | LevelData): void {
    this.dispose();

    const layers: { data: LevelData; inst: LevelInstance | null }[] = isLevelInstance(levelOrInst)
      ? levelOrInst.genLayerList().map((l) => ({ data: l.data, inst: l }))
      : [{ data: levelOrInst, inst: null }];

    const group = new THREE.Group();

    const mkTexMat = (tex: THREE.Texture): MeshBasicNodeMaterial => {
      const m = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      m.colorNode = textureTSL(tex, uv());
      m.vertexNode = makeNilVertexNode();
      this.ownedMats.push(m);
      return m;
    };

    // Statues are drawn white + textured upstream (level.cpp:550; the shape
    // texture comes from cgi.add_texture in statues.cpp:131/147). Use the
    // level's own statue tile artwork here.
    const ballTexture = makeSubmapTexture('o');
    const geoTexture = makeSubmapTexture('x');
    this.ownedTextures.push(ballTexture, geoTexture);
    const ballMat = mkTexMat(ballTexture);
    const geoMat = mkTexMat(geoTexture);

    // The field ('f') is upstream shField geometry (level.cpp:210-246), drawn
    // flat yellow at level.cpp:552. Texturing it from the 'f' block art keeps
    // the upstream geometry but stops it reading as a yellow wireframe.
    const fieldTexture = makeSubmapTexture('f');
    this.ownedTextures.push(fieldTexture);
    const fieldMat = mkTexMat(fieldTexture);

    this.castleTexture = makeCastleTexture();
    const castleMat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    castleMat.colorNode = textureTSL(this.castleTexture, uv());
    castleMat.vertexNode = makeNilVertexNode();
    this.ownedMats.push(castleMat);

    const ballGeo = getBallGeometry();
    const geoGeo = getGeostatueGeometry();

    const cPos: number[] = [];
    const cUv: number[] = [];
    const fPos: number[] = [];
    const fUv: number[] = [];

    for (const { data: level, inst } of layers) {
      const { mapTiles } = level;
      if (!mapTiles || mapTiles.length === 0) continue;

      const tY = mapTiles.length;
      const tX = mapTiles[0].length;
      const scale = inst
        ? inst.scale
        : level.flags & nrlPolar
          ? 1
          : Math.abs(level.maxx - level.minx) / tX;

      const mappt = (x: number, y: number, s: number): hyperpoint => {
        x /= s;
        y /= s;
        let h0 = lerp(level.minx, level.maxx, x / tX);
        let h1 = lerp(level.miny, level.maxy, y / tY);
        if (level.flags & nrlPolar) {
          const phi = h0;
          const r = h1;
          h0 = r * Math.sin(phi);
          h1 = r * Math.cos(phi);
        }
        const h: hyperpoint = [h0, h1, 0, 1];
        h[2] = level.surface(h);
        return h;
      };

      const safeAlt = (h: hyperpoint, mul = 1, mulx = 1): number => {
        let maxv = 0;
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const c = sym_to_used(point31(dx * 0.5 * scale * mulx, dy * 0.5 * scale * mulx, 0));
            const j = mat_mul(rgpushxto0(h), c);
            maxv = Math.max(maxv, mul * (level.surface(j) - j[2]));
          }
        }
        return maxv;
      };

      if (inst && inst.initialized) {
        for (const st of inst.statues) {
          const mesh = new THREE.Mesh(st.shape === 1 ? ballGeo : geoGeo, st.shape === 1 ? ballMat : geoMat);
          mesh.matrixAutoUpdate = false;
          mesh.frustumCulled = false;
          setMatrixFromTransmatrix(mesh.matrix, st.T);
          mesh.matrixWorldNeedsUpdate = true;
          group.add(mesh);
        }
      } else {
        for (let y = 0; y < tY; y++) {
          for (let x = 0; x < tX; x++) {
            const ch = mapTiles[y][x];
            if (ch === 'o' || ch === 'x') {
              const h = mappt(x + 0.5, y + 0.5, 1);
              if (ch === 'o') h[2] += safeAlt(h) + 1;
              const mesh = new THREE.Mesh(ch === 'o' ? ballGeo : geoGeo, ch === 'o' ? ballMat : geoMat);
              mesh.matrixAutoUpdate = false;
              mesh.frustumCulled = false;
              setMatrixFromTransmatrix(mesh.matrix, rgpushxto0(h));
              mesh.matrixWorldNeedsUpdate = true;
              group.add(mesh);
            }
          }
        }
      }

      const pushFieldPt = (px: number, py: number, pz: number): void => {
        const h = mappt(px, py, 16);
        fPos.push(h[0], h[1], h[2] + pz);
        // Sample the block art where the blade actually stands.
        fUv.push((px % 16) / 16, (py % 16) / 16);
      };

      const spinPts: [number, number][] = [];
      for (let s = 0; s < 4; s++) {
        const p = mat_mul(cspin(0, 1, 90 * degree * s), point3(0.1, 0.1, 0));
        spinPts.push([p[0], p[1]]);
      }

      for (let y = 0; y < tY * 16; y++) {
        if ((y & 1) === 0) continue;
        const by = y >> 4;
        for (let x = 0; x < tX * 16; x++) {
          if ((x & 1) === 0) continue;
          const bx = x >> 4;
          if (mapTiles[by][bx] !== 'f') continue;
          const sx = x + 0.1;
          const sy = y + 0.1;
          for (let s = 0; s < 4; s++) {
            const [ax, ay] = spinPts[s];
            const [bx2, by2] = spinPts[(s + 1) & 3];
            for (let z = 0; z < 3; z++) {
              const z1 = (3 - z) / 3;
              const z2 = (2 - z) / 3;
              pushFieldPt(sx + ax * z1, sy + ay * z1, z);
              pushFieldPt(sx + bx2 * z1, sy + by2 * z1, z);
              pushFieldPt(sx + ax * z2, sy + ay * z2, z + 1);
              pushFieldPt(sx + ax * z2, sy + ay * z2, z + 1);
              pushFieldPt(sx + bx2 * z1, sy + by2 * z1, z);
              pushFieldPt(sx + bx2 * z2, sy + by2 * z2, z + 1);
            }
          }
        }
      }

      const castlePt = (
        ctr: hyperpoint,
        a: hyperpoint,
        b: hyperpoint,
        af: number,
        bf: number,
        yf: number,
      ): hyperpoint => {
        const ha: hyperpoint = [a[0] * af * scale, a[1] * af * scale, a[2] * af * scale, 1];
        const hb: hyperpoint = [b[0] * bf * scale, b[1] * bf * scale, b[2] * bf * scale, 1];
        const T = mat_mul_mm(mat_mul_mm(rgpushxto0(ctr), rgpushxto0(ha)), rgpushxto0(hb));
        return mat_mul(T, point31(0, 0, yf * scale * scale));
      };

      const ptf = (
        ctr: hyperpoint,
        a: hyperpoint,
        b: hyperpoint,
        af: number,
        bf: number,
        yf: number,
      ): void => {
        const res = castlePt(ctr, a, b, af, bf, yf);
        cPos.push(res[0], res[1], res[2]);
        cUv.push(bf, yf * 4);
      };

      const ptc = (
        ctr: hyperpoint,
        a: hyperpoint,
        b: hyperpoint,
        af: number,
        bf: number,
        yf: number,
        xt: number,
        yt: number,
      ): void => {
        const res = castlePt(ctr, a, b, af, bf, yf);
        cPos.push(res[0], res[1], res[2]);
        cUv.push(xt, yt);
      };

      for (let y = 0; y < tY; y++) {
        for (let x = 0; x < tX; x++) {
          if (mapTiles[y][x] !== 'r') continue;
          for (let s = 0; s < 4; s++) {
            const ctr = mappt(x + 0.5, y + 0.5, 1);
            ctr[2] += safeAlt(ctr) + 0.5 * scale;
            const need = safeAlt(ctr, -1) / scale / scale;
            const maxY = Math.trunc(need * 2 + 1);

            const rot = cspin(0, 1, 90 * degree * s);
            const a = mat_mul(rot, point3(1, 0, 0));
            const b = mat_mul(rot, point3(0, 1, 0));

            for (let w = 0; w < 2; w++) {
              for (let as = 0; as < 8; as++) {
                for (let yi = 0; yi < maxY; yi++) {
                  const xf = w ? 0.4 : 0.5;
                  const y1 = -yi / 2;
                  const y2 = -(yi + 1) / 2;
                  let asd = (as - 4) / 8;
                  let asd1 = (as - 3) / 8;
                  let oasd = asd / 4;
                  if (w) {
                    asd *= 0.8;
                    asd1 *= 0.8;
                    oasd *= 0.8 * 0.8;
                  }
                  ptf(ctr, a, b, xf, asd, y1 - oasd);
                  ptf(ctr, a, b, xf, asd1, y1 - oasd);
                  ptf(ctr, a, b, xf, asd, y2 - oasd);
                  ptf(ctr, a, b, xf, asd, y2 - oasd);
                  ptf(ctr, a, b, xf, asd1, y1 - oasd);
                  ptf(ctr, a, b, xf, asd1, y2 - oasd);
                }
              }
            }

            const x1 = 1 / 32;
            const x2 = 1 / 4 + x1;
            const y1 = 1 / 32;
            const y2 = 1 / 8 + x1;

            for (let as = 0; as < 8; as++) {
              const asd = (as - 4) / 8;
              const asd1 = (as - 3) / 8;
              const asdw = asd * 0.8;
              const asdw1 = asd1 * 0.8;
              const asd2 = (as - 5) / 8;
              const oasd = asd / 4;
              const oasdw = oasd * 0.8 * 0.8;
              const oasd2 = asd2 / 4;
              const oasdw2 = oasd2 * 0.8 * 0.8;

              ptc(ctr, a, b, 0.5, asd, -oasd, x1, y1);
              ptc(ctr, a, b, 0.5, asd1, -oasd, x1, y2);
              ptc(ctr, a, b, 0.4, asdw, -oasdw, x2, y1);
              ptc(ctr, a, b, 0.4, asdw, -oasdw, x2, y1);
              ptc(ctr, a, b, 0.5, asd1, -oasd, x1, y2);
              ptc(ctr, a, b, 0.4, asdw1, -oasdw, x2, y2);

              ptc(ctr, a, b, 0.5, asd, -oasd, x1, y1);
              ptc(ctr, a, b, 0.5, asd, -oasd2, x1, y2);
              ptc(ctr, a, b, 0.4, asdw, -oasdw, x2, y1);
              ptc(ctr, a, b, 0.4, asdw, -oasdw, x2, y1);
              ptc(ctr, a, b, 0.5, asd, -oasd2, x1, y2);
              ptc(ctr, a, b, 0.4, asdw, -oasdw2, x2, y2);
            }
          }
        }
      }
    }

    if (fPos.length > 0) {
      const fieldGeo = new THREE.BufferGeometry();
      fieldGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
      fieldGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fUv, 2));
      this.ownedGeos.push(fieldGeo);
      const mesh = new THREE.Mesh(fieldGeo, fieldMat);
      mesh.frustumCulled = false;
      group.add(mesh);
    }

    if (cPos.length > 0) {
      const castleGeo = new THREE.BufferGeometry();
      castleGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
      castleGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
      this.ownedGeos.push(castleGeo);
      const mesh = new THREE.Mesh(castleGeo, castleMat);
      mesh.frustumCulled = false;
      group.add(mesh);
    }

    this.group = group;
    this.scene.add(group);
  }

  dispose(): void {
    if (this.group) {
      this.scene.remove(this.group);
      this.group = null;
    }
    for (const g of this.ownedGeos) g.dispose();
    this.ownedGeos = [];
    for (const m of this.ownedMats) m.dispose();
    this.ownedMats = [];
    for (const t of this.ownedTextures) t.dispose();
    this.ownedTextures = [];
    if (this.castleTexture) {
      this.castleTexture.dispose();
      this.castleTexture = null;
    }
  }
}
