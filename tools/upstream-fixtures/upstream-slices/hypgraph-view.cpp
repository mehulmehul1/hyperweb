// Upstream hypgraph.cpp view wiring, extracted verbatim for Unit 5.
// Source: hyperrogue-13.1l (read-only tree). Line numbers are upstream's.

// ─── rotate_view (hypgraph.cpp:3491-3495) ───────────────────────────────
EX hookset<bool(const hyperpoint&)> hooks_shift_view;

/** rotate the view using the given rotation matrix */
EX void rotate_view(transmatrix T) {
  if(callhandlers(false, hooks_rotate_view, T)) return;
  for(auto pV: move_affected_matrices(3)) (*pV) = T * (*pV);
  }

// ─── get_shift_view_of / shift_view (hypgraph.cpp:3703-3721) ────────────

EX transmatrix get_shift_view_of(const hyperpoint H, transmatrix V, eShiftMethod sm IS(shift_method(smaManualCamera))) {
  shift_v_by_vector(V, H, sm);
  return V;
  }

/** shift the view according to the given tangent vector */
EX void shift_view(hyperpoint H, eShiftMethod sm IS(shift_method(smaManualCamera))) {
  if(callhandlers(false, hooks_shift_view, H)) return;
  static bool recursive = false;
  if(!recursive && intra::in) {
    dynamicval<bool> r(recursive, true);
    #if CAP_PORTALS
    intra::shift_view_portal(H);
    #endif
    return;
    }
  for(auto pV: move_affected_matrices(0)) *pV = get_shift_view_of(H, *pV, sm);
  }

// ─── shift_v_by_vector (hypgraph.cpp:3746-3770, smGeodesic branch) ──────
EX void shift_view_to(shiftpoint H, eShiftMethod sm IS(shift_method(smaManualCamera))) {
  for(auto pV: move_affected_matrices(0)) shift_v_to(*pV, H, sm);
  }

EX void shift_v_to(transmatrix& V, shiftpoint H, eShiftMethod sm IS(shift_method(smaManualCamera))) {
  switch(sm) {
    case smIsotropic:
    case smEmbedded:
    case smProduct:
      return shift_v_by_matrix(V, gpushxto0(unshift(H)), sm);
    case smLie:
      return shift_v_by_vector(V, -lie_log(H), sm);
      return;
    case smGeodesic:
      return shift_v_by_vector(V, -inverse_exp(H), sm);
    default:
      throw hr_exception("unsupported shift method in shift_view_to");
    }
  }

EX void shift_view_towards(shiftpoint H, ld l, eShiftMethod sm IS(shift_method(smaManualCamera))) {
  for(auto pV: move_affected_matrices(0)) shift_v_towards(*pV, H, l, sm);
  }

EX void shift_v_towards(transmatrix& V, shiftpoint H, ld l, eShiftMethod sm IS(shift_method(smaManualCamera))) {

// ─── set_view (hypgraph.cpp:3788-3837) ──────────────────────────────────
EX void set_view(hyperpoint camera, hyperpoint forward, hyperpoint upward) {
  if(GDIM == 2) {
    View = gpushxto0(camera);
    View = spin90() * spintox(View * upward) * View;
    return;
    }
  
  transmatrix V = gpushxto0(camera);
  forward = V * forward;
  upward = V * upward;
  
  if(pmodel == mdGeodesic || hyperbolic || sphere || euclid || mproduct) {
    forward = inverse_exp(shiftless(forward));
    }
  else {
    // apply_nil_rotation(forward);
    forward -= C0;
    }
  
  if(hypot_d(3, forward) == 0) forward[0] = 1;
  
  forward /= hypot_d(3, forward);

  if(pmodel == mdGeodesic || hyperbolic || sphere || euclid || mproduct)
    upward = inverse_exp(shiftless(upward));
  else {
    // apply_nil_rotation(upward);
    upward -= C0;
    }

  upward -= (forward|upward) * forward;
  if(hypot_d(3, upward) == 0) return;

  upward /= hypot_d(3, upward);

  hyperpoint rightward = (forward ^ upward);
  
  transmatrix rotator = Id;
  rotator[2] = forward;
  rotator[1] = -upward;
  rotator[0] = -rightward;
  
  if(det(rotator) < 0) rotator[0] = -rotator[0];
  
  View = iso_inverse(rgpushxto0(camera));
  if(gproduct)
    NLP = rotator;
  else
    View = rotator * View;
  }