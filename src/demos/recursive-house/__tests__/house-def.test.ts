/**
 * House definition tests — verify the 1:1 port of recursive-house.cpp.
 */
import { describe, expect, it } from 'vitest';
import {
  HOUSE_CUBES, HOUSE_LEVELS, houseScale, argbToRgb,
} from '../house-def';

describe('house cube table (recursive-house.cpp port)', () => {
  it('floor is 8×8 = 64 dark-green cubes at z=0', () => {
    const floors = HOUSE_CUBES.filter(c => c.z === 0);
    expect(floors).toHaveLength(64);
    expect(floors.every(c => c.color === 0x103010ff)).toBe(true);
  });

  it('two towers + two rooms (4 cubes each) + 4 posts + roof area', () => {
    const tower = HOUSE_CUBES.filter(c => c.x === 3.5 && c.y === 3.5);
    expect(tower).toHaveLength(2);
    // posts are corner columns at z 1..5 only (roof tiles also sit at corners, z>=6)
    const posts = HOUSE_CUBES.filter(
      c => (c.x === 0 || c.x === 7) && (c.y === 0 || c.y === 7) && c.z >= 1 && c.z <= 5,
    );
    expect(posts).toHaveLength(20); // 4 posts × 5 z-levels
    expect(posts.every(c => c.color === 0xffd500ff)).toBe(true);
  });

  it('gold rooms sit at (5,1) and (2,6) with 0.5-size caps', () => {
    const caps = HOUSE_CUBES.filter(c => c.s === 0.5);
    expect(caps).toHaveLength(2);
    expect(caps.map(c => `${c.x},${c.y}`).sort()).toEqual(['2,6', '5,1']);
  });

  it('roof follows z = 6 + min(min(x,7-x),min(y,7-y))', () => {
    const roof = HOUSE_CUBES.filter(c => c.z >= 6);
    expect(roof).toHaveLength(64);
    for (const c of roof) {
      const expected = 6 + Math.min(Math.min(c.x, 7 - c.x), Math.min(c.y, 7 - c.y));
      expect(c.z).toBe(expected);
    }
  });

  it('scale levels: 4^lv over [-10,10]', () => {
    expect(houseScale(0)).toBe(1);
    expect(houseScale(1)).toBe(4);
    expect(houseScale(-1)).toBeCloseTo(0.25, 6);
    expect(houseScale(HOUSE_LEVELS)).toBeCloseTo(Math.pow(4, HOUSE_LEVELS), 6);
  });

  it('argb parsing keeps RGB channel order', () => {
    expect(argbToRgb(0xffd500ff)).toEqual([0xd5, 0x00, 0xff]);
  });

  it('total cube count matches C++ draw order', () => {
    // 64 floor + 2 tower + 8 rooms + 20 posts + 64 roof = 158
    expect(HOUSE_CUBES).toHaveLength(158);
  });
});