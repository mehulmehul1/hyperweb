/**
 * HUD — Nil Rider instruments overlay matching draw_instruments() in timestamp.cpp.
 *
 * Renders:
 *  - Clinometer (Green arrow = current slope, Grey line = camera tilt limit)
 *  - Compass (Blue arrow = heading angle / steering direction)
 *  - Speedometer (Red needle = kinetic energy v^2 / 2g)
 *  - Timer & Reversal counter
 *  - Triangle collection indicators
 *  - Goal indicators
 *  - Help / Legend overlay explaining Nil Rider physics and controls
 */

import type { GameState } from '../game/types';

/** Instrument radius in CSS pixels */
const RAD = 36;

/** Gravity constant for energy calculation */
const GRAVITY = 1 / 16;

export class HUD {
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private visible = false;

  constructor(container: HTMLElement) {
    this.container = container;

    this.canvas = document.createElement('canvas');
    this.canvas.style.position = 'absolute';
    this.canvas.style.top = '0';
    this.canvas.style.left = '0';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.pointerEvents = 'none';
    this.canvas.style.zIndex = '10';
    container.appendChild(this.canvas);

    this.ctx = this.canvas.getContext('2d')!;
    this.resize();
  }

  resize(): void {
    this.canvas.width = this.container.clientWidth * window.devicePixelRatio;
    this.canvas.height = this.container.clientHeight * window.devicePixelRatio;
    this.canvas.style.width = this.container.clientWidth + 'px';
    this.canvas.style.height = this.container.clientHeight + 'px';
    this.ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
  }

  show(): void {
    this.visible = true;
    this.canvas.style.display = 'block';
  }

  hide(): void {
    this.visible = false;
    this.canvas.style.display = 'none';
  }

  update(state: GameState): void {
    if (!this.visible) return;

    const ctx = this.ctx;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    ctx.clearRect(0, 0, w, h);

    const player = state.player;
    const slope = player.slope;
    const gfxSlope = player.gfxSlope;
    const heading = player.headingAngle;
    const timer = player.timer;
    const vel = player.vel;
    const energy = vel * vel / (2 * GRAVITY);

    // ─── Controls & Physics Info Legend (Bottom Left) ───────────
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(15, h - 138, 310, 125);
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.strokeRect(15, h - 138, 310, 125);

    ctx.fillStyle = '#FFD500';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('NIL RIDER - CONTROLS & PHYSICS', 25, h - 130);

    ctx.fillStyle = '#CCCCCC';
    ctx.font = '11px sans-serif';
    ctx.fillText('← / → (or A/D): Steer Heading Angle', 25, h - 113);
    ctx.fillText('PageUp / PageDown: Tilt Camera View', 25, h - 98);
    ctx.fillText('C: Toggle Free Orbit Camera', 25, h - 83);
    ctx.fillText('B: Reverse Time (Rewind)', 25, h - 68);
    ctx.fillText('F: Toggle First-Person / Unicycle', 25, h - 53);
    ctx.fillStyle = '#88CCFF';
    ctx.fillText('Gravity powers the unicycle! Stay on the track.', 25, h - 36);

    // ─── First-Person Mode Tag (Top Center) ───────────
    if (state.fpsMode) {
      ctx.fillStyle = '#88CCFF';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('FIRST-PERSON WALKER', w / 2, h - 18);
    }

    // Instrument center baseline (Top Left)
    const cy = RAD + 25;

    // ─── 1. COMPASS (Left instrument) ───────────────────────────
    const compX = RAD + 25;

    // Outer dial circle
    ctx.beginPath();
    ctx.arc(compX, cy, RAD, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Direction arrow (Blue = heading angle)
    ctx.save();
    ctx.translate(compX, cy);
    // In Canvas 2D: 0 is right (+X), PI/2 is down (+Y).
    // Heading 0 = forward (+X). -heading rotates CCW.
    ctx.rotate(-heading);

    // Blue pointer triangle pointing forward (+X)
    ctx.beginPath();
    ctx.moveTo(RAD * 0.85, 0);
    ctx.lineTo(0, -RAD * 0.3);
    ctx.lineTo(0, RAD * 0.3);
    ctx.closePath();
    ctx.fillStyle = '#0066FF';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1;
    ctx.stroke();

    // White tail triangle pointing back (-X)
    ctx.beginPath();
    ctx.moveTo(-RAD * 0.85, 0);
    ctx.lineTo(0, -RAD * 0.3);
    ctx.lineTo(0, RAD * 0.3);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Compass Label
    ctx.fillStyle = '#66AAFF';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('COMPASS', compX, cy + RAD + 14);
    ctx.fillStyle = '#AAAAAA';
    ctx.font = '9px monospace';
    ctx.fillText(`${(heading * 180 / Math.PI).toFixed(0)}°`, compX, cy + RAD + 26);

    // ─── 2. CLINOMETER (Middle instrument) ──────────────────────
    const clinX = compX + RAD * 2.8;

    // Arc from -90° to +90°
    ctx.beginPath();
    ctx.arc(clinX, cy, RAD, Math.PI * 0.5, Math.PI * 1.5, true);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Zero-slope horizontal line
    ctx.beginPath();
    ctx.moveTo(clinX - RAD, cy);
    ctx.lineTo(clinX + RAD, cy);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Grey line — camera min_gfx_slope tilt
    ctx.save();
    ctx.translate(clinX, cy);
    ctx.rotate(-gfxSlope);
    ctx.beginPath();
    ctx.moveTo(-RAD * 0.9, 0);
    ctx.lineTo(RAD * 0.9, 0);
    ctx.strokeStyle = '#888888';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Green arrow — current slope
    ctx.save();
    ctx.translate(clinX, cy);
    ctx.rotate(-slope);

    ctx.beginPath();
    ctx.moveTo(RAD * 0.85, 0);
    ctx.lineTo(RAD * 0.3, -RAD * 0.25);
    ctx.lineTo(RAD * 0.3, RAD * 0.25);
    ctx.closePath();
    ctx.fillStyle = '#40C040';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Clinometer Label
    ctx.fillStyle = '#40C040';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CLINOMETER', clinX, cy + RAD + 14);
    ctx.fillStyle = '#AAAAAA';
    ctx.font = '9px monospace';
    ctx.fillText(`Slope: ${(slope * 180 / Math.PI).toFixed(1)}°`, clinX, cy + RAD + 26);

    // ─── 3. SPEEDOMETER (Right instrument) ─────────────────────
    const speedX = clinX + RAD * 2.8;

    // Circle dial
    ctx.beginPath();
    ctx.arc(speedX, cy, RAD, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Logarithmic dial mapping matching C++ e_to_angle(e)
    const e_to_angle = (e: number) => 135 * Math.PI / 180 - 3 * Math.atan(e / 10);

    // Matches C++ timestamp.cpp short_lines: 2..9, 30..100, 200..1000
    const shortLines = [2, 3, 4, 6, 7, 8, 9, 30, 40, 60, 70, 80, 90, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];
    const longLines = [0, 1, 5, 10, 20, 50];

    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1;

    // C++ draws short ticks from radius .95 to .85 (of the dial radius)
    for (const hVal of shortLines) {
      const a = e_to_angle(hVal);
      ctx.beginPath();
      ctx.moveTo(speedX - Math.sin(a) * RAD * 0.95, cy - Math.cos(a) * RAD * 0.95);
      ctx.lineTo(speedX - Math.sin(a) * RAD * 0.85, cy - Math.cos(a) * RAD * 0.85);
      ctx.stroke();
    }

    ctx.font = '8px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // C++ draws long ticks from radius .95 to .75, labels at .65
    for (const hVal of longLines) {
      const a = e_to_angle(hVal);
      ctx.beginPath();
      ctx.moveTo(speedX - Math.sin(a) * RAD * 0.95, cy - Math.cos(a) * RAD * 0.95);
      ctx.lineTo(speedX - Math.sin(a) * RAD * 0.75, cy - Math.cos(a) * RAD * 0.75);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(
        hVal.toString(),
        speedX - Math.sin(a) * RAD * 0.65,
        cy - Math.cos(a) * RAD * 0.65,
      );
    }

    // Red needle
    ctx.save();
    ctx.translate(speedX, cy);
    const needleAngle = e_to_angle(energy);
    // needle tip (0,-RAD*0.85) must land on the ticks, whose screen direction is
    // (-sin a, -cos a) — matches C++ spin(a)·(0,-rad) with cspin's transposed matrix.
    // rotate(-a) achieves that; rotate(-a + PI/2) put the needle 90° off.
    ctx.rotate(-needleAngle);

    ctx.beginPath();
    ctx.moveTo(0, -RAD * 0.85);
    ctx.lineTo(3, 0);
    ctx.lineTo(-3, 0);
    ctx.closePath();
    ctx.fillStyle = '#FF4040';
    ctx.fill();
    ctx.restore();

    // Speedometer Label
    ctx.fillStyle = '#FF6666';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SPEED', speedX, cy + RAD + 14);
    ctx.fillStyle = '#AAAAAA';
    ctx.font = '9px monospace';
    ctx.fillText(`v=${vel.toFixed(2)}`, speedX, cy + RAD + 26);

    // ─── Off Track / Airborne Void Banner ───────────────────────
    if (!player.onSurface) {
      ctx.fillStyle = 'rgba(200, 0, 0, 0.85)';
      ctx.fillRect(w / 2 - 220, 20, 440, 45);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.strokeRect(w / 2 - 220, 20, 440, 45);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('FELL OFF TRACK INTO THE VOID!', w / 2, 26);
      ctx.fillStyle = '#FFD500';
      ctx.font = '12px sans-serif';
      ctx.fillText("Hold 'B' to Rewind Time | Press 'R' to Restart", w / 2, 46);
    }

    // ─── Timer (Top Right) ──────────────────────────────────────
    const timerStr = this.formatTimer(timer);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 28px monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(timerStr, w - 20, 15);

    // ─── Reversals (Top Right below timer) ─────────────────────
    if (state.reversals > 0) {
      ctx.fillStyle = '#FFD500';
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(`Reversals: +${state.reversals}`, w - 20, 48);
    }

    // ─── Triangle indicators (Top Right) ────────────────────────
    let tid = 0;
    const triXBase = w - 180;
    const triYBase = 80;

    for (let i = 0; i < state.triangleCount && i < 20; i++) {
      const have = (player.collectedTriangles & (1 << i)) !== 0;
      const tY2 = triYBase + (tid % 2) * 16;
      const tX2 = triXBase + Math.floor(i / 2) * 22;

      ctx.beginPath();
      const ts = 7;
      if (have) {
        ctx.fillStyle = '#FFD500';
        ctx.strokeStyle = '#FFFFFF';
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      }
      ctx.moveTo(tX2, tY2 - ts);
      ctx.lineTo(tX2 + ts, tY2 + ts / 2);
      ctx.lineTo(tX2 - ts, tY2 + ts / 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  private formatTimer(t: number): string {
    const min = Math.floor(t / 60);
    const sec = Math.floor(t % 60);
    const ms = Math.floor((t % 1) * 100);
    return `${min}:${sec.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`;
  }
}
