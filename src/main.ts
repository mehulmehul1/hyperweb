/**
 * main.ts — Nil Rider web port entry point.
 *
 * Exact port matching C++ rogueviz/nilrider/ implementation.
 * Wires together game engine, 3D renderer, HUD, and save system.
 */

import * as THREE from 'three/webgpu';
import { GameStateManager } from './game/GameState';
import { LevelInstance } from './game/LevelInstance';
import { GamePhase } from './game/types';
import { TerrainRenderer } from './renderer/TerrainRenderer';
import { PlayerRenderer } from './renderer/PlayerRenderer';
import { TriangleRenderer } from './renderer/TriangleRenderer';
import { CameraController } from './renderer/CameraController';
import { StatueRenderer } from './renderer/StatueRenderer';
import { HUD } from './ui/HUD';
import { LevelSelect } from './ui/LevelSelect';
import { SaveManager } from './save/SaveManager';

async function init() {
  const container = document.getElementById('game-container')!;
  container.focus();

  // ─── Three.js WebGPU renderer ────────────────────────────────────
  const renderer = new THREE.WebGPURenderer({ antialias: true });
  await renderer.init();
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(new THREE.Color(0xc0c0ff));
  container.appendChild(renderer.domElement);
  // Focus the container so it receives keyboard events
  container.focus();
  // Click on the canvas also focuses the container
  renderer.domElement.addEventListener('click', () => {
    container.focus();
    // Re-lock the pointer if the player clicks while first-person mode is on
    if (currentPhase === GamePhase.Playing && game.fpsMode) {
      renderer.domElement.requestPointerLock();
    }
  });

  // ─── Scene ───────────────────────────────────────────────────────
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc0c0ff);

  // ─── Camera ──────────────────────────────────────────────────────
  const camera = new THREE.PerspectiveCamera(
    60, window.innerWidth / window.innerHeight, 0.01, 100,
  );
  camera.position.set(5, 5, 5);

  // Lights are only needed for lit materials; we now use unlit MeshBasicNodeMaterial everywhere.
  // Keep a minimal ambient for any future lit elements.
  const ambient = new THREE.AmbientLight(0xffffff, 0.4);
  scene.add(ambient);

  // ─── Subsystems ──────────────────────────────────────────────────
  // Attach input to window so arrow keys are captured globally (keydown bubbles to window)
  const game = new GameStateManager();
  game.inputManager.attach(window);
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
    () => { /* back to menu */ },
  );

  let currentPhase: GamePhase = GamePhase.Menu;
  let currentLevelIdx = 0;
  let justTransitioned = false;
  let levelInstance: LevelInstance | null = null;

  // ─── Level loading ───────────────────────────────────────────────
  function startLevel(idx: number) {
    terrain.dispose();
    playerRender.dispose();
    triRender.dispose();
    statueRender.dispose();

    game.loadLevel(idx);
    const state = game.getState();
    if (!state.level) return;

    // Instantiate the level (parses triangles/statues, merges sublevels)
    levelInstance = new LevelInstance(state.level);
    levelInstance.init();

    // Give the player's physics the runtime sublevels (C++ level::sublevels):
    // without them, Multi-floor crashes cannot land on lower floors and goal
    // checkers cannot see sublevel triangles (they count the merged list).
    game.player.runtimeSubLevels = levelInstance.sublevels.map(s => s.data);

    terrain.loadLevel(levelInstance.data);
    playerRender.create();
    playerRender.setVisible(!game.fpsMode);
    triRender.createTriangleMeshes(
      levelInstance.triangles.map(t => [t.where[0], t.where[1]] as [number, number]),
      levelInstance.data.surface,
    );
    statueRender.loadLevel(levelInstance.data);

    // Set initial camera position near start
    const player = state.player;
    camCtrl.setPosition(player, levelInstance.data);

    currentLevelIdx = idx;
    currentPhase = GamePhase.Playing;
    justTransitioned = false;
    hud.show();
    levelSelect.hide();
    container.focus();
  }

  function returnToMenu() {
    exitFpsMode();
    levelInstance = null;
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

  // ─── Resize ──────────────────────────────────────────────────────
  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    camCtrl.resize(w, h);
    hud.resize();
  });

  // Attach OrbitControls to renderer canvas
  camCtrl.enableOrbitControls(renderer.domElement);

  // Keyboard shortcut 'c' to toggle Free Orbit Camera
  window.addEventListener('keydown', (e) => {
    if (e.key === 'c' || e.key === 'C') {
      camCtrl.toggleOrbitMode();
    }
    // 's' toggles stepped display (C++ nilrider.cpp:793-796 stepped_display)
    else if (e.key === 's' || e.key === 'S') {
      terrain.setSteppedDisplay(terrain.getMode() !== 'stepped');
    }
    // 'l' toggles the levels (levellines) height-gradient display mode
    // (C++ planning.cpp 'l' planning-mode visualization)
    else if (e.key === 'l' || e.key === 'L') {
      terrain.setDisplayMode(terrain.getMode() === 'levels' ? 'plain' : 'levels');
    }
    // 'f' toggles the first-person walker mode (mouse look + WASD)
    else if (e.key === 'f' || e.key === 'F') {
      toggleFpsMode();
    }
  });

  // ─── First-Person walker mode (F) ───────────────────────────────
  function toggleFpsMode(): void {
    if (currentPhase !== GamePhase.Playing) return;
    if (!game.fpsMode) {
      // Sync walker yaw to the unicycle's heading, start at the player's feet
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

  // Mouse look while first-person mode is active (pointer-locked deltas)
  document.addEventListener('mousemove', (e) => {
    if (currentPhase !== GamePhase.Playing || !game.fpsMode) return;
    if (document.pointerLockElement !== renderer.domElement) return;
    game.fpsController.applyMouse(e.movementX, e.movementY);
  });

  // ─── Game loop ───────────────────────────────────────────────────
  let lastTime = performance.now();

  function frame() {
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    const input = game.inputManager.getState();

    if (currentPhase === GamePhase.Playing) {
      // Update game logic
      game.update(dt, input);
      const state = game.getState();

      // Update visuals
      playerRender.update(state.player);
      triRender.update(state.player.timer, state.player.collectedTriangles);
      if (state.fpsMode) {
        camCtrl.updateFps(
          state.player,
          game.fpsController.yaw,
          game.fpsController.pitch,
          game.fpsController.bob,
          levelInstance?.data ?? undefined,
        );
      } else {
        camCtrl.update(state.player, dt, levelInstance?.data ?? undefined);
      }
      hud.update(state);

      // Handle phase transitions
      if (state.phase === GamePhase.Won) {
        currentPhase = GamePhase.Won;
        justTransitioned = true;
        exitFpsMode();
        const totalScore = state.stars;
        saveMgr.setStars(currentLevelIdx, Math.min(3, Math.ceil(totalScore / 200)));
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
      input.anyKey && !justTransitioned
    ) {
      returnToMenu();
    } else if (currentPhase === GamePhase.Won || currentPhase === GamePhase.Lost) {
      const state = game.getState();
      hud.update(state);
      playerRender.update(state.player);
      camCtrl.update(state.player, dt);
      if (justTransitioned) justTransitioned = false;
    }

    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  // ─── Start ───────────────────────────────────────────────────────
  levelSelect.show();
  const save = saveMgr.load();
  levelSelect.update(save.unlockedLevels, save.levelStars);
  hud.hide();

  requestAnimationFrame(frame);
}

// Need allLevels for level count check
import { allLevels } from './data/levels';

init().catch(console.error);
