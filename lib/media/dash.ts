/**
 * MPEG-DASH manifest rewriting for the signed media proxy.
 *
 * Pure helpers shared by `/api/stream` and `/api/vidlink`. Kept free of
 * server-only imports so the rewriting can be unit tested directly.
 */

const UNSUPPORTED_PLACEHOLDER = /\$(?:Time|Bandwidth|SubNumber)\$/;

export function isDashManifest(contentType: string | null, url: string): boolean {
  const type = (contentType ?? "").toLowerCase();
  if (type.includes("dash+xml")) return true;
  try {
    return new URL(url).pathname.toLowerCase().endsWith(".mpd");
  } catch {
    return false;
  }
}

/**
 * Substitute the tracking placeholders this proxy understands. Anything else
 * (`$Time$`, `$Bandwidth$`) would need a different addressing scheme, so the
 * caller gets null instead of a silently broken URL.
 */
export function applySegmentTemplate(
  template: string,
  representation: string,
  number?: string | null,
): string | null {
  if (!/^[A-Za-z0-9._-]{1,24}$/.test(representation)) return null;
  if (UNSUPPORTED_PLACEHOLDER.test(template)) return null;
  let result = template.replace(/\$RepresentationID\$/g, representation);
  if (/\$Number(?:%0\d+d)?\$/.test(result)) {
    if (!number || !/^\d{1,9}$/.test(number)) return null;
    result = result.replace(/\$Number(?:%0(\d+)d)?\$/g, (_match, width: string | undefined) =>
      number.padStart(width ? Number(width) : 1, "0"),
    );
  }
  return result.includes("$") ? null : result;
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return match ? match[1] : null;
}

function replaceAttribute(tag: string, name: string, value: string): string {
  const escaped = value.replace(/&/g, "&amp;");
  // A function replacer keeps `$RepresentationID$` literal; the string form
  // would read `$$` as an escape and eat the placeholder.
  return tag.replace(new RegExp(`(\\b${name}=")[^"]*(")`), (_match, open: string, close: string) =>
    `${open}${escaped}${close}`,
  );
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
 * Rewrite every `SegmentTemplate` in a DASH manifest so its init segment and
 * media chunks point at the signed same-origin proxy. Returns an empty string
 * when the manifest has no rewritable templates, or when a template uses
 * placeholders this proxy cannot resolve.
 */
export function rewriteMpd(
  mpd: string,
  mpdUrl: string,
  sign: (template: string) => string,
): string {
  let changed = false;
  let failed = false;
  const rewritten = mpd.replace(/<SegmentTemplate\b[^>]*>/g, (tag) => {
    const initialization = attribute(tag, "initialization");
    const media = attribute(tag, "media");
    let next = tag;

    if (initialization) {
      const absolute = absoluteUrl(initialization, mpdUrl);
      if (!absolute || UNSUPPORTED_PLACEHOLDER.test(absolute)) {
        failed = true;
        return tag;
      }
      next = replaceAttribute(next, "initialization", `${sign(absolute)}&rep=$RepresentationID$`);
      changed = true;
    }

    if (media) {
      const absolute = absoluteUrl(media, mpdUrl);
      if (!absolute || UNSUPPORTED_PLACEHOLDER.test(absolute)) {
        failed = true;
        return tag;
      }
      next = replaceAttribute(
        next,
        "media",
        `${sign(absolute)}&rep=$RepresentationID$&n=$Number%05d$`,
      );
      changed = true;
    }

    return next;
  });
  return changed && !failed ? rewritten : "";
}
