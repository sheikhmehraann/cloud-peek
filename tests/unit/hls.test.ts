import { describe, expect, it } from "vitest";
import { isHlsPlaylist, rewriteHlsPlaylist } from "@/lib/media/hls";

const proxy = (url: string) => `/api/stream?token=test-${encodeURIComponent(url)}`;

describe("HLS playlist rewriting", () => {
  it("rewrites segment and nested playlist URLs", () => {
    const playlist = `#EXTM3U
#EXT-X-TARGETDURATION:10
#EXTINF:10,
segment-1.ts
#EXTINF:10,
/root/segment-2.ts
#EXT-X-ENDLIST
`;
    const output = rewriteHlsPlaylist(playlist, "https://cdn.example.com/path/master.m3u8", {
      proxyUrl: proxy,
    });
    expect(output).toContain(proxy("https://cdn.example.com/path/segment-1.ts"));
    expect(output).toContain(proxy("https://cdn.example.com/root/segment-2.ts"));
    expect(output).not.toContain("\nsegment-1.ts");
  });

  it("rewrites URI attributes in keys, maps and variant streams", () => {
    const playlist = `#EXTM3U
#EXT-X-KEY:METHOD=AES-128,URI="https://keys.example.com/key.bin"
#EXT-X-MAP:URI="init.mp4"
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360
low/index.m3u8
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English",URI="audio/en.m3u8"
`;
    const output = rewriteHlsPlaylist(playlist, "https://cdn.example.com/master.m3u8", {
      proxyUrl: proxy,
    });
    expect(output).toContain(`URI="${proxy("https://keys.example.com/key.bin")}"`);
    expect(output).toContain(`URI="${proxy("https://cdn.example.com/init.mp4")}"`);
    expect(output).toContain(`URI="${proxy("https://cdn.example.com/audio/en.m3u8")}"`);
    expect(output).toContain(proxy("https://cdn.example.com/low/index.m3u8"));
  });

  it("does not rewrite data URIs", () => {
    const playlist = '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="data:text/plain;base64,abc"\n';
    const output = rewriteHlsPlaylist(playlist, "https://cdn.example.com/master.m3u8", {
      proxyUrl: proxy,
    });
    expect(output).toContain('URI="data:text/plain;base64,abc"');
  });

  it("detects playlists by content type or extension", () => {
    expect(isHlsPlaylist("application/vnd.apple.mpegurl", "https://example.com/x")).toBe(true);
    expect(isHlsPlaylist("application/x-mpegURL", "https://example.com/x")).toBe(true);
    expect(isHlsPlaylist("video/mp4", "https://example.com/x.m3u8")).toBe(true);
    expect(isHlsPlaylist("video/mp4", "https://example.com/x.mp4")).toBe(false);
  });
});
