/**
 * Upstream-parity: save files, replays and planning.
 *
 * Compares src/save against planning-save-nrl.json, produced by the real
 * HyperRogue 13.1l C++ code (tools/upstream-fixtures).
 */

import { describe, expect, it } from 'vitest';

import saveRaw from '../../__fixtures__/nilrider-upstream/planning-save-nrl.json?raw';

import { TOL, expectClose, expectHpClose, parseFixture } from './_helpers';
import { allLevels } from '../../data/levels';
import { H_MUL, H_UNITS, headingToInt, intToHeading } from '../../save/replay';
import { getSpline, parseSave, serializeSave } from '../../save';

// ─── Fixture shape ─────────────────────────────────────────────────────────

type Hp = [number, number, number, number];

interface ReplayOut {
  name: string;
  cs: number[];
  headings?: [number, number][];
  plan?: { at: Hp; vel: Hp }[];
}

interface PlanningFixture {
  heading_conversions: { a: number; heading_to_int: number; int_to_heading: number }[];
  init_plan: { at: Hp; vel: Hp }[];
  spline_plan: { at: Hp; vel: Hp }[];
  spline: { t: number; h: Hp }[];
  simulate: { steps_run: number; history: unknown[]; plan_after: { at: Hp; vel: Hp }[] };
  save_text: string;
  save_text_after_load: string;
  load_roundtrip: {
    records: { manual: number[]; planning: number[] };
    manual_replays: ReplayOut[];
    plan_replays: ReplayOut[];
  };
  legacy_manual: { input_size: number; manual_replays: ReplayOut[] };
  sample_nrl: { path: string; loaded: boolean };
}

const fx = parseFixture<PlanningFixture>(saveRaw, 'planning-save-nrl.json');

// ─── Tests ─────────────────────────────────────────────────────────────────

describe('upstream parity: save / replay', () => {
  describe('heading conversions', () => {
    it('h_units is 360*60*60', () => {
      expect(H_UNITS).toBe(360 * 60 * 60);
    });

    it('h_mul is h_units / TAU', () => {
      expectClose(H_MUL, H_UNITS / (2 * Math.PI), TOL.exact, 'h_mul');
    });

    for (const c of fx.heading_conversions) {
      it(`heading_to_int(${c.a})`, () => {
        expect(headingToInt(c.a)).toBe(c.heading_to_int);
        expectClose(intToHeading(c.heading_to_int), c.int_to_heading, TOL.exact, 'int_to_heading');
      });
    }
  });

  describe('planning spline', () => {
    const plan = fx.spline_plan.map((p) => ({ at: p.at, vel: p.vel }));
    for (const s of fx.spline) {
      it(`get_spline(${s.t})`, () => {
        expectHpClose(getSpline(plan, s.t), s.h, TOL.iterative, `spline(${s.t})`);
      });
    }
  });

  describe('save file round-trip', () => {
    const parsed = parseSave(fx.save_text);

    it('parseSave reads upstream save() output without warnings', () => {
      expect(parsed.version).toBe('2.0');
      expect(parsed.warnings).toEqual([]);
    });

    it('serializeSave reproduces upstream save() line for line', () => {
      // upstream writes through a text-mode fhstream, so the file has CRLF on
      // Windows while the port joins lines with \n
      expect(serializeSave(parsed)).toBe(fx.save_text.replace(/\r\n/g, '\n'));
    });

    // upstream save() -> load() -> save() must be a fixed point: the second
    // file is written from the parsed state, not from the original objects.
    it('save() after load() re-serializes to the same text', () => {
      const second = fx.save_text_after_load.replace(/\r\n/g, '\n');
      expect(serializeSave(parseSave(fx.save_text_after_load))).toBe(second);
    });

    it('save() after load() is byte-identical to the first save()', () => {
      expect(fx.save_text_after_load).toBe(fx.save_text);
    });

    // the level every record/replay in the fixture belongs to
    const savedLevel = parsed.levels.find((l) => l.manualReplays.length > 0)!;

    it('records survive the round-trip', () => {
      const lsd = parsed.levels.find((l) => l.level.name === savedLevel.level.name);
      expect(lsd, 'no record for the saved level').toBeDefined();
      expectClose(lsd!.records[0][0], fx.load_roundtrip.records.manual[0], TOL.exact, 'records[0][0]');
      expectClose(lsd!.records[1][0], fx.load_roundtrip.records.planning[0], TOL.exact, 'records[1][0]');
    });

    it('manual replay (RLE) survives the round-trip', () => {
      const lsd = parsed.levels.find((l) => l.level.name === savedLevel.level.name)!;
      const up = fx.load_roundtrip.manual_replays[0];
      expect(lsd.manualReplays.length).toBe(fx.load_roundtrip.manual_replays.length);
      expect(lsd.manualReplays[0].name).toBe(up.name);
      expect(lsd.manualReplays[0].headings).toEqual(up.headings);
    });

    it('plan replay survives the round-trip', () => {
      const lsd = parsed.levels.find((l) => l.level.name === savedLevel.level.name)!;
      const up = fx.load_roundtrip.plan_replays[0];
      expect(lsd.planReplays.length).toBe(fx.load_roundtrip.plan_replays.length);
      expect(lsd.planReplays[0].name).toBe(up.name);
      expect(lsd.planReplays[0].plan.length).toBe(up.plan!.length);
      for (let i = 0; i < up.plan!.length; i++) {
        expectHpClose(lsd.planReplays[0].plan[i].at, up.plan![i].at, TOL.exact, `plan[${i}].at`);
        expectHpClose(lsd.planReplays[0].plan[i].vel, up.plan![i].vel, TOL.exact, `plan[${i}].vel`);
      }
    });
  });

  describe('legacy manual replay (no *RLE marker)', () => {
    // Upstream save.cpp:120-125 reads `size` bare heading ints, then apply_rle().
    const legacy =
      'NilRider version 2.0\n' +
      '*COLORS\n' +
      '\n' +
      '*MANUAL\n' +
      'Trying to be horizontal\n' +
      'legacy-replay\n' +
      '00010203 04050607 08090a0b 0c0d0e0f\n' +
      '5\n' +
      '100\n100\n200\n200\n200\n';

    it('collapses repeated headings with apply_rle', () => {
      const parsed = parseSave(legacy);
      const lsd = parsed.levels.find((l) => l.level.name === 'Trying to be horizontal')!;
      const up = fx.legacy_manual.manual_replays[0];
      expect(lsd.manualReplays[0].headings).toEqual(up.headings);
    });
  });

  describe('custom .nrl loading', () => {
    it.todo('load_level() parity for sample.nrl (Unit 8: custom .nrl loader)');
  });
});
