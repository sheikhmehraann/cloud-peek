/**
 * Parse the size of the MP4 `moov` atom from the first bytes of a file.
 *
 * A browser cannot decode an MP4 until it has downloaded the whole `moov`
 * atom. Fast-start files put it right after `ftyp`, so a few megabytes are
 * enough; non-fast-start files put it after `mdat` at the end, which needs a
 * range request for the tail first. Knowing the size and position lets the
 * source ranker predict how long a release will take to start on a measured
 * swarm speed.
 */
export function moovBytesOf(sample: Buffer): number | null {
  let offset = 0;
  while (offset + 8 <= sample.length) {
    const size = sample.readUInt32BE(offset);
    const type = sample.toString("latin1", offset + 4, offset + 8);
    if (type === "moov") {
      if (size === 1) {
        if (offset + 16 > sample.length) return null;
        const extended = sample.readBigUInt64BE(offset + 8);
        return extended > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(extended);
      }
      return size >= 8 ? size : null;
    }
    if (size < 8) return null;
    // Only leading metadata atoms are expected before `moov` in a fast-start
    // file. Anything else (usually `mdat`) means the index is at the end.
    if (type !== "ftyp" && type !== "free" && type !== "wide" && type !== "skip") {
      return null;
    }
    offset += size;
  }
  return null;
}
