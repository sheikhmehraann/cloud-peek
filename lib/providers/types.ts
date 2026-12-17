export type MediaType = "movie" | "series";

export interface ProviderManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  language: string;
  types: MediaType[];
  builtIn: boolean;
  icon?: string | null;
  homepage?: string | null;
  capabilities: {
    home: boolean;
    search: boolean;
    subtitles: boolean;
    hls: boolean;
  };
}

export interface MediaSummary {
  itemId: string;
  title: string;
  type: MediaType;
  year?: number | null;
  poster?: string | null;
  description?: string | null;
  rating?: number | null;
}

export interface Episode {
  id: string;
  title: string;
  season: number;
  number: number;
  poster?: string | null;
  description?: string | null;
  durationSeconds?: number | null;
  /** Opaque, server-side payload used to resolve streams. Never sent to clients. */
  streamData?: string;
}

export interface Season {
  number: number;
  episodes: Episode[];
}

export interface MediaDetails extends MediaSummary {
  backdrop?: string | null;
  genres?: string[];
  cast?: string[];
  rating?: number | null;
  runtimeMinutes?: number | null;
  seasons?: Season[];
  trailerUrl?: string | null;
  /** IMDb id when the provider is catalogue-backed. */
  imdbId?: string | null;
  /** TMDB id, used by the HTTP stream resolvers. Never sent to clients. */
  tmdbId?: number | null;
  /** Opaque, server-side payload used to resolve streams. Never sent to clients. */
  streamData?: string;
}

export interface StreamSource {
  id: string;
  url: string;
  quality: string;
  label: string;
  type: "mp4" | "webm" | "hls" | "dash";
  /** `torrent` sources carry an encoded torrent target instead of a URL. */
  kind?: "http" | "torrent";
  /** File name or extra source note shown in the player. */
  note?: string;
  /** Detected audio/subtitle languages, when the addon reports them. */
  languages?: string;
  /** Second line from the source addon, used for the detail popover. */
  streamTitle?: string;
  /** Upstream request headers (Origin, Referer, User-Agent) the proxy replays. */
  headers?: Record<string, string>;
}

export interface SubtitleSource {
  id: string;
  url: string;
  label: string;
  language: string;
  format: "srt" | "vtt";
  default?: boolean;
  /** Upstream request headers (Referer/User-Agent) the proxy must replay. */
  headers?: Record<string, string>;
}

export interface ResolvedStreams {
  sources: StreamSource[];
  subtitles: SubtitleSource[];
}

export interface ProviderShelf {
  title: string;
  items: MediaSummary[];
}

export interface ProviderHome {
  shelves: ProviderShelf[];
  featured?: MediaSummary | null;
}

export interface SearchOptions {
  type?: MediaType | "all";
}

export interface SearchResultPage {
  items: MediaSummary[];
  hasNext: boolean;
}

export type CatalogueSort = "popular" | "top" | "new";

export interface CatalogueQuery {
  type: MediaType;
  sort: CatalogueSort;
  genre?: string | null;
  page: number;
}

export interface CataloguePage extends SearchResultPage {
  /** Genres this catalogue advertises, for the filter row. */
  genres: string[];
}

export interface Provider {
  manifest: ProviderManifest;
  /** Domains this provider is allowed to read media/subtitles from. Subdomains match. */
  allowedMediaHosts: string[];
  getHome(): Promise<ProviderHome>;
  search(query: string, page: number, options?: SearchOptions): Promise<SearchResultPage>;
  getDetails(itemId: string): Promise<MediaDetails>;
  getStreams(details: MediaDetails, episode?: Episode): Promise<ResolvedStreams>;
  /** Deep, paginated catalogue browsing. Optional: not every provider has one. */
  browse?(query: CatalogueQuery): Promise<CataloguePage>;
}

// ---------- Public DTOs returned by the API ----------

export interface PublicProvider {
  id: string;
  name: string;
  version: string;
  description: string;
  builtIn: boolean;
  enabled: boolean;
  icon?: string | null;
  types: MediaType[];
}

export interface PublicSummary {
  key: string;
  provider: { id: string; name: string };
  title: string;
  type: MediaType;
  year?: number | null;
  poster?: string | null;
  rating?: number | null;
}

export interface PublicShelf {
  id: string;
  title: string;
  provider: { id: string; name: string };
  items: PublicSummary[];
}

export interface PublicEpisode {
  id: string;
  title: string;
  season: number;
  number: number;
  poster?: string | null;
  durationSeconds?: number | null;
}

export interface PublicSeason {
  number: number;
  episodes: PublicEpisode[];
}

export interface PublicDetails extends PublicSummary {
  description?: string | null;
  backdrop?: string | null;
  genres?: string[];
  cast?: string[];
  rating?: number | null;
  runtimeMinutes?: number | null;
  seasons?: PublicSeason[];
}

export interface ProviderFailure {
  providerId: string;
  providerName: string;
  message: string;
}
