import { z } from "zod";
import { ValidationError } from "@/lib/errors";

/**
 * Stremio addon protocol (https://github.com/Stremio/stremio-addon-sdk).
 *
 * Cloud Peek speaks the published HTTP protocol so any catalog/stream/subtitle
 * addon can be installed by URL. Manifests are only data: an addon can never
 * execute code in the app.
 */

export const addonResourceSchema = z.union([
  z.string().trim().min(1).max(40),
  z.object({
    name: z.string().trim().min(1).max(40),
    types: z.array(z.string().trim().max(40)).optional(),
    idPrefixes: z.array(z.string().trim().max(60)).optional(),
  }),
]);
export type AddonResource = z.infer<typeof addonResourceSchema>;

export const addonCatalogSchema = z.object({
  type: z.string().trim().min(1).max(40),
  id: z.string().trim().min(1).max(200),
  name: z.string().trim().max(200).optional(),
  genres: z.array(z.string().trim().max(80)).optional(),
  extra: z
    .array(
      z.object({
        name: z.string().trim().max(40),
        options: z.array(z.string().trim().max(80)).optional(),
        isRequired: z.boolean().optional(),
      }),
    )
    .optional(),
  extraSupported: z.array(z.string().trim().max(40)).optional(),
  extraRequired: z.array(z.string().trim().max(40)).optional(),
});
export type AddonCatalog = z.infer<typeof addonCatalogSchema>;

export const addonManifestSchema = z.object({
  id: z.string().trim().min(1).max(120),
  version: z.string().trim().max(60),
  name: z.string().trim().min(1).max(160),
  description: z.string().max(4000).optional(),
  logo: z.string().max(2048).optional(),
  background: z.string().max(2048).optional(),
  types: z.array(z.string().trim().max(40)).min(1),
  resources: z.array(addonResourceSchema).default([]),
  idPrefixes: z.array(z.string().trim().max(60)).optional(),
  catalogs: z.array(addonCatalogSchema).default([]),
  behaviorHints: z
    .object({
      adult: z.boolean().optional(),
      p2p: z.boolean().optional(),
      configurable: z.boolean().optional(),
      configurationRequired: z.boolean().optional(),
    })
    .passthrough()
    .optional(),
});
export type AddonManifest = z.infer<typeof addonManifestSchema>;

/** Normalise a user-entered addon URL to the manifest URL and base URL. */
export function normalizeAddonUrl(input: string): { url: string; manifestUrl: string } {
  const raw = input.trim();
  if (!raw) throw new ValidationError("Addon URL is required");
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ValidationError("Addon URL must be an absolute HTTP(S) URL");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ValidationError("Addon URL must use HTTP or HTTPS");
  }
  if (parsed.username || parsed.password) {
    throw new ValidationError("Addon URLs cannot contain credentials");
  }
  parsed.hash = "";
  let path = parsed.pathname.replace(/\/+$/, "");
  if (path.toLowerCase().endsWith("/manifest.json")) {
    path = path.slice(0, -"/manifest.json".length);
  }
  parsed.pathname = path || "/";
  const base = parsed.toString().replace(/\/+$/, "");
  return { url: base, manifestUrl: `${base}/manifest.json` };
}

export function addonHasResource(manifest: AddonManifest, name: string): boolean {
  return manifest.resources.some((resource) =>
    typeof resource === "string" ? resource === name : resource.name === name,
  );
}

export function addonResourcePrefixes(manifest: AddonManifest, name: string): string[] {
  const prefixes = new Set<string>();
  for (const resource of manifest.resources) {
    if (typeof resource === "string") continue;
    if (resource.name !== name) continue;
    for (const prefix of resource.idPrefixes ?? []) prefixes.add(prefix);
  }
  for (const prefix of manifest.idPrefixes ?? []) prefixes.add(prefix);
  return [...prefixes];
}

export interface DefaultAddon {
  url: string;
  name: string;
  description: string;
  /** Optional hint shown in the UI; the real manifest is always fetched. */
  note?: string;
}

/**
 * The three addons that ship enabled by default. Together they provide the
 * worldwide IMDb catalogue, playable streams and subtitles without any
 * account or configuration.
 */
export const DEFAULT_ADDONS: DefaultAddon[] = [
  {
    url: "https://v3-cinemeta.strem.io",
    name: "Cinemeta",
    description:
      "The official Stremio catalogue: worldwide movies and series, posters, ratings, episodes and search.",
  },
  {
    url: "https://torrentio.strem.fun",
    name: "Torrentio",
    description:
      "Streams from public torrent indexes in every language, with quality, seed and size metadata.",
  },
  {
    url: "https://opensubtitles-v3.strem.io",
    name: "OpenSubtitles v3",
    description: "Community subtitles for movies and episodes, served as WebVTT.",
  },
];

export const SUGGESTED_ADDONS: DefaultAddon[] = [
  ...DEFAULT_ADDONS,
  {
    url: "https://torrentsdb.com",
    name: "TorrentsDB",
    description:
      "Aggregates public torrent indexers into one stream list with resolution, seed and size metadata.",
  },
  {
    url: "https://peerflix.mov",
    name: "Peerflix",
    description: "Peer-to-peer stream addon for public torrent swarms.",
  },
  {
    url: "https://mediafusion.elfhosted.com",
    name: "MediaFusion",
    description: "Community stream addon with regional and multi-language sources.",
  },
  {
    url: "https://comet.elfhosted.com",
    name: "Comet",
    description: "Debrid-oriented stream addon with cached torrent results.",
  },
  {
    url: "https://catalog.nuvio.tv",
    name: "Nuvio Catalog",
    description:
      "Curated movie and series shelves: trending, popular, streaming-service picks, documentaries and family titles.",
  },
  {
    url: "https://mylistsaddon.com",
    name: "My Lists",
    description:
      "New on streaming, trending and box-office catalogues plus a searchable movie and series index.",
  },
  {
    url: "https://hdhub.thevolecitor.qzz.io/eyJ0b3Jib3giOiJ1bnNldCIsInF1YWxpdGllcyI6IjIxNjBwLDEwODBwLDcyMHAiLCJzb3J0IjoiZGVzYyJ9/manifest.json",
    name: "HdHub",
    description:
      "Hindi and Indian releases with 1080p and 720p direct downloads through PixelDrain and Cloudflare R2 mirrors.",
  },
  {
    url: "https://repo-ten-dusky-76.vercel.app/manifest.json",
    name: "MovieFox",
    description:
      "Movies, series and live TV with original, Hindi dub and multi-audio streams, including adaptive DASH playback.",
  },
  {
    url: "https://hyper.stravo.site/local/manifest.json",
    name: "Hyper",
    description:
      "Fast direct MP4 streams backed by the MovieBox CDN, with 360p to 1080p renditions.",
  },
  {
    url: "https://fenixflix.fenixhub.online/manifest.json",
    name: "FenixFlix",
    description:
      "Portuguese-dubbed and subtitled movies, series, novelas and anime with curated catalogues.",
  },
  {
    url: "https://anime-kitsu.strem.fun/manifest.json",
    name: "Anime Kitsu",
    description:
      "Anime catalogues and episode metadata from Kitsu, with community subtitle tracks.",
  },
  {
    url: "https://addon.notorrent2.workers.dev/manifest.json",
    name: "NoTorrent",
    description:
      "Large on-demand catalogue of movies and series with direct HTTP links in English, Spanish and Portuguese.",
  },
];

/** Convert a parsed manifest back to the database JSON representation. */
export function serializeManifest(manifest: AddonManifest): string {
  return JSON.stringify(manifest);
}

export function parseStoredManifest(json: string | null): AddonManifest | null {
  if (!json) return null;
  try {
    const parsed = addonManifestSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
