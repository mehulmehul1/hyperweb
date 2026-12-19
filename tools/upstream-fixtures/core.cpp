// The upstream core of the fixture oracle, compiled once into hyper_core.o.
//
// This is the expensive translation unit: hyper.cpp pulls in every game source
// and (with CAP_ROGUEVIZ) all of RogueViz, and HyperRogue is built as one unity
// TU. Splitting it out means editing fixtures_main.cpp only costs a small
// compile + link instead of a full rebuild.
//
// NOMAIN keeps upstream's main() out; the harness provides it.

#define NOMAIN 1
#include "hyper.cpp"
#include "rogueviz/nilrider/nilrider.cpp"
