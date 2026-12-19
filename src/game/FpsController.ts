/**
 * First-person walker mode ("F" toggle).
 *
 * Drives a simple heightfield walker (WASD + mouse look + Space jump) and
 * mirrors its state into the deterministic `Player` so that goal/pickup
 * collection, HUD data and the physics state stay in sync. The unicycle
 * physics (`Player.update`) is bypassed while fpsMode is active; the
 * walker uses its own collision/gravity rules against the same tiles.
 */

import type { InputState } from './types';
import type { LevelData } from '../data/levels';
import type { Player } from './Player';

export const FPS_WALK_SPEED = 0.5;
export const FPS_FINE_MUL = 0.35;
export const FPS_GRAVITY = 2.0;
export const FPS_JUMP_VELOCITY = 1.0;
export const FPS_MOUSE_SENSITIVITY = 0.0025;
export const FPS_PITCH_MAX = Math.PI / 2 - 1e-3;
export const FPS_VOID_RESPAWN_Z = -10;

/** Head-bob amplitude (world units) — subtle vertical bob while walking. */
const FPS_BOB_AMPLITUDE = 0.012;

export class FpsController {
  yaw = 0;
  pitch = 0;
  /** Head-bob offset for the camera — advances with distance while grounded. */
  bob = 0;

  private vy = 0;
  private airborne = false;
  private hvelX = 0;
  private hvelY = 0;
  private prevJump = false;
  private bobPhase = 0;

  /** Sync walker orientation from the unicycle when entering FPS mode. */
  enterFrom(player: Player): void {
    this.yaw = player.headingAngle;
    this.pitch = 0;
    this.vy = 0;
    this.airborne = false;
    this.hvelX = 0;
    this.hvelY = 0;
    this.prevJump = false;
    this.bobPhase = 0;
    this.bob = 0;
  }

  /** Apply mouse look (pointer-lock movement deltas). */
  applyMouse(dx: number, dy: number): void {
    this.yaw -= dx * FPS_MOUSE_SENSITIVITY;
    this.pitch = Math.max(-FPS_PITCH_MAX, Math.min(FPS_PITCH_MAX, this.pitch - dy * FPS_MOUSE_SENSITIVITY));
  }

  update(input: InputState, dt: number, level: LevelData, player: Player): void {
    const pos = player.position;
    let x = pos[0];
    let y = pos[1];
    let z = pos[2];

    const speed = FPS_WALK_SPEED * (input.fineControl ? FPS_FINE_MUL : 1);
    const fwdX = Math.cos(this.yaw);
    const fwdY = Math.sin(this.yaw);
    const rightX = Math.cos(this.yaw - Math.PI / 2);
    const rightY = Math.sin(this.yaw - Math.PI / 2);

    let mx = 0;
    let my = 0;
    if (input.up) {
      mx += fwdX;
      my += fwdY;
    }
    if (input.down) {
      mx -= fwdX;
      my -= fwdY;
    }
    if (input.right) {
      mx += rightX;
      my += rightY;
    }
    if (input.left) {
      mx -= rightX;
      my -= rightY;
    }
    const mlen = Math.hypot(mx, my);
    if (mlen > 0) {
      mx /= mlen;
      my /= mlen;
    }

    if (this.airborne) {
      this.vy -= FPS_GRAVITY * dt;
      x += this.hvelX * dt;
      y += this.hvelY * dt;
      z += this.vy * dt;
      if (this.vy <= 0 && z <= level.surface([x, y, 0, 1]) && this.tileAt(player, level, x, y) !== '!') {
        z = level.surface([x, y, 0, 1]);
        this.vy = 0;
        this.airborne = false;
      }
    } else {
      const dx = mx * speed * dt;
      const dy = my * speed * dt;
      if (this.tileAt(player, level, x + dx, y) !== 'r') x += dx;
      if (this.tileAt(player, level, x, y + dy) !== 'r') y += dy;
      z = level.surface([x, y, 0, 1]);
      if (this.tileAt(player, level, x, y) === '!') {
        // Walked off the edge into the void — start falling, keep momentum.
        this.airborne = true;
        this.vy = 0;
        this.hvelX = mx * speed;
        this.hvelY = my * speed;
      } else if (input.jump && !this.prevJump) {
        this.airborne = true;
        this.vy = FPS_JUMP_VELOCITY;
        this.hvelX = mx * speed;
        this.hvelY = my * speed;
      }
    }

    // Head bob: advance with distance traveled while grounded and moving.
    if (!this.airborne && mlen > 0) {
      this.bobPhase += speed * dt;
      this.bob = Math.sin(this.bobPhase * 2) * FPS_BOB_AMPLITUDE;
    } else {
      this.bobPhase = 0;
      this.bob = 0;
    }

    // Fell out of the world — respawn at the level start.
    if (z < FPS_VOID_RESPAWN_Z) {
      const sp = player.mappt(level, level.startX + 0.5, level.startY + 0.5, 1);
      x = sp[0];
      y = sp[1];
      z = sp[2];
      this.yaw = 0;
      this.pitch = 0;
      this.vy = 0;
      this.hvelX = 0;
      this.hvelY = 0;
      this.airborne = false;
    }
    this.prevJump = input.jump;

    // Mirror into the deterministic player: goals, pickups and HUD read this.
    player.position = [x, y, z, 1];
    player.headingAngle = this.yaw;
    player.vel = this.airborne ? Math.hypot(this.hvelX, this.hvelY) : speed;
    player.onSurface = !this.airborne;
    player.onSurfaceData = level;
    player.onSurfaceLevel = level.name;
    player.slope = 0;
    player.gfxSlope = 0;
    player.timer += dt;
    player.collect(level);
  }

  private tileAt(player: Player, level: LevelData, x: number, y: number): string {
    return player.mapchar(level, [x, y, 0, 1]);
  }
}
