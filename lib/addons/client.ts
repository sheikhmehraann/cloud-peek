import "server-only";
import { TtlCache } from "@/lib/cache";
import { fetchWithTimeout, USER_AGENT } from "@/lib/http";
import { readTextLimited } from "@/lib/net/read";
import { safeFetch } from "@/lib/net/ssrf";
import {
  addonManifestSchema,
  type AddonManifest,
} from "@/lib/addons/schema";

const MANIFEST_MAX_BYTES = 512 * 1024;
const RESPONSE_MAX_BYTES = 6 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 20_000;

export interface AddonMetaPreview {
  id: string;
  type: string;
  name: string;
  poster?: string | null;
  posterShape?: string | null;
  background?: string | null;
  logo?: string | null;
  description?: string | null;
  releaseInfo?: string | null;
  imdbRating?: string | null;
  genres?: string[] | null;
  /** Cinemeta exposes the TMDB id used by the HTTP stream resolvers. */
  moviedb_id?: number | string | null;
}

export interface AddonVideo {
  id: string;
  title?: string | null;
  name?: string | null;
  season?: number | null;
  episode?: number | null;
  number?: number | null;
  released?: string | null;
  overview?: string | null;
  thumbnail?: string | null;
}

export interface AddonMeta extends AddonMetaPreview {
  videos?: AddonVideo[] | null;
  cast?: string[] | null;
  director?: string[] | null;
  runtime?: string | null;
  website?: string | null;
  trailerStreams?: Array<{ title?: string | null; ytId?: string | null }> | null;
}

export interface AddonStream {
  name?: string | null;
  title?: string | null;
  description?: string | null;
  url?: string | null;
  externalUrl?: string | null;
  infoHash?: string | null;
  fileIdx?: number | null;
  sources?: string[] | null;
  behaviorHints?: {
    filename?: string | null;
    bingeGroup?: string | null;
    notWebReady?: boolean | null;
    videoHash?: string | null;
    videoSize?: number | null;
    proxyHeaders?: { request?: Record<string, string>; response?: Record<string, string> } | null;
  } | null;
}

export interface AddonSubtitle {
  id: string;
  url: string;
  lang: string;
  name?: string | null;
}

export interface AddonCatalogPage {
  metas: AddonMetaPreview[];
  hasNext: boolean;
}

const manifestCache = new TtlCache<string, { manifest: AddonManifest; fetchedAt: number }>(
  30 * 60 * 1000,
  250,
);
const catalogCache = new TtlCache<string, AddonCatalogPage>(5 * 60 * 1000, 400);
const metaCache = new TtlCache<string, AddonMeta>(30 * 60 * 1000, 400);

async function fetchJson(url: string, maxBytes = RESPONSE_MAX_BYTES): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const { response } = await safeFetch(
      url,
      {
        signal: controller.signal,
        headers: {
          accept: "application/json",
          "user-agent": USER_AGENT,
        },
      },
      { maxRedirects: 4 },
    );
    if (!response.ok) {
      throw new Error(`Addon returned HTTP ${response.status}`);
    }
    const text = await readTextLimited(response, maxBytes);
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchManifest(baseUrl: string): Promise<AddonManifest> {
  const cached = manifestCache.get(baseUrl);
  if (cached) return cached.manifest;
  const raw = await fetchJson(`${baseUrl}/manifest.json`, MANIFEST_MAX_BYTES);
  const parsed = addonManifestSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `Invalid addon manifest${issue ? ` (${issue.path.join(".") || "root"}: ${issue.message})` : ""}`,
    );
  }
  manifestCache.set(baseUrl, { manifest: parsed.data, fetchedAt: Date.now() });
  return parsed.data;
}

function catalogPath(extra: Record<string, string | number | undefined>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined || value === "") continue;
    parts.push(`${key}=${encodeURIComponent(String(value))}`);
  }
  return parts.length > 0 ? `/${parts.join("&")}` : "";
}

export async function fetchCatalog(
  baseUrl: string,
  type: string,
  catalogId: string,
  extra: Record<string, string | number | undefined> = {},
): Promise<AddonCatalogPage> {
  const key = [baseUrl, type, catalogId, JSON.stringify(extra)].join("|");
  const cached = catalogCache.get(key);
  if (cached) return cached;
  const url = `${baseUrl}/catalog/${encodeURIComponent(type)}/${encodeURIComponent(
    catalogId,
  )}${catalogPath(extra)}.json`;
  const raw = (await fetchJson(url)) as { metas?: unknown };
  const metas = Array.isArray(raw?.metas) ? (raw.metas as AddonMetaPreview[]) : [];
  const page = { metas, hasNext: metas.length >= 24 };
  catalogCache.set(key, page);
  return page;
}

export async function fetchMeta(baseUrl: string, type: string, id: string): Promise<AddonMeta> {
  const key = [baseUrl, type, id].join("|");
  const cached = metaCache.get(key);
  if (cached) return cached;
  const url = `${baseUrl}/meta/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`;
  const raw = (await fetchJson(url)) as { meta?: AddonMeta };
  if (!raw?.meta) throw new Error("Addon returned no metadata");
  metaCache.set(key, raw.meta);
  return raw.meta;
}

export async function fetchStreams(
  baseUrl: string,
  type: string,
  id: string,
): Promise<AddonStream[]> {
  const url = `${baseUrl}/stream/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`;
  const raw = (await fetchJson(url)) as { streams?: unknown };
  return Array.isArray(raw?.streams) ? (raw.streams as AddonStream[]) : [];
}

export async function fetchSubtitles(
  baseUrl: string,
  type: string,
  id: string,
): Promise<AddonSubtitle[]> {
  const url = `${baseUrl}/subtitles/${encodeURIComponent(type)}/${encodeURIComponent(id)}.json`;
  const raw = (await fetchJson(url)) as { subtitles?: unknown };
  if (!Array.isArray(raw?.subtitles)) return [];
  return (raw.subtitles as AddonSubtitle[]).filter(
    (entry) => typeof entry?.url === "string" && typeof entry?.id === "string",
  );
}

export function clearAddonCaches(): void {
  manifestCache.clear();
  catalogCache.clear();
  metaCache.clear();
}

/**
 * Addons that only proxy HTTP(S) streams (their own CDN links) can be played
 * directly. Torrent results are resolved by the built-in torrent engine.
 */
export function isPlayableStreamUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export { fetchWithTimeout };
