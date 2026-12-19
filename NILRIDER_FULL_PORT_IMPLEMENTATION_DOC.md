# Nilrider Full 1:1 Port Implementation Document

This document is the handoff spec for highly skilled implementation subagents. The goal is a faithful web/TypeScript port of HyperRogue Nilrider from:

`C:\Users\mehul\Downloads\hyperrogue-13.1l\hyperrogue-13.1l\rogueviz\nilrider`

into:

`C:\Users\mehul\OneDrive\Desktop\Studio\PROJECTS\hyperweb`

The target is not "similar gameplay". The target is line-by-line behavioral parity where the browser platform permits it. When a direct line-by-line port is not feasible because of HyperRogue engine dependencies, preserve the C++ data model, state transitions, numeric behavior, and observable gameplay first, then adapt rendering/UI idiomatically for web.

## Source Modules

Upstream Nilrider module:

- `rogueviz/nilrider/nilrider.h`: core data model.
- `rogueviz/nilrider/nilrider.cpp`: main loop, controls, menus, settings, hooks, replay view, music state, mode selection.
- `rogueviz/nilrider/timestamp.cpp`: unicycle simulation, collection, crashes, camera centering, instruments, drawing unicycle.
- `rogueviz/nilrider/levels.cpp`: built-in levels, goals, surfaces, colors, submaps.
- `rogueviz/nilrider/level.cpp`: level initialization, texture generation, mesh generation, map coordinate conversion, multifloor sublevels, draw recursion, custom `.nrl` loader.
- `rogueviz/nilrider/planning.cpp`: planning mode, spline simulation, plan editing UI, layer editing, plan screen rendering.
- `rogueviz/nilrider/save.cpp`: records, manual replay RLE, plan replay, colors, ghost loading, save/load format.
- `rogueviz/nilrider/solver.cpp`: optional solver used for plan generation/debug.
- `rogueviz/nilrider/statues.cpp`: mini triangle, castle texture, statue/castle shape construction.
- `rogueviz/nilrider/timestamp.cpp`: also contains `sym_to_used`, `heading_to_int`, `int_to_heading`, `format_timer`, and instrument rendering.

Shared upstream dependencies to inspect when behavior is unclear:

- `nonisotropic.cpp`: Nil model conversion, geodesic step, inverse exponential, Nil shader math.
- `hyperpoint.cpp`: matrix/vector primitives, inverse, geometry helpers.
- `hypgraph.cpp`: `set_view`, view/projection handling.
- `colors.cpp` and rendering queue code only as needed to understand colors/textures.

## Current Hyperweb Modules

Important current files:

- `src/math/operations.ts`: matrix/vector operations and Nil push matrices.
- `src/math/nil-geometry.ts`: Nil model conversion, geodesic stepping, inverse exponential.
- `src/data/levels.ts`: built-in level records.
- `src/data/surfaces.ts`: built-in surface functions.
- `src/data/goals.ts`: goal checkers and star awarders.
- `src/game/Player.ts`: partial `timestamp` physics.
- `src/game/GameState.ts`: top-level runtime orchestration.
- `src/game/PlanningEngine.ts`: currently only a simple ghost recorder, not upstream planning.
- `src/renderer/TerrainRenderer.ts`: terrain texture/mesh generation.
- `src/renderer/PlayerRenderer.ts`: current mesh unicycle.
- `src/renderer/TriangleRenderer.ts`: triangle pickup rendering.
- `src/renderer/StatueRenderer.ts`: decor rendering.
- `src/renderer/CameraController.ts`: camera centering/projection attempt.
- `src/renderer/geodesic-projection.ts`: GPU inverse exponential projection.
- `src/save/SaveManager.ts`: current simplified localStorage save.
- `src/ui/HUD.ts`, `src/ui/LevelSelect.ts`: current UI.

## Absolute Invariants

Do not compromise these:

1. Use one canonical Nil model across CPU math, surface functions, camera, shader projection, tests, and physics.
2. The `timestamp` state must be the source of truth for current run state.
3. Collection and goal evaluation happen inside tick/collection semantics, not as a loose distance check.
4. `on_surface` must be a level reference or null. A boolean/string is insufficient.
5. Sublevels must be real runtime levels, recursively initialized, simulated against, drawn, and used for triangle identity.
6. Replays must be reproducible from saved heading integers or plan points.
7. Numeric tests must be based on upstream C++ behavior, not intuitive Euclidean/Nil guesses.
8. All changes must preserve user worktree changes. Do not reset unrelated files.

## Current Known Failures And Mismatches

### Geometry Contract Is Inconsistent

Current `nil-geometry.ts` sets `model_used = nmSym`. Current `operations.ts` comments and matrices are for `model_used == nmHeis`. Current shader comments/logic are also written for `model_used == nmHeis`.

Before any gameplay work, establish the exact upstream runtime model under `nil_set_geodesic()` / Nilrider initialization and make all code match it. If upstream `nilv::model_used` is `nmSym` in the target mode, then rewrite `rgpushxto0`, `gpushxto0`, shader side calculation, and tests accordingly. If it is `nmHeis`, then update `nil-geometry.ts` and all surface assumptions accordingly.

Current tests:

- `npm run build` passes.
- `npx vitest run` fails because `nil-geometry` golden checks fail.
- `operations.test.ts` is script-style and Vitest reports no suite. Convert it to real Vitest tests or run it via `tsx` separately.

### Physics Is Only Partial

Current `Player.tick` resembles upstream `timestamp::tick`, but:

- `timestamp::collect` is not called at the start of every tick.
- `on_surface` is a boolean plus string, not a `LevelInstance | null`.
- recursive sublevel collision is stubbed.
- triangle collection is distance-based in `GameState`, not tile/level identity-based.
- goal status is duplicated outside `timestamp`, not bitmask authoritative.
- record/current score behavior is missing.
- `loaded_or_planned` and `planning_mode` semantics are missing.
- reversal counting is not faithful.

### Level Runtime Is Missing

Current `LevelData` is static data. Upstream `level` has mutable runtime fields and initialization side effects:

- `initialized`
- `real_minx`, `real_miny`, `real_maxx`, `real_maxy`
- generated shapes/textures
- `statues`
- `triangles`
- `start`
- `current`
- `history`
- `ghosts`
- manual/plan replays
- records/current score
- plan
- sublevel initialization

Create a runtime class instead of continuing to overload static data.

### Multifloor Is Broken

Upstream creates four sublevels dynamically in `level::init()` for `multifloor`, each at z offsets `-3*y`, y = 1..4, with the center tile changed to `*`. Current `multifloor.subLevels` is empty, so the level cannot match upstream.

### Planning Mode Is Missing

Current `PlanningEngine` is not upstream planning mode. It must not be treated as complete.

### Save/Replays Are Missing

Upstream save format stores records, manual replays as RLE heading integers, plan replays, colors, and user level files. Current localStorage progression is not equivalent.

### Rendering Is Partial

Missing or incomplete:

- recursive sublevel terrain drawing
- stepped/blocky floor geometry
- level-line texture mode
- castle mesh/texture
- field geometry for `f` tiles
- upstream-style triangle mini animation/colors
- exact unicycle curve geometry
- exact instruments
- visual treatment of ghosts

## Required Target Architecture

### `src/math`

Create a coherent math layer:

- `models.ts` or equivalent:
  - `nmSym = 0`
  - `nmHeis = 1`
  - `nmHeis2 = 2`
  - one exported mutable or constant `modelUsed`
  - conversion helpers matching upstream `nilv::convert_bonus`, `convert`, `convert_ref`

- `operations.ts`:
  - all vector/matrix helpers
  - model-correct `rgpushxto0`
  - model-correct `gpushxto0`
  - `cspin`, `spin`, `eupush`/screen helpers if needed
  - avoid duplicating model constants in multiple files

- `nil-geometry.ts`:
  - `christoffel`
  - `get_acceleration`
  - `geodesic_step`
  - `inverse_exp`
  - `sym_to_used`
  - exact upstream formulas and iteration counts

- `geodesic-projection.ts`:
  - same model and formulas as CPU `inverse_exp`
  - add comments that state the chosen model and why
  - avoid contradictory comments

Verification:

- Add golden tests generated from upstream C++ for:
  - conversion round trips
  - `rgpushxto0(h) * C0`
  - `gpushxto0(h) * rgpushxto0(h) == Id`
  - `geodesic_step` at origin, non-origin, airborne sample states
  - `inverse_exp` on representative camera-space points
  - CPU/GPU projection parity where possible

Important: the current failing tests may encode wrong expectations. Do not "fix code to pass wrong tests". Validate against upstream.

### `src/game/LevelInstance.ts`

Add a runtime level class matching upstream `struct level`.

Suggested fields:

```ts
class LevelInstance {
  name: string;
  filename: string;
  hotkey: string;
  longdesc: string;
  flags: number;
  starsNeeded: number;
  minx: number;
  miny: number;
  maxx: number;
  maxy: number;
  mapTiles: string[];
  startx: number;
  starty: number;
  sublevels: LevelInstance[];
  scale: number;
  surface: SurfaceFn;
  initialized: boolean;
  realMinx: number;
  realMiny: number;
  realMaxx: number;
  realMaxy: number;
  statues: StatueData[];
  triangles: TriangleData[];
  goals: Goal[];
  start: Timestamp;
  current: Timestamp;
  history: Timestamp[];
  ghosts: Ghost[];
  manualReplays: ManualReplay[];
  planReplays: PlanReplay[];
  records: [number[], number[]];
  currentScore: number[];
  plan: PlanPoint[];
  planTransform: Matrix;
}
```

Methods to port:

- `init()`
- `initPlan()`
- `mappt(x, y, s)`
- `getXYF(h)`
- `getXYI(h)`
- `mapchar(...)`
- `surfacePoint(h)`
- `safeAlt(h, mul = 1, mulx = 1)`
- `genLayerList()`
- `drawLevel` may live in renderer, but should receive this runtime object
- `drawLevelRec` may live in renderer
- `loadPlanAsGhost`
- `headingsToHistory`
- `loadManualAsGhost`
- `loadAllGhosts`
- `simulate`
- `getSpline`
- `handlePlanning`, or web equivalent
- `solve` optional

Initialization order must match upstream:

1. If `this == multifloor`, create four sublevels.
2. Mark initialized.
3. Compute `scale`: if polar, 1; else `abs(maxx - minx) / map width`.
4. Reset real bounds.
5. Create statues and triangles from map tiles.
6. Apply `nrlSwapTriangleOrder` sort during tile scan.
7. Initialize `start`.
8. Allocate records/current score.
9. Search start heading.
10. Apply `nrlOrder` sort.
11. `initPlan()`.
12. Initialize sublevels and merge their triangles into parent, then clear sublevel triangles like upstream.

Do not skip the merge/clear behavior. It is part of triangle identity and collection.

### `src/game/Timestamp.ts`

Create a direct port of upstream `timestamp`.

Fields:

- `where`
- `heading_angle`
- `vel`
- `circpos`
- `slope`
- `chg_slope`
- `gfx_slope`
- `t`
- `timer`
- `on_surface: LevelInstance | null`
- `sstime`
- `flyvel`
- `circvel`
- `last_draw`
- `last_tramp`
- `tramp_head`
- `collected_triangles`
- `goals`
- `failed`

Methods:

- `energyInSquares()`
- `tick(mainLevel, timeLeft = 1 / TPS)`
- `collect(mainLevel)`
- `outOfSurface(level)`
- `beConsistent()`
- `checkCrashes(mainLevel, level, oldWhere, oldFlyvel, timeLeft)`
- `checkCrashesRec(mainLevel, level, oldWhere, oldFlyvel, timeLeft)`
- `centerview(level)` may remain in `CameraController`, but it must consume exact fields.
- rendering methods can be separate, but must read identical state.

Exact tick sequence:

1. If `flyvel[2] == CRASHED_FROM_BELOW`, return false.
2. If `on_surface && !collect(lev)`, return false.
3. If `on_surface`, compute local slope from `where`, `heading_angle`, `slope_eps`, and `on_surface.surface`.
4. If out of surface, set `on_surface = null`, set smoothing fields, and compute `flyvel`.
5. Increment `timer`.
6. If on surface:
   - update velocity with gravity and slope
   - stop condition when velocity falls below zero from zero
   - move in x/y using mid velocity and `cos(slope)`
   - set z from `on_surface.surface`
   - update `circvel`
7. Else airborne:
   - transform `flyvel` to local
   - half-step gravity
   - multiply velocity by `timeLeft`
   - `geodesic_step(where, flyvel)`
   - divide velocity by `timeLeft`
   - second half-step gravity
   - update heading, with trampoline interpolation
   - transform fly velocity back
   - compute slope and speed
   - run recursive crash checks
8. Increment `circpos`.
9. Return true.

Important upstream quirk:

In upstream `timestamp.cpp`, the Gram-Schmidt section has:

```cpp
dy = dy - dot_d(3, dx, dy) * dy;
```

This looks suspicious mathematically, but if doing 1:1 parity, preserve it unless a confirmed upstream bugfix is desired. If changed to `* dx`, document explicitly and add tests.

### `src/data/goals.ts`

Keep these exact:

- `all(c)`: `collected_triangles == Flag(triangleCount) - 1`
- `basic_check(time_limit, rev_limit)`
- `ski_check`
- `get_any`
- `get_ordered`
- `yplus_check`
- `fullstop_check`
- `award_stars`
- `award_stars_distance`

Goal functions must consume the real `Timestamp` and `LevelInstance`, not minimal mock state during gameplay.

Check built-in level definitions against upstream line by line:

- colors
- descriptions
- achievement names
- leaderboard names
- time limits
- reverse limits
- star thresholds
- flags
- maps
- bounds
- start coordinates
- surfaces

Current suspicious items:

- Some ordered flags exist but goals use `basicCheck`; verify upstream before changing.
- Current tests include a bad "ordered" test that actually uses `basicCheck`; fix test coverage.

### `src/data/surfaces.ts`

Surface functions must exactly match upstream:

- `f_heisenberg0`
- `rot_plane`
- `f_rot_well`
- `long_x`
- `cycloid`
- `cycloid_wave`
- `brachistochrone`
- `geodesics_0`
- `geodesics_at_4`
- `complex_surface`
- `spiral_level`
- `hilbert_level`
- `skiJumpSurface`
- `f_bumpy`

Verification:

Build a table of sample points and expected z values from C++ for every function. Include edge cases:

- origin
- start point of each level via `mappt`
- center of each `*` tile
- spiral/Hilbert blocks at every occupied block
- polar levels near angle wrapping

### `src/data/colors.ts`

Ensure exact parity with upstream:

- `bcols`
- `submaps`
- `pixel_per_block = 16`
- color byte ordering

Current terrain generation uses RGBA extraction from a number. Verify upstream `color_t` format and current `CanvasTexture` extraction. If colors are off by channel order, fix centrally.

### `src/game/GameState.ts`

Refactor to orchestrate, not duplicate C++ logic.

Responsibilities after refactor:

- hold active `LevelInstance`
- call input/control update equivalent to upstream `turn(delta)`
- call current timestamp tick loop
- manage phase/view state
- expose render state
- trigger saves on records

Remove/replace:

- distance-based `checkTriangleCollection`
- duplicated external `evaluateGoals`
- ad hoc reversal detection
- static triangle positions as authoritative state

Port `turn(delta)` behavior:

- handle keyboard action state
- fine control multiplier = `/ 5`
- left/right steering only when not paused
- camera up/down changes global/min gfx slope, not timestamp field incorrectly
- mouse aiming if supported
- clamp min gfx slope to `[-90deg, +90deg]`
- reverse time:
  - increment reversals on key press edge
  - pop history one millisecond at a time
  - reset reversals/loaded state if at beginning
- if not paused/view replay/backing:
  - push current to history every ms
  - call `be_consistent`
  - call `tick`
  - on fail, pop last history and stop
  - play/mark crash state if implementing audio
- call centerview when not paused

### Input

Upstream key defaults:

- Left/Right: steer
- Up/Down or configured camera controls depending action mapping
- LCtrl: fine control
- `p`: pause
- `b`: reverse time
- `r`: view simulation
- `v`: menu

Current input maps `r` to restart and `c` to orbit camera. For parity, revise controls or make non-upstream shortcuts optional/debug-only.

### Planning Mode

Implement as a first-class mode, not ghost-only.

Data:

- `PlanPoint { at, vel }`
- `plan: PlanPoint[]`
- `history: Timestamp[]`
- `planning_mode`
- `view_replay`
- `simulation_start_tick`
- `planmode`: `'p' | 'a' | 'm' | 'i' | 'd' | 'l'`
- `layer_edited`
- `mousept`
- `box`
- `plan_precision`
- `recompute_plan_transform`

Functions:

- `LevelInstance.initPlan()`
- `LevelInstance.getSpline(t)`
- `LevelInstance.simulate()`
- `computePlanTransform()`
- `drawPlanningScreen()`
- `handlePlanning(...)`

Web adaptation:

- Replace HyperRogue dialog/keyhandler with DOM/canvas controls.
- Preserve plan edit modes and behavior.
- Panning/zooming must preserve coordinate math.
- Layer editing must work for sublevel maps.
- Level-line texture mode must be available for planning.

Simulation details:

- If `history.empty`, push `start`.
- Stop if `at.t >= plan.length - 1.001`.
- On surface after airborne transition, snap next plan point to actual landing point.
- When on surface, choose `goal_t` via ternary search against spline target.
- Set heading to target direction.
- Tick one simulation step, set `t = goal_t`, push history.
- If airborne, tick until landing/crash/fall condition.

### Replays And Ghosts

Port upstream data:

```ts
interface ManualReplay {
  name: string;
  cs: ColorScheme;
  headings: Array<[repeatCount: number, headingInt: number]>;
}

interface PlanReplay {
  name: string;
  cs: ColorScheme;
  plan: PlanPoint[];
}

interface Ghost {
  cs: ColorScheme;
  history: Timestamp[];
}
```

Manual replay:

- Save only if run timer >= 5 seconds.
- For each history frame, store `heading_to_int(heading_angle)` if on surface, else 0.
- RLE compress into pairs.
- Replay by starting from `start`, applying heading integer while on surface, pushing each state before tick, stopping on failed tick.

Plan replay:

- Save current plan points.
- Load by replacing `level.plan`.
- Ghost by simulating plan into history.

Ghost rendering:

- Use `ghost_repeat`.
- For current timer, modulo repeat period.
- Binary search ghost history by timer.
- Draw ghost unicycle if it is not at current player's exact position.

### Save System

Implement Nilrider save schema, even if stored in browser localStorage/IndexedDB.

Must store:

- version: upstream current `"2.0"` equivalent
- records:
  - level name
  - mode index: 0 manual, 1 planning
  - goal index
  - score/time
- colors:
  - wheel1
  - wheel2
  - seat
  - seatpost
- manual replays
- plan replays
- user-created level file references/content

Browser-specific suggestion:

- Store JSON equivalent internally.
- Add import/export of upstream-like text save if useful.
- Keep conversion functions to/from upstream text format for parity/debugging.

When a goal succeeds:

- `score = timer`
- if `nrlJumping`, `score = -where[0]`
- if `planning_mode || !loaded_or_planned`, update records if better or empty
- save immediately

### Custom `.nrl` Loader

Port `load_level(fname, init)` for browser file import.

Commands:

- `NAME`
- `DESC`
- `BOUNDS`
- `START`
- `MAP`
- `PIXEL`
- `BLOCK`
- `FUNCTION`
- `LAYER`

Validation:

- start position in bounds
- maps non-empty
- rows rectangular
- bounds valid
- no collision with official level names unless replacing user-created level

Functions:

- known names:
  - `zero`
  - `heisenberg`
  - `well`
  - `longtrack`
- expression parser for arbitrary functions using `x`, `y`

Do not use unsafe JavaScript `eval` for uploaded expressions. Implement or import a restricted expression parser.

### Rendering

Split rendering into components but match upstream outputs.

Terrain:

- `init_textures` modes:
  - normal
  - stepped
  - levels/level lines
- exact `texture_density = 64`
- exact `steps_per_block = 16`
- exact `pixel_per_block = 16`
- random texture noise: upstream XORs random low bits for non-level textures. Decide deterministic seeded noise for reproducibility, or omit only if visual parity is not required. Document.

Mesh:

- normal floor: `prec = 16 >> reduce_quality`
- planning floor: z/h behavior as upstream
- stepped floor: `prec *= 4`, cdiv logic, below-surface delta logic
- real bounds must be updated during shape generation
- skip `!` tiles only

Field:

- generate geometry for `f` tiles as upstream.

Castle:

- generate castle mesh for `r` tiles using `safe_alt`
- create/use castle texture

Statues:

- `o` tiles: ball statue above surface with `safe_alt + 1`
- `x` tiles: geostatue at surface
- port `statues.cpp` or create visually equivalent but coordinate-correct objects

Triangles:

- generate `triangledata` during level init
- draw uncollected triangles at `t.where`
- animate vertical offset and spin based on `nilrider_tempo` and `nilrider_shift`
- use seven gradient colors

Player:

- Current mesh unicycle is acceptable only as temporary.
- For 1:1, port `draw_unilcycle` curve geometry:
  - points = `60 / (1 + reduce_quality)`
  - `spoke_each = 5`
  - `Ta = cspin(0,1,-heading_angle)`
  - `Tb = cspin(0,2,-slope)`
  - base, wheel points, hub points, seat, seatpost
- Preserve default colors:
  - wheel1 `0xFFFF40FF`
  - wheel2 `0xFF4040FF`
  - seat `0x303030FF`
  - seatpost `0x303030FF`

Camera:

- Port `timestamp::centerview` exactly.
- Include road collision checks in camera pitch search:
  - room below threshold
  - current code omits upstream checks for nearby `r` tiles around the inverse view point
- Keep `min_gfx_slope` as the upstream global/current render control.
- Support projection modes:
  - geodesics
  - constant direction/simple perspective

HUD:

- Match instruments:
  - compass
  - clinometer
  - speed meter
  - triangle indicators
  - goal icons with failed/success state
  - timer
  - replay/reversal indicator
- Remove visible tutorial/legend overlay if strict parity is desired. Upstream help is in menus, not permanent HUD text.

### UI And Menus

Implement upstream menu set in browser UI:

- run screen:
  - pause button
  - replay/simulation button
  - menu button
  - planning mode buttons when planning
- main menu:
  - continue
  - restart
  - view replay
  - saved replays/saved plans
  - track/mode/goals
  - help
  - settings
  - quit/back as browser appropriate
- track/mode/goals:
  - level name
  - long description
  - per-goal records manual/planning
  - mode switch manual/planning
  - change track
- level picker:
  - stars needed lock
  - score shown per level
  - load `.nrl` file
  - stars collected
- settings:
  - keyboard sensitivity x/y
  - mouse sensitivity x/y if implemented
  - wheel radius
  - camera distance
  - min camera slope
  - stepped display
  - simulation speed
  - ghost repeat
  - colors
  - projection mode
  - key config if practical
- replays/plans:
  - list saved
  - load
  - load as ghost
  - rename
  - delete with confirmation
  - save current replay/plan
  - load all as ghosts
  - forget all ghosts

### Audio And Music

Optional for core gameplay parity, but upstream behavior:

- pickup sound when collected triangles changes
- crash sounds for `r`/`!`
- music state changes based on:
  - planning
  - paused
  - nonrunning
  - backing
  - normal
- music sync uses current timer and backing timer.

If not implementing audio initially, add no-op hooks and TODOs with exact upstream state names.

### Solver

Port after gameplay/planning is correct.

Purpose:

- Dijkstra-like path planner over discretized positions and energy layers.
- Useful for generating plans/debug.

Inputs:

- `solver_unit`
- `nospeed`
- `goal_id`

Output:

- fills `plan` with positions.

Keep solver isolated; do not let it block playable parity.

## Sequenced Work Packages

### Package 1: Math Parity

Owner: math/geometry subagent.

Tasks:

1. Determine upstream `model_used` in Nilrider runtime.
2. Fix model constants and remove contradictions.
3. Correct push matrices.
4. Correct CPU `inverse_exp`.
5. Correct GPU `inverseExpTSL`.
6. Replace/repair golden tests.
7. Convert script tests to Vitest suites.

Exit criteria:

- `npm run build` passes.
- `npx vitest run` passes.
- New golden tests match upstream-generated values.

### Package 2: Runtime Level And Timestamp

Owner: simulation subagent.

Tasks:

1. Add `LevelInstance`.
2. Add `Timestamp`.
3. Move `mappt`, `getXYF`, `mapchar`, `safeAlt` into runtime.
4. Port `init()`.
5. Port `timestamp::collect`.
6. Port full `tick`.
7. Port full recursive collision.
8. Replace `GameState` logic to use runtime objects.

Exit criteria:

- All built-in levels initialize.
- Multifloor has four sublevels after init.
- Triangle count and order match upstream for every level.
- One-tick and 1000-tick simulations match upstream fixtures.

### Package 3: Built-In Data Audit

Owner: data parity subagent.

Tasks:

1. Compare every level map/bounds/start/flags/goals to upstream.
2. Compare all surfaces.
3. Compare all colors/submaps.
4. Add table tests.

Exit criteria:

- Generated JSON snapshot of level definitions matches upstream-normalized snapshot.
- Surface fixture tests pass.

### Package 4: Rendering Parity

Owner: renderer subagent.

Tasks:

1. Refactor terrain renderer to consume `LevelInstance`.
2. Implement recursive sublevel drawing.
3. Implement normal/stepped/level-line textures.
4. Implement normal/planning/stepped mesh generation.
5. Implement field/castle/statue geometry.
6. Replace triangle renderer with upstream triangledata renderer.
7. Improve player renderer toward curve-equivalent geometry.
8. Fix camera road collision checks.

Exit criteria:

- Each level renders all terrain/sublevels/decor/triangles.
- Stepped display actually changes geometry/texture.
- Visual smoke screenshots show nonblank terrain and correct player/triangle placement.

### Package 5: Planning Mode

Owner: planning subagent.

Tasks:

1. Implement plan data and Hermite spline.
2. Implement `simulate`.
3. Implement planning screen render.
4. Implement plan edit modes.
5. Implement layer editing.
6. Implement view simulation toggle.

Exit criteria:

- A plan can be created, edited, simulated, saved, reloaded, and used as ghost.
- Plan simulation uses same `Timestamp.tick`.

### Package 6: Save/Replays/Ghosts

Owner: persistence subagent.

Tasks:

1. Implement save schema with upstream fields.
2. Implement manual replay RLE.
3. Implement plan replay persistence.
4. Implement color persistence.
5. Implement records and current score saving.
6. Implement ghost loading and repeated ghost playback.

Exit criteria:

- Manual replay round trip reproduces history.
- Plan replay round trip reproduces plan/history.
- Records update exactly on goal success.

### Package 7: UI/Menu/Settings

Owner: frontend subagent.

Tasks:

1. Replace simple level select with upstream-equivalent flow.
2. Add mode switching.
3. Add goals/records display.
4. Add settings.
5. Add replay/plan management UI.
6. Add help screens.
7. Add custom level import UI.

Exit criteria:

- All upstream menu actions have a browser equivalent.
- Keyboard defaults match upstream unless explicitly documented.

### Package 8: Custom Level Loader

Owner: file/parser subagent.

Tasks:

1. Implement parser.
2. Implement expression functions safely.
3. Support layers.
4. Integrate with save and level picker.

Exit criteria:

- `sample.nrl` imports and plays.
- Invalid files produce clear errors.

### Package 9: Solver

Owner: algorithm subagent.

Tasks:

1. Port solver with runtime level API.
2. Add UI/dev command to run it.
3. Add tests on known reachable goals.

Exit criteria:

- Solver creates valid plans for supported levels.

## Test Strategy

Required test categories:

1. Unit tests:
   - math operations
   - model conversions
   - surfaces
   - goals
   - map coordinate conversions
   - save/replay codecs

2. Simulation fixtures:
   - start state per level
   - start heading search result
   - first tick
   - 1 second with no input
   - controlled steering sequence
   - falling off track
   - trampoline landing
   - velocity converter landing
   - crash from below
   - multifloor landing/collection

3. Planning fixtures:
   - `getSpline` known points
   - simple plan simulation
   - plan edit mutation

4. Rendering smoke:
   - all levels load and render nonblank
   - player visible
   - triangles visible/uncollected
   - stepped toggle changes output
   - sublevels render

5. End-to-end:
   - select level
   - collect first triangle
   - complete simple goal
   - save record
   - reload app and see record
   - save replay
   - load replay as ghost

## Upstream Fixture Generation

If exact numeric values are needed, write a small upstream C++ harness or use existing HyperRogue code paths to print:

- model used
- `mappt` values
- triangle arrays after init
- start timestamp after init
- start heading
- `surface(h)` values
- `tick` outputs for controlled heading sequences
- replay histories

Store generated fixtures in `src/__fixtures__/nilrider-upstream/*.json`.

Do not hand-invent fixtures for nonlinear Nil geometry.

## Coding Rules For Subagents

- Read the upstream C++ around the function being ported before editing.
- Keep TypeScript names close to C++ where practical for traceability.
- Add comments only for non-obvious C++ quirks.
- Avoid broad refactors unrelated to the active package.
- Use structured tests for every ported behavior.
- Do not remove current functionality unless replacing it with upstream-equivalent behavior.
- Keep rendering adapters separate from simulation logic.
- If a browser adaptation changes behavior, document it in code and in this file.

## Definition Of Done

Full implementation is done only when:

1. All 14 built-in levels initialize and play.
2. Multifloor sublevels work.
3. Manual physics, crash, landing, collection, and goals match upstream fixtures.
4. Planning mode works.
5. Manual and plan replays work.
6. Ghosts work with repeat period.
7. Records/stars persist with upstream scoring semantics.
8. Custom `.nrl` level loading works.
9. Rendering supports smooth, stepped, and planning/level-line modes.
10. UI exposes upstream game flows/settings.
11. `npm run build` passes.
12. `npx vitest run` passes.
13. Browser smoke tests pass for desktop and mobile-sized viewports.

