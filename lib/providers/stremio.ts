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
import { resolveMovieBoxPlayback } from "@/lib/providers/moviebox";
import { resolvePunkflixPlayback } from "@/lib/providers/punkflix";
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
  CataloguePage,
  CatalogueQuery,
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
  StreamSource,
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

/**
 * Vidlink captions carry display names ("English", "Español") while Stremio
 * subtitles carry ISO codes, so both forms rank through the same table.
 */
function languageRank(lang: string | undefined): number {
  const value = (lang ?? "").trim().toLowerCase();
  if (!value) return 50;
  if (/^(en|eng|english)$/.test(value)) return 0;
  if (/^(hi|hin|hindi)$/.test(value)) return 1;
  if (/^(ur|urd|urdu)$/.test(value)) return 2;
  return 10;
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

  const [streamResults, subtitleResults] = await Promise.all([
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
    ...directSources(rawStreams),
    ...torrentSources(rawStreams, { runtimeSeconds }).slice(0, 40),
  ];

  const subtitleCandidates: SubtitleSource[] = [];
  const seenSubtitles = new Set<string>();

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
  // The addon list is cached because Torrentio takes seconds to answer. The
  // direct HTTP stream is resolved on every call instead: its edge hands out a
  // short-lived playlist, and a transient `null` used to be cached with it.
  // Both run together so the watch page waits for the slower of the two, not
  // for their sum.
  const [base, vidlink, moviebox, punkflix] = await Promise.all([
    loadAddonStreams(key, details, episode),
    resolveVidlinkPlayback({
      tmdbId: details.tmdbId,
      type: details.type,
      season: episode?.season,
      episode: episode?.number,
    }),
    resolveMovieBoxPlayback({
      title: details.title,
      year: details.year,
      type: details.type,
      season: episode?.season,
      episode: episode?.number,
    }),
    resolvePunkflixPlayback({
      tmdbId: details.tmdbId,
      type: details.type,
      season: episode?.season,
      episode: episode?.number,
    }),
  ]);
  let combined = base;
  for (const playback of [punkflix, moviebox]) {
    if (playback) combined = attachResolver(combined, playback);
  }
  if (vidlink) combined = attachVidlink(combined, details, episode, vidlink);
  if (combined.sources.length === 0) {
    throw new ProviderError(
      "No source addon returned a stream for this title. Install or enable a stream addon in Settings.",
    );
  }
  return combined;
}

/**
 * Cache only a non-empty addon sweep. Torrentio occasionally answers with an
 * empty page, and pinning that for four minutes used to hide a working direct
 * stream behind "no sources" until the cache expired.
 */
async function loadAddonStreams(
  key: string,
  details: MediaDetails,
  episode?: Episode,
): Promise<ResolvedStreams> {
  const cached = streamCache.get(key);
  if (cached) return cached;
  const fresh = await loadStreams(details, episode);
  if (fresh.sources.length > 0) streamCache.set(key, fresh);
  return fresh;
}

function attachResolver(
  base: ResolvedStreams,
  playback: { sources: StreamSource[]; subtitles: SubtitleSource[] },
): ResolvedStreams {
  const seen = new Set(base.subtitles.map((subtitle) => subtitle.url));
  const subtitles = [
    ...base.subtitles,
    ...playback.subtitles.filter((subtitle) => subtitle.url && !seen.has(subtitle.url)),
  ]
    .sort(
      (a, b) =>
        languageRank(a.language) - languageRank(b.language) ||
        a.label.localeCompare(b.label),
    )
    .slice(0, 24);
  return { sources: [...playback.sources, ...base.sources], subtitles };
}

function attachVidlink(
  base: ResolvedStreams,
  details: MediaDetails,
  episode: Episode | undefined,
  vidlink: NonNullable<Awaited<ReturnType<typeof resolveVidlinkPlayback>>>,
): ResolvedStreams {
  const httpSource: StreamSource = {
    id: stableId([
      "vidlink",
      details.itemId,
      episode ? `${episode.season}:${episode.number}` : "movie",
    ]),
    url: vidlink.url,
    quality: vidlink.quality,
    label: `Vidlink · ${vidlink.quality} · ${vidlink.type.toUpperCase()}`,
    type: vidlink.type,
    kind: "http",
    note:
      vidlink.audioLanguages.length > 0
        ? `Adaptive ${vidlink.type.toUpperCase()} · ${vidlink.audioLanguages.join(", ")} audio`
        : `Adaptive ${vidlink.type.toUpperCase()} stream`,
    languages: vidlink.audioLanguages.join(","),
  };

  const seen = new Set(base.subtitles.map((subtitle) => subtitle.url));
  const subtitles = [
    ...base.subtitles,
    ...vidlink.captions
      .filter((caption) => caption.url && !seen.has(caption.url))
      .map((caption): SubtitleSource => ({
        id: stableId(["vidlink-subtitle", caption.url]),
        url: caption.url,
        label: caption.label,
        language: caption.language,
        format: caption.format,
        default: false,
      })),
  ]
    .sort(
      (a, b) =>
        languageRank(a.language) - languageRank(b.language) ||
        a.label.localeCompare(b.label),
    )
    .slice(0, 24);

  return { sources: [httpSource, ...base.sources], subtitles };
}

const BROWSE_PAGE_SIZE = 50;

/**
 * Deep catalogue paging over the installed catalogue addons. The home page
 * shows a fixed set of shelves; this walks the same catalogues with `skip` so
 * the whole IMDb catalogue is reachable instead of the first fifty rows.
 */
async function browse(query: CatalogueQuery): Promise<CataloguePage> {
  await ensureDefaultAddons();
  const addons = await getEnabledAddons();
  const refs = catalogRefs(addons);
  if (refs.length === 0) {
    throw new ProviderError("No catalogue addons are enabled. Install Cinemeta in Settings.");
  }

  const catalogId = query.sort === "top" ? "imdbRating" : query.sort === "new" ? "year" : "top";
  const cinemetaUrl = refs.find((ref) => ref.addon.manifest.id.includes("cinemeta"))?.addon.url;
  const ref =
    refs.find(
      (entry) =>
        entry.addon.url === cinemetaUrl &&
        entry.catalog.type === query.type &&
        entry.catalog.id === catalogId,
    ) ??
    refs.find(
      (entry) => entry.catalog.type === query.type && entry.catalog.id === catalogId,
    ) ??
    refs.find((entry) => entry.catalog.type === query.type);
  if (!ref) throw new ProviderError("No catalogue covers this media type");

  const skip = Math.max(0, query.page - 1) * BROWSE_PAGE_SIZE;
  const page = await fetchCatalog(ref.addon.url, query.type, ref.catalog.id, {
    ...(query.genre ? { genre: query.genre } : {}),
    ...(skip > 0 ? { skip } : {}),
  });
  const items = page.metas.map((meta) => summaryFromMeta(meta, query.type));

  return {
    items,
    // Cinemeta returns a full page until the catalogue runs out. A short page
    // is the only reliable end-of-list signal it gives.
    hasNext: items.length >= BROWSE_PAGE_SIZE - 5,
    genres: [...new Set(ref.catalog.genres ?? [])].sort((a, b) => a.localeCompare(b)),
  };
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
  browse,
};
