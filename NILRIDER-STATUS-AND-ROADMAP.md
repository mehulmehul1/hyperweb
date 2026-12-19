# Nilrider Port — Where We Are / Where We Want To Go

**Project:** Hyperweb — TypeScript port of HyperRogue's Nilrider game (+ wider non-Euclidean engine demos)
**Repo:** `C:\Users\mehul\OneDrive\Desktop\Studio\PROJECTS\hyperweb`
**Upstream source:** `C:\Users\mehul\OneDrive\Desktop\Studio\PROJECTS\hyperrogue-13.1l\hyperrogue-13.1l\rogueviz\nilrider\` (nilrider.cpp/h, timestamp.cpp, level.cpp, levels.cpp, planning.cpp, save.cpp, solver.cpp, statues.cpp, sample.nrl)
**Repomix snapshot:** `hyperweb-nilrider-repomix.xml` (this folder) — 59 files, 137,306 tokens, 443,911 chars, generated 2026-12-19 (src + docs + configs; security check clean)
**Original port spec:** `hyperweb/NILRIDER_FULL_PORT_IMPLEMENTATION_DOC.md` (1,062 lines — read it as the target architecture; this file is the measured status against it, and the spec is now partly outdated)

---

## TL;DR verdict

The playable core is real: levels load, the unicycle physics tick runs with in-tick triangle collection, goals evaluate, terrain/player/camera render in Three.js/WebGPU, and an upstream-format save system with records, manual + plan replays and ghosts exists with passing tests. What is missing is (1) a green build, (2) upstream-generated numeric fixtures proving 1:1 parity, (3) planning mode as first-class gameplay, (4) the full upstream menu/settings surface, and (5) the solver. Estimate by work package below: core loop ~70% of the way to faithful parity; full spec ~55%.

---

## Measured state (verified 2026-12-19, not assumed)

| Check | Result |
|---|---|
| `npm run build` (`tsc && vite build`) | **FAILS** — 1 error: `src/renderer/geodesic-projection.ts:161` TS2345, `Node<"vec4">` not assignable to `JoinNode<"vec4">` (Three.js TSL typing) |
| Test suite (`vitest run`) | **340 passed / 7 failed** (347 total, 10 files). All failures are in ONE file: `src/demos/staircase/__tests__/mesh.test.ts` (separate staircase demo, not Nilrider). Every Nilrider-scope test file passes: math, data/levels, save (SaveFile/ghosts/save-replay), FpsController |
| Last commit | 2026-07-27 `feat: Nil Rider physics engine port with WebGPU renderer` |
| Working tree | **39 uncommitted/dirty files** — five months of work not yet checkpointed in git. Highest-risk item on this list after the build error |
| Prebuilt dist | `dist/index.html` exists (July build) — this is the currently playable demo |

Note the improvement since the port spec was written: the spec says tests fail on nil-geometry goldens and LevelInstance/Timestamp classes don't exist yet. Both are fixed now (see below). Trust this file over the spec's "Current Known Failures" section.

---

## Work-package scoreboard (spec Packages 1–9)

### P1. Math parity — ~85% ✅ mostly done
- Single model source: `model_used = nmSym` in `src/math/nil-geometry.ts:32`, constants nmSym/nmHeis/nmHeis2 at lines 23–29; `operations.ts` push matrices documented for nmSym (operations.ts:123–134) — the spec's model-contradiction is resolved in favour of nmSym consistently.
- Files: `nil-geometry.ts` (283 lines), `operations.ts` (312), `hyperpoint.ts` (32); tests `nil-geometry.test.ts` + `operations.test.ts` pass.
- Remaining: GPU side broken (`geodesic-projection.ts:161` build error) — CPU/GPU parity unverifiable until fixed. No upstream-C++-generated golden fixtures (`src/__fixtures__/nilrider-upstream/` does not exist yet); current goldens are hand-derived.

### P2. Runtime level + timestamp — ~70% 🟡 core done, semantics incomplete
- `src/game/LevelInstance.ts` (627 lines) exists: runtime init, static-data wrapping including custom `.nrl` LAYER sublevels (LevelInstance.ts:211), multifloor detected by level name (LevelInstance.ts:188).
- Collection now happens inside the tick as upstream: `Player.ts:357-358` (`if (onSurface && !collect(level)) return false`), recursive crash checks via `subLevelsOf` (Player.ts:472), surface assignment on landing (Player.ts:565–576).
- Remaining gaps: `on_surface` is still emulated as `onSurface: boolean` + `onSurfaceLevel: string` + `onSurfaceData: LevelData | null` (Player.ts:97–110) instead of a true `LevelInstance | null` — works, but identity subtleties (which sublevel you're on) ride on the extra fields. `initPlan` is still a placeholder (LevelInstance.ts:342, 582).

### P3. Built-in data audit — ~75% 🟡
- `src/data/levels.ts` (690), `surfaces.ts` (538), `goals.ts` (190), `colors.ts` (308); `levels.test.ts` (553) passes.
- Remaining: no machine-generated upstream snapshot comparison (the spec's JSON-snapshot exit criterion); surface sample-point tables vs C++ not yet built.

### P4. Rendering parity — ~60% 🟡 playable, not faithful yet
- `TerrainRenderer.ts` (502), `CameraController.ts` (353), `PlayerRenderer.ts` (196), `StatueRenderer.ts` (339), `TriangleRenderer.ts` (100), `geodesic-projection.ts` (164, build-broken).
- Remaining per spec: recursive sublevel drawing audit, stepped-floor geometry/texture modes, level-line texture mode, castle mesh/texture, field geometry for `f` tiles, upstream triangle animation/colours, exact unicycle curve geometry, camera road-collision checks in pitch search. No visual smoke screenshots captured yet.

### P5. Planning mode — ~10% 🔴 not started (by design so far)
- `src/game/PlanningEngine.ts` (66 lines) is only a ghost recorder/playback helper (recordFrame/saveRun/getGhostState), despite its name. No plan points, spline, simulate(), plan edit modes, or layer editing. `initPlan` placeholders in LevelInstance confirm.
- This is the single largest missing gameplay system in the spec.

### P6. Save / replays / ghosts — ~80% ✅ strong
- `src/save/SaveFile.ts` (292) implements the **upstream text save format**: `NilRider version` line, per-level `records: [manual[], plan[]]`, manual replays, plan replays (SaveFile.ts:35–51, 73–109), with parser validation (213–216). Plus `replay.ts` (181), `ghosts.ts` (261), `SaveManager.ts` (145, localStorage layer). All three save test files pass (654 test lines total).
- Remaining: verify record-update semantics on goal success against upstream `save.cpp` edge cases; ghost repeat-period playback (`ghost_repeat`) audit; import/export round-trip of a real upstream save file untested.

### P7. UI / menus / settings — ~40% 🟡 functional shell
- `HUD.ts` (367), `LevelSelect.ts` (121), `InputManager.ts` (89), `FpsController.ts` (164, tests pass).
- Remaining: upstream menu flow (main menu, track/mode/goals screens, settings for sensitivity/wheel radius/camera/stepped display/colours, replay & plan management, help), upstream default keymap parity (spec notes `r`/`c` currently diverge), star-lock level picker.

### P8. Custom `.nrl` loader — ~50% 🟡 partial
- Custom-level data ships in the repo root (`xa_levels1–5.txt`, `xa_statues.txt`) and LevelInstance wraps LAYER-directive sublevels, so some loading path works. Remaining: full command validation (NAME/DESC/BOUNDS/START/MAP/PIXEL/BLOCK/FUNCTION/LAYER), safe expression parser for FUNCTION (no eval), file-import UI, error reporting.

### P9. Solver — 0% 🔴 not started
- No solver file exists upstream-port-wise (`solver.cpp` is 4.9 KB upstream). Correctly deprioritised in the spec — do last.

### Side demos in the same repo (not Nilrider, don't confuse the scorecard)
- `src/demos/staircase/` (HyperRogue staircase port) — **7 failing tests**, the only red file. Its own mini-project; fix or quarantine separately.
- `src/demos/recursive-house/`, `src/engine/math/h3-geometry.ts` — hyperbolic/H3 explorations, tests pass.

---

## Where we want to go — sequenced roadmap

**Phase 0 — Unblock (do first, ~1 session)**
1. Fix `geodesic-projection.ts:161` TSL typing so `npm run build` is green again (this also restores a rebuildable demo — needed for any live interview/demo).
2. Commit the 39 dirty files as a checkpoint (they are five months of the work described above; uncommitted = unprotected).
3. Capture visual smoke screenshots: level select, one level gameplay, player + triangles visible, mobile viewport. Fixes P4's "no screenshots" gap cheaply.

**Phase 1 — Prove parity numerically (P1+P3 exit criteria)**
4. Write the small upstream C++ harness the spec asks for; generate fixtures into `src/__fixtures__/nilrider-upstream/*.json`: model_used, `mappt` values, triangle arrays after init per level, start timestamp + heading, `surface(h)` samples, controlled-input tick sequences (1 tick, 1 s idle, steering, fall, trampoline, crash-from-below, multifloor landing).
5. Table-test every surface function against C++ sample points. No hand-invented fixtures for Nil geometry.

**Phase 2 — Finish simulation semantics (P2 remainder)**
6. Replace boolean+name+data emulation with true `onSurface: LevelInstance | null` (keep the data accessors as getters if renderers depend on them).
7. Verify multifloor: four sublevels created in init with z-offsets −3y, centre tile `*`, triangle merge/clear behaviour matching upstream `level::init` order.

**Phase 3 — Rendering parity (P4 remainder)**
8. Recursive sublevel terrain drawing; stepped + level-line texture modes; field/castle/statue correctness; triangledata-driven renderer with tempo/shift animation; curve-accurate unicycle; camera road-collision pitch checks.

**Phase 4 — Planning mode (P5, the big one)**
9. `PlanPoint`, Hermite spline (`getSpline`), `simulate()` reusing the real `Timestamp.tick`, plan edit modes (p/a/m/i/d/l), layer editing, planning screen. Exit when a plan can be created → edited → simulated → saved → reloaded → used as ghost.

**Phase 5 — Persistence polish (P6 remainder)**
10. Round-trip a genuine upstream save file; audit record-on-goal-success rules; ghost repeat playback against upstream `ghost_repeat` semantics.

**Phase 6 — UI completion (P7+P8)**
11. Upstream menu flow + settings + replay/plan management; upstream keymap defaults (document any deliberate deviations); `.nrl` import UI with the safe expression parser.

**Phase 7 — Optional tail (P9 + audio)**
12. Solver port (isolated, dev-triggered). Audio hooks: pickup/crash sounds and music-state machine, or explicit no-op hooks with upstream state names.

**Definition of done** (from the spec, unchanged): all built-in levels initialise and play; multifloor works; physics/collection/goals match upstream fixtures; planning, both replay types and repeating ghosts work; records/stars persist with upstream scoring; `.nrl` loading works; smooth/stepped/planning rendering modes; upstream UI flows; `build` + `vitest` green; desktop + mobile smoke tests pass.

---

## Interview-demo note

For the Atari conversation: the honest, confident demo line is "currently porting HyperRogue's non-Euclidean C++ engine to Three.js/WebGPU in the browser — playable Nilrider module with faithful timestamp physics, upstream-format saves and replays." Phase 0 above (green build + committed tree) is the difference between that line being effortless or awkward in a live screen-share. Recommend doing Phase 0 before any demo.
