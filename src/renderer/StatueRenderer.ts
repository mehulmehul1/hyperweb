/**
 * StatueRenderer — 3D statue & decor geometry renderer matching level.cpp in Nil Rider.
 *
 * Renders:
 *   - Ball statues ('o' tiles)
 *   - Geostatues ('x' tiles)
 *   - Field grass / structures ('f' tiles)
 *   - Castle walls and towers ('r' tiles)
 *
 * Uses MeshBasicNodeMaterial with TSL geodesic vertex node so all 3D decor objects
 * are correctly warped through Nil geometry's non-Euclidean perspective space.
 */

import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { color } from 'three/tsl';
import type { LevelData } from '../data/levels';
import type { hyperpoint } from '../math/hyperpoint';
import { makeNilVertexNode } from './geodesic-projection';

export class StatueRenderer {
  private scene: THREE.Scene;
  private group: THREE.Group | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  loadLevel(level: LevelData): void {
    this.dispose();

    const { mapTiles, minx, maxx, miny, maxy, surface } = level;
    if (!mapTiles || mapTiles.length === 0) return;

    const rows = mapTiles.length;
    const cols = mapTiles[0].length;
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
    const castleMat = mkMat(0xC02020);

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

        // 4. Castle Walls ('r')
        else if (ch === 'r') {
          const castleGeo = new THREE.BoxGeometry(0.8, 0.8, 0.8);
          const castleMesh = new THREE.Mesh(castleGeo, castleMat);
          castleMesh.position.set(wx, wy, wz + 0.4);
          group.add(castleMesh);
        }
      }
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
  }
}
