[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Bruskots/makefun-diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Bruskots/makefun-diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# makefun-diff, faster

A fast drop-in for make.fun's own `makefun-diff` 1.0.0: given `{ old, new }`,
two texts, it returns exactly the patch makefun-diff 1.0.0 returns — the
same Myers greedy search (common prefix, then common suffix, deletion
winning the tie against an insertion that reaches the same point), the
same hunking with 3 lines of context, the same `%` marker for a line
that ends its text without a newline — only faster.

The speed comes from doing the same work with cheaper shapes: lines are
interned to small integers once, the search keeps its furthest-reached
point per diagonal in one flat `Int32Array` (row `d` starts at offset
`d*d`, so backtracking needs no linked history), the search history
buffer is reused across cases, and only diagonal `n - m` can ever reach
the end, so termination is checked once per row instead of once per
diagonal.

## Run it

```sh
node main.ts
```

`main.ts` reads every case from `/input/cases.json` (or
`$MAKEFUN_INPUT_DIR/cases.json` outside a container), answers each one
with `run()` from `solve.js`, and writes `/output/answers.json` (or
`$MAKEFUN_OUTPUT_DIR/answers.json`).

## Layout

- `solve.js` — the entry: `run(input)` returns makefun-diff 1.0.0's
  answer for one case's input, as a JSON string.
- `main.ts` — the driver the harness runs.
- `LICENSE` — MIT.
