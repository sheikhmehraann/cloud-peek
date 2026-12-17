import "server-only";
import { TtlCache } from "@/lib/cache";
import { stableId } from "@/lib/media/id";
import { signMediaToken } from "@/lib/media/tokens";
import { PARALLEL_RANGE_FEATURE } from "@/lib/media/range-plan";
import type { StreamSource, SubtitleSource } from "@/lib/providers/types";
import {
  detectMovieBoxLanguages,
  queryTitle,
  rankMovieBoxCandidates,
} from "@/lib/providers/moviebox-match";
import {
  parseMovieBoxAudioVariants,
  type MovieBoxAudioVariant,
} from "@/lib/providers/moviebox-dubs";
import { movieBoxPlayQuery } from "@/lib/providers/moviebox-play";
import { normalizeLanguageTag } from "@/lib/playback/preferences";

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
const detailCache = new TtlCache<string, MovieBoxDetail>(20 * 60 * 1000, 250);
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

interface MovieBoxDetail {
  seasons: MovieBoxSeason[];
  dubs: unknown[];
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

async function detailInfo(detailPath: string): Promise<MovieBoxDetail> {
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
    subject?: { dubs?: unknown };
    dubs?: unknown;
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
  const rawDubs = response.data?.subject?.dubs ?? response.data?.dubs;
  const detail: MovieBoxDetail = {
    seasons,
    dubs: Array.isArray(rawDubs) ? rawDubs : [],
  };
  detailCache.set(detailPath, detail);
  return detail;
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
  const url = `${domain}/wefeed-h5api-bff/subject/play?${movieBoxPlayQuery({
    subjectId: params.subjectId,
    detailPath: params.detailPath,
    season: params.se,
    episode: params.ep,
  })}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await ensureToken(attempt > 0);
    const response = await fetch(url, {
      headers: {
        "user-agent": BROWSER_UA,
        accept: "application/json",
        "x-client-info": API_HEADERS["x-client-info"],
        "x-request-lang": "en",
        "x-source": "",
        origin: domain,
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
  // The API sometimes returns a comma-separated ladder ("480,720,1080");
  // the release is best described by its highest resolution.
  const tokens = String(raw ?? "")
    .split(/[,/|\s]+/)
    .map((part) => Number(part.trim()))
    .filter((part) => Number.isFinite(part) && part > 0);
  const value = String(raw ?? "").trim().toLowerCase();
  if (tokens.length > 0) {
    const numeric = Math.max(...tokens);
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

function neutralTitle(title: string): string {
  const cleaned = title
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || title;
}

function buildSources(
  subject: MovieBoxSubject,
  streams: MovieBoxStream[],
  referer: string,
  audio: {
    subjectId: string;
    label?: string;
    language?: string | null;
  },
): StreamSource[] {
  const headers = { referer, "user-agent": BROWSER_UA };
  const sources: StreamSource[] = [];
  const seenUrls = new Set<string>();
  const languages =
    audio.language ?? detectMovieBoxLanguages(subject.title, subject.corner);
  const title = audio.language ? neutralTitle(subject.title) : subject.title;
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
      type === "mp4" ? [PARALLEL_RANGE_FEATURE] : [],
    );
    const format = (stream.format || type).toUpperCase();
    const audioLabel = audio.label && audio.label !== "Original audio" ? audio.label : null;
    sources.push({
      id: stableId(["moviebox", audio.subjectId, stream.id ?? upstream]),
      url: `/api/stream?token=${encodeURIComponent(token)}`,
      quality,
      label: [`MovieBox`, quality, audioLabel, format].filter(Boolean).join(" · "),
      type,
      kind: "http",
      note: [`MovieBox`, audioLabel, codec, size].filter(Boolean).join(" · "),
      ...(languages ? { languages } : {}),
      streamTitle: title,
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

  // Ranked candidates can be separate uploads of the same title with different
  // qualities (e.g. a single 1080p file vs a 480/720/1080 ladder). Query the
  // plausible matches together, within the shared deadline, and merge every
  // distinct stream instead of stopping at the first upload.
  const variants = await Promise.all(
    candidates.map(async (subject) => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return null;
      const resolver = resolveSubjectVariant(subject, params, season, episode);
      const timer = new Promise<null>((resolve) => {
        const handle = setTimeout(() => resolve(null), remaining);
        handle.unref?.();
      });
      try {
        return await Promise.race([resolver, timer]);
      } catch {
        return null;
      }
    }),
  );
  const resolved = variants
    .flat()
    .filter((entry): entry is ResolvedVariant => entry !== null);
  if (resolved.length === 0) return null;

  const sources: StreamSource[] = [];
  const seenSourceIds = new Set<string>();
  for (const variant of resolved) {
    for (const source of buildSources(variant.subject, variant.streams, variant.referer, {
      subjectId: variant.audioSubjectId,
      label: variant.audioLabel,
      language: variant.audioLanguage,
    })) {
      if (seenSourceIds.has(source.id)) continue;
      seenSourceIds.add(source.id);
      sources.push(source);
    }
  }
  if (sources.length === 0) return null;

  const primary = resolved[0];
  let subtitles: SubtitleSource[] = [];
  for (const variant of resolved) {
    subtitles = await fetchCaptions({
      subjectId: variant.audioSubjectId,
      detailPath: variant.audioDetailPath,
      stream: variant.streams[0],
    });
    if (subtitles.length > 0) break;
    if (Date.now() >= deadline) break;
  }

  return {
    sources,
    subtitles,
    subjectId: primary.subject.subjectId,
    title: primary.subject.title,
    languages: detectMovieBoxLanguages(primary.subject.title, primary.subject.corner),
  };
}

interface ResolvedVariant {
  subject: MovieBoxSubject;
  streams: MovieBoxStream[];
  referer: string;
  /** MovieBox subject the stream was fetched from (differs per audio dub). */
  audioSubjectId: string;
  audioDetailPath: string;
  audioLabel?: string;
  audioLanguage?: string | null;
}

async function resolveSubjectVariant(
  subject: MovieBoxSubject,
  params: { type: "movie" | "series" },
  season: number,
  episode: number,
): Promise<ResolvedVariant[]> {
  let detail: MovieBoxDetail = { seasons: [], dubs: [] };
  try {
    detail = await detailInfo(subject.detailPath);
  } catch {
    detail = { seasons: [], dubs: [] };
  }

  let se = 0;
  let ep = 0;
  if (params.type === "series") {
    if (detail.seasons.length > 0) {
      const match = detail.seasons.find(
        (entry) => entry.se === season && (entry.maxEp === 0 || entry.maxEp >= episode),
      );
      if (!match) return [];
      se = season;
      ep = episode;
    } else {
      se = season;
      ep = episode;
    }
  }

  // The H5 product exposes each audio dub as its own subject; the "main"
  // subject does not stream every language on its own. Expand the detail's
  // dubs so the viewer gets every audio track and resolution that exists.
  const hintedHindi = /\bhindi\b/i.test(`${subject.title} ${subject.corner ?? ""}`);
  const audioVariants = parseMovieBoxAudioVariants(detail.dubs, {
    subjectId: subject.subjectId,
    detailPath: subject.detailPath,
    language: hintedHindi ? "hi" : null,
  });

  const playOne = async (audio: MovieBoxAudioVariant): Promise<ResolvedVariant | null> => {
    let played = await playSubject({
      subjectId: audio.subjectId,
      detailPath: audio.detailPath,
      se,
      ep,
      kind: params.type,
    });
    if (!played && params.type === "series" && se !== 0) {
      // Series listings sometimes shift the episode counter by one season;
      // retry the requested episode on the other listed season before giving up.
      const alternate = detail.seasons.find((entry) => entry.se !== se);
      if (alternate) {
        played = await playSubject({
          subjectId: audio.subjectId,
          detailPath: audio.detailPath,
          se: alternate.se,
          ep,
          kind: params.type,
        });
      }
    }
    if (!played || played.streams.length === 0) return null;
    return {
      subject,
      streams: played.streams,
      referer: played.referer,
      audioSubjectId: audio.subjectId,
      audioDetailPath: audio.detailPath,
      audioLabel: audio.label,
      audioLanguage: audio.language,
    };
  };

  const results = await Promise.all(
    audioVariants.map((audio) => playOne(audio).catch(() => null)),
  );
  return results.filter((entry): entry is ResolvedVariant => entry !== null);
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
