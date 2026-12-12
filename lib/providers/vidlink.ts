import "server-only";
import { TtlCache, cachedFetch } from "@/lib/cache";
import { signMediaToken } from "@/lib/media/tokens";
import { fetchJson } from "@/lib/http";
import { inspectVidlinkManifest, prewarmVidlink } from "@/lib/providers/vidlink-cache";
import { isVidlinkCdn } from "@/lib/providers/vidlink-urls";

const ENC_ENDPOINT = "https://enc-dec.app/api/enc-vidlink";
const API_BASE = "https://vidlink.pro";
const PLAYER_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  referer: "https://vidlink.pro/",
  origin: "https://vidlink.pro",
};

/** Vidlink's free edge keeps a title for a few minutes per id. */
const playbackCache = new TtlCache<string, VidlinkPlayback>(10 * 60 * 1000, 400);
const encodedIdCache = new TtlCache<string, string>(30 * 60 * 1000, 800);
/**
 * Coalesce concurrent lookups per title. A failed lookup must not be cached
 * with the successful ones: the edge returns `null` while it re-encodes a
 * recently requested title, and caching that for ten minutes used to hide the
 * only fast source for the rest of a viewing session.
 */
const inflight = new Map<string, Promise<VidlinkPlayback | null>>();

export interface VidlinkPlayback {
  /** Signed same-origin MPD/M3U8 URL, ready to hand to the player. */
  url: string;
  /** Resolution the CDN ladder actually serves. */
  quality: string;
  /** Adaptive container; HLS and DASH both come from the same edge. */
  type: "dash" | "hls";
  /** Audio languages the manifest advertises, as ISO tags (`hin`, `eng`). */
  audioLanguages: string[];
  /** Upstream caption tracks, when present. */
  captions: Array<{ label: string; url: string; language: string; format: "srt" | "vtt" }>;
}

interface VidlinkApiResponse {
  sourceId?: string;
  stream?: {
    type?: string;
    deliveryType?: string;
    playlist?: string | null;
    playlistHeaders?: Record<string, string> | null;
    playbackMetadata?: {
      resolutions?: string[] | null;
    } | null;
    captions?: Array<{
      label?: string;
      url?: string;
      language?: string;
      type?: string;
    }> | null;
  } | null;
}

async function encryptedId(tmdbId: string): Promise<string | null> {
  return cachedFetch(encodedIdCache, tmdbId, async () => {
    const data = await fetchJson<{ status?: number; result?: string }>(
      `${ENC_ENDPOINT}?text=${encodeURIComponent(tmdbId)}`,
      { headers: { ...PLAYER_HEADERS }, cache: "no-store" },
      10_000,
    );
    const result = data.result?.trim();
    if (!result || result.length > 400) throw new Error("Vidlink encoder returned no id");
    return result;
  });
}

/** The CDN encodes the rendition in the path (`/low/480p/<id>/` or `_0_0_480_h265_`). */
function qualityFromPlaylist(playlist: string): string {
  try {
    const path = new URL(playlist).pathname;
    const match =
      /\/(\d{3,4})p\//.exec(path) ??
      /[-_](\d{3,4})p?[-_]/i.exec(path) ??
      /[-_](\d{3,4})_/.exec(path);
    return match ? `${match[1]}p` : "Auto";
  } catch {
    return "Auto";
  }
}

function advertisedHeight(resolutions: string[] | null | undefined): number | null {
  const heights = (resolutions ?? [])
    .map((value) => Number(String(value).replace(/[^\d]/g, "")))
    .filter((value) => Number.isFinite(value) && value > 0);
  return heights.length ? Math.max(...heights) : null;
}

async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchPlayback(
  tmdbId: string,
  type: "movie" | "series",
  season?: number,
  episode?: number,
): Promise<VidlinkPlayback | null> {
  const id = await encryptedId(tmdbId);
  if (!id) return null;
  const path =
    type === "series"
      ? `/api/b/tv/${encodeURIComponent(id)}/${season ?? 1}/${episode ?? 1}`
      : `/api/b/movie/${encodeURIComponent(id)}`;

  const data = await fetchJson<VidlinkApiResponse>(
    `${API_BASE}${path}?multiLang=0`,
    {
      headers: {
        ...PLAYER_HEADERS,
        // Only this environment returns a real adaptive manifest. The other
        // values advertise a fake mp4 ladder whose hosts do not resolve.
        "x-playback-environment": "dash-hevc",
      },
      cache: "no-store",
    },
    20_000,
  );

  const stream = data.stream;
  if (!stream) return null;

  const playlist = stream.playlist?.trim();
  const cookie = stream.playlistHeaders?.Cookie ?? stream.playlistHeaders?.cookie ?? "";
  if (!playlist || !cookie) return null;

  try {
    const url = new URL(playlist);
    if (url.protocol !== "https:" || !isVidlinkCdn(url.hostname)) return null;
  } catch {
    return null;
  }

  const hls = /\.m3u8(?:$|\?)/i.test(playlist) || /hls/i.test(stream.deliveryType ?? stream.type ?? "");
  const sourceType: "dash" | "hls" = hls ? "hls" : "dash";

  // The manifest is needed by the player anyway. Reading it here gives the
  // source a real resolution and its audio languages, and prewarms the first
  // chunks while the viewer is still on the details panel. A cold edge can
  // take eight seconds to answer, and the watch page must not wait that long:
  // the wait stays short, the path still carries the rendition, and the player
  // reads the authoritative track list from the manifest it loads anyway.
  const originHeaders = { ...PLAYER_HEADERS, ...(stream.playlistHeaders ?? {}) };
  const inspection = inspectVidlinkManifest(playlist, originHeaders);
  prewarmVidlink(playlist, originHeaders, inspection);
  const info = await within(inspection, 3_500);

  const height = info?.maxHeight ?? advertisedHeight(stream.playbackMetadata?.resolutions);
  const quality = height ? `${height}p` : qualityFromPlaylist(playlist);

  const captions = (stream.captions ?? [])
    .map((caption) => ({
      label: caption.label?.trim() || caption.language?.toUpperCase() || "Subtitle",
      url: caption.url?.trim() ?? "",
      language: caption.language?.trim() || "en",
      format: caption.type === "vtt" ? ("vtt" as const) : ("srt" as const),
    }))
    .filter((caption) => /^https?:\/\//i.test(caption.url));

  return {
    // The CDN signs both the manifest and every segment with the Edge-Cache
    // cookie, so the proxy has to replay it; it travels inside the signed token
    // rather than the query string so it cannot be swapped for another host's.
    url: `/api/vidlink?token=${encodeURIComponent(
      signMediaToken(playlist, "vidlink", "stream", 4 * 60 * 60, [], { cookie }),
    )}`,
    quality,
    type: sourceType,
    audioLanguages: info?.audioLanguages ?? [],
    captions,
  };
}

/**
 * Resolve a playable Vidlink stream for a TMDB id. Returns a signed same-origin
 * URL that proxies the adaptive manifest and its segments.
 */
export async function resolveVidlinkPlayback(params: {
  tmdbId: string | number | null | undefined;
  type: "movie" | "series";
  season?: number;
  episode?: number;
}): Promise<VidlinkPlayback | null> {
  const tmdb = params.tmdbId === null || params.tmdbId === undefined ? "" : String(params.tmdbId);
  if (!/^\d{1,9}$/.test(tmdb)) return null;
  const key = [tmdb, params.type, params.season ?? 0, params.episode ?? 0].join(":");

  const cached = playbackCache.get(key);
  if (cached) return cached;
  const running = inflight.get(key);
  if (running) return running;

  const task = fetchPlayback(tmdb, params.type, params.season, params.episode)
    .then((playback) => {
      if (playback) playbackCache.set(key, playback);
      return playback;
    })
    .catch(() => null)
    .finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task;
}
