// Verifies the REAL planParts (shared/coalesce.js) preserves exact ordering.
// Run: node --experimental-default-type=module shared/coalesce.test.mjs
import assert from "node:assert/strict";
import { planParts } from "./coalesce.js";

const MIN = 5 * 1024 * 1024;
let passed = 0;

function check(name, sizes, minPartSize) {
  const plan = planParts(sizes, minPartSize);

  // 1. Part numbers are exactly 1, 2, 3, ... in order (deterministic).
  plan.forEach((p, i) => assert.equal(p.partNumber, i + 1, `${name}: part number`));

  // 2. Parts cover every chunk exactly once, contiguous and strictly increasing.
  const reconstructed = [];
  let expectedStart = 0;
  for (const p of plan) {
    assert.equal(p.start, expectedStart, `${name}: contiguous start`);
    assert.ok(p.count > 0, `${name}: non-empty part`);
    for (let i = p.start; i < p.start + p.count; i++) reconstructed.push(i);
    expectedStart += p.count;
  }
  const original = sizes.map((_, i) => i);
  assert.deepEqual(reconstructed, original, `${name}: EXACT byte ordering preserved`);

  // 3. Every non-final part is >= minPartSize; only the last part is final.
  plan.forEach((p, i) => {
    const partBytes = sizes.slice(p.start, p.start + p.count).reduce((a, b) => a + b, 0);
    const isLast = i === plan.length - 1;
    assert.equal(p.isFinal, isLast, `${name}: isFinal only on last`);
    if (!isLast) assert.ok(partBytes >= minPartSize, `${name}: non-final >= min (${partBytes})`);
  });

  passed++;
  console.log(`PASS ${name}: ${sizes.length} chunks -> ${plan.length} parts`);
}

// Realistic: ~250 KB chunks, 5 MiB min -> ~21 chunks/part, last part smaller.
check("realistic-250kb", Array(100).fill(250 * 1024), MIN);
// Each chunk already exceeds the minimum -> one part per chunk.
check("big-chunks", Array(5).fill(6 * 1024 * 1024), MIN);
// Single small chunk -> one final part allowed under 5 MiB.
check("single-small", [1024], MIN);
// Exact-boundary sums with a tiny min to exercise grouping edges.
check("exact-boundary", [4, 4, 2, 10, 1], 10);
// Empty queue -> no parts.
check("empty", [], MIN);

assert.equal(planParts([], MIN).length, 0);
console.log(`\nALL ORDERING TESTS PASSED (${passed} cases)`);
