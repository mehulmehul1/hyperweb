/**
 * Staircase procedural texture — port of staircase.cpp:88-115 `make_texture()`.
 *
 * The atlas is 2048×2048, laid out as a 4×4 grid of 512×512 sub-images.
 * C++ first fills the whole texture with `rand()` noise, then overwrites the
 * six sub-images {0,2,5,7,8,10} with procedural patterns; the other ten stay
 * noise. The glhr shader (shaders.cpp:181-186) samples the WHOLE atlas with
 * raw uv in [0,1] for every vertex — there is no per-part atlas index — so the
 * rendered stairs are (faithfully) a whitish blur of the whole atlas.
 *
 * `subImageUV(k, u, v)` implements the grid layout pix(k) uses
 * (staircase.cpp:101-103): column = k&3, row = k>>2. The demo uses it for the
 * optional "assigned" texture mode (each primitive samples its own pattern) —
 * a visual deviation from C++ (documented in DEMOS_PORT_PLAN.md Phase C).
 */

/** Port of colors.cpp:79 `gradient(c0, c1, v0, v, v1)` — per-byte fixed-point lerp. */
export function cGradient(c0: number, c1: number, v0: number, v: number, v1: number): number {
  const vv = Math.trunc(256 * ((v - v0) / (v1 - v0)));
  let c = 0;
  for (let a = 0; a < 4; a++) {
    const p0 = (c0 >> (8 * a)) & 0xff;
    const p1 = (c1 >> (8 * a)) & 0xff;
    const part = (p0 * (256 - vv) + p1 * vv + 127) >> 8;
    c |= (part & 0xff) << (8 * a);
  }
  return c >>> 0;
}

/** C++ sequential integer division (x/256/256/256/256), as in pix(0) and pix(7). */
function div256pow4(v: number): number {
  let r = Math.trunc(v);
  for (let i = 0; i < 4; i++) r = Math.trunc(r / 256);
  return r;
}

const TAU = Math.PI * 2;

/**
 * Generate the 2048×2048 atlas as packed RGBA pixels (byte order matches
 * C++ color_t: R in the lowest byte, A in the highest — same as ImageData).
 */
export function makeStaircaseAtlas(tw = 2048): Uint32Array {
  const px = new Uint32Array(tw * tw);
  const fw = tw / 4;

  // whitetexture() (textures.cpp:232-241)
  px.fill(0xffffffff);

  // Noise pass: pix(0,x,y) = rand() covers the WHOLE texture in C++.
  // Deviation: C++ rand() randomizes alpha too; we force alpha=0xFF so the
  // noise sub-images render as solid speckle rather than flickering holes.
  let seed = 0x1234abcd;
  const rand = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed;
  };
  for (let i = 0; i < px.length; i++) px[i] = (rand() & 0x00ffffff) | 0xff000000;

  const pix = (k: number, x: number, y: number, v: number): void => {
    px[y * tw + x + (k & 3) * fw + (k >> 2) * fw * tw] = v;
  };

  for (let y = 0; y <= fw; y++) {
    for (let x = 0; x <= fw; x++) {
      // 0: soft white glow (radial square gradient, center 255)
      pix(
        0, x, y,
        0xff000000 |
          (0x010101 * div256pow4(x * (fw - x) * y * (fw - y) * 255)),
      );
      // 2: red vertical fade (0xFF400000 + blue channel y*63/fw)
      pix(2, x, y, 0xff000000 | (0x40 + Math.trunc((y * 63) / fw)) << 16);
      // 8: dark gray
      pix(8, x, y, 0xff101010);
      // 10: amber horizontal fade
      pix(10, x, y, 0xff000000 | cGradient(0, 0xffd500, 0, x * (fw - x), (fw * fw) / 4));
      // 5: brown vertical stripes — sin(TAU*8*y/fw) → 8 bands
      pix(5, x, y, 0xff000000 | cGradient(0, 0x804000, -1, Math.sin((TAU * 8 * y) / fw), 1));
      // 7: gray four-corner fade
      pix(
        7, x, y,
        0xff000000 |
          cGradient(0, 0x808080, 0, x * (fw - x) * y * (fw - y), 256 * 256 * 256 * 256),
      );
    }
  }

  return px;
}

/** Map a [0,1]² uv into sub-image k of the 4×4 atlas (staircase.cpp:101-103 layout). */
export function subImageUV(k: number, u: number, v: number): [number, number] {
  return [(u + (k & 3)) / 4, (v + (k >> 2)) / 4];
}