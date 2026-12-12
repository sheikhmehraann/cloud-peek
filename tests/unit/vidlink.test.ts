import { describe, expect, it } from "vitest";
import {
  applySegmentTemplate,
  hlsMediaPlaylistUrls,
  hlsSegmentUrls,
  isHlsMaster,
  isVidlinkCdn,
  parseHlsAudioLanguages,
  parseHlsMaxHeight,
  parseMpdAudioLanguages,
  parseMpdMaxHeight,
  qualityFromPlaylist,
  resolveStreamQuality,
  rewriteHls,
  rewriteMpd,
} from "@/lib/providers/vidlink-urls";

const MPD_URL = "https://sbcdn7.hakunaymatata.com/low/480p/19953712/v1/1089045/index.mpd";
const HLS_URL =
  "https://sbcdn7.hakunaymatata.com/hls/4911284567421632760-0-0-1080-981/local.m3u8";

function manifest(template: string): string {
  return `<?xml version="1.0"?><MPD><Period><AdaptationSet contentType="video"><Representation id="2">${template}</Representation></AdaptationSet></Period></MPD>`;
}

describe("vidlink segment templates", () => {
  it("substitutes the representation and padded number", () => {
    const template = "chunk-stream$RepresentationID$-$Number%05d$.m4s";
    expect(applySegmentTemplate(template, "2", "17")).toBe("chunk-stream2-00017.m4s");
    expect(applySegmentTemplate("init-stream$RepresentationID$.m4s", "2")).toBe(
      "init-stream2.m4s",
    );
  });

  it("rejects a traversal-shaped representation", () => {
    expect(applySegmentTemplate("chunk-$RepresentationID$.m4s", "../etc")).toBeNull();
    expect(applySegmentTemplate("chunk-$RepresentationID$.m4s", "")).toBeNull();
  });

  it("rejects placeholders it cannot address", () => {
    expect(applySegmentTemplate("chunk-$Number$.m4s", "2", "3")).toBe("chunk-3.m4s");
    expect(applySegmentTemplate("chunk-$Time$.m4s", "2", "3")).toBeNull();
    expect(applySegmentTemplate("chunk-$Bandwidth$.m4s", "2", "3")).toBeNull();
  });

  it("requires a sequence number when the template asks for one", () => {
    expect(applySegmentTemplate("chunk-$Number%05d$.m4s", "2", null)).toBeNull();
    expect(applySegmentTemplate("chunk-$Number%05d$.m4s", "2", "1x")).toBeNull();
  });
});

describe("vidlink manifest rewriting", () => {
  it("points init and media at the signed proxy", () => {
    const signed = manifest(
      '<SegmentTemplate timescale="24000" initialization="init-stream$RepresentationID$.m4s" media="chunk-stream$RepresentationID$-$Number%05d$.m4s"><SegmentTimeline><S t="0" d="142142"/></SegmentTimeline></SegmentTemplate>',
    );
    const rewritten = rewriteMpd(signed, MPD_URL, (template) => `/proxy?url=${template}`);
    expect(rewritten).not.toBe("");
    expect(rewritten).toContain(
      'initialization="/proxy?url=https://sbcdn7.hakunaymatata.com/low/480p/19953712/v1/1089045/init-stream$RepresentationID$.m4s&amp;rep=$RepresentationID$"',
    );
    expect(rewritten).toContain(
      'media="/proxy?url=https://sbcdn7.hakunaymatata.com/low/480p/19953712/v1/1089045/chunk-stream$RepresentationID$-$Number%05d$.m4s&amp;rep=$RepresentationID$&amp;n=$Number%05d$"',
    );
  });

  it("resolves relative templates against the manifest path", () => {
    const signed = manifest(
      '<SegmentTemplate initialization="init.m4s" media="../../chunks/$RepresentationID$-$Number%05d$.m4s"/>',
    );
    const rewritten = rewriteMpd(signed, MPD_URL, (template) => `/proxy?url=${template}`);
    expect(rewritten).toContain("init.m4s");
    expect(rewritten).toContain("/low/480p/19953712/chunks/");
  });

  it("refuses manifests it cannot proxy", () => {
    expect(rewriteMpd(manifest('<SegmentList href="seg.m4s"/>'), MPD_URL, () => "/p")).toBe("");
    expect(
      rewriteMpd(
        manifest('<SegmentTemplate media="chunk-$Time$.m4s"/>'),
        MPD_URL,
        () => "/p",
      ),
    ).toBe("");
  });
});

describe("isVidlinkCdn", () => {
  it("accepts only the edge domain", () => {
    expect(isVidlinkCdn("sbcdn7.hakunaymatata.com")).toBe(true);
    expect(isVidlinkCdn("cacdn.hakunaymatata.com")).toBe(true);
    expect(isVidlinkCdn("hakunaymatata.com")).toBe(true);
    expect(isVidlinkCdn("hakunaymatata.com.evil.test")).toBe(false);
    expect(isVidlinkCdn("evil.test")).toBe(false);
    expect(isVidlinkCdn("")).toBe(false);
  });
});

describe("vidlink HLS rewriting", () => {
  const playlist = [
    "#EXTM3U",
    "#EXT-X-VERSION:3",
    "#EXT-X-TARGETDURATION:10",
    "#EXTINF:10.000000,",
    "6417-31552-1080P_00001.ts",
    "#EXTINF:10.000000,",
    "6417-31552-1080P_00002.ts",
    "#EXT-X-ENDLIST",
  ].join("\n");

  it("points every media chunk at the signed proxy", () => {
    const rewritten = rewriteHls(playlist, HLS_URL, (url) => `/api/vidlink?token=${url}`);
    expect(rewritten).toContain(
      "/api/vidlink?token=https://sbcdn7.hakunaymatata.com/hls/4911284567421632760-0-0-1080-981/6417-31552-1080P_00001.ts",
    );
    expect(rewritten).toContain(
      "/api/vidlink?token=https://sbcdn7.hakunaymatata.com/hls/4911284567421632760-0-0-1080-981/6417-31552-1080P_00002.ts",
    );
    expect(rewritten).toContain("#EXT-X-ENDLIST");
  });

  it("rewrites key and map URIs as well as chunks", () => {
    const encrypted = [
      "#EXTM3U",
      '#EXT-X-KEY:METHOD=AES-128,URI="keys/key.bin"',
      '#EXT-X-MAP:URI="init.mp4"',
      "#EXTINF:4.0,",
      "seg-1.m4s",
      "#EXT-X-ENDLIST",
    ].join("\n");
    const rewritten = rewriteHls(encrypted, HLS_URL, (url) => `/proxy?${url}`);
    expect(rewritten).toContain('URI="/proxy?https://sbcdn7.hakunaymatata.com/hls/4911284567421632760-0-0-1080-981/keys/key.bin"');
    expect(rewritten).toContain('URI="/proxy?https://sbcdn7.hakunaymatata.com/hls/4911284567421632760-0-0-1080-981/init.mp4"');
    expect(rewritten).toContain("/proxy?https://sbcdn7.hakunaymatata.com/hls/4911284567421632760-0-0-1080-981/seg-1.m4s");
  });

  it("refuses URIs it cannot resolve", () => {
    expect(rewriteHls("#EXTM3U\njavascript:alert(1)\n", HLS_URL, () => "/p")).toBe("");
  });

  it("leaves inline data: URIs untouched", () => {
    const playlist = [
      "#EXTM3U",
      '#EXT-X-KEY:METHOD=AES-128,URI="data:text/plain;base64,AAAA"',
      "#EXTINF:4.0,",
      "seg-1.m4s",
      "#EXT-X-ENDLIST",
    ].join("\n");
    const rewritten = rewriteHls(playlist, HLS_URL, (url) => `/p?${url}`);
    expect(rewritten).toContain('URI="data:text/plain;base64,AAAA"');
    expect(rewritten).not.toBe("");
  });

  it("lists media playlists and segments separately", () => {
    const master = [
      "#EXTM3U",
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",LANGUAGE="hin",NAME="Hindi",URI="audio/hi.m3u8"',
      '#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1920x1080,AUDIO="aac"',
      "video/1080.m3u8",
      "#EXT-X-ENDLIST",
    ].join("\n");
    expect(isHlsMaster(master)).toBe(true);
    expect(hlsMediaPlaylistUrls(master, HLS_URL)).toEqual([
      "https://sbcdn7.hakunaymatata.com/hls/4911284567421632760-0-0-1080-981/video/1080.m3u8",
      "https://sbcdn7.hakunaymatata.com/hls/4911284567421632760-0-0-1080-981/audio/hi.m3u8",
    ]);
    expect(hlsSegmentUrls(master, HLS_URL)).toEqual([]);
    expect(hlsSegmentUrls(playlist, HLS_URL)).toHaveLength(2);
    expect(parseHlsAudioLanguages(master)).toEqual(["hin"]);
    expect(parseHlsMaxHeight(master)).toBe(1080);
  });
});

describe("manifest language and quality parsing", () => {
  it("reads DASH audio languages and the tallest representation", () => {
    const mpd = [
      '<AdaptationSet id="0" contentType="video" maxHeight="1080">',
      '<Representation id="2" height="480"/>',
      '<Representation id="3" height="1080"/>',
      "</AdaptationSet>",
      '<AdaptationSet id="1" contentType="audio" lang="hin">',
      '<Representation id="4"/>',
      "</AdaptationSet>",
      '<AdaptationSet id="2" contentType="audio" lang="eng">',
      "</AdaptationSet>",
    ].join("");
    expect(parseMpdAudioLanguages(mpd)).toEqual(["hin", "eng"]);
    expect(parseMpdMaxHeight(mpd)).toBe(1080);
  });

  it("reads audio languages from mimeType-only DASH and TYPE-less HLS tags", () => {
    const mpd = [
      '<AdaptationSet id="0" contentType="video" lang="und">',
      '<Representation id="2" mimeType="video/mp4" height="720"/>',
      "</AdaptationSet>",
      '<AdaptationSet id="1" mimeType="audio/mp4" lang="hin">',
      "</AdaptationSet>",
    ].join("");
    expect(parseMpdAudioLanguages(mpd)).toEqual(["hin"]);

    const master = [
      "#EXTM3U",
      '#EXT-X-MEDIA:LANGUAGE="hin",NAME="Hindi",DEFAULT=YES,URI="audio/hi.m3u8"',
      '#EXT-X-MEDIA:TYPE=SUBTITLES,LANGUAGE="eng",NAME="English",URI="subs/en.m3u8"',
      "#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720",
      "video/720.m3u8",
    ].join("\n");
    expect(parseHlsAudioLanguages(master)).toEqual(["hin"]);
  });
});

describe("stream quality resolution", () => {
  const PATH_480 =
    "https://sbcdn7.hakunaymatata.com/low/480p/781894/v1/921323/index.mpd";

  it("reads the rendition out of both CDN path shapes", () => {
    expect(qualityFromPlaylist(PATH_480)).toBe("480p");
    expect(
      qualityFromPlaylist(
        "https://sbcdn7.hakunaymatata.com/dash/4542007771847348016_0_0_1080_h265_710/index_web.mpd",
      ),
    ).toBe("1080p");
    expect(qualityFromPlaylist("https://sbcdn7.hakunaymatata.com/hls/local.m3u8")).toBe(
      "Auto",
    );
  });

  it("trusts the manifest height over both the path and the advert", () => {
    expect(resolveStreamQuality(720, PATH_480, ["1080"])).toBe("720p");
  });

  it("prefers the served path over the provider's advertised ladder", () => {
    expect(resolveStreamQuality(null, PATH_480, ["1080", "720"])).toBe("480p");
  });

  it("falls back to the advert only when the path carries no rendition", () => {
    expect(
      resolveStreamQuality(null, "https://sbcdn7.hakunaymatata.com/hls/local.m3u8", [
        "1080",
      ]),
    ).toBe("1080p");
    expect(resolveStreamQuality(null, "https://sbcdn7.hakunaymatata.com/hls/x.m3u8", null)).toBe(
      "Auto",
    );
  });
});
