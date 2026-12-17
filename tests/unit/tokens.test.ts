import { describe, expect, it } from "vitest";
import {
  proxiedUrl,
  signMediaToken,
  verifyMediaToken,
} from "@/lib/media/tokens";

describe("media tokens", () => {
  const url = "https://archive.org/download/test/test.mp4";

  it("round-trips a stream token", () => {
    const token = signMediaToken(url, "internet-archive", "stream", 3600, ["archive.org"]);
    const result = verifyMediaToken(token, "stream");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.u).toBe(url);
      expect(result.payload.p).toBe("internet-archive");
      expect(result.payload.h).toEqual(["archive.org"]);
    }
  });

  it("rejects a tampered payload", () => {
    const token = signMediaToken(url, "internet-archive", "stream");
    const [payload, signature] = token.split(".");
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString());
    decoded.u = "https://evil.example/other.mp4";
    const forged = `${Buffer.from(JSON.stringify(decoded)).toString("base64url")}.${signature}`;
    const result = verifyMediaToken(forged);
    expect(result.ok).toBe(false);
  });

  it("rejects the wrong token kind", () => {
    const token = signMediaToken(url, "internet-archive", "subtitle");
    expect(verifyMediaToken(token, "stream").ok).toBe(false);
  });

  it("rejects expired tokens", () => {
    const token = signMediaToken(url, "internet-archive", "stream", -10);
    expect(verifyMediaToken(token).ok).toBe(false);
  });

  it("round-trips upstream headers inside the signature", () => {
    const token = signMediaToken(url, "vidlink", "stream", 3600, [], {
      cookie: "Edge-Cache-Cookie=a:b:c",
      authorization: "Bearer should-be-dropped",
    });
    const result = verifyMediaToken(token, "stream");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.x).toEqual({ cookie: "Edge-Cache-Cookie=a:b:c" });
    }
  });

  it("allows the MovieFox CDN token header", () => {
    const token = signMediaToken(url, "stremio", "stream", 3600, [], {
      referer: "https://mzfi.me/",
      "x-mb-token": "Edge-Cache-Cookie=a:b:c",
    });
    const result = verifyMediaToken(token, "stream");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.x).toEqual({
        referer: "https://mzfi.me/",
        "x-mb-token": "Edge-Cache-Cookie=a:b:c",
      });
    }
  });

  it("rejects a token carrying a disallowed header", () => {
    const token = signMediaToken(url, "vidlink", "stream");
    const [payload, signature] = token.split(".");
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString());
    decoded.x = { authorization: "Bearer forged" };
    const forged = `${Buffer.from(JSON.stringify(decoded)).toString("base64url")}.${signature}`;
    expect(verifyMediaToken(forged).ok).toBe(false);
  });

  it("rejects an oversized expiry", () => {
    const token = signMediaToken(url, "internet-archive", "stream", 60 * 60 * 48);
    expect(verifyMediaToken(token).ok).toBe(false);
  });

  it("creates relative proxy URLs", () => {
    const proxied = proxiedUrl(url, "internet-archive", "stream", ["archive.org"]);
    expect(proxied.startsWith("/api/stream?token=")).toBe(true);
    const token = decodeURIComponent(proxied.split("token=")[1]);
    expect(verifyMediaToken(token, "stream").ok).toBe(true);
  });

  it("rejects malformed tokens", () => {
    expect(verifyMediaToken("").ok).toBe(false);
    expect(verifyMediaToken("a.b").ok).toBe(false);
    expect(verifyMediaToken("not-a-token").ok).toBe(false);
  });

  it("carries only allowlisted proxy features", () => {
    const token = signMediaToken(url, "moviebox", "stream", 3600, [], {}, ["parallel", "bogus"]);
    const result = verifyMediaToken(token, "stream");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.payload.f).toEqual(["parallel"]);
  });

  it("rejects tampered proxy features", () => {
    const token = signMediaToken(url, "moviebox", "stream");
    const [payload, signature] = token.split(".");
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString());
    decoded.f = ["parallel"];
    const forged = `${Buffer.from(JSON.stringify(decoded)).toString("base64url")}.${signature}`;
    expect(verifyMediaToken(forged, "stream").ok).toBe(false);
  });
});
