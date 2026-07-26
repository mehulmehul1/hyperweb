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
import { bcols, submaps, pixel_per_block } from '../data/colors';
import type { hyperpoint } from '../math/hyperpoint';
import { makeNilVertexNode } from './geodesic-projection';

/** Texture density — matches C++ texture_density = 64 */
const TEXTURE_DENSITY = 64;

/** Mesh subdivisions per map cell — matches C++ prec = 16 */
const MESH_PREC = 16;

/** Next power of two */
function nextP2(v: number): number {
  let p = 1;
  while (p < v) p <<= 1;
  return p;
}

export class TerrainRenderer {
  private scene: THREE.Scene;
  private mesh: THREE.Mesh | null = null;
  private texture: THREE.CanvasTexture | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  loadLevel(level: LevelData): void {
    this.dispose();

    const { mapTiles, minx, maxx, miny, maxy, surface } = level;
    const tY = mapTiles.length;
    const tX = mapTiles[0].length;
    const ttX = nextP2(tX);
    const ttY = nextP2(tY);

    // ─── 1. Generate texture from map tiles + submaps ────────────
    const texCanvas = this.generateTexture(mapTiles, tX, tY, ttX, ttY);
    const texture = new THREE.CanvasTexture(texCanvas);
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    this.texture = texture;

    // ─── 2. Build mesh ───────────────────────────────────────────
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

            // Convert tile coords to world coords (matching mappt)
            const wx = minx + (maxx - minx) * (tx / tX);
            const wy = miny + (maxy - miny) * (ty / tY);

            const hp: hyperpoint = [wx, wy, 0, 1];
            const wz = surface(hp);

            positions.push(wx, wy, wz);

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
   * Generate the terrain texture from map tiles + submaps.
   * Matches level::init_textures() in C++.
   */
  private generateTexture(
    mapTiles: string[],
    tX: number,
    tY: number,
    ttX: number,
    ttY: number,
  ): HTMLCanvasElement {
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

        const col = bcols[finalChar] ?? 0xFF000000;
        const idx = (py * texW + px) * 4;
        data[idx + 0] = (col >>> 24) & 0xFF; // R
        data[idx + 1] = (col >>> 16) & 0xFF; // G
        data[idx + 2] = (col >>> 8) & 0xFF;  // B
        data[idx + 3] = 255;                 // A
      }
    }

    ctx.putImageData(imageData, 0, 0);
    return canvas;
  }

  /** Toggle stepped/blocky display mode */
  setSteppedDisplay(_stepped: boolean): void {
    // MeshBasicNodeMaterial is unlit; stepped mode has no roughness to toggle.
    // Full block geometry stepping can be added as a geometry rebuild if needed.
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
