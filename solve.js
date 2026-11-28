// A fast drop-in for makefun-diff 1.0.0.
//
// The answer this module returns for { old, new } is make.fun's own patch
// of the two texts, exactly as the kit's RULES.txt states it:
//
//   * A text is cut into lines after every "\n" (the only separator; a
//     "\r" stays part of its line). A last line without "\n" is a line too,
//     and the empty text has no lines at all. Two lines are equal only
//     when they are the same code units, newline or its absence included.
//   * The shared lines at the start are kept, then the shared lines at
//     the end of what is left. Between them Myers's greedy search runs:
//     for d = 0, 1, 2, ... edits and each diagonal k = x - y from -d to d
//     in steps of 2, the furthest point a path of d edits reaches on k is
//     one old line past the furthest (d-1) point on k - 1 (a deletion) or
//     one new line past the furthest (d-1) point on k + 1 (an insertion),
//     whichever lies further into the old text, the deletion when both
//     reach the same point; a move past the end of either text is no
//     candidate, no edge diagonal is pruned, and from that point the path
//     follows every run of lines equal in both as far as it goes. The
//     first path to reach the ends of both texts is the script.
//   * The patch starts with "makefun-diff/1 old=N new=M hunks=H
//     deleted=D inserted=I", then one hunk per group of change runs:
//     "@ os ol ns nl" (os one more than the old lines before the hunk,
//     ol the old lines it covers, ns and nl the same in the new text),
//     then one line per line it covers: "=" and the line when kept, "-"
//     when deleted, "+" when inserted. Each run of changes lists its
//     deletions before its insertions and shows up to 3 kept lines before
//     and after it; two runs at most 6 kept lines apart share a hunk.
//     A line that ends its text with no newline is written with one and
//     followed by a line "%". Identical texts are the first line alone.
//
// Speed comes from doing the same work with cheaper shapes: lines are
// interned to small integers once (so every later comparison is one
// integer compare), the search keeps its furthest-reached x per diagonal
// in one flat Int32Array (row d starts at offset d*d, so backtracking
// needs no linked history at all), and the hot loops allocate nothing.

const KEEP = 0;
const DEL = 1;
const INS = 2;
const CONTEXT = 3;

/**
 * Split a text into its lines, interning each distinct line to an id.
 * The line strings go into `strs` (for rendering) and the ids are
 * returned in a fresh Int32Array, sized from the split itself so no
 * intermediate array is built and copied.
 */
function splitLines(text, table, strs) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const ids = new Int32Array(last + (parts[last] !== '' ? 1 : 0));
  let at = 0;
  for (let i = 0; i < last; i++) {
    const line = parts[i] + '\n';
    let id = table.get(line);
    if (id === undefined) {
      id = table.size;
      table.set(line, id);
    }
    strs.push(line);
    ids[at++] = id;
  }
  if (parts[last] !== '') {
    const line = parts[last];
    let id = table.get(line);
    if (id === undefined) {
      id = table.size;
      table.set(line, id);
    }
    strs.push(line);
    ids[at++] = id;
  }
  return ids;
}

/**
 * Myers's greedy search over the middle region A[0..n), B[0..m), both
 * Int32Arrays of interned line ids. Returns the edit distance together
 * with the flat history: row d lives at offsets d*d .. d*d + 2d, entry
 * k + d holding the furthest old-lines-consumed x on diagonal k after
 * its snake (DEAD when that diagonal died), so backtracking can replay
 * every choice the forward pass made.
 *
 * A dead diagonal is stored as DEAD, a value no real x can reach, so
 * each candidate needs only one comparison to prove itself: a deletion
 * needs an old line left to delete (x < n), an insertion a new line
 * left to insert (y < m). The forward pass only needs the furthest x,
 * so the tie between a deletion and an insertion reaching one point is
 * settled by taking the larger of the two candidates, the deletion
 * winning the tie because it is considered first.
 */
const DEAD = 0x7fffffff;

/**
 * One scratch history buffer, reused across calls: a search rewrites
 * every row it reads before it reads it (row 0 first, then each row
 * from the row before), so no entry of an earlier call is ever read.
 * It holds no case data between calls, only the allocation itself.
 */
let scratch = null;

function search(A, B, n, m) {
  let vs = scratch !== null ? scratch : new Int32Array(1024);
  const grow = (need) => {
    if (need <= vs.length) return;
    let size = vs.length;
    while (size < need) size *= 2;
    const next = new Int32Array(size);
    next.set(vs);
    vs = next;
  };
  // d = 0: the single diagonal k = 0, snaking from (0, 0). The snake
  // needs only the x bound: past the end of the new text B[y] reads
  // undefined, which no line id equals, so it stops on its own.
  let x = 0;
  let y = 0;
  while (x < n && A[x] === B[y]) {
    x++;
    y++;
  }
  vs[0] = x;
  if (x === n && y === m) {
    scratch = vs;
    return { dist: 0, vs };
  }
  // Only diagonal n - m can ever reach (n, m), so the search ends
  // when that diagonal's furthest x reaches n. Checking it once per
  // row, after the row is complete, is the same as checking every
  // diagonal as it is written: no other diagonal can reach the end.
  const kEnd = n - m;
  const kAbs = kEnd < 0 ? -kEnd : kEnd;
  for (let d = 1; ; d++) {
    grow((d + 1) * (d + 1));
    const row = d * d;
    const prev = (d - 1) * (d - 1);
    // The two edge diagonals have one candidate each: k = -d can only
    // insert (from diagonal -d + 1, the first entry of the previous
    // row) and k = d can only delete (from diagonal d - 1, its last
    // entry). The diagonals between them have both candidates in range,
    // so the inner loop below needs no range checks at all, only the
    // one comparison each that proves the move has a line left to take.
    // All three index cursors advance by 2 per diagonal.
    let x = DEAD;
    let y = 0;
    {
      const pv = vs[prev];
      if (pv + d - 1 < m) {
        x = pv;
        y = pv + d;
        while (x < n && A[x] === B[y]) {
          x++;
          y++;
        }
      }
      vs[row] = x;
    }
    let delIdx = prev;
    let insIdx = prev + 2;
    let putIdx = row + 2;
    for (let k = -d + 2; k <= d - 2; k += 2) {
      const pvDel = vs[delIdx];
      const pvIns = vs[insIdx];
      const byDel = pvDel < n ? pvDel + 1 : -2;
      const byIns = pvIns - k - 1 < m ? pvIns : -2;
      const best = byDel >= byIns ? byDel : byIns;
      if (best < 0) {
        vs[putIdx] = DEAD;
      } else {
        x = best;
        y = x - k;
        while (x < n && A[x] === B[y]) {
          x++;
          y++;
        }
        vs[putIdx] = x;
      }
      delIdx += 2;
      insIdx += 2;
      putIdx += 2;
    }
    {
      const pv = vs[prev + 2 * d - 2];
      if (pv < n) {
        x = pv + 1;
        y = x - d;
        while (x < n && A[x] === B[y]) {
          x++;
          y++;
        }
      } else {
        x = DEAD;
      }
      vs[row + 2 * d] = x;
    }
    if (d >= kAbs && (d - kEnd) % 2 === 0 && vs[row + kEnd + d] === n) {
      scratch = vs;
      return { dist: d, vs };
    }
  }
}

/**
 * Replay the search backwards from (n, m) and collect the edit script
 * as runs of { kind, count } in order. The segments are gathered
 * backwards (one edit plus its snake per d) and then merged forwards.
 */
function script(A, B, n, m, dist, vs) {
  const kinds = [];
  const counts = [];
  let x = n;
  let y = m;
  for (let d = dist; d >= 1; d--) {
    const k = x - y;
    const prev = (d - 1) * (d - 1);
    const lo = -(d - 1);
    const hi = d - 1;
    // Replay the forward choice at (d, k): deletion wins the tie.
    let delX = -2;
    let delPrev = -1;
    if (k - 1 >= lo) {
      const pv = vs[prev + (k - 1) + (d - 1)];
      if (pv >= 0 && pv < n) {
        delPrev = pv;
        delX = pv + 1;
      }
    }
    let insX = -2;
    let insPrev = -1;
    if (k + 1 <= hi) {
      const pv = vs[prev + (k + 1) + (d - 1)];
      if (pv >= 0 && pv - (k + 1) < m) {
        insPrev = pv;
        insX = pv;
      }
    }
    const isDel = delX >= insX;
    const preX = isDel ? delX : insX;
    const kept = x - preX;
    if (kept > 0) {
      kinds.push(KEEP);
      counts.push(kept);
    }
    if (isDel) {
      kinds.push(DEL);
      counts.push(1);
      x = delPrev;
      y = delPrev - (k - 1);
    } else {
      kinds.push(INS);
      counts.push(1);
      x = insPrev;
      y = insPrev - (k + 1);
    }
  }
  if (x > 0) {
    kinds.push(KEEP);
    counts.push(x);
  }
  // Forward order, merging neighbouring runs of one kind.
  const runs = [];
  for (let i = kinds.length - 1; i >= 0; i--) {
    const kind = kinds[i];
    const count = counts[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  }
  return runs;
}

/** One patch line: op, the line, a newline, and "%" when it had none. */
function emit(out, op, line) {
  if (line.charCodeAt(line.length - 1) === 10) out.push(op + line);
  else out.push(op + line + '\n%\n');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const table = new Map();
  const oldStrs = [];
  const newStrs = [];
  const A = splitLines(input.old, table, oldStrs);
  const B = splitLines(input.new, table, newStrs);
  const n = A.length;
  const m = B.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;

  const midN = n - prefix - suffix;
  const midM = m - prefix - suffix;
  const midA = A.subarray(prefix, n - suffix);
  const midB = B.subarray(prefix, m - suffix);
  const { dist, vs } = search(midA, midB, midN, midM);
  const midRuns = script(midA, midB, midN, midM, dist, vs);

  // The full runs, prefix and suffix keeps included.
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  for (const r of midRuns) runs.push(r);
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between
  // two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [kind, count] of runs) {
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DEL) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) emit(out, '=', oldStrs[at]);
      for (let i = 0; i < c.dels; i++) emit(out, '-', oldStrs[c.o + i]);
      for (let i = 0; i < c.ins; i++) emit(out, '+', newStrs[c.p + i]);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) emit(out, '=', oldStrs[at]);
  }
  return out.join('');
}
