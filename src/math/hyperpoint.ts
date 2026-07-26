/**
 * HyperRogue math types ported to TypeScript for Nil Rider.
 *
 * - hyperpoint: 4-component homogeneous coordinate [x, y, z, w]
 *   w=1 for points, w=0 for vectors
 * - transmatrix: 4×4 row-major matrix (array of 4 hyperpoints as rows)
 * - ld: number type alias to match C++ "ld" (long double → 64-bit double)
 */

/** Numeric type matching C++ `ld` (double precision) */
export type ld = number;

/**
 * A point/vector in homogeneous 3D space.
 *
 * Index layout:
 *   [0] = x, [1] = y, [2] = z, [3] = w
 *
 * In Nil geometry:
 *   w = 1 for points (positions)
 *   w = 0 for vectors (directions, velocities)
 */
export type hyperpoint = [ld, ld, ld, ld];

/**
 * A 4×4 transformation matrix stored as 4 row-vectors (hyperpoints).
 *
 * `T[i][j]` = element at row `i`, column `j`.
 *
 * Column `k` of a transmatrix is the image of the k-th basis vector.
 */
export type transmatrix = [hyperpoint, hyperpoint, hyperpoint, hyperpoint];
