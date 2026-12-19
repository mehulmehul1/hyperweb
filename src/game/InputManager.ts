/**
 * InputManager — keyboard input for Nil Rider aligned with upstream nilrider.cpp:620-626.
 *
 * Upstream defaults:
 *   ArrowLeft / ArrowRight : steer heading angle
 *   PageUp / PageDown      : camera slope (min_gfx_slope)
 *   Control                : fine control (1/5)
 *   p                      : pause
 *   b                      : reverse time (rewind)
 *   r                      : view simulation / replay
 *   v / Escape             : menu
 */

import type { InputState } from './types';

export class InputManager {
  private keys: Set<string> = new Set();
  private anyKey = false;
  private prevAnyKey = false;
  extrasEnabled = false;

  private state: InputState = {
    up: false,
    down: false,
    left: false,
    right: false,
    cameraUp: false,
    cameraDown: false,
    fineControl: false,
    pause: false,
    reverseTime: false,
    restart: false,
    menu: false,
    select: false,
    jump: false,
    anyKey: false,
  };

  attach(element: EventTarget): void {
    element.addEventListener('keydown', (e) => {
      const ke = e as KeyboardEvent;
      this.keys.add(ke.key);
      this.anyKey = true;
    });

    element.addEventListener('keyup', (e) => {
      const ke = e as KeyboardEvent;
      this.keys.delete(ke.key);
    });
  }

  getState(): InputState {
    this.state.up =
      this.keys.has('ArrowUp') || this.keys.has('w') || this.keys.has('W');
    this.state.down =
      this.keys.has('ArrowDown') || this.keys.has('s') || this.keys.has('S');
    this.state.left =
      this.keys.has('ArrowLeft') || this.keys.has('a') || this.keys.has('A');
    this.state.right =
      this.keys.has('ArrowRight') || this.keys.has('d') || this.keys.has('D');
    this.state.cameraUp = this.keys.has('PageUp');
    this.state.cameraDown = this.keys.has('PageDown');
    this.state.fineControl = this.keys.has('Control') || this.keys.has('Shift');
    this.state.pause = this.keys.has('p') || this.keys.has('P');
    this.state.reverseTime = this.keys.has('b') || this.keys.has('B');
    // Upstream binds 'r' to view simulation/replay; keep restart available via explicit menu/API
    this.state.restart = false;
    this.state.menu = this.keys.has('Escape') || this.keys.has('v') || this.keys.has('V');
    this.state.select = this.keys.has('Enter');
    this.state.jump = this.keys.has(' ');

    this.state.anyKey = this.anyKey && !this.prevAnyKey;
    this.prevAnyKey = this.anyKey;
    this.anyKey = false;

    return { ...this.state };
  }
}
