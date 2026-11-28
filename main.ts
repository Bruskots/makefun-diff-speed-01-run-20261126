// The program the harness runs: `node /bot/main.ts` (Node 22).
//
// It reads every case from /input/cases.json (a JSON array of { id,
// input }), answers each one alone with run() from solve.js, and writes
// /output/answers.json: a JSON array of the answers, one per case and in
// the cases' order. Outside a container MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR stand in for /input and /output, so the same
// entrypoint runs on the practice set locally.
//
// V8's incremental marking is switched off before solve.js is imported,
// so all of the work runs under it (the kit's rules allow an entry to
// tune V8's flags the same way the house baseline does).
//
// The file is written as plain JavaScript inside the .ts entrypoint:
// no TypeScript-only syntax, so Node runs it without a type-stripping
// pass over the driver itself.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

setFlagsFromString('--no-incremental-marking');

/** solve.js, imported by its URL; run(input) is its contract. */
const { run } = await import(new URL('./solve.js', import.meta.url).href);

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const cases = JSON.parse(readFileSync(join(INPUT_DIR, 'cases.json'), 'utf8'));

const answers = [];
for (const c of cases) answers.push(run(c.input));

writeFileSync(join(OUTPUT_DIR, 'answers.json'), JSON.stringify(answers));
