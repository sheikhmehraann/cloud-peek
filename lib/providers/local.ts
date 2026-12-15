import "server-only";
import os from "node:os";
import path from "node:path";
import { readdir, stat } from "node:fs/promises";
import { ProviderError } from "@/lib/errors";
import { signMediaToken } from "@/lib/media/tokens";
import { stableId } from "@/lib/media/id";
import type {
  MediaDetails,
  MediaSummary,
  Provider,
  ProviderHome,
  ResolvedStreams,
  SearchOptions,
  SearchResultPage,
  StreamSource,
} from "@/lib/providers/types";

/**
 * Local video files, played straight off this PC. Files are discovered from
 * `LOCAL_MEDIA_DIRS` (semicolon separated) or `%USERPROFILE%\Videos\Movies`,
 * grouped into one title per movie so several cuts of the same film show up as
 * quality options instead of duplicate cards. Browsers cannot play Matroska,
 * so only MP4/WebM/MOV containers are exposed.
 */

const VIDEO_EXTENSIONS = new Set([".mp4", ".m4v", ".webm", ".mov"]);
const MIN_FILE_BYTES = 20 * 1024 * 1024;
const SETTLE_MS = 30_000;
const MAX_DEPTH = 2;
const SCAN_TTL_MS = 5_000;
const PLAYBACK_TTL_SECONDS = 12 * 60 * 60;

function configuredRoots(): string[] {
  const configured = process.env.LOCAL_MEDIA_DIRS?.trim();
  const roots = configured
    ? configured.split(";").map((entry) => entry.trim()).filter(Boolean)
    : [path.join(os.homedir(), "Videos", "Movies")];
  return roots.map((entry) => path.resolve(entry));
}

export const localMediaRoots: string[] = configuredRoots();

export function isLocalMediaPath(candidate: string): boolean {
  if (!candidate) return false;
  const resolved = path.resolve(candidate);
  if (!VIDEO_EXTENSIONS.has(path.extname(resolved).toLowerCase())) return false;
  return localMediaRoots.some((root) => {
    const relative = path.relative(root, resolved);
    return relative.length > 0 && !relative.startsWith("..") && !path.isAbsolute(relative);
  });
}

interface LocalFile {
  path: string;
  name: string;
  size: number;
  modifiedAt: number;
  quality: string;
  height: number;
  languages: string;
}

interface LocalGroup {
  id: string;
  title: string;
  year: number | null;
  files: LocalFile[];
  modifiedAt: number;
}

const QUALITY_TAGS: Array<{ pattern: RegExp; quality: string; height: number }> = [
  { pattern: /\b(?:2160p|4k|uhd)\b/i, quality: "2160p", height: 2160 },
  { pattern: /\b1440p\b/i, quality: "1440p", height: 1440 },
  { pattern: /\b1080p\b/i, quality: "1080p", height: 1080 },
  { pattern: /\b720p\b/i, quality: "720p", height: 720 },
  { pattern: /\b480p\b/i, quality: "480p", height: 480 },
  { pattern: /\b360p\b/i, quality: "360p", height: 360 },
];

const RELEASE_TAG =
  /\b(?:2160p|4k|uhd|1080p|720p|480p|360p|bluray|blu-ray|brrip|bdrip|webrip|web-dl|webdl|web|hdrip|dvdrip|dvd|camrip|hdcam|hdtv|x264|x265|h264|h265|hevc|avc|aac|ac3|ddp?5\.1|10bit|remux|proper|repack|hindi|english|dual|audio|multi|esub|msub)\b/i;

function detectQuality(text: string): { quality: string; height: number } {
  for (const tag of QUALITY_TAGS) {
    if (tag.pattern.test(text)) return { quality: tag.quality, height: tag.height };
  }
  return { quality: "Auto", height: 0 };
}

function detectLanguages(text: string): string {
  const found: string[] = [];
  if (/\bhindi\b|\bhin\b/i.test(text)) found.push("HIN");
  if (/\benglish\b|\beng\b/i.test(text)) found.push("ENG");
  if (/\bdual\s*audio\b|\bmulti\b/i.test(text) && !found.includes("MULTI")) found.push("MULTI");
  return found.join(" / ") || "und";
}

function cleanTitle(raw: string): { title: string; year: number | null } {
  const text = raw.replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
  const yearMatch = /\b(19\d{2}|20\d{2})\b/.exec(text);
  let title: string;
  let year: number | null = null;
  if (yearMatch) {
    title = text.slice(0, yearMatch.index);
    year = Number(yearMatch[1]);
  } else {
    const cut = RELEASE_TAG.exec(text);
    title = cut && cut.index > 0 ? text.slice(0, cut.index) : text;
  }
  title = title.replace(/[\s\-–—([{]+$/g, "").replace(/^[\s\-–—)\]}]+/g, "").trim();
  return { title: title || text, year };
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

async function collectFiles(root: string, depth: number, into: LocalFile[], seen: Set<string>): Promise<void> {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (depth < MAX_DEPTH) await collectFiles(full, depth + 1, into, seen);
      continue;
    }
    if (!entry.isFile()) continue;
    const extension = path.extname(entry.name).toLowerCase();
    if (!VIDEO_EXTENSIONS.has(extension)) continue;
    const resolved = path.resolve(full);
    if (seen.has(resolved)) continue;
    let info;
    try {
      info = await stat(resolved);
    } catch {
      continue;
    }
    if (!info.isFile() || info.size < MIN_FILE_BYTES) continue;
    // A file still being written (copy or ffmpeg mux) is not playable yet; only
    // expose it once it has been quiet long enough to have all of its bytes.
    if (Date.now() - info.mtimeMs < SETTLE_MS) continue;
    seen.add(resolved);
    const { quality, height } = detectQuality(entry.name);
    into.push({
      path: resolved,
      name: entry.name,
      size: info.size,
      modifiedAt: info.mtimeMs,
      quality,
      height,
      languages: detectLanguages(entry.name),
    });
  }
}

function groupFiles(files: LocalFile[]): LocalGroup[] {
  const groups = new Map<string, LocalGroup>();
  for (const file of files) {
    const { title, year } = cleanTitle(path.basename(file.name, path.extname(file.name)));
    const groupKey = `${title.toLowerCase()}::${year ?? ""}`;
    const existing = groups.get(groupKey);
    if (existing) {
      existing.files.push(file);
      existing.modifiedAt = Math.max(existing.modifiedAt, file.modifiedAt);
    } else {
      groups.set(groupKey, {
        id: stableId(["local-files", groupKey]),
        title,
        year,
        files: [file],
        modifiedAt: file.modifiedAt,
      });
    }
  }
  for (const group of groups.values()) {
    group.files.sort((a, b) => b.height - a.height || b.size - a.size);
  }
  return [...groups.values()].sort((a, b) => b.modifiedAt - a.modifiedAt);
}

interface ScanCache {
  at: number;
  groups: LocalGroup[];
  pending?: Promise<LocalGroup[]>;
}

let scanCache: ScanCache | null = null;

async function scanLocalMedia(): Promise<LocalGroup[]> {
  const now = Date.now();
  if (scanCache && now - scanCache.at < SCAN_TTL_MS) return scanCache.groups;
  if (scanCache?.pending) return scanCache.pending;
  const pending = (async () => {
    const files: LocalFile[] = [];
    const seen = new Set<string>();
    for (const root of localMediaRoots) {
      await collectFiles(root, 0, files, seen);
    }
    const groups = groupFiles(files);
    scanCache = { at: Date.now(), groups };
    return groups;
  })();
  scanCache = { at: now, groups: scanCache?.groups ?? [], pending };
  try {
    return await pending;
  } finally {
    if (scanCache?.pending === pending) scanCache = { at: Date.now(), groups: scanCache.groups };
  }
}

function summaryFor(group: LocalGroup): MediaSummary {
  const best = group.files[0];
  const quality = best ? best.quality : "Auto";
  const languages = best ? best.languages : "und";
  const size = best ? formatSize(best.size) : null;
  return {
    itemId: group.id,
    title: group.title,
    type: "movie",
    year: group.year,
    poster: null,
    description: [`Local file`, quality, languages, size].filter(Boolean).join(" · "),
  };
}

function detailsFor(group: LocalGroup): MediaDetails {
  const summary = summaryFor(group);
  return {
    ...summary,
    genres: ["Local"],
    description: [
      `${group.files.length} file${group.files.length === 1 ? "" : "s"} on this PC`,
      ...group.files.map(
        (file) => `${file.quality} · ${file.languages} · ${formatSize(file.size)} · ${file.name}`,
      ),
    ].join("\n"),
  };
}

async function getHome(): Promise<ProviderHome> {
  const groups = await scanLocalMedia();
  const items = groups.slice(0, 48).map(summaryFor);
  return {
    shelves: items.length > 0 ? [{ title: "On this PC", items }] : [],
    featured: items[0] ?? null,
  };
}

async function search(query: string, page: number, options?: SearchOptions): Promise<SearchResultPage> {
  if (options?.type && options.type !== "all" && options.type !== "movie") {
    return { items: [], hasNext: false };
  }
  const groups = await scanLocalMedia();
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = groups.filter((group) => {
    const haystack = `${group.title} ${group.year ?? ""} ${group.files
      .map((file) => file.name)
      .join(" ")}`.toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
  const pageSize = 24;
  const start = Math.max(0, page - 1) * pageSize;
  return {
    items: matches.slice(start, start + pageSize).map(summaryFor),
    hasNext: matches.length > start + pageSize,
  };
}

async function getDetails(itemId: string): Promise<MediaDetails> {
  const groups = await scanLocalMedia();
  const group = groups.find((entry) => entry.id === itemId);
  if (!group) throw new ProviderError("That local file is no longer on disk");
  return detailsFor(group);
}

async function getStreams(details: MediaDetails): Promise<ResolvedStreams> {
  const groups = await scanLocalMedia();
  const group = groups.find((entry) => entry.id === details.itemId);
  if (!group) throw new ProviderError("That local file is no longer on disk");
  const sources: StreamSource[] = group.files.map((file) => {
    const token = signMediaToken(file.path, "local-files", "stream", PLAYBACK_TTL_SECONDS);
    const type = path.extname(file.name).toLowerCase() === ".webm" ? "webm" : "mp4";
    return {
      id: stableId(["local-source", file.path]),
      url: `/api/local-media?token=${encodeURIComponent(token)}`,
      quality: file.quality,
      label: `Local · ${file.quality}${file.languages !== "und" ? ` · ${file.languages}` : ""}`,
      type,
      kind: "http",
      note: `${file.name} · ${formatSize(file.size)}`,
      languages: file.languages,
    } satisfies StreamSource;
  });
  if (sources.length === 0) throw new ProviderError("No playable file for this title");
  return { sources, subtitles: [] };
}

export const localFilesProvider: Provider = {
  manifest: {
    id: "local-files",
    name: "Local Files",
    version: "1.0.0",
    description:
      "Movies stored on this PC, streamed from Videos\\Movies or the folders in LOCAL_MEDIA_DIRS.",
    language: "en",
    types: ["movie"],
    builtIn: true,
    icon: null,
    homepage: null,
    capabilities: {
      home: true,
      search: true,
      subtitles: false,
      hls: false,
    },
  },
  allowedMediaHosts: [],
  getHome,
  search,
  getDetails,
  getStreams,
};
