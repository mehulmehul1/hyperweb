/**
 * Nil Rider save-file serialization/parsing.
 *
 * Ported from HyperRogue rogueviz/nilrider/save.cpp save() / load() /
 * load_colors(). The file format is line-oriented:
 *
 *   NilRider version 2.0
 *   *RECORD            → level name, "{i} {g} {time}" (i: 0=manual, 1=plan)
 *   *COLORS            (then a blank line)
 *   *RLE               (then a blank line)
 *   *FILE filename     (only for nrlUserCreated levels)
 *   *MANUAL            → level name, replay name, 4 hex colors, size,
 *                        then "rep heading" lines (RLE pairs) and a blank line
 *   *PLANNING          → level name, replay name, 4 hex colors, size,
 *                        then "%.6f %.6f %.6f %.6f" lines (at[0] at[1] vel[0] vel[1])
 *                        and a blank line
 *
 * NOTES:
 *  - Blank lines are skipped everywhere (C++ scanline_noblank).
 *  - Legacy files without the *RLE marker store manual replays as one
 *    heading int per line; they load as {1, h} pairs (no RLE compression).
 *  - Plan points store only at[0], at[1], vel[0], vel[1]; the remaining
 *    components default to C0 = [0,0,0,1] on load (C++ plan.resize(size, {C0,C0})).
 *  - *FILE only records the filename in the parse result (warnings); the
 *    pure module cannot load external level definitions.
 */

import type { hyperpoint } from '../math/hyperpoint';
import { C0 } from '../math/operations';
import { allLevels, nrlUserCreated } from '../data/levels';
import type { LevelData } from '../data/levels';
import { applyRle, makeColorScheme } from './replay';
import type { ColorScheme, ManualReplay, PlanReplay } from './replay';

/** Per-level persisted data: records + attached replays. */
export interface LevelSaveData {
  level: LevelData;
  /**
   * Best times per goal: records[0] = manual replays, records[1] = plan replays.
   * index g = goals[g]; value 0 = no record.
   */
  records: [number[], number[]];
  manualReplays: ManualReplay[];
  planReplays: PlanReplay[];
  /** Saved filename for nrlUserCreated levels (only used when level.flags & nrlUserCreated). */
  filename?: string;
}

/** A parsed/serialized save file. */
export interface SaveFileData {
  version: string;
  levels: LevelSaveData[];
  /** Non-fatal parse notes (unknown levels, unknown blocks, skipped files). */
  warnings: string[];
}

/** Format a color as 8 lowercase hex digits — matches C++ "%08x". */
function hexColor(c: number): string {
  return (c >>> 0).toString(16).padStart(8, '0');
}

/** Format a color scheme as "wheel1 wheel2 seat seatpost". */
export function hexColors(cs: ColorScheme): string {
  return `${hexColor(cs.wheel1)} ${hexColor(cs.wheel2)} ${hexColor(cs.seat)} ${hexColor(cs.seatpost)}`;
}

/**
 * Serialize save data to the Nil Rider text format.
 * Matches C++ save() (save.cpp:16-55) block-for-block.
 */
export function serializeSave(data: SaveFileData): string {
  const lines: string[] = [];
  lines.push(`NilRider version ${data.version}`);

  // Records: for each level, for i in {0,1}, each nonzero goal time.
  for (const lsd of data.levels) {
    for (let i = 0; i < 2; i++) {
      const qg = lsd.records[i].length;
      for (let g = 0; g < qg; g++) {
        const t = lsd.records[i][g];
        if (t) {
          lines.push('*RECORD');
          lines.push(lsd.level.name);
          lines.push(`${i} ${g} ${t.toFixed(6)}`);
        }
      }
    }
  }

  lines.push('*COLORS');
  lines.push('');
  lines.push('*RLE');
  lines.push('');

  for (const lsd of data.levels) {
    if ((lsd.level.flags & nrlUserCreated) !== 0) {
      lines.push('*FILE');
      lines.push(lsd.filename ?? lsd.level.name);
    }
    for (const r of lsd.manualReplays) {
      lines.push('*MANUAL');
      lines.push(lsd.level.name);
      lines.push(r.name);
      lines.push(hexColors(r.cs));
      lines.push(String(r.headings.length));
      for (const [rep, h] of r.headings) lines.push(`${rep} ${h}`);
      lines.push('');
    }
    for (const r of lsd.planReplays) {
      lines.push('*PLANNING');
      lines.push(lsd.level.name);
      lines.push(r.name);
      lines.push(hexColors(r.cs));
      lines.push(String(r.plan.length));
      for (const pt of r.plan) {
        lines.push(
          `${pt.at[0].toFixed(6)} ${pt.at[1].toFixed(6)} ${pt.vel[0].toFixed(6)} ${pt.vel[1].toFixed(6)}`,
        );
      }
      lines.push('');
    }
  }

  return lines.join('\n') + '\n';
}

/** Look up a level by name; null when unknown (C++ level_by_name). */
function levelByName(name: string, levels: LevelData[]): LevelData | undefined {
  return levels.find((l) => l.name === name);
}

/** Get (or create) the LevelSaveData for a level. */
function levelSave(out: SaveFileData, level: LevelData): LevelSaveData {
  let lsd = out.levels.find((l) => l.level === level);
  if (!lsd) {
    const zero = level.goals.map(() => 0);
    lsd = {
      level,
      records: [[...zero], [...zero]],
      manualReplays: [],
      planReplays: [],
    };
    out.levels.push(lsd);
  }
  return lsd;
}

/**
 * Parse a Nil Rider save file. Matches C++ load() (save.cpp:58-138).
 * Throws on structural corruption (bad version, size bounds); unknown
 * level references and unknown blocks are reported in data.warnings.
 */
export function parseSave(text: string, levels: LevelData[] = allLevels): SaveFileData {
  const warnings: string[] = [];
  const out: SaveFileData = { version: '', levels: [], warnings };
  const fileLines = text.split(/\r?\n/);
  let idx = 0;
  let haveColors = false;
  let haveRle = false;

  /** Next non-blank line, or throw at EOF (C++ scanline_noblank + feof loop). */
  const nextLine = (): string => {
    while (idx < fileLines.length) {
      const line = fileLines[idx++];
      if (line.trim() === '') continue;
      return line;
    }
    throw new Error('unexpected end of save file');
  };

  /** Parse "rep heading" (haveRle) or a bare heading int (legacy). */
  const readHeadings = (size: number): [number, number][] => {
    const headings: [number, number][] = [];
    if (haveRle) {
      for (let k = 0; k < size; k++) {
        const [repStr, hStr] = nextLine().trim().split(/\s+/);
        headings.push([parseInt(repStr, 10), parseInt(hStr, 10)]);
      }
    } else {
      // Legacy: one heading int per line, then upstream RLE-compresses it
      // (save.cpp:120-125: apply_rle(h)).
      const h: number[] = [];
      for (let k = 0; k < size; k++) h.push(parseInt(nextLine(), 10));
      headings.push(...applyRle(h));
    }
    return headings;
  };

  /** Parse a size line with the C++ bounds check (0..1000000). */
  const readSize = (block: string): number => {
    const size = parseInt(nextLine(), 10);
    if (!Number.isInteger(size) || size < 0 || size > 1000000) {
      throw new Error(`bad size in ${block}`);
    }
    return size;
  };

  /** Parse colors when haveColors, else random scheme (C++ load_colors). */
  const readColors = (): ColorScheme => {
    if (!haveColors) return makeColorScheme(2);
    const line = nextLine().trim();
    const parts = line.split(/\s+/);
    if (parts.length !== 4) throw new Error(`bad color line: ${line}`);
    const parsed = parts.map((p) => {
      const v = parseInt(p, 16);
      if (!Number.isInteger(v)) throw new Error(`bad color token: ${p}`);
      return v >>> 0;
    });
    return { wheel1: parsed[0], wheel2: parsed[1], seat: parsed[2], seatpost: parsed[3] };
  };

  // Version line.
  const ver = nextLine();
  if (!ver.startsWith('NilRider version ')) {
    throw new Error(`bad version line: ${ver}`);
  }
  out.version = ver.slice('NilRider version '.length);

  while (idx < fileLines.length) {
    while (idx < fileLines.length && fileLines[idx].trim() === '') idx++;
    if (idx >= fileLines.length) break;
    const s = fileLines[idx++].trim();
    if (s === '*COLORS') { haveColors = true; continue; }
    if (s === '*RLE') { haveRle = true; continue; }
    if (s === '*FILE') {
      // Pure module cannot load external level files; record and skip.
      warnings.push(`skipped level file '${nextLine()}'`);
      continue;
    }
    if (s === '*MANUAL') {
      const levelName = nextLine();
      const replayName = nextLine();
      const cs = readColors();
      const size = readSize('*MANUAL');
      const headings = readHeadings(size);
      const level = levelByName(levelName, levels);
      if (level) {
        levelSave(out, level).manualReplays.push({ name: replayName, cs, headings });
      } else {
        warnings.push(`error: unknown level '${levelName}'`);
      }
      continue;
    }
    if (s === '*PLANNING') {
      const levelName = nextLine();
      const replayName = nextLine();
      const cs = readColors();
      const size = readSize('*PLANNING');
      const plan: PlanReplay['plan'] = [];
      for (let k = 0; k < size; k++) {
        const parts = nextLine().trim().split(/\s+/);
        if (parts.length !== 4) throw new Error(`bad plan point: ${parts.join(' ')}`);
        const nums = parts.map(parseFloat);
        const at: hyperpoint = [nums[0], nums[1], C0[2], C0[3]];
        const vel: hyperpoint = [nums[2], nums[3], C0[2], C0[3]];
        plan.push({ at, vel });
      }
      const level = levelByName(levelName, levels);
      if (level) {
        levelSave(out, level).planReplays.push({ name: replayName, cs, plan });
      } else {
        warnings.push(`error: unknown level '${levelName}'`);
      }
      continue;
    }
    if (s === '*RECORD') {
      const levelName = nextLine();
      const [iStr, gStr, tStr] = nextLine().trim().split(/\s+/);
      const i = parseInt(iStr, 10);
      const g = parseInt(gStr, 10);
      const t = parseFloat(tStr);
      const level = levelByName(levelName, levels);
      if (level) {
        const qg = level.goals.length;
        if (i < 0 || i > 1) warnings.push(`error: wrong number as i (${i})`);
        if (g < 0 || g >= qg) warnings.push(`error: wrong goal index (${g})`);
        const lsd = levelSave(out, level);
        if (i >= 0 && i <= 1 && g >= 0 && g < qg) {
          if (lsd.records[i].length <= g) {
            const zero = level.goals.map(() => 0);
            lsd.records[i] = zero;
          }
          lsd.records[i][g] = t;
        }
      } else {
        warnings.push(`error: unknown level '${levelName}'`);
      }
      continue;
    }
    warnings.push(`error: unknown content ${s}`);
  }
  return out;
}
