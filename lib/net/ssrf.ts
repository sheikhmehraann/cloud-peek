import { promises as dns } from "node:dns";
import { isIP } from "node:net";

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

function ipv4ToNumber(address: string): number | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
}

function isPrivateIpv4(address: string): boolean {
  const value = ipv4ToNumber(address);
  if (value === null) return true;
  const inBlock = (base: string, prefix: number) => {
    const baseValue = ipv4ToNumber(base);
    if (baseValue === null) return false;
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    return (value & mask) === (baseValue & mask);
  };

  return (
    inBlock("0.0.0.0", 8) ||
    inBlock("10.0.0.0", 8) ||
    inBlock("100.64.0.0", 10) ||
    inBlock("127.0.0.0", 8) ||
    inBlock("169.254.0.0", 16) ||
    inBlock("172.16.0.0", 12) ||
    inBlock("192.0.0.0", 24) ||
    inBlock("192.0.2.0", 24) ||
    inBlock("192.168.0.0", 16) ||
    inBlock("198.18.0.0", 15) ||
    inBlock("198.51.100.0", 24) ||
    inBlock("203.0.113.0", 24) ||
    inBlock("224.0.0.0", 4) ||
    inBlock("240.0.0.0", 4) ||
    value === 0xffffffff
  );
}

export function isPrivateIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isPrivateIpv4(address);
  if (family !== 6) return true;

  let normalized = address.toLowerCase().split("%")[0];
  if (normalized.startsWith("[") && normalized.endsWith("]")) {
    normalized = normalized.slice(1, -1);
  }

  const mapped = normalized.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return isPrivateIpv4(mapped[1]);

  if (normalized === "::" || normalized === "::1") return true;
  if (normalized.startsWith("::")) return true;
  if (/^f[cd][0-9a-f]{2}:/.test(normalized)) return true; // unique local fc00::/7
  if (/^fe[89ab][0-9a-f]:/.test(normalized)) return true; // link local fe80::/10
  if (/^ff[0-9a-f]{2}:/.test(normalized)) return true; // multicast
  if (/^2002:/.test(normalized)) return true; // 6to4 can embed private IPv4

  return false;
}

function isLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal" ||
    host === "metadata"
  );
}

export function hostMatchesAllowlist(hostname: string, allowlist: string[]): boolean {
  if (allowlist.length === 0) return true;
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return allowlist.some((entry) => {
    const pattern = entry.trim().toLowerCase().replace(/\.$/, "");
    if (!pattern || pattern === "*") return false;
    const wildcard = pattern.startsWith("*.");
    const domain = wildcard ? pattern.slice(2) : pattern;
    if (!wildcard) return host === domain || host.endsWith(`.${domain}`);
    return host.endsWith(`.${domain}`);
  });
}

export interface ValidatedUrl {
  url: URL;
  addresses: string[];
}

export async function assertPublicHttpUrl(
  input: string | URL,
  allowlist: string[] = [],
): Promise<ValidatedUrl> {
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    throw new UnsafeUrlError("Invalid URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new UnsafeUrlError("Only HTTP(S) URLs are allowed");
  }
  if (parsed.username || parsed.password) {
    throw new UnsafeUrlError("URLs with credentials are not allowed");
  }
  if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
    throw new UnsafeUrlError("Non-standard ports are not allowed");
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  if (!hostname) throw new UnsafeUrlError("URL has no hostname");
  if (isLocalHostname(hostname)) throw new UnsafeUrlError("Local hostnames are not allowed");

  if (allowlist.length > 0 && !hostMatchesAllowlist(hostname, allowlist)) {
    throw new UnsafeUrlError(`Host ${hostname} is not allowed by this provider`);
  }

  if (isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new UnsafeUrlError("Private IP addresses are not allowed");
    return { url: parsed, addresses: [hostname] };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new UnsafeUrlError("Hostname could not be resolved");
  }
  if (records.length === 0) throw new UnsafeUrlError("Hostname could not be resolved");
  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new UnsafeUrlError("Hostname resolves to a private address");
    }
  }

  return { url: parsed, addresses: records.map((record) => record.address) };
}

export interface SafeFetchResult {
  response: Response;
  finalUrl: URL;
}

export interface SafeFetchOptions {
  allowlist?: string[];
  maxRedirects?: number;
}

export async function safeFetch(
  input: string | URL,
  init: RequestInit = {},
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const allowlist = options.allowlist ?? [];
  const maxRedirects = options.maxRedirects ?? 4;
  let current = new URL(input);
  let method = init.method ?? "GET";
  let body = init.body;

  for (let redirect = 0; redirect <= maxRedirects; redirect++) {
    const validated = await assertPublicHttpUrl(current, allowlist);
    current = validated.url;

    const response = await fetch(current, {
      ...init,
      method,
      body,
      redirect: "manual",
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) return { response, finalUrl: current };
      if (redirect === maxRedirects) {
        throw new UnsafeUrlError("Too many redirects");
      }
      await response.body?.cancel();
      current = new URL(location, current);
      if (response.status === 303) {
        method = "GET";
        body = undefined;
      }
      continue;
    }

    return { response, finalUrl: current };
  }

  throw new UnsafeUrlError("Too many redirects");
}
