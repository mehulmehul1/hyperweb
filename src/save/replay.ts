/**
 * Replay types and primitives for Nil Rider save/replay system.
 *
 * Ported from HyperRogue rogueviz/nilrider/save.cpp, levels.cpp, timestamp.cpp,
 * and nilrider.h (colorscheme struct, new_replay_name, heading conversions,
 * RLE encoding, timer formatting).
 */

import {
  TAU,
  frac,
  gmod,
} from '../math/operations';
import type { hyperpoint } from '../math/hyperpoint';
import type { StarAwarder } from '../data/goals';
import type { PlayerState } from '../game/types';

// ─── Heading conversions (timestamp.cpp:125-144) ───────────────────

/** Heading units per full turn — matches C++ h_units = 360*60*60 */
export const H_UNITS = 360 * 60 * 60;

/** Heading units per radian — matches C++ h_mul = h_units / TAU */
export const H_MUL = H_UNITS / TAU;

/**
 * Convert a heading angle (radians) to the integral units used in saved
 * replays. Matches C++ heading_to_int (timestamp.cpp:131-136).
 */
export function headingToInt(a: number): number {
  a = a * H_MUL;
  let ai = Math.floor(a + 0.5);
  ai = gmod(ai, H_UNITS);
  return ai;
}

/**
 * Convert integral heading units back to radians.
 * Matches C++ int_to_heading (timestamp.cpp:138-140).
 */
export function intToHeading(a: number): number {
  return a / H_MUL;
}

// ─── RLE encoding (save.cpp) ───────────────────────────────────────

/**
 * Run-length encode a list of heading ints into [count, heading] pairs.
 * Matches C++ apply_rle: consecutive identical values collapse.
 */
export function applyRle(data: number[]): [number, number][] {
  const out: [number, number][] = [];
  if (data.length === 0) return out;
  let cur = data[0];
  let count = 0;
  for (const v of data) {
    if (v !== cur) {
      out.push([count, cur]);
      cur = v;
      count = 0;
    }
    count++;
  }
  out.push([count, cur]);
  return out;
}

// ─── Replay naming (save.cpp:8-14) ─────────────────────────────────

/**
 * Generate a replay name from a Date, format "%y%m%d-%H%M%S" (local time).
 * Matches C++ new_replay_name which uses strftime with localtime.
 */
export function newReplayName(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const y = String(d.getFullYear() % 100).padStart(2, '0');
  const mo = p(d.getMonth() + 1);
  const day = p(d.getDate());
  const hh = p(d.getHours());
  const mm = p(d.getMinutes());
  const ss = p(d.getSeconds());
  return `${y}${mo}${day}-${hh}${mm}${ss}`;
}

// ─── Timer formatting (timestamp.cpp:350-360) ──────────────────────

/**
 * Format a timer value as "m:ss.cc" with zero-padded seconds/centiseconds.
 * Matches C++ format_timer: "%d:%02d.%02d" with int(t/60), int(t)%60, int(frac(t)*100).
 */
export function formatTimer(t: number): string {
  const m = Math.trunc(t / 60);
  const s = Math.trunc(t) % 60;
  const cs = Math.trunc(frac(t) * 100);
  return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/**
 * Format a goal time plus star count.
 * Matches C++ format_timer_goal: stars = int(sa(t) * (plan ? 1 : 2));
 * t > 0 → format_timer, else "%.02fm" of -t; then " (N stars)".
 */
export function formatTimerGoal(t: number, sa: StarAwarder, plan: boolean): string {
  const stars = Math.trunc(sa(t) * (plan ? 1 : 2));
  const s = t > 0 ? formatTimer(t) : `${(-t).toFixed(2)}m`;
  return `${s} (${stars} stars)`;
}

// ─── Color schemes (nilrider.h:12-25) ──────────────────────────────

/** Unicycle colors: 32-bit ABGR-style values with alpha in low byte. */
export interface ColorScheme {
  wheel1: number;
  wheel2: number;
  seat: number;
  seatpost: number;
}

/**
 * Build a color scheme. Matches C++ colorscheme constructor:
 *  - 1: fixed default scheme
 *  - 2: four random colors (0xFF | (rand() % 0x1000000) << 8)
 *  - else: all zeros
 */
export function makeColorScheme(i: number, rng: () => number = Math.random): ColorScheme {
  if (i === 1) {
    return { wheel1: 0xffff40ff, wheel2: 0xff4040ff, seat: 0x303030ff, seatpost: 0x303030ff };
  }
  if (i === 2) {
    // >>> 0 keeps the result an unsigned 32-bit color (JS << yields int32).
    const randColor = () => (0xff | ((Math.floor(rng() * 0x1000000) & 0xffffff) << 8)) >>> 0;
    return {
      wheel1: randColor(),
      wheel2: randColor(),
      seat: randColor(),
      seatpost: randColor(),
    };
  }
  return { wheel1: 0, wheel2: 0, seat: 0, seatpost: 0 };
}

/** Default scheme used for recorded replays — matches C++ my_scheme(1). */
export const myScheme: ColorScheme = makeColorScheme(1);

// ─── Replay data types ─────────────────────────────────────────────

/**
 * Manual replay: RLE-encoded heading history. Matches C++ manual_replay.
 * headings are [count, heading_int] pairs.
 */
export interface ManualReplay {
  name: string;
  cs: ColorScheme;
  headings: [number, number][];
}

/** A spline control point: position + velocity, both 4D hyperpoints. Matches C++ planpoint. */
export interface PlanPoint {
  at: hyperpoint;
  vel: hyperpoint;
}

/**
 * Plan replay: an untimed spline through control points. Matches C++ plan_replay.
 * Note: file format stores only at[0], at[1], vel[0], vel[1] per point;
 * the other components default to C0 = [0,0,0,1] on load.
 */
export interface PlanReplay {
  name: string;
  cs: ColorScheme;
  plan: PlanPoint[];
}

/**
 * A ghost: a replay rendered alongside the player. Matches C++ ghost struct
 * { colorscheme cs; vector<timestamp> history; }.
 */
export interface Ghost {
  cs: ColorScheme;
  history: PlayerState[];
}
