import "server-only";
import { ProviderError } from "@/lib/errors";
import { stableId } from "@/lib/media/id";
import type { InstalledPlugin } from "@/lib/db/queries";
import {
  webPluginManifestSchema,
  type WebPluginManifest,
} from "@/lib/plugins/schema";
import { callPlugin, compilePlugin } from "@/lib/plugins/sandbox";
import { hostMatchesAllowlist } from "@/lib/net/ssrf";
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

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function count(value: unknown): number | null {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function normaliseType(value: unknown, fallback: MediaType): MediaType {
  const raw = text(value, 20).toLowerCase();
  if (raw === "series" || raw === "tv" || raw === "tvseries" || raw === "show") return "series";
  if (raw === "movie" || raw === "film") return "movie";
  return fallback;
}

function safeImage(value: unknown): string | null {
  const raw = text(value, 2048);
  if (!raw) return null;
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" || url.protocol === "http:") return url.toString();
  } catch {
    return null;
  }
  return null;
}

function encodeData(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const raw = typeof value === "string" ? value : JSON.stringify(value);
  if (!raw) return undefined;
  return raw.slice(0, 100_000);
}

function normaliseSummary(value: unknown, manifest: WebPluginManifest): MediaSummary | null {
  const item = record(value);
  const itemId = text(item.id ?? item.itemId ?? item.url, 1000);
  const title = text(item.title ?? item.name, 300);
  if (!itemId || !title) return null;
  return {
    itemId,
    title,
    type: normaliseType(item.type, manifest.types[0] ?? "movie"),
    year: count(item.year),
    poster: safeImage(item.poster ?? item.image ?? item.icon),
    description: text(item.description, 2000) || null,
  };
}

function normaliseEpisode(
  value: unknown,
  seasonNumber: number,
  manifest: WebPluginManifest,
  index: number,
): Episode | null {
  const item = record(value);
  const number = count(item.number ?? item.episode ?? index + 1);
  if (number === null || number < 1) return null;
  const season = count(item.season ?? seasonNumber) ?? seasonNumber;
  const title = text(item.title ?? item.name, 300) || `Episode ${number}`;
  const duration = count(item.durationSeconds ?? item.duration);
  return {
    id: `s${season}e${number}`,
    title,
    season,
    number,
    poster: safeImage(item.poster ?? item.image),
    description: text(item.description, 2000) || null,
    durationSeconds: duration && duration > 0 ? duration : null,
    streamData: encodeData(item.data ?? item.url),
  };
}

function normaliseDetails(
  value: unknown,
  itemId: string,
  manifest: WebPluginManifest,
): MediaDetails {
  const item = record(value);
  const title = text(item.title ?? item.name, 300);
  if (!title) throw new ProviderError("Plugin returned details without a title");
  const type = normaliseType(item.type, manifest.types[0] ?? "movie");

  const seasons = Array.isArray(item.seasons)
    ? item.seasons.slice(0, 50).flatMap((seasonValue, seasonIndex) => {
        const season = record(seasonValue);
        const number = count(season.number ?? season.season ?? seasonIndex + 1);
        if (number === null || number < 0) return [];
        const episodes = Array.isArray(season.episodes)
          ? season.episodes
              .slice(0, 1000)
              .map((episodeValue, index) =>
                normaliseEpisode(episodeValue, number, manifest, index),
              )
              .filter((episode): episode is Episode => !!episode)
          : [];
        return episodes.length > 0 ? [{ number, episodes }] : [];
      })
    : undefined;

  return {
    itemId,
    title,
    type,
    year: count(item.year),
    poster: safeImage(item.poster ?? item.image),
    backdrop: safeImage(item.backdrop ?? item.background ?? item.poster ?? item.image),
    description: text(item.description, 8000) || null,
    genres: Array.isArray(item.genres)
      ? item.genres.map((genre) => text(genre, 60)).filter(Boolean).slice(0, 12)
      : [],
    cast: Array.isArray(item.cast)
      ? item.cast.map((person) => text(person, 100)).filter(Boolean).slice(0, 20)
      : [],
    rating: count(item.rating),
    runtimeMinutes: count(item.runtimeMinutes),
    seasons,
    streamData: encodeData(item.data ?? item.url),
  };
}

function inferStreamType(url: string, declared: unknown): StreamSource["type"] {
  const value = text(declared, 20).toLowerCase();
  if (value === "hls" || value === "m3u8" || value === "application/x-mpegurl") return "hls";
  if (value === "webm") return "webm";
  if (value === "mp4" || value === "video") return "mp4";
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    if (pathname.endsWith(".m3u8")) return "hls";
    if (pathname.endsWith(".webm")) return "webm";
  } catch {
    // Fall through to mp4.
  }
  return "mp4";
}

function inferSubtitleFormat(url: string, declared: unknown): "srt" | "vtt" {
  const value = text(declared, 10).toLowerCase();
  if (value === "vtt" || value === "webvtt") return "vtt";
  if (value === "srt" || value === "subrip") return "srt";
  try {
    if (new URL(url).pathname.toLowerCase().endsWith(".vtt")) return "vtt";
  } catch {
    // Default to SRT.
  }
  return "srt";
}

function normaliseStreams(
  value: unknown,
  manifest: WebPluginManifest,
  domains: string[],
): ResolvedStreams {
  const item = record(value);
  const rawSources = Array.isArray(item.sources) ? item.sources : Array.isArray(value) ? value : [];
  const rawSubtitles = Array.isArray(item.subtitles) ? item.subtitles : [];

  const sources: StreamSource[] = [];
  let rejectedSources = 0;
  for (const sourceValue of rawSources.slice(0, 30)) {
    const source = record(sourceValue);
    const url = text(source.url ?? source.link, 4096);
    if (!url) continue;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      rejectedSources++;
      continue;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      rejectedSources++;
      continue;
    }
    if (!hostMatchesAllowlist(parsed.hostname, domains)) {
      rejectedSources++;
      continue;
    }
    const type = inferStreamType(url, source.type);
    const quality = text(source.quality, 40) || "Source";
    sources.push({
      id: stableId([manifest.id, url, quality]),
      url,
      quality,
      label: text(source.label, 120) || quality,
      type,
    });
  }

  const subtitles: SubtitleSource[] = [];
  for (const subtitleValue of rawSubtitles.slice(0, 30)) {
    const subtitle = record(subtitleValue);
    const url = text(subtitle.url ?? subtitle.link, 4096);
    if (!url) continue;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      continue;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
    if (!hostMatchesAllowlist(parsed.hostname, domains)) continue;
    const language = text(subtitle.language ?? subtitle.lang, 16).toLowerCase() || "und";
    subtitles.push({
      id: stableId([manifest.id, url, language]),
      url,
      label: text(subtitle.label, 120) || language.toUpperCase(),
      language,
      format: inferSubtitleFormat(url, subtitle.format),
      default: subtitle.default === true,
    });
  }

  if (sources.length === 0) {
    throw new ProviderError(
      rejectedSources > 0
        ? "Plugin returned stream URLs outside its declared domains"
        : "Plugin returned no playable sources",
    );
  }

  return { sources, subtitles };
}

export interface PluginProvider extends Provider {
  installed: InstalledPlugin;
  pluginManifest: WebPluginManifest;
}

export function createPluginProvider(installed: InstalledPlugin): PluginProvider {
  let pluginManifest: WebPluginManifest;
  try {
    pluginManifest = webPluginManifestSchema.parse(JSON.parse(installed.manifestJson));
  } catch (error) {
    throw new Error(
      `Installed plugin ${installed.id} has an invalid manifest: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  const manifest = pluginManifest;
  const compiled = compilePlugin(installed.code, manifest);
  const providerId = `plugin-${manifest.id}`;
  const allowedMediaHosts = manifest.domains;
  const hasHome = typeof compiled.module.getHome === "function";

  const provider: PluginProvider = {
    installed,
    pluginManifest,
    allowedMediaHosts,
    manifest: {
      id: providerId,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description ?? "A third-party Cloud Peek web plugin.",
      language: manifest.language,
      types: manifest.types,
      builtIn: false,
      icon: manifest.icon ?? null,
      homepage: manifest.homepage ?? null,
      capabilities: {
        home: hasHome,
        search: true,
        subtitles: true,
        hls: true,
      },
    },
    async getHome(): Promise<ProviderHome> {
      if (!hasHome) return { shelves: [] };
      const raw = await callPlugin<unknown>(compiled, "getHome", []);
      const home = record(raw);
      const shelves = Array.isArray(home.shelves)
        ? home.shelves.slice(0, 12).flatMap((shelfValue) => {
            const shelf = record(shelfValue);
            const title = text(shelf.title, 120);
            const items = Array.isArray(shelf.items)
              ? shelf.items
                  .map((item) => normaliseSummary(item, manifest))
                  .filter((item): item is MediaSummary => !!item)
                  .slice(0, 60)
              : [];
            return title && items.length > 0 ? [{ title, items }] : [];
          })
        : [];
      const featuredValue = normaliseSummary(home.featured, manifest);
      return { shelves, featured: featuredValue };
    },
    async search(query: string, page: number, _options?: SearchOptions): Promise<SearchResultPage> {
      const raw = await callPlugin<unknown>(compiled, "search", [query, page]);
      const wrapper = record(raw);
      const rawItems = Array.isArray(raw) ? raw : Array.isArray(wrapper.items) ? wrapper.items : [];
      const items = rawItems
        .map((item) => normaliseSummary(item, manifest))
        .filter((item): item is MediaSummary => !!item)
        .slice(0, 100);
      return { items, hasNext: wrapper.hasNext === true };
    },
    async getDetails(itemId: string): Promise<MediaDetails> {
      const raw = await callPlugin<unknown>(compiled, "getDetails", [itemId]);
      return normaliseDetails(raw, itemId, manifest);
    },
    async getStreams(details: MediaDetails, episode?: Episode): Promise<ResolvedStreams> {
      const ref = (details.type === "series" ? episode?.streamData : details.streamData) ?? "";
      const meta = {
        title: details.title,
        type: details.type,
        year: details.year ?? null,
        season: episode?.season ?? null,
        episode: episode?.number ?? null,
        episodeTitle: episode?.title ?? null,
      };
      const raw = await callPlugin<unknown>(compiled, "getStreams", [ref, meta]);
      return normaliseStreams(raw, manifest, allowedMediaHosts);
    },
  };

  return provider;
}
