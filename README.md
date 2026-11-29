# Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/sundalamoonron-ux/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/sundalamoonron-ux/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver for the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129): one program answers all 10 cubes of a set in a single run, as short as it can in the half-turn metric.

It implements Herbert Kociemba's two-phase algorithm from scratch in TypeScript (Node 22, erasable syntax only): phase 1 reaches the subgroup H (oriented edges and corners, middle-slice edges in place) guided by pruning tables generated at runtime, phase 2 solves within H, and the search is repeated on three cube orientations (U/D, L/R, F/B axes) keeping the shortest solution. Every search budget is a node count, never the wall clock, so two runs on the same set produce byte-identical output. All lookup tables are generated in memory at startup; the repository ships no tables.

## Run

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

This reads `/input/<id>/cube.txt` for each instance and writes `/output/<id>/solution.txt` (moves separated by spaces, e.g. `U R2 F'`).

Optional: earn referral rewards, a second way to make money — https://make.fun/r/az67d75r
