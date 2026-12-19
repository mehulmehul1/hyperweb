/// <reference lib="es2023" />
/**
 * Golden-value tests for the Nil Rider save-file format.
 * Run with: npx tsx src/save/__tests__/SaveFile.test.ts
 */

import {
  serializeSave,
  parseSave,
  hexColors,
  makeColorScheme,
  myScheme,
} from '../index';
import type { SaveFileData } from '../index';

import { allLevels, nrlUserCreated } from '../../data/levels';
import type { LevelData } from '../../data/levels';

import { describe, expect, it } from 'vitest';

function group(name: string, fn: () => void) {
  describe(name, fn);
}

/** First built-in level — used as the fixture level throughout. */
const level: LevelData = allLevels[0];

// ─── hexColors ─────────────────────────────────────────────────────

group('hexColors', () => {
  it('formats the default scheme as 8-digit hex', () => {
    expect(hexColors(myScheme)).toBe('ffff40ff ff4040ff 303030ff 303030ff');
  });
});

// ─── Serialization (save.cpp save) ─────────────────────────────────

group('serializeSave', () => {
  it('matches the C++ emission exactly', () => {
    const data: SaveFileData = {
      version: '2.0',
      warnings: [],
      levels: [
        {
          level,
          records: [[36.92, 0], [0, 0]],
          manualReplays: [{ name: 'r1', cs: myScheme, headings: [[3, 5], [2, 7]] }],
          planReplays: [
            { name: 'p1', cs: myScheme, plan: [{ at: [1, 2, 0, 1], vel: [3, 4, 0, 1] }] },
          ],
        },
      ],
    };
    const expected = [
      'NilRider version 2.0',
      '*RECORD',
      level.name,
      '0 0 36.920000',
      '*COLORS',
      '',
      '*RLE',
      '',
      '*MANUAL',
      level.name,
      'r1',
      'ffff40ff ff4040ff 303030ff 303030ff',
      '2',
      '3 5',
      '2 7',
      '',
      '*PLANNING',
      level.name,
      'p1',
      'ffff40ff ff4040ff 303030ff 303030ff',
      '1',
      '1.000000 2.000000 3.000000 4.000000',
      '',
    ].join('\n');
    expect(serializeSave(data)).toBe(expected + '\n');
  });

  it('emits *FILE only for user-created levels', () => {
    const userLevel: LevelData = { ...level, flags: nrlUserCreated };
    const data: SaveFileData = {
      version: '2.0',
      warnings: [],
      levels: [
        { level: userLevel, records: [[], []], manualReplays: [], planReplays: [], filename: 'custom.txt' },
      ],
    };
    const text = serializeSave(data);
    expect(text).toContain('*FILE\ncustom.txt');
  });
});

// ─── Parsing (save.cpp load) ───────────────────────────────────────

group('parseSave round-trip', () => {
  it('preserves records and replays', () => {
    const data: SaveFileData = {
      version: '2.0',
      warnings: [],
      levels: [
        {
          level,
          records: [[36.92, 0], [41.5, 0]],
          manualReplays: [{ name: 'r1', cs: myScheme, headings: [[3, 5], [2, 7]] }],
          planReplays: [
            { name: 'p1', cs: myScheme, plan: [{ at: [1, 2, 0, 1], vel: [3, 4, 0, 1] }] },
          ],
        },
      ],
    };
    const parsed = parseSave(serializeSave(data));
    expect(parsed.version).toBe('2.0');
    expect(parsed.warnings).toEqual([]);
    expect(parsed.levels).toHaveLength(1);
    const lsd = parsed.levels[0];
    expect(lsd.level).toBe(level);
    expect(lsd.records[0][0]).toBe(36.92);
    expect(lsd.records[1][0]).toBe(41.5);
    expect(lsd.records[0]).toHaveLength(level.goals.length);
    expect(lsd.manualReplays).toEqual([{ name: 'r1', cs: myScheme, headings: [[3, 5], [2, 7]] }]);
    expect(lsd.planReplays[0].name).toBe('p1');
    expect(lsd.planReplays[0].plan[0].at).toEqual([1, 2, 0, 1]);
    expect(lsd.planReplays[0].plan[0].vel).toEqual([3, 4, 0, 1]);
  });
});

group('parseSave literal file', () => {
  const text = [
    'NilRider version 2.0',
    '*RECORD',
    level.name,
    '0 0 36.920000',
    '*COLORS',
    '',
    '*RLE',
    '',
    '*MANUAL',
    level.name,
    '240115-090507',
    'ffff40ff ff4040ff 303030ff 303030ff',
    '2',
    '3 5',
    '2 7',
    '',
    '*PLANNING',
    level.name,
    'pp',
    'ffff40ff ff4040ff 303030ff 303030ff',
    '2',
    '1.000000 2.000000 3.000000 4.000000',
    '5.000000 0.000000 0.000000 0.000000',
    '',
  ].join('\n');

  it('parses records, manual and plan replays', () => {
    const d = parseSave(text);
    expect(d.version).toBe('2.0');
    expect(d.levels).toHaveLength(1);
    const lsd = d.levels[0];
    expect(lsd.records[0][0]).toBe(36.92);
    expect(lsd.manualReplays[0]).toEqual({
      name: '240115-090507',
      cs: makeColorScheme(1),
      headings: [[3, 5], [2, 7]],
    });
    expect(lsd.planReplays[0].plan[0]).toEqual({ at: [1, 2, 0, 1], vel: [3, 4, 0, 1] });
    expect(lsd.planReplays[0].plan[1]).toEqual({ at: [5, 0, 0, 1], vel: [0, 0, 0, 1] });
  });

  it('ignores blank lines anywhere', () => {
    const padded = '\n\n' + text + '\n\n';
    const d = parseSave(padded);
    expect(d.levels).toHaveLength(1);
  });
});

group('parseSave legacy (no *RLE)', () => {
  it('reads bare heading ints as {1, h} pairs', () => {
    const text = [
      'NilRider version 1.0',
      '*MANUAL',
      level.name,
      'legacy',
      '3',
      '324000',
      '324000',
      '0',
      '',
    ].join('\n');
    const d = parseSave(text);
    expect(d.levels[0].manualReplays[0].headings).toEqual([[1, 324000], [1, 324000], [1, 0]]);
  });
});

// ─── Error handling ────────────────────────────────────────────────

group('parseSave errors', () => {
  it('throws on bad version line', () => {
    expect(() => parseSave('hello\n')).toThrow();
  });

  it('throws on oversized size (C++ bounds 0..1000000)', () => {
    const text = [
      'NilRider version 2.0',
      '*MANUAL',
      level.name,
      'big',
      'ffff40ff ff4040ff 303030ff 303030ff',
      '2000000',
      '',
    ].join('\n');
    expect(() => parseSave(text)).toThrow();
  });

  it('throws on bad color line', () => {
    const text = [
      'NilRider version 2.0',
      '*MANUAL',
      level.name,
      'badcolor',
      'not-hex',
      '0',
      '',
    ].join('\n');
    expect(() => parseSave(text)).toThrow();
  });

  it('reports unknown levels as warnings', () => {
    const text = [
      'NilRider version 2.0',
      '*MANUAL',
      'No Such Level',
      'ghost',
      '1',
      '3 5',
      '',
    ].join('\n');
    const d = parseSave(text);
    expect(d.levels).toHaveLength(0);
    expect(d.warnings).toContain("error: unknown level 'No Such Level'");
  });

  it('reports unknown blocks as warnings', () => {
    const d = parseSave('NilRider version 2.0\n*MYSTERY\n');
    expect(d.warnings).toContain('error: unknown content *MYSTERY');
  });

  it('reports *FILE and skips it', () => {
    const d = parseSave('NilRider version 2.0\n*FILE\ncustom.txt\n');
    expect(d.warnings).toContain("skipped level file 'custom.txt'");
    expect(d.levels).toHaveLength(0);
  });

  it('reports out-of-range record indexes as warnings and skips', () => {
    const text = [
      'NilRider version 2.0',
      '*RECORD',
      level.name,
      '7 0 12.500000',
      '',
    ].join('\n');
    const d = parseSave(text);
    expect(d.warnings).toContain('error: wrong number as i (7)');
    expect(d.levels[0].records[0][0]).toBe(0);
  });
});
