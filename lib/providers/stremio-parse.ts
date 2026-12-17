import { Buffer } from "node:buffer";
import { stableId } from "@/lib/media/id";
import { parseYear } from "@/lib/http";
import type {
  Episode,
  MediaDetails,
  MediaSummary,
  MediaType,
  StreamSource,
} from "@/lib/providers/types";

/**
 * Pure parsing helpers for the Stremio addon provider. Kept free of
 * server-only imports so the classification logic can be unit tested.
 */

export interface AddonVideoLike {
  id: string;
  title?: string | null;
  name?: string | null;
  season?: number | null;
  episode?: number | null;
  number?: number | null;
  released?: string | null;
  overview?: string | null;
  thumbnail?: string | null;
  /** Episode runtime in minutes, when the addon supplies it. */
  runtime?: number | string | null;
}

export interface AddonStreamLike {
  name?: string | null;
  title?: string | null;
  url?: string | null;
  infoHash?: string | null;
  fileIdx?: number | null;
  sources?: string[] | null;
  behaviorHints?: {
    filename?: string | null;
    /** Upstream headers (Referer/Cookie/User-Agent) some addons proxy through. */
    proxyHeaders?: { request?: Record<string, string | null> | null } | null;
  } | null;
}

function directHeaders(stream: AddonStreamLike): Record<string, string> | undefined {
  const request = stream.behaviorHints?.proxyHeaders?.request;
  if (!request || typeof request !== "object") return undefined;
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(request)) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 2048) continue;
    headers[name.toLowerCase()] = trimmed;
  }
  return Object.keys(headers).length > 0 ? headers : undefined;
}

function streamTypeOf(url: string): StreamSource["type"] {
  if (/\.mpd(?:$|[?#])/i.test(url)) return "dash";
  if (/\.m3u8(?:$|[?#])/i.test(url)) return "hls";
  return "mp4";
}

export const ITEM_PREFIX = "mv:";
export const SERIES_PREFIX = "sr:";
const IMDB_RE = /(tt\d{5,10})/;

export function imdbId(value: string): string | null {
  const match = IMDB_RE.exec(value);
  return match ? match[1] : null;
}

export function encodeStremioItem(kind: MediaType, imdb: string): string {
  return `${kind === "series" ? SERIES_PREFIX : ITEM_PREFIX}${imdb}`;
}

export function decodeStremioItem(itemId: string): { kind: MediaType; imdb: string } | null {
  const prefix = itemId.startsWith(SERIES_PREFIX)
    ? SERIES_PREFIX
    : itemId.startsWith(ITEM_PREFIX)
      ? ITEM_PREFIX
      : null;
  if (!prefix) return null;
  const imdb = imdbId(itemId.slice(prefix.length));
  if (!imdb) return null;
  return { kind: prefix === SERIES_PREFIX ? "series" : "movie", imdb };
}

function cleanTitle(value: string | null | undefined): string {
  return (value ?? "").trim();
}

export interface MetaLike {
  id: string;
  name?: string | null;
  type?: string | null;
  poster?: string | null;
  background?: string | null;
  description?: string | null;
  releaseInfo?: string | null;
  imdbRating?: string | number | null;
}

export function upgradePoster(url: string | null | undefined): string | null {
  if (!url) return null;
  return url
    .replace("/poster/small/", "/poster/medium/")
    .replace("/background/small/", "/background/medium/");
}

export function summaryFromMeta(meta: MetaLike, fallback: MediaType): MediaSummary {
  const kind: MediaType = meta.type === "series" || meta.type === "movie" ? meta.type : fallback;
  const imdb = imdbId(meta.id) ?? meta.id;
  const ratingRaw = Number(String(meta.imdbRating ?? "").replace(/[^\d.]/g, ""));
  return {
    itemId: encodeStremioItem(kind, imdb),
    title: cleanTitle(meta.name) || "Untitled",
    type: kind,
    year: parseYear(meta.releaseInfo) ?? null,
    poster: upgradePoster(meta.poster ?? meta.background),
    description: meta.description ? meta.description.slice(0, 600) : null,
    rating: Number.isFinite(ratingRaw) && ratingRaw > 0 ? ratingRaw : null,
  };
}

export function episodesFromVideos(videos: AddonVideoLike[]): MediaDetails["seasons"] {
  const bySeason = new Map<number, Episode[]>();
  for (const video of videos) {
    const season = typeof video.season === "number" ? video.season : 0;
    const number =
      typeof video.episode === "number"
        ? video.episode
        : typeof video.number === "number"
          ? video.number
          : null;
    if (number === null) continue;
    const title =
      cleanTitle(video.name) || cleanTitle(video.title) || `Episode ${number}`;
    const runtime =
      typeof video.runtime === "number"
        ? video.runtime
        : typeof video.runtime === "string"
          ? Number(video.runtime.replace(/[^\d.]/g, ""))
          : NaN;
    const episode: Episode = {
      id: video.id,
      title,
      season,
      number,
      poster: video.thumbnail ?? null,
      description: video.overview ? video.overview.slice(0, 800) : null,
      durationSeconds: Number.isFinite(runtime) && runtime > 0 ? Math.round(runtime * 60) : null,
    };
    const list = bySeason.get(season) ?? [];
    list.push(episode);
    bySeason.set(season, list);
  }
  return [...bySeason.entries()]
    .sort(([a], [b]) => a - b)
    .map(([number, episodes]) => ({
      number,
      episodes: episodes.sort((a, b) => a.number - b.number),
    }));
}

export function parseRuntimeMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const hours = /(\d+)\s*h/i.exec(value);
  const minutes = /(\d+)\s*min/i.exec(value);
  if (hours || minutes) {
    return (hours ? Number(hours[1]) * 60 : 0) + (minutes ? Number(minutes[1]) : 0);
  }
  const plain = Number(value);
  return Number.isFinite(plain) && plain > 0 ? plain : null;
}

// ---------------------------------------------------------------------------
// Stream classification

const H265_RE = /(x265|h\.?265|hevc|dolby.?vision|\bdv\b|hdr10|hdr|10bit|10-bit|vvc|h266)/i;
const MP4_RE = /\.(?:mp4|m4v|webm)(?:$|\s|[\]\)\[])/i;
const VIDEO_RE = /\.(?:mp4|m4v|webm|mkv|avi|mov|ts)(?:$|\s|[\]\)\[])/i;

export interface TorrentCandidate {
  infoHash: string;
  fileIdx: number;
  filename: string;
  trackers: string[];
  quality: string;
  seeds: number;
  size: string;
  sizeBytes: number;
  source: string;
  languages: string;
  /** Episode or movie runtime, used to estimate whether the bitrate fits. */
  runtimeSeconds?: number | null;
}

export function qualityOf(text: string): string {
  if (/\b(2160p|4k|uhd)\b/i.test(text)) return "4K";
  if (/\b1080p\b/i.test(text)) return "1080p";
  if (/\b720p\b/i.test(text)) return "720p";
  if (/\b480p\b/i.test(text)) return "480p";
  if (/\b(?:hd-?)?cam\b/i.test(text)) return "CAM";
  return "Auto";
}

function seedsOf(text: string): number {
  const match = /👤\s*(\d+)/.exec(text);
  return match ? Number(match[1]) : 0;
}

function sizeOf(text: string): string {
  const match = /💾\s*([\d.]+\s*[KMGT]B)/i.exec(text);
  return match ? match[1] : "";
}

function sizeBytesOf(text: string): number {
  const match = /💾\s*([\d.]+)\s*([KMGT])B/i.exec(text);
  if (!match) return 0;
  const units: Record<string, number> = { K: 1e3, M: 1e6, G: 1e9, T: 1e12 };
  const multiplier = units[match[2].toUpperCase()];
  return multiplier ? Number(match[1]) * multiplier : 0;
}

function languageScore(filename: string): number {
  const lower = filename.toLowerCase();
  if (/[\u0400-\u04ff]/.test(filename)) return -2.2;
  if (
    /\b(?:french|truefrench|vff|vfq|german|deutsch|italian|italiano|spanish|espanol|castellano|latino|dublado|portuguese|portugues|brazilian|russian|turkish|polish|dutch|swedish|danish|norwegian|finnish)\b/i.test(
      lower,
    )
  ) {
    if (/\b(?:multi|dual)\b/i.test(lower)) return 0.2;
    return -2.2;
  }
  if (/\b(?:multi|dual)[- ]?(?:audio|subs?)?\b/i.test(lower)) return 0.6;
  if (/\b(?:eng|english)\b/i.test(lower)) return 0.8;
  return 0;
}

/**
 * Streaming score: healthy, browser-friendly releases that can be downloaded
 * faster than they play rank first. A 20 GB remux is unwatchable on a home
 * connection even with many seeds, so size is penalised against the bitrate
 * the target quality needs. Codec matters as much as container: an HEVC MP4
 * looks native but Chrome often cannot decode it, while an AVC MKV is remuxed
 * to MP4 with the video stream copied and plays everywhere.
 */
function streamScore(candidate: TorrentCandidate): number {
  const filename = candidate.filename;
  const mp4 = MP4_RE.test(filename);
  const hevc = H265_RE.test(filename);
  const avc = /\b(?:h\.?264|x\.?264|avc)\b/i.test(filename);
  const av1 = /\bav1\b/i.test(filename);

  const qualityBonus: Record<string, number> = {
    "4K": 2.0,
    "1080p": 2.6,
    "720p": 3.0,
    "480p": 1.8,
    CAM: -6,
    Auto: 1.6,
  };
  const idealGb: Record<string, number> = {
    "4K": 6,
    "1080p": 2.1,
    "720p": 1,
    "480p": 0.45,
    CAM: 0.8,
    Auto: 1.5,
  };

  let score = qualityBonus[candidate.quality] ?? 1.4;
  // A native MP4 can be served with a plain Range request and starts playing
  // almost immediately; an MKV has to be remuxed through ffmpeg, which cannot
  // emit the first fragment until the first multi-megabyte piece arrives.
  // Native playback is worth more than one resolution step.
  score += mp4 ? 2.4 : -1.5;
  score += avc ? 2.2 : hevc ? -4.2 : av1 ? -0.6 : 0.4;
  score += languageScore(filename);
  // Swarm health dominates: a dead 1080p release is worse than a live 720p.
  score += Math.min(candidate.seeds, 2000) / 120;
  if (candidate.quality === "CAM") score -= 2.5;
  if (candidate.seeds <= 0) score -= 9;
  else if (candidate.seeds < 5) score -= 3.2;
  else if (candidate.seeds < 15) score -= 1;

  const sizeGb = candidate.sizeBytes / 1e9;
  const ideal = idealGb[candidate.quality] ?? 1.5;
  if (sizeGb <= 0) {
    score -= 0.6;
  } else {
    const ratio = sizeGb / ideal;
    if (ratio > 1.15) score -= Math.min(4.5, Math.log2(ratio) * 1.35);
    else if (ratio < 0.35) score -= 0.9;
  }

  // Bitrate, not resolution alone, decides whether a release can play without
  // buffering. A 1.7 GB "360p" episode is ~5 Mbps and still stalls on a slow
  // swarm; a lean 720p file at 1.5 Mbps keeps a healthy buffer.
  const runtime = candidate.runtimeSeconds;
  if (runtime && runtime >= 20 * 60 && candidate.sizeBytes > 0 && candidate.sizeBytes < 6e9) {
    const mbps = (candidate.sizeBytes * 8) / (runtime * 1e6);
    const target: Record<string, number> = {
      "4K": 10,
      "1080p": 2.8,
      "720p": 1.6,
      "480p": 0.9,
      CAM: 0.9,
      Auto: 1.2,
    };
    const wanted = target[candidate.quality] ?? 1.4;
    if (mbps > wanted * 1.7) score -= Math.min(4.5, Math.log2(mbps / wanted) * 1.7);
    else if (mbps <= wanted * 1.25) score += 0.9;
    if (mbps < wanted * 0.25) score -= 0.5;
  }

  if (/web[- ]?dl|webrip/i.test(filename)) score += 0.25;
  return score;
}

function sourceOf(text: string): string {
  const match = /⚙️\s*([^\n]+)/.exec(text);
  return match ? match[1].trim().slice(0, 40) : "";
}

export function languagesOf(text: string): string {
  const tags = /\b(ENG|HIN|URD|FRE|FRA|GER|DEU|SPA|ITA|POR|RUS|JPN|KOR|CHI|TUR|ARA|THA|IND)\b/i.exec(
    text,
  );
  return tags ? tags[1].toUpperCase() : "";
}

export function encodeTorrentTarget(candidate: TorrentCandidate): string {
  return Buffer.from(
    JSON.stringify({
      h: candidate.infoHash,
      i: candidate.fileIdx,
      t: candidate.trackers.slice(0, 12),
      n: candidate.filename.slice(0, 160),
    }),
    "utf8",
  ).toString("base64url");
}

export interface TorrentSourcesOptions {
  /** Episode or movie length, used to estimate the release bitrate. */
  runtimeSeconds?: number | null;
}

export function torrentSources(
  streams: AddonStreamLike[],
  options: TorrentSourcesOptions = {},
): StreamSource[] {
  const seen = new Set<string>();
  const candidates: Array<{ candidate: TorrentCandidate; stream: AddonStreamLike }> = [];

  for (const stream of streams) {
    const infoHash = stream.infoHash?.toLowerCase();
    if (!infoHash || !/^[a-f0-9]{40}$/.test(infoHash)) continue;
    const fileIdx = typeof stream.fileIdx === "number" ? stream.fileIdx : 0;
    const key = `${infoHash}:${fileIdx}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const name = stream.name ?? "";
    const title = stream.title ?? "";
    const filename = stream.behaviorHints?.filename ?? title.split("\n")[0] ?? "";
    const haystack = `${name} ${title} ${filename}`;

    const candidate: TorrentCandidate = {
      infoHash,
      fileIdx,
      filename: filename.trim(),
      trackers: (stream.sources ?? [])
        .filter((entry) => entry.startsWith("tracker:"))
        .map((entry) => entry.slice("tracker:".length))
        .filter((entry) => /^(udp|http|https|wss?):\/\//.test(entry)),
      quality: qualityOf(haystack),
      seeds: seedsOf(title),
      size: sizeOf(title),
      sizeBytes: sizeBytesOf(title),
      source: sourceOf(title),
      languages: languagesOf(title),
      runtimeSeconds: options.runtimeSeconds ?? null,
    };

    if (!VIDEO_RE.test(filename) && !stream.behaviorHints?.filename) continue;
    candidates.push({ candidate, stream });
  }

  candidates.sort((a, b) => streamScore(b.candidate) - streamScore(a.candidate));

  const sources: StreamSource[] = [];
  for (const { candidate, stream } of candidates) {
    const isMp4 = MP4_RE.test(candidate.filename);
    const isHevc = H265_RE.test(candidate.filename);
    const ext = isMp4 ? "MP4" : "MKV";
    const details = [candidate.quality, ext, candidate.size, candidate.source]
      .filter(Boolean)
      .join(" · ");
    sources.push({
      id: stableId(["stremio-torrent", candidate.infoHash, candidate.fileIdx]),
      url: encodeTorrentTarget(candidate),
      kind: "torrent",
      quality: `${candidate.quality}${isMp4 ? "" : " · remux"}`,
      label: `${details}${isHevc ? " · HEVC" : ""}${candidate.seeds ? ` · ${candidate.seeds} seeds` : ""}`,
      type: "mp4",
      note: candidate.filename,
      languages: candidate.languages || undefined,
      streamTitle: (stream.title ?? "").split("\n").slice(0, 2).join(" · ").slice(0, 180),
    });
  }
  return sources;
}

export function directSources(streams: AddonStreamLike[]): StreamSource[] {
  const sources: StreamSource[] = [];
  const seen = new Set<string>();
  for (const stream of streams) {
    const url = stream.url;
    if (!url || !/^https?:\/\//i.test(url)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    const haystack = `${stream.name ?? ""} ${stream.title ?? ""}`;
    const quality = qualityOf(haystack);
    const label = [
      quality,
      (stream.name ?? "").replace(/\s+/g, " "),
      sizeOf(stream.title ?? ""),
      sourceOf(stream.title ?? ""),
    ]
      .filter(Boolean)
      .join(" · ");
    sources.push({
      id: stableId(["stremio-direct", url]),
      url,
      kind: "http",
      quality,
      label: label || "Direct stream",
      type: streamTypeOf(url),
      note: stream.behaviorHints?.filename ?? undefined,
      languages: languagesOf(stream.title ?? "") || undefined,
      headers: directHeaders(stream),
    });
  }
  return sources;
}
