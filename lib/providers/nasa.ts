import { ProviderError } from "@/lib/errors";
import { fetchJson, parseYear, stripHtml, USER_AGENT } from "@/lib/http";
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
  SubtitleSource,
} from "@/lib/providers/types";

const NASA_BASE = "https://images-api.nasa.gov";
const PAGE_SIZE = 24;

interface NasaItem {
  href?: string;
  data?: Array<Record<string, unknown>>;
  links?: Array<{ href?: string }>;
}

interface NasaSearchResponse {
  collection?: {
    items?: NasaItem[];
    metadata?: { total_hits?: number };
  };
}

interface NasaAssetResponse {
  collection?: {
    items?: Array<{ href?: string }>;
  };
}

export interface EncodedStreams {
  sources: StreamSource[];
  subtitles: SubtitleSource[];
}

const HOME_QUERIES = [
  { title: "Earth from orbit", query: "earth" },
  { title: "Moon & Artemis", query: "artemis moon" },
  { title: "Mars missions", query: "mars" },
  { title: "Space station life", query: "space station" },
  { title: "Rockets & launches", query: "rocket launch" },
];

function firstData(item: NasaItem): Record<string, unknown> {
  return item.data?.[0] ?? {};
}

function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value.trim() : "";
}

function posterFor(item: NasaItem): string | null {
  const href = item.links?.find((link) => typeof link.href === "string")?.href;
  return href ? href.replace(/^http:\/\//, "https://") : null;
}

function summaryFromItem(item: NasaItem): MediaSummary | null {
  const data = firstData(item);
  const id = stringField(data, "nasa_id");
  const title = stringField(data, "title");
  if (!id || !title) return null;
  return {
    itemId: id,
    title,
    type: "movie",
    year: parseYear(stringField(data, "date_created")),
    poster: posterFor(item),
    description: stripHtml(stringField(data, "description")).slice(0, 500) || null,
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

async function searchNasa(query: string, page: number): Promise<SearchResultPage> {
  const trimmed = query.trim();
  if (!trimmed) return { items: [], hasNext: false };
  const url = `${NASA_BASE}/search?media_type=video&q=${encodeURIComponent(trimmed)}&page=${page}&page_size=${PAGE_SIZE}`;
  const response = await fetchJson<NasaSearchResponse>(url);
  const items = (response.collection?.items ?? [])
    .map(summaryFromItem)
    .filter((item): item is MediaSummary => !!item);
  const total = Number(response.collection?.metadata?.total_hits ?? 0);
  return { items: dedupe(items), hasNext: page * PAGE_SIZE < total };
}

export function qualityLabel(href: string): string {
  const file = href.toLowerCase();
  if (file.includes("~orig")) return "Original";
  if (file.includes("~large")) return "Large";
  if (file.includes("~medium")) return "Medium";
  if (file.includes("~small") && !file.includes("~small_")) return "Small";
  if (file.includes("~mobile")) return "Mobile";
  return "Source";
}

export function streamsFromAssets(nasaId: string, hrefs: string[]): EncodedStreams {
  const videos = hrefs
    .map((href) => href.replace(/^http:\/\//, "https://"))
    .filter((href) => /\.mp4$/i.test(href) && !/~preview\.mp4$/i.test(href));
  const seen = new Set<string>();
  const sources: StreamSource[] = [];
  for (const href of videos) {
    if (seen.has(href)) continue;
    seen.add(href);
    sources.push({
      id: stableId([nasaId, href]),
      url: href,
      quality: qualityLabel(href),
      label: qualityLabel(href),
      type: "mp4",
    });
  }
  const subtitles = hrefs
    .map((href) => href.replace(/^http:\/\//, "https://"))
    .filter((href) => /\.srt$/i.test(href))
    .slice(0, 4)
    .map((href, index) => ({
      id: stableId([nasaId, href]),
      url: href,
      label: index === 0 ? "English captions" : `Captions ${index + 1}`,
      language: "en",
      format: "srt" as const,
      default: index === 0,
    }));
  return { sources, subtitles };
}

async function fetchAssets(nasaId: string): Promise<string[]> {
  const url = `${NASA_BASE}/asset/${encodeURIComponent(nasaId)}`;
  const response = await fetchJson<NasaAssetResponse>(url, {
    headers: { "user-agent": USER_AGENT },
  });
  return (response.collection?.items ?? [])
    .map((item) => item.href)
    .filter((href): href is string => typeof href === "string");
}

async function getHome(): Promise<ProviderHome> {
  const results = await Promise.allSettled(
    HOME_QUERIES.map(async (entry) => {
      const page = await searchNasa(entry.query, 1);
      return { ...entry, items: page.items.slice(0, 12) };
    }),
  );

  const shelves = [];
  for (const result of results) {
    if (result.status !== "fulfilled" || result.value.items.length === 0) continue;
    shelves.push({ title: result.value.title, items: result.value.items });
  }
  if (shelves.length === 0) {
    throw new ProviderError("NASA's media library could not be reached");
  }

  const dayIndex = Math.floor(Date.now() / 86_400_000) % HOME_QUERIES.length;
  const featuredQuery = HOME_QUERIES[dayIndex];
  const featuredPage = await searchNasa(featuredQuery.query, 1).catch(() => null);
  const featured = featuredPage?.items[0] ?? shelves[0].items[0] ?? null;

  return { shelves, featured };
}

async function getDetails(itemId: string): Promise<MediaDetails> {
  const url = `${NASA_BASE}/search?nasa_id=${encodeURIComponent(itemId)}`;
  const response = await fetchJson<NasaSearchResponse>(url);
  const item = (response.collection?.items ?? [])[0];
  const summary = item ? summaryFromItem(item) : null;
  if (!summary) throw new ProviderError("NASA could not find this title");

  const data = item ? firstData(item) : {};
  const keywords = Array.isArray(data.keywords)
    ? data.keywords.filter((entry): entry is string => typeof entry === "string").slice(0, 8)
    : [];
  const center = stringField(data, "center");
  const credits = [
    stringField(data, "photographer"),
    stringField(data, "secondary_creator"),
    center ? `NASA ${center}` : "",
  ].filter(Boolean);

  const hrefs = await fetchAssets(itemId);
  const encoded = streamsFromAssets(itemId, hrefs);
  if (encoded.sources.length === 0) {
    throw new ProviderError("NASA listed this item without a downloadable video");
  }

  return {
    ...summary,
    type: "movie",
    backdrop: summary.poster ?? null,
    description: stripHtml(stringField(data, "description")).slice(0, 6000) || null,
    genres: keywords,
    cast: credits,
    rating: null,
    runtimeMinutes: null,
    streamData: JSON.stringify(encoded),
  };
}

function decodeStreamData(raw: string | undefined): EncodedStreams | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as EncodedStreams;
    if (!Array.isArray(parsed.sources)) return null;
    return { sources: parsed.sources, subtitles: Array.isArray(parsed.subtitles) ? parsed.subtitles : [] };
  } catch {
    return null;
  }
}

async function getStreams(details: MediaDetails, _episode?: Episode): Promise<ResolvedStreams> {
  const encoded =
    decodeStreamData(details.streamData) ??
    streamsFromAssets(details.itemId, await fetchAssets(details.itemId));
  if (encoded.sources.length === 0) {
    throw new ProviderError("No browser-playable NASA video was found for this title");
  }
  return encoded;
}

export const nasaProvider: Provider = {
  manifest: {
    id: "nasa",
    name: "NASA",
    version: "1.0.0",
    description:
      "NASA's public video library: missions, launches, documentaries, Earth from orbit and the space station.",
    language: "en",
    types: ["movie"],
    builtIn: true,
    icon: "/icons/nasa.svg",
    homepage: "https://images.nasa.gov/",
    capabilities: { home: true, search: true, subtitles: true, hls: false },
  },
  allowedMediaHosts: ["images-assets.nasa.gov"],
  getHome,
  search: async (query: string, page: number, _options?: SearchOptions) => searchNasa(query, page),
  getDetails,
  getStreams,
};
