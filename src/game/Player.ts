/**
 * Player — 1-to-1 exact port of Nil Rider timestamp.cpp physics engine.
 *
 * References:
 *   - timestamp.cpp: tick(), check_crashes(), out_of_surface(), be_consistent()
 *   - level.cpp: get_xy_f(), mapchar()
 *   - nilrider.cpp: turn() steering sensitivity (aimspeed_key_x)
 */

import type { hyperpoint } from '../math/hyperpoint';
import type { InputState, PlayerState } from './types';
import type { LevelData } from '../data/levels';
import { nrlPolar, nrlOrder, nrlSwapTriangleOrder, nrlJumping } from '../data/levels';
import {
  point30,
  point31,
  hypot_d,
  dot_d,
  gpushxto0,
  rgpushxto0,
  mat_mul,
  binsearch,
  lerp,
  ilerp,
  gmod,
  cyclefix,
  TAU,
  M_PI,
} from '../math/operations';
import { geodesic_step } from '../math/nil-geometry';
import { eGoalResult } from '../data/goals';
import type { CheckerParam } from '../data/goals';

/** Ticks per second — matches C++ tps = 1000 */
export const TPS = 1000;

/** Gravity acceleration (units/s²) — matches C++ gravity = 1/16. */
const GRAVITY = 1 / 16;

/** Slope epsilon — matches C++ slope_eps = 0.01 */
const SLOPE_EPS = 0.01;

/** Wheel radius — matches C++ whrad = 0.05 */
const WHEEL_RADIUS = 0.05;

/** Steering sensitivity speed — matches C++ aimspeed_key_x = 1.0 */
const AIMSPEED_KEY_X = 1.0;

/** Heading unit conversions for replay consistency */
const H_UNITS = 360 * 60 * 60;
const H_MUL = H_UNITS / (2 * Math.PI);

function heading_to_int(a: number): number {
  a = a * H_MUL;
  let ai = Math.floor(a + 0.5);
  ai = gmod(ai, H_UNITS);
  return ai;
}

function int_to_heading(a: number): number {
  return a / H_MUL;
}

/** Vector subtraction: a - b */
function hSub(a: hyperpoint, b: hyperpoint): hyperpoint {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]];
}

/** Vector addition: a + b */
function hAdd(a: hyperpoint, b: hyperpoint): hyperpoint {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]];
}

/** Vector scale: a * s */
function hScale(a: hyperpoint, s: number): hyperpoint {
  return [a[0] * s, a[1] * s, a[2] * s, a[3] * s];
}

/** Vector lerp */
function hLerp(a: hyperpoint, b: hyperpoint, t: number): hyperpoint {
  return [
    lerp(a[0], b[0], t),
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t),
    lerp(a[3], b[3], t),
  ];
}

export class Player {
  position: hyperpoint = [0, 0, 0, 1];
  headingAngle = 0;
  vel = 0;
  circpos = 0;
  slope = 0;
  chgSlope = 0;
  gfxSlope = 0;
  onSurfaceLevel: string = '';
  sstime = -100;
  flyvel: hyperpoint = [0, 0, 0, 0];
  circvel = 0;
  lastDraw = 0;
  timer = 0;
  collectedTriangles = 0;
  goals = 0;
  failed = 0;
  t = 0;
  onSurface = true;

  /** Level ref the player is currently on (C++ `level *on_surface`) — set at load */
  onSurfaceData: LevelData | null = null;

  /**
   * Runtime sublevels (C++ `level::sublevels`) — set by the game layer from
   * LevelInstance after init() (e.g. the four floors of Multi-floor). The
   * static LevelData.subLevels stays empty because runtime sublevels carry
   * modified tiles/surfaces created in LevelInstance.init().
   * Only consulted for the ROOT level (C++ sublevels are created with an
   * empty sublevels list of their own — level.cpp:349).
   */
  private runtimeSubLevels_: LevelData[] = [];

  get runtimeSubLevels(): LevelData[] {
    return this.runtimeSubLevels_;
  }

  set runtimeSubLevels(subs: LevelData[]) {
    this.runtimeSubLevels_ = subs;
    this.mergedTriCache = null; // merged list may now include sublevel triangles
  }

  /** The root LevelData this player was loaded on (loadLevel). */
  private rootLevelData: LevelData | null = null;

  /** Per-goal success times (C++ goal.score, persisted on the level, not rolled back by rewind) */
  goalTimes: number[] = [];

  prevPosition: hyperpoint = [0, 0, 0, 1];
  prevFlyvel: hyperpoint = [0, 0, 0, 0];
  refDir: hyperpoint = [1, 0, 0, 0];
  prevVelocity: hyperpoint = [0, 0, 0, 0];
  reversals = 0;
  lastTramp = -100;
  trampHead = 0;

  private history: PlayerState[] = [];

  /**
   * Convert ASCII map coordinates to Heisenberg coordinates.
   * Matches C++ level::mappt (level.cpp:484).
   */
  mappt(level: LevelData, x: number, y: number, s = 1): hyperpoint {
    if (!level.mapTiles || level.mapTiles.length === 0) {
      const h: hyperpoint = [x, y, 0, 1];
      h[2] = level.surface(h);
      return h;
    }
    const tY = level.mapTiles.length;
    const tX = level.mapTiles[0].length;
    x /= s;
    y /= s;
    let h0 = lerp(level.minx, level.maxx, x / tX);
    let h1 = lerp(level.miny, level.maxy, y / tY);
    if (level.flags & nrlPolar) {
      const phi = h0;
      const r = h1;
      h0 = r * Math.sin(phi);
      h1 = r * Math.cos(phi);
    }
    const h: hyperpoint = [h0, h1, 0, 1];
    h[2] = level.surface(h);
    return h;
  }

  loadLevel(level: LevelData): void {
    this.rootLevelData = level;
    // Exact C++ start.where = mappt(startx + .5, starty + .5, 1)
    this.position = this.mappt(level, level.startX + 0.5, level.startY + 0.5, 1);
    this.headingAngle = 0;
    this.vel = 0;
    this.circpos = 0;
    this.slope = 0;
    this.chgSlope = 0;
    this.gfxSlope = 0;
    this.onSurfaceLevel = level.name;
    this.sstime = -100;
    this.flyvel = point30(0, 0, 0);
    this.circvel = 0;
    this.lastDraw = 0;
    this.timer = 0;
    this.collectedTriangles = 0;
    this.goals = 0;
    this.failed = 0;
    this.t = 0;
    this.onSurface = true;
    this.onSurfaceData = level;
    this.goalTimes = [];
    this.reversals = 0;
    this.lastTramp = -100;
    this.trampHead = 0;
    this.prevVelocity = point30(0, 0, 0);
    this.history = [];

    // Start facing search matching C++ level.cpp:433-441
    const degree = Math.PI / 180;
    let steps = 0;
    for (const b of [true, false]) {
      while (true) {
        const c = new Player();
        c.applyState(this.getState());
        if (c.tick(level, 1 / TPS) === b) break;
        this.headingAngle -= degree;
        steps++;
        if (steps > 1080) break;
      }
      if (steps > 1080) break;
    }

    this.history.push(this.getState());
  }

  be_consistent(): void {
    this.headingAngle = int_to_heading(heading_to_int(this.headingAngle));
  }

  /**
   * Get 2D tile coordinates matching C++ level::get_xy_f.
   */
  get_xy_f(level: LevelData, h: hyperpoint): [number, number] {
    let h0 = h[0];
    let h1 = h[1];
    if (level.flags & nrlPolar) {
      h0 = Math.atan2(h[0], h[1]);
      h1 = Math.hypot(h[0], h[1]);
      const bar = (level.minx + level.maxx) / 2;
      h0 = cyclefix(h0, bar);
    }
    const tY = level.mapTiles.length;
    const tX = level.mapTiles[0].length;
    const rtx = ilerp(level.minx, level.maxx, h0) * tX;
    const rty = ilerp(level.miny, level.maxy, h1) * tY;
    return [rtx, rty];
  }

  /**
   * Get integer tile coordinates matching C++ level::get_xy_i.
   */
  get_xy_i(level: LevelData, h: hyperpoint): [number, number] {
    const [rtx, rty] = this.get_xy_f(level, h);
    return [Math.floor(rtx), Math.floor(rty)];
  }

  /**
   * Get tile character matching C++ level::mapchar.
   */
  mapchar(level: LevelData, h: hyperpoint): string {
    if (!level.mapTiles || level.mapTiles.length === 0) return '!';
    const [rtx, rty] = this.get_xy_f(level, h);
    const x = Math.floor(rtx);
    const y = Math.floor(rty);
    const tY = level.mapTiles.length;
    const tX = level.mapTiles[0].length;
    if (x < 0 || y < 0 || x >= tX || y >= tY) return '!';
    return level.mapTiles[y][x];
  }

  /**
   * Get tile character at integer tile coordinates (C++ mapchar(x, y) overload).
   */
  mapcharAt(level: LevelData, x: number, y: number): string {
    const tY = level.mapTiles.length;
    const tX = level.mapTiles[0].length;
    if (x < 0 || y < 0 || x >= tX || y >= tY) return '!';
    return level.mapTiles[y][x];
  }

  /**
   * Check if position is out of surface bounds or on void ('!') tile.
   * Matches C++ timestamp::out_of_surface.
   */
  out_of_surface(level: LevelData, h: hyperpoint): boolean {
    return this.mapchar(level, h) === '!';
  }

  /**
   * Compute slope at current position + heading angle using Nil geometry.
   * Matches C++ timestamp::tick slope calculation.
   */
  private computeSlopeAt(surfaceFn: (h: hyperpoint) => number): number {
    const eps = SLOPE_EPS;
    const wnext: hyperpoint = [
      this.position[0] + Math.cos(this.headingAngle) * eps,
      this.position[1] + Math.sin(this.headingAngle) * eps,
      0,
      1,
    ];
    wnext[2] = surfaceFn(wnext);

    const relative = mat_mul(gpushxto0(this.position), wnext);
    return Math.atan2(relative[2], eps);
  }

  /**
   * Main per-frame update called by GameStateManager.
   * Applies user input steering and runs sub-millisecond tick loop matching C++ turn().
   */
  update(input: InputState, dt: number, level: LevelData): void {
    dt = Math.min(dt, 0.05);

    this.prevPosition = [...this.position] as hyperpoint;
    this.prevFlyvel = [...this.flyvel] as hyperpoint;

    // Fine control modifier (Shift / Ctrl)
    const mul = input.fineControl ? 0.2 : 1.0;

    // Steering input modifies heading angle (matching C++ turn())
    if (input.left) this.headingAngle += AIMSPEED_KEY_X * mul * dt;
    if (input.right) this.headingAngle -= AIMSPEED_KEY_X * mul * dt;

    // Camera pitch input
    if (input.cameraUp) this.gfxSlope += AIMSPEED_KEY_X * mul * dt;
    if (input.cameraDown) this.gfxSlope -= AIMSPEED_KEY_X * mul * dt;
    this.gfxSlope = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.gfxSlope));

    // Time Rewind ('B' key)
    if (input.reverseTime) {
      if (this.history.length > 1) {
        this.history.pop();
        const prev = this.history[this.history.length - 1];
        this.applyState(prev);
      }
      this.reversals++;
      return;
    }

    // Sub-millisecond tick loop (matches C++: for(int i=0; i<delta; i++) tick(1/1000))
    const deltaMs = Math.max(1, Math.round(dt * 1000));
    const timePerTick = 1 / TPS;

    for (let i = 0; i < deltaMs; i++) {
      this.history.push(this.getState());
      this.be_consistent();

      const ok = this.tick(level, timePerTick);
      if (!ok) {
        this.history.pop();
        break;
      }
    }
  }

  /**
   * Single simulation tick — 1-to-1 port of C++ timestamp::tick(level*, time_left).
   */
  tick(level: LevelData, time_left: number): boolean {
    if (this.flyvel[2] === -147) return false; // CRASHED_FROM_BELOW

    // C++: if(on_surface && !collect(lev)) return false; — roadblocks stop the player
    if (this.onSurface && !this.collect(level)) return false;

    const eps = SLOPE_EPS;

    if (this.onSurface) {
      const wnext: hyperpoint = [
        this.position[0] + Math.cos(this.headingAngle) * eps,
        this.position[1] + Math.sin(this.headingAngle) * eps,
        0,
        1,
      ];
      wnext[2] = level.surface(wnext);

      const relative = mat_mul(gpushxto0(this.position), wnext);
      this.slope = Math.atan2(relative[2], eps);

      if (this.out_of_surface(level, this.position)) {
        this.onSurface = false;
        this.sstime = this.timer;
        this.chgSlope = this.gfxSlope;
        const hLen = hypot_d(3, relative);
        if (hLen > 0) {
          this.flyvel = [
            (relative[0] * this.vel) / hLen,
            (relative[1] * this.vel) / hLen,
            (relative[2] * this.vel) / hLen,
            0,
          ];
        } else {
          this.flyvel = point30(0, 0, 0);
        }
      }
    }

    this.timer += time_left;

    if (this.onSurface) {
      const ovel = this.vel;

      this.vel -= Math.sin(this.slope) * GRAVITY * time_left;
      if (this.vel < 0) {
        this.vel = 0;
        if (ovel === 0) return false;
      }

      const mvel = (this.vel + ovel) / 2;
      this.position[0] += Math.cos(this.headingAngle) * mvel * Math.cos(this.slope) * time_left;
      this.position[1] += Math.sin(this.headingAngle) * mvel * Math.cos(this.slope) * time_left;
      this.position[2] = level.surface(this.position);
      this.circvel = mvel / WHEEL_RADIUS;
    } else {
      const owhere = [...this.position] as hyperpoint;
      const oflyvel = [...this.flyvel] as hyperpoint;

      this.flyvel = mat_mul(rgpushxto0(this.position), this.flyvel);
      this.flyvel[2] -= (GRAVITY * time_left) / 2;

      // Scale velocity by time_left for geodesic RK4 step
      this.flyvel[0] *= time_left;
      this.flyvel[1] *= time_left;
      this.flyvel[2] *= time_left;

      geodesic_step(this.position, this.flyvel);

      this.flyvel[0] /= time_left;
      this.flyvel[1] /= time_left;
      this.flyvel[2] /= time_left;

      this.flyvel[2] -= (GRAVITY * time_left) / 2;

      const mflyvel: hyperpoint = [
        (this.flyvel[0] + oflyvel[0]) / 2,
        (this.flyvel[1] + oflyvel[1]) / 2,
        (this.flyvel[2] + oflyvel[2]) / 2,
        0,
      ];

      let newHeadingAngle = Math.atan2(mflyvel[1], mflyvel[0]);
      if (this.timer >= this.lastTramp + 0.5) {
        this.headingAngle = newHeadingAngle;
      } else {
        while (newHeadingAngle < this.headingAngle - M_PI) newHeadingAngle += TAU;
        while (newHeadingAngle > this.headingAngle + M_PI) newHeadingAngle -= TAU;
        const tRatio = ilerp(this.timer - time_left, this.lastTramp + 0.5, this.timer);
        this.headingAngle = lerp(this.headingAngle, newHeadingAngle, tRatio);
      }

      this.flyvel = mat_mul(gpushxto0(this.position), this.flyvel);
      const mflyLocal = mat_mul(gpushxto0(this.position), mflyvel);
      this.slope = Math.atan2(mflyLocal[2], hypot_d(2, mflyLocal));

      this.vel = hypot_d(3, this.flyvel);

      if (this.check_crashes_rec(level, level, owhere, oflyvel, time_left)) return false;
    }

    this.circpos += this.circvel * time_left;
    return true;
  }

  /**
   * Check crashes recursive matching C++ timestamp::check_crashes_rec.
   * C++ timestamp.cpp:290-294 — ONE level deep: check the level, then each
   * direct sublevel via check_crashes (NOT recursive descent).
   */
  check_crashes_rec(
    mainlev: LevelData,
    lev: LevelData,
    owhere: hyperpoint,
    oflyvel: hyperpoint,
    time_left: number,
  ): boolean {
    if (this.check_crashes(mainlev, lev, owhere, oflyvel, time_left)) return true;
    // C++: for(auto s: l->sublevels) if(check_crashes(ml, s, ...)) return true;
    for (const s of this.subLevelsOf(lev)) {
      if (this.check_crashes(mainlev, s, owhere, oflyvel, time_left)) return true;
    }
    return false;
  }

  /**
   * Check crashes and surface landings matching C++ timestamp::check_crashes.
   */
  check_crashes(
    mainlev: LevelData,
    lev: LevelData,
    owhere: hyperpoint,
    oflyvel: hyperpoint,
    time_left: number,
  ): boolean {
    const oz = lev.surface(owhere);
    const z = lev.surface(this.position);

    // Hit surface ceiling from below
    if (owhere[2] < oz && this.position[2] >= z) {
      const ch = this.mapchar(lev, this.position);
      if (ch !== '!') {
        this.flyvel[2] = -147; // CRASHED_FROM_BELOW
        return true;
      }
    }

    // Landed on surface from above
    if (owhere[2] > oz && this.position[2] <= z) {
      const ch = this.mapchar(lev, this.position);
      if (ch === '!') return false;

      // C++ uses the default 200 iterations (hyper.h:933); float64 doubles hit
      // the break condition after ~52, so 60 reproduces upstream resolution
      // (a lower value would quantize the landing fraction `part`).
      const part = binsearch(
        0,
        1,
        (p: number) => {
          const h = hLerp(owhere, this.position, p);
          return h[2] < lev.surface(h);
        },
        60,
      );

      this.timer -= time_left * (1 - part);
      this.position = hLerp(owhere, this.position, part);
      this.flyvel = hLerp(oflyvel, this.flyvel, part);

      // Compute surface tangent vectors dx, dy, dz matching C++
      const wPush = rgpushxto0(this.position);
      const wInv = gpushxto0(this.position);

      const ptDx = mat_mul(wPush, point31(SLOPE_EPS, 0, 0));
      ptDx[2] = lev.surface(ptDx);
      let dx = mat_mul(wInv, ptDx);

      const ptDy = mat_mul(wPush, point31(0, SLOPE_EPS, 0));
      ptDy[2] = lev.surface(ptDy);
      let dy = mat_mul(wInv, ptDy);

      let dz: hyperpoint = point30(0, 0, SLOPE_EPS);

      // Orthonormalize dx, dy, dz (Gram-Schmidt)
      const lenDx = hypot_d(3, dx);
      if (lenDx > 0) dx = hScale(dx, 1 / lenDx);

      // DEVIATION (documented): upstream timestamp.cpp:257 reads
      //   dy = dy - dot_d(3, dx, dy) * dy;   // projects dy onto itself — no-op
      // which is an upstream typo (the Gram-Schmidt term should multiply dx).
      // We implement the intended orthogonalization; the numeric difference
      // only affects crash-bounce direction on non-orthogonal slopes.
      dy = hSub(dy, hScale(dx, dot_d(3, dx, dy)));
      const lenDy = hypot_d(3, dy);
      if (lenDy > 0) dy = hScale(dy, 1 / lenDy);

      dz = hSub(dz, hScale(dx, dot_d(3, dx, dz)));
      dz = hSub(dz, hScale(dy, dot_d(3, dy, dz)));
      const lenDz = hypot_d(3, dz);
      if (lenDz > 0) dz = hScale(dz, 1 / lenDz);
      dz[3] = 0;

      if (ch === 'T') {
        // Trampoline: reflect off dz
        const dotVal = dot_d(3, this.flyvel, dz);
        this.flyvel = hSub(this.flyvel, hScale(dz, dotVal * 2));
        this.position[2] = lev.surface(this.position) + 1e-4;
        this.lastTramp = this.timer;
        this.trampHead = this.headingAngle;
      } else if (ch === 'V') {
        // Velocity converter
        this.vel = hypot_d(3, this.flyvel);
        this.onSurface = true;
        // C++ timestamp.cpp:271-275: on_surface = lev
        this.onSurfaceData = lev;
        this.onSurfaceLevel = lev.name;
      } else {
        // Normal surface landing (energy waste)
        const dotVal = dot_d(3, this.flyvel, dz);
        this.flyvel = hSub(this.flyvel, hScale(dz, dotVal));
        this.vel = hypot_d(3, this.flyvel);
        this.onSurface = true;
        // C++ timestamp.cpp:277-282: on_surface = lev
        this.onSurfaceData = lev;
        this.onSurfaceLevel = lev.name;
      }

      if (part === 1) return false;
      return !this.tick(mainlev, time_left * (1 - part));
    }

    return false;
  }

  /**
   * Collect triangles and evaluate goals while on a surface.
   * 1-to-1 port of C++ timestamp::collect(level *lev).
   *
   * Tile lookup uses the on-surface level (C++ on_surface->get_xy_i /
   * on_surface->mapchar); triangle indices and goals come from the main level (lev).
   * Returns false on a roadblock ('r' tile), which aborts the tick.
   */
  collect(level: LevelData): boolean {
    const surf = this.onSurfaceData ?? level;
    const [ix, iy] = this.get_xy_i(surf, this.position);
    const ch = this.mapcharAt(surf, ix, iy);

    // Roadblock: 'r' tiles stop the player (C++: if(ch == 'r') return false)
    if (ch === 'r') return false;

    // Triangle pickup: exact tile match (C++: t.which == on_surface && t.x == xy.first && t.y == xy.second)
    // Bit index follows lev->triangles order = C++-combined list (parent row-major
    // scan → nrlSwapTriangleOrder sort → nrlOrder sort → sublevel append).
    // For flags:0 levels without sublevels this is exactly the row-major '*' scan.
    if (ch === '*') {
      const tris = this.orderedTriangles(level);
      for (let i = 0; i < tris.length; i++) {
        const t = tris[i];
        if (t.which !== surf) continue; // C++: t.which != on_surface
        if (t.x === ix && t.y === iy) {
          this.collectedTriangles |= 1 << i; // C++: collected_triangles |= (1<<i)
          break;
        }
      }
    }

    // Goal evaluation (C++: for(auto &g: lev->goals) if(!(failed & gid) && !(goals & gid)) ...)
    // C++ `all()` tests collected_triangles against isize(lev->triangles)-1, where
    // lev->triangles is the MERGED list (parent + sublevels, level.cpp:454-458).
    // Counting '*' in the parent map only would let levels like Multi-floor
    // (0 parent triangles, 4 sublevel triangles) satisfy all() at start.
    const triCount = this.mergedTriangleCount(level);
    const param: CheckerParam = {
      t: {
        timer: this.timer,
        collected_triangles: this.collectedTriangles,
        vel: this.vel,
        on_surface: true,
        where: [...this.position] as [number, number, number, number],
      },
      l: { triangles: new Array(triCount) },
      rev: this.reversals,
    };
    for (let i = 0; i < level.goals.length; i++) {
      if (this.failed & (1 << i)) continue;
      if (this.goals & (1 << i)) continue;
      const r = level.goals[i].check(param);
      if (r === eGoalResult.grFailed) {
        this.failed |= 1 << i;
      } else if (r === eGoalResult.grSuccess) {
        this.goals |= 1 << i;
        // C++ timestamp.cpp:106-108:
        //   score = timer; if(lev->flags & nrlJumping) score = -where[0];
        let score = this.timer;
        if (level.flags & nrlJumping) score = -this.position[0];
        this.goalTimes[i] = score;
        // C++ timestamp.cpp:109-115 — records + save side effects are owned by
        // LevelInstance (which holds records[2] and currentScore); the runtime
        // Player path mirrors the score into goalTimes for display/ghost use.
        this.recordGoal?.(i, score, level);
      }
    }

    return true;
  }

  /** Cache for mergedTriangleCount — orderedTriangles is deterministic per LevelData. */
  private mergedTriCache: { level: LevelData; count: number } | null = null;

  /**
   * Sublevels visible to simulation: the static list when present, otherwise
   * the runtime list injected by the game layer — but only for the ROOT level
   * (a sublevel's own sublevel list is empty in C++, level.cpp:349).
   */
  private subLevelsOf(level: LevelData): LevelData[] {
    if (level.subLevels.length) return level.subLevels;
    if (level === this.rootLevelData) return this.runtimeSubLevels_;
    return [];
  }

  /**
   * Total triangle count of the C++-ordered merged list (parent + sublevels),
   * i.e. orderedTriangles(level).length — the value isize(lev->triangles) has
   * after level::init() merges sublevel triangles (level.cpp:454-458).
   * Cached because collect() runs once per simulation tick (1000/s).
   */
  private mergedTriangleCount(level: LevelData): number {
    if (this.mergedTriCache?.level === level) return this.mergedTriCache.count;
    const count = this.orderedTriangles(level).length;
    this.mergedTriCache = { level, count };
    return count;
  }

  /**
   * C++-ordered combined triangle list for a level — mirrors the ordering of
   * C++ level::init() (level.cpp:380-405): parent row-major '*' scan, then
   * nrlSwapTriangleOrder sort by (x,y), then nrlOrder sort by
   * atan2(spin(120._deg)*(where - start.where)), then sublevel triangles
   * appended (each sublevel ordered by its own flags/start).
   * Bit indices in collect() are positions in THIS list.
   */
  private orderedTriangles(level: LevelData): { x: number; y: number; which: LevelData }[] {
    const tY = level.mapTiles.length;
    const tX = level.mapTiles[0].length;
    const tris: { x: number; y: number; which: LevelData }[] = [];

    // Row-major '*' scan (C++ level.cpp: for y for x push)
    for (let y = 0; y < tY; y++) {
      for (let x = 0; x < tX; x++) {
        if (level.mapTiles[y][x] === '*') tris.push({ x, y, which: level });
      }
    }

    // nrlSwapTriangleOrder: sort by (x, y) ascending (level.cpp:405-406)
    if (level.flags & nrlSwapTriangleOrder) {
      tris.sort((a, b) => a.x - b.x || a.y - b.y);
    }

    // nrlOrder: sort by atan2(spin(120._deg)*(where - start.where)) (level.cpp:445-447)
    if (level.flags & nrlOrder) {
      const start = this.mappt(level, level.startX + 0.5, level.startY + 0.5, 1);
      const spin120 = Math.cos((120 * Math.PI) / 180); // -1/2
      const isin120 = Math.sin((120 * Math.PI) / 180); // √3/2
      const key = (t: { x: number; y: number }): number => {
        const w = this.mappt(level, t.x + 0.5, t.y + 0.5, 1);
        const da0 = w[0] - start[0];
        const da1 = w[1] - start[1];
        const sa0 = spin120 * da0 - isin120 * da1;
        const sa1 = isin120 * da0 + spin120 * da1;
        return Math.atan2(sa1, sa0);
      };
      tris.sort((a, b) => key(a) - key(b));
    }

    // Sublevel triangles appended after the parent's (C++ sub.init() then push)
    for (const s of this.subLevelsOf(level)) {
      tris.push(...this.orderedTriangles(s));
    }
    return tris;
  }

  /**
   * Optional records side-effect hook for goal success.
   * C++ timestamp.cpp:109-115 writes lev->records[planning_mode][gid] and calls
   * save() from inside collect(); the TS runtime path has no LevelInstance
   * reference, so LevelInstance wires this callback onto its own player.
   */
  recordGoal: ((gid: number, score: number, level: LevelData) => void) | null = null;

  /** Apply a snapshot state (used by replay/ghost simulation). */
  applyState(s: PlayerState): void {
    this.position = [...s.position] as hyperpoint;
    this.headingAngle = s.headingAngle;
    this.vel = s.vel;
    this.circpos = s.circpos;
    this.slope = s.slope;
    this.chgSlope = s.chgSlope;
    this.gfxSlope = s.gfxSlope;
    this.onSurfaceLevel = s.onSurfaceLevel;
    this.sstime = s.sstime;
    this.flyvel = [...s.flyvel] as hyperpoint;
    this.circvel = s.circvel;
    this.lastDraw = s.lastDraw;
    this.timer = s.timer;
    this.collectedTriangles = s.collectedTriangles;
    this.goals = s.goals;
    this.failed = s.failed;
    this.t = s.t;
    this.onSurface = s.onSurface;
    // Trampoline state — C++ copies the full timestamp struct by value
    // (timestamp.cpp:267-268 sets last_tramp/tramp_head). Older snapshots
    // without the fields default to the fresh-player values.
    this.lastTramp = s.lastTramp ?? -100;
    this.trampHead = s.trampHead ?? 0;
  }

  getState(): PlayerState {
    return {
      position: [...this.position] as hyperpoint,
      headingAngle: this.headingAngle,
      vel: this.vel,
      circpos: this.circpos,
      slope: this.slope,
      chgSlope: this.chgSlope,
      gfxSlope: this.gfxSlope,
      onSurfaceLevel: this.onSurfaceLevel,
      sstime: this.sstime,
      flyvel: [...this.flyvel] as hyperpoint,
      circvel: this.circvel,
      lastDraw: this.lastDraw,
      timer: this.timer,
      collectedTriangles: this.collectedTriangles,
      goals: this.goals,
      failed: this.failed,
      t: this.t,
      onSurface: this.onSurface,
      lastTramp: this.lastTramp,
      trampHead: this.trampHead,
    };
  }
}
