/**
 * InputManager — keyboard input for Nil Rider.
 *
 * Extended to handle camera, fine control, pause, and reverse time inputs.
 */

import type { InputState } from './types';

export class InputManager {
  private keys: Set<string> = new Set();
  private anyKey = false;
  private prevAnyKey = false;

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

  private keyMap: Record<string, string> = {
    'ArrowUp': 'up',
    'ArrowDown': 'down',
    'ArrowLeft': 'left',
    'ArrowRight': 'right',
    'w': 'up',
    's': 'down',
    'a': 'left',
    'd': 'right',
    'PageUp': 'cameraUp',
    'PageDown': 'cameraDown',
    'Control': 'fineControl',
    'p': 'pause',
    'b': 'reverseTime',
    'Escape': 'menu',
    'Enter': 'select',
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
    // Build state from held keys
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
    this.state.restart = this.keys.has('r') || this.keys.has('R');
    this.state.menu = this.keys.has('Escape');
    this.state.select = this.keys.has('Enter');
    this.state.jump = this.keys.has(' ');

    // anyKey is true for one frame
    this.state.anyKey = this.anyKey && !this.prevAnyKey;
    this.prevAnyKey = this.anyKey;
    this.anyKey = false;

    return { ...this.state };
  }
}
