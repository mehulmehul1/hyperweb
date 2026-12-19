# Hyperweb Demos — Full Port Plan

**Scope:** Port five HyperRogue 3D world-demos to hyperweb as playable "chambers" for the Dasein Lab narrative site (Phase 2).

**Source:** `C:\Users\mehul\OneDrive\Desktop\Studio\PROJECTS\hyperrogue-13.1l\hyperrogue-13.1l`

**Demos:** Recursive House · Notknot (Penrose staircase in Nil) · Hypcity (Dasein City) · Staircase · Highdim (4D House)

**Convention:** Same as `NILRIDER_FULL_PORT_IMPLEMENTATION_DOC.md` — line-by-line behavioral parity where the browser permits, C++ data model and numeric behavior preserved first, rendering adapted idiomatically for Three.js/WebGPU. Every ported function cites its C++ anchor (file:line) so parity is checkable.

---

## 0. Architecture Audit — what the engine already gives us

Verified against the current worktree (311 tests green, tsc clean):

| Existing asset | Location | Reusable for |
|---|---|---|
| Nil algebra: `rgpushxto0/gpushxto0`, RK4 `geodesic_step`, Christoffel, `inverse_exp` (CPU) | `src/math/operations.ts`, `src/math/nil-geometry.ts` | City, Penrose, any Nil demo |
| GPU `inverse_exp` vertex projection (TSL, 50 iters, Taylor w~0) | `src/renderer/geodesic-projection.ts` | City, Penrose (all Nil rendering) |
| Nil camera (`set_view`, `shift_view`, matrix write-through) | `src/renderer/CameraController.ts:78-115, 260-296` | All Nil demos; generalize |
| Geodesic fly motion (position+velocity through curved space) | `Player.tick` airborne branch (pattern) | City/Penrose fly-through |
| Stepped-tile mesh generation | `src/renderer/TerrainRenderer.ts` (stepped mode) | Penrose staircase floors |
| Input manager, HUD scaffolding, demo loop, WebGPU renderer init | `src/game/InputManager.ts`, `src/main.ts` | All demos |
| Walker (tile-collision heightfield walk + jump) | `src/game/FpsController.ts` | House/Highdim grid walks (simplified) |
| Save/records plumbing | `src/save/*` | Chamber best-times (optional) |

**What does NOT exist yet and must be built (the honest list):**

1. **Demo harness** — `main.ts` is Nilrider-specific; needs a base class with lifecycle (init/dispose/resize/loop), shared input, per-demo HUD slot.
2. **Camera generalization** — `CameraController.update()` takes `PlayerState` + `LevelData` (unicycle concepts). Extract a `NilCamera` primitive taking `(position, heading, pitch)` so non-Nilrider demos can drive it.
3. **Flat projection path** — House/Staircase/Highdim are Euclidean-coordinate demos; they need standard perspective + distance fog, and House needs *animated* fog/clip range (`sightranges` scaling).
4. **H³/S³ isometries** — Staircase needs `zpush`/`xspinpush0` in hyperbolic and spherical 3-space (currently only Nil is ported).
5. **Quotient maps** — Penrose scene is a periodic Nil manifold (nilperiod 8×8×8). Needs a finite cell graph with face gluing via modular arithmetic.
6. **Site shell** — chamber select, routes, narrative cards (Dasein design language), asset loading states.

---

## Phase 0 — Engine Extraction (3–4 days)

**Goal:** Nilrider keeps working untouched (311 tests stay green); five demos get a clean foundation.

### 0.1 `src/engine/` re-homing (no behavior change)

```
src/engine/
  math/
    hyperpoint.ts        ← move from src/math (re-export shim at old path)
    operations.ts        ← move
    nil-geometry.ts      ← move
    h3-geometry.ts       ← NEW (Phase C)
    quotient.ts          ← NEW (Phase E)
  render/
    geodesic-projection.ts  ← move from src/renderer
    flat-scene.ts           ← NEW: WebGPU scene w/ standard projection + fog uniforms
    nil-scene.ts            ← NEW: wraps renderer + geodesic shader application
  camera/
    nil-camera.ts           ← extracted from CameraController (see 0.2)
    zoom-camera.ts          ← NEW (Phase B)
  app/
    demo.ts                 ← NEW base class
    input.ts                ← move InputManager
    hud.ts                  ← slim HUD (timer/goals optional per demo)
  world/
    tile-mesh.ts            ← extracted stepped-tile builder from TerrainRenderer
```

Old `src/math`, `src/game`, `src/renderer` paths keep re-export shims so the Nilrider import graph and tests are untouched. Delete shims only at the end (Phase F cleanup).

### 0.2 `NilCamera` extraction

`CameraController.ts` currently mixes three concerns: (a) unicycle-specific slope/binsearch camera, (b) the generic `set_view` math, (c) Three.js matrix write-through. Extract:

```ts
// engine/camera/nil-camera.ts
export class NilCamera {
  constructor(camera: THREE.PerspectiveCamera)
  /** Core: place camera at Nil point `w`, looking along `forward`, with `up`. */
  setView(w: hyperpoint, forward: hyperpoint, up: hyperpoint): void
  /** Convenience: heading/pitch/eye-height driver (from updateFps, CameraController.ts:219-248) */
  lookFrom(w: hyperpoint, yaw: number, pitch: number, eyeHeight: number): void
  applyViewMatrix(V: transmatrix): void   // lifted as-is from CameraController.ts:298-315
}
```

`set_view`, `shift_view`, `normalize3/sub3/scale3` move with it. `CameraController` then delegates to `NilCamera` internally — its public behavior and tests are unchanged.

**Acceptance:** `npx tsc --noEmit` clean; `npx vitest run` 311/311; Nilrider runs in browser with pixel-identical camera (manual check: rotplane level, same view as before extraction).

### 0.3 `DemoApp` base class

```ts
// engine/app/demo.ts
export abstract class DemoApp {
  constructor(container: HTMLElement)
  protected renderer: THREE.WebGPURenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera
  input: InputManager
  abstract readonly id: string; readonly title: string; readonly narrative: string
  protected abstract init(): Promise<void>      // build scene
  protected abstract frame(dt: number): void    // simulate + draw
  protected onResize?(w: number, h: number): void
  protected onKey?(e: KeyboardEvent): void
  async start(): Promise<void>                  // renderer.init(), RAF loop
  dispose(): void                               // geometries, materials, RAF, listeners
}
```

Common loop rules carried over from `main.ts:188-247`: dt clamp 0.05, pause on menu, RAF self-scheduling, `matrixAutoUpdate=false` discipline for Nil cameras.

### 0.4 Site shell (runs parallel to Phase A, ~4–5 days)

- **Routing:** hash routes (`#/chambers/nilrider`, `#/chambers/dasein-city`, …) + lazy `import()` per demo for code splitting. Vite stays single-entry.
- **Chamber select:** reworks `src/ui/LevelSelect.ts` pattern into a grid of chambers with title + one-line narrative + "enter" affordance.
- **Narrative cards (Dasein design language):** overlay panel per chamber — the hand-correction/redline aesthetic from `planning/dasein-lab-ux-spec.md` (proof-red #ff0000 annotation layer, monospace callout badges, paper background #fbfaf8). Each demo ships: title, 2-sentence narrative, "what am I looking at" footnote, controls list, and an optional redline annotation layer over the canvas (toggleable — default ON per Proof-Mode-is-default principle).
- **index.html** becomes the shell; existing Nilrider entry refactored into the first chamber.

**Acceptance:** navigation Nilrider ⇄ select screen works on desktop + touch; lazy chunks verified in network panel.

---

## Phase A — Dasein City (Nil Hypcity) · 3–4 days

**C++ source:** `rogueviz/hypcity.cpp` (170 lines). The core is `citymodel::transform()` (lines 47–80).

**What we build:** The studio's own 3D assets standing in Nil geometry — the portfolio as a walkable city. (C++ uses Emile Johansson's "Night City P2"; we substitute Dasein Lab project models — licensing-clean and on-message. Fallback: any CC0 city OBJ.)

### Modules

```
src/demos/dasein-city/
  demo.ts        — DemoApp; scene setup; mode toggle (fly / walk)
  city-transform.ts — port of transform() Nil branch
  city.ts        — GLTF/OBJ load, instance into Nil scene, per-frame draw
  snow.ts        — optional: nil-compass-style marker objects (see 6.2)
```

### Function-level port anchors

| C++ (hypcity.cpp) | TS target | Notes |
|---|---|---|
| `transform()` lines 64–72, `if(nil \|\| sol)` branch | `city-transform.ts: toNil(h)` | Port the Nil branch only: `swap(h[1], h[2]); h *= 0.5/0.378; h *= nilv::nilwidth; h[3]=1`. With our `nilwidth = 1` default (nilrider convention), the multiplier collapses — keep as named constants `CITY_SCALE = 0.5/0.378`, `NILWIDTH = 1` for parity auditability. |
| `draw_city_at()` lines 88–99 | `city.ts: render(V)` | C++ guards `co[1]==0` because HyperRogue draws per-cell in a periodic map; we draw the model **once** at the origin cell like C++'s `city.render(V)` call. No periodic ghosting to handle. |
| model settings | `add_model_settings()` equivalents | Expose `modelScale`, `modelYaw` sliders in the redline panel. |

### Rendering

- Apply `makeNilVertexNode()` (geodesic-projection.ts) to all city materials — the whole point is that light bends on Nil geodesics.
- Fog: port `ray_exp_decay_poly` feel via per-material `fogNode` (exponential decay on view-space geodesic distance — we have geodesic distance as `w` from `inverseExpTSL` output; use `.z`).
- Camera: `NilCamera.lookFrom` + WASD **fly** on Nil geodesics: velocity vector transformed by `rgpushxto0(pos)`, stepped with `geodesic_step` × substeps (reuse the airborne-branch pattern from `Player.tick`, Player.ts:430-450 — same math, no gravity).

### Controls

| Input | Action |
|---|---|
| WASD + mouse (pointer lock) | fly along geodesics |
| Shift | fine control ×0.2 (nilrider convention) |
| V | toggle walk mode (walker clamps to plane z=0 via surface fn) |
| O | orbit cinematic mode |

### Acceptance

1. Straight lines in the city visibly shear (Nil signature): fly along +x, buildings ahead lean sideways.
2. Golden test: `toNil([1,2,3,1])` equals hand-computed `swap/scale` result (Vitest).
3. 60 fps desktop with a 100k-triangle model (InstancedMesh where repeated assets exist).
4. Parity notes: `DEMOS_NOTES/city.md` with screenshot vs C++ tweet refs (hypcity.cpp:6–14).

**Risks:** model normals under shear (recompute in shader — accept); WebGPU texture-compression limits on big glTF (cap texture size 2k).

---

## Phase B — Recursive House · 2–3 days

**C++ source:** `rogueviz/recursive-house.cpp` (110 lines, fully read). No engine dependencies beyond `queuecurve` + `set_view`.

**What we build:** The infinite house — one hand-placed cube-set rendered at 21 scales, with the zoom-cycle camera. The "Dasein Lab contains Dasein Lab" teaser.

### Modules

```
src/demos/recursive-house/
  demo.ts        — DemoApp; zoom animation; quality toggle
  house-def.ts   — the cube list, ported 1:1
  house-mesh.ts  — InstancedMesh construction
```

### Function-level port anchors

| C++ (recursive-house.cpp) | TS target | Notes |
|---|---|---|
| `draw_recursive_house_at` lines 11–68 | `house-def.ts: HOUSE_CUBES: Cube[]` | Literal port of every `cube(x,y,z,col,s)` call into a data table: floor 8×8 @z0 green `0x103010`; tower `0xC0C0C0` @z1,2; blue rooms `(5,1)` + `(2,6)` with half-size caps `s=0.5`; gold posts at 4 corners z1–5 `0xFFD500`; stepped roof `z = 6 + min(min(x,7−x), min(y,7−y))` `0x703030`. Center offset `(−3.5,−3.5,−3.5)` and `h *= exp(lv·log4)` move into the instance matrices. |
| scale loop `lv ∈ [−10,10]` | `house-mesh.ts` | 21 `InstancedMesh` groups (or one InstancedMesh with 21×N instances), scale `4^lv` via matrix. |
| anim hook lines 72–95 | `demo.ts: frame()` | Port exactly: `t = frac(ticks/period)`; `at=(1,0.5,0.3)·e^{−t·log4}`, `fwd=(0,0,0)·…` (zero — camera looks at origin direction), `up=(1,0.5,1)·…`; **world-scale factor** `S(t)=e^{−t·log4}` applied to the house root group; sight range `200·S(t)`; `cells_drawn_limit` equivalent = frustum-cull by instance scale. |

**Key implementation decision (documented deviation):** C++ scales the *camera path* and sight range, keeping geometry static per level-vertex. In Three.js it is simpler and numerically identical to keep the camera path and **scale the world group** down by `S(t)`, resetting to `S=1` each cycle (seamless because geometry is self-similar under 4×). Fog density must scale as `1/S(t)` — implement fog as a uniform, not scene.fog, so we can animate it.

Euclidean cubes → **no geodesic shader**; use `flat-scene.ts` with dynamic fog. Texture: reuse `floor_texture_vertices` concept — a simple procedural canvas texture (studio-paper tone) on walls.

### Controls

Auto-play by default (the zoom cycle, period ~60 s). Mouse drag = manual zoom in/out (scrubbing `t`), scroll = speed. `R` restart cycle.

### Acceptance

1. Seamless loop: frame at `t=0` and `t=1` pixel-identical (screenshot diff).
2. Cube table unit test: 8×8 floor count (64) + 4 posts (4×5) + roof heights formula spot-checks.
3. 60 fps trivially (one InstancedMesh batch).

---

## Phase C — Staircase · 5–7 days

**C++ source:** `rogueviz/staircase.cpp` (281 lines, fully read). Core: `spcoord` (lines 21–24), primitives `addRect/addTri` (28–57), `make_staircase` (135–187), menu (190–210).

**What we build:** The infinite spiral staircase whose *shape morphs with the curvature slider* — from its menu you drag one slider `scurvature` from −1 to +1 and the staircase morphs between:

| curvature | C++ geometry | TS approach |
|---|---|---|
| `= 0` | `gCubeTiling` (E³) | plain coordinates (flat projection) |
| `< 0` | `gSpace534` (H³) | hyperboloid-model isometries, CPU-evaluated → Poincaré ball → floats |
| `> 0` | `gCell120` (S³) | same in the 3-sphere (ship last; H³ first) |

**Key implementation decision:** C++ renders through the engine's native 3D pipeline. We evaluate `spcoord` **on the CPU in the intrinsic model** (hyperboloid/sphere), then project each vertex once to the Poincaré ball / gnomonic map and hand Three.js ordinary triangles. This is the "model view" of the staircase, matches what the C++ demo shows in its projection, and needs no curved shader. Parity is per-vertex checkable against C++ printed values.

### New math module `src/engine/math/h3-geometry.ts`

Port from `hyperpoint.cpp` / `geom3.cpp` (anchors to verify during implementation):

| Function | C++ anchor | Role |
|---|---|---|
| `h3_zpush(z)` | hyperpoint.cpp `zpush` | translation along z in hyperboloid model |
| `h3_xspinpush0(alpha, z)` | hyperpoint.cpp `xspinpush0` | rotate by α then push out to radius z |
| `s3_zpush` / `s3_xspinpush0` | same, spherical branch | for `scurvature > 0` |
| `h3_to_ball(h)`, `s3_to_gnomonic(h)` | models code | CPU projection for rendering |

Each gets golden tests against C++-printed values (add a temporary `println` harness in a scratch C++ build to dump `spcoord` samples — same discipline as the nil-geometry goldens).

### Modules

```
src/demos/staircase/
  demo.ts        — DemoApp; curvature slider; progress animation
  stair-mesh.ts  — port of make_staircase primitives
  stair-textures.ts — canvas texture atlas (port of make_texture pixel math)
```

### Function-level port anchors

| C++ (staircase.cpp) | TS target | Notes |
|---|---|---|
| `spcoord` lines 21–24 | `stair-mesh.ts: spcoord(h, r, progress, curvature)` | Exact: `aphi = (r+phi+floor(progress))·30°`; `zpush(curv·(y+r−frac(progress))/szoom) · xspinpush0(aphi, curv·z)`. `szoom=5` default. |
| 8 primitives per step, lines 158–186 | `stair-mesh.ts: buildStep()` | Step (tread), step connection, inner triangle, rect under triangle, barrier post, barrier rail, outer wall, lower wall — with their exact offsets/UVs (`hpxy` texture coords are literal). Loop `r ∈ [−maxr, maxr)`, `maxr=100` web preset (staircase.cpp:117–120 `ISWEB` branch — use web numbers, not desktop 1000). |
| H³ culling `abs(r·curv) > 7·12` skip; S³ `abs(curv·r/szoom) > π` | port literally | keeps hyperbolic steps from overlapping the horizon. |
| `make_texture` lines 75–100 | `stair-textures.ts` | 4 tile types: wood noise, red-orange step edge gradient (`0xFF400000 + y·63/fw`), dark rails, yellow warning stripe (`gradient(0, 0xFFD500, x·(fw−x), …)`), rope texture `sin(TAU·8·y/fw)`. Implement as CanvasTexture with identical pixel formulas. |
| curvature→geometry switch `make_staircase` lines 137–146 | `demo.ts: setCurvature()` | thresholds `±1e-6` as in C++; rebuild mesh on change (cheap: 100 steps × 8 prims). |
| `progress` walk | `demo.ts: frame()` | advance with W/arrow-down input: `progress += speed·dt`; camera rides `spcoord(0,0,1)·(progress)` path — i.e., the *camera never leaves the staircase axis*; world shears past. `vid.ipd = 0.15·curv` is stereo IPD — skip (no stereo). |

### Controls

| Input | Action |
|---|---|
| W / Down | descend (advance `progress`) |
| S / Up | ascend |
| C + drag / menu | curvature −1 … +1 (rebuild) |
| 1/2/3 | quality presets (prec 1/2/4 — web branch) |

### Acceptance

1. Golden vertex tests: 10 sampled `spcoord` values per curvature sign match C++ dump to 1e-9.
2. Morph continuity: at `curvature → 0⁻` and `0⁺` the meshes are visually identical (screenshot overlay).
3. Infinite descent is seamless (frac/floor identity — frame at `progress=n` and `n+1` identical).
4. 60 fps desktop; mesh ≤ 250k triangles at prec=4, maxr=100.

**Risks:** H³ isometry correctness — mitigated by goldens; S³ case (gCell120 closure) is the fiddliest — ship it last, mark the demo "H³ + E³" if it slips; that's still the full narrative.

---

## Phase D — Highdim: the 4D House · 8–10 days

**C++ source:** `rogueviz/highdim-demo.cpp` (668 lines, fully read) + `crystal.cpp` (geometry support).

**What we build:** The playable 4D intuition course, trimmed to the strongest chambers:

1. **House 3D → House 4D** (the core playable: leave a 5×5 room through the 4th dimension)
2. **4D Orthoplex** (find the center)
3. **Wolf-chase roguelike** (2-minute experience: you cannot escape an adjacent enemy in 4D)
4. **Structures gallery** (cage / tunnel / hyperplanes / diagonals — navigation toys)
5. *Deferred:* magic cube (separate `magiccube.cpp` system), sokoban gravity mockup, color picker.

### The math (small!)

Crystal = Zⁿ cells. Walking = integer coordinate moves. The 3D visualization of Z⁴ (`gCrystal344`) maps 4-cells to rhombic-dodecahedron honeycomb positions with **period-4 wrap** (`crystal_period = 4`, highdim-demo.cpp:417 — the 4th coordinate shows as a 2×2×2 repeating "tint pattern" in 3D).

### Modules

```
src/demos/highdim-house/
  demo.ts        — DemoApp; slide/chamber flow; grid-walk input
  crystal.ts     — Zⁿ coords, adjacency, 3D placement of cells (rhombic dodecahedra)
  colorings.ts   — mycanvas() port: pure functions coord → color
  wolf.ts        — roguelike chase logic (adjacency rule only — no pathfinding needed)
```

### Function-level port anchors

| C++ (highdim-demo.cpp) | TS target | Notes |
|---|---|---|
| `mycanvas` cases 10 (house) lines 376–391 | `colorings.ts: houseColor(d, dim)` | Literal: `d[0]--`; count `is1` (|d|=1), `is2` (|d|=2), `ismore`; `d[dim−1] → 0x101010 outside`; `ismore → 0x101010`; `is2 → 0x1800000 (dark red)`; `is1 → 0xFFFF00 (yellow)`; else white. |
| case 11 (orthoplex) lines 392–400 | `colorings.ts: orthoplexColor(d)` | `s = Σ|dᵢ−cᵢ|` with center `(4,3,2,3)`; `s==0` white, `s==12` red faces, `s<12` maroon, else dark. |
| `house(sides, shape)` lines 419–434 | `demo.ts` chamber setup | `set_crystal(6)` → dim 3; `(8)` → dim 4; `-1` → `gCrystal344` 3D-visualization mode. |
| case 8/9 (diagonals) lines 360–375 | `colorings.ts: diagonalColor` | sum-based tints. |
| roguelike slide lines 505–535 | `wolf.ts` | Port the *rule*, not the C++ monsters: enemy at neighbor cells of player in 4D; any player move keeps ≥1 enemy adjacent (this is automatic in Z⁴ adjacency — the demo's point). Player moves with grid steps; render fox/wolf as colored markers on their 3D-projected cells. |
| movement `sync` + crystal compass lines 302–322 | `demo.ts: move(d: 0..7)` | Arrow/numpad steps in ±4D directions; clicking a projected neighbor also moves (raycast). |

### Geometry placement

`crystal.ts` computes each Zⁿ cell's 3D rhombic-dodecahedron center. For `gCrystal344` the standard mapping: 3D position from the first 3 coords, the 4th coord contributes the period-4 phase that selects one of the 8 sub-lattice tints and offsets the projection — port `crystal::get_coord`/adjacency from `crystal.cpp` (anchors: `crystal.cpp` `get_coord`, `get_dim`, `set_crystal`, `crystal_period`). Cells render as one `InstancedMesh` of a rhombic-dodecahedron geometry (12 rhombic faces — build once) with per-instance color.

**Render mode:** flat projection + fog; walls opaque, "outside" cells transparent (alpha via instance color alpha) so the house is visible as a solid from outside and a room from inside — matching the C++ canvas behavior (`ccolor::which = &ccolor::plain` + landparam alpha bit `0x1000000` in cases 0/2 → transparent).

### Controls

| Input | Action |
|---|---|
| Arrows / numpad 1–9 | step in projected 3D directions |
| Q/E, Z/C | step in the hidden 4th dimension (±) |
| 5 | toggle coordinate readout (port of `VC` flag) |
| End/Home | next/previous structure |

### Acceptance

1. The canonical trick works: inside the 5×5 yellow room, stepping through the 4th dimension lands you *outside* the closed room (test: simulate the walk, assert final coord & coloring).
2. Wolf rule test: from any cell, every legal player move leaves an enemy adjacent (exhaustive over a 4D neighborhood).
3. All colorings are pure functions with Vitest tables from the C++ case list.
4. 60 fps: one InstancedMesh, few thousand cells in smart-range (`vid.smart_range_detail=1, use_smart_range=2` → port as radius-based culling around the player, radius 6 in projected 3D).

---

## Phase E — Notknot: Penrose Staircase in Nil · 10–15 days (flagship)

**C++ source:** `rogueviz/notknot.cpp` (1,626 lines). **We port the Nil scene only** (`launch_nil`, lines 1199–1214; `create_nil_knot`, lines 232–262; Nil special-case loop unification, lines 645–658) — **not** the general path-enumeration machinery, because for the periodic Nil base the quotient is a *finite abelian cover* and needs no union-find over paths (see §E.2).

**What we build:** The walkable impossible staircase. A Nil-world strip of floor tiles that ascends four "floors" yet closes into a loop — Penrose stairs, real because Nil twists. Ported constants from `launch_nil()`: `nilwidth = 0.25`, `nilperiod = (8,8,8)`, `loop = 6`, `secondary_percentage = 0`, `show_selfhiding = false`.

### E.1 Why the shortcut is mathematically sound (write this into the parity notes)

The general notknot algorithm enumerates paths and merges homotopies. With `base = gNil` and `nilperiod (8,8,8)`, the base space is *already* the periodic quotient Nil/(8ℤ×8ℤ×8ℤ). C++ then only adds, per cell (unify_loops, lines 645–658):
1. the staircase loop `{0,0,2,2,2,3,3,5,5,5}` (the 10-step walk that must bring you back one level), and
2. period identifications `{dir × nilperiod[dir]}` for the entry cell (`zebraval & 16`).

The resulting space is the quotient of the *free region* by the group generated by those loops — a finite graph we can build **directly**: cells = free (x,y,z) ∈ ℤ³ restricted to the marked region, glued by (a) Nil lattice adjacency mod period, (b) the staircase loop translation. The wall set comes from `create_nil_knot` verbatim. No generic path enumeration required. (The Euclidean/S³/Solv scenes *do* need the general machinery — out of scope, revisit in Phase F+.)

### E.2 Modules

```
src/engine/math/quotient.ts     — periodic-cell graph: cells, adjacency, face-gluing, BFS iteration
src/demos/penrose-nil/
  penrose-map.ts                — port of create_nil_knot + loop records → QuotientMap
  penrose-world.ts              — QuotientMap → tile meshes (stepped floors + walls), Nil-scene rendering
  penrose-walk.ts               — walker on stepped floors (tile-snapped, see below)
  demo.ts                       — DemoApp; fly mode (default, parity with C++ -noplayer) + walk mode
```

### E.3 Function-level port anchors

| C++ (notknot.cpp) | TS target | Notes |
|---|---|---|
| `create_nil_knot` lines 232–262 | `penrose-map.ts: buildPenrose()` | Verbatim: all cells `zebraval=0`; `hept(x,y,z)` = `zgmod` per nilperiod then `mvec`; entry flag `|=16` at (−3,−3,−4); staircase strip `|=1`: start `h0=(−2,−2,0)`, for `d ∈ {4,3,1,0}`: 4× {mark, `cmove(d)`, mark, `cmove(5)`}; assert loop closure (`h==h0`) — **keep this assertion, it is our parity tripwire**; extra `|=1` at (0,0,2),(1,0,2),(−1,0,2); secondary region `|=32`: all (x,y,z) z∈0..8, |x|,|y|≤3 except inner 3×3, not already marked. |
| `launch_nil` lines 1199–1214 | constants module | `nilwidth=0.25`, period (8,8,8), `loop=6`, `secondary=0`. `nilwidth` scales the *visual* Nil cell — our engine uses nilwidth=1 coordinates, so this becomes a world-group scale of 0.25 (document the equivalence). |
| Nil loop list lines 645–651 | `penrose-map.ts: LOOPS` | `{0,0,2,2,2,3,3,5,5,5}` + period loops `{dir}×period[dir]` at the entry cell. |
| wall coloring lines 1016–1030 | `penrose-world.ts` | Walls `waWaxWall` + `landparam` → colored box tiles; secondary region gets per-copy hue (the `|=32` union-find coloring) — since `secondary_percentage=0`, only primary wall color needed + optional copy-tint debug view. |
| `mvec`/`cmove` direction conventions | `quotient.ts` | Port the Nil lattice adjacency: 6 face directions of the cube-tiling-like Nil honeycomb with the (x,y)→z twist on the ±z moves — verify against `nonisotropic.cpp` mvec section (get_inverse_exp area, `mvec_to_point`, `mvec_uses_hex` = false for standard nilwidth). Golden-test: walking loop `{0,0,2,2,2,3,3,5,5,5}` from any free cell returns to the same cell with z **shifted by one floor** — that is the Penrose property, and it must hold in our port exactly as `collapse_loop` assumes. |

### E.4 Rendering

- Nil scene: `nil-scene.ts` wraps WebGPU renderer + `makeNilVertexNode` on every material.
- Floors: stepped tiles from `engine/world/tile-mesh.ts` (extracted TerrainRenderer stepped mode) driven by the QuotientMap cell z; walls: thin boxes on wall-face adjacency.
- Camera: **fly-through default** (C++ runs `-noplayer` with smoothcam): WASD geodesic fly as in Phase A. Walk mode: `penrose-walk.ts` — position in Nil coords, floor height = max step z under (x,y) tile; WASD walks with tile collision on walls (tile check like FpsController.tileAt), no jump. Heading free-look with pointer lock. This is *our* walker idiom, documented as a deviation (C++ has no player in this scene) — the payoff ("I climbed a Penrose staircase") requires it.

### E.5 The demo beat (narrative script for the site)

1. Spawn at entry cell — the strip runs ahead, visibly ascending.
2. Walk the strip — four floors pass overhead/underfoot.
3. After exactly 10 steps (the loop), you are back at the start — **one floor up**.
4. Redline annotation layer highlights the loop vector: "in Nil, this vertical loop is a straight line."

### Acceptance

1. `buildPenrose()` reproduces C++ stats: port the constructor's counters (lines 966–977 print `lives/walls/merged/total`) as a Vitest expectation against C++-logged values for `loop=6, nil (8,8,8)`.
2. Staircase-loop property test (E.3 table) passes for 1000 random free cells.
3. Walk: 10 steps of the strip → same (x,y), z+1 (mod nilperiod) — automated sim test.
4. Visual: screenshot parity vs the notknot video (nilrider-grade; manual).
5. Perf: ≤ 5k cells drawn in smart range; 60 fps desktop.

**Risks:** direction-convention mismatch (Nil `cmove` indices) — mitigated by the closure-assertion tripwire + loop property test; scope temptation to port the full notknot machinery — explicitly deferred.

---

## Phase F — Integration, polish, hardening (5 days, overlaps)

1. **Chamber pages complete:** all five + Nilrider selectable; narrative cards authored (Dasein voice); redline layer on each.
2. **Mobile/touch:** fly modes get touch-drag look + virtual stick (reuse LevelSelect touch patterns); Highdim grid taps; Staircase slider; House autoplay — the two flagship walks (Penrose, City) are desktop-first, gracefully degrade to orbit-auto tours on mobile.
3. **Perf budget:** per-chamber TTI < 3 s on mid laptop; ≤ 300 MB GPU mem; code-split chunks per demo.
4. **WebGL2 fallback:** if WebGPU unavailable (Safari pre-TBGPU), `flat-scene` demos run as-is on WebGL2 (plain ShaderMaterial fog); Nil demos (City, Penrose) show a graceful notice + static orbit render using CPU-projected Poincaré fallback path (documented limitation, matches how nilrider currently requires WebGPU).
5. **Cleanup:** remove `src/math|game|renderer` shims; move nilrider under `src/demos/nilrider/`; final test sweep.
6. **Docs:** `DEMOS_NOTES/<demo>.md` parity notes per demo (deviations table, C++ anchors, controls), plus `DEMOS_PORT_PLAN.md` status checkboxes updated.

---

## Timeline (one developer + agent pairing, target: daseinlab Phase 2 mid-Oct)

```
Week 1      Phase 0 (engine extraction)  +  Phase A start (city transforms)
Week 2      Phase A done → Phase B (house) done → Phase C start
Week 3      Phase C (staircase) done
Week 4–5    Phase D (highdim house)
Week 5–7    Phase E (penrose nil)  ← flagship, largest buffer
Week 7      Phase F integration/polish; site launch candidate
```

Dependency notes: B and A are independent — can interleave with site shell. C depends only on 0.2. D is independent of A–C. E depends on 0.1/0.2 and `quotient.ts` (can start E.1–E.3 map+tests during Week 4 in parallel with D rendering).

## Risk register

| Risk | Likelihood | Mitigation |
|---|---|---|
| Nil direction conventions wrong in quotient map | med | closure assertion ported verbatim; loop property test; goldens vs C++ prints |
| H³ isometry goldens fail (staircase) | med | isolate `h3-geometry.ts`; fall back to Euclidean-only staircase for launch, H³ behind a flag |
| WebGPU-only limits Nil demos | low-med | WebGL2 fallback for flat demos; documented notice for Nil demos |
| City model licensing/perf | low | use studio-owned models; 2k texture cap; instancing |
| Scope creep toward full notknot machinery | high | this doc: Nil scene only; Phase F+ backlog |
| Nilrider regression during extraction | med | shim re-exports; 311 tests as gate at every phase boundary |

## IMPLEMENTATION STATUS — updated live

Tracked as phases land. Nilrider is untouched: 311 → 332 tests green at every step.

- [x] **Phase 0 — engine extraction (partial)**: `src/engine/math/h3-geometry.ts` (zpush / xspinpush0 / spcoord / Poincaré ball / S3 gnomonic — ports of hyperpoint.cpp:802, embeddings.cpp:1166, staircase.cpp:21-24) + golden tests (`src/engine/math/__tests__/h3-geometry.test.ts`). `src/engine/app/demo.ts` (DemoApp base: renderer/scene/camera/input/resize/dispose/lifecycle).
- [x] **Phase 0 — site shell (first cut)**: `index-demos.html` + `src/shell-demos.ts` (chamber select screen + per-chamber lazy launch + HUD + Esc-to-leave). `src/demos/registry.ts` fully lazy (one chunk per demo confirmed via `vite build`). Vite multi-page entries.
- [x] **Phase B — Recursive House**: `src/demos/recursive-house/house-def.ts` (1:1 cube table, 158 cubes), `demo.ts` (21-level InstancedMesh, zoom-cycle camera, scaling fog), tests.
- [ ] **Phase A — Dasein City (Nil)**: not yet started.
- [ ] **Phase C — Staircase demo** (geometry done, needs `src/demos/staircase/` mesh/texture/demo).
- [ ] **Phase D — 4D House**: not started.
- [ ] **Phase E — Penrose staircase in Nil**: not started.
- [ ] **Phase F — integration/polish**: chamber pages for all, mobile, WebGL2 fallback, shim cleanup.

**Run:** `npx vite` (root = nilrider, index.html), `npm run dev` then open `/index-demos.html` for the chambers. `npm test` / `npx vitest run` = 332 tests. `npx tsc --noEmit` clean. `npx vite build` = both entries, code-split.

## Definition of done (per demo)

- [ ] Parity notes doc with C++ anchors + deviations table
- [ ] Golden/unit tests ported math (Vitest, matching `nil-geometry.test.ts` discipline)
- [ ] Simulation-level tests for gameplay claims (loops, adjacency rules)
- [ ] 60 fps desktop / usable mobile path
- [ ] Chamber page: narrative card + controls + redline layer
- [ ] Manual visual check vs C++ reference media
- [ ] `npx tsc --noEmit` + `npx vitest run` green (full suite, Nilrider included)
