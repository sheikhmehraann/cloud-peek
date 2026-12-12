import "server-only";
import { safeFetch } from "@/lib/net/ssrf";
import { getAppSetting, setAppSetting, listRepositories, addRepository } from "@/lib/db/queries";
import { SUGGESTED_REPOSITORIES } from "@/lib/plugins/directory";
import {
  COMMUNITY_INDEX_URL,
  OMNI_INDEX_URL,
  communityRepositoryLabel,
  parseCommunityIndex,
  parseOmniIndex,
  type CommunityIndexEntry,
} from "@/lib/plugins/community-index";

const INDEX_CACHE_KEY = "community_index_cache_v1";
const DISMISSED_KEY = "community_dismissed_v1";
const INDEX_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_INDEX_BYTES = 1_500_000;

export type CommunityIndexSource = "network" | "cache" | "fallback";

export interface CommunityIndexResult {
  entries: CommunityIndexEntry[];
  source: CommunityIndexSource;
  fetchedAt: number;
  warning: string | null;
}

interface IndexCache {
  fetchedAt: number;
  entries: CommunityIndexEntry[];
}

function readCache(raw: string | null): IndexCache | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<IndexCache>;
    if (!parsed || !Array.isArray(parsed.entries)) return null;
    const entries = parseCommunityIndex(parsed.entries);
    if (entries.length === 0) return null;
    return {
      fetchedAt: typeof parsed.fetchedAt === "number" ? parsed.fetchedAt : 0,
      entries,
    };
  } catch {
    return null;
  }
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > maxBytes) {
    await response.body?.cancel();
    throw new Error("Community index is too large");
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Community index is too large");
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

async function fetchIndexEntries<T>(
  url: string,
  parser: (input: unknown) => CommunityIndexEntry[],
  timeoutMs: number,
): Promise<CommunityIndexEntry[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const { response } = await safeFetch(
      url,
      {
        signal: controller.signal,
        headers: {
          accept: "application/json",
          "user-agent": "CloudPeek/0.1 community index client",
        },
      },
      { maxRedirects: 3 },
    );
    if (!response.ok) {
      throw new Error(`Index returned HTTP ${response.status}`);
    }
    const text = await readLimitedText(response, MAX_INDEX_BYTES);
    return parser(JSON.parse(text));
  } finally {
    clearTimeout(timer);
  }
}

async function fetchCommunityIndex(): Promise<{
  entries: CommunityIndexEntry[];
  warning: string | null;
}> {
  const official = await fetchIndexEntries(
    COMMUNITY_INDEX_URL,
    parseCommunityIndex,
    20_000,
  );
  let extras: CommunityIndexEntry[] = [];
  let warning: string | null = null;
  try {
    extras = await fetchIndexEntries(OMNI_INDEX_URL, parseOmniIndex, 15_000);
  } catch {
    // The third-party hub is optional; the official index is authoritative.
  }
  const byUrl = new Map<string, CommunityIndexEntry>();
  for (const entry of [...official, ...extras]) {
    if (!byUrl.has(entry.url)) byUrl.set(entry.url, entry);
  }
  const entries = [...byUrl.values()];
  if (entries.length === 0) throw new Error("Community index was empty");
  return { entries, warning };
}

function fallbackEntries(): CommunityIndexEntry[] {
  return parseCommunityIndex(SUGGESTED_REPOSITORIES.map((entry) => entry.url));
}

/**
 * Returns the official CloudStream community repository index. The response is
 * cached in SQLite/Postgres so restarts do not hammer GitHub and the app keeps
 * working offline with the last known (or bundled) directory.
 */
export async function loadCommunityIndex(force = false): Promise<CommunityIndexResult> {
  const cached = readCache(await getAppSetting(INDEX_CACHE_KEY));
  const fresh = cached && Date.now() - cached.fetchedAt < INDEX_CACHE_TTL_MS;
  if (!force && fresh) {
    return {
      entries: cached.entries,
      source: "cache",
      fetchedAt: cached.fetchedAt,
      warning: null,
    };
  }

  try {
    const fetched = await fetchCommunityIndex();
    const fetchedAt = Date.now();
    await setAppSetting(
      INDEX_CACHE_KEY,
      JSON.stringify({ fetchedAt, entries: fetched.entries }),
    );
    return {
      entries: fetched.entries,
      source: "network",
      fetchedAt,
      warning: fetched.warning,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (cached) {
      return {
        entries: cached.entries,
        source: "cache",
        fetchedAt: cached.fetchedAt,
        warning: `Could not refresh the community index: ${message}`,
      };
    }
    return {
      entries: fallbackEntries(),
      source: "fallback",
      fetchedAt: 0,
      warning: `Could not reach the community index: ${message}`,
    };
  }
}

export interface CommunitySeedResult {
  added: number;
  total: number;
  source: CommunityIndexSource;
  warning: string | null;
}

let seedPromise: Promise<CommunitySeedResult> | null = null;

/**
 * Process-wide guard so every request does not retry the network index while
 * the first import is still running. A failed import is retried later.
 */
export function ensureCommunityRepositoriesOnce(): Promise<CommunitySeedResult> {
  if (!seedPromise) {
    seedPromise = ensureCommunityRepositories().catch((error) => {
      seedPromise = null;
      throw error;
    });
  }
  return seedPromise;
}

async function readDismissed(): Promise<Set<string>> {
  try {
    const raw = await getAppSetting(DISMISSED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((value): value is string => typeof value === "string"),
    );
  } catch {
    return new Set();
  }
}

async function writeDismissed(urls: Set<string>): Promise<void> {
  await setAppSetting(DISMISSED_KEY, JSON.stringify([...urls].slice(-500)));
}

/** Remember that an administrator removed a community repository. */
export async function dismissCommunityRepository(url: string): Promise<void> {
  const dismissed = await readDismissed();
  dismissed.add(url);
  await writeDismissed(dismissed);
}

/** Re-adding a repository explicitly clears an earlier removal. */
export async function restoreCommunityRepository(url: string): Promise<void> {
  const dismissed = await readDismissed();
  if (dismissed.delete(url)) await writeDismissed(dismissed);
}

/**
 * Adds every repository in the official community index to the database.
 * Existing rows are left untouched so a catalogue is never wiped by a refresh.
 */
export async function ensureCommunityRepositories(force = false): Promise<CommunitySeedResult> {
  if (process.env.COMMUNITY_AUTO_IMPORT === "false") {
    return { added: 0, total: 0, source: "fallback", warning: null };
  }

  const index = await loadCommunityIndex(force);
  const curated = fallbackEntries();
  const byUrl = new Map<string, CommunityIndexEntry>();
  for (const entry of [...index.entries, ...curated]) {
    if (!byUrl.has(entry.url)) byUrl.set(entry.url, entry);
  }

  const existing = new Set((await listRepositories()).map((repository) => repository.url));
  const dismissed = await readDismissed();
  let added = 0;
  for (const [url, entry] of byUrl) {
    if (existing.has(url) || dismissed.has(url)) continue;
    try {
      await addRepository({
        url,
        name: communityRepositoryLabel(url),
        description: entry.verified
          ? "Verified CloudStream community repository."
          : "CloudStream community repository.",
      });
      added += 1;
    } catch {
      // Another request may have inserted the same URL concurrently.
    }
    existing.add(url);
  }

  return {
    added,
    total: byUrl.size,
    source: index.source,
    warning: index.warning,
  };
}
