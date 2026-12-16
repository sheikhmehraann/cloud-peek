import "server-only";
import { TtlCache } from "@/lib/cache";
import { stableId } from "@/lib/media/id";
import { signMediaToken } from "@/lib/media/tokens";
import type { StreamSource, SubtitleSource } from "@/lib/providers/types";
import {
  detectMovieBoxLanguages,
  queryTitle,
  rankMovieBoxCandidates,
} from "@/lib/providers/moviebox-match";

/**
 * MovieBox (aoneroom) stream resolver.
 *
 * The public H5 BFF answers search/detail without credentials, then hands out
 * a short-lived guest token from its home bootstrap. Playback URLs are direct
 * MP4 files on a CDN that only answers when the player page is sent as the
 * Referer; the stream proxy replays that header from the signed media token.
 */

const API_BASE = "https://h5-api.aoneroom.com/wefeed-h5api-bff";
const SITE_ORIGIN = "https://moviebox.ph";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const API_HEADERS: Record<string, string> = {
  "user-agent": BROWSER_UA,
  referer: `${SITE_ORIGIN}/`,
  origin: SITE_ORIGIN,
  "x-client-info": JSON.stringify({ timezone: "Asia/Kolkata" }),
  "x-request-lang": "en",
  accept: "application/json",
  "content-type": "application/json",
};

const STREAM_TTL_SECONDS = 4 * 60 * 60;
const MAX_CANDIDATES = 4;
const MAX_RESOLVE_MS = 18_000;

const searchCache = new TtlCache<string, MovieBoxSubject[]>(20 * 60 * 1000, 250);
const detailCache = new TtlCache<string, MovieBoxSeason[]>(20 * 60 * 1000, 250);
const playbackCache = new TtlCache<string, MovieBoxPlayback>(8 * 60 * 1000, 250);
const inflight = new Map<string, Promise<MovieBoxPlayback | null>>();

export interface MovieBoxPlayback {
  sources: StreamSource[];
  subtitles: SubtitleSource[];
  subjectId: string;
  title: string;
  languages?: string;
}

interface ApiEnvelope<T> {
  code?: number;
  message?: string;
  data?: T;
}

interface MovieBoxSubject {
  subjectId: string;
  subjectType?: number;
  title: string;
  releaseDate?: string;
  detailPath: string;
  corner?: string;
  hasResource?: boolean;
  isPornographic?: boolean;
  dubs?: unknown;
}

interface MovieBoxSeason {
  se: number;
  maxEp: number;
}

interface MovieBoxStream {
  format?: string;
  id?: string;
  url?: string;
  resolutions?: string | number;
  size?: string | number;
  codecName?: string;
  vipLocked?: boolean;
}

interface MovieBoxPlayData {
  hasResource?: boolean;
  streams?: MovieBoxStream[];
  hls?: MovieBoxStream[];
  dash?: MovieBoxStream[];
}

interface MovieBoxCaption {
  id?: string;
  lan?: string;
  lanName?: string;
  url?: string;
}

interface TokenSession {
  token: string;
  expiresAt: number;
}

let session: TokenSession | null = null;
let sessionTask: Promise<string> | null = null;
let playerDomain: { domain: string; expiresAt: number } | null = null;

function jwtExpiry(token: string): number {
  try {
    const part = token.split(".")[1];
    if (!part) return 0;
    const parsed = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as { exp?: number };
    return typeof parsed.exp === "number" ? parsed.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function captureToken(response: Response): void {
  const raw = response.headers.get("x-user");
  if (!raw) return;
  try {
    const token = String((JSON.parse(raw) as { token?: unknown }).token ?? "");
    if (!token) return;
    const expiry = jwtExpiry(token);
    if (expiry > Date.now() + 60_000) {
      session = { token, expiresAt: expiry };
    }
  } catch {
    // Ignore a malformed x-user header; the next call refreshes.
  }
}

async function ensureToken(force = false): Promise<string> {
  if (!force && session && session.expiresAt > Date.now() + 60_000) return session.token;
  if (!sessionTask) {
    sessionTask = (async () => {
      const response = await fetch(`${API_BASE}/home?host=moviebox.ph`, {
        headers: API_HEADERS,
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`MovieBox bootstrap failed (${response.status})`);
      captureToken(response);
      let token = session?.token ?? "";
      if (!token) {
        const cookie = response.headers
          .getSetCookie?.()
          .find((entry) => entry.toLowerCase().startsWith("token="));
        token = cookie?.slice(6).split(";")[0] ?? "";
        if (token) {
          session = { token, expiresAt: jwtExpiry(token) || Date.now() + 30 * 60_000 };
        }
      }
      await response.body?.cancel().catch(() => undefined);
      if (!token) throw new Error("MovieBox bootstrap returned no token");
      return token;
    })().finally(() => {
      sessionTask = null;
    });
  }
  return sessionTask;
}

async function apiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<ApiEnvelope<T>> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await ensureToken(attempt > 0);
    const response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? "GET",
      headers: { ...API_HEADERS, authorization: `Bearer ${token}` },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(options.timeoutMs ?? 12_000),
    });
    captureToken(response);
    const text = await response.text();
    if (!response.ok) {
      if ((response.status === 401 || response.status === 441) && attempt === 0) continue;
      throw new Error(`MovieBox API returned ${response.status}`);
    }
    let json: ApiEnvelope<T>;
    try {
      json = JSON.parse(text) as ApiEnvelope<T>;
    } catch {
      throw new Error("MovieBox API returned invalid JSON");
    }
    if ((json.code === 401 || json.code === 441) && attempt === 0) continue;
    if (json.code !== undefined && json.code !== 0 && json.code !== 200) {
      throw new Error(json.message || `MovieBox API error ${json.code}`);
    }
    return json;
  }
  throw new Error("MovieBox request failed");
}

// ---------- Matching ----------

function rankCandidates(
  subjects: MovieBoxSubject[],
  params: { title: string; year?: number | null; type: "movie" | "series" },
): MovieBoxSubject[] {
  return rankMovieBoxCandidates(subjects, params, MAX_CANDIDATES);
}

async function searchSubjects(keyword: string): Promise<MovieBoxSubject[]> {
  const key = keyword.trim().toLowerCase();
  if (!key) return [];
  const cached = searchCache.get(key);
  if (cached) return cached;
  const response = await apiRequest<{ items?: unknown[] }>("/subject/search", {
    method: "POST",
    body: { keyword, page: 1, perPage: 20 },
    timeoutMs: 10_000,
  });
  const rawItems = Array.isArray(response.data?.items) ? response.data.items : [];
  const subjects: MovieBoxSubject[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue;
    const record = raw as Record<string, unknown>;
    const nested = record.subject && typeof record.subject === "object" ? record.subject : record;
    const subject = nested as unknown as MovieBoxSubject;
    if (subject.subjectId && subject.detailPath && subject.title) subjects.push(subject);
  }
  searchCache.set(key, subjects);
  return subjects;
}

async function candidateSubjects(params: {
  title: string;
  year?: number | null;
  type: "movie" | "series";
}): Promise<MovieBoxSubject[]> {
  const clean = params.title.replace(/\s+/g, " ").trim();
  const queries = [clean];
  const shortened = clean.split(/\s*[:\-–]\s*/)[0]?.trim();
  if (shortened && shortened.length >= 4 && shortened.toLowerCase() !== clean.toLowerCase()) {
    queries.push(shortened);
  }
  for (const query of queries) {
    try {
      const subjects = await searchSubjects(query);
      const ranked = rankCandidates(subjects, params);
      if (ranked.length > 0) return ranked;
    } catch {
      // Try the next query; the caller still has all other stream sources.
    }
  }
  return [];
}

async function detailSeasons(detailPath: string): Promise<MovieBoxSeason[]> {
  const cached = detailCache.get(detailPath);
  if (cached) return cached;
  const response = await apiRequest<{
    resource?: {
      seasons?: Array<{
        se?: number;
        maxEp?: number;
        resolutions?: Array<{ epNum?: number }>;
      }>;
    };
  }>(`/detail?detailPath=${encodeURIComponent(detailPath)}`, { timeoutMs: 10_000 });
  const rawSeasons = response.data?.resource?.seasons;
  const seasons: MovieBoxSeason[] = [];
  if (Array.isArray(rawSeasons)) {
    for (const entry of rawSeasons) {
      const se = Number(entry?.se ?? NaN);
      if (!Number.isFinite(se)) continue;
      const fromResolutions = (entry.resolutions ?? [])
        .map((resolution) => Number(resolution?.epNum ?? 0))
        .filter((value) => Number.isFinite(value));
      const maxEp = Math.max(Number(entry.maxEp ?? 0) || 0, ...fromResolutions);
      seasons.push({ se, maxEp });
    }
  }
  detailCache.set(detailPath, seasons);
  return seasons;
}

async function getPlayerDomain(): Promise<string> {
  if (playerDomain && playerDomain.expiresAt > Date.now()) return playerDomain.domain;
  try {
    const response = await apiRequest<unknown>("/media-player/get-domain", { timeoutMs: 8_000 });
    const domain =
      typeof response.data === "string" && /^https?:\/\//i.test(response.data)
        ? response.data.replace(/\/+$/, "")
        : "";
    if (domain) {
      playerDomain = { domain, expiresAt: Date.now() + 30 * 60 * 1000 };
      return domain;
    }
  } catch {
    // Fall back to the stable player host below.
  }
  return "https://netfilm.world";
}

async function playSubject(params: {
  subjectId: string;
  detailPath: string;
  se: number;
  ep: number;
  kind: "movie" | "series";
}): Promise<{ streams: MovieBoxStream[]; referer: string } | null> {
  const domain = await getPlayerDomain();
  const typePath = params.kind === "series" ? "/tv/detail" : "/movie/detail";
  const referer = `${domain}/spa/videoPlayPage/movies/${params.detailPath}?id=${params.subjectId}&type=${typePath}&detailSe=${params.se}&detailEp=${params.ep}&lang=en`;
  const url = `${domain}/wefeed-h5api-bff/subject/play?subjectId=${encodeURIComponent(params.subjectId)}&se=${params.se}&ep=${params.ep}&detailPath=${encodeURIComponent(params.detailPath)}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await ensureToken(attempt > 0);
    const response = await fetch(url, {
      headers: {
        "user-agent": BROWSER_UA,
        accept: "application/json",
        "x-client-info": API_HEADERS["x-client-info"],
        "x-source": "",
        referer,
        authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(12_000),
    });
    const text = await response.text();
    let json: ApiEnvelope<MovieBoxPlayData> | null = null;
    try {
      json = JSON.parse(text) as ApiEnvelope<MovieBoxPlayData>;
    } catch {
      json = null;
    }
    if ((!response.ok || json?.code === 401 || json?.code === 441) && attempt === 0) continue;
    if (!response.ok || !json || (json.code !== undefined && json.code !== 0)) return null;
    const data = json.data ?? {};
    if (data.hasResource === false) return null;
    const streams = [
      ...(Array.isArray(data.streams) ? data.streams : []),
      ...(Array.isArray(data.hls) ? data.hls : []),
      ...(Array.isArray(data.dash) ? data.dash : []),
    ].filter(
      (stream): stream is MovieBoxStream =>
        !!stream &&
        typeof stream.url === "string" &&
        /^https?:\/\//i.test(stream.url) &&
        stream.vipLocked !== true,
    );
    if (streams.length === 0) return null;
    return { streams, referer };
  }
  return null;
}

function formatSize(raw: string | number | undefined): string | null {
  const bytes = Number(raw);
  if (!Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

function qualityLabel(raw: string | number | undefined): string {
  const value = String(raw ?? "").trim().toLowerCase();
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) {
    if (numeric >= 2000) return "2160p";
    if (numeric >= 1400) return "1440p";
    return `${Math.round(numeric)}p`;
  }
  if (!value) return "Auto";
  return value.endsWith("p") || value === "4k" ? value.toUpperCase() : `${value.toUpperCase()}`;
}

function streamType(format: string | undefined, url: string): StreamSource["type"] {
  const hint = `${format ?? ""} ${url}`.toLowerCase();
  if (/\.m3u8|\bhls\b/.test(hint)) return "hls";
  if (/\.mpd|\bdash\b/.test(hint)) return "dash";
  if (/\.webm/.test(hint)) return "webm";
  return "mp4";
}

async function fetchCaptions(params: {
  subjectId: string;
  detailPath: string;
  stream: MovieBoxStream;
}): Promise<SubtitleSource[]> {
  if (!params.stream.id) return [];
  try {
    const query = new URLSearchParams({
      format: params.stream.format || "MP4",
      id: params.stream.id,
      subjectId: params.subjectId,
      detailPath: params.detailPath,
    });
    const response = await apiRequest<{ captions?: MovieBoxCaption[] }>(
      `/subject/caption?${query.toString()}`,
      { timeoutMs: 8_000 },
    );
    const captions = Array.isArray(response.data?.captions) ? response.data.captions : [];
    const subtitles: SubtitleSource[] = [];
    const seen = new Set<string>();
    for (const caption of captions) {
      const url = caption?.url?.trim();
      if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      const language = caption.lan?.trim() || "en";
      const label = caption.lanName?.trim() || language.toUpperCase();
      subtitles.push({
        id: stableId(["moviebox-subtitle", params.subjectId, caption.id ?? url]),
        url,
        label,
        language,
        format: /\.vtt(?:$|\?)/i.test(url) ? "vtt" : "srt",
        default: false,
      });
    }
    return subtitles.slice(0, 24);
  } catch {
    return [];
  }
}

function buildSources(
  subject: MovieBoxSubject,
  streams: MovieBoxStream[],
  referer: string,
  languages: string | undefined,
): StreamSource[] {
  const headers = { referer, "user-agent": BROWSER_UA };
  const sources: StreamSource[] = [];
  const seenUrls = new Set<string>();
  for (const stream of streams) {
    const upstream = stream.url?.trim();
    if (!upstream || seenUrls.has(upstream)) continue;
    seenUrls.add(upstream);
    const quality = qualityLabel(stream.resolutions);
    const type = streamType(stream.format, upstream);
    const size = formatSize(stream.size);
    const codec = stream.codecName ? stream.codecName.toUpperCase() : null;
    const token = signMediaToken(
      upstream,
      "moviebox",
      "stream",
      STREAM_TTL_SECONDS,
      [],
      headers,
    );
    sources.push({
      id: stableId(["moviebox", subject.subjectId, stream.id ?? upstream]),
      url: `/api/stream?token=${encodeURIComponent(token)}`,
      quality,
      label: `MovieBox · ${quality} · ${(stream.format || type).toUpperCase()}`,
      type,
      kind: "http",
      note: [`MovieBox${languages ? ` · ${languages}` : ""}`, codec, size]
        .filter(Boolean)
        .join(" · "),
      ...(languages ? { languages } : {}),
      streamTitle: subject.title,
    });
  }
  return sources;
}

async function resolvePlayback(params: {
  title: string;
  year?: number | null;
  type: "movie" | "series";
  season?: number;
  episode?: number;
}): Promise<MovieBoxPlayback | null> {
  const deadline = Date.now() + MAX_RESOLVE_MS;
  const season = params.season && params.season > 0 ? params.season : 1;
  const episode = params.episode && params.episode > 0 ? params.episode : 1;
  const candidates = await candidateSubjects(params);
  if (candidates.length === 0) return null;

  for (const subject of candidates) {
    if (Date.now() >= deadline) break;
    try {
      let se = 0;
      let ep = 0;
      if (params.type === "series") {
        let seasons: MovieBoxSeason[] = [];
        try {
          seasons = await detailSeasons(subject.detailPath);
        } catch {
          seasons = [];
        }
        if (seasons.length > 0) {
          const match = seasons.find(
            (entry) => entry.se === season && (entry.maxEp === 0 || entry.maxEp >= episode),
          );
          if (!match) continue;
          se = season;
          ep = episode;
        } else {
          se = season;
          ep = episode;
        }
      }

      const played = await playSubject({
        subjectId: subject.subjectId,
        detailPath: subject.detailPath,
        se,
        ep,
        kind: params.type,
      });
      if (!played) {
        // Series listings sometimes shift the episode counter by one season;
        // retry the requested episode on the first listed season before giving up.
        if (params.type === "series" && se !== 0 && Date.now() < deadline) {
          let alternate: MovieBoxSeason | undefined;
          try {
            alternate = (await detailSeasons(subject.detailPath)).find((entry) => entry.se !== se);
          } catch {
            alternate = undefined;
          }
          if (alternate) {
            const retried = await playSubject({
              subjectId: subject.subjectId,
              detailPath: subject.detailPath,
              se: alternate.se,
              ep,
              kind: params.type,
            });
            if (retried) {
              const languages = detectMovieBoxLanguages(subject.title, subject.corner);
              const sources = buildSources(subject, retried.streams, retried.referer, languages);
              if (sources.length > 0) {
                const subtitles = await fetchCaptions({
                  subjectId: subject.subjectId,
                  detailPath: subject.detailPath,
                  stream: retried.streams[0],
                });
                return { sources, subtitles, subjectId: subject.subjectId, title: subject.title, languages };
              }
            }
          }
        }
        continue;
      }

      const languages = detectMovieBoxLanguages(subject.title, subject.corner);
      const sources = buildSources(subject, played.streams, played.referer, languages);
      if (sources.length === 0) continue;
      const subtitles = await fetchCaptions({
        subjectId: subject.subjectId,
        detailPath: subject.detailPath,
        stream: played.streams[0],
      });
      return { sources, subtitles, subjectId: subject.subjectId, title: subject.title, languages };
    } catch {
      // Try the next search candidate.
    }
  }
  return null;
}

/**
 * Resolve playable MP4 streams for a title from MovieBox. Returns direct,
 * signed same-origin proxy URLs plus subtitle tracks, or null when MovieBox
 * has no matching release.
 */
export async function resolveMovieBoxPlayback(params: {
  title: string | null | undefined;
  year?: number | null;
  type: "movie" | "series";
  season?: number;
  episode?: number;
}): Promise<MovieBoxPlayback | null> {
  const title = params.title?.trim();
  if (!title || title.length < 2) return null;
  const season = params.season && params.season > 0 ? params.season : 0;
  const episode = params.episode && params.episode > 0 ? params.episode : 0;
  const key = [
    queryTitle(title),
    params.year ?? 0,
    params.type,
    season,
    episode,
  ].join("|");

  const cached = playbackCache.get(key);
  if (cached) return cached;
  const running = inflight.get(key);
  if (running) return running;

  const task = resolvePlayback({
    title,
    year: params.year,
    type: params.type,
    season: params.season,
    episode: params.episode,
  })
    .then((playback) => {
      if (playback) playbackCache.set(key, playback);
      return playback;
    })
    .catch(() => null)
    .finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task;
}
