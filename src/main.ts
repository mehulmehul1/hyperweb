import * as THREE from 'three/webgpu';
import { allLevels } from './data/levels';
import { GameStateManager } from './game/GameState';
import { LevelInstance } from './game/LevelInstance';
import { PlanningEngine } from './game/PlanningEngine';
import type { PlanMode } from './game/PlanningEngine';
import { solveLevelWithLadder } from './game/solver';
import { GamePhase } from './game/types';
import { TerrainRenderer } from './renderer/TerrainRenderer';
import { PlayerRenderer } from './renderer/PlayerRenderer';
import { TriangleRenderer } from './renderer/TriangleRenderer';
import { CameraController } from './renderer/CameraController';
import { StatueRenderer } from './renderer/StatueRenderer';
import { HUD } from './ui/HUD';
import type { HudMeta } from './ui/HUD';
import { LevelSelect } from './ui/LevelSelect';
import { SaveManager } from './save/SaveManager';
import { loadPlanAsGhost, saveManualReplay } from './save/ghosts';
import { myScheme } from './save/replay';
import type { Ghost } from './save/replay';

async function init() {
  const container = document.getElementById('game-container')!;
  container.focus();

  const renderer = new THREE.WebGPURenderer({ antialias: true });
  await renderer.init();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(new THREE.Color(0xc0c0ff));
  container.appendChild(renderer.domElement);
  container.focus();

  renderer.domElement.addEventListener('click', () => {
    container.focus();
    if (currentPhase === GamePhase.Playing && game.fpsMode) {
      requestWalkerPointerLock();
    }
  });

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc0c0ff);

  const camera = new THREE.PerspectiveCamera(
    90,
    window.innerWidth / window.innerHeight,
    0.01,
    200,
  );
  camera.position.set(5, 5, 5);

  const game = new GameStateManager();
  game.inputManager.attach(window);
  const planning = new PlanningEngine();
  const terrain = new TerrainRenderer(scene);
  const playerRender = new PlayerRenderer(scene);
  const triRender = new TriangleRenderer(scene);
  const statueRender = new StatueRenderer(scene);
  const camCtrl = new CameraController(camera);
  const hud = new HUD(container);
  const saveMgr = new SaveManager();
  const levelSelect = new LevelSelect(
    container,
    (idx) => startLevel(idx),
    () => {},
  );

  // ─── In-game menu (V / Esc) ──────────────────────────────────────
  const menuEl = document.createElement('div');
  Object.assign(menuEl.style, {
    position: 'fixed',
    inset: '0',
    background: 'rgba(0,0,0,0.82)',
    zIndex: '90',
    display: 'none',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '14px',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    color: '#fff',
  });

  const menuTitle = document.createElement('h2');
  menuTitle.textContent = 'MENU';
  Object.assign(menuTitle.style, { fontSize: '22px', fontWeight: '700', marginBottom: '6px' });

  const menuButton = (label: string): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.textContent = label;
    Object.assign(btn.style, {
      minWidth: '340px',
      padding: '10px 18px',
      fontSize: '14px',
      cursor: 'pointer',
      border: '1px solid #666',
      borderRadius: '6px',
      background: '#222',
      color: '#fff',
      textAlign: 'center',
    });
    return btn;
  };

  const extrasBtn = menuButton('Extras: OFF');
  extrasBtn.addEventListener('click', () => setExtras(!extrasEnabled));

  const goalLabel = document.createElement('span');
  Object.assign(goalLabel.style, { fontSize: '13px', minWidth: '240px', textAlign: 'center' });
  const goalPrev = menuButton('◀');
  const goalNext = menuButton('▶');
  goalPrev.style.minWidth = '48px';
  goalNext.style.minWidth = '48px';
  goalPrev.addEventListener('click', () => cycleGoal(-1));
  goalNext.addEventListener('click', () => cycleGoal(1));
  const goalRow = document.createElement('div');
  Object.assign(goalRow.style, { display: 'flex', alignItems: 'center', gap: '10px' });
  goalRow.append(goalPrev, goalLabel, goalNext);

  const solveBtn = menuButton('Run Solver (Z)');
  solveBtn.addEventListener('click', () => {
    closeMenu();
    runSolver();
  });

  const resumeBtn = menuButton('Resume');
  resumeBtn.addEventListener('click', () => closeMenu());

  const menuHint = document.createElement('div');
  menuHint.textContent = 'C: orbit camera · F: first-person walker · Z: solver · V/Esc: close';
  Object.assign(menuHint.style, { fontSize: '12px', color: '#999', marginTop: '6px' });

  menuEl.append(menuTitle, extrasBtn, goalRow, solveBtn, resumeBtn, menuHint);
  container.appendChild(menuEl);

  // Solver timing/status toast (the synchronous solve can stall a frame).
  const solverEl = document.createElement('div');
  Object.assign(solverEl.style, {
    position: 'fixed',
    top: '12px',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: '20',
    padding: '6px 12px',
    borderRadius: '4px',
    background: 'rgba(0,0,0,0.65)',
    border: '1px solid rgba(255,255,255,0.2)',
    color: '#FFD500',
    font: 'bold 12px monospace',
    pointerEvents: 'none',
    display: 'none',
    whiteSpace: 'pre',
  });
  container.appendChild(solverEl);

  function setSolverStatus(text: string): void {
    solverEl.textContent = text;
    solverEl.style.display = text ? 'block' : 'none';
  }

  function hudMeta(inst?: LevelInstance): HudMeta {
    return {
      loadedOrPlanned: viewReplay || planningActive,
      planningActive,
      planMode: planning.mode,
      layerName: (planning.layerEdited ?? inst)?.data.name,
      geodesic: camCtrl.geodesicProjection,
      extrasEnabled,
    };
  }

  function refreshMenu(): void {
    extrasBtn.textContent = extrasEnabled
      ? 'Extras: ON  (C orbit · F walker)'
      : 'Extras: OFF (C/F disabled)';
    const goal = levelInstance?.data.goals[selectedGoalId];
    goalLabel.textContent = goal
      ? `Solver goal ${selectedGoalId}: ${goal.desc}`
      : 'Solver goal: none (load a level)';
    const disabled = !levelInstance;
    goalPrev.disabled = disabled;
    goalNext.disabled = disabled;
    solveBtn.disabled = disabled;
    solveBtn.style.opacity = disabled ? '0.5' : '1';
  }

  function setExtras(enabled: boolean): void {
    extrasEnabled = enabled;
    game.inputManager.extrasEnabled = enabled;
    if (!enabled) {
      if (camCtrl.getOrbitMode()) camCtrl.setOrbitMode(false);
      exitFpsMode();
    }
    refreshMenu();
  }

  function cycleGoal(dir: number): void {
    const count = levelInstance?.data.goals.length ?? 0;
    if (count === 0) {
      selectedGoalId = 0;
    } else {
      selectedGoalId = (selectedGoalId + dir + count) % count;
    }
    refreshMenu();
  }

  function openMenu(): void {
    if (currentPhase !== GamePhase.Playing) return;
    menuOpen = true;
    menuEl.style.display = 'flex';
    if (document.pointerLockElement === renderer.domElement) {
      document.exitPointerLock();
    }
    refreshMenu();
  }

  function closeMenu(): void {
    menuOpen = false;
    menuEl.style.display = 'none';
    container.focus();
  }

  function toggleMenu(): void {
    if (menuOpen) closeMenu();
    else openMenu();
  }

  /**
   * Solve the current level for the selected goal and load the plan into the
   * planning engine. solveLevel is synchronous, so the run is deferred one
   * frame (status paints first) and the elapsed time is reported in the toast
   * and the console. The solver enforces its own wall-clock budget and returns
   * a status message when no unit produced a plan.
   */
  function runSolver(): void {
    if (solverBusy || !levelInstance) return;
    const inst = levelInstance;
    const goalId = selectedGoalId;
    solverBusy = true;
    setSolverStatus(`SOLVING goal ${goalId}…`);

    requestAnimationFrame(() => {
      setTimeout(() => {
        const t0 = performance.now();
        let result: ReturnType<typeof solveLevelWithLadder>;
        try {
          result = solveLevelWithLadder(inst, { goalId, solverUnit: SOLVER_UNIT, nospeed: false });
        } catch (err) {
          console.error('[solver] failed', err);
          setSolverStatus(`SOLVER: error (goal ${goalId})`);
          solverBusy = false;
          return;
        }
        const ms = performance.now() - t0;
        solverBusy = false;
        const plan = result.plan;

        console.log(`[solver] ${result.message} (${ms.toFixed(0)}ms)`, result.attempts.map((a) => `${a.unit}:${a.outcome}@${a.elapsedMs.toFixed(0)}ms`).join(' '));
        setSolverStatus(result.message);

        if (!plan || plan.length < 2) return;

        exitFpsMode();
        planning.plan = plan;
        planning.history = [];
        planning.layerEdited = inst;
        planning.recomputeTransform = true;
        planning.computePlanTransform(inst, window.innerWidth, window.innerHeight);
        planningActive = true;
        viewReplay = false;
      }, 0);
    });
  }

  let currentPhase: GamePhase = GamePhase.Menu;
  let currentLevelIdx = 0;
  let justTransitioned = false;
  let levelInstance: LevelInstance | null = null;
  let planningActive = false;
  let viewReplay = false;
  let runHistory = [] as ReturnType<typeof game.player.getState>[];

  // Non-upstream extras (C orbit camera, F first-person walker) stay OFF until
  // the player enables them from the in-game menu.
  let extrasEnabled = false;
  let menuOpen = false;
  /** Goal index fed to the solver (defaults to the level's first goal). */
  let selectedGoalId = 0;
  let solverBusy = false;
  /**
   * Coarse solver grid: the solver is synchronous, and a finer unit makes the
   * vertex expansion dramatically more expensive (0.25 was multi-second on the
   * first level, 1 is sub-second and still returns usable plans).
   */
  const SOLVER_UNIT = 1;

  /**
   * Ghost rebuild cache. syncGhosts runs every frame, and rebuilding the
   * ghosts means simulating every plan and manual replay of the level from
   * its start (plus the active plan), which is far too expensive per frame.
   * The key covers everything a rebuild depends on: the level, the whole
   * active plan (points are mutated in place by landing corrections), and
   * the number of saved replays (SaveManager appends, never edits, them).
   */
  let ghostCacheKey = '';
  let ghostCache: Ghost[] = [];

  function ghostsKey(levelData: (typeof allLevels)[number]): string {
    // FNV-1a over the plan, quantized so float noise does not force rebuilds.
    let hash = 0x811c9dc5;
    const mix = (v: number): void => {
      hash ^= Math.round(v * 1e6) | 0;
      hash = Math.imul(hash, 0x01000193);
    };
    for (const pt of planning.plan) {
      for (const v of pt.at) mix(v);
      for (const v of pt.vel) mix(v);
    }
    const entry = saveMgr.getLevelSave(levelData);
    const replays = `${entry?.planReplays.length ?? 0}/${entry?.manualReplays.length ?? 0}`;
    return `${levelData.name}|${planning.plan.length}|${hash >>> 0}|${replays}`;
  }

  function syncGhosts(inst: LevelInstance, levelData: (typeof allLevels)[number]): void {
    const key = ghostsKey(levelData);
    if (key !== ghostCacheKey) {
      ghostCacheKey = key;
      const savedGhosts = saveMgr.loadGhostsForLevel(levelData, true, true);
      const planGhosts =
        planning.plan.length > 1
          ? [loadPlanAsGhost({ name: 'active-plan', cs: myScheme, plan: planning.plan }, levelData)]
          : [];
      ghostCache = [...planGhosts, ...savedGhosts];
    }
    const curState = game.getState().player;
    playerRender.updateGhosts(ghostCache, curState.timer, curState.position, 5);
  }

  function startLevel(idx: number) {
    terrain.dispose();
    playerRender.dispose();
    triRender.dispose();
    statueRender.dispose();

    game.loadLevel(idx);
    const state = game.getState();
    if (!state.level) return;

    levelInstance = new LevelInstance(state.level);
    levelInstance.init();
    saveMgr.syncInstanceFromCanonical(levelInstance);
    planning.initForLevel(levelInstance);
    planning.computePlanTransform(levelInstance, window.innerWidth, window.innerHeight);

    game.player.runtimeSubLevels = levelInstance.sublevels.map((s) => s.data);
    runHistory = [state.player];

    terrain.loadLevel(levelInstance);
    playerRender.create();
    playerRender.setVisible(!game.fpsMode);
    triRender.loadTriangles(levelInstance.triangles);
    statueRender.loadLevel(levelInstance);

    camCtrl.setPosition(state.player, levelInstance);

    currentLevelIdx = idx;
    currentPhase = GamePhase.Playing;
    planningActive = false;
    viewReplay = false;
    justTransitioned = false;
    selectedGoalId = 0;
    setSolverStatus('');
    hud.show();
    levelSelect.hide();
    container.focus();
  }

  function returnToMenu() {
    exitFpsMode();
    closeMenu();
    if (levelInstance) {
      const manual = saveManualReplay(runHistory);
      if (manual) saveMgr.appendManualReplay(levelInstance.data, manual);
      if (planning.plan.length > 1) {
        saveMgr.appendPlanReplay(levelInstance.data, {
          name: 'plan',
          cs: myScheme,
          plan: planning.plan,
        });
      }
    }
    levelInstance = null;
    planningActive = false;
    viewReplay = false;
    terrain.dispose();
    playerRender.dispose();
    triRender.dispose();
    statueRender.dispose();
    hud.hide();
    levelSelect.show();
    const save = saveMgr.load();
    levelSelect.update(save.unlockedLevels, save.levelStars);
    currentPhase = GamePhase.Menu;
    justTransitioned = false;
  }

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    camCtrl.resize(w, h);
    hud.resize();
    if (levelInstance) {
      planning.computePlanTransform(levelInstance, w, h);
    }
  });

  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (currentPhase !== GamePhase.Playing || menuOpen || !planningActive || viewReplay || !levelInstance) return;
    planning.handlePointer(levelInstance, e.clientX, e.clientY, true);
  });

  window.addEventListener('pointermove', (e) => {
    if (currentPhase !== GamePhase.Playing || menuOpen || !planningActive || viewReplay || !levelInstance) return;
    planning.handlePointer(levelInstance, e.clientX, e.clientY, (e.buttons & 1) === 1);
  });

  window.addEventListener('pointerup', (e) => {
    if (currentPhase !== GamePhase.Playing || menuOpen || !planningActive || viewReplay || !levelInstance) return;
    planning.handlePointer(levelInstance, e.clientX, e.clientY, false);
  });

  renderer.domElement.addEventListener(
    'wheel',
    (e) => {
      if (currentPhase !== GamePhase.Playing || menuOpen || !planningActive || viewReplay) return;
      e.preventDefault();
      planning.zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.2 : 1 / 1.2);
    },
    { passive: false },
  );

  camCtrl.enableOrbitControls(renderer.domElement);
  // Orbit camera is an Extras-only control; keep it inert until toggled.
  camCtrl.setOrbitMode(false);

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();

    if (k === 'v' || k === 'escape') {
      if (currentPhase === GamePhase.Playing) {
        e.preventDefault();
        toggleMenu();
      }
      return;
    }

    if (menuOpen) return;

    if (currentPhase === GamePhase.Playing && planningActive && !viewReplay && levelInstance) {
      if ((['p', 'a', 'm', 'i', 'd', 'l'] as PlanMode[]).includes(k as PlanMode)) {
        planning.setMode(k as PlanMode, levelInstance);
        return;
      }
    }

    if (k === 'c') {
      if (extrasEnabled) camCtrl.toggleOrbitMode();
    } else if (k === 's') {
      terrain.setSteppedDisplay(terrain.getMode() !== 'stepped');
      game.steppedDisplay = terrain.getMode() === 'stepped';
    } else if (k === 'l') {
      terrain.setDisplayMode(terrain.getMode() === 'levels' ? 'plain' : 'levels');
    } else if (k === 'g') {
      camCtrl.geodesicProjection = !camCtrl.geodesicProjection;
    } else if (k === 'f') {
      if (extrasEnabled) toggleFpsMode();
    } else if (k === 'z') {
      runSolver();
    } else if (k === 'm') {
      if (currentPhase === GamePhase.Playing && levelInstance) {
        planningActive = !planningActive;
        viewReplay = false;
        if (planningActive) planning.initForLevel(levelInstance);
      }
    } else if (k === 'r') {
      if (currentPhase === GamePhase.Playing && planningActive) {
        viewReplay = !viewReplay;
      }
    }
  });

  function toggleFpsMode(): void {
    if (currentPhase !== GamePhase.Playing) return;
    if (!game.fpsMode) {
      game.fpsController.enterFrom(game.player);
      game.fpsMode = true;
      playerRender.setVisible(false);
      requestWalkerPointerLock();
    } else {
      exitFpsMode();
    }
  }

  /**
   * Pointer lock is best-effort: it needs a user gesture, so a rejected
   * request (e.g. synthetic key events or an embedded document) must not
   * surface as an unhandled rejection.
   */
  function requestWalkerPointerLock(): void {
    const request = renderer.domElement.requestPointerLock() as unknown;
    if (request instanceof Promise) request.catch(() => {});
  }

  function exitFpsMode(): void {
    if (!game.fpsMode) return;
    game.fpsMode = false;
    playerRender.setVisible(true);
    if (document.pointerLockElement === renderer.domElement) {
      document.exitPointerLock();
    }
  }

  document.addEventListener('mousemove', (e) => {
    if (currentPhase !== GamePhase.Playing || !game.fpsMode) return;
    if (document.pointerLockElement !== renderer.domElement) return;
    game.fpsController.applyMouse(e.movementX, e.movementY);
  });

  let lastTime = performance.now();

  function frame() {
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    const input = game.inputManager.getState();

    if (currentPhase === GamePhase.Playing) {
      const inst = levelInstance ?? undefined;
      let state = game.getState();

      if (menuOpen) {
        // Menu is open: freeze the simulation but keep the HUD live.
        hud.update(state, hudMeta(inst));
      } else if (planningActive && !viewReplay && inst) {
        planning.simulateForBudget(inst, 50);
        const simState = planning.history[planning.history.length - 1] ?? state.player;
        playerRender.update(simState);
        syncGhosts(inst, inst.data);
        triRender.update(simState.timer, simState.collectedTriangles);
        camCtrl.update(simState, dt, inst);
        hud.update({ ...state, player: simState }, hudMeta(inst));
      } else {
        game.update(dt, input);
        state = game.getState();
        runHistory.push(state.player);
        planning.recordFrame(state.player);

        playerRender.update(state.player);
        if (inst) syncGhosts(inst, inst.data);
        triRender.update(state.player.timer, state.player.collectedTriangles);
        if (state.fpsMode) {
          camCtrl.updateFps(
            state.player,
            game.fpsController.yaw,
            game.fpsController.pitch,
            game.fpsController.bob,
            inst,
          );
        } else {
          camCtrl.update(state.player, dt, inst);
        }
        hud.update(state, hudMeta(inst));
      }

      if (state.phase === GamePhase.Won) {
        currentPhase = GamePhase.Won;
        justTransitioned = true;
        exitFpsMode();
        planning.saveRun(currentLevelIdx);
        if (levelInstance) {
          saveMgr.recordInstanceGoal(levelInstance, 0, state.player.timer, planningActive ? 1 : 0);
          const manual = saveManualReplay(runHistory);
          if (manual) saveMgr.appendManualReplay(levelInstance.data, manual);
        }
        saveMgr.setStars(currentLevelIdx, Math.min(3, Math.ceil(state.stars / 200)));
        if (currentLevelIdx + 1 < allLevels.length) {
          saveMgr.unlockLevel(currentLevelIdx + 1);
        }
      } else if (state.phase === GamePhase.Lost) {
        currentPhase = GamePhase.Lost;
        justTransitioned = true;
        exitFpsMode();
      }
    } else if (
      (currentPhase === GamePhase.Won || currentPhase === GamePhase.Lost) &&
      input.anyKey &&
      !justTransitioned
    ) {
      returnToMenu();
    } else if (currentPhase === GamePhase.Won || currentPhase === GamePhase.Lost) {
      const state = game.getState();
      hud.update(state, hudMeta(levelInstance ?? undefined));
      playerRender.update(state.player);
      camCtrl.update(state.player, dt, levelInstance ?? undefined);
      if (justTransitioned) justTransitioned = false;
    }

    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  levelSelect.show();
  const save = saveMgr.load();
  levelSelect.update(save.unlockedLevels, save.levelStars);
  hud.hide();

  requestAnimationFrame(frame);
}

init().catch(console.error);
