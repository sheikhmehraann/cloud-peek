import "server-only";
import { signMediaToken, verifyMediaToken, proxiedUrl } from "@/lib/media/tokens";
import { safeFetch, UnsafeUrlError } from "@/lib/net/ssrf";
import { readBytesLimited, readTextLimited } from "@/lib/net/read";
import { isHlsPlaylist, rewriteHlsPlaylist } from "@/lib/media/hls";
import { applySegmentTemplate, isDashManifest, rewriteMpd } from "@/lib/media/dash";
import { createParallelRangeStream } from "@/lib/media/parallel-range";
import {
  PARALLEL_RANGE_FEATURE,
  parseContentRange,
  planRangeChunks,
} from "@/lib/media/range-plan";
import { decodeSubtitleBytes, toWebVtt } from "@/lib/media/subtitles";

const PLAYLIST_MAX_BYTES = 8 * 1024 * 1024;
const SUBTITLE_MAX_BYTES = 10 * 1024 * 1024;

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-expose-headers": "Content-Length, Content-Range, Accept-Ranges",
};

function forbidden(reason: string): Response {
  return new Response(JSON.stringify({ error: reason }), {
    status: 403,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function badRequest(reason: string): Response {
  return new Response(JSON.stringify({ error: reason }), {
    status: 400,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function upstreamError(status: number): Response {
  return new Response(JSON.stringify({ error: "Upstream media request failed" }), {
    status: status >= 400 && status < 500 ? status : 502,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function isAllowedRange(value: string | null): value is string {
  return !!value && /^bytes=\d*-\d*$/.test(value);
}

// Internet Archive and other upstreams occasionally answer 429/5xx or drop a
// connection. A couple of short retries turn a transient blip into a normal
// playback start without masking persistent failures.
const TRANSIENT_UPSTREAM = new Set([408, 425, 429, 500, 502, 503, 504]);
const UPSTREAM_ATTEMPTS = 3;

async function fetchUpstream(
  url: string,
  init: RequestInit,
  allowlist: string[],
  maxRedirects: number,
): Promise<Response> {
  let lastError: unknown = new Error("Upstream request failed");
  for (let attempt = 0; attempt < UPSTREAM_ATTEMPTS; attempt++) {
    try {
      const result = await safeFetch(url, init, { allowlist, maxRedirects });
      if (!TRANSIENT_UPSTREAM.has(result.response.status)) return result.response;
      await result.response.body?.cancel();
      lastError = new Error(`Upstream returned ${result.response.status}`);
    } catch (error) {
      lastError = error;
      if (init.signal?.aborted) throw error;
    }
    if (attempt < UPSTREAM_ATTEMPTS - 1) {
      await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
    }
  }
  throw lastError;
}

function mediaHeaders(upstream: Response): Headers {
  const headers = new Headers(CORS_HEADERS);
  const copy = [
    "content-type",
    "content-range",
    "accept-ranges",
    "last-modified",
    "etag",
  ];
  for (const name of copy) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  const contentEncoding = upstream.headers.get("content-encoding");
  const contentLength = upstream.headers.get("content-length");
  if (contentLength && !contentEncoding) headers.set("content-length", contentLength);
  if (!headers.has("accept-ranges")) headers.set("accept-ranges", "bytes");
  headers.set("cache-control", "private, max-age=3600");
  return headers;
}

export async function handleStreamProxy(request: Request, token: string): Promise<Response> {
  const verified = verifyMediaToken(token, "stream");
  if (!verified.ok) return forbidden(verified.reason);
  const tokenPayload = verified.payload;
  const allowedHosts = tokenPayload.h ?? [];

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405 });
  }

  const params = new URL(request.url).searchParams;
  let upstreamUrl = tokenPayload.u;
  if (params.has("rep")) {
    const resolved = applySegmentTemplate(
      upstreamUrl,
      params.get("rep") ?? "",
      params.get("n"),
    );
    if (!resolved) return badRequest("Invalid DASH segment request");
    upstreamUrl = resolved;
  }

  // Signed upstream headers (Referer/Cookie) replay what a browser player
  // would send; CDNs such as MovieBox reject requests without them.
  const upstreamHeaders: Record<string, string> = {
    "user-agent": "CloudPeek/0.1 media proxy",
    accept: "*/*",
    ...(tokenPayload.x ?? {}),
  };
  const range = request.headers.get("range");
  if (isAllowedRange(range)) upstreamHeaders.range = range;

  const signMediaUrl = (url: string): string => {
    if (!tokenPayload.x) {
      return proxiedUrl(url, tokenPayload.p, "stream", allowedHosts);
    }
    const token = signMediaToken(
      url,
      tokenPayload.p,
      "stream",
      4 * 60 * 60,
      allowedHosts,
      tokenPayload.x,
    );
    return `/api/stream?token=${encodeURIComponent(token)}`;
  };

  let upstream: Response;
  try {
    upstream = await fetchUpstream(
      upstreamUrl,
      {
        method: request.method,
        headers: upstreamHeaders,
        signal: request.signal,
      },
      allowedHosts,
      4,
    );
  } catch (error) {
    if (error instanceof UnsafeUrlError) return forbidden(error.message);
    if (request.signal.aborted) return new Response(null, { status: 499 });
    return upstreamError(502);
  }

  if (upstream.status >= 400) {
    await upstream.body?.cancel();
    return upstreamError(upstream.status);
  }

  const contentType = upstream.headers.get("content-type");
  const finalUrl = upstream.url || upstreamUrl;

  if (isDashManifest(contentType, finalUrl)) {
    try {
      const mpd = await readTextLimited(upstream, PLAYLIST_MAX_BYTES);
      const rewritten = rewriteMpd(mpd, finalUrl, signMediaUrl);
      if (!rewritten) return upstreamError(502);
      return new Response(rewritten, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "content-type": "application/dash+xml; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    } catch {
      await upstream.body?.cancel().catch(() => undefined);
      return upstreamError(502);
    }
  }

  if (isHlsPlaylist(contentType, finalUrl)) {
    try {
      const playlist = await readTextLimited(upstream, PLAYLIST_MAX_BYTES);
      const rewritten = rewriteHlsPlaylist(playlist, finalUrl, {
        proxyUrl: signMediaUrl,
      });
      return new Response(rewritten, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "content-type": "application/vnd.apple.mpegurl; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    } catch {
      await upstream.body?.cancel();
      return upstreamError(502);
    }
  }

  // Slow progressive-MP4 CDNs choke a single TCP connection, which makes the
  // player run dry and stutter. When the provider opted in, keep this live
  // connection as the first slice and assemble the following slices from
  // parallel Range requests, in order, behind one normal HTTP response.
  const parallel =
    tokenPayload.f?.includes(PARALLEL_RANGE_FEATURE) &&
    request.method === "GET" &&
    upstream.status === 206 &&
    upstream.body;
  if (parallel) {
    const contentRange = parseContentRange(upstream.headers.get("content-range"));
    const chunks = contentRange
      ? planRangeChunks(contentRange.start, contentRange.end)
      : [];
    if (contentRange && chunks.length > 4 && upstream.body) {
      const stream = createParallelRangeStream({
        firstBody: upstream.body,
        url: finalUrl,
        headers: {
          "user-agent": upstreamHeaders["user-agent"],
          accept: upstreamHeaders.accept,
          ...(tokenPayload.x ?? {}),
        },
        allowlist: allowedHosts,
        contentRange,
        signal: request.signal,
      });
      const headers = mediaHeaders(upstream);
      headers.set("content-length", String(contentRange.end - contentRange.start + 1));
      return new Response(stream, { status: 206, headers });
    }
  }

  return new Response(request.method === "HEAD" ? null : upstream.body, {
    status: upstream.status,
    headers: mediaHeaders(upstream),
  });
}

export async function handleSubtitleProxy(request: Request, token: string): Promise<Response> {
  const verified = verifyMediaToken(token, "subtitle");
  if (!verified.ok) return forbidden(verified.reason);
  const tokenPayload = verified.payload;
  const allowedHosts = tokenPayload.h ?? [];

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405 });
  }

  let upstream: Response;
  try {
    upstream = await fetchUpstream(
      tokenPayload.u,
      {
        method: "GET",
        headers: {
          "user-agent": "CloudPeek/0.1 subtitle proxy",
          accept: "*/*",
          ...(tokenPayload.x ?? {}),
        },
        signal: request.signal,
      },
      allowedHosts,
      3,
    );
  } catch (error) {
    if (error instanceof UnsafeUrlError) return forbidden(error.message);
    return upstreamError(502);
  }

  if (!upstream.ok) {
    await upstream.body?.cancel();
    return upstreamError(upstream.status);
  }

  try {
    const bytes = await readBytesLimited(upstream, SUBTITLE_MAX_BYTES);
    if (request.method === "HEAD") {
      return new Response(null, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "content-type": "text/vtt; charset=utf-8",
          "cache-control": "private, max-age=3600",
        },
      });
    }
    const text = decodeSubtitleBytes(bytes);
    const vtt = toWebVtt(text);
    return new Response(vtt, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "content-type": "text/vtt; charset=utf-8",
        "content-disposition": "inline",
        "cache-control": "private, max-age=3600",
      },
    });
  } catch {
    return upstreamError(502);
  }
}
