import type { GameState } from '../game/types';

const RAD = 36;
const GRAVITY = 1 / 16;

export interface HudMeta {
  loadedOrPlanned?: boolean;
  planningActive?: boolean;
  planMode?: string;
  layerName?: string;
  geodesic?: boolean;
  extrasEnabled?: boolean;
}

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
    const dpr = window.devicePixelRatio || 1;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.canvas.width = Math.max(1, Math.floor(w * dpr));
    this.canvas.height = Math.max(1, Math.floor(h * dpr));
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  show(): void {
    this.visible = true;
    this.canvas.style.display = 'block';
  }

  hide(): void {
    this.visible = false;
    this.canvas.style.display = 'none';
  }

  update(state: GameState, meta: HudMeta = {}): void {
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
    const energy = (vel * vel) / (2 * GRAVITY);

    // Controls & Physics Info Legend (Bottom Left)
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(15, h - 153, 330, 140);
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.strokeRect(15, h - 153, 330, 140);

    ctx.fillStyle = '#FFD500';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('NIL RIDER - CONTROLS & PHYSICS', 25, h - 145);

    ctx.fillStyle = '#CCCCCC';
    ctx.font = '11px sans-serif';
    ctx.fillText('Left / Right (A/D): Steer | PageUp / PageDown: Slope', 25, h - 128);
    ctx.fillText('P: Pause | B: Rewind | R: Replay | V/Esc: Menu', 25, h - 113);
    ctx.fillText('M: Planning (p/a/m/i/d/l) | S: Stepped | L: Levels', 25, h - 98);
    ctx.fillText('G: Geodesic/Constant-Dir Toggle', 25, h - 83);
    ctx.fillText(
      meta.extrasEnabled
        ? 'EXTRAS ON: C Orbit | F Walker'
        : 'EXTRAS OFF (toggle in Menu for C/F)',
      25,
      h - 68,
    );
    ctx.fillText('Z: Solver (auto-plan for selected goal)', 25, h - 53);
    ctx.fillStyle = '#88CCFF';
    ctx.fillText('Gravity powers the unicycle! Stay on the track.', 25, h - 36);

    if (state.fpsMode && meta.extrasEnabled) {
      ctx.fillStyle = '#88CCFF';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('FIRST-PERSON WALKER (EXTRAS)', w / 2, h - 18);
    }

    const cy = RAD + 25;

    // 1. COMPASS
    const compX = RAD + 25;
    ctx.beginPath();
    ctx.arc(compX, cy, RAD, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.save();
    ctx.translate(compX, cy);
    ctx.rotate(-heading);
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

    ctx.beginPath();
    ctx.moveTo(-RAD * 0.85, 0);
    ctx.lineTo(0, -RAD * 0.3);
    ctx.lineTo(0, RAD * 0.3);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#66AAFF';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('COMPASS', compX, cy + RAD + 14);
    ctx.fillStyle = '#AAAAAA';
    ctx.font = '9px monospace';
    ctx.fillText(`${((heading * 180) / Math.PI).toFixed(0)}°`, compX, cy + RAD + 26);

    // 2. CLINOMETER
    const clinX = compX + RAD * 2.8;
    ctx.beginPath();
    ctx.arc(clinX, cy, RAD, Math.PI * 0.5, Math.PI * 1.5, true);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(clinX - RAD, cy);
    ctx.lineTo(clinX + RAD, cy);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();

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

    ctx.fillStyle = '#40C040';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CLINOMETER', clinX, cy + RAD + 14);
    ctx.fillStyle = '#AAAAAA';
    ctx.font = '9px monospace';
    ctx.fillText(`Slope: ${((slope * 180) / Math.PI).toFixed(1)}°`, clinX, cy + RAD + 26);

    // 3. SPEEDOMETER
    const speedX = clinX + RAD * 2.8;
    ctx.beginPath();
    ctx.arc(speedX, cy, RAD, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const eToAngle = (e: number) => (135 * Math.PI) / 180 - 3 * Math.atan(e / 10);
    const shortLines = [2, 3, 4, 6, 7, 8, 9, 30, 40, 60, 70, 80, 90, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];
    const longLines = [0, 1, 5, 10, 20, 50];

    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1;
    for (const hVal of shortLines) {
      const a = eToAngle(hVal);
      ctx.beginPath();
      ctx.moveTo(speedX - Math.sin(a) * RAD * 0.95, cy - Math.cos(a) * RAD * 0.95);
      ctx.lineTo(speedX - Math.sin(a) * RAD * 0.85, cy - Math.cos(a) * RAD * 0.85);
      ctx.stroke();
    }

    ctx.font = '8px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const hVal of longLines) {
      const a = eToAngle(hVal);
      ctx.beginPath();
      ctx.moveTo(speedX - Math.sin(a) * RAD * 0.95, cy - Math.cos(a) * RAD * 0.95);
      ctx.lineTo(speedX - Math.sin(a) * RAD * 0.75, cy - Math.cos(a) * RAD * 0.75);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(hVal.toString(), speedX - Math.sin(a) * RAD * 0.65, cy - Math.cos(a) * RAD * 0.65);
    }

    ctx.save();
    ctx.translate(speedX, cy);
    ctx.rotate(-eToAngle(energy));
    ctx.beginPath();
    ctx.moveTo(0, -RAD * 0.85);
    ctx.lineTo(3, 0);
    ctx.lineTo(-3, 0);
    ctx.closePath();
    ctx.fillStyle = '#FF4040';
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#FF6666';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SPEED', speedX, cy + RAD + 14);
    ctx.fillStyle = '#AAAAAA';
    ctx.font = '9px monospace';
    ctx.fillText(`v=${vel.toFixed(2)}`, speedX, cy + RAD + 26);

    // Off-track banner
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
      ctx.fillText("Hold 'B' to Rewind Time | Press 'V' or 'Esc' for Menu", w / 2, 46);
    }

    // Timer & replay/reversal badge (Top Right)
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 28px monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(this.formatTimer(timer), w - 20, 15);

    const badge = meta.loadedOrPlanned
      ? 'R'
      : state.reversals > 0
        ? `+${state.reversals}`
        : '';
    if (badge) {
      ctx.fillStyle = '#FFD500';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(badge, w - 20, 48);
    }

    if (meta.planningActive) {
      ctx.fillStyle = '#88CCFF';
      ctx.font = 'bold 12px monospace';
      const layerTag = meta.layerName ? ` · ${meta.layerName}` : '';
      ctx.fillText(`PLAN [${meta.planMode ?? 'p'}]${layerTag}`, w - 20, 70);
    }

    // Triangle indicators
    const triXBase = w - 180;
    const triYBase = 92;
    for (let i = 0; i < state.triangleCount && i < 20; i++) {
      const have = (player.collectedTriangles & (1 << i)) !== 0;
      const tY2 = triYBase + (i % 2) * 16;
      const tX2 = triXBase + Math.floor(i / 2) * 22;
      ctx.beginPath();
      const ts = 7;
      ctx.fillStyle = have ? '#FFD500' : 'rgba(255,255,255,0.15)';
      ctx.strokeStyle = have ? '#FFFFFF' : 'rgba(255,255,255,0.3)';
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
    const cs = Math.floor((t % 1) * 100);
    return `${min}:${sec.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
  }
}
