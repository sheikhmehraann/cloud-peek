import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getSessionSecret } from "@/lib/config";
import { PARALLEL_RANGE_FEATURE } from "@/lib/media/range-plan";

export type ProxyKind = "stream" | "subtitle";

export interface MediaTokenPayload {
  v: 1;
  u: string;
  p: string;
  k: ProxyKind;
  exp: number;
  h?: string[];
  /** Upstream request headers (CDN cookies) the proxy must replay. */
  x?: Record<string, string>;
  /** Opt-in proxy behaviours (e.g. parallel byte ranges for slow CDNs). */
  f?: string[];
}

// Only headers an upstream CDN actually needs are carriable; anything else
// (authorization, host, forwarded-*) could be turned into a proxy primitive.
const TOKEN_HEADERS = new Set(["cookie", "user-agent", "referer", "origin", "x-mb-token"]);
const TOKEN_FEATURES = new Set([PARALLEL_RANGE_FEATURE]);

function normaliseHeaders(input: Record<string, string> = {}): Record<string, string> {
  const entries = Object.entries(input)
    .filter(([name, value]) => TOKEN_HEADERS.has(name.toLowerCase()) && typeof value === "string" && value.length > 0)
    .slice(0, TOKEN_HEADERS.size);
  if (entries.length === 0) return {};
  let total = 0;
  const headers: Record<string, string> = {};
  for (const [name, value] of entries) {
    if (value.length > 2048) continue;
    total += name.length + value.length;
    if (total > 4096) break;
    headers[name.toLowerCase()] = value;
  }
  return headers;
}

export type VerifyResult =
  | { ok: true; payload: MediaTokenPayload }
  | { ok: false; reason: string };

function signParts(encodedPayload: string): string {
  return createHmac("sha256", getSessionSecret()).update(encodedPayload).digest("base64url");
}

export function signMediaToken(
  url: string,
  providerId: string,
  kind: ProxyKind,
  ttlSeconds = 4 * 60 * 60,
  allowedHosts: string[] = [],
  upstreamHeaders: Record<string, string> = {},
  features: string[] = [],
): string {
  if (!url || !providerId) throw new Error("URL and provider are required");
  const headers = normaliseHeaders(upstreamHeaders);
  const enabledFeatures = Array.from(new Set(features.filter((feature) => TOKEN_FEATURES.has(feature))));
  const payload: MediaTokenPayload = {
    v: 1,
    u: url,
    p: providerId,
    k: kind,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    ...(allowedHosts.length > 0 ? { h: allowedHosts.slice(0, 20) } : {}),
    ...(Object.keys(headers).length > 0 ? { x: headers } : {}),
    ...(enabledFeatures.length > 0 ? { f: enabledFeatures } : {}),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${encoded}.${signParts(encoded)}`;
}

export function verifyMediaToken(token: string, expectedKind?: ProxyKind): VerifyResult {
  if (!token || token.length > 8192) return { ok: false, reason: "Malformed token" };
  const separator = token.lastIndexOf(".");
  if (separator < 1) return { ok: false, reason: "Malformed token" };
  const encoded = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(encoded) || !/^[A-Za-z0-9_-]+$/.test(signature)) {
    return { ok: false, reason: "Malformed token" };
  }

  const expectedSignature = signParts(encoded);
  const actual = Buffer.from(signature);
  const expected = Buffer.from(expectedSignature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return { ok: false, reason: "Invalid signature" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "Malformed payload" };
  }

  if (!parsed || typeof parsed !== "object") return { ok: false, reason: "Malformed payload" };
  const payload = parsed as Partial<MediaTokenPayload>;
  if (payload.v !== 1) return { ok: false, reason: "Unsupported token version" };
  if (typeof payload.u !== "string" || payload.u.length > 4096) {
    return { ok: false, reason: "Invalid URL" };
  }
  if (typeof payload.p !== "string" || payload.p.length > 100) {
    return { ok: false, reason: "Invalid provider" };
  }
  if (payload.k !== "stream" && payload.k !== "subtitle") {
    return { ok: false, reason: "Invalid token kind" };
  }
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return { ok: false, reason: "Invalid expiry" };
  }
  if (expectedKind && payload.k !== expectedKind) {
    return { ok: false, reason: "Wrong token kind" };
  }
  if (payload.exp * 1000 <= Date.now()) {
    return { ok: false, reason: "Token expired" };
  }
  if (payload.exp * 1000 > Date.now() + 24 * 60 * 60 * 1000) {
    return { ok: false, reason: "Expiry too far in the future" };
  }
  let hosts: string[] | undefined;
  if (payload.h !== undefined) {
    if (
      !Array.isArray(payload.h) ||
      payload.h.length > 20 ||
      payload.h.some(
        (entry) =>
          typeof entry !== "string" ||
          entry.length > 253 ||
          !/^(?:\*\.)?[a-z0-9.-]+$/i.test(entry),
      )
    ) {
      return { ok: false, reason: "Invalid host allowlist" };
    }
    hosts = payload.h;
  }

  let headers: Record<string, string> | undefined;
  if (payload.x !== undefined) {
    if (!payload.x || typeof payload.x !== "object" || Array.isArray(payload.x)) {
      return { ok: false, reason: "Invalid upstream headers" };
    }
    const entries = Object.entries(payload.x);
    if (entries.length === 0 || entries.length > TOKEN_HEADERS.size) {
      return { ok: false, reason: "Invalid upstream headers" };
    }
    let total = 0;
    for (const [name, value] of entries) {
      if (!TOKEN_HEADERS.has(name) || typeof value !== "string" || value.length === 0 || value.length > 2048) {
        return { ok: false, reason: "Invalid upstream headers" };
      }
      total += name.length + value.length;
    }
    if (total > 4096) return { ok: false, reason: "Invalid upstream headers" };
    headers = Object.fromEntries(entries);
  }

  let features: string[] | undefined;
  if (payload.f !== undefined) {
    if (
      !Array.isArray(payload.f) ||
      payload.f.length > 4 ||
      payload.f.some((entry) => typeof entry !== "string" || !TOKEN_FEATURES.has(entry))
    ) {
      return { ok: false, reason: "Invalid token features" };
    }
    features = Array.from(new Set(payload.f));
  }

  return {
    ok: true,
    payload: {
      v: 1,
      u: payload.u,
      p: payload.p,
      k: payload.k,
      exp: payload.exp,
      ...(hosts ? { h: hosts } : {}),
      ...(headers ? { x: headers } : {}),
      ...(features && features.length > 0 ? { f: features } : {}),
    },
  };
}

export function proxiedUrl(
  url: string,
  providerId: string,
  kind: ProxyKind,
  allowedHosts: string[] = [],
  upstreamHeaders: Record<string, string> = {},
): string {
  const token = signMediaToken(url, providerId, kind, 4 * 60 * 60, allowedHosts, upstreamHeaders);
  const base = kind === "subtitle" ? "/api/subtitle" : "/api/stream";
  return `${base}?token=${encodeURIComponent(token)}`;
}

export function redactTokenForLogs(token: string): string {
  if (token.length < 16) return "[redacted]";
  return `${token.slice(0, 6)}…${token.slice(-4)}`;
}
