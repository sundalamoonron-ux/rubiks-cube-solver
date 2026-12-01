# Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/sundalamoonron-ux/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/sundalamoonron-ux/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver for the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129): one program answers all 10 cubes of a set in a single run, as short as it can in the half-turn metric.

It implements Herbert Kociemba's two-phase algorithm from scratch in TypeScript (Node 22, erasable syntax only): phase 1 reaches the subgroup H (oriented edges and corners, middle-slice edges in place) guided by pruning tables generated at runtime, phase 2 solves within H, and the search is repeated on three cube orientations (U/D, L/R, F/B axes) keeping the shortest solution. Phase-1 pruning takes the max of three tables — twist+slice, flip+slice, and twist+flip together — and when phase 1 reaches H but phase 2 fails there, the search keeps looking for other phase-1 paths at the same depth instead of abandoning the level. Every search budget is a node count, never the wall clock, so two runs on the same set produce byte-identical output. All lookup tables are generated in memory at startup; the repository ships no tables.

Practice set (kit): score 711,750, average 18.6 moves (v2: 704,756 / 18.7; v1: 689,073 / 19.0). All 10 instances solved, deterministic across runs, ~22 s wall locally.

## Run

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

This reads `/input/<id>/cube.txt` for each instance and writes `/output/<id>/solution.txt` (moves separated by spaces, e.g. `U R2 F'`).

Optional: earn referral rewards, a second way to make money — https://make.fun/r/az67d75r
