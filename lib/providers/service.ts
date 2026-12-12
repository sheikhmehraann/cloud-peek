import "server-only";
import { TtlCache, cachedFetch } from "@/lib/cache";
import { AppError, ProviderError, ValidationError } from "@/lib/errors";
import { decodeMediaKey, encodeMediaKey } from "@/lib/media/id";
import { proxiedUrl, signMediaToken } from "@/lib/media/tokens";
import { decodeTorrentTarget, prewarmTorrent, probeTorrent, type TorrentProbe } from "@/lib/torrent/engine";
import { hostMatchesAllowlist } from "@/lib/net/ssrf";
import { withTimeout } from "@/lib/async";
import { getActiveProvider, getProviderRegistry } from "@/lib/providers/registry";
import {
  findEpisode,
  findNextEpisode,
  toPublicDetails,
  toPublicEpisode,
  toPublicSummary,
} from "@/lib/providers/public";
import { continueWatching, getProgress } from "@/lib/db/queries";
import { rankSearchResults } from "@/lib/providers/search-rank";
import type {
  Provider,
  ProviderFailure,
  ProviderHome,
  PublicDetails,
  PublicEpisode,
  PublicProvider,
  PublicShelf,
  PublicSummary,
  SearchResultPage,
  StreamSource,
  SubtitleSource,
} from "@/lib/providers/types";

const homeCache = new TtlCache<string, ProviderHome>(10 * 60 * 1000, 40);
const searchCache = new TtlCache<string, SearchResultPage>(2 * 60 * 1000, 120);
const detailCache = new TtlCache<string, Awaited<ReturnType<Provider["getDetails"]>>>(
  5 * 60 * 1000,
  120,
);

function failure(provider: Provider, error: unknown): ProviderFailure {
  return {
    providerId: provider.manifest.id,
    providerName: provider.manifest.name,
    message:
      error instanceof ProviderError || error instanceof AppError
        ? error.message
        : "The provider could not complete this request.",
  };
}

export async function listPublicProviders(): Promise<{
  providers: PublicProvider[];
  errors: Record<string, string>;
}> {
  const registry = await getProviderRegistry();
  const providers = registry.allProviders.map((provider) => ({
    id: provider.manifest.id,
    name: provider.manifest.name,
    version: provider.manifest.version,
    description: provider.manifest.description,
    builtIn: provider.manifest.builtIn,
    enabled: !registry.disabledIds.includes(provider.manifest.id),
    icon: provider.manifest.icon ?? null,
    types: provider.manifest.types,
  }));
  return { providers, errors: registry.errors };
}

async function loadProviderHome(
  provider: Provider,
  signature: string,
): Promise<ProviderHome> {
  if (!provider.manifest.capabilities.home) return { shelves: [] };
  return cachedFetch(
    homeCache,
    `${signature}:${provider.manifest.id}`,
    () => withTimeout(provider.getHome(), 25_000, `${provider.manifest.name} home`),
  );
}

export interface HomeResponse {
  shelves: PublicShelf[];
  featured: PublicDetails | null;
  continue: Awaited<ReturnType<typeof continueWatching>>;
  providerErrors: ProviderFailure[];
}

function fallbackDetails(provider: Provider, summary: PublicSummary): PublicDetails {
  return {
    ...summary,
    description: null,
    backdrop: summary.poster,
    genres: [],
    cast: [],
    rating: null,
    runtimeMinutes: null,
  };
}

export async function getHome(profileId: string | null): Promise<HomeResponse> {
  const registry = await getProviderRegistry();
  const errors: ProviderFailure[] = [];
  const shelves: PublicShelf[] = [];
  let featuredSummary: PublicSummary | null = null;

  const results = await Promise.allSettled(
    registry.activeProviders.map(async (provider) => {
      const home = await loadProviderHome(provider, registry.signature);
      return { provider, home };
    }),
  );

  results.forEach((result, index) => {
    const provider = registry.activeProviders[index];
    if (result.status === "rejected") {
      errors.push(failure(provider, result.reason));
      return;
    }
    const home = result.value.home;
    home.shelves.forEach((shelf, shelfIndex) => {
      const items = shelf.items
        .map((item) => toPublicSummary(provider, item))
        .filter((item, itemIndex, all) => all.findIndex((entry) => entry.key === item.key) === itemIndex)
        .slice(0, 30);
      if (items.length === 0) return;
      shelves.push({
        id: `${provider.manifest.id}:${shelfIndex}`,
        title: shelf.title,
        provider: { id: provider.manifest.id, name: provider.manifest.name },
        items,
      });
    });
    if (!featuredSummary && home.featured) {
      featuredSummary = toPublicSummary(provider, home.featured);
    }
  });

  let featured: PublicDetails | null = null;
  if (featuredSummary) {
    const summary = featuredSummary as PublicSummary;
    try {
      const details = await getMediaDetails(summary.key);
      featured = details;
    } catch {
      const provider = registry.activeProviders.find(
        (entry) => entry.manifest.id === summary.provider.id,
      );
      if (provider) featured = fallbackDetails(provider, summary);
    }
  }

  const continueItems = profileId ? await continueWatching(profileId, 12) : [];

  return { shelves, featured, continue: continueItems, providerErrors: errors };
}


export async function searchAll(
  query: string,
  page: number,
  type: "all" | "movie" | "series",
): Promise<{
  items: PublicSummary[];
  hasNext: boolean;
  providerErrors: ProviderFailure[];
}> {
  const registry = await getProviderRegistry();
  const errors: ProviderFailure[] = [];
  const perProvider: PublicSummary[][] = [];
  let hasNext = false;

  const results = await Promise.allSettled(
    registry.activeProviders.map(async (provider) => {
      const result = await cachedFetch(
        searchCache,
        `${registry.signature}:${provider.manifest.id}:${type}:${query}:${page}`,
        () =>
          withTimeout(
            provider.search(query, page, { type: type === "all" ? undefined : type }),
            25_000,
            `${provider.manifest.name} search`,
          ),
      );
      return { provider, result };
    }),
  );

  results.forEach((result, index) => {
    const provider = registry.activeProviders[index];
    if (result.status === "rejected") {
      errors.push(failure(provider, result.reason));
      return;
    }
    const { provider: resultProvider, result: pageResult } = result.value;
    if (pageResult.hasNext) hasNext = true;
    const items = pageResult.items
      .filter((item) => type === "all" || item.type === type)
      .map((item) => toPublicSummary(resultProvider, item))
      .filter(
        (item, itemIndex, all) => all.findIndex((entry) => entry.key === item.key) === itemIndex,
      );
    if (items.length > 0) perProvider.push(items);
  });

  return { items: rankSearchResults(perProvider.flat(), query), hasNext, providerErrors: errors };
}

async function loadDetails(provider: Provider, itemId: string, signature: string) {
  return cachedFetch(detailCache, `${signature}:${provider.manifest.id}:${itemId}`, () =>
    withTimeout(provider.getDetails(itemId), 30_000, `${provider.manifest.name} details`),
  );
}

export async function getMediaDetails(key: string): Promise<PublicDetails> {
  const decoded = decodeMediaKey(key);
  if (!decoded) throw new ValidationError("Invalid media key");
  const registry = await getProviderRegistry();
  const provider = registry.activeProviders.find(
    (entry) => entry.manifest.id === decoded.providerId,
  );
  if (!provider) {
    throw new AppError("This provider is not installed or has been disabled", 404, "provider_unavailable");
  }
  try {
    const details = await loadDetails(provider, decoded.itemId, registry.signature);
    return toPublicDetails(provider, details);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new ProviderError(
      error instanceof Error ? error.message : "Could not load this title",
    );
  }
}

export interface SignedStream {
  id: string;
  url: string;
  quality: string;
  label: string;
  type: StreamSource["type"];
  kind: "http" | "torrent";
  note?: string;
  languages?: string;
  streamTitle?: string;
  /** Estimated seconds until the first frame, from the live swarm probe. */
  startupSeconds?: number;
}

export interface SignedSubtitle {
  id: string;
  url: string;
  label: string;
  language: string;
  format: SubtitleSource["format"];
  default: boolean;
}

export interface PlaybackResponse {
  media: PublicDetails;
  episode?: PublicEpisode;
  nextEpisode: PublicEpisode | null;
  sources: SignedStream[];
  subtitles: SignedSubtitle[];
  progress: { position: number; duration: number; completed: boolean } | null;
}

function assertAllowedUrl(url: string, provider: Provider, kind: "stream" | "subtitle"): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    return hostMatchesAllowlist(parsed.hostname, provider.allowedMediaHosts);
  } catch {
    return false;
  }
}

const TORRENT_PROBES = 6;

/**
 * Torrentio orders by seed count, so the first entries are often huge remuxes
 * while the lean MP4s that actually start fast sit lower. Probe every native
 * MP4 near the top plus the leading remuxes instead of blindly taking the
 * first N releases.
 */
function probeCandidates(sources: StreamSource[]): Array<{ source: StreamSource; index: number }> {
  const torrents = sources
    .map((source, index) => ({ source, index }))
    .filter(({ source }) => source.kind === "torrent");
  const native = torrents.filter(({ source }) => /\.(?:mp4|m4v)$/i.test(source.note ?? ""));
  const other = torrents.filter(({ source }) => !/\.(?:mp4|m4v)$/i.test(source.note ?? ""));
  const picked: Array<{ source: StreamSource; index: number }> = [];
  const seen = new Set<number>();
  for (const candidate of [...native.slice(0, 6), ...other.slice(0, 4), ...torrents]) {
    if (picked.length >= TORRENT_PROBES) break;
    if (seen.has(candidate.index)) continue;
    seen.add(candidate.index);
    picked.push(candidate);
  }
  return picked;
}

async function rankStreamsByHealth(sources: StreamSource[]): Promise<{
  sources: StreamSource[];
  health: Map<string, TorrentProbe>;
}> {
  const candidates = probeCandidates(sources);
  if (candidates.length === 0) return { sources, health: new Map() };

  const health = new Map<number, TorrentProbe>();
  const results = await Promise.allSettled(
    candidates.map(async ({ source, index }) => {
      const probe = await probeTorrent(decodeTorrentTarget(source.url));
      return { index, probe };
    }),
  );
  for (const result of results) {
    if (result.status === "fulfilled") health.set(result.value.index, result.value.probe);
  }

  const rank = (index: number): number => {
    if (sources[index].kind !== "torrent") return 0;
    const probe = health.get(index);
    if (!probe) return 1;
    if (probe.reachable) return 0;
    return probe.metadataReady ? 2 : 1;
  };

  const ordered = sources
    .map((source, index) => ({ source, index, probe: health.get(index) }))
    .sort((a, b) => {
      const rankA = rank(a.index);
      const rankB = rank(b.index);
      if (rankA !== rankB) return rankA - rankB;
      if (rankA === 0) {
        const startupA = a.probe?.startupSeconds ?? Infinity;
        const startupB = b.probe?.startupSeconds ?? Infinity;
        if (startupA !== startupB) return startupA - startupB;
        const peersA = a.probe?.peers ?? 0;
        const peersB = b.probe?.peers ?? 0;
        if (peersA !== peersB) return peersB - peersA;
      }
      return a.index - b.index;
    })
    .map(({ source }) => source);

  const healthById = new Map<string, TorrentProbe>();
  for (const [index, probe] of health) {
    healthById.set(sources[index].id, probe);
  }
  return { sources: ordered, health: healthById };
}

export async function getPlayback(
  key: string,
  seasonNumber: number | null,
  episodeNumber: number | null,
  profileId: string | null,
): Promise<PlaybackResponse> {
  const decoded = decodeMediaKey(key);
  if (!decoded) throw new ValidationError("Invalid media key");
  const registry = await getProviderRegistry();
  const provider = registry.activeProviders.find(
    (entry) => entry.manifest.id === decoded.providerId,
  );
  if (!provider) {
    throw new AppError("This provider is not installed or has been disabled", 404, "provider_unavailable");
  }

  let details;
  try {
    details = await loadDetails(provider, decoded.itemId, registry.signature);
  } catch (error) {
    throw new ProviderError(error instanceof Error ? error.message : "Could not load this title");
  }

  let episode: ReturnType<typeof findEpisode> = null;
  if (details.type === "series") {
    if (!details.seasons || details.seasons.length === 0) {
      throw new ProviderError("This series has no playable episodes");
    }
    if (seasonNumber !== null) {
      const season = details.seasons.find((entry) => entry.number === seasonNumber);
      if (!season) throw new AppError("Season not found", 404, "season_not_found");
      if (episodeNumber !== null) {
        episode = season.episodes.find((entry) => entry.number === episodeNumber) ?? null;
        if (!episode) throw new AppError("Episode not found", 404, "episode_not_found");
      } else {
        episode = season.episodes[0] ?? null;
      }
    } else {
      episode = findEpisode(details);
    }
    if (!episode) throw new AppError("Episode not found", 404, "episode_not_found");
  }

  let streams;
  try {
    streams = await withTimeout(
      provider.getStreams(details, episode ?? undefined),
      35_000,
      `${provider.manifest.name} streams`,
    );
  } catch (error) {
    throw new ProviderError(error instanceof Error ? error.message : "No streams were found");
  }

  const warmTargets: Array<ReturnType<typeof decodeTorrentTarget>> = [];
  const warmHashes = new Set<string>();
  const ordered = await rankStreamsByHealth(streams.sources);
  const sources: SignedStream[] = ordered.sources
    .map((source): SignedStream | null => {
      const kind = source.kind === "torrent" ? "torrent" : "http";
      if (kind === "torrent") {
        if (!source.url || source.url.length > 3800) return null;
        if (warmTargets.length < 1) {
          try {
            const target = decodeTorrentTarget(source.url);
            if (!warmHashes.has(target.infoHash)) {
              warmHashes.add(target.infoHash);
              warmTargets.push(target);
            }
          } catch {
            // Ignore malformed targets; signing fails below if it matters.
          }
        }
        const token = signMediaToken(source.url, "torrent", "stream", 4 * 60 * 60);
        const probe = ordered.health.get(source.id);
        return {
          id: source.id,
          url: `/api/torrent?token=${encodeURIComponent(token)}`,
          quality: source.quality,
          label: source.label,
          type: source.type,
          kind,
          note: source.note,
          languages: source.languages,
          streamTitle: source.streamTitle,
          ...(probe?.startupSeconds !== null && probe?.startupSeconds !== undefined
            ? { startupSeconds: Math.round(probe.startupSeconds) }
            : {}),
        } satisfies SignedStream;
      }
      // Vidlink hands back an already-signed same-origin DASH proxy URL; running
      // it through /api/stream again would wrap a relative path in a token the
      // proxy cannot fetch.
      if (source.url.startsWith("/api/vidlink?token=")) {
        return {
          id: source.id,
          url: source.url,
          quality: source.quality,
          label: source.label,
          type: source.type,
          kind,
          note: source.note,
          languages: source.languages,
          streamTitle: source.streamTitle,
        } satisfies SignedStream;
      }
      if (!assertAllowedUrl(source.url, provider, "stream")) return null;
      return {
        id: source.id,
        url: proxiedUrl(source.url, provider.manifest.id, "stream", provider.allowedMediaHosts),
        quality: source.quality,
        label: source.label,
        type: source.type,
        kind,
        note: source.note,
        languages: source.languages,
        streamTitle: source.streamTitle,
      } satisfies SignedStream;
    })
    .filter((source): source is SignedStream => source !== null);

  // Warm the top release while the page renders so the first play is fast. The
  // health probe has already pulled its opening pieces; warming a second swarm
  // would split the bandwidth the viewer is waiting on.
  for (const target of warmTargets) {
    try {
      prewarmTorrent(target);
    } catch {
      // Prewarming is best-effort.
    }
  }

  if (sources.length === 0) {
    throw new ProviderError("No playable sources passed this provider's domain checks");
  }

  const subtitles: SignedSubtitle[] = streams.subtitles
    .filter((subtitle) => assertAllowedUrl(subtitle.url, provider, "subtitle"))
    .map((subtitle) => ({
      id: subtitle.id,
      url: proxiedUrl(subtitle.url, provider.manifest.id, "subtitle", provider.allowedMediaHosts),
      label: subtitle.label,
      language: subtitle.language,
      format: subtitle.format,
      default: subtitle.default === true,
    }));

  let progress: PlaybackResponse["progress"] = null;
  if (profileId) {
    const saved = await getProgress(
      profileId,
      key,
      episode?.season ?? 0,
      episode?.number ?? 0,
    );
    if (saved && saved.position > 0) {
      progress = {
        position: saved.position,
        duration: saved.duration,
        completed: saved.completed,
      };
    }
  }

  return {
    media: toPublicDetails(provider, details),
    episode: episode ? toPublicEpisode(episode) : undefined,
    nextEpisode: episode ? findNextEpisode(details, episode) : null,
    sources,
    subtitles,
    progress,
  };
}

export async function getFeaturedForSsr(): Promise<PublicDetails | null> {
  // The client home page loads /api/home; SSR pages do not need this preloaded.
  return null;
}

export function publicKey(providerId: string, itemId: string): string {
  return encodeMediaKey(providerId, itemId);
}
