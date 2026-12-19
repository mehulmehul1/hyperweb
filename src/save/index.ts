/**
 * Save/replay module for Nil Rider web port.
 *
 * Re-exports replay primitives, ghost simulation, and save-file
 * serialization ported from HyperRogue rogueviz/nilrider/.
 */

export {
  H_UNITS,
  H_MUL,
  headingToInt,
  intToHeading,
  applyRle,
  newReplayName,
  formatTimer,
  formatTimerGoal,
  makeColorScheme,
  myScheme,
} from './replay';
export type {
  ColorScheme,
  ManualReplay,
  PlanPoint,
  PlanReplay,
  Ghost,
} from './replay';

export {
  getSpline,
  simulate,
  headingsToHistory,
  loadPlanAsGhost,
  loadManualAsGhost,
  loadAllGhosts,
  saveManualReplay,
} from './ghosts';
export type { SimContext } from './ghosts';

export {
  serializeSave,
  parseSave,
  hexColors,
} from './SaveFile';
export type {
  LevelSaveData,
  SaveFileData,
} from './SaveFile';
