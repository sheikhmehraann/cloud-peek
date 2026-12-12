import "server-only";
import {
  hlsMediaPlaylistUrls,
  hlsSegmentUrls,
  isHlsMaster,
  parseHlsAudioLanguages,
  parseHlsMaxHeight,
  parseMpdAudioLanguages,
  parseMpdMaxHeight,
} from "@/lib/providers/vidlink-urls";

/**
 * Vidlink's edge serves a cold title slowly: the first manifest request can
 * take six seconds and the opening media segment fifteen, while later
 * segments arrive in a few hundred milliseconds. The viewer sees that cold
 * path as "buffering".
 *
 * This cache holds whole segments in memory, prefetches the next few while the
 * current one streams, and lets the resolver warm a title before the viewer
 * presses play. Segments are immutable for the lifetime of a playlist, so a
 * byte hit is always correct.
 *
 * Downloads are shared sessions, not per-request fetches: the prewarm and the
 * player ask for the same opening segment at the same time, and on a congested
 * edge two copies of a 1.5 MB segment halve the bandwidth that was already the
 * bottleneck.
 */

interface CachedBody {
  body: Buffer;
  contentType: string;
  expiresAt: number;
}

interface SegmentListener {
  push(chunk: Buffer): void;
  close(): void;
  error(error: unknown): void;
}

interface SegmentSession {
  contentType: string;
  contentLength: number | null;
  chunks: Buffer[];
  done: boolean;
  listeners: Set<SegmentListener>;
  ready: Promise<string>;
  resolveReady: (contentType: string) => void;
  rejectReady: (error: unknown) => void;
  completion: Promise<CachedBody | null>;
  resolveCompletion: (entry: CachedBody | null) => void;
}

const MAX_BYTES = 96 * 1024 * 1024;
const SEGMENT_TTL_MS = 10 * 60 * 1000;
const MANIFEST_TTL_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 90_000;
const PREFETCH_AHEAD = 6;
const HLS_PREFETCH_AHEAD = 3;
const MAX_PREFETCHES = 10;
const FETCH_ATTEMPTS = 3;

const bodies = new Map<string, CachedBody>();
const sessions = new Map<string, SegmentSession>();
let totalBytes = 0;
let activePrefetches = 0;

function evict(now = Date.now()): void {
  for (const [key, entry] of bodies) {
    if (entry.expiresAt <= now) {
      bodies.delete(key);
      totalBytes -= entry.body.length;
    }
  }
  while (totalBytes > MAX_BYTES) {
    const oldest = bodies.keys().next().value;
    if (oldest === undefined) break;
    const entry = bodies.get(oldest);
    bodies.delete(oldest);
    totalBytes -= entry?.body.length ?? 0;
  }
}

export function cachedBody(key: string): CachedBody | null {
  const entry = bodies.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    bodies.delete(key);
    totalBytes -= entry.body.length;
    return null;
  }
  // Refresh recency for the LRU eviction order.
  bodies.delete(key);
  bodies.set(key, entry);
  return entry;
}

export function storeBody(
  key: string,
  body: Buffer,
  contentType: string,
  ttlMs = SEGMENT_TTL_MS,
): void {
  const existing = bodies.get(key);
  if (existing) totalBytes -= existing.body.length;
  bodies.delete(key);
  const entry: CachedBody = { body, contentType, expiresAt: Date.now() + ttlMs };
  bodies.set(key, entry);
  totalBytes += body.length;
  evict();
}

/**
 * Pass an upstream body through to the client while copying it into the cache.
 * A cold segment starts playing on the first bytes instead of waiting for the
 * whole download, and is instant on a seek or rewatch.
 */
function bytesStream(body: Buffer): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(body));
      controller.close();
    },
  });
}

function sessionFor(
  key: string,
  headers: Record<string, string>,
  ttlMs: number,
): SegmentSession {
  const existing = sessions.get(key);
  if (existing) return existing;

  let resolveReady!: (contentType: string) => void;
  let rejectReady!: (error: unknown) => void;
  const ready = new Promise<string>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  // `prefetchBody` starts sessions nobody awaits; an unhandled rejection there
  // would take the process down on a provider hiccup.
  ready.catch(() => undefined);

  let resolveCompletion!: (entry: CachedBody | null) => void;
  const completion = new Promise<CachedBody | null>((resolve) => {
    resolveCompletion = resolve;
  });

  const session: SegmentSession = {
    contentType: "application/octet-stream",
    contentLength: null,
    chunks: [],
    done: false,
    listeners: new Set(),
    ready,
    resolveReady,
    rejectReady,
    completion,
    resolveCompletion,
  };
  sessions.set(key, session);
  void download(session, key, headers, ttlMs);
  return session;
}

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function upstream(
  key: string,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<Response> {
  let lastError: unknown = new Error("Segment request failed");
  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(key, {
        method: "GET",
        headers,
        signal,
        cache: "no-store",
        redirect: "follow",
      });
      if (response.status >= 500 && attempt < FETCH_ATTEMPTS) {
        await response.body?.cancel();
        await delay(250 * attempt);
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (signal.aborted || attempt === FETCH_ATTEMPTS) throw error;
      await delay(250 * attempt);
    }
  }
  throw lastError;
}

async function download(
  session: SegmentSession,
  key: string,
  headers: Record<string, string>,
  ttlMs: number,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await upstream(key, headers, controller.signal);
    if (!response.ok && response.status !== 206) {
      await response.body?.cancel();
      throw new Error(`Segment returned ${response.status}`);
    }
    if (!response.body) throw new Error("Segment was empty");

    session.contentType = response.headers.get("content-type") ?? "application/octet-stream";
    const length = Number(response.headers.get("content-length"));
    session.contentLength = Number.isFinite(length) && length > 0 ? length : null;
    session.resolveReady(session.contentType);

    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      session.chunks.push(chunk);
      // One broken consumer must not stop the download for the others.
      for (const listener of session.listeners) {
        try {
          listener.push(chunk);
        } catch {
          session.listeners.delete(listener);
        }
      }
    }

    const body = Buffer.concat(session.chunks);
    storeBody(key, body, session.contentType, ttlMs);
    session.done = true;
    for (const listener of session.listeners) {
      try {
        listener.close();
      } catch {
        // Consumer already gone.
      }
    }
    session.listeners.clear();
    session.resolveCompletion({
      body,
      contentType: session.contentType,
      expiresAt: Date.now() + ttlMs,
    });
  } catch (error) {
    session.rejectReady(error);
    for (const listener of session.listeners) {
      try {
        listener.error(error);
      } catch {
        // Consumer already gone.
      }
    }
    session.listeners.clear();
    session.resolveCompletion(null);
  } finally {
    clearTimeout(timer);
    sessions.delete(key);
  }
}

function subscribe(session: SegmentSession): ReadableStream<Uint8Array> {
  let listener: SegmentListener | null = null;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      listener = {
        push: (chunk) => controller.enqueue(new Uint8Array(chunk)),
        close: () => controller.close(),
        error: (error) => controller.error(error),
      };
      // A late joiner replays what already arrived so the segment stays whole.
      for (const chunk of session.chunks) {
        controller.enqueue(new Uint8Array(chunk));
      }
      if (session.done) {
        controller.close();
        return;
      }
      session.listeners.add(listener);
    },
    cancel() {
      if (listener) session.listeners.delete(listener);
    },
  });
}

/** Fetch once per key: concurrent readers share the same download. */
export function fetchBody(
  key: string,
  headers: Record<string, string>,
  ttlMs = SEGMENT_TTL_MS,
): Promise<CachedBody | null> {
  const hit = cachedBody(key);
  if (hit) return Promise.resolve(hit);
  return sessionFor(key, headers, ttlMs).completion;
}

/**
 * Open a segment for streaming. Reuses an in-flight download when one exists,
 * so the player and the prewarm never pull the same bytes twice.
 */
export async function openSegment(
  key: string,
  headers: Record<string, string>,
  ttlMs = SEGMENT_TTL_MS,
): Promise<{ stream: ReadableStream<Uint8Array>; contentType: string; contentLength: number | null } | null> {
  const hit = cachedBody(key);
  if (hit) return { stream: bytesStream(hit.body), contentType: hit.contentType, contentLength: hit.body.length };

  const session = sessionFor(key, headers, ttlMs);
  let contentType: string;
  try {
    contentType = await session.ready;
  } catch {
    return null;
  }
  return { stream: subscribe(session), contentType, contentLength: session.contentLength };
}

/** Fetch in the background, bounded so read-ahead cannot starve playback. */
export function prefetchBody(
  key: string,
  headers: Record<string, string>,
  ttlMs = SEGMENT_TTL_MS,
): void {
  if (bodies.has(key) || sessions.has(key)) return;
  if (activePrefetches >= MAX_PREFETCHES) return;
  activePrefetches += 1;
  const session = sessionFor(key, headers, ttlMs);
  void session.completion.finally(() => {
    activePrefetches -= 1;
  });
}

function absolute(template: string, base: string): string | null {
  try {
    return new URL(template, base).href;
  } catch {
    return null;
  }
}

function fill(template: string, representation: string, number: number): string {
  return template
    .replace(/\$RepresentationID\$/g, representation)
    .replace(/\$Number(?:%0(\d+)d)?\$/g, (_match, width: string | undefined) =>
      String(number).padStart(width ? Number(width) : 0, "0"),
    );
}

/**
 * Warm the manifest, the init segments and the first few chunks of every
 * adaptation set. Called when the watch page resolves a Vidlink source, so the
 * cold path finishes while the viewer is still reading the synopsis.
 *
 * HLS has no segment template: the media playlist is the source of truth, so
 * the first few `.ts` chunks are fetched from that list instead.
 */
export function prewarmVidlink(
  playlist: string,
  headers: Record<string, string>,
  inspection?: Promise<VidlinkManifestInfo | null>,
): void {
  void (async () => {
    try {
      const info = await (inspection ?? inspectVidlinkManifest(playlist, headers));
      if (!info) return;

      if (info.kind === "hls") {
        for (const segment of info.segments.slice(0, HLS_PREFETCH_AHEAD)) {
          prefetchBody(segment, headers);
        }
        return;
      }

      const manifest = await fetchBody(playlist, headers, MANIFEST_TTL_MS);
      if (!manifest) return;
      const xml = manifest.body.toString("utf8");
      const sets = xml.match(/<AdaptationSet\b[\s\S]*?<\/AdaptationSet>/g) ?? [];
      for (const set of sets) {
        if (!/contentType="(?:video|audio)"/.test(set)) continue;
        const representation = /<Representation\b[^>]*\bid="([^"]+)"/.exec(set)?.[1];
        const init = /initialization="([^"]+)"/.exec(set)?.[1];
        const media = /media="([^"]+)"/.exec(set)?.[1];
        if (!representation || !media) continue;
        const mediaUrl = absolute(media, playlist);
        const initUrl = init ? absolute(init, playlist) : null;
        if (initUrl) prefetchBody(fill(initUrl, representation, 1), headers);
        if (!mediaUrl) continue;
        for (let number = 1; number <= PREFETCH_AHEAD; number++) {
          prefetchBody(fill(mediaUrl, representation, number), headers);
        }
      }
    } catch {
      // A prewarm is an optimisation; the player still requests the same
      // segments on demand if this fetch fails.
    }
  })();
}

export interface VidlinkManifestInfo {
  kind: "dash" | "hls";
  audioLanguages: string[];
  /** Largest video rendition the manifest actually lists. */
  maxHeight: number | null;
  /** HLS master playlists point at a separate media playlist. */
  mediaPlaylistUrl: string | null;
  /** Absolute media segment URLs for HLS, in playback order. */
  segments: string[];
}

/**
 * Read the manifest once for language, quality and HLS segment data. The body
 * is cached by `fetchBody`, so the prewarm and the player reuse this fetch.
 */
export async function inspectVidlinkManifest(
  playlist: string,
  headers: Record<string, string>,
): Promise<VidlinkManifestInfo | null> {
  const manifest = await fetchBody(playlist, headers, MANIFEST_TTL_MS);
  if (!manifest) return null;
  const text = manifest.body.toString("utf8");

  if (/^#EXTM3U/m.test(text) || /\.m3u8(?:$|\?)/i.test(playlist)) {
    let mediaUrl = playlist;
    let mediaText = text;
    if (isHlsMaster(text)) {
      const child = hlsMediaPlaylistUrls(text, playlist)[0];
      if (child) {
        const childManifest = await fetchBody(child, headers, MANIFEST_TTL_MS);
        if (childManifest) {
          mediaUrl = child;
          mediaText = childManifest.body.toString("utf8");
        }
      }
    }
    return {
      kind: "hls",
      audioLanguages: parseHlsAudioLanguages(text),
      maxHeight: parseHlsMaxHeight(text) ?? parseHlsMaxHeight(mediaText),
      mediaPlaylistUrl: mediaUrl === playlist ? null : mediaUrl,
      segments: hlsSegmentUrls(mediaText, mediaUrl),
    };
  }

  if (/<MPD\b/.test(text)) {
    return {
      kind: "dash",
      audioLanguages: parseMpdAudioLanguages(text),
      maxHeight: parseMpdMaxHeight(text),
      mediaPlaylistUrl: null,
      segments: [],
    };
  }

  return null;
}

/** Number of bytes currently held, for diagnostics. */
export function cachedBytes(): number {
  return totalBytes;
}
