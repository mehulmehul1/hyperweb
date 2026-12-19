/**
 * audio.ts — Nil Rider audio & music state machine hooks (nilrider.cpp:106-112, 628-638).
 */

export type NilriderMusicState =
  | 'music_nilrider'
  | 'music_nilrider_back'
  | 'music_nilrider_paused'
  | 'music_nilrider_planning'
  | 'music_nilrider_nonrunning';

export type NilriderSfx = 'pickup-gold' | 'closegate' | 'seen-air';

export function resolveMusicState(params: {
  planningMode: boolean;
  viewReplay: boolean;
  paused: boolean;
  running: boolean;
  backing: boolean;
}): NilriderMusicState {
  if (params.planningMode && !params.viewReplay) return 'music_nilrider_planning';
  if (params.paused) return 'music_nilrider_paused';
  if (!params.running) return 'music_nilrider_nonrunning';
  if (params.backing) return 'music_nilrider_back';
  return 'music_nilrider';
}

export class AudioHooks {
  currentMusic: NilriderMusicState = 'music_nilrider_nonrunning';
  sfxVolume = 1;
  musicVolume = 1;
  private crashArmed = true;

  onMusicState(state: NilriderMusicState): void {
    this.currentMusic = state;
  }

  playSfx(_name: NilriderSfx): void {
    // No-op hook; wire Web Audio samples here without changing game logic.
  }

  onTrianglePickup(): void {
    this.playSfx('pickup-gold');
  }

  onCrash(tile: string): void {
    if (!this.crashArmed) return;
    if (tile === 'r') {
      this.playSfx('closegate');
      this.crashArmed = false;
    } else if (tile === '!') {
      this.playSfx('seen-air');
      this.crashArmed = false;
    }
  }

  rearmCrash(): void {
    this.crashArmed = true;
  }
}
