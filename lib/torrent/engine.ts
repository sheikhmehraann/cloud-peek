import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import torrentStream, { type TorrentEngine, type TorrentFile } from "torrent-stream";
import { AppError } from "@/lib/errors";

const MAX_ENGINES = 3;
const IDLE_TTL_MS = 15 * 60 * 1000;
const METADATA_TIMEOUT_MS = 45_000;

export interface TorrentTarget {
  infoHash: string;
  fileIdx: number;
  trackers: string[];
  name: string;
}

export interface OpenTorrentFile {
  engine: TorrentEngine;
  file: TorrentFile;
  size: number;
  name: string;
  infoHash: string;
}

interface EngineEntry {
  engine: TorrentEngine;
  ready: Promise<TorrentEngine>;
  lastUsed: number;
  magnet: string;
}

interface TorrentGlobal {
  engines?: Map<string, EngineEntry>;
  janitor?: NodeJS.Timeout;
  prefetching?: Set<string>;
}

const globalForTorrent = globalThis as unknown as { __cloudPeekTorrent?: TorrentGlobal };
const torrentGlobal: TorrentGlobal = (globalForTorrent.__cloudPeekTorrent ??= {});

function projectRoot(): string {
  const cwd = process.cwd();
  const standaloneSuffix = `${path.sep}.next${path.sep}standalone`;
  if (cwd.endsWith(standaloneSuffix)) return path.resolve(cwd, "..", "..");
  return cwd;
}

function downloadPath(): string {
  const configured = process.env.TORRENT_PATH?.trim();
  const dir = configured || path.join(projectRoot(), ".data", "torrents");
  mkdirSync(dir, { recursive: true });
  return dir;
}

const DEFAULT_TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://exodus.desync.com:6969/announce",
  "udp://tracker.openbittorrent.com:6969/announce",
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://opentracker.i2p.rocks:6969/announce",
  "udp://tracker.dler.org:6969/announce",
  "udp://tracker.theoks.net:6969/announce",
  "https://tracker.tamersunion.org:443/announce",
];

function magnetFor(target: TorrentTarget): string {
  const params = [`xt=urn:btih:${target.infoHash.toLowerCase()}`];
  if (target.name) params.push(`dn=${encodeURIComponent(target.name.slice(0, 120))}`);
  const trackers = [...new Set([...target.trackers, ...DEFAULT_TRACKERS])].slice(0, 20);
  for (const tracker of trackers) {
    params.push(`tr=${encodeURIComponent(tracker)}`);
  }
  return `magnet:?${params.join("&")}`;
}

export function decodeTorrentTarget(value: string): TorrentTarget {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw new AppError("Invalid torrent target", 400, "invalid_torrent");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new AppError("Invalid torrent target", 400, "invalid_torrent");
  }
  const record = parsed as Record<string, unknown>;
  const infoHash = typeof record.h === "string" ? record.h.toLowerCase() : "";
  if (!/^[a-f0-9]{40}$/.test(infoHash)) {
    throw new AppError("Invalid torrent hash", 400, "invalid_torrent");
  }
  const fileIdx =
    typeof record.i === "number" && Number.isInteger(record.i) && record.i >= 0
      ? record.i
      : 0;
  const trackers = Array.isArray(record.t)
    ? record.t
        .filter((entry): entry is string => typeof entry === "string")
        .filter((entry) => /^(udp|http|https|wss?):\/\//.test(entry))
        .slice(0, 12)
    : [];
  const name = typeof record.n === "string" ? record.n.slice(0, 160) : "";
  return { infoHash, fileIdx, trackers, name };
}

function ensureJanitor(): void {
  if (torrentGlobal.janitor) return;
  torrentGlobal.janitor = setInterval(() => {
    const engines = torrentGlobal.engines;
    if (!engines) return;
    const now = Date.now();
    for (const [hash, entry] of engines) {
      if (now - entry.lastUsed < IDLE_TTL_MS) continue;
      engines.delete(hash);
      try {
        entry.engine.destroy();
      } catch {
        // Engine already closed.
      }
      console.log(`[torrent] released idle engine ${hash.slice(0, 8)}`);
    }
  }, 60_000);
  torrentGlobal.janitor.unref?.();
}

function evictIfNeeded(): void {
  const engines = torrentGlobal.engines;
  if (!engines || engines.size < MAX_ENGINES) return;
  const oldest = [...engines.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0];
  if (!oldest) return;
  engines.delete(oldest[0]);
  try {
    oldest[1].engine.destroy();
  } catch {
    // Engine already closed.
  }
}

function startEngine(target: TorrentTarget): EngineEntry {
  const engines = (torrentGlobal.engines ??= new Map());
  ensureJanitor();
  const existing = engines.get(target.infoHash);
  if (existing) {
    existing.lastUsed = Date.now();
    return existing;
  }

  evictIfNeeded();
  const magnet = magnetFor(target);
  const engine = torrentStream(magnet, {
    path: downloadPath(),
    connections: 200,
    dht: true,
    tracker: true,
    verify: false,
    uploads: 0,
  });

  const ready = new Promise<TorrentEngine>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Torrent metadata timed out"));
    }, METADATA_TIMEOUT_MS);
    engine.on("ready", () => {
      clearTimeout(timer);
      resolve(engine);
    });
    engine.on("error", (error: unknown) => {
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error("Torrent engine failed"));
    });
  });

  const entry: EngineEntry = { engine, ready, lastUsed: Date.now(), magnet };
  engines.set(target.infoHash, entry);
  return entry;
}

function pickFile(engine: TorrentEngine, target: TorrentTarget): TorrentFile | null {
  const files = [...engine.files].filter((file) => !/\.(?:jpg|jpeg|png|nfo|txt|srt|ass|ssa|vtt)$/i.test(file.name));
  const byIndex = engine.files[target.fileIdx];
  if (byIndex && !/\.(?:jpg|jpeg|png|nfo|txt|srt|ass|ssa|vtt)$/i.test(byIndex.name)) {
    return byIndex;
  }
  if (target.name) {
    const wanted = target.name.toLowerCase();
    const byName = files.find((file) => file.name.toLowerCase() === wanted);
    if (byName) return byName;
  }
  const video = files.filter((file) => /\.(?:mp4|m4v|webm|mkv|avi|mov|ts)$/i.test(file.name));
  const pool = video.length > 0 ? video : files;
  return pool.sort((a, b) => b.length - a.length)[0] ?? null;
}

export async function openTorrentFile(target: TorrentTarget): Promise<OpenTorrentFile> {
  const entry = startEngine(target);
  let engine: TorrentEngine;
  try {
    engine = await entry.ready;
  } catch (error) {
    torrentGlobal.engines?.delete(target.infoHash);
    try {
      entry.engine.destroy();
    } catch {
      // Ignore.
    }
    throw new AppError(
      error instanceof Error && /timed out/i.test(error.message)
        ? "The torrent swarm did not share metadata in time"
        : "The torrent could not be loaded",
      504,
      "torrent_unavailable",
    );
  }

  const file = pickFile(engine, target);
  if (!file) {
    throw new AppError("No video file in this torrent", 404, "torrent_no_file");
  }
  entry.lastUsed = Date.now();
  return {
    engine,
    file,
    size: file.length,
    name: file.name,
    infoHash: target.infoHash,
  };
}

export function readTorrentFile(
  file: TorrentFile,
  start: number,
  end: number,
): Readable {
  return file.createReadStream({ start, end });
}

/**
 * Fetch bytes ahead of the active read so the next browser range request is
 * served from local pieces instead of waiting on the swarm. Best effort: the
 * stream is dropped as soon as the requested window is satisfied.
 */
export function prefetchTorrentRange(
  file: TorrentFile,
  infoHash: string,
  start: number,
  bytes: number,
): void {
  if (bytes <= 0 || start < 0 || start >= file.length) return;
  const prefetching = (torrentGlobal.prefetching ??= new Set<string>());
  const end = Math.min(start + bytes - 1, file.length - 1);
  const key = `${infoHash}:${start}:${end}`;
  if (prefetching.has(key)) return;
  prefetching.add(key);

  const timer = setTimeout(() => {
    try {
      const stream = file.createReadStream({ start, end });
      let received = 0;
      stream.on("data", (chunk: Buffer) => {
        received += chunk.length;
        if (received >= bytes) stream.destroy();
      });
      stream.on("error", () => undefined);
      stream.on("close", () => prefetching.delete(key));
    } catch {
      prefetching.delete(key);
    }
  }, 1_000);
  timer.unref?.();
}

/** Start fetching metadata and the first megabytes before the player asks. */
export function prewarmTorrent(target: TorrentTarget): void {
  void openTorrentFile(target)
    .then((opened) => {
      const wanted = Math.min(8 * 1024 * 1024, opened.size);
      const stream = opened.file.createReadStream({ start: 0, end: wanted - 1 });
      let received = 0;
      stream.on("data", (chunk: Buffer) => {
        received += chunk.length;
        if (received >= wanted) stream.destroy();
      });
      stream.on("error", () => undefined);
    })
    .catch(() => undefined);
}

/** Exposed for diagnostics: number of live engines. */
export function activeEngineCount(): number {
  return torrentGlobal.engines?.size ?? 0;
}
