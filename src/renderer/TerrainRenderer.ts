import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { texture as textureTSL, uv } from 'three/tsl';
import type { LevelData } from '../data/levels';
import { nrlPolar } from '../data/levels';
import type { LevelInstance } from '../game/LevelInstance';
import { bcols, submaps, pixel_per_block } from '../data/colors';
import type { hyperpoint } from '../math/hyperpoint';
import { lerp, mat_mul, rgpushxto0, gpushxto0, gradient } from '../math/operations';
import { sym_to_used } from '../math/nil-geometry';
import { rotPlane } from '../data/surfaces';
import { makeNilVertexNode } from './geodesic-projection';

const TEXTURE_DENSITY = 64;
const MESH_PREC = 16;
const STEPS_PER_BLOCK = 16;
const SUBPIXELS = TEXTURE_DENSITY / pixel_per_block;
const STEPDIV = TEXTURE_DENSITY / STEPS_PER_BLOCK;

function nextP2(v: number): number {
  let p = 1;
  while (p < v) p <<= 1;
  return p;
}

function isLevelInstance(x: LevelInstance | LevelData): x is LevelInstance {
  return 'data' in x && 'sublevels' in x;
}

export class TerrainRenderer {
  private scene: THREE.Scene;
  private group: THREE.Group | null = null;
  private textures: THREE.CanvasTexture[] = [];
  private currentTarget: LevelInstance | LevelData | null = null;
  private displayMode: 'plain' | 'stepped' | 'levels' = 'plain';
  private levelsOrigin: hyperpoint = [0, 0, 0, 0];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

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

  loadLevel(levelOrInst: LevelInstance | LevelData, resetLevelsOrigin = true): void {
    this.currentTarget = levelOrInst;
    if (resetLevelsOrigin) {
      this.levelsOrigin = [0, 0, 0, 0];
    }
    this.rebuild();
  }

  private rebuild(): void {
    this.dispose();
    if (!this.currentTarget) return;

    const layers: LevelData[] = isLevelInstance(this.currentTarget)
      ? this.currentTarget.genLayerList().map((l) => l.data)
      : [this.currentTarget];

    const group = new THREE.Group();

    for (const layer of layers) {
      const { mapTiles } = layer;
      if (!mapTiles || mapTiles.length === 0) continue;
      const tY = mapTiles.length;
      const tX = mapTiles[0].length;
      const ttX = nextP2(tX);
      const ttY = nextP2(tY);

      const texCanvas = this.generateTexture(layer, tX, tY, ttX, ttY);
      const texture = new THREE.CanvasTexture(texCanvas);
      texture.flipY = false;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestFilter;
      this.textures.push(texture);

      const mesh =
        this.displayMode === 'stepped'
          ? this.buildSteppedMesh(layer, tX, tY, ttX, ttY, texture)
          : this.buildPlainMesh(layer, tX, tY, ttX, ttY, texture);

      if (mesh) group.add(mesh);
    }

    this.group = group;
    this.scene.add(group);
  }

  private buildPlainMesh(
    level: LevelData,
    tX: number,
    tY: number,
    ttX: number,
    ttY: number,
    texture: THREE.CanvasTexture,
  ): THREE.Mesh | null {
    const { mapTiles } = level;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vertexOffset = 0;

    const vertsPerRow = MESH_PREC + 1;

    for (let r = 0; r < tY; r++) {
      for (let c = 0; c < tX; c++) {
        if (mapTiles[r][c] === '!') continue;

        for (let j = 0; j <= MESH_PREC; j++) {
          for (let i = 0; i <= MESH_PREC; i++) {
            const tx = c + i / MESH_PREC;
            const ty = r + j / MESH_PREC;
            const hp = this.mappt(tx, ty, 1, level);
            positions.push(hp[0], hp[1], hp[2]);

            const u = (c * MESH_PREC + i) / (ttX * MESH_PREC);
            const v = (r * MESH_PREC + j) / (ttY * MESH_PREC);
            uvs.push(u, v);
          }
        }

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

    if (positions.length === 0) return null;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const mat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.colorNode = textureTSL(texture, uv());
    mat.vertexNode = makeNilVertexNode();

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildSteppedMesh(
    level: LevelData,
    tX: number,
    tY: number,
    ttX: number,
    ttY: number,
    texture: THREE.CanvasTexture,
  ): THREE.Mesh | null {
    const { mapTiles } = level;
    const prec = MESH_PREC * 4;
    const cdiv = prec / STEPS_PER_BLOCK;

    const positions: number[] = [];
    const uvs: number[] = [];

    const push = (x: number, y: number, qx: number, qy: number): void => {
      let axv = x;
      let ayv = y;
      let qxv = qx;
      let qyv = qy;
      if (qxv) {
        if (x % cdiv === cdiv / 2 + 1) qxv = 0;
      } else {
        axv -= x % cdiv;
        axv += 0.5;
        axv += ((x % cdiv) * (cdiv / 2 - 1)) / (cdiv / 2);
      }
      if (qyv) {
        if (y % cdiv === cdiv / 2 + 1) qyv = 0;
      } else {
        ayv -= y % cdiv;
        ayv += 0.5;
        ayv += ((y % cdiv) * (cdiv / 2 - 1)) / (cdiv / 2);
      }
      uvs.push((axv + qxv) / (ttX * prec), (ayv + qyv) / (ttY * prec));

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

        push(x, y, qx, qy);
        push(x, y + 1, qx, qy);
        push(x + 1, y, qx, qy);
        push(x + 1, y + 1, qx, qy);
        push(x + 1, y, qx, qy);
        push(x, y + 1, qx, qy);
      }
    }

    if (positions.length === 0) return null;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));

    const mat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.colorNode = textureTSL(texture, uv());
    mat.vertexNode = makeNilVertexNode();

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    return mesh;
  }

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

    let rng = 0x51a7c3d1;
    const nextNoise = (): number => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng & 0x0f0f0f;
    };

    const getpix = (sx: number, sy: number): string => {
      const px2 = Math.floor(sx / pixel_per_block);
      const py2 = Math.floor(sy / pixel_per_block);
      if (px2 < 0 || py2 < 0 || px2 >= tX || py2 >= tY) return '!';
      const bmch = mapTiles[py2][px2];
      if (bmch === '!') return '!';
      const sub = submaps[bmch];
      if (!sub) return bmch;
      return sub[sy % pixel_per_block][sx % pixel_per_block] ?? ' ';
    };

    const Tlevels = this.levelsOrigin[3] ? gpushxto0(this.levelsOrigin) : null;

    for (let py = 0; py < texH; py++) {
      for (let px = 0; px < texW; px++) {
        let col: number;

        if (this.displayMode === 'stepped') {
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
              c = getpix(
                Math.floor(((i & 1 ? mx1 : mx0) + ax) / SUBPIXELS),
                Math.floor(((i & 2 ? my1 : my0) + ay) / SUBPIXELS),
              );
              if (c !== '!') maxh = h[2];
            }
          }
          col = bcols[c] ?? 0xff000000;
          if (mx0 !== mx1) col = gradient(col, 0xff000000, 0, 0.1, 1);
          if (my0 !== my1) col = gradient(col, 0xff000000, 0, 0.2, 1);
          col = ((col | 0xff000000) ^ nextNoise()) >>> 0;
        } else {
          const c = getpix(Math.floor(px / SUBPIXELS), Math.floor(py / SUBPIXELS));
          col = bcols[c] ?? 0xff000000;
          if (this.displayMode === 'levels' && Tlevels) {
            const hp = mat_mul(Tlevels, this.mappt(px, py, TEXTURE_DENSITY, level));
            const z = hp[2] - rotPlane(hp);
            if (z > 0) col = gradient(col, 0xffff0000, 0, z - Math.floor(z), 4);
            if (z < 0) col = gradient(col, 0xff0000ff, 0, -z - Math.floor(-z), 4);
            col = (col | 0xff000000) >>> 0;
          } else {
            col = ((col | 0xff000000) ^ nextNoise()) >>> 0;
          }
        }

        const idx = (py * texW + px) * 4;
        data[idx + 0] = (col >>> 16) & 0xff;
        data[idx + 1] = (col >>> 8) & 0xff;
        data[idx + 2] = col & 0xff;
        data[idx + 3] = (col >>> 24) & 0xff;
      }
    }

    ctx.putImageData(imageData, 0, 0);
    return canvas;
  }

  setDisplayMode(mode: 'plain' | 'stepped' | 'levels'): void {
    if (this.displayMode === mode) return;
    this.displayMode = mode;
    if (this.currentTarget) this.rebuild();
  }

  getMode(): 'plain' | 'stepped' | 'levels' {
    return this.displayMode;
  }

  setSteppedDisplay(stepped: boolean): void {
    this.setDisplayMode(stepped ? 'stepped' : 'plain');
  }

  setLevelsOrigin(origin: hyperpoint): void {
    this.levelsOrigin = [...origin] as hyperpoint;
    if (this.currentTarget && this.displayMode === 'levels') {
      this.rebuild();
    }
  }

  dispose(): void {
    if (this.group) {
      this.scene.remove(this.group);
      this.group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) {
            child.material.forEach((m: THREE.Material) => m.dispose());
          } else {
            (child.material as THREE.Material).dispose();
          }
        }
      });
      this.group = null;
    }
    for (const t of this.textures) t.dispose();
    this.textures = [];
  }
}
