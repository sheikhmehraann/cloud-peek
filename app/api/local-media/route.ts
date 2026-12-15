import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { verifyMediaToken } from "@/lib/media/tokens";
import { isLocalMediaPath } from "@/lib/providers/local";
import { parseByteRange } from "@/lib/torrent/range";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CONTENT_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
};

function contentTypeFor(filePath: string): string {
  return CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

async function serve(request: Request, headOnly: boolean): Promise<Response> {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const verified = verifyMediaToken(token, "stream");
  if (!verified.ok) return jsonError(403, "Invalid or expired local media token");
  if (verified.payload.p !== "local-files") return jsonError(403, "Wrong token scope");

  const filePath = verified.payload.u;
  if (!isLocalMediaPath(filePath)) return jsonError(403, "That path is outside the local media folders");

  let info;
  try {
    info = await stat(filePath);
  } catch {
    return jsonError(404, "File not found");
  }
  if (!info.isFile()) return jsonError(404, "File not found");

  const size = info.size;
  const range = parseByteRange(request.headers.get("range"), size);
  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: { "content-range": `bytes */${size}`, "accept-ranges": "bytes" },
    });
  }

  const start = range ? range.start : 0;
  const end = range ? range.end : size - 1;
  const headers: Record<string, string> = {
    "content-type": contentTypeFor(filePath),
    "content-length": String(end - start + 1),
    "accept-ranges": "bytes",
    // The file sits on this PC and is read locally; a short private cache keeps
    // seeks instant without ever pinning a stale file after it is replaced.
    "cache-control": "private, max-age=60",
    ...(range ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
  };

  if (headOnly) return new Response(null, { status: range ? 206 : 200, headers });

  const stream = createReadStream(filePath, { start, end });
  const abort = () => stream.destroy();
  request.signal.addEventListener("abort", abort, { once: true });
  stream.once("close", () => request.signal.removeEventListener("abort", abort));

  return new Response(Readable.toWeb(stream) as ReadableStream, {
    status: range ? 206 : 200,
    headers,
  });
}

export async function GET(request: Request) {
  return serve(request, false);
}

export async function HEAD(request: Request) {
  return serve(request, true);
}
