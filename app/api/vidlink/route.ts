import { verifyMediaToken, signMediaToken } from "@/lib/media/tokens";
import { applySegmentTemplate, isVidlinkCdn, rewriteMpd } from "@/lib/providers/vidlink-urls";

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

async function fetchUpstream(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Response> {
  const aborter = new AbortController();
  const timer = setTimeout(() => aborter.abort(), timeoutMs);
  const onAbort = () => aborter.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    return await fetch(url, {
      method: "GET",
      headers: { ...PLAYER_HEADERS, ...headers },
      signal: aborter.signal,
      cache: "no-store",
      redirect: "follow",
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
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
  const headers = originHeaders(verified.payload.x);
  if (!isAllowedUpstream(upstream)) return jsonError(403, "This host is not allowed");

  // Manifest request: rewrite every segment URL to a signed same-origin URL so
  // dash.js fetches all chunks through this route without needing CDN headers.
  if (/\.mpd(?:$|\?)/i.test(upstream)) {
    let response: Response;
    try {
      response = await fetchUpstream(upstream, headers, 15_000, request.signal);
    } catch {
      return jsonError(502, "The stream provider did not respond");
    }
    if (!response.ok) {
      return jsonError(502, `The stream provider returned ${response.status}`);
    }
    const manifest = (await response.text()).slice(0, MANIFEST_MAX_BYTES);
    const rewritten = rewriteMpd(manifest, upstream, (template) =>
      `/api/vidlink?token=${encodeURIComponent(
        signMediaToken(template, "vidlink", "stream", 4 * 60 * 60, [], headers),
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
  // then stream the CDN bytes back with the original range semantics.
  const url = new URL(request.url);
  const representation = url.searchParams.get("rep");
  const number = url.searchParams.get("n");
  if (!representation) return jsonError(400, "A representation is required");
  const resolved = applySegmentTemplate(upstream, representation, number);
  if (!resolved) return jsonError(400, "This segment link is not valid");
  if (!isAllowedUpstream(resolved)) return jsonError(403, "This host is not allowed");

  const range = request.headers.get("range");
  if (range) headers.range = range;

  let response: Response;
  try {
    response = await fetchUpstream(resolved, headers, 30_000, request.signal);
  } catch {
    return jsonError(504, "The stream segment timed out");
  }
  if (!response.ok && response.status !== 206) {
    await response.body?.cancel();
    return jsonError(502, `The stream segment returned ${response.status}`);
  }

  const responseHeaders: Record<string, string> = {
    ...CORS_HEADERS,
    "content-type": response.headers.get("content-type") ?? "application/octet-stream",
    "accept-ranges": "bytes",
    "cache-control": "private, max-age=3600",
  };
  for (const header of ["content-length", "content-range"]) {
    const value = response.headers.get(header);
    if (value) responseHeaders[header] = value;
  }

  return new Response(response.body, {
    status: response.status,
    headers: responseHeaders,
  });
}
