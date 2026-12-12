import type {
  ProviderFailure,
  PublicDetails,
  PublicEpisode,
  PublicProvider,
  PublicSeason,
  PublicShelf,
  PublicSummary,
  StreamSource,
  SubtitleSource,
} from "@/lib/providers/types";

export type {
  PublicDetails,
  PublicEpisode,
  PublicProvider,
  PublicSeason,
  PublicShelf,
  PublicSummary,
};

export interface HomeData {
  shelves: PublicShelf[];
  featured: PublicDetails | null;
  continue: HistoryEntry[];
  providerErrors: ProviderFailure[];
}

export interface SearchData {
  items: PublicSummary[];
  hasNext: boolean;
  providerErrors: ProviderFailure[];
  query: string;
  page: number;
  type: "all" | "movie" | "series";
}

export interface PlaybackData {
  media: PublicDetails;
  episode?: PublicEpisode;
  nextEpisode: PublicEpisode | null;
  sources: Array<{
    id: string;
    url: string;
    quality: string;
    label: string;
    type: StreamSource["type"];
    kind?: "http" | "torrent";
    note?: string;
    languages?: string;
    streamTitle?: string;
    /** Estimated seconds until the first frame from the live swarm probe. */
    startupSeconds?: number;
    /** The player never fails over into a `dead` source on its own. */
    availability?: "ready" | "slow" | "unproven" | "dead";
  }>;
  subtitles: Array<{
    id: string;
    url: string;
    label: string;
    language: string;
    format: SubtitleSource["format"];
    default: boolean;
  }>;
  progress: { position: number; duration: number; completed: boolean } | null;
}

export interface HistoryEntry {
  id: string;
  mediaKey: string;
  title: string;
  type: "movie" | "series";
  poster: string | null;
  providerId: string | null;
  providerName: string | null;
  season: number;
  episode: number;
  episodeTitle: string | null;
  position: number;
  duration: number;
  completed: boolean;
  updatedAt: number;
}

export interface FavoriteEntry {
  id: string;
  mediaKey: string;
  title: string;
  type: "movie" | "series";
  poster: string | null;
  providerId: string | null;
  providerName: string | null;
  year: number | null;
  createdAt: number;
}

export interface LibraryData {
  history: HistoryEntry[];
  favorites: FavoriteEntry[];
  continue: HistoryEntry[];
}

export interface CatalogPluginView {
  key: string;
  name: string;
  internalName: string;
  version: string;
  description: string | null;
  authors: string[];
  language: string | null;
  iconUrl: string | null;
  types: Array<"movie" | "series">;
  status: "ok" | "down" | "slow" | "beta";
  compatible: boolean;
  incompatibilityReason: string | null;
  webManifestUrl: string | null;
  artifactUrl: string | null;
  repositoryUrl: string;
}

export interface RepositoryCatalogView {
  repositoryName: string;
  repositoryDescription: string | null;
  repositoryIconUrl: string | null;
  manifestVersion: number | null;
  plugins: CatalogPluginView[];
  warnings: string[];
  syncedAt: number;
}

export interface RepositoryView {
  id: string;
  url: string;
  name: string | null;
  description: string | null;
  iconUrl: string | null;
  lastSyncedAt: number | null;
  syncError: string | null;
  catalog: RepositoryCatalogView | null;
}

export interface CommunitySyncView {
  running: boolean;
  total: number;
  done: number;
  failed: number;
  installed: number;
  startedAt: number | null;
  finishedAt: number | null;
  lastError: string | null;
}

export interface InstalledPluginView {
  id: string;
  repositoryUrl: string | null;
  enabled: boolean;
  installedAt: number;
  updatedAt: number;
  providerId: string;
  broken: boolean;
  error: string | null;
  manifest: {
    id: string;
    name: string;
    version: string;
    author: string | null;
    description: string | null;
    language: string;
    types: Array<"movie" | "series">;
    icon: string | null;
    homepage: string | null;
    domains: string[];
    entry: string;
  } | null;
}

export interface AppSettingsData {
  version: string;
  siteUrl: string;
  database: "sqlite" | "postgres";
  repositories: number;
  plugins: number;
  adminProtected: boolean;
  cloudRun: string | null;
  region: string | null;
}

export interface AddonView {
  id: string;
  url: string;
  enabled: boolean;
  createdAt: number;
  name: string;
  version: string;
  description: string | null;
  logo: string | null;
  types: string[];
  catalogs: Array<{ type: string; id: string; name: string }>;
  capabilities: {
    catalog: boolean;
    meta: boolean;
    stream: boolean;
    subtitles: boolean;
  };
  p2p: boolean;
}

export interface AddonsData {
  addons: AddonView[];
  adminProtected: boolean;
  suggested: Array<{ url: string; name: string; description: string }>;
  torrentEngine: "enabled" | "disabled";
}

export interface HealthData {
  status: "ok" | "error";
  version?: string;
  database?: string;
  configuredDatabase?: string;
  adminProtected?: boolean;
  uptimeSeconds?: number;
  timestamp?: string;
  message?: string;
}
