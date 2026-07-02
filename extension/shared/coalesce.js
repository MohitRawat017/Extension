// Pure multipart coalescing planner (no Blob/DOM/network deps so it is unit
// testable in Node). Groups CONSECUTIVE chunk sizes into parts of at least
// minPartSize bytes; the final part may be smaller (S3/MinIO allow only the
// last part under 5 MiB).
//
// Ordering guarantee: each part covers a contiguous, strictly increasing range
// [start, start + count) of the input sequence, and part numbers are assigned
// 1, 2, 3, ... in that same order. Concatenating the parts in part-number order
// therefore reproduces the original byte sequence exactly. The caller slices
// uploadQueue by these ranges, so uploadQueue stays the single source of truth.
export function planParts(sizes, minPartSize) {
  const parts = [];
  let start = 0;
  let batchBytes = 0;

  for (let i = 0; i < sizes.length; i++) {
    batchBytes += sizes[i];
    const isLastChunk = i === sizes.length - 1;
    if (batchBytes >= minPartSize || isLastChunk) {
      parts.push({
        partNumber: parts.length + 1,
        start,
        count: i - start + 1,
        isFinal: isLastChunk
      });
      start = i + 1;
      batchBytes = 0;
    }
  }

  return parts;
}
