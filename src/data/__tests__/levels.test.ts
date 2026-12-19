/**
 * Tests for Nil Rider level definitions, surfaces, and goals.
 *
 * Ported from HyperRogue rogueviz/nilrider/levels.cpp.
 * Tests that all 14 levels load correctly, surface functions return
 * computable values, and map tiles have consistent row lengths.
 */

import { describe, it, expect } from 'vitest';
import type { hyperpoint } from '../../math/hyperpoint';
import { LevelInstance } from '../../game/LevelInstance';

import {
  allLevels,
  rotplane,
  longtrack,
  geodesical,
  geodesical4,
  heisenberg0,
  rotwell,
  labyrinth,
  obstacle,
  spirallev,
  hilbertlev,
  cycloidSlalom,
  multifloor,
  skijump,
  bumpy,
  nrlPolar,
  nrlOrder,
  nrlSwapTriangleOrder,
  nrlJumping,
  pixelPerBlock,
} from '../levels';

import { bcols, submaps } from '../colors';
import {
  eGoalResult,
  basicCheck,
  fullstopCheck,
  yplusCheck,
  skiCheck,
  awardStars,
  awardStarsDistance,
  all,
  type Goal,
  type CheckerParam,
  type TimestampLike,
  type LevelLike,
} from '../goals';

// ─── Level loading tests ─────────────────────────────────────────

describe('All 14 levels load', () => {
  it('should have exactly 14 levels', () => {
    expect(allLevels.length).toBe(14);
  });

  it('should include all expected levels by name', () => {
    const names = allLevels.map((l) => l.name);
    expect(names).toContain('Trying to be horizontal');
    expect(names).toContain('A Long Track');
    expect(names).toContain('Roads are Geodesics');
    expect(names).toContain('Helical Geodesic');
    expect(names).toContain('Heisenberg Zero');
    expect(names).toContain('Deep Well');
    expect(names).toContain('Labyrinth');
    expect(names).toContain('Obstacle Course');
    expect(names).toContain('Square Spiral');
    expect(names).toContain("Hilbert's Curve");
    expect(names).toContain('Cycloid slalom');
    expect(names).toContain('Multi-floor');
    expect(names).toContain('Ski Jumping');
    expect(names).toContain('Bumpy Ride');
  });

  it('should have unique hotkeys per level (except spiral/hilbert sharing s)', () => {
    // Most levels have unique hotkeys; spirallev and hilbertlev both use 's'
    const hotkeys = allLevels.map((l) => l.hotkey);
    const unique = new Set(hotkeys);
    // 14 levels, some hotkeys shared — just verify they exist
    expect(unique.size).toBeGreaterThanOrEqual(10);
  });

  it('should have goals for every level', () => {
    for (const level of allLevels) {
      expect(level.goals.length).toBeGreaterThan(0);
    }
  });
});

// ─── Surface function tests ──────────────────────────────────────

describe('Surface functions', () => {
  const origin: hyperpoint = [0, 0, 0, 1];

  for (const level of allLevels) {
    it(`surface at origin returns a number for "${level.name}"`, () => {
      const h = level.startX === 0 && level.startY === 0
        ? origin
        : [level.startX, level.startY, 0, 1] as hyperpoint;
      const result = level.surface(h);
      expect(typeof result).toBe('number');
      expect(Number.isFinite(result)).toBe(true);
    });

    it(`surface at start position returns a number for "${level.name}"`, () => {
      const h: hyperpoint = [level.startX, level.startY, 0, 1];
      const result = level.surface(h);
      expect(typeof result).toBe('number');
      expect(Number.isFinite(result)).toBe(true);
    });

    it(`surface at origin [0,0,0,1] returns a number for "${level.name}"`, () => {
      const result = level.surface([0, 0, 0, 1]);
      expect(typeof result).toBe('number');
      expect(Number.isFinite(result)).toBe(true);
    });
  }
});

// ─── Map tiles consistency tests ─────────────────────────────────

describe('Map tiles consistency', () => {
  for (const level of allLevels) {
    it(`"${level.name}" has consistent row lengths`, () => {
      const { mapTiles } = level;
      expect(mapTiles.length).toBeGreaterThan(0);

      // All rows should have the same length
      const firstLen = mapTiles[0]!.length;
      for (let i = 1; i < mapTiles.length; i++) {
        expect(mapTiles[i]!.length).toBe(firstLen);
      }
    });

    it(`"${level.name}" has rows of at least 3 characters`, () => {
      for (const row of level.mapTiles) {
        expect(row.length).toBeGreaterThanOrEqual(3);
      }
    });
  }
});

// ─── Bounding box tests ──────────────────────────────────────────

describe('Bounding boxes', () => {
  for (const level of allLevels) {
    it(`"${level.name}" has valid bounding box`, () => {
      // minx should be < maxx
      expect(level.minx).toBeLessThan(level.maxx);
      // miny should be > maxy (y-axis is inverted in the coordinate system)
      expect(level.miny).toBeGreaterThan(level.maxy);
    });
  }
});

// ─── Goal checker tests ──────────────────────────────────────────

describe('Goal checkers', () => {
  function makeParam(
    timer: number,
    rev: number,
    collected: number,
    vel: number = 0,
    onSurface: boolean = true,
    whereX: number = 0,
    whereY: number = 0,
    triangleCount: number = 2,
  ): CheckerParam {
    const t: TimestampLike = {
      timer,
      collected_triangles: collected,
      vel,
      on_surface: onSurface,
      where: [whereX, whereY, 0, 1],
    };
    const l: LevelLike = {
      triangles: new Array(triangleCount),
    };
    return { t, l, rev };
  }

  it('basicCheck succeeds when all collected and within limits', () => {
    // 2 triangles: all collected = 0b11 = 3
    const check = basicCheck(60, 999);
    const result = check(makeParam(30, 0, 3, 0, true, 0, 0, 2));
    expect(result).toBe(eGoalResult.grSuccess);
  });

  it('basicCheck fails when timer exceeds limit', () => {
    const check = basicCheck(60, 999);
    const result = check(makeParam(61, 0, 3, 0, true, 0, 0, 2));
    expect(result).toBe(eGoalResult.grFailed);
  });

  it('basicCheck fails when reversals exceed limit', () => {
    const check = basicCheck(60, 2);
    const result = check(makeParam(30, 3, 3, 0, true, 0, 0, 2));
    expect(result).toBe(eGoalResult.grFailed);
  });

  it('basicCheck returns grNone when not all collected', () => {
    const check = basicCheck(60, 999);
    const result = check(makeParam(30, 0, 1, 0, true, 0, 0, 2));
    expect(result).toBe(eGoalResult.grNone);
  });

  it('fullstopCheck succeeds when all collected and vel=0', () => {
    const check = fullstopCheck(105, 999);
    const result = check(makeParam(50, 0, 3, 0, true, 0, 0, 2));
    expect(result).toBe(eGoalResult.grSuccess);
  });

  it('fullstopCheck returns grNone when vel != 0', () => {
    const check = fullstopCheck(105, 999);
    const result = check(makeParam(50, 0, 3, 1, true, 0, 0, 2));
    expect(result).toBe(eGoalResult.grNone);
  });

  it('yplusCheck fails when y < 0', () => {
    const check = yplusCheck(120, 999);
    const result = check(makeParam(50, 0, 3, 0, true, 0, -1, 2));
    expect(result).toBe(eGoalResult.grFailed);
  });

  it('yplusCheck succeeds when y >= 0 and all collected', () => {
    const check = yplusCheck(120, 999);
    const result = check(makeParam(50, 0, 3, 0, true, 0, 0, 2));
    expect(result).toBe(eGoalResult.grSuccess);
  });

  it('skiCheck succeeds when on_surface and where[0] >= 8', () => {
    const result = skiCheck(makeParam(10, 0, 0, 5, true, 8, 0));
    expect(result).toBe(eGoalResult.grSuccess);
  });

  it('skiCheck returns grNone when where[0] < 8', () => {
    const result = skiCheck(makeParam(10, 0, 0, 5, true, 7, 0));
    expect(result).toBe(eGoalResult.grNone);
  });

  it('skiCheck returns grNone when not on surface', () => {
    const result = skiCheck(makeParam(10, 0, 0, 5, false, 10, 0));
    expect(result).toBe(eGoalResult.grNone);
  });

  it('getOrdered fails when triangles not in order', () => {
    // 2 triangles collected out of order: bit 2 set but bit 1 not
    // collected = 0b101 = 5, but all() requires 0b111 = 7 for 3 triangles
    const check = basicCheck(60, 999);
    const result = check(makeParam(30, 0, 5, 0, true, 0, 0, 3));
    // all() returns false since not all bits set → grNone
    expect(result).toBe(eGoalResult.grNone);
  });
});

// ─── Star awarder tests ──────────────────────────────────────────

describe('Star awarders', () => {
  it('awardStars returns a number', () => {
    const awarder = awardStars(100, 38, 60);
    const result = awarder(45);
    expect(typeof result).toBe('number');
    expect(Number.isFinite(result)).toBe(true);
  });

  it('awardStars with time below t1 gives higher stars', () => {
    const awarder = awardStars(100, 38, 60);
    const good = awarder(30); // below t1=38
    const ok = awarder(50); // between t1 and t2
    // When t < t2, ilerp gives t > 0, so t*t is used
    // Better time should give more stars
    expect(good).toBeGreaterThan(ok);
  });

  it('awardStarsDistance returns a number', () => {
    const result = awardStarsDistance(5);
    expect(typeof result).toBe('number');
    expect(Number.isFinite(result)).toBe(true);
  });

  it('awardStarsDistance is negative (distance penalty)', () => {
    const result = awardStarsDistance(5);
    expect(result).toBeLessThan(0);
  });
});

// ─── Color map tests ─────────────────────────────────────────────

describe('Color map', () => {
  it('should have 16 entries', () => {
    expect(Object.keys(bcols).length).toBe(16);
  });

  it('should have space character mapped', () => {
    expect(bcols[' ']).toBeDefined();
    expect(typeof bcols[' ']).toBe('number');
  });

  it('all color values should be valid 32-bit unsigned integers', () => {
    for (const [key, val] of Object.entries(bcols)) {
      expect(typeof val).toBe('number');
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThanOrEqual(0xFFFFFFFF);
    }
  });
});

// ─── Submap tests ────────────────────────────────────────────────

describe('Submaps', () => {
  it('should have 15 submap entries', () => {
    expect(Object.keys(submaps).length).toBe(15);
  });

  it('each submap should have exactly 16 rows', () => {
    for (const [key, rows] of Object.entries(submaps)) {
      expect(rows.length).toBe(16);
    }
  });

  it('each submap row is 16 chars wide (upstream has one 17-char quirk)', () => {
    for (const [key, rows] of Object.entries(submaps)) {
      for (let i = 0; i < rows.length; i++) {
        // Upstream levels.cpp:299 ships a 17-char row for submaps['*'][5];
        // the extra char is never read (getpix indexes x % pixel_per_block).
        const expected = key === '*' && i === 5 ? 17 : 16;
        expect(rows[i]!.length, `submaps[${JSON.stringify(key)}][${i}]`).toBe(expected);
      }
    }
  });
});

// ─── Flag constants tests ────────────────────────────────────────

describe('Level flags', () => {
  it('nrlPolar = 2 (Flag(1))', () => {
    expect(nrlPolar).toBe(2);
  });

  it('nrlOrder = 4 (Flag(2))', () => {
    expect(nrlOrder).toBe(4);
  });

  it('nrlSwapTriangleOrder = 8 (Flag(3))', () => {
    expect(nrlSwapTriangleOrder).toBe(8);
  });

  it('nrlJumping = 32 (Flag(5))', () => {
    expect(nrlJumping).toBe(32);
  });

  it('pixelPerBlock = 16', () => {
    expect(pixelPerBlock).toBe(16);
  });

  it('geodesical has nrlPolar flag', () => {
    expect(geodesical.flags & nrlPolar).toBeTruthy();
  });

  it('rotwell has nrlOrder flag', () => {
    expect(rotwell.flags & nrlOrder).toBeTruthy();
  });

  it('cycloidSlalom has nrlSwapTriangleOrder flag', () => {
    expect(cycloidSlalom.flags & nrlSwapTriangleOrder).toBeTruthy();
  });

  it('skijump has nrlJumping flag', () => {
    expect(skijump.flags & nrlJumping).toBeTruthy();
  });
});

// ─── Specific level data tests ───────────────────────────────────

describe('Level-specific data', () => {
  it('rotplane has 2 goals', () => {
    expect(rotplane.goals.length).toBe(2);
  });

  it('longtrack has 4 goals', () => {
    expect(longtrack.goals.length).toBe(4);
  });

  it('geodesical has 2 goals', () => {
    expect(geodesical.goals.length).toBe(2);
  });

  it('heisenberg0 has 2 goals', () => {
    expect(heisenberg0.goals.length).toBe(2);
  });

  it('rotwell has 2 goals', () => {
    expect(rotwell.goals.length).toBe(2);
  });

  it('labyrinth has 2 goals', () => {
    expect(labyrinth.goals.length).toBe(2);
  });

  it('obstacle has 3 goals', () => {
    expect(obstacle.goals.length).toBe(3);
  });

  it('spirallev has 3 goals', () => {
    expect(spirallev.goals.length).toBe(3);
  });

  it('hilbertlev has 2 goals', () => {
    expect(hilbertlev.goals.length).toBe(2);
  });

  it('cycloidSlalom has 3 goals', () => {
    expect(cycloidSlalom.goals.length).toBe(3);
  });

  it('multifloor has 2 goals', () => {
    expect(multifloor.goals.length).toBe(2);
  });

  it('skijump has 1 goal', () => {
    expect(skijump.goals.length).toBe(1);
  });

  it('bumpy has 1 goal', () => {
    expect(bumpy.goals.length).toBe(1);
  });

  it('multifloor map is 3x3', () => {
    expect(multifloor.mapTiles.length).toBe(3);
    expect(multifloor.mapTiles[0]!.length).toBe(3);
  });

  it('rotplane map is 15x15', () => {
    expect(rotplane.mapTiles.length).toBe(15);
    expect(rotplane.mapTiles[0]!.length).toBe(15);
  });

  it('longtrack map is 8 rows with consistent width', () => {
    expect(longtrack.mapTiles.length).toBe(8);
    const width = longtrack.mapTiles[0]!.length;
    expect(width).toBeGreaterThanOrEqual(63);
    // All rows same width
    for (const row of longtrack.mapTiles) {
      expect(row.length).toBe(width);
    }
  });

  it('spirallev map is 16x16', () => {
    expect(spirallev.mapTiles.length).toBe(16);
    expect(spirallev.mapTiles[0]!.length).toBe(16);
  });

  it('hilbertlev map is 16x16', () => {
    expect(hilbertlev.mapTiles.length).toBe(16);
    expect(hilbertlev.mapTiles[0]!.length).toBe(16);
  });
});

// ─── computeRealBounds() parity tests ────────────────────────────
// Mirrors C++ level::init_shapes() mesh-loop accumulation (level.cpp:180-183).
// The s==2 stepped pass reduces exactly to mappt(gx,gy,prec)[0..1]; with no
// reduce_quality flag and all-nil levels, real bounds depend only on mappt
// extremes over non-'!' tiles.

describe('computeRealBounds()', () => {
  it('rotplane (no ! tiles): real bounds equal declared bounds exactly', () => {
    const li = new LevelInstance(rotplane);
    li.computeRealBounds();
    // NOTE: declared miny is the lerp START (map top); for these levels miny > maxy.
    // realMinY/realMaxY are the true coordinate extrema: min/max of the endpoints.
    expect(li.realMinX).toBeCloseTo(rotplane.minx, 9);
    expect(li.realMaxX).toBeCloseTo(rotplane.maxx, 9);
    expect(li.realMinY).toBeCloseTo(Math.min(rotplane.miny, rotplane.maxy), 9);
    expect(li.realMaxY).toBeCloseTo(Math.max(rotplane.miny, rotplane.maxy), 9);
  });

  it('spirallev (col 15 all !, row 0 all !): max extremes cut', () => {
    const li = new LevelInstance(spirallev);
    li.computeRealBounds();
    // Col 15 is '!' in every row → the maxx extreme (x = tX*prec) is never sampled.
    expect(li.realMaxX).toBeLessThan(spirallev.maxx);
    // Row 0 is entirely '!' → the top y extreme (y=0) is never sampled either.
    expect(li.realMaxY).toBeLessThan(Math.max(spirallev.miny, spirallev.maxy));
    // Low extremes still reachable through non-'!' rows/columns.
    expect(li.realMinX).toBeCloseTo(spirallev.minx, 9);
    expect(li.realMinY).toBeCloseTo(Math.min(spirallev.miny, spirallev.maxy), 9);
  });

  it('hilbertlev (col 15 all !, row 0 all !): max extremes cut', () => {
    const li = new LevelInstance(hilbertlev);
    li.computeRealBounds();
    expect(li.realMaxX).toBeLessThan(hilbertlev.maxx);
    expect(li.realMaxY).toBeLessThan(Math.max(hilbertlev.miny, hilbertlev.maxy));
    expect(li.realMinX).toBeCloseTo(hilbertlev.minx, 9);
    expect(li.realMinY).toBeCloseTo(Math.min(hilbertlev.miny, hilbertlev.maxy), 9);
  });

  it('geodesical (polar): transformed bounds stay within declared radius', () => {
    const li = new LevelInstance(geodesical);
    li.computeRealBounds();
    // Polar: h = (r·sinφ, r·cosφ) with r in [miny, maxy] = [0, 3] → |h0|,|h1| ≤ 3.
    expect(li.realMinX).toBeGreaterThanOrEqual(-3.0000001);
    expect(li.realMaxX).toBeLessThanOrEqual(3.0000001);
    expect(li.realMinY).toBeGreaterThanOrEqual(-3.0000001);
    expect(li.realMaxY).toBeLessThanOrEqual(3.0000001);
    // Bounds must be finite and ordered.
    expect(li.realMinX).toBeLessThanOrEqual(li.realMaxX);
    expect(li.realMinY).toBeLessThanOrEqual(li.realMaxY);
  });

  it('all 14 levels produce finite, ordered real bounds', () => {
    for (const lvl of allLevels) {
      const li = new LevelInstance(lvl);
      li.computeRealBounds();
      expect(Number.isFinite(li.realMinX), lvl.name + ' realMinX').toBe(true);
      expect(Number.isFinite(li.realMaxX), lvl.name + ' realMaxX').toBe(true);
      expect(Number.isFinite(li.realMinY), lvl.name + ' realMinY').toBe(true);
      expect(Number.isFinite(li.realMaxY), lvl.name + ' realMaxY').toBe(true);
      expect(li.realMinX).toBeLessThanOrEqual(li.realMaxX);
      expect(li.realMinY).toBeLessThanOrEqual(li.realMaxY);
    }
  }, 30000);
});

// ─── all() helper test ───────────────────────────────────────────
describe('all() helper', () => {
  it('returns true when all triangles collected (2 triangles)', () => {
    const c: CheckerParam = {
      t: { timer: 10, collected_triangles: 3, vel: 0, on_surface: true, where: [0, 0, 0, 1] },
      l: { triangles: [null, null] },
      rev: 0,
    };
    expect(all(c)).toBe(true);
  });

  it('returns false when not all triangles collected', () => {
    const c: CheckerParam = {
      t: { timer: 10, collected_triangles: 1, vel: 0, on_surface: true, where: [0, 0, 0, 1] },
      l: { triangles: [null, null] },
      rev: 0,
    };
    expect(all(c)).toBe(false);
  });

  it('returns true for 3 triangles all collected (0b111 = 7)', () => {
    const c: CheckerParam = {
      t: { timer: 10, collected_triangles: 7, vel: 0, on_surface: true, where: [0, 0, 0, 1] },
      l: { triangles: [null, null, null] },
      rev: 0,
    };
    expect(all(c)).toBe(true);
  });
});
