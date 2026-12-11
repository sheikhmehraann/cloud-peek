import { ProviderError } from "@/lib/errors";
import { fetchJson, parseYear, stripHtml, toArray } from "@/lib/http";
import { stableId } from "@/lib/media/id";
import type {
  Episode,
  MediaDetails,
  MediaSummary,
  Provider,
  ProviderHome,
  ResolvedStreams,
  SearchOptions,
  SearchResultPage,
  StreamSource,
} from "@/lib/providers/types";

const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const PAGE_SIZE = 24;

interface CommonsDerivative {
  src?: string;
  type?: string;
  height?: number;
  transcodekey?: string;
}

interface CommonsVideoInfo {
  url?: string;
  thumburl?: string;
  duration?: number;
  size?: number;
  width?: number;
  height?: number;
  derivatives?: CommonsDerivative[];
  extmetadata?: Record<string, { value?: unknown }>;
}

interface CommonsPage {
  pageid?: number;
  title?: string;
  index?: number;
  videoinfo?: CommonsVideoInfo[];
}

interface CommonsResponse {
  query?: { pages?: Record<string, CommonsPage> };
  continue?: { gsroffset?: number };
}

interface EncodedStreams {
  sources: StreamSource[];
  subtitles: [];
}

const HOME_QUERIES = [
  { title: "Films from the Commons", query: "public domain film" },
  { title: "Commons cartoons", query: "public domain cartoon" },
  { title: "The silent era", query: "silent film" },
  { title: "Open documentaries", query: "documentary" },
  { title: "Commons animation", query: "animation" },
];

function cleanUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.search = "";
    return url.toString();
  } catch {
    return raw;
  }
}

function metaValue(info: CommonsVideoInfo, key: string): string {
  const raw = info.extmetadata?.[key]?.value;
  if (typeof raw === "string") return stripHtml(raw);
  if (typeof raw === "number") return String(raw);
  if (Array.isArray(raw)) return raw.filter((entry): entry is string => typeof entry === "string").join(", ");
  return "";
}

export function commonsTitle(pageTitle: string): string {
  return pageTitle
    .replace(/^File:/i, "")
    .replace(/\.(webm|ogv|ogg|mp4|mov|m4v)$/i, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function posterFor(page: CommonsPage, info: CommonsVideoInfo): string | null {
  if (info.thumburl) return cleanUrl(info.thumburl);
  const fileName = page.title?.replace(/^File:/i, "");
  if (!fileName) return null;
  return `https://commons.wikimedia.org/wiki/Special:Redirect/file/${encodeURIComponent(fileName)}?width=480`;
}

function summaryFromPage(page: CommonsPage): MediaSummary | null {
  const info = page.videoinfo?.[0];
  const title = page.title ? commonsTitle(page.title) : "";
  if (!info || !title) return null;
  const published = metaValue(info, "DateTimeOriginal") || metaValue(info, "DateTime");
  return {
    itemId: page.title ?? title,
    title,
    type: "movie",
    year: parseYear(published) ?? parseYear(title),
    poster: posterFor(page, info),
    description: (metaValue(info, "ImageDescription") || "").slice(0, 500) || null,
  };
}

function dedupe(items: MediaSummary[]): MediaSummary[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.itemId)) return false;
    seen.add(item.itemId);
    return true;
  });
}

function sortPages(response: CommonsResponse): CommonsPage[] {
  return Object.values(response.query?.pages ?? {})
    .filter((page) => Array.isArray(page.videoinfo) && page.videoinfo.length > 0)
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}

async function queryCommons(query: string, page: number): Promise<CommonsResponse> {
  const offset = Math.max(0, (page - 1) * PAGE_SIZE);
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: `filetype:video ${query}`.trim(),
    gsrnamespace: "6",
    gsrlimit: String(PAGE_SIZE),
    prop: "videoinfo",
    viprop: "url|derivatives|extmetadata|size|dimensions",
    viurlwidth: "480",
    format: "json",
    origin: "*",
  });
  if (offset > 0) params.set("gsroffset", String(offset));
  return fetchJson<CommonsResponse>(`${COMMONS_API}?${params.toString()}`, {}, 25_000);
}

async function searchCommons(query: string, page: number): Promise<SearchResultPage> {
  const trimmed = query.trim();
  if (!trimmed) return { items: [], hasNext: false };
  const response = await queryCommons(trimmed, page);
  const items = sortPages(response)
    .map(summaryFromPage)
    .filter((item): item is MediaSummary => !!item);
  return { items: dedupe(items), hasNext: Boolean(response.continue?.gsroffset) };
}

function sourceType(type: string | undefined): StreamSource["type"] | null {
  if (!type) return null;
  if (type.startsWith("video/webm")) return "webm";
  if (type.startsWith("video/mp4")) return "mp4";
  return null;
}

function extensionType(url: string): StreamSource["type"] | null {
  const path = url.split("?")[0]?.toLowerCase() ?? "";
  if (path.endsWith(".webm")) return "webm";
  if (path.endsWith(".mp4") || path.endsWith(".m4v")) return "mp4";
  return null;
}

function sourcesFor(page: CommonsPage): StreamSource[] {
  const info = page.videoinfo?.[0];
  const title = page.title ? commonsTitle(page.title) : "";
  if (!info || !title) return [];

  const sources: StreamSource[] = [];
  const seen = new Set<string>();

  const derivatives = (info.derivatives ?? [])
    .filter((entry): entry is CommonsDerivative & { src: string } => typeof entry.src === "string")
    .map((entry) => ({
      ...entry,
      src: cleanUrl(entry.src),
      format: sourceType(entry.type) ?? extensionType(entry.src),
    }))
    .filter(
      (entry): entry is CommonsDerivative & { src: string; format: StreamSource["type"] } =>
        !!entry.format,
    )
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0));

  for (const entry of derivatives.slice(0, 5)) {
    if (seen.has(entry.src)) continue;
    seen.add(entry.src);
    const height = entry.height ? `${entry.height}p` : "Transcode";
    sources.push({
      id: stableId([title, entry.src]),
      url: entry.src,
      quality: height,
      label: `${height} ${entry.format.toUpperCase()}`,
      type: entry.format,
    });
  }

  // The original file is a reliable fallback when a transcode is unavailable.
  if (info.url) {
    const original = cleanUrl(info.url);
    const format = extensionType(original);
    if (format && !seen.has(original)) {
      sources.push({
        id: stableId([title, original]),
        url: original,
        quality: "Original",
        label: "Original file",
        type: format,
      });
    }
  }

  return sources;
}

async function getHome(): Promise<ProviderHome> {
  const results = await Promise.allSettled(
    HOME_QUERIES.map(async (entry) => {
      const page = await searchCommons(entry.query, 1);
      return { ...entry, items: page.items.slice(0, 12) };
    }),
  );

  const shelves = [];
  for (const result of results) {
    if (result.status !== "fulfilled" || result.value.items.length === 0) continue;
    shelves.push({ title: result.value.title, items: result.value.items });
  }
  if (shelves.length === 0) {
    throw new ProviderError("Wikimedia Commons could not be reached");
  }

  const dayIndex = Math.floor(Date.now() / 86_400_000) % shelves.length;
  return { shelves, featured: shelves[dayIndex]?.items[0] ?? null };
}

async function getDetails(itemId: string): Promise<MediaDetails> {
  const params = new URLSearchParams({
    action: "query",
    titles: itemId,
    prop: "videoinfo",
    viprop: "url|derivatives|extmetadata|size|dimensions",
    viurlwidth: "480",
    format: "json",
    origin: "*",
  });
  const response = await fetchJson<CommonsResponse>(`${COMMONS_API}?${params.toString()}`, {}, 25_000);
  const page = sortPages(response)[0];
  const summary = page ? summaryFromPage(page) : null;
  if (!page || !summary) throw new ProviderError("Wikimedia Commons could not find this file");

  const info = page.videoinfo?.[0] ?? {};
  const description = metaValue(info, "ImageDescription");
  const license = metaValue(info, "LicenseShortName");
  const artist = metaValue(info, "Artist");
  const published = metaValue(info, "DateTimeOriginal") || metaValue(info, "DateTime");
  const durationSeconds = typeof info.duration === "number" ? info.duration : 0;
  const sources = sourcesFor(page);
  if (sources.length === 0) {
    throw new ProviderError("This Commons file has no browser-playable video");
  }

  return {
    ...summary,
    type: "movie",
    backdrop: summary.poster ?? null,
    description: description.slice(0, 6000) || null,
    genres: [license, "Public domain video"].filter(Boolean).slice(0, 4),
    cast: artist ? toArray(artist) : [],
    rating: null,
    runtimeMinutes: durationSeconds > 0 ? Math.max(1, Math.round(durationSeconds / 60)) : null,
    streamData: JSON.stringify({ sources, subtitles: [] } satisfies EncodedStreams),
    year: parseYear(published) ?? summary.year,
  };
}

async function getStreams(details: MediaDetails, _episode?: Episode): Promise<ResolvedStreams> {
  if (details.streamData) {
    try {
      const parsed = JSON.parse(details.streamData) as EncodedStreams;
      if (Array.isArray(parsed.sources) && parsed.sources.length > 0) {
        return { sources: parsed.sources, subtitles: [] };
      }
    } catch {
      // fall through and re-resolve
    }
  }
  const fresh = await getDetails(details.itemId);
  const encoded = JSON.parse(fresh.streamData ?? "{}") as EncodedStreams;
  if (!Array.isArray(encoded.sources) || encoded.sources.length === 0) {
    throw new ProviderError("No browser-playable Commons video was found");
  }
  return { sources: encoded.sources, subtitles: [] };
}

export const wikimediaProvider: Provider = {
  manifest: {
    id: "wikimedia-commons",
    name: "Wikimedia Commons",
    version: "1.0.0",
    description:
      "Public-domain and freely licensed films, cartoons and documentaries hosted by Wikimedia Commons.",
    language: "en",
    types: ["movie"],
    builtIn: true,
    icon: "/icons/wikimedia.svg",
    homepage: "https://commons.wikimedia.org/wiki/Category:Videos",
    capabilities: { home: true, search: true, subtitles: false, hls: false },
  },
  allowedMediaHosts: ["upload.wikimedia.org"],
  getHome,
  search: async (query: string, page: number, _options?: SearchOptions) => searchCommons(query, page),
  getDetails,
  getStreams,
};
