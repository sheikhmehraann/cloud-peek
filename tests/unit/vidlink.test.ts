import { describe, expect, it } from "vitest";
import {
  applySegmentTemplate,
  isVidlinkCdn,
  rewriteMpd,
} from "@/lib/providers/vidlink-urls";

const MPD_URL = "https://sbcdn7.hakunaymatata.com/low/480p/19953712/v1/1089045/index.mpd";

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
