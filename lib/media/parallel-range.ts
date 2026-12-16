import "server-only";
import http from "node:http";
import https from "node:https";
import { assertPublicHttpUrl, UnsafeUrlError } from "@/lib/net/ssrf";
import {
  parseContentRange,
  planRangeChunks,
  type ByteChunk,
  type ContentRange,
} from "@/lib/media/range-plan";

/**
 * Slow CDNs (notably MovieBox's bcdnxw edge) cap each TCP connection to
 * roughly 70–90 KB/s while 1080p needs ~150 KB/s. The browser opens only one
 * connection for a progressive MP4, so playback runs dry and stutters.
 *
 * The first chunk keeps streaming over the live upstream response. A small
 * pool of extra Range connections fetches the following chunks in parallel
 * and they are re-assembled in order, multiplying available bandwidth without
 * changing the bytes the browser sees.
 *
 * Connections are pinned to IPs that passed the proxy's SSRF validation. That
 * both avoids DNS answers that black-hole (some bcdnxw nodes simply hang) and
 * lets several connections share the one healthy edge.
 */

// 20 connections (live + 19 workers) measured ~1.1–1.4 MB/s on bcdnxw, enough
// for 4K; beyond ~24 the edge starts queueing and throughput falls again.
const EXTRA_CONNECTIONS = 19;
// Half-megabyte chunks would take >6 s to arrive over one capped connection;
// 256 KiB halves the startup wait before the first burst of assembled chunks.
const CHUNK_BYTES = 256 * 1024;
const CHUNKS_AHEAD = EXTRA_CONNECTIONS + 2;
const CHUNK_ATTEMPTS = 6;
const CHUNK_TIMEOUT_MS = 20_000;
const ADDRESS_PROBE_TIMEOUT_MS = 3_500;
const MAX_PROBED_ADDRESSES = 8;
const TRANSIENT_UPSTREAM = new Set([408, 425, 429, 500, 502, 503, 504]);
const MAX_CHUNK_OVERSHOOT = 256 * 1024;

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
}

function rawGet(
  url: URL,
  address: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  onResponse: (response: RawResponse, body: http.IncomingMessage) => Promise<Uint8Array> | Uint8Array,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("Request aborted"));
      return;
    }
    const isHttps = url.protocol === "https:";
    const transport = isHttps ? https : http;
    let settled = false;
    let responseBody: http.IncomingMessage | null = null;
    const finish = (error: unknown, value?: Uint8Array) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else resolve(value ?? new Uint8Array(0));
    };
    const request = transport.request(
      {
        host: address,
        servername: isHttps ? url.hostname : undefined,
        port: url.port ? Number(url.port) : isHttps ? 443 : 80,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers: {
          ...headers,
          host: url.host,
          "accept-encoding": "identity",
        },
        timeout: CHUNK_TIMEOUT_MS,
      },
      (response) => {
        responseBody = response;
        Promise.resolve(
          onResponse(
            { status: response.statusCode ?? 0, headers: response.headers },
            response,
          ),
        ).then(
          (body) => finish(null, body),
          (error) => {
            response.destroy();
            finish(error);
          },
        );
      },
    );
    function onAbort() {
      request.destroy(new Error("Request aborted"));
      responseBody?.destroy();
      finish(new Error("Request aborted"));
    }
    signal.addEventListener("abort", onAbort, { once: true });
    request.on("timeout", () => {
      request.destroy(new Error("Range request timed out"));
    });
    request.on("error", (error) => {
      responseBody?.destroy();
      finish(error);
    });
    request.end();
  });
}

function readExact(
  response: http.IncomingMessage,
  expected: number,
  status: number,
  contentRangeHeader: string | string[] | undefined,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const rangeHeader = Array.isArray(contentRangeHeader)
      ? contentRangeHeader[0]
      : contentRangeHeader;
    const range = parseContentRange(rangeHeader ?? null);
    if (TRANSIENT_UPSTREAM.has(status)) {
      response.resume();
      reject(new Error(`Range upstream returned ${status}`));
      return;
    }
    if (status !== 206) {
      response.resume();
      reject(new Error(`Range upstream returned ${status}`));
      return;
    }
    if (!range) {
      response.resume();
      reject(new Error("Range upstream did not return a content-range"));
      return;
    }
    const contentLength = Number(response.headers["content-length"]);
    if (
      Number.isFinite(contentLength) &&
      contentLength > expected + MAX_CHUNK_OVERSHOOT
    ) {
      response.resume();
      reject(new Error("Range upstream answered too many bytes"));
      return;
    }
    const chunks: Buffer[] = [];
    let total = 0;
    let finished = false;
    const done = (error: unknown, value?: Uint8Array) => {
      if (finished) return;
      finished = true;
      response.removeListener("data", onData);
      response.removeListener("end", onEnd);
      response.removeListener("error", onError);
      if (error) {
        response.destroy();
        reject(error);
      } else {
        resolve(value ?? new Uint8Array(0));
      }
    };
    const onData = (data: Buffer) => {
      total += data.byteLength;
      if (total > expected) {
        done(new Error("Range upstream answered too many bytes"));
        return;
      }
      chunks.push(data);
    };
    const onEnd = () => {
      if (total !== expected) {
        done(new Error("Range upstream ended early"));
        return;
      }
      const out = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
      }
      done(null, out);
    };
    const onError = (error: Error) => done(error);
    response.on("data", onData);
    response.on("end", onEnd);
    response.on("error", onError);
  });
}

async function fetchChunk(
  url: URL,
  chunk: ByteChunk,
  headers: Record<string, string>,
  allowlist: string[],
  addressesPromise: Promise<string[]>,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const expected = chunk.end - chunk.start + 1;
  const addresses = await addressesPromise;
  let lastError: unknown = new Error("Range chunk failed");
  for (let attempt = 0; attempt < CHUNK_ATTEMPTS; attempt++) {
    if (signal.aborted) throw new Error("Request aborted");
    const address = addresses[attempt % addresses.length];
    try {
      const body = await rawGet(
        url,
        address,
        { ...headers, range: `bytes=${chunk.start}-${chunk.end}` },
        signal,
        (response, stream) =>
          readExact(stream, expected, response.status, response.headers["content-range"]),
      );
      return body;
    } catch (error) {
      if (error instanceof UnsafeUrlError) throw error;
      lastError = error;
      if (signal.aborted) throw error;
    }
    if (attempt < CHUNK_ATTEMPTS - 1) await delay(200 * (attempt + 1), signal);
  }
  throw lastError;
}

/**
 * Some DNS answers for the CDN point at nodes that accept a connection but
 * never send bytes. Probing every address with a one-byte Range request (in
 * parallel, while the live first chunk is still streaming to the browser)
 * lets the worker pool start on healthy nodes and skip the black holes.
 */
async function probeAddress(
  url: URL,
  address: string,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<number | null> {
  const probeSignal = AbortSignal.any([signal, AbortSignal.timeout(ADDRESS_PROBE_TIMEOUT_MS)]);
  const started = Date.now();
  try {
    await rawGet(url, address, { ...headers, range: "bytes=0-0" }, probeSignal, (response, stream) =>
      readExact(stream, 1, response.status, response.headers["content-range"]),
    );
    return Date.now() - started;
  } catch {
    return null;
  }
}

async function rankHealthyAddresses(
  url: URL,
  addresses: string[],
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<string[]> {
  const candidates = addresses.slice(0, MAX_PROBED_ADDRESSES);
  if (candidates.length <= 1) return candidates;
  const probes = await Promise.all(
    candidates.map(async (address) => ({
      address,
      ms: await probeAddress(url, address, headers, signal),
    })),
  );
  const healthy = probes
    .filter((probe): probe is { address: string; ms: number } => probe.ms !== null)
    .sort((a, b) => a.ms - b.ms)
    .map((probe) => probe.address);
  return healthy.length > 0 ? healthy : candidates;
}

export interface ParallelRangeOptions {
  firstBody: ReadableStream<Uint8Array>;
  /** Final upstream URL (after redirects). */
  url: string;
  /** Upstream headers to replay (referer, user-agent, cookie, …). */
  headers: Record<string, string>;
  allowlist: string[];
  contentRange: ContentRange;
  signal: AbortSignal;
}

export function createParallelRangeStream(options: ParallelRangeOptions): ReadableStream<Uint8Array> {
  const { firstBody, url, headers, allowlist, contentRange, signal } = options;
  const chunks = planRangeChunks(contentRange.start, contentRange.end, CHUNK_BYTES, CHUNK_BYTES);
  const internalAbort = new AbortController();
  const combinedSignal = AbortSignal.any([signal, internalAbort.signal]);
  const firstReader = firstBody.getReader();
  const ready = new Map<number, Uint8Array>();
  const parsedUrl = new URL(url);
  // Validate once before spawning workers; addresses are reused as pinned IPs.
  // The probe runs alongside the live first chunk, so it adds no startup wait.
  const addressesPromise = assertPublicHttpUrl(parsedUrl, allowlist).then((validated) =>
    rankHealthyAddresses(parsedUrl, validated.addresses, headers, combinedSignal),
  );

  let nextToFetch = 1;
  let nextToEmit = 1;
  let firstDone = false;
  let closed = false;
  let firstBytes = 0;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const waiters: Array<() => void> = [];
      const wake = () => {
        while (waiters.length > 0) waiters.shift()?.();
      };
      const waitForWindow = () =>
        new Promise<void>((resolve) => {
          waiters.push(resolve);
        });

      const stop = (error?: unknown) => {
        if (closed) return;
        closed = true;
        internalAbort.abort();
        wake();
        void firstReader.cancel().catch(() => undefined);
        try {
          if (error !== undefined) controller.error(error);
          else controller.close();
        } catch {
          // The consumer may already have cancelled the stream.
        }
      };

      const emitReady = () => {
        if (closed) return;
        while (firstDone && ready.has(nextToEmit)) {
          const chunk = ready.get(nextToEmit);
          ready.delete(nextToEmit);
          nextToEmit += 1;
          if (chunk) {
            try {
              controller.enqueue(chunk);
            } catch {
              stop();
              return;
            }
          }
        }
        wake();
        if (firstDone && nextToEmit >= chunks.length) stop();
      };

      const runWorker = async () => {
        try {
          // Resolve/validate the address list once; a failure stops the stream.
          await addressesPromise;
        } catch (error) {
          stop(error);
          return;
        }
        while (!closed) {
          while (!closed && nextToFetch - nextToEmit >= CHUNKS_AHEAD) {
            await waitForWindow();
          }
          if (closed) return;
          const index = nextToFetch;
          nextToFetch += 1;
          if (index >= chunks.length) return;
          try {
            const data = await fetchChunk(
              parsedUrl,
              chunks[index],
              headers,
              allowlist,
              addressesPromise,
              combinedSignal,
            );
            if (closed) return;
            ready.set(index, data);
            emitReady();
          } catch (error) {
            stop(error);
            return;
          }
        }
      };

      const pumpFirstChunk = async () => {
        const firstChunk = chunks[0];
        const target = firstChunk.end - firstChunk.start + 1;
        try {
          while (firstBytes < target) {
            const { done, value } = await firstReader.read();
            if (closed) return;
            if (done) throw new Error("Upstream range ended before the first chunk completed");
            const remaining = target - firstBytes;
            const slice = value.byteLength <= remaining ? value : value.subarray(0, remaining);
            firstBytes += slice.byteLength;
            try {
              controller.enqueue(slice);
            } catch {
              stop();
              return;
            }
          }
          firstDone = true;
          void firstReader.cancel().catch(() => undefined);
          emitReady();
        } catch (error) {
          stop(error);
        }
      };

      for (let index = 0; index < EXTRA_CONNECTIONS; index++) {
        void runWorker();
      }
      void pumpFirstChunk();
    },
    cancel() {
      closed = true;
      internalAbort.abort();
      void firstReader.cancel().catch(() => undefined);
    },
  });
}
