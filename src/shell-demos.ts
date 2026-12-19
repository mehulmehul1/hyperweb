/**
 * Demo chamber shell — select screen + per-chamber lifecycle.
 *
 * Boots from index-demos.html. Nilrider keeps its own entry (index.html →
 * src/main.ts) so the 311-test-parity guarantee stays intact until Phase F
 * unifies everything behind this shell.
 */

import { chambers } from './demos/registry';
import type { DemoApp } from './engine/app/demo';

const container = document.getElementById('game-container') as HTMLDivElement;

let active: DemoApp | null = null;

function buildSelect(): void {
  container.innerHTML = '';
  const root = document.createElement('div');
  root.id = 'chamber-select';
  const style = document.createElement('style');
  style.textContent = `
    #chamber-select {
      position: absolute; inset: 0; background: #fbfaf8; color: #1a1a1a;
      font-family: 'SF Mono', 'Fira Code', monospace;
      display: flex; flex-direction: column; align-items: center;
      justify-content: center; gap: 8px; text-transform: uppercase;
    }
    #chamber-select h1 { font-size: 13px; letter-spacing: 2px; font-weight: 700; }
    #chamber-select .note { font-size: 10px; color: #888; letter-spacing: 1px; }
    .chamber-card {
      width: min(640px, 90vw); padding: 12px 16px; margin: 6px 0;
      border: 1px solid #d0cec8; background: #fbfaf8; cursor: pointer;
      transition: border-color .15s ease, transform .15s ease;
      text-align: left;
    }
    .chamber-card:hover { border-color: #ff0000; transform: translateX(4px); }
    .chamber-card .t { font-size: 13px; font-weight: 700; letter-spacing: 1px; }
    .chamber-card .s { font-size: 10px; color: #555; margin-top: 4px; text-transform: none; letter-spacing: .5px; }
    #demo-hud {
      position: absolute; top: 0; left: 0; right: 0; padding: 10px 14px;
      display: flex; justify-content: space-between; gap: 12px;
      font-family: 'SF Mono', 'Fira Code', monospace; font-size: 10px;
      color: #eae9e5; background: rgba(16,16,24,.55); backdrop-filter: blur(2px);
      text-transform: uppercase; letter-spacing: 1px; z-index: 5; pointer-events: none;
    }
    #demo-hud .btn { pointer-events: auto; cursor: pointer; color: #ffd500; }
    #demo-hud .btn:hover { color: #ff0000; }
  `;
  root.appendChild(style);

  const h1 = document.createElement('h1');
  h1.textContent = 'Chambers';
  root.appendChild(h1);
  const note = document.createElement('div');
  note.className = 'note';
  note.textContent = 'non-euclidean rooms · Dasein Lab';
  root.appendChild(note);

  for (const c of chambers) {
    const card = document.createElement('div');
    card.className = 'chamber-card';
    card.innerHTML = `<div class="t">${c.title}</div><div class="s">${c.tagline}</div>`;
    card.addEventListener('click', () => launch(c.id));
    root.appendChild(card);
  }

  container.appendChild(root);
}

async function launch(id: string): Promise<void> {
  const def = chambers.find(c => c.id === id);
  if (!def) return;
  container.innerHTML = '';
  active?.dispose();

  try {
    active = await def.create(container);
  } catch (err) {
    console.error(err);
    buildSelect();
    return;
  }

  const hud = document.createElement('div');
  hud.id = 'demo-hud';
  hud.innerHTML =
    `<span>${active.info.title}</span>` +
    `<span class="btn">esc — leave</span>`;
  container.appendChild(hud);

  let exited = false;
  const exit = (): void => {
    if (exited) return;
    exited = true;
    window.removeEventListener('keydown', onKey);
    active?.dispose();
    active = null;
    buildSelect();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') exit();
  };
  window.addEventListener('keydown', onKey);
  hud.querySelector('.btn')?.addEventListener('click', exit);

  void active.start();
}

buildSelect();