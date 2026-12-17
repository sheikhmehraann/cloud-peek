/**
 * Pure mapping between PeerTube's API objects and Cloud Peek's provider
 * types. Kept free of network calls so the mapping can be unit-tested.
 */

import { stableId } from "@/lib/media/id";
import type {
  MediaDetails,
  MediaSummary,
  StreamSource,
  SubtitleSource,
} from "@/lib/providers/types";

export interface PeerTubeInstance {
  /** Hostname without scheme, used for both the API and the media origin. */
  host: string;
  label: string;
  /** Query used for this instance's home shelf; omit for search-only instances. */
  homeQuery?: string;
  /** Sort used for this instance's home shelf. */
  homeSort?: "-trending" | "-views" | "-publishedAt" | "-match";
}

export interface PeerTubeFile {
  fileUrl?: string;
  fileDownloadUrl?: string;
  size?: number;
  resolution?: { id?: number; label?: string };
}

export interface PeerTubeCaption {
  captionPath?: string;
  language?: { id?: string; label?: string };
}

export interface PeerTubeVideo {
  uuid?: string;
  name?: string;
  description?: string;
  duration?: number;
  publishedAt?: string;
  views?: number;
  isLocal?: boolean;
  thumbnailPath?: string;
  previewPath?: string;
  url?: string;
  category?: { label?: string };
  licence?: { label?: string };
  language?: { id?: string; label?: string };
  tags?: string[];
  channel?: { displayName?: string };
  account?: { displayName?: string };
  files?: PeerTubeFile[];
  streamingPlaylists?: Array<{ playlistUrl?: string }>;
  captions?: PeerTubeCaption[];
}

export function instanceOrigin(instance: PeerTubeInstance): string {
  return `https://${instance.host}`;
}

export function absoluteUrl(origin: string, path: string | null | undefined): string | null {
  if (!path) return null;
  try {
    const url = new URL(path, `${origin}/`);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function peerTubeItemId(host: string, uuid: string): string {
  return `${host}|${uuid}`;
}

export function parsePeerTubeItemId(itemId: string): { host: string; uuid: string } | null {
  const separator = itemId.indexOf("|");
  if (separator <= 0) return null;
  const host = itemId.slice(0, separator).toLowerCase();
  const uuid = itemId.slice(separator + 1);
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)) return null;
  if (!/^[A-Za-z0-9-]{16,64}$/.test(uuid)) return null;
  return { host, uuid };
}

export function peerTubeSummary(
  video: PeerTubeVideo,
  instance: PeerTubeInstance,
): MediaSummary | null {
  if (!video.uuid || !video.name) return null;
  const origin = instanceOrigin(instance);
  const published = video.publishedAt ? new Date(video.publishedAt) : null;
  const year =
    published && !Number.isNaN(published.getTime()) ? published.getUTCFullYear() : null;
  return {
    itemId: peerTubeItemId(instance.host, video.uuid),
    title: video.name.trim(),
    type: "movie",
    year,
    poster: absoluteUrl(origin, video.thumbnailPath),
    description: video.description
      ? video.description.replace(/\s+/g, " ").trim().slice(0, 500)
      : null,
  };
}

function formatBytes(value: number | undefined): string | null {
  if (!value || value <= 0) return null;
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  return `${size >= 10 || unit === 0 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`;
}

export function peerTubeSources(
  video: PeerTubeVideo,
  instance: PeerTubeInstance,
): StreamSource[] {
  if (!video.uuid) return [];
  const origin = instanceOrigin(instance);
  const sources: StreamSource[] = [];
  const seen = new Set<string>();

  const files = (video.files ?? [])
    .filter((file) => typeof file.fileUrl === "string" && (file.resolution?.id ?? 0) > 0)
    .sort((a, b) => (b.resolution?.id ?? 0) - (a.resolution?.id ?? 0));

  for (const file of files) {
    const url = absoluteUrl(origin, file.fileUrl);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const resolution = file.resolution?.id ?? 0;
    const quality = file.resolution?.label || `${resolution}p`;
    sources.push({
      id: stableId([instance.host, video.uuid, url]),
      url,
      quality,
      label: `PeerTube · ${quality} · MP4`,
      type: "mp4",
      kind: "http",
      note: [instance.host, formatBytes(file.size)].filter(Boolean).join(" · "),
    });
  }

  const playlist = (video.streamingPlaylists ?? []).find(
    (entry) => typeof entry.playlistUrl === "string",
  )?.playlistUrl;
  const hlsUrl = absoluteUrl(origin, playlist);
  if (hlsUrl) {
    sources.push({
      id: stableId([instance.host, video.uuid, hlsUrl]),
      url: hlsUrl,
      quality: "Auto",
      label: "PeerTube · Adaptive HLS",
      type: "hls",
      kind: "http",
      note: `${instance.host} · HLS`,
    });
  }

  return sources;
}

export function peerTubeSubtitles(
  video: PeerTubeVideo,
  instance: PeerTubeInstance,
): SubtitleSource[] {
  if (!video.uuid) return [];
  const origin = instanceOrigin(instance);
  const subtitles: SubtitleSource[] = [];
  const seen = new Set<string>();
  for (const caption of video.captions ?? []) {
    const url = absoluteUrl(origin, caption.captionPath);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const language = caption.language?.id?.toLowerCase() || "und";
    subtitles.push({
      id: stableId([instance.host, video.uuid, url]),
      url,
      label: caption.language?.label || caption.language?.id || "Captions",
      language,
      format: "vtt",
      default: false,
    });
  }
  return subtitles;
}

export function peerTubeDetails(
  video: PeerTubeVideo,
  instance: PeerTubeInstance,
): MediaDetails | null {
  const summary = peerTubeSummary(video, instance);
  if (!summary) return null;
  const sources = peerTubeSources(video, instance);
  if (sources.length === 0) return null;
  const subtitles = peerTubeSubtitles(video, instance);
  const origin = instanceOrigin(instance);
  const genres = [
    ...new Set(
      [video.category?.label, ...(video.tags ?? [])]
        .map((value) => value?.trim())
        .filter((value): value is string => Boolean(value)),
    ),
  ].slice(0, 4);
  const cast = [
    ...new Set(
      [video.channel?.displayName, video.account?.displayName]
        .map((value) => value?.trim())
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  return {
    ...summary,
    backdrop: absoluteUrl(origin, video.previewPath) ?? absoluteUrl(origin, video.thumbnailPath),
    description: video.description ? video.description.slice(0, 6000) : summary.description,
    genres,
    cast,
    rating: null,
    runtimeMinutes:
      typeof video.duration === "number" && video.duration > 0
        ? Math.max(1, Math.round(video.duration / 60))
        : null,
    streamData: JSON.stringify({ sources, subtitles }),
  };
}
