/**
 * Custom `.nrl` level loader.
 *
 * Ported from HyperRogue rogueviz/nilrider/level.cpp:585-670 (`load_level`).
 * The C++ loader reads a text file, mutates the global `bcols` / `submaps`
 * tables and swaps a `level` into `all_levels`. This port is pure: text in,
 * data out. `PIXEL` / `BLOCK` overrides are returned as records for the caller
 * to merge into `bcols` / `submaps` (see ./colors.ts) instead of being written
 * into those tables.
 *
 * Supported directives: `#` comments, NAME, DESC, BOUNDS, START, MAP, PIXEL,
 * BLOCK, LAYER, FUNCTION. Unknown directives are ignored (as upstream does)
 * but reported in `warnings`.
 *
 * Not ported: the `FUNCTION <expression>` surface parser (HyperRogue's
 * exp_parser) and the `all_levels` name-collision / replacement logic. Both are
 * documented at their call sites below.
 */

import type { LevelData } from './levels';
import { nrlUserCreated, pixelPerBlock } from './levels';
import { rotPlane, fHeisenberg0, fRotWell, longX } from './surfaces';
import { basicCheck, awardStars } from './goals';

// ─── Result type ────────────────────────────────────────────────

/** Everything a `.nrl` file produces. */
export interface NrlLoadResult {
  /** The main level (sub-levels hang off `level.subLevels`). */
  level: LevelData;
  /** `PIXEL <char><hex>` overrides, keyed by char, values 0xRRGGBBAA. */
  pixels: Record<string, number>;
  /** `BLOCK <char>` overrides: 16 rows of exactly `pixelPerBlock` chars. */
  blocks: Record<string, string[]>;
  /** Non-fatal diagnostics (e.g. an unported FUNCTION expression). */
  warnings: string[];
}

/** Optional context for {@link loadNrlLevel}. */
export interface NrlLoadOptions {
  /** File name, used only to make error messages and warnings specific. */
  filename?: string;
}

// ─── Line reading (C++ fhstream + scanline_noblank) ────────────

/** Characters `scanline_noblank` strips (hprint.cpp:361-366). */
const NOBLANK = new Set(['\t', '\r', ' ', '\n']);

function trimNoblank(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && NOBLANK.has(s[a])) a++;
  while (b > a && NOBLANK.has(s[b - 1])) b--;
  return s.slice(a, b);
}

/**
 * Sequential line reader over an in-memory text, emulating `fhstream`:
 * `next()` returns the next line trimmed like `scanline_noblank`, or null at
 * EOF. Lines are split on '\n' only, so a lone '\r' is trimmed like upstream.
 */
class LineReader {
  private readonly lines: string[];
  private pos = 0;

  constructor(text: string) {
    this.lines = text.split('\n');
  }

  next(): string | null {
    if (this.pos >= this.lines.length) return null;
    return trimNoblank(this.lines[this.pos++]);
  }
}

// ─── sscanf look-alikes ────────────────────────────────────────

/** Prefix of a C `%lf` conversion. */
const NUM_PREFIX = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;

/**
 * Read `count` whitespace-separated doubles, like `sscanf(param, "%lf%lf...")`
 * returning `count` on success. Returns null on the first failed conversion
 * (so a short BOUNDS/START line is rejected, exactly as upstream).
 */
function scanDoubles(param: string, count: number): number[] | null {
  const out: number[] = [];
  let rest = param;
  for (let i = 0; i < count; i++) {
    rest = rest.replace(/^\s+/, '');
    const m = NUM_PREFIX.exec(rest);
    if (!m) return null;
    out.push(Number(m[0]));
    rest = rest.slice(m[0].length);
  }
  return out;
}

/** `sscanf(param, "%c%x")`: first char is the label, then a hex color. */
function scanPixel(param: string): { label: string; color: number } | null {
  if (param.length === 0) return null;
  const label = param[0];
  const m = /^\s*(?:0[xX])?([0-9a-fA-F]+)/.exec(param.slice(1));
  if (!m) return null;
  // color_t is a 32-bit unsigned int.
  return { label, color: Number.parseInt(m[1], 16) >>> 0 };
}

// ─── Helpers ───────────────────────────────────────────────────

/** `level src_copy = src` with a fresh map and no inherited sub-levels. */
function cloneLevel(src: LevelData): LevelData {
  return { ...src, mapTiles: [...src.mapTiles], subLevels: [] };
}

/** `level::gen_layer_list` (nilrider.h:248-254): the level, depth first. */
function genLayerList(l: LevelData, out: LevelData[] = []): LevelData[] {
  out.push(l);
  for (const sub of l.subLevels) genLayerList(sub, out);
  return out;
}

// ─── Loader ───────────────────────────────────────────────────

/**
 * Parse a `.nrl` level file.
 *
 * Mirrors upstream's defaults, directive semantics and validation. Throws a
 * plain `Error` where upstream throws `hr_exception` (missing space in a line,
 * bad BOUNDS/START/PIXEL/BLOCK line, start outside the map, empty or
 * non-rectangular map, degenerate bounds).
 */
export function loadNrlLevel(text: string, opts: NrlLoadOptions = {}): NrlLoadResult {
  const where = opts.filename ? ` (in ${opts.filename})` : '';
  const reader = new LineReader(text);
  const warnings: string[] = [];
  const pixels: Record<string, number> = {};
  const blocks: Record<string, string[]> = {};

  // level lev("Untitled", '1', nrlUserCreated, 0, "", -1, 1, 1, -1, {}, 0, 0, {}, rot_plane, { default goal });
  const level: LevelData = {
    name: 'Untitled',
    hotkey: '1',
    flags: nrlUserCreated,
    starsNeeded: 0,
    longdesc: '',
    minx: -1,
    miny: 1,
    maxx: 1,
    maxy: -1,
    mapTiles: [],
    startX: 0,
    startY: 0,
    subLevels: [],
    // Upstream leaves `scale` uninitialized for loaded levels; we keep the
    // default used by the built-in levels.
    scale: 1,
    surface: rotPlane,
    pixelPerBlock,
    goals: [
      {
        color: 0x40ff40,
        desc: 'Collect all the triangles',
        check: basicCheck(999, 999),
        achievementName: '',
        leaderboardName: '',
        sa: awardStars(0, 999, 0),
      },
    ],
  };

  // `csub` in upstream: the layer currently being described.
  let cur = level;

  while (true) {
    const line = reader.next();
    if (line === null) break;
    if (line === '') continue;
    if (line[0] === '#') continue;

    const pos = line.indexOf(' ');
    if (pos < 0) {
      throw new Error(`incorrect format, a line without space: "${line}"${where}`);
    }
    const cmd = line.slice(0, pos);
    const param = line.slice(pos + 1);

    switch (cmd) {
      case 'NAME':
        cur.name = param;
        break;

      case 'DESC':
        if (cur.longdesc !== '') cur.longdesc += '\n\n';
        cur.longdesc += param;
        break;

      case 'BOUNDS': {
        const v = scanDoubles(param, 4);
        if (!v) throw new Error(`incorrect BOUNDS line: "${line}"${where}`);
        cur.minx = v[0];
        cur.miny = v[1];
        cur.maxx = v[2];
        cur.maxy = v[3];
        break;
      }

      case 'START': {
        const v = scanDoubles(param, 2);
        if (!v) throw new Error(`incorrect START line: "${line}"${where}`);
        cur.startX = v[0];
        cur.startY = v[1];
        break;
      }

      case 'MAP':
        cur.mapTiles.push(param);
        break;

      case 'PIXEL': {
        const px = scanPixel(param);
        if (!px) throw new Error(`incorrect PIXEL line: "${line}"${where}`);
        pixels[px.label] = px.color;
        break;
      }

      case 'BLOCK': {
        if (param.length !== 1) throw new Error(`incorrect BLOCK line: "${line}"${where}`);
        const rows: string[] = [];
        for (let y = 0; y < pixelPerBlock; y++) {
          const row = reader.next() ?? '';
          if (row.length !== pixelPerBlock) {
            throw new Error(`incorrect length of a BLOCK line for '${param}': "${row}"${where}`);
          }
          rows.push(row);
        }
        blocks[param] = rows;
        break;
      }

      case 'FUNCTION':
        if (param === 'zero') cur.surface = rotPlane;
        else if (param === 'heisenberg') cur.surface = fHeisenberg0;
        else if (param === 'well') cur.surface = fRotWell;
        else if (param === 'longtrack') cur.surface = longX;
        else {
          // Upstream compiles this with exp_parser. Not ported.
          warnings.push(`FUNCTION "${param}" needs the expression parser; using rotPlane${where}`);
          cur.surface = rotPlane;
        }
        break;

      case 'LAYER':
        // Upstream copies the MAIN level (not the current layer), then clears
        // the map. It also copies the parent's sublevels vector (aliasing);
        // cloneLevel starts the layer with none instead.
        cur = cloneLevel(level);
        cur.name = param;
        level.subLevels.push(cur);
        cur.mapTiles = [];
        break;

      default:
        // Upstream silently ignores unknown commands.
        warnings.push(`unknown directive "${cmd}"${where}`);
        break;
    }
  }

  // Start position is validated against the MAIN level only (upstream
  // level.cpp:645-646). Order of the checks matters: with an empty map the
  // Y check fires before map_tiles[0] is touched.
  if (
    level.startX < 0 ||
    level.startY < 0 ||
    level.startY >= level.mapTiles.length ||
    level.startX >= level.mapTiles[0].length
  ) {
    throw new Error(
      `start position incorrect: START ${level.startX} ${level.startY} is outside the map${where}`,
    );
  }

  for (const l of genLayerList(level)) {
    if (l.mapTiles.length === 0) throw new Error(`no map in layer "${l.name}"${where}`);
    if (l.mapTiles[0].length === 0) throw new Error(`empty strings in map of layer "${l.name}"${where}`);
    for (const row of l.mapTiles) {
      if (row.length !== l.mapTiles[0].length) {
        throw new Error(`map is not rectangular in layer "${l.name}"${where}`);
      }
    }
    if (l.minx === l.maxx) throw new Error(`bad map X dimensions in layer "${l.name}"${where}`);
    if (l.miny === l.maxy) throw new Error(`bad map Y dimensions in layer "${l.name}"${where}`);
  }

  return { level, pixels, blocks, warnings };
}
