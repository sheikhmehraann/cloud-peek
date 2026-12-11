import { describe, expect, it } from "vitest";
import { decodeMediaKey, encodeMediaKey, stableId } from "@/lib/media/id";

describe("media keys", () => {
  it("round-trips Unicode provider and item ids", () => {
    const key = encodeMediaKey("plugin-open-movies", "Amélie / 日本語 ?&#");
    const decoded = decodeMediaKey(key);
    expect(decoded).toEqual({
      providerId: "plugin-open-movies",
      itemId: "Amélie / 日本語 ?&#",
    });
  });

  it("rejects malformed keys", () => {
    expect(decodeMediaKey("")).toBeNull();
    expect(decodeMediaKey("no-separator")).toBeNull();
    expect(decodeMediaKey("BAD~abc")).toBeNull();
    expect(decodeMediaKey("valid~")).toBeNull();
    expect(decodeMediaKey("valid~!!notbase64")).toBeNull();
  });

  it("keeps keys URL-safe", () => {
    const key = encodeMediaKey("internet-archive", "identifier with spaces/slash");
    expect(key).toMatch(/^internet-archive~[A-Za-z0-9_-]+$/);
    expect(encodeURIComponent(key)).toBe(key);
  });

  it("builds stable short ids", () => {
    expect(stableId(["a", "b"])).toBe(stableId(["a", "b"]));
    expect(stableId(["a", "b"])).not.toBe(stableId(["a", "c"]));
    expect(stableId(["a"]).length).toBeLessThanOrEqual(40);
  });

  it("keeps ids distinct when they share a long prefix", () => {
    const identifier = "charlie_chaplin_film_fest";
    const hd = stableId([identifier, `${identifier}_480p.mp4`]);
    const sd = stableId([identifier, `${identifier}_240p.mp4`]);
    expect(hd).not.toBe(sd);
  });
});
