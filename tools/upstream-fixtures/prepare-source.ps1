# Mirrors the read-only upstream HyperRogue tree into a build-local copy and
# regenerates autohdr.h there, so the fixture oracle can be compiled without
# touching the upstream sources.
#
# Why a mirror at all:
#   * Upstream ships autohdr.h as UTF-16LE with a BOM, which g++ cannot parse
#     (this GCC's iconv has no UTF-16 support, so -finput-charset cannot help).
#   * Even re-encoded, the shipped autohdr.h is stale: it lacks declarations
#     that the sources define (e.g. backcolor, POLY_TRIANGLES), which produces
#     thousands of cascading compile errors.
# So the mirror regenerates autohdr.h from the sources with upstream's own
# makeh.cpp, exactly like the Makefile rule does.

param(
  [string]$Upstream = "C:\Users\mehul\OneDrive\Desktop\Studio\PROJECTS\hyperrogue-13.1l\hyperrogue-13.1l",
  [string]$Mirror   = "$PSScriptRoot\build\upstream-mirror",
  [string]$Gxx      = "C:\Users\mehul\scoop\apps\msys2\2025-12-13\ucrt64\bin\g++.exe",
  [switch]$SkipCopy
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path $Upstream)) { throw "upstream tree not found: $Upstream" }

New-Item -ItemType Directory -Force -Path $Mirror | Out-Null

if (-not $SkipCopy) {
  robocopy $Upstream $Mirror /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "robocopy failed with exit code $LASTEXITCODE" }
}

# ── Regenerate autohdr.h with upstream's makeh ──────────────────────────────
Push-Location $Mirror
try {
  & $Gxx -O2 -w makeh.cpp -o makeh.exe
  if ($LASTEXITCODE -ne 0) { throw "makeh.cpp did not compile" }

  # Same file list as the Makefile's autohdr.h rule (specific files, then *.cpp;
  # makeh de-duplicates).
  $named = 'classes.cpp','locations.cpp','colors.cpp','hyperpoint.cpp','geometry.cpp',
           'embeddings.cpp','goldberg.cpp','init.cpp','floorshapes.cpp','cell.cpp','multi.cpp',
           'shmup.cpp','pattern2.cpp','mapeditor.cpp','graph.cpp','textures.cpp','hprint.cpp',
           'language.cpp','util.cpp','complex.cpp','multigame.cpp','backed-map.cpp',
           'arbitrile.cpp','rulegen.cpp'
  $files = @($named | Where-Object { Test-Path $_ }) + @(Get-ChildItem -Filter *.cpp | ForEach-Object { $_.Name })

  & .\makeh.exe @files 2> makeh.err | Set-Content -Path autohdr.h -Encoding utf8
  if ($LASTEXITCODE -ne 0) { throw "makeh failed" }
  if ((Get-Item autohdr.h).Length -lt 1000) { throw "makeh produced a suspiciously small autohdr.h" }
}
finally { Pop-Location }

Write-Output "mirror ready: $Mirror"
