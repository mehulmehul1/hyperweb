/**
 * Recursive House demo — port of hyperrogue/rogueviz/recursive-house.cpp.
 *
 * 1:1 port notes:
 *   - HOUSE_CUBES is the literal cube table (recursive-house.cpp:13-61).
 *   - Copies at 21 levels, scale 4^lv around the origin
 *     (recursive-house.cpp:16-38).
 *   - Zoom animation (recursive-house.cpp:72-95): t = frac(ticks/period),
 *     camera path at=(1,0.5,0.3)·S(t), S(t)=exp(-t·log4), sight range 200·S.
 *
 * Deviations (documented in DEMOS_PORT_PLAN.md Phase B):
 *   - C++ scales the camera path + sight range with a static world; we keep
 *     the geometry static too and move the camera along the same path, with
 *     fog far = 200·S(t) and near/far planes scaled by S(t) — equivalent.
 *   - No stereo/IPD.
 */

import * as THREE from 'three/webgpu';
import { DemoApp } from '../../engine/app/demo';
import { HOUSE_CUBES, HOUSE_LEVELS, houseScale, argbToRgb } from './house-def';

const PERIOD = 60; // seconds per zoom cycle

export class RecursiveHouseDemo extends DemoApp {
  private group!: THREE.Group;
  private mesh!: THREE.InstancedMesh;
  private t = 0;
  private speed = 0.0005;
  private fogFar = 200;

  constructor(container: HTMLElement) {
    super({
      id: 'recursive-house',
      title: 'Recursive House',
      narrative:
        'A house that contains itself. Fly toward the doorway and the house ' +
        'repeats at every scale — one room that is the world, and the world that is the room.',
      controls: 'Drag to scrub the zoom. Auto-plays. Esc to leave.',
    }, container);
  }

  protected init(): void {
    // ─── One unit-cube geometry shared by all 21×158 instances ─────
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true });

    const levels = 2 * HOUSE_LEVELS + 1; // 21
    const total = levels * HOUSE_CUBES.length;
    this.mesh = new THREE.InstancedMesh(geo, mat, total);

    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const color = new THREE.Color();

    let idx = 0;
    for (let lv = -HOUSE_LEVELS; lv <= HOUSE_LEVELS; lv++) {
      const levelScale = houseScale(lv);
      for (const c of HOUSE_CUBES) {
        // vertex = levelScale · s · (unit cube centered at origin) + levelScale·(x-3.5, y-3.5, z-3.5)
        pos.set(
          levelScale * (c.x - 3.5),
          levelScale * (c.y - 3.5),
          levelScale * (c.z - 3.5),
        );
        scl.set(levelScale * c.s, levelScale * c.s, levelScale * c.s);
        m.compose(pos, quat, scl);
        this.mesh.setMatrixAt(idx, m);

        const [r, g, b] = argbToRgb(c.color);
        color.setRGB(r / 255, g / 255, b / 255);
        this.mesh.setColorAt(idx, color);
        idx++;
      }
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;

    this.group = new THREE.Group();
    this.group.add(this.mesh);
    this.scene.add(this.group);

    // ─── Fog scales with the sight range (C++ sightranges = 200·S) ──
    this.scene.fog = new THREE.Fog(0x101018, 1, this.fogFar);

    // ─── Camera orientation is constant (C++: forward=+x, up=(1,.5,1)) ─
    this.camera.up.set(0.667, 0.333, 0.667);
    this.camera.far = 2000;
    this.camera.updateProjectionMatrix();
  }

  protected frame(dt: number): void {
    // Scrub with drag
    this.t = (this.t + this.speed * dt) % 1;
    if (this.t < 0) this.t += 1;

    const S = Math.exp(-this.t * Math.log(4));

    // Camera path: at = (1, 0.5, 0.3) · S, looking along +x
    this.camera.position.set(S, 0.5 * S, 0.3 * S);
    this.camera.lookAt(S * 8, 0.5 * S, 0.3 * S);

    // Sight range / clip planes / fog far all scale with S
    this.camera.near = S * 0.01;
    this.camera.far = S * 2000;
    this.camera.updateProjectionMatrix();
    if (this.scene.fog) {
      const fog = this.scene.fog as THREE.Fog;
      fog.far = S * 200;
      fog.near = S * 0.5;
    }
  }

  protected override onPointerMove(dx: number, _dy: number, pressed: boolean): void {
    if (pressed) {
      this.speed = 0; // pause autoplay while scrubbing
      this.t = (this.t - dx * 0.002) % 1;
      if (this.t < 0) this.t += 1;
    } else if (this.speed === 0) {
      this.speed = 0.0005;
    }
  }
}