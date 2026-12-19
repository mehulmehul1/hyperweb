/**
 * Upstream-parity: levels, surfaces, colors.
 *
 * Compares src/data + src/game/LevelInstance against levels-and-surfaces.json,
 * produced by the real HyperRogue 13.1l C++ code (tools/upstream-fixtures).
 */

import { describe, expect, it } from 'vitest';

import levelsRaw from '../../__fixtures__/nilrider-upstream/levels-and-surfaces.json?raw';

import { TOL, expectClose, expectHpClose, expectMatClose, parseFixture } from './_helpers';
import { allLevels } from '../../data/levels';
import type { LevelData } from '../../data/levels';
import { bcols, submaps } from '../../data/colors';
import { LevelInstance } from '../../game/LevelInstance';
import type { hyperpoint } from '../../math/hyperpoint';

// ─── Fixture shape ─────────────────────────────────────────────────────────

type Hp = [number, number, number, number];

interface StartOut {
  where: Hp;
  heading_angle: number;
  vel: number;
  t: number;
  timer: number;
  on_surface: string;
  sstime: number;
  last_tramp: number;
  collected_triangles: number;
  goals: number;
  failed: number;
}

interface LevelOut {
  name: string;
  hotkey: string;
  flags: number;
  stars_needed: number;
  minx: number;
  miny: number;
  maxx: number;
  maxy: number;
  startx: number;
  starty: number;
  scale: number;
  real_minx?: number;
  real_miny?: number;
  real_maxx?: number;
  real_maxy?: number;
  rows: number;
  cols: number;
  map_tiles: string[];
  statues: { T: number[][]; T_C0: Hp; shape: string; color: number }[];
  triangles: { x: number; y: number; which: string; where: Hp; colors: number[] }[];
  start: StartOut;
  goals: {
    color: number;
    desc: string;
    achievement_name: string;
    leaderboard_name: string;
    sa: { t: number; sa: number }[];
    check_rev0?: { rev: number; result: number };
    check_rev1?: { rev: number; result: number };
  }[];
  grid: {
    mapx: number;
    mapy: number;
    point: Hp;
    surface: number;
    get_xy_f: number[];
    get_xy_i: number[];
    mapchar: string;
    safe_alt: number;
  }[];
  surface_at_origin: number;
  surface_at_start: number;
  sublevels: {
    name: string;
    initialized: boolean;
    scale: number;
    statues_count: number;
    goals_count: number;
    surface_at_origin: number;
    start: StartOut;
    triangles_left: number;
    rows: number;
    cols: number;
    map_tiles: string[];
  }[];
}

interface LevelsFixture {
  meta: Record<string, number | string>;
  colors: { bcols: Record<string, { value: number; hex: string }>; submaps: Record<string, string[]> };
  levels: LevelOut[];
}

const fx = parseFixture<LevelsFixture>(levelsRaw, 'levels-and-surfaces.json');

const instances = new Map<string, LevelInstance>();

/** Initialize (once) and return the LevelInstance for a level name. */
function inst(name: string): LevelInstance | undefined {
  const cached = instances.get(name);
  if (cached) return cached;
  const data = allLevels.find((l: LevelData) => l.name === name);
  if (!data) return undefined;
  const i = new LevelInstance(data);
  i.init();
  instances.set(name, i);
  return i;
}

function hex(v: number): string {
  return (v >>> 0).toString(16).padStart(8, '0');
}

// ─── Tests ─────────────────────────────────────────────────────────────────

describe('upstream parity: levels', () => {
  describe('meta', () => {
    it('the port defines the same number of levels', () => {
      expect(allLevels.length).toBe(fx.meta.levels);
    });
  });

  describe('colors', () => {
    for (const [ch, up] of Object.entries(fx.colors.bcols)) {
      it(`bcols[${JSON.stringify(ch)}] matches upstream color_t 0x${up.hex}`, () => {
        const ts = bcols[ch];
        expect(ts, `bcols has no entry for ${JSON.stringify(ch)}`).toBeTypeOf('number');
        expect(hex(ts), `bcols[${JSON.stringify(ch)}]`).toBe(up.hex);
      });
    }

    for (const [ch, rows] of Object.entries(fx.colors.submaps)) {
      it(`submaps[${JSON.stringify(ch)}] has upstream's 16 rows and widths`, () => {
        const ts = submaps[ch];
        expect(ts, `submaps has no entry for ${JSON.stringify(ch)}`).toBeDefined();
        expect(ts.length).toBe(rows.length);
        for (let i = 0; i < rows.length; i++) {
          expect(ts[i], `submaps[${JSON.stringify(ch)}][${i}]`).toBe(rows[i]);
        }
      });
    }
  });

  describe('level metadata', () => {
    for (const L of fx.levels) {
      it(`${L.name}: static definition matches upstream`, () => {
        const data = allLevels.find((l: LevelData) => l.name === L.name);
        expect(data, `port has no level named ${L.name}`).toBeDefined();
        expect(data!.hotkey).toBe(L.hotkey);
        expect(data!.flags).toBe(L.flags); // upstream Flag(n) = 1 << n
        expect(data!.starsNeeded).toBe(L.stars_needed);
        expectClose(data!.minx, L.minx, TOL.exact, 'minx');
        expectClose(data!.miny, L.miny, TOL.exact, 'miny');
        expectClose(data!.maxx, L.maxx, TOL.exact, 'maxx');
        expectClose(data!.maxy, L.maxy, TOL.exact, 'maxy');
        expectClose(data!.startX, L.startx, TOL.exact, 'startx');
        expectClose(data!.startY, L.starty, TOL.exact, 'starty');
        expect(data!.mapTiles.length).toBe(L.rows);
        for (let y = 0; y < L.rows; y++) expect(data!.mapTiles[y]).toBe(L.map_tiles[y]);
      });
    }
  });

  describe('level instances', () => {
    for (const L of fx.levels) {
      it(`${L.name}: init() metadata matches upstream`, () => {
        const i = inst(L.name);
        expect(i, `could not instantiate ${L.name}`).toBeDefined();
        expectClose(i!.scale, L.scale, TOL.exact, 'scale');
        // Real bounds need init_shapes(); a full-mesh run aborts with
        // std::bad_alloc, so the fixture carries them only for a targeted run.
        if (L.real_minx !== undefined) {
          expectClose(i!.realMinX, L.real_minx, TOL.iterative, 'real_minx');
          expectClose(i!.realMinY, L.real_miny!, TOL.iterative, 'real_miny');
          expectClose(i!.realMaxX, L.real_maxx!, TOL.iterative, 'real_maxx');
          expectClose(i!.realMaxY, L.real_maxy!, TOL.iterative, 'real_maxy');
        }
      });

      it(`${L.name}: statues match upstream`, () => {
        const i = inst(L.name)!;
        expect(i.statues.length).toBe(L.statues.length);
        for (let k = 0; k < L.statues.length; k++) {
          const up = L.statues[k];
          const ts = i.statues[k];
          expect(ts.shape, `statue ${k} shape (upstream ${up.shape})`).toBe(
            up.shape === 'shBall' ? 1 : 0,
          );
          expect(ts.col >>> 0, `statue ${k} color`).toBe(up.color >>> 0);
          expectMatClose(ts.T, up.T, TOL.exact, `statue ${k} T`);
          expectHpClose(
            [
              ts.T[0][3],
              ts.T[1][3],
              ts.T[2][3],
              ts.T[3][3],
            ] as hyperpoint,
            up.T_C0,
            TOL.exact,
            `statue ${k} T*C0`,
          );
        }
      });

      it(`${L.name}: triangles match upstream (order, positions, colors)`, () => {
        const i = inst(L.name)!;
        expect(i.triangles.length).toBe(L.triangles.length);
        for (let k = 0; k < L.triangles.length; k++) {
          const up = L.triangles[k];
          const ts = i.triangles[k];
          expect(ts.x, `triangle ${k} x`).toBe(up.x);
          expect(ts.y, `triangle ${k} y`).toBe(up.y);
          expect(ts.which.data.name, `triangle ${k} which`).toBe(up.which);
          expectHpClose(ts.where, up.where, TOL.iterative, `triangle ${k} where`);
          for (let c = 0; c < 7; c++) {
            // colors are 32-bit packed values; compare as unsigned hex so a
            // byte-order divergence reads clearly in the failure message
            expect(
              (ts.colors[c] >>> 0).toString(16).padStart(8, '0'),
              `triangle ${k} color ${c}`,
            ).toBe((up.colors[c] >>> 0).toString(16).padStart(8, '0'));
          }
        }
      });

      it(`${L.name}: start timestamp matches upstream`, () => {
        const i = inst(L.name)!;
        const p = i.start;
        const up = L.start;
        expectHpClose(p.position, up.where, TOL.iterative, 'start.where');
        expectClose(p.headingAngle, up.heading_angle, TOL.iterative, 'start.heading_angle');
        expectClose(p.vel, up.vel, TOL.iterative, 'start.vel');
        expectClose(p.t, up.t, TOL.exact, 'start.t');
        expectClose(p.timer, up.timer, TOL.exact, 'start.timer');
        expect(p.onSurface, 'start.on_surface').toBe(true);
        expectClose(p.sstime, up.sstime, TOL.exact, 'start.sstime');
        expectClose(p.lastTramp ?? 0, up.last_tramp, TOL.exact, 'start.last_tramp');
        expect(p.collectedTriangles).toBe(up.collected_triangles);
        expect(p.goals).toBe(up.goals);
        expect(p.failed).toBe(up.failed);
      });

      it(`${L.name}: goals match upstream`, () => {
        const i = inst(L.name)!;
        const data = i.data;
        expect(data.goals.length).toBe(L.goals.length);
        for (let g = 0; g < L.goals.length; g++) {
          const up = L.goals[g];
          const ts = data.goals[g];
          expect(ts.color, `goal ${g} color`).toBe(up.color);
          expect(ts.desc, `goal ${g} desc`).toBe(up.desc);
          expect(ts.achievementName, `goal ${g} achievement`).toBe(up.achievement_name);
          expect(ts.leaderboardName, `goal ${g} leaderboard`).toBe(up.leaderboard_name);
          for (const s of up.sa) {
            expectClose(ts.sa(s.t), s.sa, TOL.exact, `goal ${g} sa(${s.t})`);
          }
        }
      });

      it(`${L.name}: mappt / get_xy / mapchar / safe_alt / surface agree on a grid`, () => {
        const i = inst(L.name)!;
        for (const p of L.grid) {
          const h = i.mappt(p.mapx, p.mapy, 1);
          expectHpClose(h, p.point, TOL.iterative, `mappt(${p.mapx},${p.mapy})`);
          expectClose(i.data.surface(h), p.surface, TOL.iterative, 'surface');
          const xyf = i.get_xy_f(h);
          expectClose(xyf[0], p.get_xy_f[0], TOL.iterative, 'get_xy_f x');
          expectClose(xyf[1], p.get_xy_f[1], TOL.iterative, 'get_xy_f y');
          const xyi = i.get_xy_i(h);
          // get_xy_i is floor(get_xy_f): the fixture samples exact tile
          // boundaries, where an 80-bit vs 64-bit rounding difference decides
          // which side of the boundary you land on. Inside a tile the index
          // must match exactly.
          const onBoundary =
            Math.abs(xyf[0] - Math.round(xyf[0])) < 1e-9 ||
            Math.abs(xyf[1] - Math.round(xyf[1])) < 1e-9;
          for (const axis of [0, 1] as const) {
            const up = p.get_xy_i[axis];
            if (onBoundary) {
              expect(Math.abs(xyi[axis] - up), `get_xy_i[${axis}] near a tile boundary`).toBeLessThanOrEqual(1);
            } else {
              expect(xyi[axis], `get_xy_i[${axis}]`).toBe(up);
            }
          }
          expect(i.mapchar(h), 'mapchar').toBe(p.mapchar);
          expectClose(i.safe_alt(h), p.safe_alt, TOL.iterative, 'safe_alt');
        }
      });

      it(`${L.name}: surface at origin and at start`, () => {
        const i = inst(L.name)!;
        expectClose(i.data.surface([0, 0, 0, 1]), L.surface_at_origin, TOL.iterative, 'surface(origin)');
        expectClose(i.data.surface(i.start.position), L.surface_at_start, TOL.iterative, 'surface(start)');
      });

      if (L.sublevels.length) {
        it(`${L.name}: sublevels match upstream`, () => {
          const i = inst(L.name)!;
          expect(i.sublevels.length).toBe(L.sublevels.length);
          for (let k = 0; k < L.sublevels.length; k++) {
            const up = L.sublevels[k];
            const ts = i.sublevels[k];
            expect(ts.data.name, `sublevel ${k} name`).toBe(up.name);
            expect(ts.data.mapTiles, `sublevel ${k} map`).toEqual(up.map_tiles);
            expectClose(ts.data.surface([0, 0, 0, 1]), up.surface_at_origin, TOL.iterative, 'sublevel surface(origin)');
            // upstream calls init() on every sublevel (level.cpp:454-458)
            expect(ts.start, `sublevel ${k} was never init()ed`).toBeDefined();
            if (ts.start) expectHpClose(ts.start.position, up.start.where, TOL.iterative, 'sublevel start');
          }
        });

        // Proof that the sublevel actually ran init(): upstream init()s each
        // sublevel and then MOVES its triangles into the parent's list
        // (level.cpp:454-458), so triangles.size() is 0 afterwards.
        for (let k = 0; k < L.sublevels.length; k++) {
          const up = L.sublevels[k];
          it(`${L.name}: sublevel ${up.name} ran init() (counters match upstream)`, () => {
            const i = inst(L.name)!;
            const ts = i.sublevels[k];
            expect(ts.data.name, `sublevel ${k} name`).toBe(up.name);
            expect(ts.initialized, 'initialized').toBe(up.initialized);
            expectClose(ts.scale, up.scale, TOL.exact, 'scale');
            expect(ts.statues.length, 'statues.size()').toBe(up.statues_count);
            expect(ts.data.goals.length, 'goals.size()').toBe(up.goals_count);
            expect(ts.triangles.length, 'triangles.size() after the parent merged them').toBe(
              up.triangles_left,
            );
            expect(ts.data.mapTiles.length, 'map_tiles rows').toBe(up.rows);
            expect(ts.data.mapTiles[0].length, 'map_tiles cols').toBe(up.cols);
          });
        }
      }
    }
  });
});
