export interface HlsRewriteOptions {
  proxyUrl: (absoluteUrl: string) => string;
}

const URI_TAGS = new Set([
  "#EXT-X-KEY",
  "#EXT-X-SESSION-KEY",
  "#EXT-X-MAP",
  "#EXT-X-MEDIA",
  "#EXT-X-I-FRAME-STREAM-INF",
  "#EXT-X-PART",
  "#EXT-X-PRELOAD-HINT",
  "#EXT-X-RENDITION-REPORT",
]);

function resolveUrl(base: string, value: string): string | null {
  try {
    return new URL(value, base).toString();
  } catch {
    return null;
  }
}

function rewriteUriAttribute(line: string, baseUrl: string, options: HlsRewriteOptions): string {
  return line.replace(/(\bURI=)("([^"]*)"|[^,]*)/i, (_match, prefix: string, rawValue: string) => {
    const value = rawValue.startsWith('"') ? rawValue.slice(1, -1) : rawValue.trim();
    if (!value || value.startsWith("data:")) return `${prefix}${rawValue}`;
    const absolute = resolveUrl(baseUrl, value);
    if (!absolute) return `${prefix}${rawValue}`;
    return `${prefix}"${options.proxyUrl(absolute)}"`;
  });
}

export function rewriteHlsPlaylist(
  playlist: string,
  playlistUrl: string,
  options: HlsRewriteOptions,
): string {
  const lines = playlist.replace(/\r\n?/g, "\n").split("\n");
  const output: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      output.push(line);
      continue;
    }
    if (trimmed.startsWith("#")) {
      const tagName = trimmed.split(":")[0].toUpperCase();
      if (URI_TAGS.has(tagName) && /URI=/i.test(trimmed)) {
        output.push(rewriteUriAttribute(line, playlistUrl, options));
      } else {
        output.push(line);
      }
      continue;
    }

    const absolute = resolveUrl(playlistUrl, trimmed);
    output.push(absolute ? options.proxyUrl(absolute) : line);
  }

  return output.join("\n");
}

export function isHlsPlaylist(contentType: string | null, url: string): boolean {
  const type = (contentType ?? "").toLowerCase();
  if (type.includes("mpegurl") || type.includes("vnd.apple.mpegurl")) return true;
  try {
    return new URL(url).pathname.toLowerCase().endsWith(".m3u8");
  } catch {
    return false;
  }
}
