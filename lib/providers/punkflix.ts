import "server-only";
import { TtlCache } from "@/lib/cache";
import { stableId } from "@/lib/media/id";
import { signMediaToken } from "@/lib/media/tokens";
import { languageLabelFor, normalizeLanguageTag } from "@/lib/playback/preferences";
import type { StreamSource, SubtitleSource } from "@/lib/providers/types";

/**
 * Punkflix HLS resolver (TMDB-keyed).
 *
 * The JSON endpoint is the same one used by the Cinezo player: it answers
 * `/movie/{tmdbId}.json` and `/tv/{tmdbId}/{season}/{episode}.json` with a
 * master playlist carrying multiple video renditions plus separate audio and
 * subtitle tracks (often including Hindi DDP 5.1). Both the playlist and its
 * segments are referer-gated, so the signed proxy replays the player headers.
 */

const BASE_URL = "https://punkflix.net";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const UPSTREAM_HEADERS: Record<string, string> = {
  "user-agent": BROWSER_UA,
  referer: "https://player.cinezo.live/",
  origin: "https://player.cinezo.live",
};
const REQUEST_HEADERS: Record<string, string> = {
  "user-agent": BROWSER_UA,
  accept: "application/json",
  referer: UPSTREAM_HEADERS.referer,
  origin: UPSTREAM_HEADERS.origin,
};

/** Upstream stream URLs stay valid for four hours; tokens are minted shorter. */
const STREAM_TTL_SECONDS = 3 * 60 * 60;
const RESOLVE_TIMEOUT_MS = 8_000;

const payloadCache = new TtlCache<string, PunkflixPayload | null>(10 * 60 * 1000, 400);
const inflight = new Map<string, Promise<PunkflixPayload | null>>();

interface PunkflixAudio {
  codec?: string;
  language?: string;
  channels?: number;
  title?: string;
  default?: boolean;
}

interface PunkflixSubtitle {
  language?: string;
  title?: string;
  url?: string;
}

interface PunkflixPayload {
  title?: string;
  year?: number;
  quality?: {
    resolution?: string;
    video_codec?: string;
    video_bitrate_kbps?: number;
    total_bitrate_kbps?: number;
    hdr?: string;
  };
  stream?: {
    original?: string;
    hls?: string;
    remux?: string;
  };
  expires_in_sec?: number;
  audio?: PunkflixAudio[];
  subtitles?: PunkflixSubtitle[];
}

export interface PunkflixPlayback {
  sources: StreamSource[];
  subtitles: SubtitleSource[];
  title: string;
}

function parseResolution(raw: string | undefined): { width: number; height: number } | null {
  const match = /^(\d+)\s*x\s*(\d+)$/i.exec((raw ?? "").trim());
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? { width, height } : null;
}

function qualityFor(resolution: { width: number; height: number } | null): string {
  if (!resolution) return "Auto";
  const { width, height } = resolution;
  if (width >= 3000 || height >= 1800) return "2160p";
  if (width >= 1700 || height >= 950) return "1080p";
  if (width >= 1100 || height >= 650) return "720p";
  return "480p";
}

function codecLabel(raw: string | undefined): string | null {
  const codec = (raw ?? "").trim().toLowerCase();
  if (!codec) return null;
  if (codec === "h264" || codec === "avc" || codec === "avc1") return "H.264";
  if (codec === "hevc" || codec === "h265") return "HEVC";
  if (codec === "av1") return "AV1";
  if (codec === "vp9") return "VP9";
  return codec.toUpperCase();
}

function audioLabel(audio: PunkflixAudio): string | null {
  const normalized = normalizeLanguageTag(audio.language);
  if (!normalized || normalized === "und") return null;
  return languageLabelFor(normalized);
}

function collectLanguages(audio: PunkflixAudio[] | undefined): string[] {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const track of audio ?? []) {
    const label = audioLabel(track);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
  }
  return labels;
}

function audioSummary(audio: PunkflixAudio[] | undefined): string | null {
  const parts: string[] = [];
  for (const track of audio ?? []) {
    const label = audioLabel(track);
    if (!label) continue;
    const codec = (track.codec ?? "").toUpperCase();
    const layout =
      track.channels === 8 ? " 7.1" : track.channels === 6 ? " 5.1" : track.channels === 2 ? " 2.0" : track.channels ? ` ${track.channels}ch` : "";
    const text = `${label}${codec ? ` ${codec}${layout}` : layout}`.trim();
    if (!parts.includes(text)) parts.push(text);
  }
  return parts.length > 0 ? parts.join(" | ") : null;
}

function buildSubtitles(subtitles: PunkflixSubtitle[] | undefined): SubtitleSource[] {
  const result: SubtitleSource[] = [];
  const seen = new Set<string>();
  for (const entry of subtitles ?? []) {
    const url = entry.url?.trim();
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const language = normalizeLanguageTag(entry.language) ?? "en";
    const baseLabel = languageLabelFor(language);
    const suffix = entry.title?.trim();
    const label =
      suffix && suffix.toLowerCase() !== baseLabel.toLowerCase() && suffix.toLowerCase() !== language
        ? `${baseLabel} (${suffix})`
        : baseLabel;
    result.push({
      id: stableId(["punkflix-subtitle", url]),
      url,
      label,
      language,
      format: /\.vtt(?:$|\?)/i.test(url) ? "vtt" : "srt",
      default: false,
      headers: UPSTREAM_HEADERS,
    });
  }
  return result;
}

function buildPlayback(payload: PunkflixPayload | null): PunkflixPlayback | null {
  if (!payload || typeof payload !== "object") return null;
  const streamUrl = payload.stream?.hls || payload.stream?.original;
  if (!streamUrl || !/^https?:\/\//i.test(streamUrl)) return null;

  const resolution = parseResolution(payload.quality?.resolution);
  const quality = qualityFor(resolution);
  const hdr = (payload.quality?.hdr ?? "").trim();
  const isHdr = !!hdr && hdr.toLowerCase() !== "sdr";
  const codec = codecLabel(payload.quality?.video_codec);
  const languageLabels = collectLanguages(payload.audio);
  const languages = languageLabels.length > 0 ? languageLabels.join(", ") : undefined;
  const audioText = audioSummary(payload.audio);
  const resolutionText = resolution ? `${resolution.width}×${resolution.height}` : null;
  const title = payload.title?.trim() || "Punkflix";

  const token = signMediaToken(
    streamUrl,
    "punkflix",
    "stream",
    STREAM_TTL_SECONDS,
    [],
    UPSTREAM_HEADERS,
  );

  const bits = [
    "Punkflix",
    isHdr ? `${quality} ${hdr}` : quality,
    audioText,
    codec,
    resolutionText,
  ].filter(Boolean);

  const hlsSource: StreamSource = {
    id: stableId(["punkflix", "hls", streamUrl]),
    url: `/api/stream?token=${encodeURIComponent(token)}`,
    quality,
    label: `Punkflix · ${isHdr ? "4K HDR" : quality} · HLS`,
    type: "hls",
    kind: "http",
    note: bits.join(" · "),
    ...(languages ? { languages } : {}),
    streamTitle: title,
  };

  return {
    sources: [hlsSource],
    subtitles: buildSubtitles(payload.subtitles),
    title,
  };
}

async function fetchPayload(url: string): Promise<PunkflixPayload | null> {
  try {
    const response = await fetch(url, {
      headers: REQUEST_HEADERS,
      signal: AbortSignal.timeout(RESOLVE_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    const text = await response.text();
    try {
      const parsed = JSON.parse(text) as PunkflixPayload;
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

/**
 * Resolve a Punkflix HLS master playlist for a TMDB title. Returns null when
 * the title is missing, the request is rate-limited, or the payload has no
 * playable stream.
 */
export async function resolvePunkflixPlayback(params: {
  tmdbId: number | null | undefined;
  type: "movie" | "series";
  season?: number;
  episode?: number;
}): Promise<PunkflixPlayback | null> {
  const tmdbId = Number(params.tmdbId);
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return null;
  const season = params.type === "series" ? Math.max(1, params.season ?? 1) : 0;
  const episode = params.type === "series" ? Math.max(1, params.episode ?? 1) : 0;
  const key = params.type === "series" ? `tv:${tmdbId}:${season}:${episode}` : `movie:${tmdbId}`;

  const cached = payloadCache.get(key);
  if (cached !== undefined) return buildPlayback(cached);
  const running = inflight.get(key);
  if (running) {
    const payload = await running;
    return buildPlayback(payload);
  }

  const url =
    params.type === "series"
      ? `${BASE_URL}/tv/${tmdbId}/${season}/${episode}.json`
      : `${BASE_URL}/movie/${tmdbId}.json`;
  const task = fetchPayload(url)
    .then((payload) => {
      // Cache misses briefly too, so a Cloudflare 403/404 does not hammer the
      // upstream on every playback request for the same title.
      payloadCache.set(key, payload, payload ? undefined : 3 * 60 * 1000);
      return payload;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, task);
  return buildPlayback(await task);
}
