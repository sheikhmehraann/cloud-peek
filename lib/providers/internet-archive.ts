import { ProviderError } from "@/lib/errors";
import { fetchJson, parseYear, stripHtml, toArray, USER_AGENT } from "@/lib/http";
import { TtlCache } from "@/lib/cache";
import { stableId } from "@/lib/media/id";
import type {
  Episode,
  MediaDetails,
  MediaSummary,
  MediaType,
  Provider,
  ProviderHome,
  ResolvedStreams,
  SearchOptions,
  SearchResultPage,
  StreamSource,
  SubtitleSource,
} from "@/lib/providers/types";

const ARCHIVE_BASE = "https://archive.org";
const PAGE_SIZE = 24;

const TV_COLLECTIONS = [
  "classic_tv",
  "classic_tv_1940s",
  "classic_tv_1950s",
  "classic_tv_1960s",
  "classic_tv_1970s",
  "classic_tv_1980s",
  "classic_tv_1990s",
];

const MOVIE_COLLECTIONS = [
  "feature_films",
  "classic_cartoons",
  "prelinger",
  "SciFi_Horror",
  "silent_films",
  "short_films",
  "animationandcartoons",
];
const SHORT_COLLECTIONS = ["classic_cartoons", "prelinger"];
const ALL_COLLECTIONS = [...MOVIE_COLLECTIONS, ...TV_COLLECTIONS];
const PLAYABLE_FORMAT_CLAUSE = 'format:(MPEG4 OR "h.264" OR WebM)';

const FEATURED = [
  {
    identifier: "his_girl_friday",
    title: "His Girl Friday",
    year: 1940,
  },
  {
    identifier: "house_on_haunted_hill_ipod",
    title: "House on Haunted Hill",
    year: 1959,
  },
  {
    identifier: "charlie_chaplin_film_fest",
    title: "Charlie Chaplin Festival",
    year: 1938,
  },
];

interface ArchiveSearchDoc {
  identifier?: unknown;
  title?: unknown;
  year?: unknown;
  description?: unknown;
  collection?: unknown;
  downloads?: unknown;
}

interface ArchiveSearchResponse {
  response?: {
    docs?: ArchiveSearchDoc[];
    numFound?: number;
  };
}

interface ArchiveFile {
  name?: unknown;
  format?: unknown;
  size?: unknown;
  height?: unknown;
  width?: unknown;
  length?: unknown;
  source?: unknown;
}

interface ArchiveMetadata {
  metadata?: Record<string, unknown>;
  files?: ArchiveFile[];
  is_dark?: boolean;
}

interface ArchiveVideo {
  name: string;
  format: string;
  sizeBytes: number;
  height: number | null;
  width: number | null;
  durationSeconds: number | null;
}

interface ArchiveSubtitle {
  name: string;
  format: "srt" | "vtt";
  label: string;
  language: string;
}

interface EncodedMedia {
  videos: ArchiveVideo[];
  subtitles: ArchiveSubtitle[];
}

const searchCache = new TtlCache<string, MediaSummary[]>(5 * 60 * 1000, 150);
const metadataCache = new TtlCache<string, ArchiveMetadata>(15 * 60 * 1000, 80);
const metadataInflight = new Map<string, Promise<ArchiveMetadata>>();

function firstString(value: unknown): string {
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (typeof entry === "string" && entry.trim()) return entry.trim();
    }
    return "";
  }
  return typeof value === "string" ? value.trim() : "";
}

function numberValue(value: unknown): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function collectionsOf(doc: ArchiveSearchDoc | Record<string, unknown>): string[] {
  return toArray(doc.collection).map((entry) => entry.toLowerCase());
}

function isTvCollections(collections: string[]): boolean {
  return collections.some(
    (collection) =>
      collection === "classic_tv" ||
      collection.startsWith("classic_tv_") ||
      collection === "television",
  );
}

function typeForCollections(collections: string[]): MediaType {
  return isTvCollections(collections) ? "series" : "movie";
}

export function sanitizeArchiveQuery(query: string): string {
  return query
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/[:"()[\]{}~^\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

function collectionClause(collections: string[]): string {
  return `(${collections.map((collection) => `collection:${collection}`).join(" OR ")})`;
}

async function advancedSearch(
  luceneQuery: string,
  page: number,
  rows: number,
  sort: string | null = "downloads desc",
): Promise<{ docs: ArchiveSearchDoc[]; numFound: number }> {
  const params = new URLSearchParams();
  params.set("q", luceneQuery);
  for (const field of ["identifier", "title", "year", "description", "collection", "downloads"]) {
    params.append("fl[]", field);
  }
  if (sort) params.append("sort[]", sort);
  params.set("rows", String(rows));
  params.set("page", String(Math.max(1, page)));
  params.set("output", "json");

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetchJson<ArchiveSearchResponse>(
        `${ARCHIVE_BASE}/advancedsearch.php?${params.toString()}`,
        { headers: { "user-agent": USER_AGENT } },
        18_000,
      );
      const docs = response.response?.docs;
      if (!Array.isArray(docs)) throw new Error("Unexpected search response");
      return {
        docs,
        numFound: numberValue(response.response?.numFound) ?? docs.length,
      };
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }

  throw new ProviderError(
    `Internet Archive search failed: ${lastError instanceof Error ? lastError.message : "unknown error"}`,
  );
}

function summaryFromDoc(doc: ArchiveSearchDoc): MediaSummary | null {
  const identifier = firstString(doc.identifier);
  if (!identifier || !/^[A-Za-z0-9._-]{1,200}$/.test(identifier)) return null;
  const title = firstString(doc.title) || identifier;
  const collections = collectionsOf(doc);
  const description = stripHtml(firstString(doc.description)).slice(0, 400);
  return {
    itemId: identifier,
    title,
    type: typeForCollections(collections),
    year: parseYear(doc.year),
    poster: `${ARCHIVE_BASE}/services/img/${encodeURIComponent(identifier)}`,
    description: description || null,
  };
}

function dedupeSummaries(items: MediaSummary[]): MediaSummary[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.itemId)) return false;
    seen.add(item.itemId);
    return true;
  });
}

async function searchArchive(
  query: string,
  page: number,
  options: SearchOptions = {},
): Promise<SearchResultPage> {
  const sanitized = sanitizeArchiveQuery(query);
  const type = options.type ?? "all";
  const collections =
    type === "series" ? TV_COLLECTIONS : type === "movie" ? MOVIE_COLLECTIONS : ALL_COLLECTIONS;
  const filter = `mediatype:movies AND ${collectionClause(collections)} AND ${PLAYABLE_FORMAT_CLAUSE}`;
  const textQuery = sanitized
    ? `(title:(${sanitized}) OR creator:(${sanitized}) OR subject:(${sanitized}))`
    : "";
  const lucene = textQuery ? `${textQuery} AND ${filter}` : filter;
  const cacheKey = `${lucene}|${page}|${PAGE_SIZE}`;

  const cached = searchCache.get(cacheKey);
  if (cached) {
    return { items: cached, hasNext: cached.length >= PAGE_SIZE };
  }

  let { docs, numFound } = await advancedSearch(lucene, page, PAGE_SIZE, null);
  let items = dedupeSummaries(
    docs.map(summaryFromDoc).filter((item): item is MediaSummary => !!item),
  );

  if (items.length === 0 && sanitized) {
    const fallbackQuery = `description:(${sanitized}) AND ${filter}`;
    const fallback = await advancedSearch(fallbackQuery, page, PAGE_SIZE, null);
    docs = fallback.docs;
    numFound = fallback.numFound;
    items = dedupeSummaries(
      docs.map(summaryFromDoc).filter((item): item is MediaSummary => !!item),
    );
  }

  searchCache.set(cacheKey, items);
  return {
    items,
    hasNext: page * PAGE_SIZE < numFound,
  };
}

async function fetchMetadata(identifier: string): Promise<ArchiveMetadata> {
  if (!/^[A-Za-z0-9._-]{1,200}$/.test(identifier)) {
    throw new ProviderError("Invalid Internet Archive identifier", 400, "invalid_item");
  }

  const cached = metadataCache.get(identifier);
  if (cached) return cached;

  const existing = metadataInflight.get(identifier);
  if (existing) return existing;

  const request = (async () => {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const metadata = await fetchJson<ArchiveMetadata>(
          `${ARCHIVE_BASE}/metadata/${encodeURIComponent(identifier)}`,
          { headers: { "user-agent": USER_AGENT } },
          20_000,
        );
        if (!metadata || typeof metadata !== "object") throw new Error("Empty metadata response");
        if (metadata.is_dark) throw new ProviderError("This item is not available", 404, "not_found");
        metadataCache.set(identifier, metadata);
        return metadata;
      } catch (error) {
        lastError = error;
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 350));
      }
    }
    throw new ProviderError(
      `Could not read the Internet Archive item: ${lastError instanceof Error ? lastError.message : "unknown error"}`,
    );
  })().finally(() => metadataInflight.delete(identifier));

  metadataInflight.set(identifier, request);
  return request;
}

function extensionOf(name: string): string {
  const match = name.toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  return match?.[1] ?? "";
}

function stripQualitySuffix(stem: string): string {
  return stem.replace(
    /(?:[._ -](?:ia|512kb|512k|256kb|128kb|64kb|sample|trailer|hd|sd))+$/i,
    "",
  );
}

function videoBase(name: string): string {
  const cleaned = name.replace(/\.[A-Za-z0-9]{2,5}$/, "");
  return stripQualitySuffix(cleaned);
}

function subtitleBase(name: string): string {
  let base = name.replace(/\.[A-Za-z0-9]{2,5}$/, "");
  base = base.replace(/(?:\.(?:asr|autogenerated|auto|cc|sdh|eng|english|en))+$/i, "");
  return stripQualitySuffix(base).replace(/^.*\//, "").toLowerCase();
}

function subtitleLabel(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes(".asr.") || lower.includes("autogenerated")) return "English (auto-generated)";
  return "English";
}

function videoFromFile(file: ArchiveFile): ArchiveVideo | null {
  const name = firstString(file.name);
  if (!name) return null;
  const ext = extensionOf(name);
  if (!["mp4", "m4v", "webm"].includes(ext)) return null;
  if (/sample|trailer/i.test(name)) return null;
  const size = numberValue(file.size) ?? 0;
  if (size > 0 && size < 200_000) return null;

  const format = firstString(file.format) || ext.toUpperCase();
  return {
    name,
    format,
    sizeBytes: size,
    height: numberValue(file.height),
    width: numberValue(file.width),
    durationSeconds: numberValue(file.length),
  };
}

function subtitlesFromFiles(files: ArchiveFile[]): ArchiveSubtitle[] {
  const subtitles: ArchiveSubtitle[] = [];
  for (const file of files) {
    const name = firstString(file.name);
    if (!name) continue;
    const ext = extensionOf(name);
    if (ext !== "srt" && ext !== "vtt") continue;
    const size = numberValue(file.size) ?? 0;
    if (size > 5_000_000) continue;
    subtitles.push({
      name,
      format: ext,
      label: subtitleLabel(name),
      language: "en",
    });
  }
  return subtitles;
}

function cleanEpisodeTitle(raw: string, episodeNumber: number): string {
  let title = raw
    .replace(/[_+.]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s-]+|[\s-]+$/g, "")
    .trim();
  title = title.replace(/([a-z])([A-Z])/g, "$1 $2");
  if (!title || /^\d+$/.test(title)) return `Episode ${episodeNumber}`;
  return title;
}

interface ParsedEpisodeKey {
  season: number;
  number: number | null;
  title: string;
}

function parseEpisodeKey(name: string): ParsedEpisodeKey {
  const full = name.replace(/\.[A-Za-z0-9]{2,5}$/, "");
  const seasonFolder = full.match(
    /(?:^|[/\\\s-])(?:season|series)[ ._-]?(\d{1,2})(?=[/\\\s-]|$)/i,
  );
  const simpleSxxExx = full.match(/s(\d{1,2})[ ._-]?e(\d{1,3})/i);
  if (simpleSxxExx) {
    const season = Number(simpleSxxExx[1]);
    const number = Number(simpleSxxExx[2]);
    const remainder = full.slice((simpleSxxExx.index ?? 0) + simpleSxxExx[0].length);
    return { season, number, title: cleanEpisodeTitle(remainder, number) };
  }

  const greenAcresStyle = full.match(/\s-\s(\d{1,3})\s-\s(.+)$/);
  if (greenAcresStyle) {
    const number = Number(greenAcresStyle[1]);
    return {
      season: seasonFolder ? Number(seasonFolder[1]) : 1,
      number,
      title: cleanEpisodeTitle(greenAcresStyle[2], number),
    };
  }

  const episodeWord = full.match(/episode[ ._-]?(\d{1,3})/i);
  if (episodeWord) {
    const number = Number(episodeWord[1]);
    return {
      season: seasonFolder ? Number(seasonFolder[1]) : 1,
      number,
      title: cleanEpisodeTitle(full.replace(episodeWord[0], ""), number),
    };
  }

  const prefixed = full.match(/(?:^|[/\\])e(?:p)?[ ._-]?(\d{1,3})(?:[ ._-]|$)/i);
  if (prefixed) {
    const number = Number(prefixed[1]);
    return {
      season: seasonFolder ? Number(seasonFolder[1]) : 1,
      number,
      title: cleanEpisodeTitle(full.slice((prefixed.index ?? 0) + prefixed[0].length), number),
    };
  }

  const base = full.replace(/^.*[/\\]/, "");
  return {
    season: seasonFolder ? Number(seasonFolder[1]) : 1,
    number: null,
    title: cleanEpisodeTitle(base, 1),
  };
}

function uniqueSortedNumbers(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

function collectionValue(metadata: Record<string, unknown>): string[] {
  return toArray(metadata.collection).map((entry) => entry.toLowerCase());
}

function titleValue(metadata: Record<string, unknown>, fallback: string): string {
  const raw = metadata.title ?? metadata.name;
  const value = firstString(raw);
  return value || fallback;
}

export function parseArchiveItem(
  identifier: string,
  metadataResponse: ArchiveMetadata,
): MediaDetails {
  const metadata = metadataResponse.metadata ?? {};
  const files = Array.isArray(metadataResponse.files) ? metadataResponse.files : [];
  const collections = collectionValue(metadata);
  const title = titleValue(metadata, identifier);
  const description = stripHtml(firstString(metadata.description)).slice(0, 6000);
  const poster = `${ARCHIVE_BASE}/services/img/${encodeURIComponent(identifier)}`;
  const year = parseYear(metadata.year ?? metadata.date);
  const subjects = toArray(metadata.subject ?? metadata.genre)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 8);
  const cast = toArray(metadata.cast ?? metadata.actor ?? metadata.creator)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 12);
  const ratingRaw = numberValue(metadata.avg_rating);
  const rating =
    ratingRaw !== null && ratingRaw > 0
      ? Math.round((ratingRaw > 5 ? ratingRaw : ratingRaw * 2) * 10) / 10
      : null;

  const allVideos = files
    .map(videoFromFile)
    .filter((video): video is ArchiveVideo => !!video)
    .filter((video) => !/\.(?:ogv|ogg)$/i.test(video.name))
    .sort(
      (a, b) =>
        (b.height ?? 0) - (a.height ?? 0) ||
        b.sizeBytes - a.sizeBytes ||
        a.name.localeCompare(b.name),
    );

  const subtitles = subtitlesFromFiles(files);
  const isTv = isTvCollections(collections);
  const strongPatternGroups = new Set(
    allVideos
      .map((video) => videoBase(video.name))
      .filter((base) => parseEpisodeKey(base).number !== null),
  );
  const treatAsSeries = isTv || strongPatternGroups.size >= 2;

  const subtitleByBase = new Map<string, ArchiveSubtitle[]>();
  for (const subtitle of subtitles) {
    const base = subtitleBase(subtitle.name);
    const list = subtitleByBase.get(base) ?? [];
    list.push(subtitle);
    subtitleByBase.set(base, list);
  }

  if (!treatAsSeries) {
    const movieSubs = subtitles.filter((subtitle) => {
      const base = subtitleBase(subtitle.name);
      return allVideos.some((video) => subtitleBase(video.name) === base);
    });
    const encoded: EncodedMedia = {
      videos: allVideos.slice(0, 8),
      subtitles: movieSubs.length > 0 ? movieSubs : subtitles.length === 1 ? subtitles : [],
    };
    return {
      itemId: identifier,
      title,
      type: "movie",
      year,
      poster,
      backdrop: poster,
      description: description || null,
      genres: subjects,
      cast,
      rating,
      runtimeMinutes:
        allVideos.reduce((longest, video) => Math.max(longest, video.durationSeconds ?? 0), 0) > 0
          ? Math.round(
              allVideos.reduce((longest, video) => Math.max(longest, video.durationSeconds ?? 0), 0) / 60,
            )
          : null,
      streamData: JSON.stringify(encoded),
    };
  }

  const groups = new Map<string, ArchiveVideo[]>();
  for (const video of allVideos) {
    const base = videoBase(video.name);
    const group = groups.get(base) ?? [];
    group.push(video);
    groups.set(base, group);
  }

  const seasonMap = new Map<number, Map<number, Episode>>();
  const usedPositions = new Set<string>();
  let fallbackEpisodeNumber = 1;

  for (const [base, videos] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const parsed = parseEpisodeKey(base);
    const season = Math.max(1, parsed.season || 1);
    let number = parsed.number ?? fallbackEpisodeNumber++;
    if (parsed.number === null) {
      const existingNumbers = new Set(
        [...(seasonMap.get(season)?.keys() ?? [])].map((entry) => Number(entry)),
      );
      while (existingNumbers.has(number)) number++;
    }
    let positionKey = `${season}-${number}`;
    if (parsed.number !== null && usedPositions.has(positionKey)) {
      // Duplicate encode of the same episode (for example ".mp4" and ".ia.mp4").
      continue;
    }
    while (usedPositions.has(positionKey)) {
      number++;
      positionKey = `${season}-${number}`;
    }
    usedPositions.add(positionKey);

    const baseName = subtitleBase(base);
    const episodeSubs = subtitleByBase.get(baseName) ?? [];
    const encoded: EncodedMedia = {
      videos,
      subtitles: episodeSubs,
    };
    const longest = videos.reduce((max, video) => Math.max(max, video.durationSeconds ?? 0), 0);
    const episode: Episode = {
      id: `s${season}e${number}`,
      title: parsed.title || `Episode ${number}`,
      season,
      number,
      poster,
      durationSeconds: longest > 0 ? Math.round(longest) : null,
      streamData: JSON.stringify(encoded),
    };

    const seasonEpisodes = seasonMap.get(season) ?? new Map<number, Episode>();
    if (!seasonEpisodes.has(number)) seasonEpisodes.set(number, episode);
    seasonMap.set(season, seasonEpisodes);
  }

  const seasons = uniqueSortedNumbers([...seasonMap.keys()]).map((seasonNumber) => {
    const episodes = [...(seasonMap.get(seasonNumber)?.values() ?? [])].sort(
      (a, b) => a.number - b.number,
    );
    return { number: seasonNumber, episodes };
  });

  const longestRuntime =
    allVideos.reduce((max, video) => Math.max(max, video.durationSeconds ?? 0), 0) || null;

  return {
    itemId: identifier,
    title,
    type: "series",
    year,
    poster,
    backdrop: poster,
    description: description || null,
    genres: subjects,
    cast,
    rating,
    runtimeMinutes: longestRuntime ? Math.round(longestRuntime / 60) : null,
    seasons,
  };
}

function archiveFileUrl(identifier: string, fileName: string): string {
  const encodedPath = fileName
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${ARCHIVE_BASE}/download/${encodeURIComponent(identifier)}/${encodedPath}`;
}

function formatBytes(bytes: number): string {
  if (!bytes) return "";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(mb))} MB`;
}

function streamSourcesFor(identifier: string, videos: ArchiveVideo[]): StreamSource[] {
  return videos.slice(0, 6).map((video) => {
    const ext = extensionOf(video.name);
    const type: StreamSource["type"] = ext === "webm" ? "webm" : "mp4";
    const quality = video.height ? `${video.height}p` : "Source";
    const size = formatBytes(video.sizeBytes);
    return {
      id: stableId([identifier, video.name]),
      url: archiveFileUrl(identifier, video.name),
      quality,
      label: size ? `${quality} · ${size}` : quality,
      type,
    };
  });
}

function subtitleSourcesFor(identifier: string, subtitles: ArchiveSubtitle[]): SubtitleSource[] {
  return subtitles.map((subtitle) => ({
    id: stableId([identifier, subtitle.name]),
    url: archiveFileUrl(identifier, subtitle.name),
    label: subtitle.label,
    language: subtitle.language,
    format: subtitle.format,
    default: subtitle.language === "en",
  }));
}

function decodeEncodedMedia(raw: string | undefined): EncodedMedia {
  if (!raw) return { videos: [], subtitles: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<EncodedMedia>;
    return {
      videos: Array.isArray(parsed.videos) ? parsed.videos : [],
      subtitles: Array.isArray(parsed.subtitles) ? parsed.subtitles : [],
    };
  } catch {
    return { videos: [], subtitles: [] };
  }
}

async function getHome(): Promise<ProviderHome> {
  const shelves: ProviderHome["shelves"] = [];

  const queries = [
    {
      title: "Public domain films",
      collections: ["feature_films"],
    },
    {
      title: "Classic television",
      collections: TV_COLLECTIONS,
    },
    {
      title: "Cartoons & curiosities",
      collections: SHORT_COLLECTIONS,
    },
    {
      title: "Silent era",
      collections: ["silent_films"],
    },
    {
      title: "Sci-fi & horror",
      collections: ["SciFi_Horror"],
    },
  ];

  const results = await Promise.allSettled(
    queries.map((query) =>
      advancedSearch(
        `mediatype:movies AND ${collectionClause(query.collections)} AND ${PLAYABLE_FORMAT_CLAUSE}`,
        1,
        18,
        "downloads desc",
      ),
    ),
  );

  results.forEach((result, index) => {
    if (result.status !== "fulfilled") return;
    const items = dedupeSummaries(
      result.value.docs
        .map(summaryFromDoc)
        .filter((item): item is MediaSummary => !!item),
    );
    if (items.length > 0) {
      shelves.push({ title: queries[index].title, items });
    }
  });

  if (shelves.length === 0) {
    throw new ProviderError("Internet Archive home page could not be loaded");
  }

  const dayIndex = Math.floor(Date.now() / 86_400_000) % FEATURED.length;
  const pick = FEATURED[dayIndex];
  const featured: MediaSummary = {
    itemId: pick.identifier,
    title: pick.title,
    type: "movie",
    year: pick.year,
    poster: `${ARCHIVE_BASE}/services/img/${encodeURIComponent(pick.identifier)}`,
    description: null,
  };

  return { shelves, featured };
}

async function getDetails(itemId: string): Promise<MediaDetails> {
  const metadata = await fetchMetadata(itemId);
  return parseArchiveItem(itemId, metadata);
}

async function getStreams(details: MediaDetails, episode?: Episode): Promise<ResolvedStreams> {
  const encoded = decodeEncodedMedia(details.type === "series" ? episode?.streamData : details.streamData);
  const sources = streamSourcesFor(details.itemId, encoded.videos);
  if (sources.length === 0) {
    throw new ProviderError("No browser-playable video file was found for this title");
  }
  return {
    sources,
    subtitles: subtitleSourcesFor(details.itemId, encoded.subtitles),
  };
}

export const internetArchiveProvider: Provider = {
  manifest: {
    id: "internet-archive",
    name: "Internet Archive",
    version: "1.0.0",
    description:
      "Public domain films, classic television and cartoons streamed directly from the Internet Archive.",
    language: "en",
    types: ["movie", "series"],
    builtIn: true,
    icon: "/icons/internet-archive.svg",
    homepage: "https://archive.org/",
    capabilities: { home: true, search: true, subtitles: true, hls: false },
  },
  allowedMediaHosts: ["archive.org"],
  getHome,
  search: searchArchive,
  getDetails,
  getStreams,
};
