import { ProviderError } from "@/lib/errors";
import { fetchJson, parseYear, stripHtml, USER_AGENT } from "@/lib/http";
import { TtlCache, cachedFetch } from "@/lib/cache";
import { stableId } from "@/lib/media/id";
import type {
  Episode,
  MediaDetails,
  MediaSummary,
  MediaType,
  Provider,
  ProviderHome,
  ProviderShelf,
  ResolvedStreams,
  SearchOptions,
  SearchResultPage,
} from "@/lib/providers/types";

/**
 * Apple TV Store provider.
 *
 * Apple publishes free, official RSS feeds for the current top movies and TV
 * episodes in each storefront, and the iTunes Search API returns matching
 * movies and episodes with an official preview trailer. Cloud Peek plays those
 * official previews and links to the store for the full film or episode; it
 * never bypasses Apple's purchase, rental or subscription.
 *
 * The provider is deliberately stateless: every shelf/search result is encoded
 * into the item id so a details request does not depend on a warm process.
 */

const ITUNES_BASE = "https://itunes.apple.com";
const SEARCH_PAGE_SIZE = 40;
const ITEM_PREFIX = "atv1:";
const MAX_ITEM_ID = 2800;

const STOREFRONTS = [
  { code: "us", label: "United States" },
  { code: "in", label: "India" },
  { code: "gb", label: "United Kingdom" },
  { code: "au", label: "Australia" },
] as const;

export interface AppleTvItem {
  id: string;
  kind: "movie" | "episode";
  /** Movie title, or episode title for TV. */
  title: string;
  /** Series name for TV episodes. */
  show: string | null;
  season: number | null;
  year: number | null;
  poster: string | null;
  description: string | null;
  genres: string[];
  creator: string | null;
  durationSeconds: number | null;
  previewUrl: string | null;
  storeUrl: string | null;
}

type JsonRecord = Record<string, unknown>;

const homeCache = new TtlCache<string, ProviderHome>(10 * 60 * 1000, 20);
const searchCache = new TtlCache<string, SearchResultPage>(5 * 60 * 1000, 200);

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === "object" ? (value as JsonRecord) : null;
}

function nested(value: unknown, ...keys: string[]): unknown {
  let current: unknown = value;
  for (const key of keys) {
    const record = asRecord(current);
    if (!record) return undefined;
    current = record[key];
  }
  return current;
}

function label(value: unknown): string | null {
  if (typeof value === "string") return value;
  const text = nested(value, "label");
  return typeof text === "string" ? text : null;
}

function stringField(record: JsonRecord, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberField(record: JsonRecord, key: string): number | null {
  const value = record[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function upgradeArtwork(url: string | null): string | null {
  if (!url) return null;
  return url.replace(/\/\d+x\d+bb\.(?:png|jpe?g)$/i, "/600x600bb.jpg");
}

function artworkFromEntry(entry: JsonRecord): string | null {
  const images = entry["im:image"];
  if (!Array.isArray(images)) return null;
  const labels = images
    .map((image) => label(image))
    .filter((value): value is string => typeof value === "string" && value.length > 0);
  return upgradeArtwork(labels[labels.length - 1] ?? null);
}

function cleanTitle(value: string | null): string | null {
  if (!value) return null;
  return value.replace(/\s*\(\d{4}\)\s*$/, "").trim() || null;
}

function seasonNumber(value: string | null): number | null {
  if (!value) return null;
  const match = /season\s+(\d+)/i.exec(value);
  return match ? Number(match[1]) : null;
}

function showName(value: string | null): string | null {
  if (!value) return null;
  return (
    value
      .replace(/,?\s*season\s+\d+.*$/i, "")
      .replace(/\s*\((?:\d{4}|deluxe|complete).*?\)\s*$/i, "")
      .trim() || null
  );
}

function storeId(url: string | null, fallback?: number | null): string | null {
  if (typeof fallback === "number" && Number.isFinite(fallback)) return String(fallback);
  if (!url) return null;
  const episode = /[?&]i=(\d+)/.exec(url);
  if (episode) return episode[1];
  const movie = /\/id(\d+)/.exec(url);
  return movie ? movie[1] : null;
}

function previewFromLinks(entry: JsonRecord): string | null {
  const links = entry.link;
  if (!Array.isArray(links)) return null;
  for (const link of links) {
    const record = asRecord(link);
    const attributes = asRecord(record?.attributes);
    if (!attributes) continue;
    const href = attributes.href;
    if (typeof href !== "string") continue;
    if (
      attributes.rel === "enclosure" &&
      (attributes["im:assetType"] === "preview" || /\.m4v(?:$|\?)/i.test(href))
    ) {
      return href;
    }
  }
  return null;
}

function previewDuration(entry: JsonRecord): number | null {
  const links = entry.link;
  if (!Array.isArray(links)) return null;
  for (const link of links) {
    const record = asRecord(link);
    const attributes = asRecord(record?.attributes);
    if (!attributes || attributes["im:assetType"] !== "preview") continue;
    const duration = nested(record, "im:duration", "label");
    if (typeof duration === "string" && Number.isFinite(Number(duration))) {
      return Math.round(Number(duration) / 1000);
    }
  }
  return null;
}

/** Parse one entry from Apple's RSS top-movies/top-episodes feed. */
export function parseAppleRssEntry(input: unknown): AppleTvItem | null {
  const entry = asRecord(input);
  if (!entry) return null;

  const storeUrl = label(entry.id);
  const id = storeId(storeUrl);
  const title = cleanTitle(label(nested(entry, "im:name")));
  if (!id || !title) return null;

  const collection = label(nested(entry, "im:collection", "im:name"));
  const show = showName(collection) ?? cleanTitle(label(nested(entry, "im:artist")));
  const previewUrl = previewFromLinks(entry);
  const summary = label(nested(entry, "summary"));
  const genre = label(nested(entry, "category"));

  return {
    id,
    kind: collection ? "episode" : "movie",
    title,
    show: collection ? show : null,
    season: collection ? seasonNumber(collection) : null,
    year: parseYear(label(nested(entry, "im:releaseDate"))),
    poster: artworkFromEntry(entry),
    description: summary ? stripHtml(summary).slice(0, 1400) : null,
    genres: genre ? [genre] : [],
    creator: label(nested(entry, "im:artist")),
    durationSeconds: previewDuration(entry),
    previewUrl,
    storeUrl,
  };
}

/** Parse one movie or TV episode from an iTunes Search API result. */
export function parseAppleSearchResult(input: unknown): AppleTvItem | null {
  const entry = asRecord(input);
  if (!entry) return null;
  const kind = stringField(entry, "kind");
  if (kind !== "feature-movie" && kind !== "tv-episode") return null;

  const previewUrl = stringField(entry, "previewUrl");
  if (!previewUrl) return null;

  const trackId = numberField(entry, "trackId");
  const collectionId = numberField(entry, "collectionId");
  const storeUrl =
    stringField(entry, "trackViewUrl") ?? stringField(entry, "collectionViewUrl");
  const id =
    kind === "tv-episode"
      ? storeId(storeUrl, trackId) ?? (collectionId === null ? null : String(collectionId))
      : storeId(storeUrl, trackId);
  if (!id) return null;

  const collection = stringField(entry, "collectionName");
  const show =
    kind === "tv-episode"
      ? showName(collection) ?? stringField(entry, "artistName")
      : null;
  const title =
    cleanTitle(
      kind === "tv-episode"
        ? stringField(entry, "trackName")
        : stringField(entry, "trackName"),
    ) ?? null;
  if (!title) return null;

  const poster = upgradeArtwork(stringField(entry, "artworkUrl100"));
  const description = stringField(entry, "longDescription") ?? stringField(entry, "shortDescription");
  const durationMs = numberField(entry, "trackTimeMillis");
  const year = parseYear(stringField(entry, "releaseDate"));

  return {
    id,
    kind: kind === "tv-episode" ? "episode" : "movie",
    title,
    show,
    season: kind === "tv-episode" ? seasonNumber(collection) : null,
    year,
    poster,
    description: description ? stripHtml(description).slice(0, 1400) : null,
    genres: [stringField(entry, "primaryGenreName")].filter(
      (value): value is string => Boolean(value),
    ),
    creator: stringField(entry, "artistName"),
    durationSeconds: durationMs === null ? null : Math.round(durationMs / 1000),
    previewUrl,
    storeUrl,
  };
}

function itemType(item: AppleTvItem): MediaType {
  return item.kind === "episode" ? "series" : "movie";
}

export function appleSummary(item: AppleTvItem): MediaSummary {
  const series = item.kind === "episode";
  return {
    itemId: encodeAppleItem(item),
    title: (series ? item.show : item.title) ?? item.title,
    type: series ? "series" : "movie",
    year: item.year,
    poster: item.poster,
    description: series && item.title !== item.show ? item.title : item.description,
  };
}

function shrinkDescription(value: string | null, limit: number): string | null {
  if (!value) return null;
  return value.slice(0, limit);
}

/** Encode the whole item into the id so details stay stateless. */
export function encodeAppleItem(item: AppleTvItem): string {
  const candidates = [
    shrinkDescription(item.description, 420),
    shrinkDescription(item.description, 180),
    null,
  ];
  for (const description of candidates) {
    const payload = JSON.stringify({ ...item, description });
    const encoded = ITEM_PREFIX + Buffer.from(payload, "utf8").toString("base64url");
    if (encoded.length <= MAX_ITEM_ID) return encoded;
  }
  const minimal = {
    ...item,
    description: null,
    genres: item.genres.slice(0, 2),
    creator: null,
  };
  return ITEM_PREFIX + Buffer.from(JSON.stringify(minimal), "utf8").toString("base64url");
}

export function decodeAppleItem(itemId: string): AppleTvItem | null {
  if (!itemId.startsWith(ITEM_PREFIX) || itemId.length > 3000) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(itemId.slice(ITEM_PREFIX.length), "base64url").toString("utf8"),
    ) as Partial<AppleTvItem>;
    if (
      typeof parsed.id !== "string" ||
      (parsed.kind !== "movie" && parsed.kind !== "episode") ||
      typeof parsed.title !== "string"
    ) {
      return null;
    }
    return {
      id: parsed.id,
      kind: parsed.kind,
      title: parsed.title,
      show: typeof parsed.show === "string" ? parsed.show : null,
      season: typeof parsed.season === "number" ? parsed.season : null,
      year: typeof parsed.year === "number" ? parsed.year : null,
      poster: typeof parsed.poster === "string" ? parsed.poster : null,
      description: typeof parsed.description === "string" ? parsed.description : null,
      genres: Array.isArray(parsed.genres)
        ? parsed.genres.filter((value): value is string => typeof value === "string")
        : [],
      creator: typeof parsed.creator === "string" ? parsed.creator : null,
      durationSeconds:
        typeof parsed.durationSeconds === "number" ? parsed.durationSeconds : null,
      previewUrl: typeof parsed.previewUrl === "string" ? parsed.previewUrl : null,
      storeUrl: typeof parsed.storeUrl === "string" ? parsed.storeUrl : null,
    };
  } catch {
    return null;
  }
}

async function fetchFeed(country: string, channel: string): Promise<AppleTvItem[]> {
  const url = `${ITUNES_BASE}/${country}/rss/${channel}/limit=20/json`;
  const data = await fetchJson<{ feed?: { entry?: unknown } }>(url, {
    headers: { "user-agent": USER_AGENT },
  });
  const raw = data.feed?.entry;
  const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return entries
    .map(parseAppleRssEntry)
    .filter((item): item is AppleTvItem => item !== null && item.previewUrl !== null);
}

async function loadHome(): Promise<ProviderHome> {
  const results = await Promise.allSettled(
    STOREFRONTS.flatMap((storefront) => [
      fetchFeed(storefront.code, "topmovies").then((items) => ({
        title: `Top movies · ${storefront.label}`,
        items: items.slice(0, 12).map(appleSummary),
      })),
      fetchFeed(storefront.code, "toptvepisodes").then((items) => ({
        title: `Top TV episodes · ${storefront.label}`,
        items: items.slice(0, 12).map(appleSummary),
      })),
    ]),
  );

  const shelves: ProviderShelf[] = [];
  for (const result of results) {
    if (result.status !== "fulfilled" || result.value.items.length === 0) continue;
    shelves.push(result.value);
  }
  if (shelves.length === 0) {
    throw new ProviderError("Apple TV's storefront feeds could not be reached");
  }

  return { shelves, featured: shelves[0]?.items[0] ?? null };
}

async function getHome(): Promise<ProviderHome> {
  return cachedFetch(homeCache, "apple-tv-home", loadHome, 10 * 60 * 1000);
}

async function searchApple(
  query: string,
  page: number,
  options: SearchOptions = {},
): Promise<SearchResultPage> {
  const term = query.trim().slice(0, 120);
  if (!term) return { items: [], hasNext: false };
  const limit = SEARCH_PAGE_SIZE;
  const offset = Math.max(0, page - 1) * limit;
  const url = new URL(`${ITUNES_BASE}/search`);
  url.searchParams.set("term", term);
  url.searchParams.set("media", "all");
  url.searchParams.set("country", "US");
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("offset", String(offset));

  const data = await fetchJson<{ results?: unknown[] }>(url.toString(), {
    headers: { "user-agent": USER_AGENT },
  });
  const raw = Array.isArray(data.results) ? data.results : [];
  const seen = new Set<string>();
  const items: MediaSummary[] = [];

  for (const entry of raw) {
    const item = parseAppleSearchResult(entry);
    if (!item) continue;
    if (options.type && options.type !== "all" && itemType(item) !== options.type) continue;
    const dedupe = item.kind === "episode" ? item.show ?? item.id : item.id;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    items.push(appleSummary(item));
  }

  return { items, hasNext: raw.length >= limit };
}

async function search(
  query: string,
  page: number,
  options: SearchOptions = {},
): Promise<SearchResultPage> {
  const key = `${query.toLowerCase()}:${page}:${options.type ?? "all"}`;
  return cachedFetch(searchCache, key, () => searchApple(query, page, options), 5 * 60 * 1000);
}

async function getDetails(itemId: string): Promise<MediaDetails> {
  const item = decodeAppleItem(itemId);
  if (!item) throw new ProviderError("Apple TV could not read this title");
  const series = item.kind === "episode";
  const title = series ? item.show ?? item.title : item.title;

  const seasons = series
    ? [
        {
          number: item.season ?? 1,
          episodes: [
            {
              id: item.id,
              title: item.title,
              season: item.season ?? 1,
              number: 1,
              poster: item.poster,
              description: item.description,
              durationSeconds: item.durationSeconds,
            } satisfies Episode,
          ],
        },
      ]
    : undefined;

  return {
    itemId,
    title,
    type: series ? "series" : "movie",
    year: item.year,
    poster: item.poster,
    backdrop: item.poster,
    description: item.description,
    genres: item.genres,
    cast: item.creator ? [item.creator] : [],
    rating: null,
    runtimeMinutes:
      item.durationSeconds === null ? null : Math.max(1, Math.round(item.durationSeconds / 60)),
    seasons,
    trailerUrl: item.previewUrl,
  };
}

async function getStreams(details: MediaDetails, _episode?: Episode): Promise<ResolvedStreams> {
  if (!details.trailerUrl) {
    throw new ProviderError("Apple TV has no official preview for this title");
  }
  return {
    sources: [
      {
        id: stableId(["apple-tv", details.itemId]),
        url: details.trailerUrl,
        quality: "Official preview",
        label: "Apple TV official preview",
        type: "mp4",
      },
    ],
    subtitles: [],
  };
}

export const appleTvProvider: Provider = {
  manifest: {
    id: "apple-tv",
    name: "Apple TV Store",
    version: "1.0.0",
    description:
      "Current worldwide top movies and TV episodes from the Apple TV Store, with free official previews and rent/buy links.",
    language: "en",
    types: ["movie", "series"],
    builtIn: true,
    icon: null,
    homepage: "https://tv.apple.com",
    capabilities: {
      home: true,
      search: true,
      subtitles: false,
      hls: false,
    },
  },
  allowedMediaHosts: ["video-ssl.itunes.apple.com", "itunes.apple.com", "is1-ssl.mzstatic.com"],
  getHome,
  search,
  getDetails,
  getStreams,
};
