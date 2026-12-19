/**
 * LevelInstance — runtime instantiation of a LevelData definition.
 *
 * Ported from HyperRogue rogueviz/nilrider/level.cpp (level struct).
 * Combines the static LevelData (ASCII map, bounding box, surface function, goals)
 * with runtime state: Player start/current, parsed triangles & statues, sublevels,
 * and per-goal score tracking.
 *
 * One LevelInstance is created per LevelData at game start or level load.
 * Sublevels (e.g. Multi-floor) are separate LevelInstance children whose
 * triangles get merged into the parent for unified collision/collection.
 */

import type { hyperpoint, transmatrix } from '../math/hyperpoint';
import type { LevelData } from '../data/levels';
import { nrlPolar, nrlOrder, nrlSwapTriangleOrder } from '../data/levels';
import { Player } from './Player';
import {
  lerp,
  ilerp,
  degree,
  rgpushxto0,
  point31,
  cyclefix,
  mat_mul,
} from '../math/operations';
import { sym_to_used } from '../math/nil-geometry';

// ─── Gradient helper (matches C++ gradient() function) ────────────
// gradient(color_t color, int alpha, int b, int i, int maxv)
// Defined as:
//   int v = i * maxv + (maxv/2) → clamp → interpolate alpha towards center

function gradientColor(color: number, alpha: number, _b: number, i: number, maxv: number): number {
  const v = i * maxv + (maxv / 2);
  const f = Math.min(1, Math.max(0, v / 255));
  const r = (color >> 16) & 0xFF;
  const g = (color >> 8) & 0xFF;
  const b = color & 0xFF;
  const a = Math.floor((alpha & 0xFF) * (1 - Math.abs(f - 0.5) * 2));
  return (a << 24) | (r << 16) | (g << 8) | b;
}

// ─── Triangle gradient colors (0xAARRGGBB format) ─────────────────
// Matches C++: gradient(0xFFD500FF, 0xFF, 0, i, 8), with colors[6] = colors[0].

const TRIANGLE_COLORS: [number, number, number, number, number, number, number] = (() => {
  const c: [number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0];
  const base = 0xFFD500FF; // 0xAARRGGBB — note this is 0xFFD500FF not 0x00D500FF
  for (let i = 0; i < 7; i++) {
    c[i] = gradientColor(base, 0xFF, 0, i, 8);
  }
  c[6] = c[0]; // wrap last = first, matching C++
  return c;
})();

// ─── Helper: apply PlayerState to a Player from outside the class ──
// Player.applyState() is private, so we replicate field-by-field here.

function applyPlayerState(dst: Player, src: {
  position: hyperpoint;
  headingAngle: number;
  vel: number;
  circpos: number;
  slope: number;
  chgSlope: number;
  gfxSlope: number;
  onSurfaceLevel: string;
  sstime: number;
  flyvel: hyperpoint;
  circvel: number;
  lastDraw: number;
  timer: number;
  collectedTriangles: number;
  goals: number;
  failed: number;
  t: number;
  onSurface: boolean;
}): void {
  dst.position = [...src.position] as hyperpoint;
  dst.headingAngle = src.headingAngle;
  dst.vel = src.vel;
  dst.circpos = src.circpos;
  dst.slope = src.slope;
  dst.chgSlope = src.chgSlope;
  dst.gfxSlope = src.gfxSlope;
  dst.onSurfaceLevel = src.onSurfaceLevel;
  dst.sstime = src.sstime;
  dst.flyvel = [...src.flyvel] as hyperpoint;
  dst.circvel = src.circvel;
  dst.lastDraw = src.lastDraw;
  dst.timer = src.timer;
  dst.collectedTriangles = src.collectedTriangles;
  dst.goals = src.goals;
  dst.failed = src.failed;
  dst.t = src.t;
  dst.onSurface = src.onSurface;
}

// ─── Interfaces ───────────────────────────────────────────────────

export interface TriangleData {
  /** Position in world (Nil) coordinates */
  where: hyperpoint;
  /** Tile column index in the ASCII map */
  x: number;
  /** Tile row index in the ASCII map */
  y: number;
  /** Owning LevelInstance (for sublevel triangle identification) */
  which: LevelInstance;
  /** 7-color gradient for rendering */
  colors: [number, number, number, number, number, number, number];
}

export interface StatueData {
  /** Position/orientation matrix in Nil geometry */
  T: transmatrix;
  /** Shape identifier: 0 = cross, 1 = ring/orb */
  shape: number;
  /** Color as 0xRRGGBB hex */
  col: number;
}

// ─── LevelInstance ────────────────────────────────────────────────

export class LevelInstance {
  /** The static level definition this instance was created from */
  readonly data: LevelData;

  /** Whether init() has completed */
  initialized = false;

  /** Computed real bounding box from tile iteration */
  realMinX = Infinity;
  realMinY = Infinity;
  realMaxX = -Infinity;
  realMaxY = -Infinity;

  /** Tile scale: |maxx - minx| / tX for non-polar, 1 for polar */
  scale = 1;

  /** Parsed triangle pickups from '*' tiles */
  triangles: TriangleData[] = [];

  /** Parsed statues from 'o' and 'x' tiles */
  statues: StatueData[] = [];

  /** Player at level start (initialized with facing-angle search) */
  start!: Player;

  /** Current player state (used by planning/ghost replay) */
  current!: Player;

  /**
   * Per-goal best scores.
   * records[0] = manual-play bests, records[1] = planning-mode bests.
   * Upstream: records[b] for b ∈ {0=manual, 1=planning}.
   * Current attempt scores are held in currentScore (not a record).
   */
  records: [number[], number[]] = [[], []];

  /** Current score array (one entry per goal) */
  currentScore: number[] = [];

  /** Child LevelInstances (e.g. Multi-floor) */
  sublevels: LevelInstance[] = [];

  /**
   * Whether a saved run or a plan has been loaded — C++ `loaded_or_planned`.
   * When true, manual-play goal successes do NOT overwrite records (C++
   * timestamp.cpp:109: `if(planning_mode || !loaded_or_planned)`).
   */
  loadedOrPlanned = false;

  /** Line-of-sight origin for level rendering */
  levellinesFor: hyperpoint = [0, 0, 0, 0];

  constructor(data: LevelData) {
    this.data = data;
  }

  // ─── init() — 1:1 port of C++ level::init() ────────────────────

  init(): void {
    if (this.initialized) return;

    // ─── Multi-floor special case ────────────────────────────────
    // Upstream checks `this == &multifloor`; we check by level name.
    if (this.data.name === 'Multi-floor') {
      // Upstream: for(int y=1; y<=4; y++) — layers #1 through #4
      for (let yi = 1; yi <= 4; yi++) {
        const tiles = [...this.data.mapTiles];
        const row = tiles[1];
        tiles[1] = row[0] + '*' + row.substring(2);

        const modifiedData: LevelData = {
          ...this.data,
          name: this.data.name + '#' + yi,
          surface: (h: hyperpoint): number => {
            // Upstream: rot_plane(h) - 3 * y
            // rot_plane(h) is the level's own surface function
            return this.data.surface(h) - 3 * yi;
          },
          subLevels: [],
          mapTiles: tiles,
        };
        this.sublevels.push(new LevelInstance(modifiedData));
      }
    }

    // ─── Wrap static subLevels (from custom .nrl LAYER directives) ──
    for (const subData of this.data.subLevels) {
      this.sublevels.push(new LevelInstance(subData));
    }

    this.initialized = true;

    // ─── Compute scale ───────────────────────────────────────────
    if (this.data.flags & nrlPolar) {
      this.scale = 1;
    } else {
      const tX = this.data.mapTiles[0].length;
      this.scale = Math.abs(this.data.maxx - this.data.minx) / tX;
    }

    // ─── Initialize real bounds ──────────────────────────────────
    // C++ init() only RESETS real bounds to ±HUGE_VAL (level.cpp:359-362);
    // the accumulation happens in init_shapes()'s mesh loop. Since the TS
    // port has no separate shape-generation pass yet, we reset to ±Infinity
    // and run the mesh-loop accumulation here so the fields are correct.
    this.realMinX = Infinity;
    this.realMinY = Infinity;
    this.realMaxX = -Infinity;
    this.realMaxY = -Infinity;
    this.computeRealBounds();

    // ─── Iterate map tiles ───────────────────────────────────────
    for (let y = 0; y < this.data.mapTiles.length; y++) {
      for (let x = 0; x < this.data.mapTiles[y].length; x++) {
        const c = this.data.mapTiles[y][x];

        if (c === 'o') {
          const h = this.mappt(x + 0.5, y + 0.5, 1);
          h[2] += this.safe_alt(h) + 1;
          this.statues.push({
            T: rgpushxto0(h),
            shape: 1,
            col: 0xFFFFFFFF,
          });
        } else if (c === 'x') {
          const h = this.mappt(x + 0.5, y + 0.5, 1);
          this.statues.push({
            T: rgpushxto0(h),
            shape: 0,
            col: 0xFFFFFFFF,
          });
        } else if (c === '*') {
          const h = this.mappt(x + 0.5, y + 0.5, 1);
          h[2] += this.safe_alt(h, 0.5, 0.85);
          this.triangles.push({
            where: h,
            x,
            y,
            which: this,
            colors: [...TRIANGLE_COLORS],
          });
        }
      }
    }

    // ─── Swap triangle order ─────────────────────────────────────
    if (this.data.flags & nrlSwapTriangleOrder) {
      this.triangles.sort((a, b) => {
        if (a.x !== b.x) return a.x - b.x;
        return a.y - b.y;
      });
    }

    // ─── Create start player ─────────────────────────────────────
    this.start = new Player();
    this.start.position = this.mappt(this.data.startX + 0.5, this.data.startY + 0.5, 1);
    this.start.t = 0;
    this.start.timer = 0;
    this.start.onSurface = true;
    this.start.onSurfaceLevel = this.data.name;
    // C++: start.on_surface = this (level ref, not boolean)
    this.start.onSurfaceData = this.data;
    this.start.sstime = -100;
    this.start.lastTramp = -100;
    this.start.collectedTriangles = 0;
    this.start.goals = 0;
    this.start.failed = 0;
    this.start.vel = 0;
    // C++ timestamp.cpp:109-115: goal success updates records + calls save().
    // The game layer owns the records update; persistence (save()) is deferred
    // to the save layer (src/save), which is out of scope for this port.
    this.start.recordGoal = (gid: number, score: number): void => {
      this.recordGoal(gid, score, 0);
    };

    // ─── Resize score arrays ─────────────────────────────────────
    const goalCount = this.data.goals.length;
    this.records[0] = new Array(goalCount).fill(0);
    this.records[1] = new Array(goalCount).fill(0);
    this.currentScore = new Array(goalCount).fill(0);

    // ─── Heading angle search ────────────────────────────────────
    // Upstream: for(auto b: {true, false}) while(true) { tick() == b → break }
    let steps = 0;
    for (const b of [true, false]) {
      while (true) {
        const c = new Player();
        applyPlayerState(c, this.start.getState());
        if (c.tick(this.data, 1 / 1000) === b) break;
        this.start.headingAngle -= degree;
        steps++;
        if (steps > 1080) break;
      }
      if (steps > 1080) break;
    }

    // ─── Order triangles by angle from start ─────────────────────
    // Upstream: atan2(spin(120._deg)*(tri.where - start.where))
    if (this.data.flags & nrlOrder) {
      const spin120 = Math.cos(120 * Math.PI / 180); // -1/2
      const isin120 = Math.sin(120 * Math.PI / 180); // √3/2
      this.triangles.sort((a, b) => {
        // spin(120°) * (where - start.where) in 2D
        const da0 = a.where[0] - this.start.position[0];
        const da1 = a.where[1] - this.start.position[1];
        const db0 = b.where[0] - this.start.position[0];
        const db1 = b.where[1] - this.start.position[1];
        // apply 2D rotation matrix: [cos, -sin; sin, cos]
        const sa0 = spin120 * da0 - isin120 * da1;
        const sa1 = isin120 * da0 + spin120 * da1;
        const sb0 = spin120 * db0 - isin120 * db1;
        const sb1 = isin120 * db0 + spin120 * db1;
        return Math.atan2(sa1, sa0) - Math.atan2(sb1, sb0);
      });
    }

    // ─── Init plan (placeholder) — upstream copies current = start ──
    this.init_plan();

    // ─── Init sublevels & merge their triangles ──────────────────
    for (const sub of this.sublevels) {
      sub.init();
      this.triangles.push(...sub.triangles);
      // Upstream clears sublevel triangles after merge to avoid double-count
      sub.triangles = [];
    }
  }

  // ─── mappt() — 1:1 port of C++ level::mappt ────────────────────

  mappt(x: number, y: number, s: number): hyperpoint {
    const tY = this.data.mapTiles.length;
    const tX = this.data.mapTiles[0].length;
    x /= s;
    y /= s;

    let h0 = lerp(this.data.minx, this.data.maxx, x / tX);
    let h1 = lerp(this.data.miny, this.data.maxy, y / tY);

    if (this.data.flags & nrlPolar) {
      const phi = h0;
      const r = h1;
      h0 = r * Math.sin(phi);
      h1 = r * Math.cos(phi);
    }

    const h: hyperpoint = [h0, h1, 0, 1];
    h[2] = this.data.surface(h);
    return h;
  }

  /**
   * mapptXY() — mappt() minus the surface() call. Bounds accumulation only
   * reads h[0] and h[1] (C++ pt() in init_shapes(), level.cpp:180-183 — the
   * nil twist lands only on h[2], which bounds never track), and for the
   * expensive expression-parser surfaces (hilbertLevel etc.) surface() is the
   * dominant cost. Skipping it keeps exact parity while making
   * computeRealBounds() tractable. Returns a hyperpoint with h[2]=0.
   */
  mapptXY(x: number, y: number, s: number): hyperpoint {
    const tY = this.data.mapTiles.length;
    const tX = this.data.mapTiles[0].length;
    x /= s;
    y /= s;

    let h0 = lerp(this.data.minx, this.data.maxx, x / tX);
    let h1 = lerp(this.data.miny, this.data.maxy, y / tY);

    if (this.data.flags & nrlPolar) {
      const phi = h0;
      const r = h1;
      h0 = r * Math.sin(phi);
      h1 = r * Math.cos(phi);
    }

    return [h0, h1, 0, 1];
  }

  // ─── computeRealBounds() — 1:1 port of C++ init_shapes() bounds ──
  // Upstream level.cpp: there is NO dedicated init_bounds_real anymore;
  // real bounds accumulate in init_shapes()'s mesh loop via the pt()
  // lambda (level.cpp:180-183). This method mirrors that accumulation:
  //
  //   for(int s: {0, 2})   // s==1 is the non-nil pass — all levels here are nil
  //     prec = 16 (s=0) / 64 (s=2);  cdiv = prec / steps_per_block (16) → 1 / 4
  //     prec >>= reduce_quality    // reduce_quality = 0 default → no-op
  //     for y in [0, tY*prec) for x in [0, tX*prec):
  //       skip cells whose tile is '!'
  //       if s == 2: quarter filter qx+qy <= 1 else skip
  //       pt(x,y), pt(x,y+1), pt(x+1,y), pt(x+1,y+1) (+ 2 duplicates)
  //
  // pt() bounds update uses only h[0], h[1]. For s == 2, h = rgpushxto0(ah)*gh
  // where gh = sym_to_used(mappt(gx,gy,prec) − ah); sym_to_used is identity
  // (model_used === nmSym), and the nil-translation matrix has
  // T[0][3]=ah[0], T[1][3]=ah[1] with rows 0/1 otherwise identity, so
  //   h[0] = gh[0] + ah[0] = mappt(gx,gy,prec)[0]
  //   h[1] = gh[1] + ah[1] = mappt(gx,gy,prec)[1]
  // The nil twist lands only on h[2], which bounds never track. Hence the
  // s==2 bounds contribution reduces exactly to mappt(gx,gy,prec)[0..1].

  computeRealBounds(): void {
    const tY = this.data.mapTiles.length;
    const tX = this.data.mapTiles[0].length;
    const stepsPerBlock = 16; // C++ level.cpp:6 steps_per_block

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    const consider = (h: hyperpoint): void => {
      if (h[0] < minX) minX = h[0];
      if (h[1] < minY) minY = h[1];
      if (h[0] > maxX) maxX = h[0];
      if (h[1] > maxY) maxY = h[1];
    };

    for (const s of [0, 2]) {
      let prec = 16;
      let cdiv = 1;
      if (s === 2) {
        prec = 64;
        cdiv = Math.floor(prec / stepsPerBlock); // 4
      }
      // prec >>= reduce_quality — reduce_quality defaults to 0 (nilrider.h:298)

      for (let y = 0; y < tY * prec; y++) {
        for (let x = 0; x < tX * prec; x++) {
          const tile = this.data.mapTiles[Math.floor(y / prec)][Math.floor(x / prec)];
          if (tile === '!') continue;

          if (s === 2) {
            let qx = 0;
            let qy = 0;
            if (x % cdiv === cdiv / 2) qx++;
            if (x % cdiv > cdiv / 2) qx += 2;
            if (y % cdiv === cdiv / 2) qy++;
            if (y % cdiv > cdiv / 2) qy += 2;
            if (qx + qy > 1) continue;
          }

          // 6 pt() calls per cell; (x+1,y) and (x,y+1) are duplicates,
          // so the 4 unique corners determine min/max.
          const corners: [number, number][] = [
            [x, y],
            [x, y + 1],
            [x + 1, y],
            [x + 1, y + 1],
          ];
          for (const [cx, cy] of corners) {
            if (s === 2) {
              // Stepped gx/gy mapping (level.cpp:150-162); see derivation above.
              let px = cx;
              let py = cy;
              if (px % cdiv === cdiv / 2 + 1) px += cdiv / 2 - 1;
              if (py % cdiv === cdiv / 2 + 1) py += cdiv / 2 - 1;
              const gx = Math.floor(px / cdiv) * cdiv + (px % cdiv) * 2;
              const gy = Math.floor(py / cdiv) * cdiv + (py % cdiv) * 2;
              consider(this.mapptXY(gx, gy, prec));
            } else {
              consider(this.mapptXY(cx, cy, prec));
            }
          }
        }
      }
    }

    this.realMinX = minX;
    this.realMinY = minY;
    this.realMaxX = maxX;
    this.realMaxY = maxY;
  }

  // ─── safe_alt() — 1:1 port of C++ level::safe_alt ─────────────

  safe_alt(h: hyperpoint, mul = 1, mulx = 1): number {
    let maxv = 0;
    const sc = this.scale;
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, 0, 1]) {
        const offset = sym_to_used(point31(dx * 0.5 * sc * mulx, dy * 0.5 * sc * mulx, 0));
        const j = mat_mul(rgpushxto0(h), offset);
        maxv = Math.max(maxv, mul * (this.data.surface(j) - j[2]));
      }
    }
    return maxv;
  }

  // ─── get_xy_f() — float tile coordinates from hyperpoint ──────

  get_xy_f(h: hyperpoint): [number, number] {
    let h0 = h[0];
    let h1 = h[1];

    if (this.data.flags & nrlPolar) {
      h0 = Math.atan2(h[0], h[1]);
      h1 = Math.hypot(h[0], h[1]);
      const bar = (this.data.minx + this.data.maxx) / 2;
      h0 = cyclefix(h0, bar);
    }

    const tY = this.data.mapTiles.length;
    const tX = this.data.mapTiles[0].length;
    const rtx = ilerp(this.data.minx, this.data.maxx, h0) * tX;
    const rty = ilerp(this.data.miny, this.data.maxy, h1) * tY;

    return [rtx, rty];
  }

  // ─── get_xy_i() — integer tile coordinates from hyperpoint ─────

  get_xy_i(h: hyperpoint): [number, number] {
    const [rtx, rty] = this.get_xy_f(h);
    return [Math.floor(rtx), Math.floor(rty)];
  }

  // ─── mapchar() overloads ───────────────────────────────────────

  mapchar(h: hyperpoint): string;
  mapchar(p: [number, number]): string;
  mapchar(x: number, y: number): string;
  mapchar(xOrH: number | hyperpoint | [number, number], y?: number): string {
    if (typeof xOrH === 'number') {
      // Direct tile access: mapchar(x, y)
      return this.tileAt(xOrH, y!);
    }
    if (xOrH.length >= 4) {
      // hyperpoint → compute tile coords
      const [ix, iy] = this.get_xy_i(xOrH as hyperpoint);
      return this.tileAt(ix, iy);
    }
    // [number, number] tuple
    return this.tileAt(xOrH[0], xOrH[1]);
  }

  /** Internal: lookup tile char at integer coords, return '!' for out-of-bounds. */
  private tileAt(x: number, y: number): string {
    const tY = this.data.mapTiles.length;
    const tX = this.data.mapTiles[0].length;
    if (x < 0 || y < 0 || x >= tX || y >= tY) return '!';
    return this.data.mapTiles[y][x];
  }

  // ─── surface_point() — set h[2] to surface height, return h ──

  surface_point(h: hyperpoint): hyperpoint {
    h[2] = this.data.surface(h);
    return h;
  }

  // ─── genLayerList() — collect this + all sublevels recursively ─

  genLayerList(): LevelInstance[] {
    return [this, ...this.sublevels.flatMap(s => s.genLayerList())];
  }

  // ─── init_plan() — placeholder for planning engine init ────────

  init_plan(): void {
    // Placeholder — ports C++ level::init_plan().
    // In the C++ original this populates the plan vector with a starting
    // spline point and copies current = start:
    //
    //   plan.emplace_back(
    //     start.where,
    //     hpxy(cos(start.heading_angle + 90._deg) * 2,
    //          sin(start.heading_angle + 90._deg) * 2)
    //   );
    //   current = start;
    //
    // Full planning integration will be added when the PlanningEngine
    // (PlanningEngine.ts) is wired into LevelInstance.
  }

  // ─── recordGoal() — 1:1 port of C++ timestamp.cpp:109-115 ──────

  /**
   * Record a successful goal score.
   *
   * C++ (timestamp.cpp, collect()):
   *   if(planning_mode || !loaded_or_planned) {
   *     auto &res = lev->records[planning_mode][gid];
   *     if(res == 0 || score < res) { res = score; save(); }
   *   }
   *
   * planning_mode 0 = manual play, 1 = planning mode (records[2]).
   * A new record is set only when no prior score exists (res == 0) or the
   * new score is strictly better (lower — timer, or higher for nrlJumping
   * where score = -where[0]).
   *
   * The persistence half (C++ save()) lives in the save layer (src/save),
   * which is intentionally NOT imported here; this keeps the game layer free
   * of I/O side effects and preserves SaveFile.test.ts goldens.
   */
  recordGoal(gid: number, score: number, planningMode: 0 | 1 = 0): void {
    if (planningMode === 0 && this.loadedOrPlanned) return;
    const res = this.records[planningMode][gid];
    if (res === 0 || score < res) {
      this.records[planningMode][gid] = score;
    }
  }
}
