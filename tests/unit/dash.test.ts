import { describe, expect, it } from "vitest";
import { applySegmentTemplate, isDashManifest, rewriteMpd } from "@/lib/media/dash";

const MPD_URL =
  "https://sbcdnw.hakunaymatata.com/dash/960568213295846248_0_0_1080_h265_18/index_web.mpd";

const MPD = `<?xml version="1.0" encoding="utf-8"?>
<MPD type="static" mediaPresentationDuration="PT2H15M50.3S">
  <Period id="0">
    <AdaptationSet contentType="video">
      <Representation id="0" mimeType="video/mp4" codecs="hev1.1.6.L150.90" width="1920" height="1080">
        <SegmentTemplate timescale="12288" initialization="init-stream$RepresentationID$.m4s" media="chunk-stream$RepresentationID$-$Number%05d$.m4s" startNumber="1">
          <SegmentTimeline><S t="0" d="72704" /><S d="73728" r="1" /></SegmentTimeline>
        </SegmentTemplate>
      </Representation>
    </AdaptationSet>
  </Period>
</MPD>`;

describe("DASH manifests", () => {
  it("detects manifests by content type or .mpd URL", () => {
    expect(isDashManifest("application/dash+xml", "https://example.com/manifest")).toBe(true);
    expect(isDashManifest("application/octet-stream", MPD_URL)).toBe(true);
    expect(isDashManifest("application/vnd.apple.mpegurl", "https://example.com/a.m3u8")).toBe(false);
    expect(isDashManifest(null, "https://example.com/a.mp4")).toBe(false);
  });

  it("rewrites segment templates into signed proxy requests", () => {
    const rewritten = rewriteMpd(MPD, MPD_URL, (template) => `/api/stream?url=${template}`);
    expect(rewritten).toContain(
      "initialization=\"/api/stream?url=https://sbcdnw.hakunaymatata.com/dash/960568213295846248_0_0_1080_h265_18/init-stream$RepresentationID$.m4s&amp;rep=$RepresentationID$\"",
    );
    expect(rewritten).toContain(
      "media=\"/api/stream?url=https://sbcdnw.hakunaymatata.com/dash/960568213295846248_0_0_1080_h265_18/chunk-stream$RepresentationID$-$Number%05d$.m4s&amp;rep=$RepresentationID$&amp;n=$Number%05d$\"",
    );
  });

  it("resolves signed template requests back into concrete segments", () => {
    const template =
      "https://sbcdnw.hakunaymatata.com/dash/960568213295846248_0_0_1080_h265_18/chunk-stream$RepresentationID$-$Number%05d$.m4s";
    expect(applySegmentTemplate(template, "0", "1")).toBe(
      "https://sbcdnw.hakunaymatata.com/dash/960568213295846248_0_0_1080_h265_18/chunk-stream0-00001.m4s",
    );
    expect(
      applySegmentTemplate("https://cdn.example/init-stream$RepresentationID$.m4s", "3"),
    ).toBe("https://cdn.example/init-stream3.m4s");
    expect(applySegmentTemplate(template, "0", null)).toBeNull();
    expect(applySegmentTemplate(template, "../x", "1")).toBeNull();
  });

  it("refuses manifests it cannot fully rewrite", () => {
    expect(
      rewriteMpd(
        '<MPD><SegmentTemplate media="chunk-$Time$.m4s" /></MPD>',
        MPD_URL,
        (url) => url,
      ),
    ).toBe("");
    expect(rewriteMpd("<MPD><SegmentList /></MPD>", MPD_URL, (url) => url)).toBe("");
  });
});
