import { Readable } from "node:stream";
import { verifyMediaToken } from "@/lib/media/tokens";
import {
  decodeTorrentTarget,
  openTorrentFile,
  prefetchTorrentRange,
  readTorrentFile,
} from "@/lib/torrent/engine";
import { remuxToFragmentedMp4, resolveFfmpeg } from "@/lib/torrent/remux";
import { parseByteRange } from "@/lib/torrent/range";
import { AppError, errorMessage } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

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

const STREAM_CHUNK_BYTES = 8 * 1024 * 1024;
const PREFETCH_BYTES = 8 * 1024 * 1024;
/**
 * A browser that receives response headers and then no bytes sits on a black
 * frame indefinitely. Wait for the first real chunk here so a dead swarm turns
 * into a 504 the player can fail over from in seconds.
 */
const FIRST_BYTE_DEADLINE_MS = 9_000;
/** Remuxing needs ffmpeg to probe the input before it writes the init segment. */
const REMUX_START_DEADLINE_MS = 12_000;

function contentTypeFor(name: string): string {
  if (/\.webm$/i.test(name)) return "video/webm";
  return "video/mp4";
}

/**
 * Resolve the stream only after it has produced a byte, then hand the same
 * stream to the response with that byte pushed back. Returns null when the
 * deadline passes first.
 */
async function firstChunkWithin(stream: Readable, deadlineMs: number): Promise<Readable | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stream.removeListener("data", onData);
      stream.removeListener("end", onEnd);
      stream.removeListener("error", onError);
      if (!ready) {
        stream.destroy();
        resolve(null);
        return;
      }
      stream.pause();
      resolve(stream);
    };
    const onData = (chunk: Buffer) => {
      stream.pause();
      stream.unshift(chunk);
      finish(true);
    };
    const onEnd = () => finish(false);
    const onError = () => finish(false);
    const timer = setTimeout(() => finish(false), deadlineMs);
    timer.unref?.();
    stream.once("data", onData);
    stream.once("end", onEnd);
    stream.once("error", onError);
  });
}

function nodeStreamToWeb(
  stream: Readable,
  signal: AbortSignal,
  onDone?: () => void,
): ReadableStream<Uint8Array> {
  const web = Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>;
  if (onDone) {
    stream.once("end", onDone);
  }
  signal.addEventListener(
    "abort",
    () => {
      stream.destroy();
    },
    { once: true },
  );
  return web;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  const verified = verifyMediaToken(token, "stream");
  if (!verified.ok) return jsonError(403, "Invalid or expired torrent token");
  if (verified.payload.p !== "torrent") return jsonError(403, "Wrong token scope");

  try {
    const target = decodeTorrentTarget(verified.payload.u);
    const opened = await openTorrentFile(target);
    const range = parseByteRange(request.headers.get("range"), opened.size);
    if (range === "invalid") {
      return new Response(null, {
        status: 416,
        headers: { ...CORS_HEADERS, "content-range": `bytes */${opened.size}` },
      });
    }

    const nativeContainer = /\.(?:mp4|m4v|webm)$/i.test(opened.name);
    if (!nativeContainer) {
      const ffmpeg = await resolveFfmpeg();
      if (!ffmpeg) {
        return jsonError(
          501,
          "This source needs ffmpeg to remux into a browser container. Install ffmpeg or pick an MP4 source.",
        );
      }
      const input = readTorrentFile(opened.file, 0, opened.size - 1);
      const { stream, process: child } = remuxToFragmentedMp4(input, ffmpeg);
      const abort = () => {
        child.kill("SIGKILL");
        input.destroy();
      };
      request.signal.addEventListener("abort", abort, { once: true });
      child.on("error", (error) => {
        console.warn(`[torrent] remux failed: ${errorMessage(error)}`);
        input.destroy();
      });
      child.on("close", () => input.destroy());
      const started = await firstChunkWithin(stream, REMUX_START_DEADLINE_MS);
      if (!started) {
        request.signal.removeEventListener("abort", abort);
        abort();
        return jsonError(
          504,
          "The swarm did not deliver enough data for ffmpeg to start this release",
        );
      }
      return new Response(nodeStreamToWeb(started, request.signal), {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "content-type": "video/mp4",
          // The remux is a live fragmented MP4, not the original byte layout,
          // so byte ranges cannot map onto it. Telling the browser that keeps
          // it from spawning competing remuxes when the viewer seeks.
          "accept-ranges": "none",
          "cache-control": "private, max-age=3600",
          "x-accel-buffering": "no",
        },
      });
    }

    const start = range ? range.start : 0;
    const requestedEnd = range ? range.end : opened.size - 1;
    // Cap each response so a stalled response can never pin the whole file and
    // so there is always a clear point to read ahead from. The browser simply
    // requests the next range when this one completes.
    const end = Math.min(requestedEnd, start + STREAM_CHUNK_BYTES - 1);
    const stream = readTorrentFile(opened.file, start, end);
    const started = await firstChunkWithin(stream, FIRST_BYTE_DEADLINE_MS);
    if (!started) {
      return jsonError(
        504,
        "No peer shared this byte range in time — the swarm looks dead",
      );
    }
    const length = end - start + 1;

    // Only read ahead once this response has fully reached the browser. Doing
    // it earlier splits the swarm's bandwidth with the chunk the viewer is
    // waiting for and makes first play slower, not faster.
    const readAhead = () => {
      if (end >= requestedEnd) return;
      prefetchTorrentRange(
        opened.file,
        opened.infoHash,
        end + 1,
        Math.min(PREFETCH_BYTES, requestedEnd - end),
      );
    };

    return new Response(nodeStreamToWeb(started, request.signal, readAhead), {
      status: range ? 206 : 200,
      headers: {
        ...CORS_HEADERS,
        "content-type": contentTypeFor(opened.name),
        "content-length": String(length),
        "accept-ranges": "bytes",
        ...(range
          ? { "content-range": `bytes ${start}-${end}/${opened.size}` }
          : {}),
        "cache-control": "private, max-age=3600",
        "x-accel-buffering": "no",
      },
    });
  } catch (error) {
    if (error instanceof AppError) return jsonError(error.status, error.message);
    return jsonError(502, "The torrent stream could not be served");
  }
}
