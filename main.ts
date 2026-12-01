// Rubik's Cube solver: Herbert Kociemba's two-phase algorithm, written from
// scratch in this session. One run answers all 10 instances of a set.
//   node main.ts            (reads /input/<id>/cube.txt, writes /output/<id>/solution.txt)
//   MAKEFUN_INPUT_DIR=... MAKEFUN_OUTPUT_DIR=... node main.ts   (local runs)
// Determinism: every search budget is a node count, never the wall clock.
// No randomness, no clock reads, no network, no files outside the repo.
//
// What makes this version stronger than a plain two-phase solver:
//  - Phase-1 pruning uses three tables and takes their max: corner
//    orientation + slice, edge orientation + slice, and corner orientation
//    + edge orientation together (twistFlip). The third table is the
//    standard Kociemba addition; it tightens the lower bound a lot on the
//    cubes where twist and flip interact.
//  - When phase 1 reaches the subgroup H but phase 2 fails there, the
//    search keeps looking for other phase-1 paths at the same depth instead
//    of abandoning the whole depth level (a bounded number of phase-2
//    attempts per level, so one level cannot eat the whole budget).
//  - v3: the three phase-1 axes split each cube's node share equally.
//    The axes are symmetric under whole-cube rotation, so no axis deserves
//    half the budget; equal shares let the second and third axes reach the
//    shorter solutions they find on some cubes (practice i003: 17 -> 16).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cube model (cubie form). Faces U R F D L B = 0..5. A move is face*3 + power,
// power 0 = quarter turn, 1 = half turn, 2 = counter-quarter turn.
// BASIC[f] is a clockwise quarter turn of face f, in the convention
//   newPerm[slot] = oldPerm[BASIC[f].perm[slot]]
//   newOri[slot]  = (oldOri[BASIC[f].perm[slot]] + BASIC[f].ori[slot]) % m
// derived here from the cube's geometry.
// ---------------------------------------------------------------------------
const FACES = 'URFDLB';
const BASIC_CP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const BASIC_CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BASIC_EO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// Corner/edge facelet tables of Kociemba's net layout: facelet index is
// face*9 + row*3 + col, faces read row by row from outside, U up.
const _f = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET: number[][] = [
  [_f('U', 9), _f('R', 1), _f('F', 3)], [_f('U', 7), _f('F', 1), _f('L', 3)],
  [_f('U', 1), _f('L', 1), _f('B', 3)], [_f('U', 3), _f('B', 1), _f('R', 3)],
  [_f('D', 3), _f('F', 9), _f('R', 7)], [_f('D', 1), _f('L', 9), _f('F', 7)],
  [_f('D', 7), _f('B', 9), _f('L', 7)], [_f('D', 9), _f('R', 9), _f('B', 7)],
];
const EDGE_FACELET: number[][] = [
  [_f('U', 6), _f('R', 2)], [_f('U', 8), _f('F', 2)], [_f('U', 4), _f('L', 2)], [_f('U', 2), _f('B', 2)],
  [_f('D', 6), _f('R', 8)], [_f('D', 2), _f('F', 8)], [_f('D', 4), _f('L', 8)], [_f('D', 8), _f('B', 8)],
  [_f('F', 6), _f('R', 4)], [_f('F', 4), _f('L', 6)], [_f('B', 6), _f('L', 4)], [_f('B', 4), _f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[]; }

/** Parse a 54-letter facelet string into cubie form, or null when invalid. */
function fromFacelets(s: string): Cubie | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

/** Apply one clockwise quarter turn of `face` to a cubie state, in place. */
function turnFace(c: Cubie, face: number): void {
  const bp = BASIC_CP[face];
  const bc = BASIC_CO[face];
  const be = BASIC_EP[face];
  const bo = BASIC_EO[face];
  const cp = c.cp;
  const co = c.co;
  const ep = c.ep;
  const eo = c.eo;
  const ncp = new Array<number>(8);
  const nco = new Array<number>(8);
  const nep = new Array<number>(12);
  const neo = new Array<number>(12);
  for (let i = 0; i < 8; i++) {
    ncp[i] = cp[bp[i]];
    nco[i] = (co[bp[i]] + bc[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    nep[i] = ep[be[i]];
    neo[i] = (eo[be[i]] + bo[i]) % 2;
  }
  c.cp = ncp;
  c.co = nco;
  c.ep = nep;
  c.eo = neo;
}

/** Apply move m (face*3 + power) to a cubie state, in place. */
function applyMove(c: Cubie, m: number): void {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) turnFace(c, face);
}

function moveName(m: number): string {
  return FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
}

/** The facelet string of a cubie state. */
function toFacelets(c: Cubie): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  }
  return out.join('');
}

// ---------------------------------------------------------------------------
// Whole-cube rotations, for solving on a different phase-1 axis. Each rotation
// is a facelet permutation perm (perm[new] = old) plus a face map fm
// (fm[old face] = new face, for relabelling colours so the centres stay
// U R F D L B). R1 turns about the F axis, R2 about the R axis; both were
// derived from the cube's 3D geometry and verified (4x = identity, and
// solutions found on a rotated cube map back to solve the original).
// A move on face f of the rotated cube is a move on face inv[f] of the
// original cube, with the same power.
// ---------------------------------------------------------------------------
const R1_PERM: number[] = [42, 39, 36, 43, 40, 37, 44, 41, 38, 6, 3, 0, 7, 4, 1, 8, 5, 2, 24, 21, 18, 25, 22, 19, 26, 23, 20, 15, 12, 9, 16, 13, 10, 17, 14, 11, 33, 30, 27, 34, 31, 28, 35, 32, 29, 47, 50, 53, 46, 49, 52, 45, 48, 51];
const R2_PERM: number[] = [18, 19, 20, 21, 22, 23, 24, 25, 26, 15, 12, 9, 16, 13, 10, 17, 14, 11, 27, 28, 29, 30, 31, 32, 33, 34, 35, 53, 52, 51, 50, 49, 48, 47, 46, 45, 38, 41, 44, 37, 40, 43, 36, 39, 42, 8, 7, 6, 5, 4, 3, 2, 1, 0];
const R1_FM: number[] = [1, 3, 2, 4, 0, 5];
const R2_FM: number[] = [5, 1, 0, 2, 4, 3];
const R1_INV: number[] = [4, 0, 2, 1, 3, 5];
const R2_INV: number[] = [2, 1, 3, 5, 4, 0];

/** The cube after a whole-cube rotation (axis 0 = identity). */
function rotateCube(c: Cubie, axis: number): Cubie | null {
  if (axis === 0) return c;
  const perm = axis === 1 ? R1_PERM : R2_PERM;
  const fm = axis === 1 ? R1_FM : R2_FM;
  const s = toFacelets(c);
  const out = new Array<string>(54);
  for (let i = 0; i < 54; i++) out[i] = FACES[fm[FACES.indexOf(s[perm[i]])]];
  return fromFacelets(out.join(''));
}

/** Map moves found on a rotated cube back to the original cube's frame. */
function mapMovesBack(moves: number[], axis: number): number[] {
  if (axis === 0) return moves;
  const inv = axis === 1 ? R1_INV : R2_INV;
  return moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
}

// ---------------------------------------------------------------------------
// Kociemba coordinates.
//   twist: corner orientation, 0..2186 (base-3 digits of co)
//   flip:  edge orientation, 0..2047 (bits of eo)
//   slice: positions of the 4 middle-slice edges among the 12 edge slots,
//          0..494 (combinatorial rank)
//   cperm: corner permutation, 0..40319 (factorial rank)
//   eperm: permutation of the 8 U/D edges, 0..40319 (factorial rank)
//   slice2: permutation of the 4 middle-slice edges, 0..23 (factorial rank)
// ---------------------------------------------------------------------------
const FACT: number[] = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const COMB: number[][] = [];
for (let n = 0; n <= 12; n++) {
  COMB.push([]);
  for (let k = 0; k <= 4; k++) {
    COMB[n][k] = k === 0 ? 1 : k > n ? 0 : COMB[n - 1][k - 1] + COMB[n - 1][k];
  }
}

function twistOf(co: number[]): number {
  // Only the first 7 corners: the 8th orientation follows from sum(co) = 0 mod 3.
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function flipOf(eo: number[]): number {
  // Only the first 11 edges: the 12th orientation follows from sum(eo) = 0 mod 2.
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
// Combinatorial (colex) rank of the 4 slots holding slice edges (ep >= 8),
// counted so the solved slots (8, 9, 10, 11) rank 0: the coordinate of a
// solved cube must be 0 for the pruning tables to root at the solved state.
function sliceOf(ep: number[]): number {
  let rank = 0;
  let k = 1;
  for (let i = 0; i < 12; i++) {
    if (ep[i] >= 8) {
      rank += COMB[i][k];
      k++;
    }
  }
  return 494 - rank;
}
// Factorial rank of a permutation (array of distinct values 0..n-1).
function permRank(a: number[]): number {
  let rank = 0;
  const n = a.length;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) smaller++;
    rank += smaller * FACT[n - 1 - i];
  }
  return rank;
}
function cpermOf(cp: number[]): number { return permRank(cp); }
function epermOf(ep: number[]): number { return permRank(ep.slice(0, 8)); }
function slice2Of(ep: number[]): number {
  return permRank([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8]);
}
// Inverse of permRank: the permutation of 0..n-1 with the given rank.
function permUnrank(rank: number, n: number): number[] {
  const pool = [];
  for (let i = 0; i < n; i++) pool.push(i);
  const out = new Array<number>(n);
  let r = rank;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (r / f) | 0;
    r -= q * f;
    out[i] = pool.splice(q, 1)[0];
  }
  return out;
}
// Inverse of sliceOf: the edge permutation with slice edges at the ranked
// slots and the other edges in order at the remaining slots.
function sliceUnrank(rank: number): number[] {
  const slots: number[] = [];
  let r = 494 - rank;
  let k = 4;
  for (let i = 11; i >= 0; i--) {
    if (k > 0 && r >= COMB[i][k]) {
      r -= COMB[i][k];
      slots.push(i);
      k--;
    }
  }
  slots.reverse();
  const ep = new Array<number>(12);
  let s = 0;
  let u = 0;
  for (let i = 0; i < 12; i++) {
    if (s < 4 && slots[s] === i) {
      ep[i] = 8 + s;
      s++;
    } else {
      ep[i] = u;
      u++;
    }
  }
  return ep;
}

// ---------------------------------------------------------------------------
// Move tables, generated at runtime (nothing is stored in the repository).
// twistMove[t*18+m], flipMove[f*18+m], sliceMove[s*18+m] over all 18 moves;
// cpermMove[c*10+mi], epermMove[e*10+mi], slice2Move[s*10+mi] over the 10
// phase-2 moves only. Phase-2 moves (face*3+power): U,U2,U',D,D2,D',R2,L2,F2,B2.
// ---------------------------------------------------------------------------
const P2_MOVES: number[] = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2_FACE: number[] = P2_MOVES.map((m) => (m / 3) | 0);

let twistMove: Int16Array;
let flipMove: Int16Array;
let sliceMove: Int16Array;
let cpermMove: Int32Array;
let epermMove: Int32Array;
let slice2Move: Int16Array;

// Apply move m to the (cp, co) pair only, using scratch arrays.
function applyMoveCorners(cp: number[], co: number[], m: number): void {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  const bp = BASIC_CP[face];
  const bc = BASIC_CO[face];
  for (let k = 0; k < times; k++) {
    const ncp = new Array<number>(8);
    const nco = new Array<number>(8);
    for (let i = 0; i < 8; i++) {
      ncp[i] = cp[bp[i]];
      nco[i] = (co[bp[i]] + bc[i]) % 3;
    }
    for (let i = 0; i < 8; i++) {
      cp[i] = ncp[i];
      co[i] = nco[i];
    }
  }
}
function applyMoveEdges(ep: number[], eo: number[], m: number): void {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  const be = BASIC_EP[face];
  const bo = BASIC_EO[face];
  for (let k = 0; k < times; k++) {
    const nep = new Array<number>(12);
    const neo = new Array<number>(12);
    for (let i = 0; i < 12; i++) {
      nep[i] = ep[be[i]];
      neo[i] = (eo[be[i]] + bo[i]) % 2;
    }
    for (let i = 0; i < 12; i++) {
      ep[i] = nep[i];
      eo[i] = neo[i];
    }
  }
}

function buildMoveTables(): void {
  twistMove = new Int16Array(2187 * 18);
  flipMove = new Int16Array(2048 * 18);
  sliceMove = new Int16Array(495 * 18);
  cpermMove = new Int32Array(40320 * 10);
  epermMove = new Int32Array(40320 * 10);
  slice2Move = new Int16Array(24 * 10);
  // twist: state with the given corner orientation, identity corners.
  // The 8th corner's orientation follows from the other seven.
  for (let t = 0; t < 2187; t++) {
    let r = t;
    const co0 = new Array<number>(8);
    let sum = 0;
    for (let i = 6; i >= 0; i--) {
      co0[i] = r % 3;
      sum += co0[i];
      r = (r / 3) | 0;
    }
    co0[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const cp = [0, 1, 2, 3, 4, 5, 6, 7];
      const co = co0.slice();
      applyMoveCorners(cp, co, m);
      twistMove[t * 18 + m] = twistOf(co);
    }
  }
  // flip: state with the given edge orientation, identity edges.
  // The 12th edge's orientation follows from the other eleven.
  for (let f = 0; f < 2048; f++) {
    const eo0 = new Array<number>(12);
    let sum = 0;
    for (let i = 0; i < 11; i++) {
      eo0[i] = (f >> (10 - i)) & 1;
      sum += eo0[i];
    }
    eo0[11] = sum % 2;
    for (let m = 0; m < 18; m++) {
      const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      const eo = eo0.slice();
      applyMoveEdges(ep, eo, m);
      flipMove[f * 18 + m] = flipOf(eo);
    }
  }
  // slice: state with slice edges at the ranked slots, others in order.
  for (let s = 0; s < 495; s++) {
    const ep0 = sliceUnrank(s);
    for (let m = 0; m < 18; m++) {
      const ep = ep0.slice();
      const eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      applyMoveEdges(ep, eo, m);
      sliceMove[s * 18 + m] = sliceOf(ep);
    }
  }
  // phase-2 tables: corner / U-D edge / slice-edge permutations.
  for (let c = 0; c < 40320; c++) {
    const cp0 = permUnrank(c, 8);
    for (let mi = 0; mi < 10; mi++) {
      const cp = cp0.slice();
      const co = [0, 0, 0, 0, 0, 0, 0, 0];
      applyMoveCorners(cp, co, P2_MOVES[mi]);
      cpermMove[c * 10 + mi] = cpermOf(cp);
    }
  }
  for (let e = 0; e < 40320; e++) {
    const ep0 = permUnrank(e, 8).concat([8, 9, 10, 11]);
    for (let mi = 0; mi < 10; mi++) {
      const ep = ep0.slice();
      const eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      applyMoveEdges(ep, eo, P2_MOVES[mi]);
      epermMove[e * 10 + mi] = epermOf(ep);
    }
  }
  for (let s = 0; s < 24; s++) {
    const ep0 = [0, 1, 2, 3, 4, 5, 6, 7].concat(permUnrank(s, 4).map((v) => v + 8));
    for (let mi = 0; mi < 10; mi++) {
      const ep = ep0.slice();
      const eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      applyMoveEdges(ep, eo, P2_MOVES[mi]);
      slice2Move[s * 10 + mi] = slice2Of(ep);
    }
  }
}

// ---------------------------------------------------------------------------
// Pruning tables, generated at runtime by breadth-first search.
//   twistSlicePrun[twist*495 + slice], flipSlicePrun[flip*495 + slice],
//   twistFlipPrun[twist*2048 + flip]:
//     phase-1 distance lower bounds (0 = in the phase-2 subgroup H).
//   cpermSlicePrun[cperm*24 + slice2], epermSlicePrun[eperm*24 + slice2]:
//     phase-2 distance lower bounds.
// ---------------------------------------------------------------------------
let twistSlicePrun: Uint8Array;
let flipSlicePrun: Uint8Array;
let twistFlipPrun: Uint8Array;
let cpermSlicePrun: Uint8Array;
let epermSlicePrun: Uint8Array;

// BFS over a product of two coordinates. moveA[a*nMoves+m] and
// moveB[b*nMoves+m] give the transitions; returns depths (255 = unvisited,
// replaced by a large value afterwards, though every state is reachable).
function bfsPair(sizeA: number, sizeB: number, moveA: Int16Array | Int32Array, moveB: Int16Array | Int32Array, nMoves: number): Uint8Array {
  const n = sizeA * sizeB;
  const dist = new Uint8Array(n);
  dist.fill(255);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  dist[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const d = dist[cur];
    const a = (cur / sizeB) | 0;
    const b = cur - a * sizeB;
    const baseA = a * nMoves;
    const baseB = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const nxt = moveA[baseA + m] * sizeB + moveB[baseB + m];
      if (dist[nxt] === 255) {
        dist[nxt] = d + 1;
        queue[tail++] = nxt;
      }
    }
  }
  return dist;
}

function buildPruningTables(): void {
  twistSlicePrun = bfsPair(2187, 495, twistMove, sliceMove, 18);
  flipSlicePrun = bfsPair(2048, 495, flipMove, sliceMove, 18);
  twistFlipPrun = bfsPair(2187, 2048, twistMove, flipMove, 18);
  cpermSlicePrun = bfsPair(40320, 24, cpermMove, slice2Move, 10);
  epermSlicePrun = bfsPair(40320, 24, epermMove, slice2Move, 10);
}

// ---------------------------------------------------------------------------
// Search. Shared mutable state per search call; node counts are the only
// budget, so two runs on the same input produce identical output.
// ---------------------------------------------------------------------------
let nodesUsed = 0;
let nodeLimit = 0;
let searchAborted = false;
let foundMoves: number[] | null = null;
// Phase-2 attempts per phase-1 depth level. A failed phase-2 attempt does
// not end the level: the search goes on looking for other phase-1 paths,
// but the cap keeps one level from spending everything on phase-2 tries.
let p2Attempts = 0;
const P2_ATTEMPT_CAP = 10000;

function opposite(face: number, other: number): boolean {
  return face + 3 === other || other + 3 === face;
}

// Phase-2 depth-first search (IDA*). Coordinates (cp, ep, sl) of a cube in H,
// path[0..depth) holds the moves so far. Returns true when a solution of
// length <= limit is found (foundMoves is set to the phase-2 moves).
function dfs2(cp: number, ep: number, sl: number, depth: number, limit: number, lastFace: number, path: number[]): boolean {
  const h = Math.max(cpermSlicePrun[cp * 24 + sl], epermSlicePrun[ep * 24 + sl]);
  if (h === 0) {
    foundMoves = path.slice(0, depth);
    return true;
  }
  if (depth === limit || depth + h > limit) return false;
  for (let mi = 0; mi < 10; mi++) {
    const face = P2_FACE[mi];
    if (face === lastFace) continue;
    if (lastFace >= 0 && opposite(face, lastFace) && face < lastFace) continue;
    nodesUsed++;
    if (nodesUsed > nodeLimit) {
      searchAborted = true;
      return false;
    }
    path[depth] = P2_MOVES[mi];
    if (dfs2(cpermMove[cp * 10 + mi], epermMove[ep * 10 + mi], slice2Move[sl * 10 + mi], depth + 1, limit, face, path)) return true;
    if (searchAborted) return false;
  }
  return false;
}

// Phase-1 depth-first search (IDA*). Coordinates (tw, fl, sl) of the cube;
// path[0..depth) holds the phase-1 moves so far. Whenever the coordinates
// reach H, phase 2 is tried with the remaining length. Returns true when a
// complete solution of length <= target is found.
function dfs1(
  tw: number, fl: number, sl: number, depth: number, d1limit: number, lastFace: number,
  path: number[], target: number, startCube: Cubie,
): boolean {
  const h = Math.max(
    twistSlicePrun[tw * 495 + sl],
    flipSlicePrun[fl * 495 + sl],
    twistFlipPrun[tw * 2048 + fl],
  );
  if (h === 0) {
    // Phase-1 solved: build the phase-2 start coordinates and search.
    const c: Cubie = { cp: startCube.cp.slice(), co: startCube.co.slice(), ep: startCube.ep.slice(), eo: startCube.eo.slice() };
    for (let i = 0; i < depth; i++) applyMove(c, path[i]);
    const p2path = new Array<number>(target);
    foundMoves = null;
    p2Attempts++;
    if (dfs2(cpermOf(c.cp), epermOf(c.ep), slice2Of(c.ep), 0, target - depth, -1, p2path)) {
      foundMoves = path.slice(0, depth).concat(foundMoves as number[]);
      return true;
    }
    if (searchAborted) return false;
    if (p2Attempts >= P2_ATTEMPT_CAP) return false;
    // Phase 2 failed here: keep searching phase 1 from this state instead
    // of abandoning the whole d1 level (fall through to the move loop).
  }
  if (depth === d1limit || depth + h > d1limit) return false;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && opposite(face, lastFace) && face < lastFace) continue;
    nodesUsed++;
    if (nodesUsed > nodeLimit) {
      searchAborted = true;
      return false;
    }
    path[depth] = m;
    if (dfs1(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], depth + 1, d1limit, face, path, target, startCube)) return true;
    if (searchAborted) return false;
  }
  return false;
}

const MAX_D1 = 13;

interface SearchOutcome { moves: number[] | null; nodes: number; completed: boolean; }

// Search for any solution of length <= target, within the node budget.
// Enumerates phase-1 depths from the lower bound upward; stops at the first
// complete solution found.
function searchCube(cube: Cubie, target: number, budget: number): SearchOutcome {
  nodesUsed = 0;
  nodeLimit = budget;
  searchAborted = false;
  foundMoves = null;
  const tw0 = twistOf(cube.co);
  const fl0 = flipOf(cube.eo);
  const sl0 = sliceOf(cube.ep);
  const h0 = Math.max(
    twistSlicePrun[tw0 * 495 + sl0],
    flipSlicePrun[fl0 * 495 + sl0],
    twistFlipPrun[tw0 * 2048 + fl0],
  );
  const maxD1 = Math.min(target, MAX_D1);
  const path = new Array<number>(target);
  for (let d1 = h0; d1 <= maxD1; d1++) {
    p2Attempts = 0;
    if (dfs1(tw0, fl0, sl0, 0, d1, -1, path, target, cube)) break;
    if (searchAborted) break;
  }
  return { moves: foundMoves, nodes: nodesUsed, completed: !searchAborted };
}

// ---------------------------------------------------------------------------
// Per-cube driver: first find any solution of at most 22 moves, then keep
// shortening it (target = best - 1) while the cube's node share lasts.
// Unused budget rolls to the later cubes: each cube gets an equal share of
// whatever budget is left when its turn comes.
// ---------------------------------------------------------------------------
const FIRST_TARGET = 22;
const TOTAL_NODE_BUDGET = 320000000;

function solveCube(cube: Cubie, budget: number): { moves: number[] | null; nodes: number } {
  let best: number[] | null = null;
  let used = 0;
  let target = FIRST_TARGET;
  const tw0 = twistOf(cube.co);
  const fl0 = flipOf(cube.eo);
  const sl0 = sliceOf(cube.ep);
  const lowerBound = Math.max(
    twistSlicePrun[tw0 * 495 + sl0],
    flipSlicePrun[fl0 * 495 + sl0],
    twistFlipPrun[tw0 * 2048 + fl0],
  );
  for (;;) {
    if (used >= budget) break;
    const r = searchCube(cube, target, budget - used);
    used += r.nodes;
    if (r.moves !== null && (best === null || r.moves.length < best.length)) best = r.moves;
    if (!r.completed) break; // node budget ran out; keep the best so far
    if (r.moves === null) break; // exhaustive: no solution of length <= target
    if (best !== null && best.length <= lowerBound) break; // cannot improve
    if (best === null) break;
    target = best.length - 1;
  }
  if (best === null) {
    // Last resort: one wider search with whatever budget is left.
    if (used < budget) {
      const r = searchCube(cube, 26, budget - used);
      used += r.nodes;
      if (r.moves !== null) best = r.moves;
    }
  }
  return { moves: best, nodes: used };
}

// ---------------------------------------------------------------------------
// Entry point.
// ---------------------------------------------------------------------------
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

buildMoveTables();
buildPruningTables();

const ids = readdirSync(INPUT_DIR).sort();
let budgetLeft = TOTAL_NODE_BUDGET;
for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const cube = fromFacelets(readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim());
  const share = Math.floor(budgetLeft / (ids.length - k));
  let moves: number[] | null = null;
  let spent = 0;
  if (cube !== null) {
    // Try the three phase-1 axes (U/D, then L/R, then F/B), keeping the
    // shortest solution. Axis 0 gets half the cube's share; the other axes
    // split what is left. Extra axes are skipped once the best is already
    // short (18 or fewer moves is within a few of par, 14 to 16).
    let remaining = share;
    for (let axis = 0; axis < 3; axis++) {
      if (axis > 0 && moves !== null && moves.length <= 18) break;
      if (remaining <= 0) break;
      // v3: the three axes are symmetric, so they split the cube's share
      // equally (was: axis 0 half, the others a quarter each). Measured on
      // the practice set: 711,750 (was 704,756), i003 17 -> 16 moves.
      const axisBudget = axis === 2 ? remaining : Math.floor(share / 3);
      if (axisBudget <= 0) break;
      const rotated = rotateCube(cube, axis);
      if (rotated === null) continue;
      const r = solveCube(rotated, axisBudget);
      spent += r.nodes;
      remaining -= r.nodes;
      if (r.moves !== null) {
        const back = mapMovesBack(r.moves, axis);
        if (moves === null || back.length < moves.length) moves = back;
      }
    }
    // Charge only what was used: the rest rolls to the later cubes.
    budgetLeft -= spent;
  }
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}
