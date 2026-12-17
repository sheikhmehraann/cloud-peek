import { ProviderError } from "@/lib/errors";
import { fetchJson } from "@/lib/http";
import type {
  Episode,
  MediaDetails,
  MediaSummary,
  Provider,
  ProviderHome,
  ProviderShelf,
  ResolvedStreams,
  SearchOptions,
  SearchResultPage,
} from "@/lib/providers/types";
import {
  parsePeerTubeItemId,
  peerTubeDetails,
  peerTubeSources,
  peerTubeSubtitles,
  peerTubeSummary,
  type PeerTubeInstance,
  type PeerTubeVideo,
} from "@/lib/providers/peertube-parse";

const PAGE_SIZE = 12;
const HOME_SIZE = 8;
const REQUEST_TIMEOUT_MS = 12_000;

/**
 * Curated public PeerTube instances that answer `isLocal=true`. Entries with
 * `homeSort` contribute a home shelf; the rest widen search only.
 */
export const PEERTUBE_INSTANCES: PeerTubeInstance[] = [
  {
    host: "video.blender.org",
    label: "Blender open movies",
    homeQuery: "open movie",
    homeSort: "-match",
  },
  { host: "framatube.org", label: "Framatube", homeQuery: "", homeSort: "-trending" },
  { host: "makertube.net", label: "MakerTube", homeQuery: "", homeSort: "-trending" },
  { host: "tilvids.com", label: "TILvids", homeQuery: "", homeSort: "-trending" },
  { host: "diode.zone", label: "Diode Zone", homeQuery: "", homeSort: "-trending" },
  { host: "lone.earth", label: "Lone Earth", homeQuery: "", homeSort: "-trending" },
  { host: "peertube.dngr.us", label: "PeerTube community" },
  { host: "tube.blueben.net", label: "BlueBen" },
  { host: "peertube.linuxrocks.online", label: "LinuxRocks" },
  { host: "peertube.tech", label: "PeerTube Tech" },
  { host: "videos.pair2jeux.tube", label: "Pair2Jeux" },
  { host: "dalek.zone", label: "Dalek Zone" },
  { host: "video.lemediatv.fr", label: "Le Média TV" },
  { host: "peertube.kx.studio", label: "KX Studio" },
];

const INSTANCE_ORDER = new Map(PEERTUBE_INSTANCES.map((instance, index) => [instance.host, index]));

interface PeerTubeVideoList {
  total?: number;
  data?: PeerTubeVideo[];
}

function instanceByHost(host: string): PeerTubeInstance | null {
  return PEERTUBE_INSTANCES.find((instance) => instance.host === host) ?? null;
}

function listUrl(
  instance: PeerTubeInstance,
  query: string,
  page: number,
  count: number,
  sort: string,
): string {
  const params = new URLSearchParams({
    count: String(count),
    start: String(Math.max(0, (page - 1) * count)),
    sort: query ? "-match" : sort,
    nsfw: "false",
    isLocal: "true",
  });
  if (query) {
    params.set("search", query);
    return `https://${instance.host}/api/v1/search/videos?${params.toString()}`;
  }
  return `https://${instance.host}/api/v1/videos?${params.toString()}`;
}

async function fetchVideos(
  instance: PeerTubeInstance,
  query: string,
  page: number,
  count: number,
  sort: string,
): Promise<PeerTubeVideoList> {
  return fetchJson<PeerTubeVideoList>(
    listUrl(instance, query, page, count, sort),
    { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
    REQUEST_TIMEOUT_MS,
  );
}

async function fetchVideo(instance: PeerTubeInstance, uuid: string): Promise<PeerTubeVideo | null> {
  try {
    return await fetchJson<PeerTubeVideo>(
      `https://${instance.host}/api/v1/videos/${encodeURIComponent(uuid)}`,
      { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
      REQUEST_TIMEOUT_MS,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("HTTP 404")) return null;
    throw new ProviderError(`PeerTube (${instance.host}) did not respond`);
  }
}

async function getHome(): Promise<ProviderHome> {
  const featured = PEERTUBE_INSTANCES.filter((instance) => instance.homeSort);
  const results = await Promise.allSettled(
    featured.map(async (instance) => {
      const list = await fetchVideos(
        instance,
        instance.homeQuery ?? "",
        1,
        HOME_SIZE,
        instance.homeSort ?? "-trending",
      );
      const items = (list.data ?? [])
        .filter((video) => video.isLocal !== false)
        .map((video) => peerTubeSummary(video, instance))
        .filter((item): item is NonNullable<typeof item> => item !== null);
      return { instance, items };
    }),
  );

  const shelves: ProviderShelf[] = [];
  for (const result of results) {
    if (result.status !== "fulfilled" || result.value.items.length === 0) continue;
    shelves.push({
      title: result.value.instance.label,
      items: result.value.items,
    });
  }

  return { shelves };
}

function foldText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

const NON_WORD = /[^a-z0-9]/;

function relevanceRank(title: string, needle: string): number {
  const lower = foldText(title);
  if (lower === needle) return 0;
  if (lower.startsWith(needle)) return 1;
  const index = lower.indexOf(needle);
  if (index === -1) return 4;
  const prev = lower[index - 1] ?? "";
  const next = lower[index + needle.length] ?? "";
  if (NON_WORD.test(prev) || next === "" || NON_WORD.test(next)) return 2;
  return 3;
}

async function searchVideos(
  query: string,
  page: number,
  options?: SearchOptions,
): Promise<SearchResultPage> {
  if (options?.type === "series") return { items: [], hasNext: false };
  const trimmed = query.trim();
  if (!trimmed) return { items: [], hasNext: false };

  const results = await Promise.allSettled(
    PEERTUBE_INSTANCES.map(async (instance) => {
      const list = await fetchVideos(instance, trimmed, page, PAGE_SIZE, "-match");
      const items = (list.data ?? [])
        .filter((video) => video.isLocal === true)
        .map((video) => peerTubeSummary(video, instance))
        .filter((item): item is NonNullable<typeof item> => item !== null);
      return { items, total: list.total ?? 0 };
    }),
  );

  const totals: number[] = [];
  const seen = new Set<string>();
  const unique: MediaSummary[] = [];
  const titles = new Set<string>();
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    totals.push(result.value.total);
    for (const item of result.value.items) {
      if (seen.has(item.itemId)) continue;
      seen.add(item.itemId);
      const titleKey = `${foldText(item.title).replace(/\s+/g, " ")}|${item.year ?? ""}`;
      if (titles.has(titleKey)) continue;
      titles.add(titleKey);
      unique.push(item);
    }
  }

  const needle = foldText(trimmed);
  const tokens = needle.split(/\s+/).filter(Boolean);
  const matchesAll = unique.filter((item) => {
    const title = foldText(item.title);
    return tokens.every((token) => title.includes(token));
  });
  const relevant =
    matchesAll.length > 0
      ? matchesAll
      : tokens.length > 1
        ? unique.filter((item) => {
            const title = foldText(item.title);
            return tokens.some((token) => title.includes(token));
          })
        : [];
  const items = relevant.sort((a, b) => {
    const relevance = relevanceRank(a.title, needle) - relevanceRank(b.title, needle);
    if (relevance !== 0) return relevance;
    const hostA = a.itemId.split("|")[0];
    const hostB = b.itemId.split("|")[0];
    const order = (INSTANCE_ORDER.get(hostA) ?? 99) - (INSTANCE_ORDER.get(hostB) ?? 99);
    if (order !== 0) return order;
    return (b.year ?? 0) - (a.year ?? 0);
  });

  const hasNext = items.length > 0 && totals.some((total) => total > page * PAGE_SIZE);
  return { items, hasNext };
}

async function getDetails(itemId: string): Promise<MediaDetails> {
  const parsed = parsePeerTubeItemId(itemId);
  if (!parsed) throw new ProviderError("Invalid PeerTube video id", 400);
  const instance = instanceByHost(parsed.host);
  if (!instance) throw new ProviderError("PeerTube instance is not enabled", 400);
  const video = await fetchVideo(instance, parsed.uuid);
  if (!video) throw new ProviderError("PeerTube video is unavailable", 404);
  const details = peerTubeDetails(video, instance);
  if (!details) throw new ProviderError("PeerTube video has no playable file", 404);
  return details;
}

function streamsFromData(streamData: string | undefined): ResolvedStreams | null {
  if (!streamData) return null;
  try {
    const parsed = JSON.parse(streamData) as Partial<ResolvedStreams>;
    if (Array.isArray(parsed.sources) && parsed.sources.length > 0) {
      return {
        sources: parsed.sources,
        subtitles: Array.isArray(parsed.subtitles) ? parsed.subtitles : [],
      };
    }
  } catch {
    // fall through and re-resolve from the API
  }
  return null;
}

async function getStreams(details: MediaDetails, _episode?: Episode): Promise<ResolvedStreams> {
  const encoded = streamsFromData(details.streamData);
  if (encoded) return encoded;
  const parsed = parsePeerTubeItemId(details.itemId);
  if (!parsed) throw new ProviderError("Invalid PeerTube video id", 400);
  const instance = instanceByHost(parsed.host);
  if (!instance) throw new ProviderError("PeerTube instance is not enabled", 400);
  const video = await fetchVideo(instance, parsed.uuid);
  if (!video) throw new ProviderError("PeerTube video is unavailable", 404);
  const sources = peerTubeSources(video, instance);
  if (sources.length === 0) throw new ProviderError("PeerTube video has no playable file", 404);
  return { sources, subtitles: peerTubeSubtitles(video, instance) };
}

export const peerTubeProvider: Provider = {
  manifest: {
    id: "peertube",
    name: "PeerTube",
    version: "1.0.0",
    description:
      "Federated video from public PeerTube instances: Blender open movies, Framatube, MakerTube, TILvids, Diode Zone, Lone Earth, PeerTube Tech and more.",
    language: "en",
    types: ["movie"],
    builtIn: true,
    icon: "/icons/peertube.svg",
    homepage: "https://joinpeertube.org/",
    capabilities: { home: true, search: true, subtitles: true, hls: true },
  },
  allowedMediaHosts: [
    "video.blender.org",
    "framatube.org",
    "makertube.net",
    "media.makertube.net",
    "tilvids.com",
    "diode.zone",
    "lone.earth",
    "cdn.lone.earth",
    "peertube.dngr.us",
    "tube.blueben.net",
    "peertube.linuxrocks.online",
    "peertube.tech",
    "storage.peertube.tech",
    "videos.pair2jeux.tube",
    "dalek.zone",
    "video.lemediatv.fr",
    "cdn.octos3.fr",
    "peertube.kx.studio",
  ],
  getHome,
  search: searchVideos,
  getDetails,
  getStreams,
};
