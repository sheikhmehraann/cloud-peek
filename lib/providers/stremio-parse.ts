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
}

export interface AddonStreamLike {
  name?: string | null;
  title?: string | null;
  url?: string | null;
  infoHash?: string | null;
  fileIdx?: number | null;
  sources?: string[] | null;
  behaviorHints?: { filename?: string | null } | null;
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
  return {
    itemId: encodeStremioItem(kind, imdb),
    title: cleanTitle(meta.name) || "Untitled",
    type: kind,
    year: parseYear(meta.releaseInfo) ?? null,
    poster: upgradePoster(meta.poster ?? meta.background),
    description: meta.description ? meta.description.slice(0, 600) : null,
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
    const episode: Episode = {
      id: video.id,
      title,
      season,
      number,
      poster: video.thumbnail ?? null,
      description: video.overview ? video.overview.slice(0, 800) : null,
      durationSeconds: null,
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
  source: string;
  languages: string;
}

export function qualityOf(text: string): string {
  if (/\b(2160p|4k|uhd)\b/i.test(text)) return "4K";
  if (/\b1080p\b/i.test(text)) return "1080p";
  if (/\b720p\b/i.test(text)) return "720p";
  if (/\b480p\b/i.test(text)) return "480p";
  if (/\bcam\b/i.test(text)) return "CAM";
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

export function torrentSources(streams: AddonStreamLike[]): StreamSource[] {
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
      source: sourceOf(title),
      languages: languagesOf(title),
    };

    if (!VIDEO_RE.test(filename) && !stream.behaviorHints?.filename) continue;
    candidates.push({ candidate, stream });
  }

  candidates.sort((a, b) => {
    const aMp4 = MP4_RE.test(a.candidate.filename) ? 2 : 0;
    const bMp4 = MP4_RE.test(b.candidate.filename) ? 2 : 0;
    const aHevc = H265_RE.test(a.candidate.filename) ? -1 : 0;
    const bHevc = H265_RE.test(b.candidate.filename) ? -1 : 0;
    const scoreA = aMp4 + aHevc + Math.min(a.candidate.seeds, 500) / 1000;
    const scoreB = bMp4 + bHevc + Math.min(b.candidate.seeds, 500) / 1000;
    return scoreB - scoreA;
  });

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
    const label = [quality, stream.name, sizeOf(stream.title ?? ""), sourceOf(stream.title ?? "")]
      .filter(Boolean)
      .join(" · ");
    sources.push({
      id: stableId(["stremio-direct", url]),
      url,
      kind: "http",
      quality,
      label: label || "Direct stream",
      type: /\.m3u8/i.test(url) ? "hls" : "mp4",
      note: stream.behaviorHints?.filename ?? undefined,
      languages: languagesOf(stream.title ?? "") || undefined,
    });
  }
  return sources;
}
