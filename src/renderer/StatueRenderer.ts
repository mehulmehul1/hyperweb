/**
 * StatueRenderer — 3D statue & decor geometry renderer matching level.cpp in Nil Rider.
 *
 * Renders:
 *   - Ball statues ('o' tiles)
 *   - Geostatues ('x' tiles)
 *   - Field grass / structures ('f' tiles)
 *   - Castle walls and towers ('r' tiles) — shCastle port
 *
 * Uses MeshBasicNodeMaterial with TSL geodesic vertex node so all 3D decor objects
 * are correctly warped through Nil geometry's non-Euclidean perspective space.
 */

import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { color, texture as textureTSL, uv } from 'three/tsl';
import type { LevelData } from '../data/levels';
import { nrlPolar } from '../data/levels';
import { bcols, submaps, pixel_per_block } from '../data/colors';
import type { hyperpoint } from '../math/hyperpoint';
import {
  lerp,
  mat_mul,
  mat_mul_mm,
  rgpushxto0,
  cspin,
  degree,
  point31,
  point3,
} from '../math/operations';
import { sym_to_used } from '../math/nil-geometry';
import { makeNilVertexNode } from './geodesic-projection';

/**
 * Build the castle brick texture from the 'b' submap (level.cpp init_shapes /
 * shCastle). 16x16 canvas, brick red 0xFF804000 on black mortar 0xFF000000,
 * nearest filtering, repeat wrapping (wall UVs run outside [0,1]).
 */
function makeCastleTexture(): THREE.CanvasTexture {
  const brick = submaps['b'];
  const size = pixel_per_block;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const row = brick[y] ?? '';
    for (let x = 0; x < size; x++) {
      // C++ statues.cpp:86 - bcols[submaps['b'][y][x]]: 'r' -> 0xFFFF4040, ' ' -> 0xFF101010
      const col = bcols[row[x]] ?? 0xFF000000;
      const idx = (y * size + x) * 4;
      data[idx + 0] = (col >>> 16) & 0xFF; // R
      data[idx + 1] = (col >>> 8) & 0xFF;  // G
      data[idx + 2] = col & 0xFF;          // B
      data[idx + 3] = (col >>> 24) & 0xFF; // A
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

export class StatueRenderer {
  private scene: THREE.Scene;
  private group: THREE.Group | null = null;
  private castleTexture: THREE.CanvasTexture | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  loadLevel(level: LevelData): void {
    this.dispose();

    const { mapTiles, minx, maxx, miny, maxy, surface } = level;
    if (!mapTiles || mapTiles.length === 0) return;

    const rows = mapTiles.length;
    const cols = mapTiles[0].length;
    const scale = level.scale ?? 1;
    const group = new THREE.Group();

    // Helper material creator
    const mkMat = (hex: number) => {
      const m = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      m.colorNode = color(hex);
      m.vertexNode = makeNilVertexNode();
      return m;
    };

    const ballMat = mkMat(0xFFFFFF);
    const geoMat = mkMat(0xFF4040);
    const fieldMat = mkMat(0x603000);

    // ─── Castle material + texture (shCastle) ────────────────────
    this.castleTexture = makeCastleTexture();
    const castleMat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    castleMat.colorNode = textureTSL(this.castleTexture, uv());
    castleMat.vertexNode = makeNilVertexNode();

    // Shared castle geometry buffers (one merged mesh for all 'r' tiles)
    const cPos: number[] = [];
    const cUv: number[] = [];
    const cIdx: number[] = [];
    let cV = 0;

    /**
     * mappt() — 1:1 port of C++ level::mappt (level.cpp:484-497),
     * including the nrlPolar transform.
     */
    const mappt = (x: number, y: number, s: number): hyperpoint => {
      const tY = mapTiles.length;
      const tX = mapTiles[0].length;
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

    /**
     * safe_alt() — 1:1 port of C++ level::safe_alt. Max over the 3x3
     * neighborhood of mul*(surface(j) - j[2]) with j = rgpushxto0(h)*c.
     */
    const safeAlt = (h: hyperpoint, mul = 1, mulx = 1): number => {
      let maxh = -Infinity;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const c = sym_to_used(
            point31(dx * 0.5 * scale * mulx, dy * 0.5 * scale * mulx, 0),
          );
          const j = mat_mul(rgpushxto0(h), c);
          maxh = Math.max(maxh, mul * (level.surface(j) - j[2]));
        }
      }
      return maxh;
    };

    /**
     * pt(af, bf, yf) — castle vertex position:
     *   ha = a*af*scale (w=1), hb = b*bf*scale (w=1),
     *   res = rgpushxto0(ctr) * rgpushxto0(ha) * rgpushxto0(hb) * point31(0,0,yf*scale^2)
     */
    const castlePt = (
      ctr: hyperpoint, a: hyperpoint, b: hyperpoint,
      af: number, bf: number, yf: number,
    ): hyperpoint => {
      const ha: hyperpoint = [a[0] * af * scale, a[1] * af * scale, a[2] * af * scale, 1];
      const hb: hyperpoint = [b[0] * bf * scale, b[1] * bf * scale, b[2] * bf * scale, 1];
      const T = mat_mul_mm(
        mat_mul_mm(rgpushxto0(ctr), rgpushxto0(ha)),
        rgpushxto0(hb),
      );
      return mat_mul(T, point31(0, 0, yf * scale * scale));
    };

    /** Push a castle vertex; walls use texture coord (bf, yf*4) */
    const ptf = (
      ctr: hyperpoint, a: hyperpoint, b: hyperpoint,
      af: number, bf: number, yf: number,
    ): number => {
      const res = castlePt(ctr, a, b, af, bf, yf);
      cPos.push(res[0], res[1], res[2]);
      cUv.push(bf, yf * 4);
      return cV++;
    };

    /** Push a castle vertex with explicit texture coords (tops/sides) */
    const ptc = (
      ctr: hyperpoint, a: hyperpoint, b: hyperpoint,
      af: number, bf: number, yf: number, xt: number, yt: number,
    ): number => {
      const res = castlePt(ctr, a, b, af, bf, yf);
      cPos.push(res[0], res[1], res[2]);
      cUv.push(xt, yt);
      return cV++;
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const ch = mapTiles[r][c];
        if (ch === '!' || ch === ' ' || ch === 'g') continue;

        // Tile center in world coordinates
        const wx = minx + (maxx - minx) * ((c + 0.5) / cols);
        const wy = miny + (maxy - miny) * ((r + 0.5) / rows);
        const hp: hyperpoint = [wx, wy, 0, 1];
        const wz = surface(hp);

        // 1. Ball Statue ('o')
        if (ch === 'o') {
          const ballGeo = new THREE.SphereGeometry(0.35, 12, 10);
          const ballMesh = new THREE.Mesh(ballGeo, ballMat);
          ballMesh.position.set(wx, wy, wz + 0.6);
          group.add(ballMesh);
        }

        // 2. Geostatue ('x')
        else if (ch === 'x') {
          const geoGeo = new THREE.IcosahedronGeometry(0.3, 0);
          const geoMesh = new THREE.Mesh(geoGeo, geoMat);
          geoMesh.position.set(wx, wy, wz + 0.4);
          group.add(geoMesh);
        }

        // 3. Field Structures ('f')
        else if (ch === 'f') {
          const fieldGeo = new THREE.BoxGeometry(0.2, 0.2, 0.4);
          const fieldMesh = new THREE.Mesh(fieldGeo, fieldMat);
          fieldMesh.position.set(wx, wy, wz + 0.2);
          group.add(fieldMesh);
        }

        // 4. Castle Walls ('r') — shCastle port (level.cpp:248-335)
        else if (ch === 'r') {
          for (let s = 0; s < 4; s++) {
            const ctr = mappt(c + 0.5, r + 0.5, 1);
            ctr[2] += safeAlt(ctr) + 0.5 * scale;
            const need = safeAlt(ctr, -1) / scale / scale;
            const maxY = need * 2 + 1;

            const rot = cspin(0, 1, 90 * degree * s);
            const a = mat_mul(rot, point3(1, 0, 0));
            const b = mat_mul(rot, point3(0, 1, 0));

            // Walls (level.cpp:282-303)
            for (let w = 0; w < 2; w++) {
              for (let as = 0; as < 8; as++) {
                for (let y = 0; y < maxY; y++) {
                  const xf = w ? 0.4 : 0.5;
                  const y1 = -y / 2;
                  const y2 = -(y + 1) / 2;
                  let asd = (as - 4) / 8;
                  let asd1 = (as - 3) / 8;
                  let oasd = asd / 4;
                  if (w) {
                    asd *= 0.8;
                    asd1 *= 0.8;
                    oasd *= 0.8 * 0.8;
                  }
                  const i0 = ptf(ctr, a, b, xf, asd, y1 - oasd);
                  const i1 = ptf(ctr, a, b, xf, asd1, y1 - oasd);
                  const i2 = ptf(ctr, a, b, xf, asd, y2 - oasd);
                  const i3 = ptf(ctr, a, b, xf, asd, y2 - oasd);
                  const i4 = ptf(ctr, a, b, xf, asd1, y1 - oasd);
                  const i5 = ptf(ctr, a, b, xf, asd1, y2 - oasd);
                  cIdx.push(i0, i1, i2, i3, i4, i5);
                }
              }
            }

            // Tops + sides (level.cpp:305-330) — most faithful reading of the
            // inlined C++: tops cap the wall top across its thickness (outer
            // 0.5 / inner 0.4), sides are the vertical faces at the outer edge.
            for (let as = 0; as < 8; as++) {
              const asd = (as - 4) / 8;
              const asd1 = (as - 3) / 8;
              const asdw = asd * 0.8;
              const asdw1 = asd1 * 0.8;
              const asd2 = (as - 5) / 8;
              const oasd = asd / 4;
              const oasdw = oasd * 0.8;
              const oasd2 = asd2 / 4;
              const oasdw2 = oasd2 * 0.8 * 0.8;
              const x1 = 1 / 32;
              const x2 = 1 / 4 + x1;
              const y1 = 1 / 32;
              const y2 = 1 / 8 + x1;

              // Tops — 2 triangles capping the wall top (outer→inner edge)
              const t0 = ptc(ctr, a, b, 0.5, asd, -oasd, x1, y1);
              const t1 = ptc(ctr, a, b, 0.5, asd1, -oasd, x2, y1);
              const t2 = ptc(ctr, a, b, 0.4, asdw, -oasdw, x1, y2);
              const t3 = ptc(ctr, a, b, 0.4, asdw1, -oasdw, x2, y2);
              cIdx.push(t0, t1, t2, t2, t1, t3);

              // Sides — 2 triangles, vertical face at the outer wall edge
              const s0 = ptc(ctr, a, b, 0.5, asd, -oasd, x1, y1);
              const s1 = ptc(ctr, a, b, 0.5, asd1, -oasd, x2, y1);
              const s2 = ptc(ctr, a, b, 0.5, asd, -oasd2, x1, y2);
              const s3 = ptc(ctr, a, b, 0.5, asd1, -oasd2, x2, y2);
              cIdx.push(s0, s1, s2, s2, s1, s3);
            }
          }
        }
      }
    }

    if (cPos.length > 0) {
      const castleGeo = new THREE.BufferGeometry();
      castleGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
      castleGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
      castleGeo.setIndex(cIdx);
      group.add(new THREE.Mesh(castleGeo, castleMat));
    }

    this.group = group;
    this.scene.add(group);
  }

  dispose(): void {
    if (this.group) {
      this.scene.remove(this.group);
      this.group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach(m => m.dispose());
          } else {
            child.material.dispose();
          }
        }
      });
      this.group = null;
    }
    if (this.castleTexture) {
      this.castleTexture.dispose();
      this.castleTexture = null;
    }
  }
}
