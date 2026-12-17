/**
 * Query string for MovieBox's H5 play endpoint.
 *
 * The web player always declares its codec support and stream signing mode.
 * MovieBox uses those flags to decide which renditions a client can receive;
 * omitting them makes dub subjects (for example Hindi audio) answer with
 * `hasResource: false` even when the release exists.
 */
export interface MovieBoxPlayTarget {
  subjectId: string;
  detailPath: string;
  season: number;
  episode: number;
}

export function movieBoxPlayQuery(target: MovieBoxPlayTarget): string {
  return [
    `subjectId=${encodeURIComponent(target.subjectId)}`,
    `se=${target.season}`,
    `ep=${target.episode}`,
    `detailPath=${encodeURIComponent(target.detailPath)}`,
    "streamSignType=1",
    "supportCodecs%5Bhevc%5D=1",
    "supportCodecs%5Bh264%5D=1",
  ].join("&");
}
