/**
 * main.ts — Nil Rider web port entry point.
 *
 * Exact port matching C++ rogueviz/nilrider/ implementation.
 * Wires together game engine, 3D renderer, HUD, and save system.
 */

import * as THREE from 'three/webgpu';
import { GameStateManager } from './game/GameState';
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
  renderer.domElement.addEventListener('click', () => container.focus());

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

  // ─── Level loading ───────────────────────────────────────────────
  function startLevel(idx: number) {
    terrain.dispose();
    playerRender.dispose();
    triRender.dispose();
    statueRender.dispose();

    game.loadLevel(idx);
    const state = game.getState();
    if (!state.level) return;

    terrain.loadLevel(state.level);
    playerRender.create();
    triRender.createTriangleMeshes(state.trianglePositions, state.level.surface);
    statueRender.loadLevel(state.level);

    // Set initial camera position near start
    const player = state.player;
    camCtrl.setPosition(player, state.level);

    currentLevelIdx = idx;
    currentPhase = GamePhase.Playing;
    justTransitioned = false;
    hud.show();
    levelSelect.hide();
    container.focus();
  }

  function returnToMenu() {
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
      const isOrbit = camCtrl.toggleOrbitMode();
      console.log(`Orbit controls ${isOrbit ? 'enabled' : 'disabled'}`);
    }
  });

  // Attach input to document so arrow keys are captured globally (container may not always have focus)
  game.inputManager.attach(document.documentElement);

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
      camCtrl.update(state.player, dt, state.level ?? undefined);
      hud.update(state);

      // Handle phase transitions
      if (state.phase === GamePhase.Won) {
        currentPhase = GamePhase.Won;
        justTransitioned = true;
        const totalScore = state.stars;
        saveMgr.setStars(currentLevelIdx, Math.min(3, Math.ceil(totalScore / 200)));
        if (currentLevelIdx + 1 < allLevels.length) {
          saveMgr.unlockLevel(currentLevelIdx + 1);
        }
      } else if (state.phase === GamePhase.Lost) {
        currentPhase = GamePhase.Lost;
        justTransitioned = true;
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
