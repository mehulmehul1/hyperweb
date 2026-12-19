/**
 * TerrainRenderer — exact port of Nil Rider texture-based floor rendering.
 *
 * Generates a texture from the ASCII map + submaps + bcols (matching
 * level::init_textures in level.cpp), then builds a mesh following the
 * surface function with proper UV coordinates (matching init_shapes).
 *
 * Uses MeshBasicNodeMaterial (unlit) with a TSL geodesic vertex node to
 * implement Nil geometry's non-Euclidean perspective projection (Fermat's principle).
 */

import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { texture as textureTSL, uv } from 'three/tsl';
import type { LevelData } from '../data/levels';
import { nrlPolar } from '../data/levels';
import { bcols, submaps, pixel_per_block } from '../data/colors';
import type { hyperpoint } from '../math/hyperpoint';
import { lerp, mat_mul, rgpushxto0, gpushxto0 } from '../math/operations';
import { sym_to_used } from '../math/nil-geometry';
import { rotPlane } from '../data/surfaces';
import { makeNilVertexNode } from './geodesic-projection';

/** Texture density — matches C++ texture_density = 64 */
const TEXTURE_DENSITY = 64;

/** Mesh subdivisions per map cell — matches C++ prec = 16 */
const MESH_PREC = 16;

/** Steps per map block — matches C++ steps_per_block = 16 */
const STEPS_PER_BLOCK = 16;

/** Texture pixels per step cell — C++ subpixels = texture_density / pixel_per_block = 4 */
const SUBPIXELS = TEXTURE_DENSITY / pixel_per_block;

/** Step subdivision factor — C++ stepdiv = texture_density / pixel_per_block * steps_per_block / 16 = 4 */
const STEPDIV = (TEXTURE_DENSITY / pixel_per_block) * (STEPS_PER_BLOCK / 16);

/** Next power of two */
function nextP2(v: number): number {
  let p = 1;
  while (p < v) p <<= 1;
  return p;
}

/**
 * C++ color_t gradient() — colors.cpp:79-86.
 * Per-byte linear interpolation on the 0xAARRGGBB value, LSB-first byte order
 * (byte0=B, byte1=G, byte2=R, byte3=A), exactly like part() in C++.
 */
function gradient(c0: number, c1: number, v0: number, v: number, v1: number): number {
  const vv = Math.floor(256 * ((v - v0) / (v1 - v0)));
  const mix = (a: number): number => {
    const p0 = (c0 >>> (8 * a)) & 0xFF;
    const p1 = (c1 >>> (8 * a)) & 0xFF;
    return (p0 * (256 - vv) + p1 * vv + 127) >> 8;
  };
  return (((mix(3) << 24) | (mix(2) << 16) | (mix(1) << 8) | mix(0)) >>> 0);
}

export class TerrainRenderer {
  private scene: THREE.Scene;
  private mesh: THREE.Mesh | null = null;
  private texture: THREE.CanvasTexture | null = null;
  /** Current level — kept so setDisplayMode() can rebuild the terrain */
  private levelData: LevelData | null = null;
  /**
   * Display mode — C++ init_textures() `which` selector + mesh flavor:
   * 'plain'   = which==0 (unil_texture, s==0 grid mesh)
   * 'stepped' = which==1 (unil_texture_stepped, s==2 blocky mesh)
   * 'levels'  = which==2 (unil_texture_levels, s==0 grid mesh + height gradient)
   */
  private displayMode: 'plain' | 'stepped' | 'levels' = 'plain';
  /**
   * Position used for the levels-mode height gradient (C++ new_levellines_for,
   * `gpushxto0(new_levellines_for)` in init_textures). C++ initializes it to
   * Hypc (map origin) and only overrides it in planning mode (planning.cpp);
   * main.ts can thread the live player position via setLevelsOrigin().
   */
  private levelsOrigin: hyperpoint = [0, 0, 0, 1];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  /**
   * mappt() — 1:1 port of C++ level::mappt (level.cpp:484-497).
   * Includes the nrlPolar transform, matching LevelInstance.mappt.
   */
  private mappt(x: number, y: number, s: number, level: LevelData): hyperpoint {
    const tY = level.mapTiles.length;
    const tX = level.mapTiles[0].length;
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
  }

  loadLevel(level: LevelData): void {
    this.levelData = level;
    this.dispose();

    // C++ new_levellines_for defaults to Hypc (map origin [0,0,0,1]) and is
    // only overridden in planning mode (planning.cpp:124,345). main.ts can
    // override with the live position via setLevelsOrigin().
    this.levelsOrigin = [0, 0, 0, 1];

    const { mapTiles } = level;
    const tY = mapTiles.length;
    const tX = mapTiles[0].length;
    const ttX = nextP2(tX);
    const ttY = nextP2(tY);

    // ─── 1. Generate texture from map tiles + submaps ────────────
    const texCanvas = this.generateTexture(level, tX, tY, ttX, ttY);
    const texture = new THREE.CanvasTexture(texCanvas);
    // Upstream texture rows are top-down in map order: do not flip.
    texture.flipY = false;
    // CanvasTexture defaults to NoColorSpace (linear); the map colors are sRGB.
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    this.texture = texture;

    // ─── 2. Build mesh ───────────────────────────────────────────
    this.buildMesh(level, tX, tY, ttX, ttY);
  }
  /**
   * Build the terrain mesh — C++ init_shapes(). Plain mode is the s==0
   * grid; stepped mode delegates to the s==2 blocky mesh.
   */
  private buildMesh(level: LevelData, tX: number, tY: number, ttX: number, ttY: number): void {
    if (this.displayMode === 'stepped') {
      this.buildSteppedMesh(level, tX, tY, ttX, ttY);
      return;
    }

    const { mapTiles } = level;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vertexOffset = 0;

    const vertsPerRow = MESH_PREC + 1;

    for (let r = 0; r < tY; r++) {
      for (let c = 0; c < tX; c++) {
        const ch = mapTiles[r][c];
        if (ch === '!' || ch === ' ') continue;

        const x0 = c;
        const y0 = r;
        const x1 = c + 1;
        const y1 = r + 1;

        // Generate vertex grid (MESH_PREC+1 per side)
        for (let j = 0; j <= MESH_PREC; j++) {
          for (let i = 0; i <= MESH_PREC; i++) {
            const tx = x0 + (x1 - x0) * (i / MESH_PREC);
            const ty = y0 + (y1 - y0) * (j / MESH_PREC);

            // Convert tile coords to world coords (matching mappt, incl. polar)
            const hp = this.mappt(tx, ty, 1, level);
            positions.push(hp[0], hp[1], hp[2]);

            // UV: map to generated texture (matching C++ UV calc)
            const u = (c * MESH_PREC + i) / (ttX * MESH_PREC);
            const v = (r * MESH_PREC + j) / (ttY * MESH_PREC);
            uvs.push(u, v);
          }
        }

        // Triangle indices
        for (let j = 0; j < MESH_PREC; j++) {
          for (let i = 0; i < MESH_PREC; i++) {
            const a = vertexOffset + j * vertsPerRow + i;
            const b = vertexOffset + j * vertsPerRow + i + 1;
            const c2 = vertexOffset + (j + 1) * vertsPerRow + i;
            const d = vertexOffset + (j + 1) * vertsPerRow + i + 1;
            indices.push(a, c2, b, b, c2, d);
          }
        }

        vertexOffset += vertsPerRow * vertsPerRow;
      }
    }

    if (positions.length === 0) return;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    // TSL: sample terrain texture at uv coords
    mat.colorNode = textureTSL(this.texture!, uv());
    // TSL: apply Nil geodesic vertex transform (replaces standard MVP)
    mat.vertexNode = makeNilVertexNode();

    this.mesh = new THREE.Mesh(geo, mat);
    this.scene.add(this.mesh);
  }

  /**
   * Stepped/blocky mesh — 1:1 port of C++ init_shapes() s==2 branch
   * (level.cpp:148-206): prec=64, cdiv=4, quarter-cell filter (qx+qy<=1),
   * block-center nil push, delta clamp, and adjusted stepped UVs.
   * Non-indexed (6 verts per cell, matching the C++ GL_TRIANGLES order).
   */
  private buildSteppedMesh(level: LevelData, tX: number, tY: number, ttX: number, ttY: number): void {
    const { mapTiles } = level;
    const prec = MESH_PREC * 4; // C++: if(s==2) prec *= 4  → 64
    const cdiv = prec / STEPS_PER_BLOCK; // 4

    const positions: number[] = [];
    const uvs: number[] = [];

    const push = (x: number, y: number, qx: number, qy: number): void => {
      // UV — C++ uniltinf_stepped (level.cpp:154-167)
      let axv = x;
      let ayv = y;
      let qxv = qx;
      let qyv = qy;
      if (qxv) {
        if (x % cdiv === cdiv / 2 + 1) qxv = 0;
      } else {
        axv -= x % cdiv;
        axv += 0.5;
        axv += (x % cdiv) * (cdiv / 2 - 1) / (cdiv / 2);
      }
      if (qyv) {
        if (y % cdiv === cdiv / 2 + 1) qyv = 0;
      } else {
        ayv -= y % cdiv;
        ayv += 0.5;
        ayv += (y % cdiv) * (cdiv / 2 - 1) / (cdiv / 2);
      }
      uvs.push((axv + qxv) / (ttX * prec), (ayv + qyv) / (ttY * prec));

      // Geometry — C++ s==2 (level.cpp:168-183)
      let gx = x;
      let gy = y;
      if (x % cdiv === cdiv / 2 + 1) gx += cdiv / 2 - 1;
      if (y % cdiv === cdiv / 2 + 1) gy += cdiv / 2 - 1;

      const gx2 = Math.floor(gx / cdiv) * cdiv + (gx % cdiv) * 2;
      const gy2 = Math.floor(gy / cdiv) * cdiv + (gy % cdiv) * 2;
      const axc = Math.floor(gx / cdiv) * cdiv + cdiv / 2;
      const ayc = Math.floor(gy / cdiv) * cdiv + cdiv / 2;

      const gh = this.mappt(gx2, gy2, prec, level);
      const ah = this.mappt(axc, ayc, prec, level);
      const gv: hyperpoint = [gh[0] - ah[0], gh[1] - ah[1], 0, 1];
      sym_to_used(gv);
      const h = mat_mul(rgpushxto0(ah), gv);

      let delta = 0;
      for (let z = 0; z < 4; z++) {
        const zx = Math.floor(gx / cdiv) * cdiv + (z & 1 ? cdiv : 0);
        const zy = Math.floor(gy / cdiv) * cdiv + (z & 2 ? cdiv : 0);
        const zh = this.mappt(zx, zy, prec, level);
        const uv2: hyperpoint = [zh[0] - ah[0], zh[1] - ah[1], 0, 1];
        sym_to_used(uv2);
        const uh = mat_mul(rgpushxto0(ah), uv2);
        delta = Math.max(delta, uh[2] - zh[2]);
      }
      h[2] -= delta;

      positions.push(h[0], h[1], h[2]);
    };

    for (let y = 0; y < tY * prec; y++) {
      for (let x = 0; x < tX * prec; x++) {
        const bmch = mapTiles[Math.floor(y / prec)][Math.floor(x / prec)];
        if (bmch === '!') continue;

        let qx = 0;
        let qy = 0;
        if (x % cdiv === cdiv / 2) qx++;
        if (x % cdiv > cdiv / 2) qx += 2;
        if (y % cdiv === cdiv / 2) qy++;
        if (y % cdiv > cdiv / 2) qy += 2;
        if (qx + qy > 1) continue;

        // 6 verts per cell — matches C++ pt() calls (level.cpp:202-207)
        push(x, y, qx, qy);
        push(x, y + 1, qx, qy);
        push(x + 1, y, qx, qy);
        push(x + 1, y + 1, qx, qy);
        push(x + 1, y, qx, qy);
        push(x, y + 1, qx, qy);
      }
    }

    if (positions.length === 0) return;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();

    const mat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.colorNode = textureTSL(this.texture!, uv());
    mat.vertexNode = makeNilVertexNode();

    this.mesh = new THREE.Mesh(geo, mat);
    this.scene.add(this.mesh);
  }

  /**
   * Generate the terrain texture from map tiles + submaps.
   * Matches level::init_textures() in C++ — plain (which==0) and
   * stepped (which==1) branches, plus the hrand dither applied to both.
   */
  private generateTexture(
    level: LevelData,
    tX: number,
    tY: number,
    ttX: number,
    ttY: number,
  ): HTMLCanvasElement {
    const { mapTiles } = level;
    const texW = ttX * TEXTURE_DENSITY;
    const texH = ttY * TEXTURE_DENSITY;
    const canvas = document.createElement('canvas');
    canvas.width = texW;
    canvas.height = texH;
    const ctx = canvas.getContext('2d')!;
    const imageData = ctx.createImageData(texW, texH);
    const data = imageData.data;

    for (let py = 0; py < texH; py++) {
      for (let px = 0; px < texW; px++) {
        // Get map tile index (px/TEXTURE_DENSITY, py/TEXTURE_DENSITY)
        const tileX = Math.floor(px / TEXTURE_DENSITY);
        const tileY = Math.floor(py / TEXTURE_DENSITY);

        let finalChar = '!';
        if (tileX >= 0 && tileX < tX && tileY >= 0 && tileY < tY) {
          const bmch = mapTiles[tileY][tileX];
          if (bmch !== '!') {
            if (this.displayMode === 'stepped') {
              // C++ stepped branch (init_textures, which==1, level.cpp:67-93):
              // sample the 4 step corners of the 4x4 texel block, keep the
              // highest-surface corner's submap char, darken block edges.
              const mx = px % STEPDIV;
              const my = py % STEPDIV;
              const mx0 = mx < STEPDIV / 2 ? 2 * mx : STEPDIV - 2;
              const mx1 = mx < STEPDIV / 2 ? 2 * mx : STEPDIV;
              const my0 = my < STEPDIV / 2 ? 2 * my : STEPDIV - 2;
              const my1 = my < STEPDIV / 2 ? 2 * my : STEPDIV;
              const ax = Math.floor(px / STEPDIV) * STEPDIV;
              const ay = Math.floor(py / STEPDIV) * STEPDIV;

              let maxh = -Infinity;
              let c = '!';
              for (let i = 0; i < 4; i++) {
                const cx = ax + (mx0 !== mx1 ? (i & 1 ? 3 : 1) * (STEPDIV / 2) : mx0);
                const cy = ay + (my0 !== my1 ? (i & 2 ? 3 : 1) * (STEPDIV / 2) : my0);
                const h = this.mappt(cx, cy, TEXTURE_DENSITY, level);
                if (h[2] > maxh) {
                  // getpix(((i&1?mx1:mx0)+ax)/subpixels, ...) — replicate the
                  // C++ lambda: submap coords re-derive the tile index, so the
                  // 62/63-px edge spills into the next tile (or '!' at map border)
                  const sx = Math.floor(((i & 1 ? mx1 : mx0) + ax) / SUBPIXELS);
                  const sy = Math.floor(((i & 2 ? my1 : my0) + ay) / SUBPIXELS);
                  const px2 = Math.floor(sx / pixel_per_block);
                  const py2 = Math.floor(sy / pixel_per_block);
                  c = '!';
                  if (px2 >= 0 && py2 >= 0 && px2 < tX && py2 < tY) {
                    const bm2 = mapTiles[py2][px2];
                    if (bm2 !== '!') {
                      const sub2 = submaps[bm2];
                      c = sub2 ? sub2[sy % pixel_per_block][sx % pixel_per_block] : bm2;
                    }
                  }
                  if (c !== '!') maxh = h[2];
                }
              }

              let col = bcols[c] ?? 0xFF000000;
              if (mx0 !== mx1) col = gradient(col, 0xFF000000, 0, 0.1, 1);
              if (my0 !== my1) col = gradient(col, 0xFF000000, 0, 0.2, 1);

              // C++ dithers the stepped texture too (levels == false)
              col = (col ^ (Math.floor(Math.random() * 0x1000000) & 0xF0F0F)) >>> 0;

              const idx = (py * texW + px) * 4;
              data[idx + 0] = (col >>> 16) & 0xFF; // R
              data[idx + 1] = (col >>> 8) & 0xFF;  // G
              data[idx + 2] = col & 0xFF;          // B
              data[idx + 3] = (col >>> 24) & 0xFF; // A
              continue;
            }

            const subEntry = submaps[bmch];
            if (subEntry) {
              // Submap pixel (within the tile's TEXTURE_DENSITY x TEXTURE_DENSITY block)
              // submap is pixel_per_block x pixel_per_block, and we're at TEXTURE_DENSITY
              // per tile, so subpixel = (px % TEXTURE_DENSITY) * pixel_per_block / TEXTURE_DENSITY
              const subX = Math.floor(((px % TEXTURE_DENSITY) / TEXTURE_DENSITY) * pixel_per_block);
              const subY = Math.floor(((py % TEXTURE_DENSITY) / TEXTURE_DENSITY) * pixel_per_block);
              finalChar = subEntry[Math.min(subY, pixel_per_block - 1)][Math.min(subX, pixel_per_block - 1)];
            } else {
              finalChar = bmch;
            }
          }
        }

        const col0 = bcols[finalChar] ?? 0xFF000000;

        // C++ levels branch (init_textures, which==2, level.cpp:52-63):
        // transform the texel to Heisenberg coords about the player position
        // (T = gpushxto0(new_levellines_for)), then tint toward red/blue by
        // the fractional part of the height. NO dither for levels.
        if (this.displayMode === 'levels' && this.levelsOrigin[3]) {
          const T = gpushxto0(this.levelsOrigin);
          const hp = mat_mul(T, this.mappt(px, py, TEXTURE_DENSITY, level));
          const z = hp[2] - rotPlane(hp);
          let col = col0;
          if (z > 0) col = gradient(col, 0xFFFF0000, 0, z - Math.floor(z), 4);
          if (z < 0) col = gradient(col, 0xFF0000FF, 0, -z - Math.floor(-z), 4);
          const idx = (py * texW + px) * 4;
          data[idx + 0] = (col >>> 16) & 0xFF; // R
          data[idx + 1] = (col >>> 8) & 0xFF;  // G
          data[idx + 2] = col & 0xFF;          // B
          data[idx + 3] = (col >>> 24) & 0xFF; // A
          continue;
        }

        // C++ dithers the plain texture too (hrand(0x1000000) & 0xF0F0F)
        const col = (col0 ^ (Math.floor(Math.random() * 0x1000000) & 0xF0F0F)) >>> 0;
        const idx = (py * texW + px) * 4;
        data[idx + 0] = (col >>> 16) & 0xFF; // R
        data[idx + 1] = (col >>> 8) & 0xFF;  // G
        data[idx + 2] = col & 0xFF;          // B
        data[idx + 3] = (col >>> 24) & 0xFF; // A
      }
    }

    ctx.putImageData(imageData, 0, 0);
    return canvas;
  }

  /**
   * Set display mode (C++ init_textures() `which` selector + mesh flavor).
   * 'plain' (s==0 grid), 'stepped' (s==2 blocky mesh + stepped texture),
   * 'levels' (s==0 grid mesh + height-gradient texture).
   */
  setDisplayMode(mode: 'plain' | 'stepped' | 'levels'): void {
    if (this.displayMode === mode) return;
    this.displayMode = mode;
    if (this.levelData) this.loadLevel(this.levelData);
  }

  /** Current display mode ('plain' | 'stepped' | 'levels'). */
  getMode(): 'plain' | 'stepped' | 'levels' {
    return this.displayMode;
  }

  /** Toggle stepped/blocky display mode (C++ s==2 mesh + stepped texture) */
  setSteppedDisplay(stepped: boolean): void {
    this.setDisplayMode(stepped ? 'stepped' : 'plain');
  }

  /**
   * Thread the live player position into the levels texture height gradient
   * (C++ new_levellines_for, updated in level::frame).
   */
  setLevelsOrigin(origin: hyperpoint): void {
    this.levelsOrigin = origin;
    if (this.levelData) this.loadLevel(this.levelData);
  }

  dispose(): void {
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
      if (Array.isArray(this.mesh.material)) {
        this.mesh.material.forEach((m: THREE.Material) => m.dispose());
      } else {
        (this.mesh.material as THREE.Material).dispose();
      }
      this.mesh = null;
    }
    if (this.texture) {
      this.texture.dispose();
      this.texture = null;
    }
  }
}
