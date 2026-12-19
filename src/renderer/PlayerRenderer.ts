/**
 * PlayerRenderer — 3D unicycle model matching draw_unilcycle() in timestamp.cpp 1-to-1.
 *
 * Unicycle geometry definition:
 *   - X axis = Forward direction
 *   - Y axis = Lateral (Left/Right) direction
 *   - Z axis = Upward direction
 *
 * Two parallel wheels separated along Y-axis at Y = -HUB_LEN and Y = +HUB_LEN.
 * Wheels spin around Y axis in the X-Z plane as unicycle rolls forward (+X).
 */

import * as THREE from 'three/webgpu';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { color } from 'three/tsl';
import type { PlayerState } from '../game/types';
import { makeNilVertexNode } from './geodesic-projection';

/** Wheel radius — scaled slightly for visibility */
const WHEEL_RADIUS = 0.08;

/** Hub length — distance from center to each wheel along Y-axis */
const HUB_LEN = WHEEL_RADIUS / 2;

/** Spoke count per wheel */
const SPOKE_COUNT = 12;

export class PlayerRenderer {
  private scene: THREE.Scene;
  private group: THREE.Group | null = null;
  private pitchGroup: THREE.Group | null = null;
  private wheelGroup1: THREE.Group | null = null;
  private wheelGroup2: THREE.Group | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  /** Hide/show the unicycle mesh (hidden while first-person mode is active). */
  setVisible(visible: boolean): void {
    if (this.group) this.group.visible = visible;
  }

  create(wheel1Color = 0xFFFF40FF, wheel2Color = 0xFF4040FF, seatColor = 0x303030FF, seatpostColor = 0x303030FF): void {
    const group = new THREE.Group();
    const pitchGroup = new THREE.Group();
    group.add(pitchGroup);

    // Materials (unlit, flat color, with Nil geodesic vertex warp)
    // Upstream colors are 0xRRGGBBAA (color_t): drop the alpha byte, do not
    // mask the low 24 bits (that turned yellow into pink and red into blue).
    const mkMat = (hex: number) => {
      const m = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      m.colorNode = color((hex >>> 8) & 0xFFFFFF);
      m.vertexNode = makeNilVertexNode();
      return m;
    };
    const wheelMat1 = mkMat(wheel1Color);
    const wheelMat2 = mkMat(wheel2Color);
    const seatMat   = mkMat(seatColor);
    const postMat   = mkMat(seatpostColor);

    // ─── Wheel 1 (Y = -HUB_LEN) ──────────────────────────────────────────
    const wheelGroup1 = new THREE.Group();
    wheelGroup1.position.y = -HUB_LEN;

    // Torus in X-Z plane (rotate X by 90 deg so normal is Y)
    const wheelGeo = new THREE.TorusGeometry(WHEEL_RADIUS, 0.008, 8, 48);
    const wheelMesh1 = new THREE.Mesh(wheelGeo, wheelMat1);
    wheelMesh1.rotation.x = Math.PI / 2;
    wheelGroup1.add(wheelMesh1);

    // Spokes for Wheel 1 (in X-Z plane)
    for (let i = 0; i < SPOKE_COUNT; i++) {
      const angle = (i / SPOKE_COUNT) * Math.PI * 2;
      const spokeGeo = new THREE.CylinderGeometry(0.002, 0.002, WHEEL_RADIUS * 0.9, 4);
      const spoke = new THREE.Mesh(spokeGeo, wheelMat2);
      spoke.position.set(
        Math.sin(angle) * WHEEL_RADIUS * 0.45,
        0,
        Math.cos(angle) * WHEEL_RADIUS * 0.45,
      );
      spoke.rotation.y = angle;
      wheelGroup1.add(spoke);
    }

    // Hub
    const hubGeo = new THREE.SphereGeometry(0.012, 8, 6);
    const hub1 = new THREE.Mesh(hubGeo, wheelMat1);
    wheelGroup1.add(hub1);

    pitchGroup.add(wheelGroup1);
    this.wheelGroup1 = wheelGroup1;

    // ─── Wheel 2 (Y = +HUB_LEN) ──────────────────────────────────────────
    const wheelGroup2 = new THREE.Group();
    wheelGroup2.position.y = HUB_LEN;

    const wheelMesh2 = new THREE.Mesh(wheelGeo.clone(), wheelMat2);
    wheelMesh2.rotation.x = Math.PI / 2;
    wheelGroup2.add(wheelMesh2);

    for (let i = 0; i < SPOKE_COUNT; i++) {
      const angle = (i / SPOKE_COUNT) * Math.PI * 2;
      const spokeGeo = new THREE.CylinderGeometry(0.002, 0.002, WHEEL_RADIUS * 0.9, 4);
      const spoke = new THREE.Mesh(spokeGeo, wheelMat1);
      spoke.position.set(
        Math.sin(angle) * WHEEL_RADIUS * 0.45,
        0,
        Math.cos(angle) * WHEEL_RADIUS * 0.45,
      );
      spoke.rotation.y = angle;
      wheelGroup2.add(spoke);
    }

    const hub2 = new THREE.Mesh(hubGeo, wheelMat2);
    wheelGroup2.add(hub2);

    pitchGroup.add(wheelGroup2);
    this.wheelGroup2 = wheelGroup2;

    // ─── Seat (Triangle pointing +X at Z = WHEEL_RADIUS + HUB_LEN) ──────
    const seatGroup = new THREE.Group();

    // Triangle shape pointing forward along +X
    const seatShape = new THREE.Shape();
    seatShape.moveTo(HUB_LEN * 1.5, 0); // Front point (+X)
    seatShape.lineTo(-HUB_LEN, -HUB_LEN); // Back-left
    seatShape.lineTo(-HUB_LEN, HUB_LEN);  // Back-right
    seatShape.closePath();

    const seatGeo = new THREE.ShapeGeometry(seatShape);
    const seatMesh = new THREE.Mesh(seatGeo, seatMat);
    // Shape is in X-Y plane, height at Z = WHEEL_RADIUS + HUB_LEN
    seatMesh.position.set(0, 0, WHEEL_RADIUS + HUB_LEN);
    seatGroup.add(seatMesh);

    // ─── Seatposts ──────────────────────────────────────────────────────
    for (const yOff of [-HUB_LEN, HUB_LEN]) {
      // Main vertical post
      const postGeo = new THREE.CylinderGeometry(0.004, 0.004, WHEEL_RADIUS + HUB_LEN, 6);
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(0, yOff, (WHEEL_RADIUS + HUB_LEN) / 2);
      post.rotation.x = Math.PI / 2;
      seatGroup.add(post);
    }

    pitchGroup.add(seatGroup);

    this.pitchGroup = pitchGroup;
    this.group = group;
    this.scene.add(group);
  }

  update(state: PlayerState): void {
    if (!this.group || !this.pitchGroup) return;

    // Position in world space. Upstream puts the hub one wheel radius above
    // the surface along the normal (base = Ta * Tb * (0, 0, whrad)), so the
    // tire's bottom rim kisses the track instead of sinking through it.
    this.group.position.set(
      state.position[0],
      state.position[1],
      state.position[2] + WHEEL_RADIUS,
    );

    // Heading rotation (yaw around Z axis)
    this.group.rotation.set(0, 0, state.headingAngle);

    // Slope pitch tilt (around Y axis in local frame)
    this.pitchGroup.rotation.set(0, -state.slope, 0);

    // Wheel rotation (rolling forward in X-Z plane around local Y axis)
    if (this.wheelGroup1 && this.wheelGroup2) {
      const rot = state.circpos;
      this.wheelGroup1.rotation.y = -rot;
      this.wheelGroup2.rotation.y = -rot;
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
      this.pitchGroup = null;
      this.wheelGroup1 = null;
      this.wheelGroup2 = null;
    }
  }
}
