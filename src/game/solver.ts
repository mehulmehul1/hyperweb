/**
 * solver.ts — 1:1 port of HyperRogue 13.1l rogueviz/nilrider/solver.cpp.
 *
 * Dijkstra-like path planner over discretized (x, y, collectedMask) positions
 * and integer energy layers z * eunit, returning PlanPoint[] for planning mode.
 */

import type { hyperpoint } from '../math/hyperpoint';
import { gpushxto0, hypot_d, mat_mul, point31 } from '../math/operations';
import { eGoalResult } from '../data/goals';
import type { LevelInstance } from './LevelInstance';
import type { PlanPoint } from './PlanningEngine';

export interface SolveOptions {
  solverUnit?: number;
  nospeed?: boolean;
  goalId?: number;
  maxSteps?: number;
}

interface Edge {
  id: number;
  dz: number;
  zval1: number;
  length: number;
}

interface Vertex {
  id: number;
  x: number;
  y: number;
  collected: number;
  zval: number;
  where: hyperpoint;
  goal: boolean;
  visited: Map<number, { time: number; prevId: number; prevZ: number }>;
  edges: Edge[];
}

export function solveLevel(inst: LevelInstance, opts: SolveOptions = {}): PlanPoint[] | null {
  if (!inst.initialized) inst.init();
  const solverUnit = opts.solverUnit ?? 0.25;
  const nospeed = opts.nospeed ?? false;
  const goalId = opts.goalId ?? 0;
  const maxSteps = opts.maxSteps ?? 250000;

  const xunit = solverUnit;
  const yunit = solverUnit;
  const eunit = (xunit * yunit) / 2;

  const goal = inst.data.goals[goalId];
  if (!goal) return null;

  const xyToId = new Map<string, number>();
  const vertices: Vertex[] = [];

  const getpt = (x: number, y: number): hyperpoint => {
    const p: hyperpoint = point31(
      inst.start.position[0] + x * xunit,
      inst.start.position[1] + y * yunit,
      0,
    );
    p[2] = inst.data.surface(p);
    return p;
  };

  const getId = (x: number, y: number, collected: number): number => {
    const key = `${x},${y},${collected}`;
    const existing = xyToId.get(key);
    if (existing !== undefined) return existing;
    const id = vertices.length;
    xyToId.set(key, id);
    vertices.push({
      id,
      x,
      y,
      collected,
      zval: 0,
      where: getpt(x, y),
      goal: false,
      visited: new Map(),
      edges: [],
    });
    return id;
  };

  getId(0, 0, 0);
  const Rstart = gpushxto0(vertices[0].where);

  for (let id = 0; id < vertices.length; id++) {
    const v = vertices[id];
    const x0 = v.x;
    const y0 = v.y;
    const point0 = v.where;
    const f0 = inst.get_xy_f(point0);
    const ix0 = Math.floor(f0[0]);
    const iy0 = Math.floor(f0[1]);

    // Collect triangle at this tile if present
    let collected = v.collected;
    if (inst.mapchar(ix0, iy0) === '*') {
      for (let i = 0; i < inst.triangles.length; i++) {
        const t = inst.triangles[i];
        if (t.which === inst && t.x === ix0 && t.y === iy0) {
          collected |= 1 << i;
        }
      }
    }

    const res = goal.check({
      t: {
        timer: 0,
        collected_triangles: collected,
        vel: 0,
        on_surface: true,
        where: [...point0] as [number, number, number, number],
      },
      l: { triangles: inst.triangles },
      rev: 0,
    });
    if (res === eGoalResult.grFailed) continue;

    v.goal = res === eGoalResult.grSuccess;
    v.zval = mat_mul(Rstart, point0)[2];

    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        if ((dx & 1) === 0 && (dy & 1) === 0) continue;
        const x1 = x0 + dx;
        const y1 = y0 + dy;
        const dz = (x1 + x1) * (y1 - y0);

        const point1 = getpt(x1, y1);
        const zval1 = mat_mul(Rstart, point1)[2];
        const f1 = inst.get_xy_f(point1);

        const txmin = Math.floor(Math.min(f0[0], f1[0]) - 1e-3);
        const txmax = Math.floor(Math.max(f0[0], f1[0]) + 1e-3);
        const tymin = Math.floor(Math.min(f0[1], f1[1]) - 1e-3);
        const tymax = Math.floor(Math.max(f0[1], f1[1]) + 1e-3);

        let bad = false;
        for (let tyi = tymin; tyi <= tymax && !bad; tyi++) {
          for (let txi = txmin; txi <= txmax; txi++) {
            const ch = inst.mapchar(txi, tyi);
            if (ch === '!' || ch === 'r') {
              bad = true;
              break;
            }
          }
        }
        if (bad) continue;

        const rpoint = mat_mul(gpushxto0(point1), point0);
        rpoint[2] -= (rpoint[0] * rpoint[1]) / 2;
        const length = hypot_d(3, rpoint);
        v.edges.push({ id: getId(x1, y1, collected), dz, zval1, length });
      }
    }
  }

  // Min-heap priority queue by time
  const heap: { t: number; id: number; z: number }[] = [];
  const push = (t: number, id: number, z: number): void => {
    heap.push({ t, id, z });
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].t <= heap[i].t) break;
      const tmp = heap[p];
      heap[p] = heap[i];
      heap[i] = tmp;
      i = p;
    }
  };
  const pop = () => {
    if (heap.length === 0) return undefined;
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      while (true) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < heap.length && heap[l].t < heap[smallest].t) smallest = l;
        if (r < heap.length && heap[r].t < heap[smallest].t) smallest = r;
        if (smallest === i) break;
        const tmp = heap[i];
        heap[i] = heap[smallest];
        heap[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };

  const visit = (nt: number, id: number, z: number, bid: number, bz: number): void => {
    const prev = vertices[id].visited.get(z);
    if (!prev || prev.time > nt) {
      vertices[id].visited.set(z, { time: nt, prevId: bid, prevZ: bz });
      push(nt, id, z);
    }
  };

  visit(1e-15, 0, 0, 0, 0);

  let step = 0;
  while (heap.length > 0 && step < maxSteps) {
    const q = pop()!;
    const v = vertices[q.id];
    step++;

    if (v.goal) {
      if (nospeed && q.z * eunit - v.zval > eunit) continue;
      const positions: hyperpoint[] = [];
      let id0 = q.id;
      let z0 = q.z;
      while (id0 !== 0 || z0 !== 0) {
        positions.push([...vertices[id0].where] as hyperpoint);
        const back = vertices[id0].visited.get(z0)!;
        id0 = back.prevId;
        z0 = back.prevZ;
      }
      positions.push([...vertices[0].where] as hyperpoint);
      positions.reverse();
      return positions.map((at) => ({ at, vel: [0, 0, 0, 0] }));
    }

    for (const e of v.edges) {
      const z1 = q.z + e.dz;
      let energy0 = q.z * eunit - v.zval;
      let energy1 = z1 * eunit - e.zval1;
      if (energy0 < -1e-6 || energy1 < -1e-6) continue;
      if (energy0 < 0) energy0 = 0;
      if (energy1 < 0) energy1 = 0;
      const denom = Math.sqrt(energy0) + Math.sqrt(energy1);
      if (denom <= 0) continue;
      visit(q.t + e.length / denom, e.id, z1, q.id, q.z);
    }
  }

  return null;
}
