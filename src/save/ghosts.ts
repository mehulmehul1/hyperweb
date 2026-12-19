/**
 * Ghost/replay simulation for Nil Rider planning mode.
 *
 * Ported from HyperRogue rogueviz/nilrider/planning.cpp (simulate, get_spline)
 * and save.cpp (headings_to_history, load_*_as_ghost, save_manual_replay).
 *
 * NOTE: PlayerState (game/types.ts) has no lastTramp/trampHead fields, so
 * snapshots taken from a Player do not carry trampoline state. The functions
 * here therefore tick a single persistent Player instance where the C++ code
 * copies timestamps by value; trampoline state survives across ticks on that
 * instance (fresh Player instances start with lastTramp = -100).
 */

import { sqhypot_d } from '../math/operations';
import type { hyperpoint } from '../math/hyperpoint';
import type { LevelData } from '../data/levels';
import { Player, TPS } from '../game/Player';
import type { PlayerState } from '../game/types';
import {
  applyRle,
  headingToInt,
  intToHeading,
  myScheme,
  newReplayName,
} from './replay';
import type {
  ColorScheme,
  Ghost,
  ManualReplay,
  PlanPoint,
  PlanReplay,
} from './replay';

/** Simulation context: level, plan being trained, and accumulated history. */
export interface SimContext {
  level: LevelData;
  /** Plan is MUTATED in place (landing corrections), matching C++ level::simulate. */
  plan: PlanPoint[];
  /** History of timestamps; starts with the level start. */
  history: PlayerState[];
}

/** Player factory: fresh Player with a snapshot applied (no level setup needed). */
function playerFrom(ts: PlayerState): Player {
  const p = new Player();
  p.applyState(ts);
  return p;
}

/**
 * Cubic Hermite spline interpolation over a plan (planning.cpp:83-89).
 * Matches C++ get_spline: s=(1-tf)^2(1+2tf), u=tf^2(3-2tf),
 * vc=vel[i]*tf*(1-tf)^2, vd=vel[i+1]*tf^2*(1-tf), result = at[i]*s + at[i+1]*u + vc - vd.
 */
export function getSpline(plan: PlanPoint[], t: number): hyperpoint {
  const i = Math.trunc(t);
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
    a[3] * s + b[3] * u + va[3] * vc - vb[3] * vd,
  ];
}

/**
 * One planning step for a level. Matches C++ level::simulate (planning.cpp:10-81).
 * Returns false when the plan ends, the bike cannot move, or no progress is made
 * (the caller breaks when history length does not grow).
 */
export function simulate(ctx: SimContext, player?: Player): boolean {
  if (ctx.history.length === 0) return false;
  const at = ctx.history[ctx.history.length - 1];
  if (at.t >= ctx.plan.length - 1.001) return false;

  const p = player ?? new Player();
  p.applyState(at);

  let goalT: number;

  // Landing correction: if the previous frame was airborne and we just
  // landed, snap the plan's next control point to the landing spot.
  if (
    at.onSurface &&
    ctx.history.length >= 2 &&
    !ctx.history[ctx.history.length - 2].onSurface
  ) {
    const index = Math.ceil(ctx.history[ctx.history.length - 2].t) + 1;
    if (index >= ctx.plan.length) return false;
    ctx.plan[index].at = [...at.position] as hyperpoint;
    at.t = index;
    ctx.history[ctx.history.length - 1] = { ...at };
    if (index === ctx.plan.length - 1) return false;
  }

  if (at.onSurface) {
    // Golden-section search over the spline parameter for the landing
    // that ends closest to the spline at the trial time.
    let steps = 20;
    let minT: number;
    let maxT: number;
    if (ctx.history.length === 1) {
      steps = 60;
      minT = at.t;
      maxT = at.t + 0.5;
    } else {
      const ldiff =
        ctx.history[ctx.history.length - 1].t -
        ctx.history[ctx.history.length - 2].t;
      minT = at.t;
      maxT = Math.min(at.t + ldiff + 0.1, ctx.plan.length - 1);
    }

    const f = (t: number): number => {
      const h = getSpline(ctx.plan, t);
      // C++: `auto copy = at;` (planning.cpp:47) — the trial copies the full
      // timestamp, trampoline state (last_tramp/tramp_head) included. PlayerState
      // does not serialize those fields, so seed them from the live player
      // (which retains them across applyState) to keep the trial on the same bounce.
      const copy = playerFrom(at);
      copy.lastTramp = p.lastTramp;
      copy.trampHead = p.trampHead;
      copy.headingAngle = Math.atan2(h[1] - at.position[1], h[0] - at.position[0]);
      copy.tick(ctx.level, 1 / TPS);
      return sqhypot_d(
        2,
        [
          copy.position[0] - h[0],
          copy.position[1] - h[1],
          copy.position[2] - h[2],
          copy.position[3] - h[3],
        ],
      );
    };

    for (let i = 0; i < steps; i++) {
      const t1 = minT * 0.6 + maxT * 0.4;
      const t2 = minT * 0.4 + maxT * 0.6;
      const e1 = f(t1);
      const e2 = f(t2);
      if (e1 < e2) maxT = t2;
      else minT = t1;
    }
    goalT = (minT + maxT) / 2;

    const h = getSpline(ctx.plan, goalT);
    at.headingAngle = Math.atan2(h[1] - at.position[1], h[0] - at.position[0]);
    ctx.history[ctx.history.length - 1] = { ...at };

    p.applyState(at);
    p.be_consistent();
    if (!p.tick(ctx.level, 1 / TPS)) return false;
    p.t = goalT;
    ctx.history.push(p.getState());
  } else {
    // Airborne: keep the current velocity; fail if we fall too far below surface.
    p.be_consistent();
    if (p.position[2] <= ctx.level.surface(p.position) - 100) return false;
    if (!p.tick(ctx.level, 1 / TPS)) return false;
    ctx.history.push(p.getState());
  }
  return true;
}

/**
 * Convert a manual replay's RLE headings into a full history of timestamps,
 * ticking a single persistent Player. Matches C++ headings_to_history
 * (save.cpp:186-190): each frame, if on surface, steer to the heading.
 */
export function headingsToHistory(
  r: ManualReplay,
  level: LevelData,
  player?: Player,
): PlayerState[] {
  const cur = player ?? new Player();
  if (!player) cur.loadLevel(level);
  const history: PlayerState[] = [];
  for (const [qty, h] of r.headings) {
    for (let i = 0; i < qty; i++) {
      if (cur.onSurface) cur.headingAngle = intToHeading(h);
      history.push(cur.getState());
      if (!cur.tick(level, 1 / TPS)) return history;
    }
  }
  return history;
}

/**
 * Load a plan replay as a ghost by simulating it from the level start.
 * Matches C++ load_plan_as_ghost (save.cpp:177-190). The caller's replay
 * plan is NOT mutated (plan is cloned); the trained history is returned.
 */
export function loadPlanAsGhost(r: PlanReplay, level: LevelData): Ghost {
  const plan = r.plan.map((pt) => ({
    at: [...pt.at] as hyperpoint,
    vel: [...pt.vel] as hyperpoint,
  }));
  const ctx: SimContext = { level, plan, history: [] };
  // ONE persistent live player for the whole simulation, mirroring C++
  // level::simulate: `auto at = history.back()` (planning.cpp:14) copies the
  // full timestamp by value — including last_tramp/tramp_head set by the
  // trampoline bounce (timestamp.cpp:267-268) — and `history.push_back(at)`
  // (planning.cpp:73) persists it. A fresh Player per simulate() call would
  // reset lastTramp to -100 every frame (applyState does not carry it), losing
  // the airborne heading-lerp window (timestamp.cpp:201-205).
  const player = new Player();
  player.loadLevel(level);
  ctx.history.push(player.getState());
  while (true) {
    const s = ctx.history.length;
    if (!simulate(ctx, player)) break;
    if (ctx.history.length === s) break;
  }
  return { cs: r.cs, history: ctx.history };
}

/** Load a manual replay as a ghost. Matches C++ load_manual_as_ghost. */
export function loadManualAsGhost(r: ManualReplay, level: LevelData): Ghost {
  return { cs: r.cs, history: headingsToHistory(r, level) };
}

/**
 * Load all ghosts for a level — plan replays first, then manual replays.
 * Matches C++ load_all_ghosts (save.cpp:198-203).
 */
export function loadAllGhosts(
  level: LevelData,
  planReplays: PlanReplay[],
  manualReplays: ManualReplay[],
  wantPlan: boolean = true,
  wantManual: boolean = true,
): Ghost[] {
  const res: Ghost[] = [];
  if (wantPlan) for (const r of planReplays) res.push(loadPlanAsGhost(r, level));
  if (wantManual) for (const r of manualReplays) res.push(loadManualAsGhost(r, level));
  return res;
}

/**
 * Record the current run as a manual replay. Matches C++ save_manual_replay
 * (save.cpp:205-212): too-short runs (<5s) return null; headings are the
 * quantized heading ints (0 when airborne), run-length encoded.
 */
export function saveManualReplay(
  history: PlayerState[],
  name: string = newReplayName(),
  cs: ColorScheme = myScheme,
): ManualReplay | null {
  if (history.length === 0 || history[history.length - 1].timer < 5) return null;
  const ang = history.map((h) => (h.onSurface ? headingToInt(h.headingAngle) : 0));
  return { name, cs, headings: applyRle(ang) };
}
