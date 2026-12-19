# Builds the upstream fixture oracle: compiles fixtures_main.cpp against a
# build-local mirror of the read-only HyperRogue 13.1l tree.
#
#   ./build.ps1                # split build: harness + link against hyper_core.o
#   ./build.ps1 -Core          # compile the upstream core once (slow, ~12 min)
#   ./build.ps1 -Unity         # single-TU build (slow, but needs no core object)
#   ./build.ps1 -SyntaxOnly    # fast parse-only check of the harness
#   ./build.ps1 -SkipMirror    # do not refresh the mirror
#
# The mirror is created by prepare-source.ps1; see that file for why it exists
# (UTF-16 / stale autohdr.h) and how upstream is kept read-only.

param(
  [string]$Upstream = "C:\Users\mehul\OneDrive\Desktop\Studio\PROJECTS\hyperrogue-13.1l\hyperrogue-13.1l",
  [string]$Gxx      = "C:\Users\mehul\scoop\apps\msys2\2025-12-13\ucrt64\bin\g++.exe",
  [string]$Inc      = "C:\Users\mehul\scoop\apps\msys2\2025-12-13\ucrt64\include",
  [switch]$SkipMirror,
  [switch]$SyntaxOnly,
  [switch]$Core,
  [switch]$Unity,
  [string]$Source   = "fixtures_main.cpp",
  [string]$Output   = "fixtures.exe",
  [string[]]$ExtraSources = @("savepng.cpp")
)

$ErrorActionPreference = 'Stop'

$here   = $PSScriptRoot
$build  = Join-Path $here 'build'
$mirror = Join-Path $build 'upstream-mirror'

New-Item -ItemType Directory -Force -Path $build | Out-Null

# The environment's CPLUS_INCLUDE_PATH points at a different (scoop) GCC's
# headers; mixing them with ucrt64 SDL headers breaks the build.
Remove-Item Env:CPLUS_INCLUDE_PATH -ErrorAction SilentlyContinue
Remove-Item Env:C_INCLUDE_PATH -ErrorAction SilentlyContinue
$env:PATH = "$(Split-Path $Gxx);$env:PATH"

if (-not $SkipMirror) {
  & (Join-Path $here 'prepare-source.ps1') -Upstream $Upstream -Mirror $mirror -Gxx $Gxx
  if ($LASTEXITCODE -ne 0) { throw "prepare-source.ps1 failed" }
}

$common = @(
  '-std=c++17', '-O0', '-w',
  # Official mingw build flags: WINDOWS selects the Windows code paths
  # (bundled direntx.h, etc.). NOMAIN keeps upstream's main() out.
  '-DWINDOWS', '-DNOMAIN=1',
  # statues.cpp has a fallback `struct bricks::brick` guarded by #ifndef BRICK;
  # rogueviz/simple-impossible.cpp already defines the real one in this unity
  # build, so the fallback must be skipped.
  '-DBRICK=1',
  '-DCAP_ROGUEVIZ=1', '-DCAP_TEXTURE=1',
  # savepng.cpp is a standalone SDL_SavePNG implementation for SDL 1.2
  # (linked as its own TU upstream; SDL_image is not installed here).
  '-DSDLVER=1',
  "-I$Inc", "-I$Inc\SDL", "-I$mirror"
)
$libs = @(
  '-lSDL', '-lSDL_gfx', '-lSDL_mixer', '-lSDL_ttf',
  '-lglew32', '-lopengl32', '-lpng', '-lz', '-lfreetype', '-lwinpthread'
)

function Resolve-Source([string]$s) {
  if (Test-Path $s) { return $s }
  $inHere = Join-Path $here $s
  if (Test-Path $inHere) { return $inHere }
  return Join-Path $mirror $s
}

$exe        = if ([System.IO.Path]::IsPathRooted($Output) -or (Split-Path $Output)) { $Output } else { Join-Path $build $Output }
$logPath    = Join-Path $build ("{0}-build.log" -f [IO.Path]::GetFileNameWithoutExtension($Output))
$coreObj    = Join-Path $build 'hyper_core.o'
$harnessObj = Join-Path $build 'fixtures_main.o'
$extra      = @()
foreach ($e in $ExtraSources) { $extra += Resolve-Source $e }

$src = Resolve-Source $Source

# Launch g++ through System.Diagnostics.Process: PowerShell's native-stderr
# handling combined with $ErrorActionPreference = 'Stop' would terminate the
# script at g++'s first diagnostic line, losing the rest of the compile.
function Invoke-Gxx([string[]]$arguments) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $Gxx
  $psi.Arguments = ($arguments | ForEach-Object { '"' + ($_ -replace '"', '\"') + '"' }) -join ' '
  $psi.RedirectStandardError = $true
  $psi.RedirectStandardOutput = $true
  $psi.UseShellExecute = $false
  $proc = [System.Diagnostics.Process]::Start($psi)
  $outTask = $proc.StandardOutput.ReadToEndAsync()
  $errTask = $proc.StandardError.ReadToEndAsync()
  $proc.WaitForExit()
  $text = $outTask.Result + $errTask.Result
  Add-Content -Path $logPath -Value $text -Encoding utf8
  return $proc.ExitCode
}

Set-Content -Path $logPath -Value "" -Encoding utf8
$sw = [System.Diagnostics.Stopwatch]::StartNew()

if ($Core) {
  # The expensive upstream TU: compile once, reuse for every harness change.
  $code = Invoke-Gxx (@($common) + @('-c', (Resolve-Source 'core.cpp'), '-o', $coreObj))
  $sw.Stop()
  if ($code -ne 0) { throw "core compile failed with exit code $code after $([int]$sw.Elapsed.TotalSeconds)s (see $logPath)" }
  Write-Output "built $coreObj in $([int]$sw.Elapsed.TotalSeconds)s"
  return
}

if ($Unity) {
  $code = Invoke-Gxx (@($common) + @($src) + @($extra) + @('-o', $exe) + @($libs))
  $sw.Stop()
  if ($code -ne 0) { throw "compile failed with exit code $code after $([int]$sw.Elapsed.TotalSeconds)s (see $logPath)" }
  Write-Output "built $exe in $([int]$sw.Elapsed.TotalSeconds)s"
  return
}

# Split build: the harness is its own TU and links against hyper_core.o.
if (-not (Test-Path $coreObj)) {
  throw "missing $coreObj - run './build.ps1 -Core' once first (it takes about 12 minutes)"
}

if ($SyntaxOnly) {
  $code = Invoke-Gxx (@($common) + @('-DFIXTURE_SPLIT=1', '-fsyntax-only', $src))
  $sw.Stop()
  if ($code -ne 0) { throw "syntax check failed with exit code $code after $([int]$sw.Elapsed.TotalSeconds)s (see $logPath)" }
  Write-Output "syntax OK in $([int]$sw.Elapsed.TotalSeconds)s (see $logPath)"
  return
}

$code = Invoke-Gxx (@($common) + @('-DFIXTURE_SPLIT=1', '-c', $src, '-o', $harnessObj))
if ($code -ne 0) {
  $sw.Stop()
  throw "harness compile failed with exit code $code after $([int]$sw.Elapsed.TotalSeconds)s (see $logPath)"
}

$code = Invoke-Gxx (@($common) + @($harnessObj, $coreObj) + @($extra) + @(
    # nilrider.h defines non-inline globals (e.g. colorscheme my_scheme(1)), so
    # including it in both TUs duplicates them; the definitions are identical.
    '-Wl,--allow-multiple-definition'
  ) + @('-o', $exe) + @($libs))
$sw.Stop()
if ($code -ne 0) { throw "link failed with exit code $code after $([int]$sw.Elapsed.TotalSeconds)s (see $logPath)" }
Write-Output "built $exe in $([int]$sw.Elapsed.TotalSeconds)s"
