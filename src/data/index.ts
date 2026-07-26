/**
 * Data module for Nil Rider levels, colors, goals, and surfaces.
 *
 * Re-exports all game data ported from HyperRogue C++ source.
 */

// ─── Colors and submaps ──────────────────────────────────────────
export { bcols, submaps, pixel_per_block } from './colors';

// ─── Goal types and checkers ─────────────────────────────────────
export {
  eGoalResult,
  type GoalChecker,
  type StarAwarder,
  type Goal,
  type CheckerParam,
  type TimestampLike,
  type LevelLike,
  all,
  basicCheck,
  getAny,
  getOrdered,
  yplusCheck,
  fullstopCheck,
  skiCheck,
  awardStars,
  awardStarsDistance,
} from './goals';

// ─── Surface functions ───────────────────────────────────────────
export {
  fHeisenberg0,
  rotPlane,
  fRotWell,
  longX,
  cycloid,
  cycloidWave,
  brachistochrone,
  geodesics0,
  geodesicsAt4,
  fBumpy,
  skiJumpSurface,
  spiralLevel,
  hilbertLevel,
} from './surfaces';

// ─── Level definitions ───────────────────────────────────────────
export {
  nrlPolar,
  nrlOrder,
  nrlSwapTriangleOrder,
  nrlUserCreated,
  nrlJumping,
  pixelPerBlock,
  type LevelData,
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
  allLevels,
  curlev,
  setCurlev,
} from './levels';
