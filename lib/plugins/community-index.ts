import { normalizeRepositoryUrl } from "@/lib/plugins/schema";

/**
 * Canonical community repository index maintained by the CloudStream project.
 * It powers the "add repository" list in the Android app.
 */
export const COMMUNITY_INDEX_URL =
  "https://raw.githubusercontent.com/recloudstream/cs-repos/master/repos-db.json";

/**
 * Third-party extension hub that also indexes CloudStream repositories.
 * Its payload is much larger than the official index, so it is optional.
 */
export const OMNI_INDEX_URL = "https://omni.asheby.workers.dev/api/repos";

export interface CommunityIndexEntry {
  url: string;
  verified: boolean;
}

function readEntry(item: unknown): CommunityIndexEntry | null {
  let raw: unknown;
  let verified = false;
  if (typeof item === "string") {
    raw = item;
  } else if (item && typeof item === "object") {
    const record = item as Record<string, unknown>;
    raw = record.url;
    verified = record.verified === true;
  } else {
    return null;
  }
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const url = normalizeRepositoryUrl(raw);
    // Local paths only make sense for Cloud Peek's own bundled repository.
    if (url.startsWith("/")) return null;
    return { url, verified };
  } catch {
    return null;
  }
}

/** Parse the official community index, ignoring malformed and duplicate entries. */
export function parseCommunityIndex(input: unknown): CommunityIndexEntry[] {
  if (!Array.isArray(input)) {
    throw new Error("Community repository index must be a JSON array");
  }
  const seen = new Set<string>();
  const entries: CommunityIndexEntry[] = [];
  for (const item of input) {
    const entry = readEntry(item);
    if (!entry || seen.has(entry.url)) continue;
    seen.add(entry.url);
    entries.push(entry);
  }
  return entries;
}

/** Parse the optional Omni hub payload and keep active CloudStream entries. */
export function parseOmniIndex(input: unknown): CommunityIndexEntry[] {
  if (!input || typeof input !== "object") {
    throw new Error("Omni index must be a JSON object");
  }
  const records = (input as { repos?: unknown }).repos;
  if (!Array.isArray(records)) throw new Error("Omni index has no repos array");
  const seen = new Set<string>();
  const entries: CommunityIndexEntry[] = [];
  for (const record of records) {
    if (!record || typeof record !== "object") continue;
    const item = record as Record<string, unknown>;
    const manager = item.manager_id ?? item.managerId;
    if (manager !== "cloudstream") continue;
    if (item.is_active === 0 || item.is_active === false) continue;
    const entry = readEntry({ url: item.url, verified: false });
    if (!entry || seen.has(entry.url)) continue;
    seen.add(entry.url);
    entries.push(entry);
  }
  return entries;
}

/** Human-readable fallback label, e.g. "phisher98/cloudstream-extensions-phisher". */
export function communityRepositoryLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length >= 2) return `${segments[0]}/${segments[1]}`;
    if (segments.length === 1) return `${parsed.hostname}/${segments[0]}`;
    return parsed.hostname;
  } catch {
    return url;
  }
}
