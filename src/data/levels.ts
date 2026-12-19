/**
 * All 14 Nil Rider level definitions.
 *
 * Ported from HyperRogue rogueviz/nilrider/levels.cpp lines 410-998.
 * Each level has a name, bounding box, ASCII map, surface function, and goals.
 */

import type { hyperpoint } from '../math/hyperpoint';
import { degree } from '../math/operations';

import type { Goal } from './goals';
import {
  basicCheck,
  fullstopCheck,
  yplusCheck,
  skiCheck,
  awardStars,
  awardStarsDistance,
} from './goals';

import {
  rotPlane,
  longX,
  fHeisenberg0,
  fRotWell,
  geodesics0,
  geodesicsAt4,
  brachistochrone,
  spiralLevel,
  hilbertLevel,
  skiJumpSurface,
  fBumpy,
} from './surfaces';

// ─── Level flags ─────────────────────────────────────────────────

/** Polar coordinates level */
export const nrlPolar = 2; // Flag(1)

/** Ordered triangle collection */
export const nrlOrder = 4; // Flag(2)

/** Swap triangle order for collection */
export const nrlSwapTriangleOrder = 8; // Flag(3)

/** User-created level */
export const nrlUserCreated = 16; // Flag(4)

/** Jumping level (ski jump) */
export const nrlJumping = 32; // Flag(5)

// ─── Default block unit ──────────────────────────────────────────

/** Default block unit (dft_block in C++) */
const dft = 1;

// ─── Pixel per block ─────────────────────────────────────────────

/** Pixels per block constant */
export const pixelPerBlock = 16;

// ─── Level data type ─────────────────────────────────────────────

/** Level data definition */
export interface LevelData {
  /** Level name */
  name: string;
  /** Hotkey for selection */
  hotkey: string;
  /** Level flags (nrlPolar, nrlOrder, etc.) */
  flags: number;
  /** Stars needed to unlock */
  starsNeeded: number;
  /** Long description */
  longdesc: string;
  /** Bounding box min x */
  minx: number;
  /** Bounding box min y */
  miny: number;
  /** Bounding box max x */
  maxx: number;
  /** Bounding box max y */
  maxy: number;
  /** ASCII map tiles (each string is one row) */
  mapTiles: string[];
  /** Starting x position */
  startX: number;
  /** Starting y position */
  startY: number;
  /** Sub-levels */
  subLevels: LevelData[];
  /** Block scale (dft_block = 1) */
  scale: number;
  /** Surface height function */
  surface: (h: hyperpoint) => number;
  /** Level goals */
  goals: Goal[];
  /** Pixels per block */
  pixelPerBlock: number;
}

// ─── Level definitions ───────────────────────────────────────────

/**
 * 1. Trying to be horizontal (rotplane)
 * Surface: flat horizontal plane (rot_plane = 0)
 */
export const rotplane: LevelData = {
  name: 'Trying to be horizontal',
  hotkey: 'r',
  flags: 0,
  starsNeeded: 0,
  longdesc:
    'Collect all the triangles!\n\n' +
    'All the lines going through the center are horizontal.\n' +
    'However, this is Nil geometry. The other lines are NOT horizontal! Clockwise ones slope upwards, and counterclockwise ones slope downwards.\n' +
    'Your unicycle is powered only by the gravity. Use that to your advantage!',
  minx: -7.5 * dft,
  miny: 7.5 * dft,
  maxx: 7.5 * dft,
  maxy: -7.5 * dft,
  mapTiles: [
    'ggggggggggggggg',
    'ggggggfffgggggg',
    'ggggggfffgggggg',
    'gggg|ggggg|gggg',
    'ggg-*-----*-ggg',
    'gggg|ggggf|gggg',
    'ggGg|g+ggg|grgG',
    'gGgg|g|xgo|gggg',
    'ggGg|g|ggg|grgg',
    'gggg|g|ggg|gggg',
    'gg--*-+---*--gg',
    'gggg|ggggg|gggg',
    'gggggggGGgggggg',
    'ggggggggggggggg',
    'ggggggggggggggg',
  ],
  startX: 6,
  startY: 6,
  subLevels: [],
  scale: dft,
  surface: rotPlane,
  pixelPerBlock,
  goals: [
    { color: 0x40FF40, desc: 'Collect all the triangles in below 60 seconds', check: basicCheck(60, 999), achievementName: 'ROTPLANE', leaderboardName: 'Trying to be horizontal', sa: awardStars(100, 38, 60) },
    { color: 0xFFD500, desc: 'Collect all the triangles in below 38 seconds', check: basicCheck(38, 999), achievementName: 'ROTPLANE2', leaderboardName: '', sa: awardStars(100, 38, 60) },
  ],
};

/**
 * 2. A Long Track (longtrack)
 * Surface: saddle (long_x = x*y/2)
 */
export const longtrack: LevelData = {
  name: 'A Long Track',
  hotkey: 'l',
  flags: 0,
  starsNeeded: 100,
  longdesc: 'The main street is horizontal, as well as the lines orthogonal to it.',
  minx: 0 * dft,
  miny: 6.5 * dft,
  maxx: 64 * dft,
  maxy: -1.5 * dft,
  mapTiles: [
    'Ggggggggr!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!',
    'Ggggggggr!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!',
    'Ggggggggr!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!x!',
    'Ggggxgggr!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!',
    'gggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggggg',
    'ggggggggrggggggrggggggggrGggggggggGGggggGGGgggggGGGGggggggggggGG',
    '--------------------------------------------------------------*G',
    'gggggfffffggggggggggggggggggggggggggggggggggggggggggggggggggggGG',
  ],
  startX: 0,
  startY: 5,
  subLevels: [],
  scale: dft,
  surface: longX,
  pixelPerBlock,
  goals: [
    { color: 0xFFD500, desc: 'Collect the triangle in below 1:15', check: basicCheck(75, 999), achievementName: 'LONGTRACK', leaderboardName: '', sa: awardStars(100, 70, 75) },
    { color: 0xFF4040, desc: 'Stop where the triangle is in below 1:45', check: fullstopCheck(105, 999), achievementName: 'LONGTRACKSTOP', leaderboardName: '', sa: awardStars(100, 100, 105) },
    { color: 0x303030, desc: 'Reach the triangle without going on the right side of the road below 2:00', check: yplusCheck(120, 999), achievementName: 'LONGTRACKLEFT', leaderboardName: '', sa: awardStars(100, 105, 120) },
    { color: 0x40FF40, desc: 'Stop where the triangle is without reversing time', check: basicCheck(999, 0), achievementName: '', leaderboardName: 'A Long Track', sa: awardStars(100, 70, 200) },
  ],
};

/**
 * 3. Roads are Geodesics (geodesical)
 * Surface: helical geodesic at variable radius
 * Flags: nrlPolar
 */
export const geodesical: LevelData = {
  name: 'Roads are Geodesics',
  hotkey: 'g',
  flags: nrlPolar,
  starsNeeded: 300,
  longdesc:
    'Geodesics are the lines that are (locally) shortest. In the default settings, ' +
    'the space in Nil Rider is rendered according to the Fermat\'s principle, that is, ' +
    'light rays are assumed to be geodesics.\n\n' +
    'Geodesics in Nil are horizontal, vertical, and helical. ' +
    'In this level, all the roads are (fragments of) helical geodesics.',
  minx: -45 * degree,
  miny: 3 * dft,
  maxx: 225 * degree,
  maxy: 0,
  mapTiles: [
    'ffffffffffffffff',
    '----------------',
    '----------------',
    '*--------------*',
    '----------------',
    '----------------',
    '----------------',
    'bbbbbbbbbbbbbbbb',
  ],
  startX: 0,
  startY: 6,
  subLevels: [],
  scale: dft,
  surface: geodesics0,
  pixelPerBlock,
  goals: [
    { color: 0xFFD500, desc: 'Collect both triangles in below 30 seconds', check: basicCheck(30, 999), achievementName: 'GEODESICS', leaderboardName: '', sa: awardStars(100, 27, 30) },
    { color: 0x40FF40, desc: 'Collect both triangles without reversing time', check: basicCheck(999, 0), achievementName: '', leaderboardName: 'Roads are Geodesics', sa: awardStars(100, 27, 100) },
  ],
};

/**
 * 4. Helical Geodesic (geodesical4)
 * Surface: helical geodesic at fixed radius r=4
 * Flags: nrlPolar
 */
export const geodesical4: LevelData = {
  name: 'Helical Geodesic',
  hotkey: 's',
  flags: nrlPolar,
  starsNeeded: 500,
  longdesc: 'The main road here is a helical geodesic. Orthogonal lines are horizontal.',
  minx: -80 * degree,
  miny: 8.5 * dft,
  maxx: 260 * degree,
  maxy: 0.5 * dft,
  mapTiles: [
    '!!!!!!!!!!!!!!!!',
    'ffffffffffffffff',
    'gggggggggggggggg',
    'ggGggggggggGgggg',
    '+--------------*',
    'gggggGggggGggggg',
    'gggGgggggGgggggg',
    'ffffffffffffffff',
  ],
  startX: 0,
  startY: 5,
  subLevels: [],
  scale: dft,
  surface: geodesicsAt4,
  pixelPerBlock,
  goals: [
    { color: 0xFFD500, desc: 'Collect the triangle in below 35 seconds', check: basicCheck(35, 999), achievementName: 'HELICAL', leaderboardName: '', sa: awardStars(100, 33, 35) },
    { color: 0x40FF40, desc: 'Collect the triangle without reversing time', check: basicCheck(999, 0), achievementName: '', leaderboardName: 'Helical Geodesic', sa: awardStars(100, 35, 150) },
  ],
};

/**
 * 5. Heisenberg Zero (heisenberg0)
 * Surface: saddle (z = -x*y/2)
 */
export const heisenberg0: LevelData = {
  name: 'Heisenberg Zero',
  hotkey: 'z',
  flags: 0,
  starsNeeded: 700,
  longdesc: 'This is the plane z=0 in the Heisenberg group model of Nil. The roads are x=0, y=0 axes.',
  minx: -7.5 * dft,
  miny: 7.5 * dft,
  maxx: 7.5 * dft,
  maxy: -7.5 * dft,
  mapTiles: [
    'ggggggg|ggggggg',
    'grggggg|gggggrg',
    'gg*gggg|gggg*gg',
    'gggffgg|ggggggg',
    'gggffgg|ggfrggg',
    'ggggggg|gggggGg',
    'ggggggg|ggggggg',
    '-------+-------',
    'ggggggg|ggggggg',
    'gggGgog|ggggggg',
    'ggggggg|ggrgrgg',
    'gggGgGg|ggggggg',
    'gg*gggg|gggg*gg',
    'grggggg|gggggrg',
    'ggggggg|ggggggg',
  ],
  startX: 8,
  startY: 8,
  subLevels: [],
  scale: dft,
  surface: fHeisenberg0,
  pixelPerBlock,
  goals: [
    { color: 0x40FFd0, desc: 'Collect all triangles in below 0:55', check: basicCheck(55, 999), achievementName: 'HZERO', leaderboardName: '', sa: awardStars(100, 51, 55) },
    { color: 0x40c040, desc: 'Collect all triangle without reversing time', check: basicCheck(999, 0), achievementName: '', leaderboardName: 'Heisenberg Zero', sa: awardStars(100, 51, 200) },
  ],
};

/**
 * 6. Deep Well (rotwell)
 * Surface: paraboloid (z = x^2 + y^2)
 * Flags: nrlOrder
 */
export const rotwell: LevelData = {
  name: 'Deep Well',
  hotkey: 'd',
  flags: nrlOrder,
  starsNeeded: 900,
  longdesc:
    'Can you escape this well?\n\n' +
    'The sculpture in the center is built around eight helical geodesics which start in a point on the floor, and all cross in a point in the sky. Try to find that point and ' +
    'look below!\n\n' +
    'Note: you can move the camera freely (using the arrow keys and PageUp/Down/Home/End) while the game is paused.',
  minx: -7.5 * dft,
  miny: 7.5 * dft,
  maxx: 7.5 * dft,
  maxy: -7.5 * dft,
  mapTiles: [
    'ggggggggggggggg',
    'gogggggggggggog',
    'ggggg--*--ggggg',
    'gggg*ggggg*gggg',
    'ggg*ggGfGgg*ggg',
    'gg|ggfgggfgg|gg',
    'gg|gGgggggGg|gg',
    'gg*gfggxggfg*gg',
    'gg|gGgggggGg|gg',
    'gg|ggfgggfgg|gg',
    'ggg*ggGfGgg*ggg',
    'gggg*ggggg*gggg',
    'ggggg--*--ggggg',
    'gogggggggggggog',
    'ggggggggggggggg',
  ],
  startX: 8,
  startY: 8,
  subLevels: [],
  scale: dft,
  surface: fRotWell,
  pixelPerBlock,
  goals: [
    { color: 0xFFD500, desc: 'Collect all triangles below 1:25', check: basicCheck(85, 999), achievementName: 'ROTWELL', leaderboardName: '', sa: awardStars(100, 80, 85) },
    { color: 0x40c040, desc: 'Collect all triangle without reversing time', check: basicCheck(999, 0), achievementName: '', leaderboardName: 'Deep Well', sa: awardStars(100, 80, 250) },
  ],
};

/**
 * 7. Labyrinth (labyrinth)
 * Surface: flat horizontal plane (rot_plane = 0)
 * Scale: 0.5 (squares have half usual length)
 */
export const labyrinth: LevelData = {
  name: 'Labyrinth',
  hotkey: 'l',
  flags: 0,
  starsNeeded: 1100,
  longdesc:
    'You will have to go clockwise this time!\n\n' +
    'The squares of this level have half of their usual length.',
  minx: -7.5 * dft / 2,
  miny: 7.5 * dft / 2,
  maxx: 7.5 * dft / 2,
  maxy: -7.5 * dft / 2,
  mapTiles: [
    'ogggrfffffffffo',
    'g*ggrgggggggggg',
    'ggggrgggggggggg',
    'ggggrgggggggggg',
    'ggggrgggrrggggg',
    'ggggrgGGGrrgggg',
    'ggggrGgggGrgggg',
    'ggggrGgxgGrgggg',
    'ggggrGgggGrgggg',
    'ggggrrGGGrrgggg',
    'gggggrrrrrggggg',
    'ggggggggggggggg',
    'ggggggggggggggg',
    'ggggggggggggggg',
    'offfffffffffffo',
  ],
  startX: 8,
  startY: 8,
  subLevels: [],
  scale: dft,
  surface: rotPlane,
  pixelPerBlock,
  goals: [
    { color: 0xFFD500, desc: 'Collect the triangle in below 1:15', check: basicCheck(75, 999), achievementName: 'LABYRINTH', leaderboardName: '', sa: awardStars(100, 65, 75) },
    { color: 0x40c040, desc: 'Collect all triangle without reversing time', check: basicCheck(999, 0), achievementName: '', leaderboardName: 'Labyrinth', sa: awardStars(100, 75, 250) },
  ],
};

/**
 * 8. Obstacle Course (obstacle)
 * Surface: saddle (long_x = x*y/2)
 */
export const obstacle: LevelData = {
  name: 'Obstacle Course',
  hotkey: 'o',
  flags: 0,
  starsNeeded: 1200,
  longdesc: 'The main street is horizontal, as well as the lines orthogonal to it.',
  minx: 0 * dft,
  miny: 2.5 * dft,
  maxx: 64 * dft,
  maxy: -2.5 * dft,
  mapTiles: [
    'ggggggGrggGrgggggggggggggggggggggGrxgggggggggGrggggggggGrggggggo',
    'ggggggGrggGrgggGrgggggGrgggggggggGrgggggggggggggGrgggggGrggggggo',
    '-----------r----r------r----r-----r--r---------r---------------*',
    'ggggggGrgggggggGrgggggGrggggggggggggGrggggggGrgggggggggGrggggggo',
    'ggggggGrgggggggGrgggggggggggggggggggGrgggggggggGrggggggGrggggggo',
  ],
  startX: 0,
  startY: 4,
  subLevels: [],
  scale: dft,
  surface: longX,
  pixelPerBlock,
  goals: [
    { color: 0xFFFFC0, desc: 'Collect the triangle in below 1:25, reversing time at most 3 times', check: basicCheck(85, 3), achievementName: 'OBSTACLE1', leaderboardName: '', sa: awardStars(100, 70, 85) },
    { color: 0xFFD500, desc: 'Collect the triangle in below 1:10, reversing time at most 3 times', check: basicCheck(70, 3), achievementName: 'OBSTACLE2', leaderboardName: '', sa: awardStars(100, 65, 70) },
    { color: 0x40c040, desc: 'Collect the triangle without reversing time', check: basicCheck(999, 0), achievementName: '', leaderboardName: 'Obstacle Course', sa: awardStars(100, 65, 200) },
  ],
};

/**
 * 9. Square Spiral (spirallev)
 * Surface: complex spiral built from blocks
 */
export const spirallev: LevelData = {
  name: 'Square Spiral',
  hotkey: 's',
  flags: 0,
  starsNeeded: 1300,
  longdesc: 'The projection of this track is shaped like a square spiral.',
  minx: 0.5 * dft,
  miny: 16.5 * dft,
  maxx: 16.5 * dft,
  maxy: 0.5 * dft,
  mapTiles: [
    '!!!!!!!!!!!!!!!!',
    'rgggggggggggggr!',
    'g+-----------+g!',
    'g|gGgggggggGg|g!',
    'g|G!!!!!!!!!G|g!',
    'g|g!rgggggr!g|g!',
    'g|g!g*---+g!g|g!',
    'g|g!rgggg|g!g|g!',
    'g|G!!!!!x|g!g|g!',
    'g|gGgggGg|g!g|g!',
    'g+-------+g!g|g!',
    'rgggggggggr!g|g!',
    '!!!!!!!!!!!!G|g!',
    'fffggggggggGg|g!',
    '-------------+g!',
    'ggggggggggggggr!',
  ],
  startX: 1,
  startY: 15.4,
  subLevels: [],
  scale: dft,
  surface: spiralLevel,
  pixelPerBlock,
  goals: [
    { color: 0xFFD500, desc: 'Collect the triangle in below 60 seconds', check: basicCheck(60, 999), achievementName: 'SPIRAL2', leaderboardName: '', sa: awardStars(100, 56, 60) },
    { color: 0xFF4040, desc: 'Collect the triangle in below 70 seconds', check: basicCheck(70, 999), achievementName: 'SPIRAL1', leaderboardName: '', sa: awardStars(100, 56, 60) },
    { color: 0x40c040, desc: 'Collect the triangle without reversing time', check: basicCheck(999, 0), achievementName: '', leaderboardName: 'Square Spiral', sa: awardStars(100, 60, 200) },
  ],
};

/**
 * 10. Hilbert's Curve (hilbertlev)
 * Surface: complex Hilbert curve built from blocks
 */
export const hilbertlev: LevelData = {
  name: "Hilbert's Curve",
  hotkey: 's',
  flags: 0,
  starsNeeded: 1400,
  longdesc: 'The projection of this track is shaped like the Hilbert curve.',
  minx: 0.5 * dft,
  miny: 16.5 * dft,
  maxx: 16.5 * dft,
  maxy: 0.5 * dft,
  mapTiles: [
    '!!!!!!!!!!!!!!!!',
    'ggg!rgggGGGgggr!',
    'g*g!gf-------fg!',
    'g|g!g|ggGGGgg|g!',
    'g|g!g|g!!!!!g|g!',
    'g|gxg|g!rgggg|g!',
    'gf---fg!gf---fg!',
    'rgggggr!g|ggggr!',
    '!!!!!!!!g|o!!!!!',
    'rgggggr!g|ggggr!',
    'gf---fg!gf---fg!',
    'g|ggg|g!rgggg|g!',
    'g|g!x|g!!!!!g|g!',
    'g|g!g|ggGGGgg|g!',
    'g|g!gf-------fg!',
    'g|g!rgggGGGgggr!',
  ],
  startX: 2.4,
  startY: 15.4,
  subLevels: [],
  scale: dft,
  surface: hilbertLevel,
  pixelPerBlock,
  goals: [
    { color: 0xFFD500, desc: 'Collect the triangle in below 55 seconds', check: basicCheck(55, 999), achievementName: 'HILBERT', leaderboardName: '', sa: awardStars(100, 50, 55) },
    { color: 0xFF4040, desc: 'Collect the triangle in below 60 seconds', check: basicCheck(60, 999), achievementName: '', leaderboardName: "Hilbert's Curve", sa: awardStars(100, 50, 60) },
  ],
};

/**
 * 11. Cycloid slalom (cycloid_slalom)
 * Surface: brachistochrone
 * Flags: nrlSwapTriangleOrder
 */
export const cycloidSlalom: LevelData = {
  name: 'Cycloid slalom',
  hotkey: 'c',
  flags: nrlSwapTriangleOrder,
  starsNeeded: 1500,
  longdesc:
    'The main street is a brachistochrone. If you were not moving north/south, ' +
    'it would be the fastest path to get to the goal. Is it still the case ' +
    'in these physics? Definitely not if you have to collect on the way!',
  minx: -0.5 * dft,
  miny: 2.5 * dft,
  maxx: 63.5 * dft,
  maxy: -2.5 * dft,
  mapTiles: [
    'gggggggG*GggggrgggggG*GgggggrggggggG*GgggggrggggG*Rgggggrggggggo',
    'gggggggGGGggggggggggGGGggggggggggggGGGggggggggggGGGggggggggggggo',
    '---------------------------------------------------------------*',
    'gggggggggggggGGGgggggggggggGGGggggggggggggGGGggggggggggGGGgggggo',
    'ggggggggrggggG*GgggggrgggggG*GggggggrgggggG*GggggrgggggG*Ggggggo',
  ],
  startX: 0,
  startY: 2,
  subLevels: [],
  scale: dft,
  surface: brachistochrone,
  pixelPerBlock,
  goals: [
    { color: 0xFFFFC0, desc: 'Collect all triangles in below 1:25, reversing time at most 3 times', check: basicCheck(85, 3), achievementName: 'CYCLOID1', leaderboardName: '', sa: awardStars(100, 60, 85) },
    { color: 0xFFD500, desc: 'Collect all triangles in below 1:10, reversing time at most 3 times', check: basicCheck(70, 3), achievementName: 'CYCLOID2', leaderboardName: '', sa: awardStars(100, 60, 70) },
    { color: 0x40c040, desc: 'Collect the triangle without reversing time', check: basicCheck(999, 0), achievementName: '', leaderboardName: 'Cycloid slalom', sa: awardStars(100, 60, 200) },
  ],
};

/**
 * 12. Multi-floor (multifloor)
 * Surface: flat horizontal plane (rot_plane = 0)
 */
export const multifloor: LevelData = {
  name: 'Multi-floor',
  hotkey: 'm',
  flags: 0,
  starsNeeded: 1600,
  longdesc:
    'There are triangles on the floors below. I mean, DIRECTLY below.\n\n' +
    'Hopefully, you can abuse how straight lines work in this geometry to reach them!',
  minx: -1.5 * dft,
  miny: 1.5 * dft,
  maxx: 1.5 * dft,
  maxy: -1.5 * dft,
  mapTiles: [
    'ggg',
    'ggg',
    'ggg',
  ],
  startX: 0,
  startY: 1,
  subLevels: [],
  scale: dft,
  surface: rotPlane,
  pixelPerBlock,
  goals: [
    { color: 0x40FF40, desc: 'Collect all the triangles in below 300 seconds, reversing time at most 3 times', check: basicCheck(300, 3), achievementName: 'MULTIFLOOR', leaderboardName: '', sa: awardStars(100, 100, 300) },
    { color: 0xFFD500, desc: 'Collect all the triangles in below 150 seconds, reversing time at most once', check: basicCheck(150, 1), achievementName: 'MULTIFLOOR2', leaderboardName: '', sa: awardStars(100, 100, 150) },
  ],
};

/**
 * 13. Ski Jumping (skijump)
 * Surface: ski jump ramp
 * Flags: nrlJumping
 */
export const skijump: LevelData = {
  name: 'Ski Jumping',
  hotkey: 'r',
  flags: nrlJumping,
  starsNeeded: 1700,
  longdesc: 'Try to jump far away!',
  minx: -0.5 * dft,
  miny: 2.5 * dft,
  maxx: 15.5 * dft,
  maxy: -2.5 * dft,
  mapTiles: [
    '!!!!!!!!!~~~~~~~',
    '!!!!!!!!!~~~~~~~',
    '-----!!!!~~~~~*~',
    '!!!!!!!!!~~~~~~~',
    '!!!!!!!!!~~~~~~~',
  ],
  startX: 0,
  startY: 2,
  subLevels: [],
  scale: dft,
  surface: skiJumpSurface,
  pixelPerBlock,
  goals: [
    { color: 0x40c040, desc: 'Jump as far as you can', check: skiCheck, achievementName: '', leaderboardName: 'Ski Jumping', sa: awardStarsDistance },
  ],
};

/**
 * 14. Bumpy Ride (bumpy)
 * Surface: bumpy terrain with sinusoidal perturbations
 */
export const bumpy: LevelData = {
  name: 'Bumpy Ride',
  hotkey: 'b',
  flags: 0,
  starsNeeded: 1800,
  longdesc: 'The main street is horizontal, as well as the lines orthogonal to it.',
  minx: 0 * dft,
  miny: 2.5 * dft,
  maxx: 64 * dft,
  maxy: -2.5 * dft,
  mapTiles: [
    '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~o',
    '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~o',
    '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~*',
    '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~o',
    '~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~o',
  ],
  startX: 0,
  startY: 4,
  subLevels: [],
  scale: dft,
  surface: fBumpy,
  pixelPerBlock,
  goals: [
    { color: 0xFFFFC0, desc: 'Collect the triangle in below 1:25, reversing time at most 3 times', check: basicCheck(85, 3), achievementName: 'BUMPY', leaderboardName: 'Bumpy Ride', sa: awardStars(100, 60, 85) },
  ],
};

// ─── Level collection ────────────────────────────────────────────

/** All 14 level definitions in order */
export const allLevels: LevelData[] = [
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
];

/** Current level pointer (starts at rotplane) */
export let curlev: LevelData = rotplane;

/** Set the current level */
export function setCurlev(level: LevelData): void {
  curlev = level;
}
