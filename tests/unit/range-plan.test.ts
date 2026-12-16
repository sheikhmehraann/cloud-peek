import { describe, expect, it } from "vitest";
import { parseContentRange, planRangeChunks } from "@/lib/media/range-plan";

describe("byte range planning", () => {
  it("parses an upstream content-range header", () => {
    expect(parseContentRange("bytes 0-499/1234")).toEqual({ start: 0, end: 499, total: 1234 });
    expect(parseContentRange("bytes 1000-1999/2000")).toEqual({ start: 1000, end: 1999, total: 2000 });
  });

  it("rejects malformed or impossible ranges", () => {
    expect(parseContentRange(null)).toBeNull();
    expect(parseContentRange("bytes */1234")).toBeNull();
    expect(parseContentRange("bytes 20-10/100")).toBeNull();
    expect(parseContentRange("bytes 0-100/100")).toBeNull();
    expect(parseContentRange("bytes -1-10/100")).toBeNull();
  });

  it("splits a range into contiguous chunks that cover every byte once", () => {
    const chunks = planRangeChunks(0, 1_048_575, 512 * 1024);
    expect(chunks).toEqual([
      { start: 0, end: 524_287 },
      { start: 524_288, end: 1_048_575 },
    ]);
    for (let index = 1; index < chunks.length; index++) {
      expect(chunks[index].start).toBe(chunks[index - 1].end + 1);
    }
  });

  it("supports a short first chunk for an already-open connection", () => {
    const chunks = planRangeChunks(100, 399, 100, 50);
    expect(chunks).toEqual([
      { start: 100, end: 149 },
      { start: 150, end: 249 },
      { start: 250, end: 349 },
      { start: 350, end: 399 },
    ]);
  });

  it("returns a single chunk when the remaining range is shorter than a chunk", () => {
    expect(planRangeChunks(10, 20, 1024)).toEqual([{ start: 10, end: 20 }]);
    expect(planRangeChunks(0, 9, 10, 3)).toEqual([
      { start: 0, end: 2 },
      { start: 3, end: 9 },
    ]);
  });

  it("handles invalid input without throwing", () => {
    expect(planRangeChunks(0, 10, 0)).toEqual([]);
    expect(planRangeChunks(10, 0, 10)).toEqual([]);
    expect(planRangeChunks(-1, 10, 10)).toEqual([]);
  });
});
