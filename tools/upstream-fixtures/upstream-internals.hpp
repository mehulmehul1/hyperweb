// Symbols that upstream defines in .cpp files without an EX marker, so they are
// absent from the generated autohdr.h.
//
// Only needed by the split build (harness compiled as its own translation unit
// against hyper_core.o). The unity build sees the definitions directly and
// never includes this file.
//
// Note: nilrider.h has no include guard and must be included exactly once in
// this translation unit, here.

#pragma once

#include "hyper.h"
#include "rogueviz/nilrider/nilrider.h"

namespace nilrider {

extern std::vector<level*> all_levels;
extern level *curlev;

extern hr::hpcshape shMini[6];
extern hr::hpcshape shBall, shGeostatue;

void load();
void load_level(const std::string& fname, bool init);

int heading_to_int(hr::ld a);
hr::ld int_to_heading(hr::ld a);

} // namespace nilrider
