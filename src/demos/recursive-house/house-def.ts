/**
 * House definition — 1:1 port of the cube placement in
 * hyperrogue/rogueviz/recursive-house.cpp:13-61 (draw_recursive_house_at).
 *
 * Every `cube(x, y, z, color, s)` call becomes one Cube record. The cube
 * primitive draws the 6 faces of a unit cube centered at origin, scaled by
 * `s`, translated by (x-3.5, y-3.5, z-3.5), then scaled globally by
 * exp(lv * log(4)) per level copy.
 *
 * Colors are 0xAARRGGBB as in the C++ source.
 */

export interface Cube {
  x: number; y: number; z: number;
  /** ARGB color, e.g. 0x103010FF */
  color: number;
  /** scale factor */
  s: number;
}

/** 8×8 floor at z=0, dark green 0x103010FF */
function floorTiles(): Cube[] {
  const cubes: Cube[] = [];
  for (let x = 0; x <= 7; x++) {
    for (let y = 0; y <= 7; y++) {
      cubes.push({ x, y, z: 0, color: 0x103010ff, s: 1 });
    }
  }
  return cubes;
}

/** Central tower at (3.5, 3.5), z 1..2, light gray */
function towers(): Cube[] {
  return [
    { x: 3.5, y: 3.5, z: 1, color: 0xc0c0c0ff, s: 1 },
    { x: 3.5, y: 3.5, z: 2, color: 0xc0c0c0ff, s: 1 },
  ];
}

/** Two offset rooms, each a stack with a half-size cap and a gold roof */
function rooms(): Cube[] {
  return [
    // blue room at (5,1)
    { x: 5, y: 1, z: 1, color: 0x202080ff, s: 1 },
    { x: 5, y: 1, z: 2, color: 0x202060ff, s: 1 },
    { x: 5, y: 1, z: 2.75, color: 0x202080ff, s: 0.5 },
    { x: 5, y: 1, z: 3.5, color: 0xc0c020ff, s: 1 },
    // purple room at (2,6)
    { x: 2, y: 6, z: 1, color: 0x802080ff, s: 1 },
    { x: 2, y: 6, z: 2, color: 0x602060ff, s: 1 },
    { x: 2, y: 6, z: 2.75, color: 0x802080ff, s: 0.5 },
    { x: 2, y: 6, z: 3.5, color: 0xc0c020ff, s: 1 },
  ];
}

/** Four gold corner posts, z 1..5 */
function cornerPosts(): Cube[] {
  const posts: Cube[] = [];
  for (const x of [0, 7]) {
    for (const y of [0, 7]) {
      for (let z = 1; z <= 5; z++) {
        posts.push({ x, y, z, color: 0xffd500ff, s: 1 });
      }
    }
  }
  return posts;
}

/** Stepped pyramid roof: z = 6 + min(min(x,7-x), min(y,7-y)), dark red */
function roof(): Cube[] {
  const cubes: Cube[] = [];
  for (let x = 0; x <= 7; x++) {
    for (let y = 0; y <= 7; y++) {
      const z = 6 + Math.min(Math.min(x, 7 - x), Math.min(y, 7 - y));
      cubes.push({ x, y, z, color: 0x703030ff, s: 1 });
    }
  }
  return cubes;
}

/** All cubes of one house copy, in C++ draw order (floors, tower, rooms, posts, roof). */
export const HOUSE_CUBES: Cube[] = [
  ...floorTiles(),
  ...towers(),
  ...rooms(),
  ...cornerPosts(),
  ...roof(),
];

/** Center of the 8×8 block, matching the C++ `-3.5` offsets. */
export const HOUSE_CENTER = 3.5;

/** Number of level copies on each side of 0 (C++ `for lv in [-10..10]`). */
export const HOUSE_LEVELS = 10;

/** Log base of the self-similarity scale (C++ `log(4)` scaling). */
export const HOUSE_SCALE_LOG = Math.log(4);

/**
 * Scale of a house copy at level lv: 4^lv.
 * C++ recursive-house.cpp:38 `h *= exp(lv * log(4))`.
 */
export function houseScale(lv: number): number {
  return Math.exp(lv * HOUSE_SCALE_LOG);
}

/** Parse 0xAARRGGBB into [r,g,b]. */
export function argbToRgb(color: number): [number, number, number] {
  return [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
}