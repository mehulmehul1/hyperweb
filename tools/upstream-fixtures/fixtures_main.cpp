// Upstream fixture oracle for Nil Rider.
//
// Compiled against a build-local mirror of the read-only HyperRogue 13.1l tree
// (see prepare-source.ps1) and emits the golden JSON fixtures consumed by
// src/__tests__/upstream-parity/. Section selection is driven by argv, e.g.
//
//   fixtures.exe math <out-dir>
//
// Every number is written with %.17g through fx::num(), which rejects NaN/Inf
// and normalizes -0: a non-finite value here is always a bug, never a fixture.

#ifdef FIXTURE_SPLIT
// Split build: the upstream core is a separate object (core.cpp -> hyper_core.o).
// hyper.h already brings in nilrider.h through autohdr.h (which has no include
// guard), so it must not be included a second time.
#include "hyper.h"
#include "upstream-internals.hpp"
#else
// Unity build: everything in one translation unit.
#define NOMAIN 1
#include "hyper.cpp"
#include "rogueviz/nilrider/nilrider.cpp"
#endif

#include "json.hpp"

#include <cstdio>
#include <filesystem>
#include <string>

using namespace hr;

// ─── Small helpers ───────────────────────────────────────────────────────────

static fx::Value* jhp(const hyperpoint& H) {
  fx::Value* a = fx::arr();
  for (int i = 0; i < 4; i++) a->push(fx::Value::of(double(H[i])));
  return a;
}

static fx::Value* jmat(const transmatrix& T) {
  fx::Value* a = fx::arr();
  for (int i = 0; i < 4; i++) {
    fx::Value* row = fx::arr();
    for (int j = 0; j < 4; j++) row->push(fx::Value::of(double(T[i][j])));
    a->push(row);
  }
  return a;
}

/** A named entry in a list of {input, output} records. */
struct Rec {
  string name;
  fx::Value* in;
  fx::Value* out;
};

static fx::Value* recs(const vector<Rec>& rs) {
  fx::Value* a = fx::arr();
  for (auto& r: rs) {
    fx::Value* o = fx::obj();
    o->set("name", fx::Value::of(r.name));
    o->set("in", r.in);
    o->set("out", r.out);
    a->push(o);
  }
  return a;
}

static fx::Value* vec3(ld x, ld y, ld z) {
  fx::Value* a = fx::arr();
  a->push(fx::Value::of(double(x)));
  a->push(fx::Value::of(double(y)));
  a->push(fx::Value::of(double(z)));
  return a;
}

static hyperpoint hp(ld x, ld y, ld z, ld w = 1) { return hyperpoint(x, y, z, w); }

// ─── Section: math ──────────────────────────────────────────────────────────

static fx::Value* section_math() {
  fx::Value* root = fx::obj();

  // meta: what the numbers were produced with
  fx::Value* meta = fx::obj();
  meta->set("source", fx::Value::of("HyperRogue 13.1l rogueviz/nilrider + nonisotropic.cpp"));
  meta->set("sizeof_ld", fx::Value::of(int(sizeof(ld))));
  meta->set("ld_is_double", fx::Value::of(bool(sizeof(ld) == sizeof(double))));
  meta->set("model_used", fx::Value::of(double(nilv::model_used)));
  meta->set("nmSym", fx::Value::of(double(nilv::nmSym)));
  meta->set("nmHeis", fx::Value::of(double(nilv::nmHeis)));
  meta->set("pNORMAL", fx::Value::of(int(pNORMAL)));
  meta->set("pfLOW_BS_ITER", fx::Value::of(int(pfLOW_BS_ITER)));
  meta->set("TAU", fx::Value::of(double(TAU)));
  meta->set("M_PI", fx::Value::of(double(M_PI)));
  root->set("meta", meta);

  // point constructors: w components matter
  {
    fx::Value* o = fx::obj();
    o->set("point3", jhp(point3(1, 2, 3)));
    o->set("point30", jhp(point30(1, 2, 3)));
    o->set("point31", jhp(point31(1, 2, 3)));
    root->set("points", o);
  }

  // model conversions
  {
    vector<Rec> out;
    const ld pts[3][3] = {{1.5, -2.25, 0.75}, {-3, 4, 5}, {0, 0, 1}};
    const ld models[3] = {nilv::nmSym, nilv::nmHeis, 2};
    for (auto& p: pts) {
      hyperpoint H = hp(p[0], p[1], p[2]);
      for (ld from: models) for (ld to: models) {
        char name[128];
        snprintf(name, sizeof name, "convert(%g,%g,%g; %g->%g)", (double)p[0], (double)p[1], (double)p[2], (double)from, (double)to);
        fx::Value* in = fx::obj();
        in->set("H", jhp(H));
        in->set("from", fx::Value::of(double(from)));
        in->set("to", fx::Value::of(double(to)));
        fx::Value* o = fx::obj();
        o->set("convert", jhp(nilv::convert(H, from, to)));
        o->set("convert_bonus", fx::Value::of(double(nilv::convert_bonus(H, from, to))));
        hyperpoint R = H;
        nilv::convert_ref(R, from, to);
        o->set("convert_ref", jhp(R));
        // tangent conversion at the same point
        hyperpoint v = hp(0.5, -1.25, 2.0, 0);
        hyperpoint vt = v;
        nilv::convert_tangent_ref(H, vt, from, to);
        o->set("tangent_in", jhp(v));
        o->set("convert_tangent_ref", jhp(vt));
        out.push_back({name, in, o});
      }
    }
    root->set("conversions", recs(out));
  }

  // group push matrices
  {
    vector<Rec> out;
    const ld pts[6][3] = {{0, 0, 0}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}, {1.5, -0.75, 2.25}, {-3, 4, -1}};
    for (auto& p: pts) {
      hyperpoint H = hp(p[0], p[1], p[2]);
      char name[128];
      snprintf(name, sizeof name, "push(%g,%g,%g)", (double)p[0], (double)p[1], (double)p[2]);
      fx::Value* o = fx::obj();
      o->set("rgpushxto0", jmat(rgpushxto0(H)));
      o->set("gpushxto0", jmat(gpushxto0(H)));
      o->set("rg_inverse", jmat(iso_inverse(rgpushxto0(H))));
      o->set("gpush_mul_rgpush", jmat(gpushxto0(H) * rgpushxto0(H)));
      out.push_back({name, jhp(H), o});
    }
    root->set("pushes", recs(out));
  }

  // Christoffel symbols and one geodesic step
  {
    fx::Value* o = fx::obj();
    hyperpoint at = hp(0.75, -1.25, 0.5);
    hyperpoint vel = hp(0.3, 0.4, -0.2, 0);
    o->set("at", jhp(at));
    o->set("vel", jhp(vel));
    o->set("christoffel_self", jhp(nisot::christoffel(at, vel, vel)));
    hyperpoint tra = hp(-0.5, 0.25, 1.5, 0);
    o->set("tra", jhp(tra));
    o->set("christoffel", jhp(nisot::christoffel(at, vel, tra)));
    hyperpoint a1 = at, v1 = vel;
    nisot::geodesic_step(a1, v1);
    o->set("geodesic_step_at", jhp(a1));
    o->set("geodesic_step_vel", jhp(v1));
    root->set("geodesic", o);
  }

  // inverse_exp: branch-covering inputs
  {
    vector<Rec> out;
    const ld pts[14][3] = {
      {0, 0, 0},            // exactly at origin
      {1e-8, -1e-8, 0.5},    // tiny xy -> early return (hypot < 1e-6)
      {0, 0, 2},             // tiny xy, nonzero z
      {1, 0.5, 2},           // side > 0
      {1, 0.5, -2},          // side < 0
      {1, 0.5, 0},           // side == 0 -> return point3(h0,h1,0)
      {-1, 0.5, 1},          // |h0| > |h1|, h0 < 0
      {0.25, -3, 1},         // |h1| > |h0|
      {0, 2, 1.5},           // h0 == 0 -> alpha_total = 90deg
      {2, 0, -1.5},          // h0 != 0, h1 == 0
      {-1.5, -2.5, 0.25},
      {0.1, 0.2, 0.05},       // small side, small radii
      {5, 5, 12},            // large
      {-0.5, 0.125, -0.375},
    };
    for (auto& p: pts) {
      hyperpoint H = hp(p[0], p[1], p[2]);
      char name[128];
      snprintf(name, sizeof name, "inverse_exp(%g,%g,%g)", (double)p[0], (double)p[1], (double)p[2]);
      fx::Value* o = fx::obj();
      o->set("pNORMAL", jhp(nilv::get_inverse_exp(H, pNORMAL)));
      o->set("pfLOW_BS_ITER", jhp(nilv::get_inverse_exp(H, pfLOW_BS_ITER)));
      out.push_back({name, jhp(H), o});
    }
    root->set("inverse_exp", recs(out));
  }

  // formula_exp: tangent vectors covering its three branches
  {
    vector<Rec> out;
    const ld vs[8][3] = {
      {0, 0, 0},          // xy == 0 branch
      {0, 0, 1.5},        // xy == 0 branch, pure z
      {1, 2, 0},          // z == 0 branch
      {-1, 0.5, 0},       // z == 0 branch
      {1, 0.5, 2},        // general branch
      {0.25, -1.5, 0.75}, // general branch
      {-2, -2, -3},       // general branch, negative
      {0.001, 0.002, 0.5}, // general branch, tiny xy
    };
    for (auto& v: vs) {
      hyperpoint V = hp(v[0], v[1], v[2], 0);
      char name[128];
      snprintf(name, sizeof name, "formula_exp(%g,%g,%g)", (double)v[0], (double)v[1], (double)v[2]);
      fx::Value* o = fx::obj();
      o->set("out", jhp(nilv::formula_exp(V)));
      // round trip through inverse_exp where the branch allows it
      o->set("inverse_exp_of_out", jhp(nilv::get_inverse_exp(nilv::formula_exp(V), pNORMAL)));
      out.push_back({name, jhp(V), o});
    }
    root->set("formula_exp", recs(out));
  }

  // cyclefix: upstream wraps to +-M_PI around the target
  {
    vector<Rec> out;
    const ld cases[4][2] = {{4 * M_PI, 0}, {TAU - 0.1, 0}, {-0.5, 0}, {3.5, 0}};
    for (auto& c: cases) {
      ld a = c[0], b = c[1];
      char name[128];
      snprintf(name, sizeof name, "cyclefix(%g,%g)", (double)c[0], (double)c[1]);
      cyclefix(a, b);
      fx::Value* o = fx::obj();
      o->set("out", fx::Value::of(double(a)));
      out.push_back({name, vec3(c[0], c[1], 0), o});
    }
    root->set("cyclefix", recs(out));
  }

  // gradient(): the triangle pickup colors
  {
    fx::Value* a = fx::arr();
    for (int i = 0; i <= 6; i++) {
      color_t c = gradient(0xFFD500FF, 0xFF, 0, i, 8);
      fx::Value* o = fx::obj();
      o->set("i", fx::Value::of(i));
      o->set("v", fx::Value::of(int(c)));
      char hex[16];
      snprintf(hex, sizeof hex, "%08x", unsigned(c));
      o->set("hex", fx::Value::of(string(hex)));
      a->push(o);
    }
    root->set("gradient_0xFFD500FF_0xFF_i_8", a);
  }

  // cspin: rotation matrix entries used by heading/slope views
  {
    fx::Value* o = fx::obj();
    o->set("cspin_0_1", jmat(cspin(0, 1, 0.7)));
    o->set("cspin_0_2", jmat(cspin(0, 2, -1.1)));
    o->set("cspin_1_2", jmat(cspin(1, 2, 2.5)));
    root->set("cspin", o);
  }

  return root;
}

// ─── Section: levels and surfaces ───────────────────────────────────────────

/** Whether to run init_shapes() (slow: it builds every level's mesh). */
static bool g_init_shapes = true;

/** Optional level-name filter for the levels section (argv: --only <substring>). */
static string g_only = "";

/** Progress marker on stderr: stderr is unbuffered, so a crash still leaves a trail. */
static void stage(const char* s) {
  fprintf(stderr, "   %s\n", s);
  fflush(stderr);
}

/** Fields of `timestamp` that upstream has actually defined at a given point.
 * Dumping uninitialized members would make fixtures non-deterministic, so the
 * level-start dump is restricted to what level::init() sets explicitly. */
static fx::Value* jts_start(const nilrider::timestamp& ts) {
  fx::Value* o = fx::obj();
  o->set("where", jhp(ts.where));
  o->set("heading_angle", fx::Value::of(double(ts.heading_angle)));
  o->set("vel", fx::Value::of(double(ts.vel)));
  o->set("t", fx::Value::of(double(ts.t)));
  o->set("timer", fx::Value::of(double(ts.timer)));
  o->set("on_surface", fx::Value::of(ts.on_surface ? ts.on_surface->name : string("")));
  o->set("sstime", fx::Value::of(double(ts.sstime)));
  o->set("last_tramp", fx::Value::of(double(ts.last_tramp)));
  o->set("collected_triangles", fx::Value::of(int(ts.collected_triangles)));
  o->set("goals", fx::Value::of(int(ts.goals)));
  o->set("failed", fx::Value::of(int(ts.failed)));
  return o;
}

/** A fully defined timestamp, as produced by ticking the simulation. */
static fx::Value* jts_ticked(const nilrider::timestamp& ts) {
  fx::Value* o = jts_start(ts);
  o->set("circpos", fx::Value::of(double(ts.circpos)));
  o->set("slope", fx::Value::of(double(ts.slope)));
  o->set("chg_slope", fx::Value::of(double(ts.chg_slope)));
  o->set("gfx_slope", fx::Value::of(double(ts.gfx_slope)));
  o->set("flyvel", jhp(ts.flyvel));
  o->set("circvel", fx::Value::of(double(ts.circvel)));
  o->set("last_draw", fx::Value::of(double(ts.last_draw)));
  o->set("tramp_head", fx::Value::of(double(ts.tramp_head)));
  return o;
}

static fx::Value* jlevel(nilrider::level* l) {
  using namespace nilrider;
  stage("init()");
  l->init();
  stage("metadata");

  fx::Value* o = fx::obj();
  o->set("name", fx::Value::of(l->name));
  o->set("hotkey", fx::Value::of(string(1, l->hotkey)));
  o->set("flags", fx::Value::of(int(l->flags)));
  o->set("stars_needed", fx::Value::of(int(l->stars_needed)));
  o->set("minx", fx::Value::of(double(l->minx)));
  o->set("miny", fx::Value::of(double(l->miny)));
  o->set("maxx", fx::Value::of(double(l->maxx)));
  o->set("maxy", fx::Value::of(double(l->maxy)));
  o->set("startx", fx::Value::of(double(l->startx)));
  o->set("starty", fx::Value::of(double(l->starty)));
  o->set("scale", fx::Value::of(double(l->scale)));

  // real bounds come from init_shapes(); mirror draw_level's call
  if (g_init_shapes) {
    stage("init_shapes()");
    l->init_shapes();
    o->set("real_minx", fx::Value::of(double(l->real_minx)));
    o->set("real_miny", fx::Value::of(double(l->real_miny)));
    o->set("real_maxx", fx::Value::of(double(l->real_maxx)));
    o->set("real_maxy", fx::Value::of(double(l->real_maxy)));
  }
  else {
    o->set("real_bounds", fx::Value::of("skipped (--no-shapes)"));
  }

  o->set("rows", fx::Value::of(int(l->map_tiles.size())));
  o->set("cols", fx::Value::of(int(l->map_tiles.empty() ? 0 : l->map_tiles[0].size())));
  fx::Value* mt = fx::arr();
  for (auto& row: l->map_tiles) mt->push(fx::Value::of(row));
  o->set("map_tiles", mt);

  // statues
  fx::Value* st = fx::arr();
  for (auto& s: l->statues) {
    fx::Value* so = fx::obj();
    so->set("T", jmat(s.T));
    so->set("T_C0", jhp(s.T * C0));
    so->set("shape", fx::Value::of(string(s.shape == &shBall ? "shBall" : s.shape == &shGeostatue ? "shGeostatue" : "other")));
    so->set("color", fx::Value::of(int(s.color)));
    st->push(so);
  }
  o->set("statues", st);

  // triangles
  fx::Value* tr = fx::arr();
  for (auto& d: l->triangles) {
    fx::Value* to = fx::obj();
    to->set("x", fx::Value::of(d.x));
    to->set("y", fx::Value::of(d.y));
    to->set("which", fx::Value::of(d.which ? d.which->name : string("")));
    to->set("where", jhp(d.where));
    fx::Value* cols = fx::arr();
    for (int i = 0; i < 7; i++) cols->push(fx::Value::of(int(d.colors[i])));
    to->set("colors", cols);
    tr->push(to);
  }
  o->set("triangles", tr);
  stage("start");

  o->set("start", jts_start(l->start));

  // goals: metadata, star awarder samples and checker results on the start state
  stage("goals");
  fx::Value* gs = fx::arr();
  const ld samples[] = {0, 10, 30, 38, 45, 60, 75, 100, -8};
  for (size_t g = 0; g < l->goals.size(); g++) {
    auto& gd = l->goals[g];
    fx::Value* go = fx::obj();
    go->set("color", fx::Value::of(int(gd.color)));
    go->set("desc", fx::Value::of(gd.desc));
    go->set("achievement_name", fx::Value::of(gd.achievement_name));
    go->set("leaderboard_name", fx::Value::of(gd.leaderboard_name));
    fx::Value* sa = fx::arr();
    if (gd.sa) for (ld t: samples) {
      fx::Value* s = fx::obj();
      s->set("t", fx::Value::of(double(t)));
      s->set("sa", fx::Value::of(double(gd.sa(t))));
      sa->push(s);
    }
    go->set("sa", sa);
    if (gd.check) {
      timestamp probe = l->start;
      for (int rev = 0; rev <= 1; rev++) {
        checkerparam cp{&probe, l, rev};
        fx::Value* cr = fx::obj();
        cr->set("rev", fx::Value::of(rev));
        cr->set("result", fx::Value::of(int(gd.check(cp))));
        go->set(rev ? "check_rev1" : "check_rev0", cr);
      }
    }
    gs->push(go);
  }
  o->set("goals", gs);

  // sampled geometry: mappt grid, surface height, map helpers
  fx::Value* grid = fx::arr();
  int tY = int(l->map_tiles.size());
  int tX = int(l->map_tiles[0].size());
  for (int j = 0; j < 4; j++)
    for (int i = 0; i < 4; i++) {
      // +0.25 keeps every sample strictly inside a tile: exactly on a tile
      // boundary, an 80-bit vs 64-bit rounding difference decides floor()
      ld mx = (i + 0.5) * tX / 4 + 0.25;
      ld my = (j + 0.5) * tY / 4 + 0.25;

      hyperpoint h = l->mappt(mx, my, 1);
      xy_float xy = l->get_xy_f(h);
      fx::Value* p = fx::obj();
      p->set("mapx", fx::Value::of(double(mx)));
      p->set("mapy", fx::Value::of(double(my)));
      p->set("point", jhp(h));
      p->set("surface", fx::Value::of(double(l->surface(h))));
      p->set("get_xy_f", vec3(xy.first, xy.second, 0));
      p->set("get_xy_i", vec3(l->get_xy_i(h).first, l->get_xy_i(h).second, 0));
      p->set("mapchar", fx::Value::of(string(1, l->mapchar(h))));
      p->set("safe_alt", fx::Value::of(double(l->safe_alt(h))));
      grid->push(p);
    }
  o->set("grid", grid);

  // surface at origin and at the start position
  o->set("surface_at_origin", fx::Value::of(double(l->surface(hp(0, 0, 0)))));
  o->set("surface_at_start", fx::Value::of(double(l->surface(l->start.where))));

  // sublevels (Multi-floor)
  //
  // Proof that upstream ran init() on every sublevel (level.cpp:454-458): the
  // parent's init() calls s->init() and then MOVES the sublevel triangles into
  // its own list, so a sublevel reports initialized == true with an empty
  // triangle list. triangles_left is triangles.size() after that merge and is
  // expected to be 0.
  fx::Value* subs = fx::arr();
  for (auto s: l->sublevels) {
    fx::Value* so = fx::obj();
    so->set("name", fx::Value::of(s->name));
    so->set("initialized", fx::Value::of(bool(s->initialized)));
    so->set("scale", fx::Value::of(double(s->scale)));
    so->set("statues_count", fx::Value::of(int(s->statues.size())));
    so->set("goals_count", fx::Value::of(int(s->goals.size())));
    so->set("surface_at_origin", fx::Value::of(double(s->surface(hp(0, 0, 0)))));
    so->set("start", jts_start(s->start));
    so->set("triangles_left", fx::Value::of(int(s->triangles.size())));
    so->set("rows", fx::Value::of(int(s->map_tiles.size())));
    so->set("cols", fx::Value::of(int(s->map_tiles.empty() ? 0 : s->map_tiles[0].size())));
    fx::Value* sm = fx::arr();
    for (auto& row: s->map_tiles) sm->push(fx::Value::of(row));
    so->set("map_tiles", sm);
    subs->push(so);
  }
  o->set("sublevels", subs);
  return o;
}

static fx::Value* section_levels() {
  fx::Value* root = fx::obj();

  fx::Value* meta = fx::obj();
  meta->set("source", fx::Value::of("HyperRogue 13.1l rogueviz/nilrider/levels.cpp"));
  meta->set("levels", fx::Value::of(int(nilrider::all_levels.size())));
  meta->set("tps", fx::Value::of(double(nilrider::tps)));
  meta->set("gravity", fx::Value::of(double(nilrider::gravity)));
  meta->set("slope_eps", fx::Value::of(double(nilrider::slope_eps)));
  meta->set("whrad", fx::Value::of(double(nilrider::whrad)));
  meta->set("whdist", fx::Value::of(double(nilrider::whdist)));
  meta->set("min_gfx_slope", fx::Value::of(double(nilrider::min_gfx_slope)));
  root->set("meta", meta);

  // colors: bcols and submaps, so byte order is settled once and for all
  fx::Value* colors = fx::obj();
  for (auto& p: nilrider::bcols) {
    fx::Value* c = fx::obj();
    c->set("value", fx::Value::of(int(p.second)));
    char hex[16];
    snprintf(hex, sizeof hex, "%08x", unsigned(p.second));
    c->set("hex", fx::Value::of(string(hex)));
    colors->set(string(1, p.first), c);
  }
  fx::Value* subs = fx::obj();
  for (auto& p: nilrider::submaps) {
    fx::Value* rows = fx::arr();
    for (auto& row: p.second) rows->push(fx::Value::of(row));
    subs->set(string(1, p.first), rows);
  }
  fx::Value* all = fx::obj();
  all->set("bcols", colors);
  all->set("submaps", subs);
  root->set("colors", all);

  fx::Value* arr = fx::arr();
  for (auto l: nilrider::all_levels) {
    if (!g_only.empty() && l->name.find(g_only) == string::npos) continue;
    fprintf(stderr, "== level %s\n", l->name.c_str());
    fflush(stderr);
    arr->push(jlevel(l));
  }
  root->set("levels", arr);

  return root;
}

// ─── Section: simulation ───────────────────────────────────────────────────

#include <fstream>
#include <functional>
#include <sstream>

/** A deterministic, fully initialized timestamp at a level's start. */
static nilrider::timestamp fresh_start(nilrider::level* l) {
  nilrider::timestamp t;
  t.where = l->start.where;
  t.heading_angle = l->start.heading_angle;
  t.vel = 0;
  t.circpos = 0;
  t.slope = 0;
  t.chg_slope = 0;
  t.gfx_slope = 0;
  t.t = 0;
  t.timer = 0;
  t.on_surface = l->start.on_surface;
  t.sstime = l->start.sstime;
  t.flyvel = point30(0, 0, 0);
  t.circvel = 0;
  t.last_draw = 0;
  t.last_tramp = l->start.last_tramp;
  t.tramp_head = 0;
  t.collected_triangles = 0;
  t.goals = 0;
  t.failed = 0;
  return t;
}

/** Tick `ticks` times, snapshotting every `every` ticks, recording surface
 * transitions and the final state. `steer` may mutate the timestamp before each
 * tick (used to script heading changes, since key handling lives in nilrider.cpp).
 * `loaded_or_planned` is forced true so collect() never calls save(). */
static fx::Value* trace(nilrider::level* l, nilrider::timestamp t, int ticks, int every, int snap_ticks,
                        std::function<void(nilrider::timestamp&, int)> steer = nullptr,
                        bool center_view = false, string steer_label = "") {
  fx::Value* o = fx::obj();
  fx::Value* snaps = fx::arr();
  fx::Value* events = fx::arr();
  o->set("steer", fx::Value::of(steer_label));
  o->set("level", fx::Value::of(l->name));
  o->set("initial", jts_ticked(t));
  string last_surface = t.on_surface ? t.on_surface->name : "";
  int alive_until = ticks;
  bool alive = true;

  for (int i = 1; i <= ticks; i++) {
    if (steer) steer(t, i);
    bool ok;
    {
      dynamicval<bool> lop(nilrider::loaded_or_planned, true);
      ok = t.tick(l, 1. / nilrider::tps);
    }
    string surf = t.on_surface ? t.on_surface->name : "";
    if (surf != last_surface) {
      fx::Value* e = fx::obj();
      e->set("tick", fx::Value::of(i));
      e->set("from", fx::Value::of(last_surface));
      e->set("to", fx::Value::of(surf));
      e->set("where", jhp(t.where));
      e->set("flyvel", jhp(t.flyvel));
      e->set("vel", fx::Value::of(double(t.vel)));
      events->push(e);
      last_surface = surf;
    }
    if (!ok) {
      alive = false;
      alive_until = i;
      fx::Value* e = fx::obj();
      e->set("tick", fx::Value::of(i));
      e->set("from", fx::Value::of(last_surface));
      e->set("to", fx::Value::of("STOP"));
      e->set("where", jhp(t.where));
      e->set("flyvel", jhp(t.flyvel));
      e->set("vel", fx::Value::of(double(t.vel)));
      events->push(e);
      break;
    }
    if (i <= snap_ticks || (every > 0 && i % every == 0)) {
      fx::Value* s = fx::obj();
      s->set("tick", fx::Value::of(i));
      s->set("state", jts_ticked(t));
      s->set("alt", fx::Value::of(double(t.where[2] - (t.on_surface ? t.on_surface->surface(t.where) : l->surface(t.where)))));
      snaps->push(s);
    }
  }

  o->set("ticks_requested", fx::Value::of(ticks));
  o->set("alive_until", fx::Value::of(alive_until));
  o->set("alive", fx::Value::of(alive));
  o->set("final", jts_ticked(t));
  o->set("snapshots", snaps);
  o->set("events", events);

  if (center_view) {
    View = Id;
    nilrider::gfx_slope = 0;
    nilrider::min_gfx_slope = 90._deg;
    t.centerview(l);
    fx::Value* cv = fx::obj();
    cv->set("View", jmat(View));
    cv->set("gfx_slope", fx::Value::of(double(nilrider::gfx_slope)));
    cv->set("min_gfx_slope", fx::Value::of(double(nilrider::min_gfx_slope)));
    o->set("centerview", cv);
  }
  return o;
}

/** Find the first main-level tile with character ch. */
static bool find_tile(char ch, nilrider::level*& outl, int& ox, int& oy) {
  for (auto l: nilrider::all_levels) {
    for (int y = 0; y < int(l->map_tiles.size()); y++)
      for (int x = 0; x < int(l->map_tiles[y].size()); x++)
        if (l->map_tiles[y][x] == ch) { outl = l; ox = x; oy = y; return true; }
  }
  return false;
}

static nilrider::level* find_level_by_name(const string& name) {
  for (auto l: nilrider::all_levels) if (l->name == name) return l;
  return nullptr;
}

/** Run timestamp::centerview on a copy of t and record what it produced. */
static fx::Value* centerview_case(nilrider::level* l, nilrider::timestamp t) {
  using namespace nilrider;
  // centerview reads and writes these globals; reset them between cases.
  View = Id;
  NLP = Id;
  gfx_slope = 0;
  min_gfx_slope = 90._deg;
  // centerview mutates the timestamp; the fixture must record the state it was
  // called with, not the state it produced.
  timestamp before = t;
  t.centerview(l);
  fx::Value* o = fx::obj();
  o->set("level", fx::Value::of(l->name));
  o->set("state", jts_ticked(before));
  o->set("View", jmat(View));
  o->set("NLP", jmat(NLP));
  // gfx_slope is a timestamp member; min_gfx_slope is the nilrider global.
  o->set("gfx_slope", fx::Value::of(double(t.gfx_slope)));
  o->set("min_gfx_slope", fx::Value::of(double(min_gfx_slope)));
  return o;
}

static fx::Value* section_simulation() {
  using namespace nilrider;
  fx::Value* root = fx::obj();

  fx::Value* meta = fx::obj();
  meta->set("tps", fx::Value::of(double(tps)));
  meta->set("time_left", fx::Value::of(double(1. / tps)));
  meta->set("note", fx::Value::of("timestamps are fully zero-initialized except the fields copied from level::start; loaded_or_planned is forced true so collect() never calls save()"));
  root->set("meta", meta);

  // 1. rolling on Trying to be horizontal: upstream's start is at rest, and a
  //    timestamp at rest stops on tick 1 (timestamp.cpp:175-178), so the trace
  //    starts with an initial velocity.
  if (auto l = find_level_by_name("Trying to be horizontal")) {
    l->init();
    timestamp t = fresh_start(l); t.vel = 1;
    root->set("rotplane_roll", trace(l, t, 1000, 100, 10));
  }

  // 2. steered: heading rotated by a scripted delta each tick
  if (auto l = find_level_by_name("Trying to be horizontal")) {
    l->init();
    timestamp t = fresh_start(l); t.vel = 1;
    root->set("rotplane_steered", trace(l, t, 1000, 250, 5,
      [] (timestamp& t, int) { t.heading_angle += 0.002; }, false, "heading+=0.002"));
  }

  // 3. airborne drop onto the (sloped) surface: exercises the landing path
  if (auto l = find_level_by_name("Trying to be horizontal")) {
    l->init();
    timestamp t = fresh_start(l);
    t.on_surface = nullptr;
    t.where[2] = l->surface(t.where) + 0.5;
    t.flyvel = point30(0.3, 0, 0);
    t.sstime = -100; t.last_tramp = -100;
    fx::Value* o = trace(l, t, 400, 0, 60);
    root->set("rotplane_drop", o);
  }

  // 4. crash from below: upward velocity into the ceiling
  if (auto l = find_level_by_name("Trying to be horizontal")) {
    l->init();
    timestamp t = fresh_start(l);
    t.on_surface = nullptr;
    t.where[2] = l->surface(t.where) - 0.5;
    t.flyvel = point30(0, 0, 0.5);
    t.sstime = -100; t.last_tramp = -100;
    root->set("rotplane_crash_from_below", trace(l, t, 60, 0, 60));
  }

  // 5. a long run on Ski Jumping
  if (auto l = find_level_by_name("Ski Jumping")) {
    l->init();
    timestamp t = fresh_start(l); t.vel = 1;
    root->set("skijump_roll", trace(l, t, 2000, 200, 5));
  }

  // 6. Multi-floor: sublevel pointer transitions
  if (auto l = find_level_by_name("Multi-floor")) {
    l->init();
    timestamp t = fresh_start(l); t.vel = 1;
    root->set("multifloor_roll", trace(l, t, 1000, 100, 5));
  }

  // 7. centerview camera (pins set_view / shift_view / min_gfx_slope)
  if (auto l = find_level_by_name("Trying to be horizontal")) {
    l->init();
    root->set("centerview", trace(l, fresh_start(l), 20, 0, 0, nullptr, true));

    // Five camera states: flat at rest, sloped while moving, next to a castle
    // wall, airborne, and just after takeoff (timer < sstime + 1).
    fx::Value* cvs = fx::arr();
    cvs->push(centerview_case(l, fresh_start(l)));
    {
      timestamp t = fresh_start(l); t.vel = 1;
      dynamicval<bool> lop(loaded_or_planned, true);
      for (int i = 0; i < 5; i++) t.tick(l);
      cvs->push(centerview_case(l, t));
    }
    {
      level* wl = nullptr; int wx = 0, wy = 0;
      if (find_tile('r', wl, wx, wy)) {
        wl->init();
        timestamp t = fresh_start(wl);
        t.where = wl->mappt(wx + .5, wy + .5, 1);
        t.on_surface = wl;
        cvs->push(centerview_case(wl, t));
      }
    }
    {
      timestamp t = fresh_start(l);
      t.on_surface = nullptr;
      t.where[2] = l->surface(t.where) + 0.5;
      t.flyvel = point30(0.3, 0, 0);
      cvs->push(centerview_case(l, t));
    }
    {
      timestamp t = fresh_start(l);
      t.timer = 10;
      t.sstime = 9.5;
      t.chg_slope = 0.3;
      t.gfx_slope = 0.1;
      cvs->push(centerview_case(l, t));
    }
    root->set("centerview_cases", cvs);
  }

  // 8. special landing surfaces, when a level has the tile
  {
    fx::Value* specials = fx::obj();
    const char kinds[2] = {'T', 'V'};
    const char* names[2] = {"trampoline", "converter"};
    for (int k = 0; k < 2; k++) {
      level* l = nullptr; int x = 0, y = 0;
      if (!find_tile(kinds[k], l, x, y)) {
        fx::Value* o = fx::obj();
        o->set("present", fx::Value::of(false));
        specials->set(names[k], o);
        continue;
      }
      l->init();
      timestamp t = fresh_start(l);
      t.where = l->mappt(x + .5, y + .5, 1);
      t.where[2] = l->surface(t.where) + 0.4;
      t.on_surface = nullptr;
      t.flyvel = point30(0.2, 0.1, -0.4);
      t.sstime = -100; t.last_tramp = -100;
      fx::Value* o = trace(l, t, 800, 0, 40);
      o->set("present", fx::Value::of(true));
      o->set("level", fx::Value::of(l->name));
      o->set("tile", vec3(x, y, 0));
      specials->set(names[k], o);
    }
    root->set("special_landings", specials);
  }

  return root;
}

// ─── Section: planning and save ────────────────────────────────────────────

static string read_file(const string& path) {
  std::ifstream in(path, std::ios::binary);
  std::stringstream ss;
  ss << in.rdbuf();
  return ss.str();
}

static void write_file(const string& path, const string& text) {
  std::ofstream out(path, std::ios::binary);
  out << text;
}

static string upstream_dir() {
  const char* e = getenv("HYPERROGUE_UPSTREAM");
  return e ? e : "C:/Users/mehul/OneDrive/Desktop/Studio/PROJECTS/hyperrogue-13.1l/hyperrogue-13.1l";
}

static fx::Value* jmanual(const nilrider::manual_replay& r) {
  fx::Value* o = fx::obj();
  o->set("name", fx::Value::of(r.name));
  fx::Value* cs = fx::arr();
  for (color_t c: {r.cs.wheel1, r.cs.wheel2, r.cs.seat, r.cs.seatpost}) cs->push(fx::Value::of(int(c)));
  o->set("cs", cs);
  fx::Value* hs = fx::arr();
  for (auto& p: r.headings) {
    fx::Value* h = fx::arr();
    h->push(fx::Value::of(p.first));
    h->push(fx::Value::of(p.second));
    hs->push(h);
  }
  o->set("headings", hs);
  return o;
}

static fx::Value* jplan(const nilrider::plan_replay& r) {
  fx::Value* o = fx::obj();
  o->set("name", fx::Value::of(r.name));
  fx::Value* cs = fx::arr();
  for (color_t c: {r.cs.wheel1, r.cs.wheel2, r.cs.seat, r.cs.seatpost}) cs->push(fx::Value::of(int(c)));
  o->set("cs", cs);
  fx::Value* ps = fx::arr();
  for (auto& p: r.plan) {
    fx::Value* q = fx::obj();
    q->set("at", jhp(p.at));
    q->set("vel", jhp(p.vel));
    ps->push(q);
  }
  o->set("plan", ps);
  return o;
}

static fx::Value* section_planning() {
  using namespace nilrider;
  fx::Value* root = fx::obj();

  level* l = find_level_by_name("Trying to be horizontal");
  l->init();

  // heading <-> integer conversions used by saved replays
  {
    fx::Value* a = fx::arr();
    for (ld ang: {0., 0.5, 1., -1., M_PI, TAU - .01, 3.5}) {
      fx::Value* o = fx::obj();
      o->set("a", fx::Value::of(double(ang)));
      o->set("heading_to_int", fx::Value::of(int(heading_to_int(ang))));
      o->set("int_to_heading", fx::Value::of(double(int_to_heading(heading_to_int(ang)))));
      a->push(o);
    }
    root->set("heading_conversions", a);
  }

  // initial plan from level::init()
  {
    fx::Value* a = fx::arr();
    for (auto& p: l->plan) {
      fx::Value* o = fx::obj();
      o->set("at", jhp(p.at));
      o->set("vel", jhp(p.vel));
      a->push(o);
    }
    root->set("init_plan", a);
  }

  // add one control point so the spline has a segment to interpolate
  l->plan.push_back(planpoint(point31(3, 2, 0), point30(1, 0, 0)));

  // spline samples
  {
    fx::Value* pl = fx::arr();
    for (auto& p: l->plan) {
      fx::Value* q = fx::obj();
      q->set("at", jhp(p.at));
      q->set("vel", jhp(p.vel));
      pl->push(q);
    }
    root->set("spline_plan", pl);
    fx::Value* a = fx::arr();
    for (int i = 0; i <= 10; i++) {
      ld t = i / 10.;
      fx::Value* o = fx::obj();
      o->set("t", fx::Value::of(double(t)));
      o->set("h", jhp(l->get_spline(t)));
      a->push(o);
    }
    root->set("spline", a);
  }

  // simulate() from the start along the plan
  {
    l->history.clear();
    l->history.push_back(l->start);
    int steps = 0;
    for (; steps < 200; steps++) {
      int before = int(l->history.size());
      if (!l->simulate()) break;
      if (int(l->history.size()) == before) break;
    }

    fx::Value* o = fx::obj();
    o->set("steps_run", fx::Value::of(steps));
    fx::Value* a = fx::arr();
    for (auto& h: l->history) a->push(jts_ticked(h));
    o->set("history", a);
    fx::Value* pl = fx::arr();
    for (auto& p: l->plan) {
      fx::Value* q = fx::obj();
      q->set("at", jhp(p.at));
      q->set("vel", jhp(p.vel));
      pl->push(q);
    }
    o->set("plan_after", pl);
    root->set("simulate", o);
  }

  // save(): synthetic records + one manual and one plan replay
  {
    l->records[0][0] = 12.345678;
    if (l->records[1].size()) l->records[1][0] = -3.25;
    l->manual_replays.push_back(manual_replay{"test-manual", colorscheme(1), {{5, 123}, {3, 456}}});
    plan_replay pr{"test-plan", colorscheme(1), {}};
    pr.plan.push_back(planpoint(point31(1, 2, 0), point30(0.5, -0.25, 0)));
    pr.plan.push_back(planpoint(point31(3, 4, 0), point30(-0.5, 0.25, 0)));
    l->plan_replays.push_back(pr);
    save();
    root->set("save_text", fx::Value::of(read_file("nilrider.save")));
  }

  // load(): clear, then parse the file saved above
  {
    l->records[0].assign(l->records[0].size(), 0);
    l->records[1].assign(l->records[1].size(), 0);
    l->manual_replays.clear();
    l->plan_replays.clear();
    load();
    fx::Value* o = fx::obj();
    fx::Value* rec = fx::obj();
    fx::Value* r0 = fx::arr();
    for (ld v: l->records[0]) r0->push(fx::Value::of(double(v)));
    fx::Value* r1 = fx::arr();
    for (ld v: l->records[1]) r1->push(fx::Value::of(double(v)));
    rec->set("manual", r0);
    rec->set("planning", r1);
    o->set("records", rec);
    fx::Value* man = fx::arr();
    for (auto& r: l->manual_replays) man->push(jmanual(r));
    o->set("manual_replays", man);
    fx::Value* pl = fx::arr();
    for (auto& r: l->plan_replays) pl->push(jplan(r));
    o->set("plan_replays", pl);
    root->set("load_roundtrip", o);
  }

  // save() a second time, after load(): the file must round-trip idempotently,
  // so this text is byte-identical to save_text (before \r\n normalization).
  {
    save();
    root->set("save_text_after_load", fx::Value::of(read_file("nilrider.save")));
  }

  // legacy manual replay format (no *RLE marker): bare heading ints
  {
    l->manual_replays.clear();
    l->plan_replays.clear();
    // no *RLE marker: the manual replay lists bare heading ints, which load()
    // compresses with apply_rle (save.cpp:120-125). The colors line belongs to
    // the *MANUAL block, not to the *COLORS marker.
    string legacy =
      "NilRider version 2.0\n"
      "*COLORS\n"
      "\n"
      "*MANUAL\n"
      "Trying to be horizontal\n"
      "legacy-replay\n"
      "00010203 04050607 08090a0b 0c0d0e0f\n"
      "5\n"
      "100\n100\n200\n200\n200\n";
    write_file("nilrider.save", legacy);
    load();
    fx::Value* o = fx::obj();
    o->set("input_size", fx::Value::of(5));
    fx::Value* man = fx::arr();
    for (auto& r: l->manual_replays) man->push(jmanual(r));
    o->set("manual_replays", man);
    root->set("legacy_manual", o);
  }

  // sample.nrl through the custom level loader
  {
    string path = upstream_dir() + "/rogueviz/nilrider/sample.nrl";
    fx::Value* o = fx::obj();
    o->set("path", fx::Value::of("rogueviz/nilrider/sample.nrl"));
    nilrider::on = true;
    try {
      load_level(path, true);
      level* sl = curlev;
      o->set("loaded", fx::Value::of(true));
      o->set("name", fx::Value::of(sl->name));
      o->set("longdesc", fx::Value::of(sl->longdesc));
      o->set("flags", fx::Value::of(int(sl->flags)));
      o->set("minx", fx::Value::of(double(sl->minx)));
      o->set("miny", fx::Value::of(double(sl->miny)));
      o->set("maxx", fx::Value::of(double(sl->maxx)));
      o->set("maxy", fx::Value::of(double(sl->maxy)));
      o->set("startx", fx::Value::of(double(sl->startx)));
      o->set("starty", fx::Value::of(double(sl->starty)));
      fx::Value* mt = fx::arr();
      for (auto& row: sl->map_tiles) mt->push(fx::Value::of(row));
      o->set("map_tiles", mt);
      o->set("start", jts_start(sl->start));
      fx::Value* tr = fx::arr();
      for (auto& d: sl->triangles) {
        fx::Value* to = fx::obj();
        to->set("x", fx::Value::of(d.x));
        to->set("y", fx::Value::of(d.y));
        to->set("which", fx::Value::of(d.which ? d.which->name : string("")));
        to->set("where", jhp(d.where));
        tr->push(to);
      }
      o->set("triangles", tr);
      fx::Value* st = fx::arr();
      for (auto& s: sl->statues) {
        fx::Value* so = fx::obj();
        so->set("T", jmat(s.T));
        so->set("color", fx::Value::of(int(s.color)));
        st->push(so);
      }
      o->set("statues", st);
    }
    catch (hr_exception& e) {
      o->set("loaded", fx::Value::of(false));
      o->set("error", fx::Value::of(string(e.what())));
    }
    root->set("sample_nrl", o);
  }

  return root;
}

// ─── Driver ────────────────────────────────────────────────────────────────

int main(int argc, char** argv) {
  // Upstream's hlog output goes to stdout; keep it unbuffered so a crash still
  // leaves the last message behind.
  setvbuf(stdout, nullptr, _IONBF, 0);

  geometry = gNil;
  variation = eVariation::pure;
  pmodel = mdGeodesic;
  nisot::geodesic_movement = true;



  string section = argc > 1 ? argv[1] : "math";
  string outdir  = argc > 2 ? argv[2] : ".";

  // Upstream's startup fills cgi.emb in prepare_basics(); without it any
  // spin()/rotation (e.g. the nrlOrder triangle sort in level::init)
  // dereferences null. prepare_basics() itself expects a display, so only the
  // embedding is built: check_cgi() first, since cgi is (*cgip) and cgip is
  // null until then.
  if (section == "levels" || section == "simulation" || section == "planning") {
    check_cgi();
    cgi.emb = make_embed();
  }
  for (int i = 1; i < argc; i++) {
    string a = argv[i];
    if (a == "--no-shapes") g_init_shapes = false;
    else if (a == "--only" && i + 1 < argc) g_only = argv[++i];
  }

  fx::Value* root = nullptr;
  if (section == "math") root = section_math();
  else if (section == "levels") root = section_levels();
  else if (section == "simulation") root = section_simulation();
  else if (section == "planning") root = section_planning();
  else {
    fprintf(stderr, "unknown section: %s\n", section.c_str());
    return 1;
  }

  string fname = section;
  if (section == "levels") fname = "levels-and-surfaces";
  if (section == "planning") fname = "planning-save-nrl";

  std::error_code ec;
  std::filesystem::create_directories(outdir, ec);
  string path = outdir + "/" + fname + ".json";
  FILE* f = fopen(path.c_str(), "wt");
  if (!f) { fprintf(stderr, "cannot write %s\n", path.c_str()); return 1; }
  string text = root->dump();
  fwrite(text.data(), 1, text.size(), f);
  fclose(f);
  fprintf(stderr, "wrote %s (%d bytes)\n", path.c_str(), int(text.size()));
  return 0;
}
