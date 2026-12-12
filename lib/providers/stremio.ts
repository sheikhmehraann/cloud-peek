import "server-only";
import { TtlCache, cachedFetch } from "@/lib/cache";
import { ProviderError } from "@/lib/errors";
import { parseYear, stripHtml } from "@/lib/http";
import { stableId } from "@/lib/media/id";
import {
  fetchCatalog,
  fetchMeta,
  fetchStreams,
  fetchSubtitles,
  type AddonMeta,
  type AddonStream,
} from "@/lib/addons/client";
import { getEnabledAddons, ensureDefaultAddons, type InstalledAddon } from "@/lib/addons/registry";
import { addonHasResource, type AddonCatalog } from "@/lib/addons/schema";
import { resolveVidlinkPlayback } from "@/lib/providers/vidlink";
import {
  decodeStremioItem,
  directSources,
  episodesFromVideos,
  parseRuntimeMinutes,
  summaryFromMeta,
  torrentSources,
  upgradePoster,
} from "@/lib/providers/stremio-parse";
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
  SubtitleSource,
} from "@/lib/providers/types";

/**
 * Worldwide catalogue and stream aggregator built on the public Stremio addon
 * protocol. The default addon set (Cinemeta + Torrentio + OpenSubtitles v3)
 * covers every IMDb movie and series, and any other addon URL can be installed
 * from Settings.
 */

const MAX_SHELF_ITEMS = 24;
const MOVIE_GENRES = [
  "Action",
  "Comedy",
  "Drama",
  "Sci-Fi",
  "Horror",
  "Animation",
  "Documentary",
];
const SERIES_GENRES = ["Crime", "Mystery", "Comedy", "Drama", "Sci-Fi", "Animation"];

const homeCache = new TtlCache<string, ProviderHome>(15 * 60 * 1000, 8);
const searchCache = new TtlCache<string, SearchResultPage>(3 * 60 * 1000, 200);
const detailsCache = new TtlCache<string, MediaDetails>(30 * 60 * 1000, 300);
const streamCache = new TtlCache<string, ResolvedStreams>(4 * 60 * 1000, 300);

interface CatalogRef {
  addon: InstalledAddon;
  catalog: AddonCatalog;
}

function addonSupportsType(addon: InstalledAddon, type: string): boolean {
  return addon.manifest.types.includes(type);
}

function streamAddons(addons: InstalledAddon[]): InstalledAddon[] {
  return addons.filter((addon) => addonHasResource(addon.manifest, "stream"));
}

function subtitleAddons(addons: InstalledAddon[]): InstalledAddon[] {
  return addons.filter((addon) => addonHasResource(addon.manifest, "subtitles"));
}

function metaAddons(addons: InstalledAddon[]): InstalledAddon[] {
  return addons.filter((addon) => addonHasResource(addon.manifest, "meta"));
}

async function firstMeta(
  addons: InstalledAddon[],
  type: string,
  imdb: string,
): Promise<{ addon: InstalledAddon; meta: AddonMeta } | null> {
  for (const addon of addons) {
    if (!addonSupportsType(addon, type)) continue;
    try {
      const meta = await fetchMeta(addon.url, type, imdb);
      return { addon, meta };
    } catch {
      // Try the next meta provider.
    }
  }
  return null;
}

function catalogRefs(addons: InstalledAddon[]): CatalogRef[] {
  const refs: CatalogRef[] = [];
  for (const addon of addons) {
    if (!addonHasResource(addon.manifest, "catalog")) continue;
    for (const catalog of addon.manifest.catalogs) {
      if (catalog.type !== "movie" && catalog.type !== "series") continue;
      refs.push({ addon, catalog });
    }
  }
  return refs;
}

function supportsSearch(ref: CatalogRef): boolean {
  const extra = new Set([
    ...(ref.catalog.extraSupported ?? []),
    ...(ref.catalog.extra ?? []).map((entry) => entry.name),
  ]);
  return extra.has("search");
}

async function loadHome(): Promise<ProviderHome> {
  await ensureDefaultAddons();
  const addons = await getEnabledAddons();
  const refs = catalogRefs(addons);
  if (refs.length === 0) {
    throw new ProviderError("No catalogue addons are enabled. Install Cinemeta in Settings.");
  }

  const primary = refs.find((ref) => ref.addon.manifest.id.includes("cinemeta")) ?? refs[0];
  const primaryUrl = primary.addon.url;

  function catalogFor(type: "movie" | "series", id: string): CatalogRef | undefined {
    return (
      refs.find(
        (ref) =>
          ref.addon.url === primaryUrl && ref.catalog.type === type && ref.catalog.id === id,
      ) ?? refs.find((ref) => ref.catalog.type === type && ref.catalog.id === id)
    );
  }

  type Task = { title: string; run: () => Promise<MediaSummary[]> };
  const tasks: Task[] = [];

  function addShelf(
    title: string,
    type: "movie" | "series",
    ref: CatalogRef | undefined,
    genre?: string,
  ) {
    if (!ref) return;
    tasks.push({
      title,
      run: async () => {
        const page = await fetchCatalog(ref.addon.url, type, ref.catalog.id, genre ? { genre } : {});
        return page.metas
          .slice(0, MAX_SHELF_ITEMS)
          .map((meta) => summaryFromMeta(meta, type));
      },
    });
  }

  const movieTop = catalogFor("movie", primary.catalog.id) ?? primary;
  const seriesTop = catalogFor("series", primary.catalog.id);

  // Six catalogue-wide shelves, then per-genre shelves for both movies and
  // series. The old page only exposed 18 titles per shelf and seven movie
  // genres, which made most of the worldwide catalogue look missing.
  addShelf("Popular movies", "movie", movieTop);
  addShelf("Popular series", "series", seriesTop);
  addShelf("New movies", "movie", catalogFor("movie", "year"));
  addShelf("New series", "series", catalogFor("series", "year"));
  addShelf("Top rated movies", "movie", catalogFor("movie", "imdbRating"));
  addShelf("Top rated series", "series", catalogFor("series", "imdbRating"));

  const movieGenreOptions = new Set(movieTop.catalog.genres ?? []);
  const seriesGenreOptions = new Set(seriesTop?.catalog.genres ?? []);

  for (const genre of MOVIE_GENRES) {
    if (movieGenreOptions.size > 0 && !movieGenreOptions.has(genre)) continue;
    addShelf(`${genre} movies`, "movie", movieTop, genre);
  }
  for (const genre of SERIES_GENRES) {
    if (seriesGenreOptions.size > 0 && !seriesGenreOptions.has(genre)) continue;
    addShelf(`${genre} series`, "series", seriesTop, genre);
  }

  const results = await Promise.allSettled(tasks.map((task) => task.run()));
  const shelves: ProviderShelf[] = [];
  results.forEach((result, index) => {
    if (result.status !== "fulfilled" || result.value.length === 0) return;
    shelves.push({ title: tasks[index].title, items: result.value });
  });

  if (shelves.length === 0) {
    throw new ProviderError("The catalogue addons could not be reached");
  }

  return { shelves, featured: shelves[0]?.items[0] ?? null };
}

async function getHome(): Promise<ProviderHome> {
  return cachedFetch(homeCache, "stremio-home", loadHome, 15 * 60 * 1000);
}

async function searchStremio(
  query: string,
  page: number,
  options: SearchOptions = {},
): Promise<SearchResultPage> {
  const term = query.trim().slice(0, 120);
  if (!term) return { items: [], hasNext: false };
  await ensureDefaultAddons();
  const addons = await getEnabledAddons();
  const refs = catalogRefs(addons).filter(supportsSearch);
  if (refs.length === 0) return { items: [], hasNext: false };

  const skip = Math.max(0, page - 1) * 20;
  const wanted = options.type && options.type !== "all" ? [options.type] : ["movie", "series"];

  const results = await Promise.allSettled(
    refs
      .filter((ref) => wanted.includes(ref.catalog.type as MediaType))
      .map(async (ref) => {
        const result = await fetchCatalog(ref.addon.url, ref.catalog.type, ref.catalog.id, {
          search: term,
          skip: skip || undefined,
        });
        return result.metas.map((meta) =>
          summaryFromMeta(meta, ref.catalog.type as MediaType),
        );
      }),
  );

  const seen = new Set<string>();
  const items: MediaSummary[] = [];
  let hasNext = false;
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    if (result.value.length >= 15) hasNext = true;
    for (const item of result.value) {
      if (seen.has(item.itemId)) continue;
      seen.add(item.itemId);
      items.push(item);
    }
  }

  return { items: items.slice(0, 60), hasNext };
}

async function search(
  query: string,
  page: number,
  options: SearchOptions = {},
): Promise<SearchResultPage> {
  const key = `${query.toLowerCase()}|${page}|${options.type ?? "all"}`;
  return cachedFetch(searchCache, key, () => searchStremio(query, page, options), 3 * 60 * 1000);
}

async function loadDetails(itemId: string): Promise<MediaDetails> {
  const decoded = decodeStremioItem(itemId);
  if (!decoded) throw new ProviderError("This title id is not recognised");

  await ensureDefaultAddons();
  const addons = await getEnabledAddons();
  const found = await firstMeta(metaAddons(addons), decoded.kind, decoded.imdb);
  if (!found) {
    for (const ref of catalogRefs(addons)) {
      try {
        const page = await fetchCatalog(ref.addon.url, decoded.kind, ref.catalog.id, {});
        const match = page.metas.find((meta) => (meta.id ?? "").includes(decoded.imdb));
        if (match) {
          return {
            itemId,
            title: match.name || decoded.imdb,
            type: decoded.kind,
            year: parseYear(match.releaseInfo) ?? null,
            poster: match.poster ?? match.background ?? null,
            backdrop: match.background ?? null,
            description: match.description ? stripHtml(match.description) : null,
            genres: match.genres ?? [],
            imdbId: decoded.imdb,
            seasons:
              decoded.kind === "series" ? [{ number: 1, episodes: [] }] : undefined,
          };
        }
      } catch {
        continue;
      }
    }
    throw new ProviderError("No catalogue addon could resolve this title");
  }

  const { meta } = found;
  const type: MediaType = meta.type === "series" ? "series" : "movie";
  const seasons = type === "series" && meta.videos ? episodesFromVideos(meta.videos) : undefined;

  return {
    itemId,
    title: (meta.name ?? "").trim() || decoded.imdb,
    type,
    year: parseYear(meta.releaseInfo) ?? null,
    poster: upgradePoster(meta.poster ?? meta.background),
    backdrop: upgradePoster(meta.background),
    description: meta.description ? stripHtml(meta.description) : null,
    genres: meta.genres ?? [],
    cast: (meta.cast ?? []).slice(0, 12),
    rating: meta.imdbRating ? Number(String(meta.imdbRating).replace(/[^\d.]/g, "")) || null : null,
    runtimeMinutes: parseRuntimeMinutes(meta.runtime),
    seasons,
    trailerUrl: null,
    imdbId: decoded.imdb,
    tmdbId: Number.parseInt(String(meta.moviedb_id ?? ""), 10) || null,
  };
}

async function getDetails(itemId: string): Promise<MediaDetails> {
  return cachedFetch(detailsCache, itemId, () => loadDetails(itemId), 30 * 60 * 1000);
}

async function loadStreams(details: MediaDetails, episode?: Episode): Promise<ResolvedStreams> {
  const decoded = decodeStremioItem(details.itemId);
  if (!decoded) throw new ProviderError("This title id is not recognised");

  await ensureDefaultAddons();
  const addons = await getEnabledAddons();
  const streamId =
    details.type === "series" && episode
      ? `${decoded.imdb}:${episode.season}:${episode.number}`
      : decoded.imdb;

  const [streamResults, subtitleResults, vidlink] = await Promise.all([
    Promise.allSettled(
      streamAddons(addons)
        .filter((addon) => addonSupportsType(addon, details.type))
        .map((addon) => fetchStreams(addon.url, details.type, streamId)),
    ),
    Promise.allSettled(
      subtitleAddons(addons)
        .filter((addon) => addonSupportsType(addon, details.type))
        .map((addon) => fetchSubtitles(addon.url, details.type, streamId)),
    ),
    // Vidlink's adaptive manifest starts fast but is HEVC and capped at the
    // resolution its edge serves, so it rides behind probed torrents and acts
    // as the fallback when a swarm is cold or a release will not buffer.
    resolveVidlinkPlayback({
      tmdbId: details.tmdbId,
      type: details.type,
      season: episode?.season,
      episode: episode?.number,
    }),
  ]);

  const rawStreams: AddonStream[] = [];
  for (const result of streamResults) {
    if (result.status === "fulfilled") rawStreams.push(...result.value);
  }

  // Torrentio returns 300+ near-duplicate releases for popular titles. Keep
  // the best-ranked ones so the player starts fast and the quality menu stays
  // usable; direct addon streams are few and always kept.
  const runtimeSeconds =
    episode?.durationSeconds ??
    (details.runtimeMinutes ? details.runtimeMinutes * 60 : null);
  const sources = [
    ...(vidlink
      ? [
          {
            id: stableId(["vidlink", details.itemId, episode ? `${episode.season}:${episode.number}` : "movie"]),
            url: vidlink.url,
            quality: vidlink.quality,
            label: `Vidlink · ${vidlink.quality} · HTTP`,
            type: vidlink.url.includes("/api/vidlink") ? ("dash" as const) : ("mp4" as const),
            kind: "http" as const,
            note: "Direct HTTP stream",
          },
        ]
      : []),
    ...directSources(rawStreams),
    ...torrentSources(rawStreams, { runtimeSeconds }).slice(0, 40),
  ];
  if (sources.length === 0) {
    throw new ProviderError(
      "No source addon returned a stream for this title. Install or enable a stream addon in Settings.",
    );
  }

  const subtitleCandidates: SubtitleSource[] = [];
  const seenSubtitles = new Set<string>();
  // Vidlink captions carry display names ("English", "Español"), Stremio
  // subtitles carry ISO codes, so both forms have to rank the same way.
  const languageRank = (lang: string | undefined): number => {
    const value = (lang ?? "").trim().toLowerCase();
    if (!value) return 50;
    if (/^(en|eng|english)$/.test(value)) return 0;
    if (/^(hi|hin|hindi)$/.test(value)) return 1;
    if (/^(ur|urd|urdu)$/.test(value)) return 2;
    return 10;
  };

  for (const caption of vidlink?.captions ?? []) {
    if (!caption.url || seenSubtitles.has(caption.url)) continue;
    seenSubtitles.add(caption.url);
    subtitleCandidates.push({
      id: stableId(["vidlink-subtitle", caption.url]),
      url: caption.url,
      label: caption.label,
      language: caption.language,
      format: caption.format,
      default: false,
    });
  }

  const subtitleEntries = subtitleResults
    .flatMap((result) => (result.status === "fulfilled" ? result.value : []))
    .sort((a, b) => languageRank(a.lang) - languageRank(b.lang));

  for (const subtitle of subtitleEntries) {
    if (!subtitle.url || seenSubtitles.has(subtitle.url)) continue;
    seenSubtitles.add(subtitle.url);
    subtitleCandidates.push({
      id: stableId(["stremio-subtitle", subtitle.id, subtitle.url]),
      url: subtitle.url,
      label: subtitle.name?.trim() || subtitle.lang?.toUpperCase() || "Subtitle",
      language: subtitle.lang || "en",
      format: "vtt",
      default: false,
    });
  }

  // Menu order, not download order: English first, then Hindi and Urdu, with
  // the rest alphabetical by label so a 16-language list stays usable.
  const subtitles = subtitleCandidates
    .sort(
      (a, b) =>
        languageRank(a.language) - languageRank(b.language) ||
        a.label.localeCompare(b.label),
    )
    .slice(0, 24);

  return { sources, subtitles };
}

async function getStreams(details: MediaDetails, episode?: Episode): Promise<ResolvedStreams> {
  const key = [
    details.itemId,
    episode ? `${episode.season}:${episode.number}` : "movie",
  ].join("|");
  return cachedFetch(streamCache, key, () => loadStreams(details, episode), 4 * 60 * 1000);
}

export const stremioProvider: Provider = {
  manifest: {
    id: "stremio",
    name: "Worldwide Addons",
    version: "1.0.0",
    description:
      "Every movie and series on IMDb, with playable streams and subtitles from installable addons.",
    language: "en",
    types: ["movie", "series"],
    builtIn: true,
    icon: null,
    homepage: "https://www.stremio.com",
    capabilities: {
      home: true,
      search: true,
      subtitles: true,
      hls: false,
    },
  },
  allowedMediaHosts: [],
  getHome,
  search,
  getDetails,
  getStreams,
};
