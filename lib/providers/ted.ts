import { ProviderError } from "@/lib/errors";
import { fetchWithTimeout, parseYear, stripHtml, USER_AGENT } from "@/lib/http";
import { TtlCache } from "@/lib/cache";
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

const TED_BASE = "https://www.ted.com";
const PAGE_SIZE = 30;

interface TedPhoto {
  url?: string;
  aspectRatioName?: string;
  width?: number;
  height?: number;
}

interface TedSpeaker {
  firstname?: string;
  middlename?: string;
  lastname?: string;
  name?: { full?: string };
}

interface TedTopic {
  name?: string;
}

interface TedTalk {
  __typename?: string;
  id?: string;
  slug?: string;
  title?: string;
  description?: string;
  speakers?: Array<string | TedSpeaker> | { nodes?: TedSpeaker[] };
  durationSeconds?: number;
  duration?: number;
  thumbnailUrl?: string;
  primaryImageSet?: TedPhoto[];
  images?: TedPhoto[];
  publishedAt?: string;
  recordedOn?: string;
  presenterDisplayName?: string;
  videoContext?: string;
  topics?: { nodes?: TedTopic[] };
  videoPlayerData?: {
    resources?: {
      h264?: Array<{ file?: string; bitrate?: number }>;
    };
    resourcesHls?: unknown;
  };
  hlsUrl?: string;
}

interface TedSearchPayload {
  results?: TedTalk[];
  pageInfo?: { page?: number; hasNext?: boolean; totalCount?: number };
}

interface TedNextData {
  props?: {
    pageProps?: {
      initial?: TedSearchPayload;
      initialNewest?: TedTalk[];
      search?: TedSearchPayload;
      talks?: TedTalk[];
      name?: string;
      query?: { q?: string };
      videoData?: TedTalk;
    };
  };
}

interface EncodedStreams {
  sources: StreamSource[];
  subtitles: [];
}

const detailCache = new TtlCache<string, MediaDetails>(15 * 60 * 1000, 120);
const searchCache = new TtlCache<string, SearchResultPage>(5 * 60 * 1000, 120);
const homeCache = new TtlCache<string, ProviderHome>(5 * 60 * 1000, 4);

function nextData(html: string): TedNextData | null {
  const match = html.match(
    /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/,
  );
  if (!match) return null;
  try {
    return JSON.parse(match[1]) as TedNextData;
  } catch {
    return null;
  }
}

async function fetchTedPage(pathname: string): Promise<TedNextData> {
  const response = await fetchWithTimeout(
    `${TED_BASE}${pathname}`,
    {
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml",
        "accept-language": "en-US,en;q=0.9",
      },
      redirect: "follow",
    },
    30_000,
  );
  if (!response.ok) {
    throw new ProviderError(`TED returned HTTP ${response.status}`);
  }
  const html = await response.text();
  const data = nextData(html);
  if (!data?.props?.pageProps) {
    throw new ProviderError("TED page data could not be parsed");
  }
  return data;
}

function posterFor(talk: TedTalk): string | null {
  if (talk.thumbnailUrl) return talk.thumbnailUrl.replace(/^http:\/\//, "https://");
  const images = talk.images ?? talk.primaryImageSet ?? [];
  const wide =
    images.find((image) => image.aspectRatioName === "16x9") ??
    images.find((image) => (image.width ?? 0) >= (image.height ?? 0)) ??
    images[0];
  return wide?.url ? wide.url.replace(/^http:\/\//, "https://") : null;
}

function speakerName(speaker: string | TedSpeaker): string {
  if (typeof speaker === "string") return speaker.trim();
  if (speaker.name?.full) return speaker.name.full.trim();
  return [speaker.firstname, speaker.middlename, speaker.lastname]
    .filter(Boolean)
    .join(" ")
    .trim();
}

function speakerNames(speakers: TedTalk["speakers"]): string[] {
  if (!speakers) return [];
  if (Array.isArray(speakers)) {
    return speakers.map(speakerName).filter(Boolean).slice(0, 8);
  }
  return (speakers.nodes ?? []).map(speakerName).filter(Boolean).slice(0, 8);
}

export function summaryFromTalk(talk: TedTalk): MediaSummary | null {
  const slug = talk.slug ?? "";
  const title = talk.title?.trim() ?? "";
  if (!slug || !title) return null;
  const published = talk.publishedAt ?? talk.recordedOn ?? "";
  return {
    itemId: slug,
    title,
    type: "movie",
    year: parseYear(published),
    poster: posterFor(talk),
    description: talk.description ? stripHtml(talk.description).slice(0, 400) : null,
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

async function searchTed(query: string, page: number): Promise<SearchResultPage> {
  const trimmed = query.trim();
  if (!trimmed) return { items: [], hasNext: false };
  const safePage = Math.max(1, Math.min(page, 60));
  const cacheKey = `${trimmed.toLowerCase()}|${safePage}`;
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  const data = await fetchTedPage(
    `/search?q=${encodeURIComponent(trimmed.slice(0, 160))}&cat=videos&page=${safePage}`,
  );
  const payload = data.props?.pageProps?.search;
  const items = dedupe(
    (payload?.results ?? [])
      .filter((talk) => talk.__typename === "SearchTalk")
      .map(summaryFromTalk)
      .filter((item): item is MediaSummary => !!item),
  );
  const result = { items, hasNext: Boolean(payload?.pageInfo?.hasNext) };
  searchCache.set(cacheKey, result);
  return result;
}

const HOME_TOPICS = [
  { title: "TED technology", topic: "technology" },
  { title: "TED science", topic: "science" },
  { title: "TED design", topic: "design" },
  { title: "TED global issues", topic: "global-issues" },
  { title: "TED business", topic: "business" },
];

async function getHome(): Promise<ProviderHome> {
  const cached = homeCache.get("home");
  if (cached) return cached;

  const results = await Promise.allSettled(
    HOME_TOPICS.map(async (entry) => {
      const data = await fetchTedPage(`/topics/${entry.topic}`);
      const talks = data.props?.pageProps?.talks ?? [];
      const items = dedupe(
        talks
          .map(summaryFromTalk)
          .filter((item): item is MediaSummary => !!item)
          .slice(0, 12),
      );
      return { ...entry, items };
    }),
  );

  const shelves = [];
  for (const result of results) {
    if (result.status !== "fulfilled" || result.value.items.length === 0) continue;
    shelves.push({ title: result.value.title, items: result.value.items });
  }
  if (shelves.length === 0) {
    throw new ProviderError("TED could not be reached");
  }

  const dayIndex = Math.floor(Date.now() / 86_400_000) % shelves.length;
  const home: ProviderHome = {
    shelves,
    featured: shelves[dayIndex]?.items[0] ?? shelves[0].items[0] ?? null,
  };
  homeCache.set("home", home);
  return home;
}

function h264Sources(slug: string, resources: TedTalk["videoPlayerData"]): StreamSource[] {
  const files = resources?.resources?.h264 ?? [];
  const sources: StreamSource[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    const url = (file.file ?? "").replace(/^http:\/\//, "https://");
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const bitrate = Number(file.bitrate ?? 0);
    const quality =
      bitrate >= 2000 ? "High" : bitrate >= 1000 ? "Medium" : bitrate > 0 ? "Low" : "Source";
    sources.push({
      id: stableId([slug, url]),
      url,
      quality,
      label: bitrate > 0 ? `${quality} · ${bitrate} kbps` : quality,
      type: "mp4",
    });
  }
  return sources.sort((a, b) => b.label.localeCompare(a.label));
}

async function getDetails(itemId: string): Promise<MediaDetails> {
  const slug = itemId.trim();
  if (!/^[a-z0-9_+%-]{2,200}$/i.test(slug)) {
    throw new ProviderError("Invalid TED talk identifier");
  }
  const cached = detailCache.get(slug);
  if (cached) return cached;

  const data = await fetchTedPage(`/talks/${encodeURIComponent(slug)}`);
  const video = data.props?.pageProps?.videoData;
  if (!video || !video.title) {
    throw new ProviderError("TED could not find this talk");
  }

  const sources = h264Sources(slug, video.videoPlayerData);
  const hlsUrl = (video.hlsUrl ?? "").replace(/^http:\/\//, "https://");
  if (hlsUrl) {
    sources.push({
      id: stableId([slug, hlsUrl]),
      url: hlsUrl,
      quality: "Auto",
      label: "Auto (HLS)",
      type: "hls",
    });
  }
  if (sources.length === 0) {
    throw new ProviderError("TED did not expose a playable stream for this talk");
  }

  const genres = (video.topics?.nodes ?? [])
    .map((topic) => topic.name?.trim() ?? "")
    .filter(Boolean)
    .slice(0, 8);
  const cast = speakerNames(video.speakers);
  const published = video.publishedAt ?? video.recordedOn ?? "";
  const durationSeconds = Number(video.duration ?? video.durationSeconds ?? 0);
  const encoded: EncodedStreams = { sources, subtitles: [] };

  const details: MediaDetails = {
    itemId: slug,
    title: video.title.trim(),
    type: "movie",
    year: parseYear(published),
    poster: posterFor(video),
    backdrop: posterFor(video),
    description: video.description ? stripHtml(video.description).slice(0, 6000) : null,
    genres: genres.length > 0 ? genres : video.videoContext ? [video.videoContext] : [],
    cast,
    rating: null,
    runtimeMinutes:
      Number.isFinite(durationSeconds) && durationSeconds > 0
        ? Math.max(1, Math.round(durationSeconds / 60))
        : null,
    streamData: JSON.stringify(encoded),
  };
  detailCache.set(slug, details);
  return details;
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
  try {
    const parsed = JSON.parse(fresh.streamData ?? "{}") as EncodedStreams;
    if (Array.isArray(parsed.sources) && parsed.sources.length > 0) {
      return { sources: parsed.sources, subtitles: [] };
    }
  } catch {
    // fall through
  }
  throw new ProviderError("TED did not expose a playable stream for this talk");
}

export const tedProvider: Provider = {
  manifest: {
    id: "ted",
    name: "TED",
    version: "1.0.0",
    description:
      "TED talks on technology, science, design, global issues and business, streamed from TED's public video library.",
    language: "en",
    types: ["movie"],
    builtIn: true,
    icon: "/icons/ted.svg",
    homepage: "https://www.ted.com/talks",
    capabilities: { home: true, search: true, subtitles: false, hls: true },
  },
  allowedMediaHosts: ["tedcdn.com", "hls.ted.com", "download.ted.com"],
  getHome,
  search: async (query: string, page: number, _options?: SearchOptions) => searchTed(query, page),
  getDetails,
  getStreams,
};
