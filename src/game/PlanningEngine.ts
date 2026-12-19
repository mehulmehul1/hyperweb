import type { hyperpoint, transmatrix } from '../math/hyperpoint';
import { C0, degree, point30, sqhypot_d } from '../math/operations';
import type { LevelInstance } from './LevelInstance';
import { Player, TPS } from './Player';
import type { PlayerState } from './types';

export type PlanMode = 'p' | 'a' | 'm' | 'i' | 'd' | 'l';

export interface PlanPoint {
  at: hyperpoint;
  vel: hyperpoint;
}

export const PLAN_BUTTONS: ReadonlyArray<{ mode: PlanMode; label: string }> = [
  { mode: 'p', label: 'pan' },
  { mode: 'a', label: 'add' },
  { mode: 'm', label: 'move' },
  { mode: 'i', label: 'insert' },
  { mode: 'd', label: 'delete' },
  { mode: 'l', label: 'levels' },
];

export interface PlanViewport {
  width: number;
  height: number;
  margin: number;
  panX: number;
  panY: number;
  scale: number;
}

export interface GhostReplay {
  id: string;
  levelIndex: number;
  history: PlayerState[];
  color: number;
}

function hSub2(a: hyperpoint, b: hyperpoint): hyperpoint {
  return [a[0] - b[0], a[1] - b[1], 0, 0];
}

function hAdd2(a: hyperpoint, b: hyperpoint): hyperpoint {
  return [a[0] + b[0], a[1] + b[1], 0, 0];
}

export function getSpline(plan: readonly PlanPoint[], t: number): hyperpoint {
  if (plan.length === 0) return [...C0] as hyperpoint;
  const i = Math.min(Math.max(0, Math.trunc(t)), plan.length - 1);
  if (i === plan.length - 1) return [...plan[plan.length - 1].at] as hyperpoint;

  const tf = t - i;
  const s = (1 - tf) * (1 - tf) * (1 + 2 * tf);
  const u = tf * tf * (3 - 2 * tf);
  const vc = tf * (1 - tf) * (1 - tf);
  const vd = tf * tf * (1 - tf);

  const a = plan[i].at;
  const b = plan[i + 1].at;
  const va = plan[i].vel;
  const vb = plan[i + 1].vel;

  return [
    a[0] * s + b[0] * u + va[0] * vc - vb[0] * vd,
    a[1] * s + b[1] * u + va[1] * vc - vb[1] * vd,
    a[2] * s + b[2] * u + va[2] * vc - vb[2] * vd,
    1,
  ];
}

export class PlanningEngine {
  mode: PlanMode = 'p';
  layerEdited: LevelInstance | null = null;
  plan: PlanPoint[] = [];
  history: PlayerState[] = [];
  planPrecision = 50;
  recomputeTransform = true;

  mouseMapPt: hyperpoint = [0, 0, 0, 1];
  dragStartMapPt: hyperpoint = [0, 0, 0, 1];
  holdMouse = false;
  box = 0.25;

  private moveId = -1;
  private moveDir = 0;
  private viewport: PlanViewport = {
    width: 1280,
    height: 720,
    margin: 24,
    panX: 0,
    panY: 0,
    scale: 40,
  };

  private ghosts: GhostReplay[] = [];
  private currentHistory: PlayerState[] = [];

  initForLevel(inst: LevelInstance): void {
    if (!inst.initialized) inst.init();
    inst.init_plan();
    const startState = inst.start.getState();
    this.plan = [
      {
        at: [...startState.position] as hyperpoint,
        vel: [
          Math.cos(startState.headingAngle + 90 * degree) * 2,
          Math.sin(startState.headingAngle + 90 * degree) * 2,
          0,
          0,
        ],
      },
    ];
    this.history = [startState];
    this.layerEdited = inst;
    this.recomputeTransform = true;
    this.holdMouse = false;
    this.moveId = -1;
    this.moveDir = 0;
  }

  computePlanTransform(
    inst: LevelInstance,
    width: number,
    height: number,
    margin = 24,
  ): PlanViewport {
    if (!Number.isFinite(inst.realMinX) || !Number.isFinite(inst.realMaxX)) {
      inst.computeRealBounds();
    }
    const spanX = Math.max(1e-6, Math.abs(inst.realMaxX - inst.realMinX));
    const spanY = Math.max(1e-6, Math.abs(inst.realMaxY - inst.realMinY));
    const scale = Math.min(
      Math.max(1, width - 2 * margin) / spanX,
      Math.max(1, height - 2 * margin) / spanY,
    );
    const cx = (inst.realMinX + inst.realMaxX) / 2;
    const cy = (inst.realMinY + inst.realMaxY) / 2;

    this.viewport = { width, height, margin, panX: -cx, panY: -cy, scale };
    this.recomputeTransform = false;
    return this.viewport;
  }

  mapToScreen(mapPt: hyperpoint): [number, number] {
    const vp = this.viewport;
    return [
      vp.width / 2 + (mapPt[0] + vp.panX) * vp.scale,
      vp.height / 2 - (mapPt[1] + vp.panY) * vp.scale,
    ];
  }

  screenToMap(sx: number, sy: number): hyperpoint {
    const vp = this.viewport;
    return [
      (sx - vp.width / 2) / vp.scale - vp.panX,
      -(sy - vp.height / 2) / vp.scale - vp.panY,
      0,
      1,
    ];
  }

  zoomAt(screenX: number, screenY: number, factor: number): void {
    const before = this.screenToMap(screenX, screenY);
    this.viewport.scale = Math.max(4, Math.min(2000, this.viewport.scale * factor));
    const vp = this.viewport;
    vp.panX = (screenX - vp.width / 2) / vp.scale - before[0];
    vp.panY = -(screenY - vp.height / 2) / vp.scale - before[1];
    this.box = 5 / vp.scale;
  }

  setMode(next: PlanMode, inst: LevelInstance): void {
    if (next === 'l' && this.mode === 'l') {
      inst.levellinesFor = [0, 0, 0, 0];
    }
    this.mode = next;
    this.holdMouse = false;
    this.moveId = -1;
    this.moveDir = 0;
  }

  handlePointer(
    inst: LevelInstance,
    screenX: number,
    screenY: number,
    isDown: boolean,
  ): boolean {
    const pt = this.screenToMap(screenX, screenY);
    this.mouseMapPt = pt;
    this.box = Math.max(1e-3, 5 / Math.max(1, this.viewport.scale));

    const cleanHistoryTo = (controlIdx: number): void => {
      while (
        this.history.length > 1 &&
        this.history[this.history.length - 1].t > controlIdx
      ) {
        this.history.pop();
      }
    };

    switch (this.mode) {
      case 'p': {
        if (isDown && !this.holdMouse) {
          this.dragStartMapPt = [...pt] as hyperpoint;
          this.holdMouse = true;
          return true;
        }
        if (isDown && this.holdMouse) {
          this.viewport.panX += pt[0] - this.dragStartMapPt[0];
          this.viewport.panY += pt[1] - this.dragStartMapPt[1];
          this.dragStartMapPt = [...pt] as hyperpoint;
          return true;
        }
        this.holdMouse = false;
        return false;
      }
      case 'a': {
        if (isDown && !this.holdMouse) {
          this.plan.push({ at: [...pt] as hyperpoint, vel: point30(0, 0, 0) });
          this.holdMouse = true;
          return true;
        }
        if (isDown && this.holdMouse && this.plan.length > 0) {
          const last = this.plan[this.plan.length - 1];
          last.vel = hSub2(pt, last.at);
          return true;
        }
        this.holdMouse = false;
        return false;
      }
      case 'm':
      case 'd': {
        if (!this.holdMouse) {
          let bestDist = this.box * this.box * 4;
          this.moveId = -1;
          this.moveDir = 0;
          const check = (h: hyperpoint, id: number, dir: number): void => {
            const d = sqhypot_d(2, hSub2(h, pt));
            if (d < bestDist) {
              bestDist = d;
              this.moveId = id;
              this.moveDir = dir;
            }
          };
          for (let id = 0; id < this.plan.length; id++) {
            const p = this.plan[id];
            check(hAdd2(p.at, p.vel), id, 1);
            check(hSub2(p.at, p.vel), id, -1);
            check(p.at, id, 0);
          }
        }
        if (isDown && this.mode === 'd' && this.moveId > 0) {
          this.plan.splice(this.moveId, 1);
          cleanHistoryTo(this.moveId - 1);
          this.moveId = -1;
          return true;
        }
        if (
          isDown &&
          this.mode === 'm' &&
          (this.moveId > 0 || (this.moveId === 0 && this.moveDir !== 0)) &&
          !this.holdMouse
        ) {
          this.holdMouse = true;
          return true;
        }
        if (isDown && this.mode === 'm' && this.holdMouse && this.moveId >= 0) {
          const target = this.plan[this.moveId];
          if (this.moveDir === 0) {
            target.at = [...pt] as hyperpoint;
          } else {
            target.vel = [
              this.moveDir * (pt[0] - target.at[0]),
              this.moveDir * (pt[1] - target.at[1]),
              0,
              0,
            ];
          }
          cleanHistoryTo(this.moveId - 1);
          return true;
        }
        this.holdMouse = false;
        return false;
      }
      case 'i': {
        if (isDown && !this.holdMouse) {
          const curT = this.history[this.history.length - 1]?.t ?? 0;
          const insertIdx = Math.min(this.plan.length, Math.max(1, Math.ceil(curT)));
          this.plan.splice(insertIdx, 0, {
            at: getSpline(this.plan, curT),
            vel: point30(0, 0, 0),
          });
          this.moveId = insertIdx;
          this.holdMouse = true;
          cleanHistoryTo(Math.trunc(curT));
          return true;
        }
        if (isDown && this.holdMouse && this.moveId >= 0 && this.moveId < this.plan.length) {
          const target = this.plan[this.moveId];
          target.vel = hSub2(pt, target.at);
          cleanHistoryTo(this.moveId - 1);
          return true;
        }
        this.holdMouse = false;
        return false;
      }
      case 'l': {
        if (isDown) {
          const surf = (this.layerEdited ?? inst).data.surface;
          inst.levellinesFor = [pt[0], pt[1], surf(pt), 1];
          this.holdMouse = true;
          return true;
        }
        this.holdMouse = false;
        return false;
      }
    }
  }

  simulateStep(inst: LevelInstance, runner?: Player): boolean {
    inst.loadedOrPlanned = true;
    if (this.history.length === 0) {
      this.history.push(inst.start.getState());
    }

    const at: PlayerState = { ...this.history[this.history.length - 1] };
    if (at.t >= this.plan.length - 1.001) return false;

    const subDatas = inst.sublevels.map((s) => s.data);
    const p = runner ?? new Player();
    if (!runner) {
      p.loadLevel(inst.data);
      p.runtimeSubLevels = subDatas;
    }

    const applySnapshot = (target: Player, snap: PlayerState): void => {
      target.loadLevel(inst.data);
      target.runtimeSubLevels = subDatas;
      target.position = [...snap.position] as hyperpoint;
      target.headingAngle = snap.headingAngle;
      target.vel = snap.vel;
      target.circpos = snap.circpos;
      target.slope = snap.slope;
      target.chgSlope = snap.chgSlope;
      target.gfxSlope = snap.gfxSlope;
      target.onSurfaceLevel = snap.onSurfaceLevel;
      target.sstime = snap.sstime;
      target.flyvel = [...snap.flyvel] as hyperpoint;
      target.circvel = snap.circvel;
      target.lastDraw = snap.lastDraw;
      target.timer = snap.timer;
      target.collectedTriangles = snap.collectedTriangles;
      target.goals = snap.goals;
      target.failed = snap.failed;
      target.t = snap.t;
      target.onSurface = snap.onSurface;
      target.lastTramp = snap.lastTramp ?? -100;
      target.trampHead = snap.trampHead ?? 0;
    };

    applySnapshot(p, at);

    if (
      at.onSurface &&
      this.history.length >= 2 &&
      !this.history[this.history.length - 2].onSurface
    ) {
      const index = Math.ceil(this.history[this.history.length - 2].t) + 1;
      if (index >= this.plan.length) return false;
      this.plan[index].at = [...at.position] as hyperpoint;
      at.t = index;
      this.history[this.history.length - 1] = { ...at };
      if (index === this.plan.length - 1) return false;
    }

    if (at.onSurface) {
      const steps = this.history.length === 1 ? 60 : 20;
      let minT = at.t;
      let maxT =
        this.history.length === 1
          ? at.t + 0.5
          : Math.min(
              at.t +
                (this.history[this.history.length - 1].t -
                  this.history[this.history.length - 2].t) +
                0.1,
              this.plan.length - 1,
            );

      const evalSplineError = (t: number): number => {
        const h = getSpline(this.plan, t);
        const copy = new Player();
        applySnapshot(copy, at);
        copy.headingAngle = Math.atan2(h[1] - at.position[1], h[0] - at.position[0]);
        copy.tick(inst.data, 1 / TPS);
        return sqhypot_d(2, [
          copy.position[0] - h[0],
          copy.position[1] - h[1],
          copy.position[2] - h[2],
          copy.position[3] - h[3],
        ]);
      };

      for (let i = 0; i < steps; i++) {
        const t1 = minT * 0.6 + maxT * 0.4;
        const t2 = minT * 0.4 + maxT * 0.6;
        if (evalSplineError(t1) < evalSplineError(t2)) maxT = t2;
        else minT = t1;
      }

      const goalT = (minT + maxT) / 2;
      const h = getSpline(this.plan, goalT);
      at.headingAngle = Math.atan2(h[1] - at.position[1], h[0] - at.position[0]);
      this.history[this.history.length - 1] = { ...at };

      applySnapshot(p, at);
      p.be_consistent();
      if (!p.tick(inst.data, 1 / TPS)) return false;
      p.t = goalT;
      this.history.push(p.getState());
    } else {
      p.be_consistent();
      if (p.position[2] <= inst.data.surface(p.position) - 100) return false;
      if (!p.tick(inst.data, 1 / TPS)) return false;
      this.history.push(p.getState());
    }

    return true;
  }

  simulateForBudget(inst: LevelInstance, budgetMs = 100): number {
    const start = performance.now();
    const runner = new Player();
    runner.loadLevel(inst.data);
    runner.runtimeSubLevels = inst.sublevels.map((s) => s.data);
    let count = 0;
    while (performance.now() - start < budgetMs) {
      const prevLen = this.history.length;
      if (!this.simulateStep(inst, runner)) break;
      if (this.history.length === prevLen) break;
      count++;
    }
    return count;
  }

  recordFrame(state: PlayerState): void {
    this.currentHistory.push({ ...state, position: [...state.position] as hyperpoint });
  }

  saveRun(levelIndex: number, colorHex = 0x80808080): void {
    if (this.currentHistory.length === 0) return;
    this.ghosts.push({
      id: `ghost_${Date.now()}`,
      levelIndex,
      history: [...this.currentHistory],
      color: colorHex,
    });
    this.currentHistory = [];
  }

  clearCurrentRun(): void {
    this.currentHistory = [];
  }

  getGhostState(levelIndex: number, timer: number): PlayerState | null {
    const levelGhosts = this.ghosts.filter((g) => g.levelIndex === levelIndex);
    if (levelGhosts.length === 0) return null;
    const history = levelGhosts[0].history;
    if (history.length === 0) return null;
    let low = 0;
    let high = history.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (history[mid].timer < timer) low = mid + 1;
      else high = mid;
    }
    return history[low];
  }
}

export type { transmatrix };
