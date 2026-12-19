import * as THREE from 'three/webgpu';
import { allLevels } from './data/levels';
import { GameStateManager } from './game/GameState';
import { LevelInstance } from './game/LevelInstance';
import { PlanningEngine } from './game/PlanningEngine';
import type { PlanMode } from './game/PlanningEngine';
import { GamePhase } from './game/types';
import { TerrainRenderer } from './renderer/TerrainRenderer';
import { PlayerRenderer } from './renderer/PlayerRenderer';
import { TriangleRenderer } from './renderer/TriangleRenderer';
import { CameraController } from './renderer/CameraController';
import { StatueRenderer } from './renderer/StatueRenderer';
import { HUD } from './ui/HUD';
import { LevelSelect } from './ui/LevelSelect';
import { SaveManager } from './save/SaveManager';
import { loadPlanAsGhost, saveManualReplay } from './save/ghosts';
import { myScheme } from './save/replay';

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
      renderer.domElement.requestPointerLock();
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

  let currentPhase: GamePhase = GamePhase.Menu;
  let currentLevelIdx = 0;
  let justTransitioned = false;
  let levelInstance: LevelInstance | null = null;
  let planningActive = false;
  let viewReplay = false;
  let runHistory = [] as ReturnType<typeof game.player.getState>[];

  function syncGhosts(inst: LevelInstance, levelData: (typeof allLevels)[number]): void {
    const savedGhosts = saveMgr.loadGhostsForLevel(levelData, true, true);
    const planGhosts =
      planning.plan.length > 1
        ? [loadPlanAsGhost({ name: 'active-plan', cs: myScheme, plan: planning.plan }, levelData)]
        : [];
    const curState = game.getState().player;
    playerRender.updateGhosts([...planGhosts, ...savedGhosts], curState.timer, curState.position, 5);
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
    hud.show();
    levelSelect.hide();
    container.focus();
  }

  function returnToMenu() {
    exitFpsMode();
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
    if (currentPhase !== GamePhase.Playing || !planningActive || viewReplay || !levelInstance) return;
    planning.handlePointer(levelInstance, e.clientX, e.clientY, true);
  });

  window.addEventListener('pointermove', (e) => {
    if (currentPhase !== GamePhase.Playing || !planningActive || viewReplay || !levelInstance) return;
    planning.handlePointer(levelInstance, e.clientX, e.clientY, (e.buttons & 1) === 1);
  });

  window.addEventListener('pointerup', (e) => {
    if (currentPhase !== GamePhase.Playing || !planningActive || viewReplay || !levelInstance) return;
    planning.handlePointer(levelInstance, e.clientX, e.clientY, false);
  });

  renderer.domElement.addEventListener(
    'wheel',
    (e) => {
      if (currentPhase !== GamePhase.Playing || !planningActive || viewReplay) return;
      e.preventDefault();
      planning.zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.2 : 1 / 1.2);
    },
    { passive: false },
  );

  camCtrl.enableOrbitControls(renderer.domElement);

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (currentPhase === GamePhase.Playing && planningActive && !viewReplay && levelInstance) {
      if ((['p', 'a', 'm', 'i', 'd', 'l'] as PlanMode[]).includes(k as PlanMode)) {
        planning.setMode(k as PlanMode, levelInstance);
        return;
      }
    }

    if (k === 'c') camCtrl.toggleOrbitMode();
    else if (k === 's') {
      terrain.setSteppedDisplay(terrain.getMode() !== 'stepped');
      game.steppedDisplay = terrain.getMode() === 'stepped';
    } else if (k === 'l') {
      terrain.setDisplayMode(terrain.getMode() === 'levels' ? 'plain' : 'levels');
    } else if (k === 'g') {
      camCtrl.geodesicProjection = !camCtrl.geodesicProjection;
    } else if (k === 'f') {
      toggleFpsMode();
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
      renderer.domElement.requestPointerLock();
    } else {
      exitFpsMode();
    }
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

      if (planningActive && !viewReplay && inst) {
        planning.simulateForBudget(inst, 50);
        const simState = planning.history[planning.history.length - 1] ?? state.player;
        playerRender.update(simState);
        syncGhosts(inst, inst.data);
        triRender.update(simState.timer, simState.collectedTriangles);
        camCtrl.update(simState, dt, inst);
        hud.update({ ...state, player: simState });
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
        hud.update(state);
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
      hud.update(state);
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
