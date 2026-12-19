/**
 * Chamber registry — every demo chamber the shell can launch.
 * New demos (dasein-city, staircase, highdim-house, penrose-nil) register here.
 * Each chamber is code-split: it loads only when the visitor enters it.
 */

import type { DemoApp } from '../engine/app/demo';

export interface ChamberDef {
  id: string;
  title: string;
  tagline: string;
  /** Lazy factory — resolves the demo module and constructs the app. */
  create: (container: HTMLElement) => Promise<DemoApp>;
}

/** All chamber entry modules, lazy (one chunk per demo). */
const chunkModules = import.meta.glob<{ default: new (c: HTMLElement) => DemoApp }>(
  ['./*/demo.ts'],
  { eager: false },
);

export const chambers: ChamberDef[] = [
  {
    id: 'recursive-house',
    title: 'Recursive House',
    tagline: 'A house that contains itself — infinite zoom into the studio.',
    create: async (c) => {
      const mod = await chunkModules['./recursive-house/demo.ts']();
      return new mod.default(c);
    },
  },
];

export const chamberById = (id: string): ChamberDef | undefined =>
  chambers.find(c => c.id === id);