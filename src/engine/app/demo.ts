/**
 * DemoApp — base class for demo chambers (recursive house, city, staircase,
 * highdim house, penrose). Gives every demo the same lifecycle, input,
 * renderer, resize and dispose contract. Nilrider remains on its own boot
 * path (src/main.ts) until Phase F unification.
 *
 * Loop discipline carried over from main.ts:188-247:
 *   - dt clamped to 0.05
 *   - RAF self-scheduling
 *   - scene/camera/renderer owned here; demos only build content + frame()
 */

import * as THREE from 'three/webgpu';

export interface DemoInfo {
  id: string;
  title: string;
  narrative: string;
  controls: string;
}

export abstract class DemoApp {
  readonly info: DemoInfo;

  readonly renderer: THREE.WebGPURenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly container: HTMLElement;

  protected input = {
    up: false, down: false, left: false, right: false,
    fine: false, jump: false, look: false,
  };

  private raf = 0;
  private lastTime = 0;
  private disposed = false;

  constructor(info: DemoInfo, container: HTMLElement) {
    this.info = info;
    this.container = container;
    this.renderer = new THREE.WebGPURenderer({ antialias: true });
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.01, 1000);
  }

  /** Build the scene. Called once after renderer init. */
  protected abstract init(): void | Promise<void>;

  /** Per-frame simulate + draw. */
  protected abstract frame(dt: number): void;

  protected onKey?(_e: KeyboardEvent): void;
  protected onPointerMove?(dx: number, dy: number, pressed: boolean): void;

  async start(): Promise<void> {
    await this.renderer.init();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.resize();
    this.container.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x101018);

    const keydown = (e: KeyboardEvent): void => {
      switch (e.code) {
        case 'KeyW': case 'ArrowUp': this.input.up = true; break;
        case 'KeyS': case 'ArrowDown': this.input.down = true; break;
        case 'KeyA': case 'ArrowLeft': this.input.left = true; break;
        case 'KeyD': case 'ArrowRight': this.input.right = true; break;
        case 'ShiftLeft': case 'ShiftRight': this.input.fine = true; break;
        case 'Space': this.input.jump = true; break;
        default: this.onKey?.(e); return;
      }
      e.preventDefault();
    };
    const keyup = (e: KeyboardEvent): void => {
      switch (e.code) {
        case 'KeyW': case 'ArrowUp': this.input.up = false; break;
        case 'KeyS': case 'ArrowDown': this.input.down = false; break;
        case 'KeyA': case 'ArrowLeft': this.input.left = false; break;
        case 'KeyD': case 'ArrowRight': this.input.right = false; break;
        case 'ShiftLeft': case 'ShiftRight': this.input.fine = false; break;
        case 'Space': this.input.jump = false; break;
      }
    };
    const pointer = (e: PointerEvent): void => {
      this.onPointerMove?.(e.movementX, e.movementY, e.buttons !== 0);
    };
    const resize = (): void => this.resize();
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    window.addEventListener('pointermove', pointer);
    window.addEventListener('resize', resize);

    await this.init();

    this.lastTime = performance.now();
    const tick = (): void => {
      if (this.disposed) return;
      const now = performance.now();
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;
      this.frame(dt);
      this.renderer.render(this.scene, this.camera);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    });
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}