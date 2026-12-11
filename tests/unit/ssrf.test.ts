import { describe, expect, it } from "vitest";
import {
  assertPublicHttpUrl,
  hostMatchesAllowlist,
  isPrivateIp,
  UnsafeUrlError,
} from "@/lib/net/ssrf";

describe("SSRF guard", () => {
  it("classifies private, loopback and metadata IPv4 ranges", () => {
    expect(isPrivateIp("127.0.0.1")).toBe(true);
    expect(isPrivateIp("10.0.0.5")).toBe(true);
    expect(isPrivateIp("172.16.4.2")).toBe(true);
    expect(isPrivateIp("192.168.1.1")).toBe(true);
    expect(isPrivateIp("169.254.169.254")).toBe(true);
    expect(isPrivateIp("100.64.0.1")).toBe(true);
    expect(isPrivateIp("0.0.0.0")).toBe(true);
    expect(isPrivateIp("8.8.8.8")).toBe(false);
    expect(isPrivateIp("1.1.1.1")).toBe(false);
  });

  it("classifies special IPv6 ranges", () => {
    expect(isPrivateIp("::1")).toBe(true);
    expect(isPrivateIp("fd00::1")).toBe(true);
    expect(isPrivateIp("fe80::1")).toBe(true);
    expect(isPrivateIp("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateIp("2001:4860:4860::8888")).toBe(false);
  });

  it("rejects local and non-HTTP URLs", async () => {
    await expect(assertPublicHttpUrl("http://localhost:3000")).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
    await expect(assertPublicHttpUrl("http://127.0.0.1/x")).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
    await expect(assertPublicHttpUrl("file:///etc/passwd")).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
    await expect(assertPublicHttpUrl("http://[::1]/x")).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(assertPublicHttpUrl("http://user:pass@example.com/x")).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
    await expect(assertPublicHttpUrl("http://example.com:8080/x")).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
  });

  it("enforces provider domain allowlists", async () => {
    await expect(
      assertPublicHttpUrl("https://evil.example/x", ["archive.org"]),
    ).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(assertPublicHttpUrl("https://8.8.8.8/x")).resolves.toBeTruthy();
  });

  it("matches allowlisted domains and subdomains", () => {
    expect(hostMatchesAllowlist("archive.org", ["archive.org"])).toBe(true);
    expect(hostMatchesAllowlist("cdn.archive.org", ["archive.org"])).toBe(true);
    expect(hostMatchesAllowlist("archive.org.evil.com", ["archive.org"])).toBe(false);
    expect(hostMatchesAllowlist("sub.example.com", ["*.example.com"])).toBe(true);
    expect(hostMatchesAllowlist("example.com", ["*.example.com"])).toBe(false);
    expect(hostMatchesAllowlist("example.com", [])).toBe(true);
  });
});
