import "server-only";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import torrentStream, { type TorrentEngine, type TorrentFile } from "torrent-stream";
import { AppError } from "@/lib/errors";
import { moovBytesOf } from "@/lib/torrent/mp4";

const MAX_ENGINES = 10;
const IDLE_TTL_MS = 30 * 60 * 1000;
const METADATA_TIMEOUT_MS = 25_000;
const PROBE_METADATA_MS = 6_000;
const PROBE_PEER_WAIT_MS = 600;
const PROBE_FIRST_BYTE_MS = 2_500;
const PROBE_WINDOW_MS = 1_200;
const PROBE_SAMPLE_BYTES = 2 * 1024 * 1024;
const PROBE_TTL_MS = 5 * 60 * 1000;
/**
 * A dead swarm is usually dead because the trackers are blocked, not because
 * the release is bad, but retrying every watch-page reload burns a minute of
 * metadata discovery per title. Re-check quickly instead.
 */
const PROBE_NEGATIVE_TTL_MS = 90 * 1000;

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
  probes?: Map<string, TorrentProbe>;
}

const globalForTorrent = globalThis as unknown as { __cloudPeekTorrent?: TorrentGlobal };
const torrentGlobal: TorrentGlobal = (globalForTorrent.__cloudPeekTorrent ??= {});

/**
 * Torrent pieces belong in the OS cache directory, never inside the project.
 * Keeping the cache in the repo made `next build` trace multi-gigabyte sparse
 * files and crash with an out-of-memory error, and rebuilds could delete it.
 */
function cacheRoot(): string {
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "CloudPeek", "torrents");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Caches", "CloudPeek", "torrents");
  }
  const base = process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache");
  return path.join(base, "cloudpeek", "torrents");
}

function downloadPath(): string {
  const configured = process.env.TORRENT_PATH?.trim();
  const dir = configured || cacheRoot();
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
    // A leecher that refuses to upload only gets peers' optimistic unchoke
    // slot, so most of the swarm stays choked and download speed collapses to
    // a few tens of KB/s. Four upload slots keep the tit-for-tat exchange open.
    uploads: 4,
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
      const chunk = Math.min(8 * 1024 * 1024, opened.size);
      const windows: Array<[number, number]> = [[0, chunk - 1]];
      // MKV/AVI files are remuxed by ffmpeg, which reads the end of the file
      // first to find the cues and the last fragments. Warming only the start
      // made the first playable fragment wait on a cold tail request.
      if (!/\.(?:mp4|m4v|webm)$/i.test(opened.name) && opened.size > chunk) {
        windows.push([Math.max(0, opened.size - chunk), opened.size - 1]);
      }
      for (const [start, end] of windows) {
        try {
          const stream = opened.file.createReadStream({ start, end });
          let received = 0;
          const wanted = end - start + 1;
          stream.on("data", (data: Buffer) => {
            received += data.length;
            if (received >= wanted) stream.destroy();
          });
          stream.on("error", () => undefined);
        } catch {
          // Best effort.
        }
      }
    })
    .catch(() => undefined);
}

export interface TorrentProbe {
  reachable: boolean;
  metadataReady: boolean;
  peers: number;
  firstByteMs: number | null;
  bytesPerSecond: number | null;
  moovBytes: number | null;
  startupSeconds: number | null;
  checkedAt: number;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

function peerCount(engine: TorrentEngine): number {
  const swarm = (engine as unknown as { swarm?: { wires?: unknown[] } }).swarm;
  return swarm?.wires?.length ?? 0;
}

function swarmDownloaded(engine: TorrentEngine): number {
  const swarm = (engine as unknown as { swarm?: { downloaded?: number } }).swarm;
  return Number(swarm?.downloaded ?? 0);
}

function pieceLengthOf(engine: TorrentEngine): number {
  const torrent = (engine as unknown as { torrent?: { pieceLength?: number } }).torrent;
  return Number(torrent?.pieceLength ?? 0);
}

async function waitForPeers(engine: TorrentEngine, timeoutMs: number): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  let peers = peerCount(engine);
  while (peers === 0 && Date.now() < deadline) {
    await delay(200);
    peers = peerCount(engine);
  }
  return peers;
}

interface TorrentSample {
  firstByteMs: number | null;
  bytes: number;
  sample: Buffer;
}

/**
 * Read a short window from the head of a file. This measures real throughput
 * (the first byte can arrive quickly and then stall) and captures the MP4 atom
 * headers, so the caller can tell how many bytes the browser must download
 * before it can even decode the first frame.
 */
function sampleFile(
  file: TorrentFile,
  limitBytes: number,
  firstByteTimeoutMs: number,
  windowMs: number,
): Promise<TorrentSample> {
  return new Promise((resolve) => {
    const started = Date.now();
    const chunks: Buffer[] = [];
    let bytes = 0;
    let firstByteMs: number | null = null;
    let settled = false;
    let stream: Readable | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(firstTimer);
      clearTimeout(windowTimer);
      try {
        stream?.destroy();
      } catch {
        // Stream already closed.
      }
      resolve({ firstByteMs, bytes, sample: Buffer.concat(chunks) });
    };
    const firstTimer = setTimeout(finish, firstByteTimeoutMs);
    let windowTimer: NodeJS.Timeout | undefined;
    try {
      stream = file.createReadStream({ start: 0, end: Math.max(0, limitBytes - 1) });
    } catch {
      finish();
      return;
    }
    stream.on("data", (data: Buffer) => {
      if (firstByteMs === null) {
        firstByteMs = Date.now() - started;
        clearTimeout(firstTimer);
        windowTimer = setTimeout(finish, windowMs);
        windowTimer.unref?.();
      }
      chunks.push(data);
      bytes += data.length;
      if (bytes >= limitBytes) finish();
    });
    stream.once("error", finish);
    stream.once("end", finish);
  });
}

function isMp4Name(name: string): boolean {
  return /\.(?:mp4|m4v)$/i.test(name);
}

/**
 * Ask the swarm whether a release is actually alive before the player commits
 * to it. Torrentio's seed counts come from trackers and are frequently stale:
 * the release that "has 300 seeds" can accept zero peer connections, which used
 * to leave the player on a frozen frame for half a minute per dead source.
 *
 * The probe reuses the real engine pool, so a healthy result is also a warm
 * first piece. Results are cached briefly; probing every watch-page reload
 * would waste the same bandwidth the viewer needs.
 */
export async function probeTorrent(target: TorrentTarget): Promise<TorrentProbe> {
  const key = `${target.infoHash}:${target.fileIdx}`;
  const probes = (torrentGlobal.probes ??= new Map());
  const cached = probes.get(key);
  if (cached) {
    const ttl = cached.reachable ? PROBE_TTL_MS : PROBE_NEGATIVE_TTL_MS;
    if (Date.now() - cached.checkedAt < ttl) return cached;
  }

  const entry = startEngine(target);
  const result: TorrentProbe = {
    reachable: false,
    metadataReady: false,
    peers: 0,
    firstByteMs: null,
    bytesPerSecond: null,
    moovBytes: null,
    startupSeconds: null,
    checkedAt: Date.now(),
  };

  try {
    const engine = await Promise.race([
      entry.ready,
      delay(PROBE_METADATA_MS).then(() => null),
    ]);
    if (engine) {
      result.metadataReady = true;
      const peers = await waitForPeers(engine, PROBE_PEER_WAIT_MS);
      result.peers = peers;
      if (peers > 0) {
        result.reachable = true;
        const file = pickFile(engine, target);
        if (file) {
          const mp4 = isMp4Name(file.name);
          const before = swarmDownloaded(engine);
          const [sampled] = await Promise.all([
            sampleFile(
              file,
              Math.min(PROBE_SAMPLE_BYTES, file.length),
              PROBE_FIRST_BYTE_MS,
              PROBE_WINDOW_MS,
            ),
            delay(PROBE_WINDOW_MS),
          ]);
          const measured = Math.max(0, swarmDownloaded(engine) - before);
          result.firstByteMs = sampled.firstByteMs;
          const speed = Math.max(Math.round(measured / (PROBE_WINDOW_MS / 1000)), 20_000);
          result.bytesPerSecond = speed;
          const moov = mp4 && sampled.bytes > 0 ? moovBytesOf(sampled.sample) : null;
          result.moovBytes = moov;
          const piece = pieceLengthOf(engine) || 1024 * 1024;
          if (mp4) {
            // Browsers must download the whole `moov` atom before the first
            // frame. A 7 MB index on a 200 KB/s swarm needs ~35 s to start,
            // no matter how attractive the release looks on paper.
            const indexBytes = moov ?? 3 * 1024 * 1024;
            const remaining = Math.max(0, indexBytes - sampled.bytes);
            const handshake = (sampled.firstByteMs ?? 0) / 1000 || 0.8;
            result.startupSeconds =
              handshake + piece / speed + remaining / speed + (moov === null && sampled.bytes > 0 ? 2 : 0);
          } else {
            // Remuxed containers need the tail and a first fragment too.
            result.startupSeconds = 0.8 + (6 * 1024 * 1024) / speed + 2.5;
          }
        }
      }
    }
  } catch {
    // Metadata never arrived or the engine failed; the release is unusable.
  }

  if (!result.reachable) {
    const engines = torrentGlobal.engines;
    if (engines?.get(target.infoHash) === entry) engines.delete(target.infoHash);
    try {
      entry.engine.destroy();
    } catch {
      // Engine already closed.
    }
    entry.ready.catch(() => undefined);
  }

  if (probes.size > 400) {
    const oldest = [...probes.entries()].sort((a, b) => a[1].checkedAt - b[1].checkedAt)[0];
    if (oldest) probes.delete(oldest[0]);
  }
  result.checkedAt = Date.now();
  probes.set(key, result);
  return result;
}

/** Exposed for diagnostics: number of live engines. */
export function activeEngineCount(): number {
  return torrentGlobal.engines?.size ?? 0;
}
