/**
 * Tests for the `.nrl` custom level loader (src/data/nrl.ts).
 *
 * The first block is the golden test: it parses HyperRogue's own sample.nrl and
 * compares the result with `sample_nrl` in the upstream fixture, which was
 * produced by the real C++ `load_level`.
 */

import { describe, it, expect } from 'vitest';
// @ts-expect-error -- the project has no @types/node; vitest runs this in Node.
import { existsSync, readFileSync } from 'node:fs';

import fixtureRaw from '../../__fixtures__/nilrider-upstream/planning-save-nrl.json?raw';

import { loadNrlLevel } from '../nrl';
import { LevelInstance } from '../../game/LevelInstance';
import { rotPlane, fHeisenberg0, fRotWell, longX } from '../surfaces';

// ─── Fixture ────────────────────────────────────────────────────

interface SampleNrlFixture {
  path: string;
  loaded: boolean;
  name: string;
  longdesc: string;
  flags: number;
  minx: number;
  miny: number;
  maxx: number;
  maxy: number;
  startx: number;
  starty: number;
  map_tiles: string[];
  start: { where: number[] };
}

const fixture = JSON.parse(fixtureRaw) as { sample_nrl: SampleNrlFixture };
const sampleNrl = fixture.sample_nrl;

/** Upstream's sample.nrl. The test is skipped when the tree is not present. */
const UPSTREAM_SAMPLE =
  'C:/Users/mehul/OneDrive/Desktop/Studio/PROJECTS/hyperrogue-13.1l/hyperrogue-13.1l/rogueviz/nilrider/sample.nrl';

const hasSample = existsSync(UPSTREAM_SAMPLE);
if (!hasSample) {
  console.warn(`[nrl.test] sample.nrl not found at ${UPSTREAM_SAMPLE} — skipping the golden test`);
}

/** Relative comparison with upstream's 1e-9 tolerance. */
function close(actual: number, expected: number, label: string): void {
  const rel = Math.abs(actual - expected) / Math.max(1, Math.abs(expected));
  if (!(rel <= 1e-9)) {
    throw new Error(`${label}: got ${actual}, expected ${expected} (rel ${rel} > 1e-9)`);
  }
}

// ─── Golden test: sample.nrl vs the C++ fixture ─────────────────

describe('loadNrlLevel: sample.nrl against the upstream fixture', () => {
  it.skipIf(!hasSample)('matches the C++ load_level output', () => {
    const text = readFileSync(UPSTREAM_SAMPLE, 'utf8');
    const res = loadNrlLevel(text, { filename: 'sample.nrl' });
    const l = res.level;

    expect(l.name).toBe(sampleNrl.name);
    expect(l.longdesc).toBe(sampleNrl.longdesc);
    expect(l.flags).toBe(sampleNrl.flags);

    close(l.minx, sampleNrl.minx, 'minx');
    close(l.miny, sampleNrl.miny, 'miny');
    close(l.maxx, sampleNrl.maxx, 'maxx');
    close(l.maxy, sampleNrl.maxy, 'maxy');
    close(l.startX, sampleNrl.startx, 'startx');
    close(l.startY, sampleNrl.starty, 'starty');

    expect(l.mapTiles).toEqual(sampleNrl.map_tiles);

    // start.where = mappt(startx + .5, starty + .5, 1) (level.cpp:484-497)
    const inst = new LevelInstance(l);
    const where = inst.mappt(l.startX + 0.5, l.startY + 0.5, 1);
    expect(where.length).toBe(sampleNrl.start.where.length);
    for (let i = 0; i < 4; i++) close(where[i], sampleNrl.start.where[i], `start.where[${i}]`);

    // The single LAYER in sample.nrl: 'below' with MAP F and FUNCTION -1.
    expect(l.subLevels.length).toBe(1);
    expect(l.subLevels[0].name).toBe('below');
    expect(l.subLevels[0].mapTiles).toEqual(['F']);
    // BOUNDS are copied from the parent layer.
    close(l.subLevels[0].minx, sampleNrl.minx, 'sub minx');
    close(l.subLevels[0].maxy, sampleNrl.maxy, 'sub maxy');
    // FUNCTION -1 needs the expression parser: one warning, rotPlane fallback.
    expect(res.warnings.length).toBe(1);
    expect(res.warnings[0]).toContain('FUNCTION "-1"');
    expect(l.subLevels[0].surface).toBe(rotPlane);

    // PIXEL overrides from sample.nrl (y, g, b) are recorded, not applied.
    expect(res.pixels).toEqual({ y: 0xffffff00, g: 0xff404040, b: 0xff000000 });
    expect(Object.keys(res.blocks)).toEqual(['F']);
    expect(res.blocks['F'].length).toBe(16);
    for (const row of res.blocks['F']) expect(row.length).toBe(16);
  });
});

// ─── Directive parsing on inline files ─────────────────────────

const BLOCK_ROWS = Array.from({ length: 16 }, (_, i) => 'b'.repeat(15) + (i % 2 ? 'y' : 'g'));

const INLINE = [
  'NAME Inline level',
  'DESC first line',
  'DESC second line',
  '# a comment',
  '',
  'BOUNDS -2 2 2 -2',
  'START 1 1',
  'MAP ab',
  'MAP cd',
  'PIXEL y FFFFFF00',
  'PIXEL b FF000000',
  'BLOCK F',
  ...BLOCK_ROWS,
  'FUNCTION heisenberg',
  'LAYER below',
  'MAP F',
  'FUNCTION well',
].join('\n');

describe('loadNrlLevel: directives', () => {
  it('parses NAME / DESC (appended with a blank line)', () => {
    const res = loadNrlLevel(INLINE);
    expect(res.level.name).toBe('Inline level');
    expect(res.level.longdesc).toBe('first line\n\nsecond line');
    expect(res.warnings).toEqual([]);
  });

  it('parses BOUNDS / START / MAP', () => {
    const res = loadNrlLevel(INLINE);
    expect([res.level.minx, res.level.miny, res.level.maxx, res.level.maxy]).toEqual([-2, 2, 2, -2]);
    expect([res.level.startX, res.level.startY]).toEqual([1, 1]);
    expect(res.level.mapTiles).toEqual(['ab', 'cd']);
  });

  it('parses PIXEL into overrides', () => {
    const res = loadNrlLevel(INLINE);
    expect(res.pixels).toEqual({ y: 0xffffff00, b: 0xff000000 });
  });

  it('parses BLOCK into 16 rows of 16 chars', () => {
    const res = loadNrlLevel(INLINE);
    expect(res.blocks['F']).toEqual(BLOCK_ROWS);
  });

  it('parses FUNCTION names onto the surface', () => {
    const res = loadNrlLevel(INLINE);
    expect(res.level.surface).toBe(fHeisenberg0);
    expect(res.level.subLevels[0].surface).toBe(fRotWell);
  });

  it('maps zero and longtrack to their surfaces', () => {
    const base = ['BOUNDS -1 1 1 -1', 'START 0 0', 'MAP a'];
    const zero = loadNrlLevel([...base, 'FUNCTION zero'].join('\n'));
    expect(zero.level.surface).toBe(rotPlane);
    const long = loadNrlLevel([...base, 'FUNCTION longtrack'].join('\n'));
    expect(long.level.surface).toBe(longX);
  });

  it('warns and falls back to rotPlane for an expression FUNCTION', () => {
    const res = loadNrlLevel(['BOUNDS -1 1 1 -1', 'START 0 0', 'MAP a', 'FUNCTION x*y'].join('\n'));
    expect(res.level.surface).toBe(rotPlane);
    expect(res.warnings.length).toBe(1);
    expect(res.warnings[0]).toContain('x*y');
  });

  it('creates a LAYER as a sub-level copied from the parent', () => {
    const res = loadNrlLevel(INLINE);
    expect(res.level.subLevels.length).toBe(1);
    const sub = res.level.subLevels[0];
    expect(sub.name).toBe('below');
    expect(sub.mapTiles).toEqual(['F']);
    // map_tiles reset, bounds copied, user-created flag kept
    expect(sub.flags).toBe(res.level.flags);
    expect(sub.minx).toBe(res.level.minx);
    expect(sub.maxx).toBe(res.level.maxx);
  });

  it('sets the user-created flag', () => {
    const res = loadNrlLevel(INLINE);
    expect(res.level.flags & 16).toBe(16);
  });

  it('ignores unknown directives but reports them', () => {
    const res = loadNrlLevel(['BOUNDS -1 1 1 -1', 'START 0 0', 'MAP a', 'WHATEVER x'].join('\n'));
    expect(res.warnings.length).toBe(1);
    expect(res.warnings[0]).toContain('WHATEVER');
  });
});

// ─── Validation errors ─────────────────────────────────────────

describe('loadNrlLevel: validation', () => {
  it('rejects a non-rectangular map', () => {
    expect(() => loadNrlLevel(['BOUNDS -1 1 1 -1', 'START 0 0', 'MAP ab', 'MAP c'].join('\n'))).toThrow(
      /map is not rectangular/,
    );
  });

  it('rejects a bad BOUNDS line', () => {
    expect(() => loadNrlLevel(['BOUNDS -1 1 1', 'START 0 0', 'MAP a'].join('\n'))).toThrow(
      /incorrect BOUNDS line/,
    );
  });

  it('rejects degenerate BOUNDS', () => {
    expect(() => loadNrlLevel(['BOUNDS 1 1 1 -1', 'START 0 0', 'MAP a'].join('\n'))).toThrow(
      /bad map X dimensions/,
    );
  });

  it('rejects a start position outside the map', () => {
    expect(() => loadNrlLevel(['BOUNDS -1 1 1 -1', 'START 5 0', 'MAP a'].join('\n'))).toThrow(
      /start position incorrect/,
    );
    expect(() => loadNrlLevel(['BOUNDS -1 1 1 -1', 'START 0 -1', 'MAP a'].join('\n'))).toThrow(
      /start position incorrect/,
    );
  });

  it('rejects a map-less level', () => {
    expect(() => loadNrlLevel(['BOUNDS -1 1 1 -1', 'START 0 0'].join('\n'))).toThrow(
      /start position incorrect|no map/,
    );
  });

  it('rejects a line without a space', () => {
    expect(() => loadNrlLevel(['BOUNDS -1 1 1 -1', 'START 0 0', 'MAP a', 'NAME'].join('\n'))).toThrow(
      /a line without space/,
    );
  });

  it('rejects a BLOCK row of the wrong length', () => {
    const bad = ['BOUNDS -1 1 1 -1', 'START 0 0', 'MAP a', 'BLOCK F', 'bbb', ...BLOCK_ROWS.slice(1)];
    expect(() => loadNrlLevel(bad.join('\n'))).toThrow(/incorrect length of a BLOCK line/);
  });
});
