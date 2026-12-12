import { verifyMediaToken, signMediaToken } from "@/lib/media/tokens";
import { applySegmentTemplate, isVidlinkCdn, rewriteMpd } from "@/lib/providers/vidlink-urls";
import { fetchBody, prefetchBody, cachedBody, openSegment } from "@/lib/providers/vidlink-cache";
import { parseByteRange } from "@/lib/torrent/range";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MANIFEST_MAX_BYTES = 512 * 1024;
const PLAYER_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  referer: "https://vidlink.pro/",
};
const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-expose-headers":
    "Content-Length, Content-Range, Accept-Ranges, Content-Type",
};

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...CORS_HEADERS, "content-type": "application/json", "cache-control": "no-store" },
  });
}

function isAllowedUpstream(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && isVidlinkCdn(url.hostname);
  } catch {
    return false;
  }
}

function originHeaders(payload: Record<string, string> | undefined): Record<string, string> {
  return payload ? { ...payload } : {};
}

export async function GET(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get("token");
  if (!token) return jsonError(400, "A token is required");

  const verified = verifyMediaToken(token, "stream");
  if (!verified.ok) return jsonError(401, "This stream link is invalid or has expired");
  const upstream = verified.payload.u;
  // The token carries only the Edge-Cache cookie; the CDN also wants the
  // player's UA and referer, so they are merged in for the actual fetch.
  const origin = originHeaders(verified.payload.x);
  const headers = { ...PLAYER_HEADERS, ...origin };
  if (!isAllowedUpstream(upstream)) return jsonError(403, "This host is not allowed");

  // Manifest request: rewrite every segment URL to a signed same-origin URL so
  // dash.js fetches all chunks through this route without needing CDN headers.
  if (/\.mpd(?:$|\?)/i.test(upstream)) {
    let manifest: string;
    try {
      // Cached briefly: the edge takes several seconds on a cold title and the
      // same manifest is requested once per player attach.
      const cached = await fetchBody(upstream, headers, 60_000);
      if (!cached) return jsonError(502, "The stream provider did not respond");
      manifest = cached.body.toString("utf8").slice(0, MANIFEST_MAX_BYTES);
    } catch {
      return jsonError(502, "The stream provider did not respond");
    }
    const rewritten = rewriteMpd(manifest, upstream, (template) =>
      `/api/vidlink?token=${encodeURIComponent(
        signMediaToken(template, "vidlink", "stream", 4 * 60 * 60, [], origin),
      )}`,
    );
    if (!rewritten) return jsonError(502, "This stream has an unsupported manifest");
    return new Response(rewritten, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "content-type": "application/dash+xml; charset=utf-8",
        "cache-control": "private, max-age=600",
      },
    });
  }

  // Segment/init request: substitute the representation and sequence number,
  // then serve the cached bytes (or download once). Segments are immutable, so
  // the cache is also what makes a seek or a rewatch instant.
  const url = new URL(request.url);
  const representation = url.searchParams.get("rep");
  const number = url.searchParams.get("n");
  if (!representation) return jsonError(400, "A representation is required");
  const resolved = applySegmentTemplate(upstream, representation, number);
  if (!resolved) return jsonError(400, "This segment link is not valid");
  if (!isAllowedUpstream(resolved)) return jsonError(403, "This host is not allowed");

  const entry = cachedBody(resolved);
  if (entry) {
    const range = parseByteRange(request.headers.get("range"), entry.body.length);
    if (range === "invalid") {
      return new Response(null, {
        status: 416,
        headers: { ...CORS_HEADERS, "content-range": `bytes */${entry.body.length}` },
      });
    }
    const body = range ? entry.body.subarray(range.start, range.end + 1) : entry.body;
    const responseHeaders: Record<string, string> = {
      ...CORS_HEADERS,
      "content-type": entry.contentType,
      "content-length": String(body.length),
      "accept-ranges": "bytes",
      "cache-control": "private, max-age=3600",
    };
    if (range) {
      responseHeaders["content-range"] =
        `bytes ${range.start}-${range.end}/${entry.body.length}`;
    }
    return new Response(new Uint8Array(body), {
      status: range ? 206 : 200,
      headers: responseHeaders,
    });
  }

  // Read ahead before waiting on this chunk. The edge's per-request latency
  // dominates a cold title; overlapping the next requests removes it from the
  // critical path.
  const sequence = Number(number);
  if (Number.isInteger(sequence) && sequence > 0) {
    for (let ahead = 1; ahead <= 3; ahead++) {
      const next = applySegmentTemplate(upstream, representation, String(sequence + ahead));
      if (next && isAllowedUpstream(next)) prefetchBody(next, headers);
    }
  }

  // Cold segment: open a shared download and stream it straight through. The
  // player and the prewarm ask for the same opening bytes, so they join one
  // session instead of competing for the same narrow pipe.
  const opened = await openSegment(resolved, headers);
  if (!opened) return jsonError(504, "The stream segment timed out");

  return new Response(opened.stream, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "content-type": opened.contentType,
      "cache-control": "private, max-age=3600",
    },
  });
}
