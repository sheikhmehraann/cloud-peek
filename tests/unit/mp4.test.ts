import { describe, expect, it } from "vitest";
import { moovBytesOf } from "@/lib/torrent/mp4";

function atom(type: string, size: number): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeUInt32BE(size, 0);
  buffer.write(type, 4, "latin1");
  return buffer;
}

function extendedAtom(type: string, size: number): Buffer {
  const buffer = Buffer.alloc(16);
  buffer.writeUInt32BE(1, 0);
  buffer.write(type, 4, "latin1");
  buffer.writeBigUInt64BE(BigInt(size), 8);
  return buffer;
}

describe("MP4 moov detection", () => {
  it("reads a fast-start moov size", () => {
    const sample = Buffer.concat([
      atom("ftyp", 32),
      Buffer.alloc(24),
      atom("moov", 2_885_552),
      Buffer.alloc(64),
    ]);
    expect(moovBytesOf(sample)).toBe(2_885_552);
  });

  it("reads an extended 64-bit moov size", () => {
    const sample = Buffer.concat([
      atom("ftyp", 24),
      Buffer.alloc(16),
      extendedAtom("moov", 9_000_000_000),
      Buffer.alloc(32),
    ]);
    expect(moovBytesOf(sample)).toBe(9_000_000_000);
  });

  it("returns null when the index sits after mdat", () => {
    const sample = Buffer.concat([atom("ftyp", 24), Buffer.alloc(16), atom("mdat", 1_000_000)]);
    expect(moovBytesOf(sample)).toBeNull();
  });

  it("returns null for truncated or unknown data", () => {
    expect(moovBytesOf(Buffer.alloc(0))).toBeNull();
    expect(moovBytesOf(Buffer.from("not an mp4 file"))).toBeNull();
  });
});
