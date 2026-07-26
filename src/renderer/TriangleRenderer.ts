/**
 * TriangleRenderer — glowing collectible triangle pickups on the Nil surface.
 *
 * Uses MeshBasicNodeMaterial (unlit gold) with TSL geodesic vertex node so the
 * triangles are warped through Nil's non-Euclidean projection like everything else.
 */

import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { color } from 'three/tsl';
import type { hyperpoint } from '../math/hyperpoint';
import { makeNilVertexNode } from './geodesic-projection';

interface TriInstance {
  mesh: THREE.Mesh;
  baseZ: number;
  phase: number;
}

export class TriangleRenderer {
  private scene: THREE.Scene;
  private tris: TriInstance[] = [];
  private group: THREE.Group | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  createTriangleMeshes(
    positions: [number, number][],
    surfaceFn: (h: hyperpoint) => number,
  ): void {
    this.dispose();

    const group = new THREE.Group();
    // Larger 3-sided pyramid cone (0.25 radius, 0.4 height)
    const geo = new THREE.ConeGeometry(0.25, 0.4, 3);
    // Unlit gold material with Nil geodesic vertex warp
    const mat = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.colorNode = color(0xFFD700);
    mat.vertexNode = makeNilVertexNode();

    for (let i = 0; i < positions.length; i++) {
      const [px, py] = positions[i];
      const h: hyperpoint = [px, py, 0, 1];
      const pz = surfaceFn(h) + 0.35; // Elevate above surface

      const mesh = new THREE.Mesh(geo.clone(), mat);
      mesh.position.set(px, py, pz);
      mesh.userData.collected = false;
      group.add(mesh);

      this.tris.push({
        mesh,
        baseZ: pz,
        phase: (i / Math.max(1, positions.length)) * Math.PI * 2,
      });
    }

    this.group = group;
    this.scene.add(group);
  }

  update(time: number, collectedMask: number): void {
    if (!this.group) return;

    for (let i = 0; i < this.tris.length; i++) {
      const t = this.tris[i];
      const collected = !!(collectedMask & (1 << i));

      t.mesh.visible = !collected;
      if (!collected) {
        // Spin
        t.mesh.rotation.y += 0.016 * 2;
        t.mesh.rotation.x += 0.016 * 0.5;
        // Bob using total elapsed time
        const bob = Math.sin(time * 3 + t.phase) * 0.05;
        t.mesh.position.z = t.baseZ + bob;
      }
    }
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
    this.tris = [];
  }
}
