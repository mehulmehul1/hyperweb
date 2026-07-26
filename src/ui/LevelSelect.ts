/**
 * LevelSelect — full-screen level selection overlay for Nil Rider.
 */

import { allLevels } from '../data/levels';

export class LevelSelect {
  private el: HTMLDivElement;
  private grid: HTMLDivElement;
  private buttons: HTMLButtonElement[] = [];
  private onSelect: (index: number) => void;
  private onBack: () => void;

  constructor(
    parent: HTMLElement,
    onSelect: (index: number) => void,
    onBack: () => void,
  ) {
    this.onSelect = onSelect;
    this.onBack = onBack;

    this.el = document.createElement('div');
    Object.assign(this.el.style, {
      position: 'fixed',
      inset: '0',
      background: 'rgba(0,0,0,0.85)',
      zIndex: '100',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
      color: '#fff',
      pointerEvents: 'auto',
    });

    const title = document.createElement('h1');
    title.textContent = 'SELECT LEVEL';
    Object.assign(title.style, {
      fontSize: '24px',
      fontWeight: '700',
      marginBottom: '24px',
      textShadow: '0 2px 6px rgba(0,0,0,0.5)',
    });

    this.grid = document.createElement('div');
    Object.assign(this.grid.style, {
      display: 'grid',
      gridTemplateColumns: 'repeat(3, 1fr)',
      gap: '12px',
      maxWidth: '600px',
      width: '90%',
    });

    const backBtn = document.createElement('button');
    backBtn.textContent = '← Back';
    Object.assign(backBtn.style, {
      marginTop: '24px',
      padding: '10px 32px',
      fontSize: '16px',
      cursor: 'pointer',
      border: '1px solid #666',
      borderRadius: '6px',
      background: '#333',
      color: '#fff',
    });
    backBtn.addEventListener('click', () => this.onBack());

    this.el.append(title, this.grid, backBtn);
    parent.appendChild(this.el);
  }

  update(unlockedLevels: number[], levelStars: number[]): void {
    this.grid.innerHTML = '';
    this.buttons = [];

    for (let i = 0; i < allLevels.length; i++) {
      const level = allLevels[i];
      const unlocked = unlockedLevels.includes(i);
      const stars = levelStars[i] ?? 0;

      const btn = document.createElement('button');
      const starStr = stars > 0 ? '★'.repeat(stars) + '☆'.repeat(Math.max(0, 3 - stars)) : '';
      const starsNeeded = level.starsNeeded ?? 0;

      btn.textContent = `${level.name}${starStr ? '\n' + starStr : ''}`;
      Object.assign(btn.style, {
        padding: '12px 8px',
        fontSize: '13px',
        cursor: unlocked ? 'pointer' : 'default',
        border: unlocked ? '1px solid #888' : '1px solid #444',
        borderRadius: '6px',
        background: unlocked ? '#222' : '#111',
        color: unlocked ? '#fff' : '#555',
        opacity: unlocked ? '1' : '0.5',
        whiteSpace: 'pre-line',
        textAlign: 'center' as const,
        lineHeight: '1.4',
        transition: 'background 0.15s',
      });

      if (unlocked) {
        btn.addEventListener('mouseenter', () => { btn.style.background = '#333'; });
        btn.addEventListener('mouseleave', () => { btn.style.background = '#222'; });
        btn.addEventListener('click', () => this.onSelect(i));
      } else {
        btn.textContent += `\n🔒 ${starsNeeded}★ needed`;
      }

      this.grid.appendChild(btn);
      this.buttons.push(btn);
    }
  }

  show(): void { this.el.style.display = 'flex'; }
  hide(): void { this.el.style.display = 'none'; }

  dispose(): void {
    this.el.remove();
  }
}
