/**
 * Upstream-parity: simulation traces.
 *
 * Replays the C++ tick traces from simulation.json against the TypeScript
 * Player and compares every state field at each snapshot. This is what pins
 * the physics (slope, RK4 flight, landing/crash, trampoline, sublevel surfaces).
 */

import { describe, expect, it } from 'vitest';

import simRaw from '../../__fixtures__/nilrider-upstream/simulation.json?raw';

import { TOL, expectClose, expectHpClose, expectMatClose, parseFixture } from './_helpers';
import { allLevels } from '../../data/levels';
import { Player } from '../../game/Player';
import { LevelInstance } from '../../game/LevelInstance';
import { computeCenterview } from '../../renderer/CameraController';
import type { PlayerState } from '../../game/types';
import type { hyperpoint } from '../../math/hyperpoint';

// â”€â”€â”€ Fixture shape â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

type Hp = [number, number, number, number];

interface StateOut {
  where: Hp;
  heading_angle: number;
  vel: number;
  circpos: number;
  slope: number;
  chg_slope: number;
  gfx_slope: number;
  t: number;
  timer: number;
  on_surface: string;
  sstime: number;
  flyvel: Hp;
  circvel: number;
  last_draw: number;
  last_tramp: number;
  tramp_head: number;
  collected_triangles: number;
  goals: number;
  failed: number;
}

interface CenterviewCase {
  level: string;
  state: StateOut;
  View: number[][];
  NLP: number[][];
  gfx_slope: number;
  min_gfx_slope: number;
}

interface Trace {
  level: string;
  steer: string;
  initial: StateOut;
  ticks_requested: number;
  alive_until: number;
  alive: boolean;
  final: StateOut;
  snapshots: { tick: number; state: StateOut; alt: number }[];
  events: { tick: number; from: string; to: string; where: Hp; vel: number }[];
  centerview?: { View: number[][]; gfx_slope: number; min_gfx_slope: number };
}

interface SimFixture {
  meta: Record<string, number | string>;
  rotplane_roll?: Trace;
  rotplane_steered?: Trace;
  rotplane_drop?: Trace;
  rotplane_crash_from_below?: Trace;
  skijump_roll?: Trace;
  multifloor_roll?: Trace;
  centerview?: Trace;
  special_landings?: Record<string, Trace & { present: boolean; level?: string; tile?: number[] }>;
  centerview_cases?: CenterviewCase[];
}

const fx = parseFixture<SimFixture>(simRaw, 'simulation.json');

// â”€â”€â”€ Player construction from an upstream timestamp â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

function makePlayer(u: StateOut, inst: LevelInstance): Player {
  const p = new Player();
  // The game layer loads the level first: that sets the root LevelData used by
  // tick()'s surface lookup and by the sublevel triangle merge.
  p.loadLevel(inst.data);
  p.runtimeSubLevels = inst.sublevels.map((s) => s.data);
  p.position = [...u.where] as hyperpoint;
  p.headingAngle = u.heading_angle;
  p.vel = u.vel;
  p.circpos = u.circpos;
  p.slope = u.slope;
  p.chgSlope = u.chg_slope;
  p.gfxSlope = u.gfx_slope;
  p.t = u.t;
  p.timer = u.timer;
  p.onSurface = u.on_surface !== '';
  p.onSurfaceLevel = u.on_surface;
  p.sstime = u.sstime;
  p.flyvel = [...u.flyvel] as hyperpoint;
  p.circvel = u.circvel;
  p.lastDraw = u.last_draw;
  p.lastTramp = u.last_tramp;
  p.trampHead = u.tramp_head;
  p.collectedTriangles = u.collected_triangles;
  p.goals = u.goals;
  p.failed = u.failed;
  p.prevPosition = [...u.where] as hyperpoint;
  p.prevFlyvel = [...u.flyvel] as hyperpoint;
  return p;
}

function compareState(up: StateOut, ts: PlayerState, label: string): void {
  expectHpClose(ts.position, up.where, TOL.simulation, `${label}.where`);
  expectClose(ts.headingAngle, up.heading_angle, TOL.simulation, `${label}.heading_angle`);
  expectClose(ts.vel, up.vel, TOL.simulation, `${label}.vel`);
  expectClose(ts.circpos, up.circpos, TOL.simulation, `${label}.circpos`);
  expectClose(ts.slope, up.slope, TOL.simulation, `${label}.slope`);
  expectClose(ts.chgSlope, up.chg_slope, TOL.simulation, `${label}.chg_slope`);
  expectClose(ts.gfxSlope, up.gfx_slope, TOL.simulation, `${label}.gfx_slope`);
  expectClose(ts.t, up.t, TOL.simulation, `${label}.t`);
  expectClose(ts.timer, up.timer, TOL.simulation, `${label}.timer`);
  expect(ts.onSurface, `${label}.on_surface (upstream ${JSON.stringify(up.on_surface)})`).toBe(
    up.on_surface !== '',
  );
  expectClose(ts.sstime, up.sstime, TOL.simulation, `${label}.sstime`);
  expectHpClose(ts.flyvel, up.flyvel, TOL.simulation, `${label}.flyvel`);
  expectClose(ts.circvel, up.circvel, TOL.simulation, `${label}.circvel`);
  expectClose(ts.lastDraw, up.last_draw, TOL.simulation, `${label}.last_draw`);
  expectClose(ts.lastTramp ?? 0, up.last_tramp, TOL.simulation, `${label}.last_tramp`);
  expectClose(ts.trampHead ?? 0, up.tramp_head, TOL.simulation, `${label}.tramp_head`);
  expect(ts.collectedTriangles, `${label}.collected_triangles`).toBe(up.collected_triangles);
  expect(ts.goals, `${label}.goals`).toBe(up.goals);
  expect(ts.failed, `${label}.failed`).toBe(up.failed);
}

/** Replay one trace against the TS player and return the TS snapshots. */
function replay(tr: Trace): { ts: Player; snaps: Map<number, PlayerState> } {
  const data = allLevels.find((l) => l.name === tr.level);
  if (!data) throw new Error(`port has no level named ${tr.level}`);
  // The game layer hands the player the runtime sublevels from LevelInstance
  // (C++ `level::sublevels`), so do the same here.
  const inst = new LevelInstance(data);
  inst.init();
  const p = makePlayer(tr.initial, inst);

  const snapTicks = new Set(tr.snapshots.map((s) => s.tick));
  const snaps = new Map<number, PlayerState>();

  for (let i = 1; i <= tr.ticks_requested; i++) {
    if (tr.steer === 'heading+=0.002') p.headingAngle += 0.002;
    else if (tr.steer) throw new Error(`unknown steer script: ${tr.steer}`);
    const ok = p.tick(data, 1 / 1000);
    if (snapTicks.has(i)) snaps.set(i, p.getState());
    if (!ok) break;
  }
  return { ts: p, snaps };
}

/** Map an upstream timestamp dump onto the port's PlayerState. */
function toPlayerState(u: StateOut): PlayerState {
  return {
    position: [...u.where] as hyperpoint,
    headingAngle: u.heading_angle,
    vel: u.vel,
    circpos: u.circpos,
    slope: u.slope,
    chgSlope: u.chg_slope,
    gfxSlope: u.gfx_slope,
    onSurfaceLevel: u.on_surface,
    sstime: u.sstime,
    flyvel: [...u.flyvel] as hyperpoint,
    circvel: u.circvel,
    lastDraw: u.last_draw,
    timer: u.timer,
    collectedTriangles: u.collected_triangles,
    goals: u.goals,
    failed: u.failed,
    t: u.t,
    onSurface: u.on_surface !== '',
    lastTramp: u.last_tramp,
    trampHead: u.tramp_head,
  };
}

// â”€â”€â”€ Tests â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const scenarios: [string, Trace | undefined][] = [
  ['rotplane_roll', fx.rotplane_roll],
  ['rotplane_steered', fx.rotplane_steered],
  ['rotplane_drop', fx.rotplane_drop],
  ['rotplane_crash_from_below', fx.rotplane_crash_from_below],
  ['skijump_roll', fx.skijump_roll],
  ['multifloor_roll', fx.multifloor_roll],
];

describe('upstream parity: simulation', () => {
  describe('meta', () => {
    it('ticks per second is 1000', () => expect(fx.meta.tps).toBe(1000));
  });

  for (const [name, tr] of scenarios) {
    if (!tr) continue;

    describe(name, () => {
      const { ts, snaps } = replay(tr);

      for (const s of tr.snapshots) {
        it(`tick ${s.tick}: state matches upstream`, () => {
          const state = snaps.get(s.tick);
          expect(state, `no TS snapshot at tick ${s.tick}`).toBeDefined();
          compareState(s.state, state!, `${name}@${s.tick}`);
        });
      }

      it(`runs the same number of ticks (upstream alive_until=${tr.alive_until})`, () => {
        const final = ts.getState();
        expectClose(final.timer, tr.final.timer, TOL.simulation, `${name}.final.timer`);
      });
    });
  }

  describe('special landings', () => {
    for (const [kind, tr] of Object.entries(fx.special_landings ?? {})) {
      if (!tr.present) {
        it(`${kind}: no such tile exists in any level`, () => expect(tr.present).toBe(false));
        continue;
      }
      const { snaps } = replay(tr);
      for (const s of tr.snapshots) {
        it(`${kind} on ${tr.level}: tick ${s.tick} state matches upstream`, () => {
          const state = snaps.get(s.tick);
          expect(state, `no TS snapshot at tick ${s.tick}`).toBeDefined();
          compareState(s.state, state!, `${kind}@${s.tick}`);
        });
      }
    }
  });

  describe('centerview', () => {
    for (const [k, c] of (fx.centerview_cases ?? []).entries()) {
      it(`case ${k} (${c.level}, ${c.state.on_surface || 'airborne'}): View and gfx_slope match upstream`, () => {
        const data = allLevels.find((l) => l.name === c.level);
        expect(data, `port has no level named ${c.level}`).toBeDefined();
        // The oracle resets min_gfx_slope to +90 deg before each case and keeps
        // the timestamp's own gfx_slope / last_draw.
        const res = computeCenterview(
          toPlayerState(c.state),
          data,
          Math.PI / 2,
          c.state.gfx_slope,
          c.state.last_draw,
        );
        expectMatClose(res.view, c.View, TOL.iterative, 'View');
        expectClose(res.gfxSlope, c.gfx_slope, TOL.iterative, 'gfx_slope');
      });
    }
  });
});
