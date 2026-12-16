/**
 * Pure byte-range planning helpers for the stream proxy. Kept free of
 * server-only imports so range math can be unit-tested directly.
 */

export interface ContentRange {
  start: number;
  end: number;
  total: number;
}

export interface ByteChunk {
  start: number;
  end: number;
}

export const PARALLEL_RANGE_FEATURE = "parallel";
export const DEFAULT_CHUNK_BYTES = 512 * 1024;
export const MAX_PARALLEL_CHUNKS = 40_000;

/** Parse an upstream `Content-Range: bytes start-end/total` header. */
export function parseContentRange(value: string | null): ContentRange | null {
  if (!value) return null;
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(value.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = Number(match[3]);
  if (![start, end, total].every((part) => Number.isSafeInteger(part) && part >= 0)) return null;
  if (end < start || total <= end) return null;
  return { start, end, total };
}

/**
 * Split an inclusive byte range into sequential chunks. The first chunk is
 * allowed to be shorter than the rest when the caller already has a live
 * connection streaming from `start` — pass `firstChunkBytes` for that case.
 */
export function planRangeChunks(
  start: number,
  end: number,
  chunkSize = DEFAULT_CHUNK_BYTES,
  firstChunkBytes = chunkSize,
): ByteChunk[] {
  if (![start, end, chunkSize, firstChunkBytes].every((part) => Number.isSafeInteger(part))) {
    return [];
  }
  if (start < 0 || end < start || chunkSize <= 0 || firstChunkBytes <= 0) return [];
  const chunks: ByteChunk[] = [];
  let cursor = start;
  let size = Math.min(firstChunkBytes, end - start + 1);
  while (cursor <= end) {
    const chunkEnd = Math.min(end, cursor + size - 1);
    chunks.push({ start: cursor, end: chunkEnd });
    cursor = chunkEnd + 1;
    size = chunkSize;
    if (chunks.length >= MAX_PARALLEL_CHUNKS) break;
  }
  return chunks;
}
