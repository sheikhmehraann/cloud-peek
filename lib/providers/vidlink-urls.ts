/**
 * Pure helpers for the Vidlink DASH proxy. Kept free of server-only imports so
 * the manifest rewriting can be unit tested.
 */

import { applySegmentTemplate, rewriteMpd } from "@/lib/media/dash";

export { applySegmentTemplate, rewriteMpd };

/** Vidlink serves every rendition from `*.hakunaymatata.com` edge hosts. */
export function isVidlinkCdn(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return host === "hakunaymatata.com" || host.endsWith(".hakunaymatata.com");
}

function absoluteUrl(value: string, base: string): string | null {
  const decoded = value.replace(/&amp;/g, "&").trim();
  if (!decoded) return null;
  try {
    const url = new URL(decoded, base);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.hash) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Rewrite an HLS playlist (master or media) so every child playlist, segment,
 * encryption key and init section points at the signed same-origin proxy.
 * Returns an empty string when a URI cannot be resolved, because handing the
 * player a half-rewritten playlist produces a stall at that line.
 */
export function rewriteHls(
  playlist: string,
  playlistUrl: string,
  sign: (url: string) => string,
): string {
  let failed = false;
  const lines = playlist.split(/\r?\n/).map((line) => {
    if (!line.trim()) return line;
    if (line.startsWith("#")) {
      if (!line.includes('URI="')) return line;
      return line.replace(/URI="([^"]*)"/g, (match, uri: string) => {
        // `data:` key/material URIs are inline and need no proxy.
        if (/^data:/i.test(uri)) return match;
        const absolute = absoluteUrl(uri, playlistUrl);
        if (!absolute) {
          failed = true;
          return match;
        }
        return `URI="${sign(absolute)}"`;
      });
    }
    if (/^data:/i.test(line.trim())) return line;
    const absolute = absoluteUrl(line, playlistUrl);
    if (!absolute) {
      failed = true;
      return line;
    }
    return sign(absolute);
  });
  return failed ? "" : lines.join("\n");
}

export function isHlsMaster(playlist: string): boolean {
  return /#EXT-X-STREAM-INF:/.test(playlist);
}

/** Child playlist URLs in a master playlist, video variants first. */
export function hlsMediaPlaylistUrls(playlist: string, playlistUrl: string): string[] {
  const lines = playlist.split(/\r?\n/);
  const urls = lines
    .filter((line) => line.trim() && !line.startsWith("#"))
    .map((line) => absoluteUrl(line, playlistUrl))
    .filter((url): url is string => url !== null);
  for (const line of lines) {
    if (!line.startsWith("#EXT-X-MEDIA:")) continue;
    const uri = /URI="([^"]+)"/.exec(line)?.[1];
    if (!uri) continue;
    const absolute = absoluteUrl(uri, playlistUrl);
    if (absolute && !urls.includes(absolute)) urls.push(absolute);
  }
  return urls;
}

/** Media segment URLs in a media playlist, in playback order. */
export function hlsSegmentUrls(playlist: string, playlistUrl: string): string[] {
  if (isHlsMaster(playlist)) return [];
  return playlist
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.startsWith("#"))
    .map((line) => absoluteUrl(line, playlistUrl))
    .filter((url): url is string => url !== null);
}

function audioLanguageOfTag(tag: string): string | null {
  // `TYPE` is optional in EXT-X-MEDIA and defaults to AUDIO. DASH tags carry
  // either contentType or just a mimeType on the adaptation set.
  const hlsTag = tag.startsWith("#EXT-X-MEDIA:");
  const hlsType = /\bTYPE=([A-Z-]+)/i.exec(tag)?.[1]?.toUpperCase();
  const isAudio = hlsTag
    ? (hlsType ?? "AUDIO") === "AUDIO"
    : !/\bcontentType="video"/i.test(tag) &&
      !/\bmimeType="video\//i.test(tag) &&
      (/\bcontentType="audio"/i.test(tag) || /\bmimeType="audio\//i.test(tag));
  if (!isAudio) return null;
  const language = /\bLANGUAGE="([^"]+)"/i.exec(tag)?.[1] ?? /\blang="([^"]+)"/i.exec(tag)?.[1];
  return language?.trim() || null;
}

export function parseHlsAudioLanguages(playlist: string): string[] {
  const languages = playlist
    .split(/\r?\n/)
    .filter((line) => line.startsWith("#EXT-X-MEDIA:"))
    .map(audioLanguageOfTag)
    .filter((language): language is string => Boolean(language));
  return [...new Set(languages)];
}

export function parseMpdAudioLanguages(mpd: string): string[] {
  const languages = [...mpd.matchAll(/<AdaptationSet\b[^>]*>/g)]
    .map((match) => audioLanguageOfTag(match[0]))
    .filter((language): language is string => Boolean(language));
  return [...new Set(languages)];
}

export function parseMpdMaxHeight(mpd: string): number | null {
  const heights = [...mpd.matchAll(/<Representation\b[^>]*\bheight="(\d+)"/g)]
    .map((match) => Number(match[1]))
    .filter((height) => Number.isFinite(height) && height > 0);
  return heights.length ? Math.max(...heights) : null;
}

export function parseHlsMaxHeight(playlist: string): number | null {
  const heights = [...playlist.matchAll(/RESOLUTION=\d+x(\d+)/g)]
    .map((match) => Number(match[1]))
    .filter((height) => Number.isFinite(height) && height > 0);
  return heights.length ? Math.max(...heights) : null;
}

/** The CDN encodes the rendition in the path (`/low/480p/<id>/` or `_0_0_480_h265_`). */
export function qualityFromPlaylist(playlist: string): string {
  try {
    const path = new URL(playlist).pathname;
    const match =
      /\/(\d{3,4})p\//.exec(path) ??
      /[-_](\d{3,4})p?[-_]/i.exec(path) ??
      /[-_](\d{3,4})_/.exec(path);
    return match ? `${match[1]}p` : "Auto";
  } catch {
    return "Auto";
  }
}

/**
 * What this stream actually tops out at. The manifest is authoritative when it
 * was read; otherwise the CDN path outranks `playbackMetadata.resolutions`,
 * which advertises the provider's whole catalogue (a 480p ladder is routinely
 * listed as 1080p) rather than this stream.
 */
export function resolveStreamQuality(
  manifestHeight: number | null | undefined,
  playlist: string,
  advertisedResolutions: string[] | null | undefined,
): string {
  const pathQuality = qualityFromPlaylist(playlist);
  const pathHeight = Number.parseInt(pathQuality, 10);
  const advertised = (advertisedResolutions ?? [])
    .map((value) => Number(String(value).replace(/[^\d]/g, "")))
    .filter((value) => Number.isFinite(value) && value > 0);
  const height =
    manifestHeight ??
    (Number.isFinite(pathHeight)
      ? pathHeight
      : advertised.length
        ? Math.max(...advertised)
        : null);
  return height ? `${height}p` : pathQuality;
}
