import { describe, expect, it } from "vitest";
import {
  decodeStremioItem,
  directSources,
  encodeStremioItem,
  episodesFromVideos,
  languagesOf,
  parseRuntimeMinutes,
  qualityOf,
  summaryFromMeta,
  torrentSources,
} from "@/lib/providers/stremio-parse";
import {
  addonHasResource,
  normalizeAddonUrl,
  parseStoredManifest,
} from "@/lib/addons/schema";
import { parseByteRange } from "@/lib/torrent/range";
import { findEpisode } from "@/lib/providers/public";
import type { MediaDetails } from "@/lib/providers/types";

describe("Stremio item ids", () => {
  it("round-trips movie and series ids", () => {
    expect(encodeStremioItem("movie", "tt0816692")).toBe("mv:tt0816692");
    expect(encodeStremioItem("series", "tt0903747")).toBe("sr:tt0903747");
    expect(decodeStremioItem("mv:tt0816692")).toEqual({ kind: "movie", imdb: "tt0816692" });
    expect(decodeStremioItem("sr:tt0903747")).toEqual({ kind: "series", imdb: "tt0903747" });
  });

  it("rejects unknown or malformed ids", () => {
    expect(decodeStremioItem("tt0816692")).toBeNull();
    expect(decodeStremioItem("mv:not-an-imdb-id")).toBeNull();
    expect(decodeStremioItem("sr:")).toBeNull();
  });
});

describe("Stremio metadata conversion", () => {
  it("builds a summary with year and poster", () => {
    const summary = summaryFromMeta(
      {
        id: "tt0816692",
        name: "Interstellar",
        poster: "https://images.metahub.space/poster/medium/tt0816692/img",
        releaseInfo: "2014",
      },
      "movie",
    );
    expect(summary.itemId).toBe("mv:tt0816692");
    expect(summary.type).toBe("movie");
    expect(summary.year).toBe(2014);
  });

  it("groups episode videos into numbered seasons", () => {
    const seasons = episodesFromVideos([
      { id: "tt0903747:1:2", name: "Cat's in the Bag...", season: 1, episode: 2 },
      { id: "tt0903747:1:1", name: "Pilot", season: 1, episode: 1 },
      { id: "tt0903747:2:1", name: "Seven Thirty-Seven", season: 2, episode: 1 },
      { id: "tt0903747:0:1", name: "Special", season: 0, episode: 1 },
      { id: "tt0903747:1:3", name: "No number", season: 1 },
    ]);
    expect(seasons?.map((season) => season.number)).toEqual([0, 1, 2]);
    expect(seasons?.[1].episodes.map((episode) => episode.number)).toEqual([1, 2]);
  });

  it("parses runtimes from IMDb style strings", () => {
    expect(parseRuntimeMinutes("2h 49min")).toBe(169);
    expect(parseRuntimeMinutes("148 min")).toBe(148);
    expect(parseRuntimeMinutes("148")).toBe(148);
    expect(parseRuntimeMinutes("")).toBeNull();
  });

  it("defaults playback to the first real season, not specials", () => {
    const details: MediaDetails = {
      itemId: "sr:tt0903747",
      title: "Breaking Bad",
      type: "series",
      seasons: episodesFromVideos([
        { id: "tt0903747:0:1", name: "Good Cop Bad Cop", season: 0, episode: 1 },
        { id: "tt0903747:1:2", name: "Cat's in the Bag...", season: 1, episode: 2 },
        { id: "tt0903747:1:1", name: "Pilot", season: 1, episode: 1 },
        { id: "tt0903747:2:1", name: "Seven Thirty-Seven", season: 2, episode: 1 },
      ]),
    };
    expect(findEpisode(details)).toMatchObject({ season: 1, number: 1, title: "Pilot" });
    expect(findEpisode(details, 2)).toMatchObject({ season: 2, number: 1 });
    expect(findEpisode(details, 0)).toMatchObject({ season: 0, number: 1 });
  });
});

describe("Stremio stream classification", () => {
  const hash = "89599bf4dc369a3a8eca26411c5ccf922d78b486";

  it("ranks MP4/H.264 sources ahead of HEVC releases", () => {
    const sources = torrentSources([
      {
        name: "Torrentio\n4k DV | HDR10+",
        title: "Interstellar 2014 2160p REMUX DV HDR10+\n👤 246 💾 95.63 GB ⚙️ TorrentGalaxy",
        infoHash: hash,
        fileIdx: 2,
        behaviorHints: { filename: "Interstellar.2014.2160p.REMUX.DV.HDR10+.mkv" },
        sources: ["tracker:udp://tracker.opentrackr.org:1337/announce"],
      },
      {
        name: "Torrentio\n1080p",
        title: "Interstellar 2014 1080p BluRay x264\n👤 120 💾 2.4 GB ⚙️ YTS",
        infoHash: "d8d05ebec7303f05a7243986e8c7d0e201b0ac0d",
        fileIdx: 0,
        behaviorHints: { filename: "Interstellar.2014.1080p.BluRay.x264.YIFY.mp4" },
        sources: ["tracker:udp://open.stealth.si:80/announce"],
      },
    ]);
    expect(sources).toHaveLength(2);
    expect(sources[0].note).toContain(".mp4");
    expect(sources[0].quality).toBe("1080p");
    expect(sources[0].kind).toBe("torrent");
    expect(sources[0].label).toContain("1080p");
    expect(sources[1].label).toContain("HEVC");
    expect(sources[1].quality).toContain("remux");
  });

  it("prefers a lean 1080p MP4 over huge remuxes and CAM rips", () => {
    const sources = torrentSources([
      {
        title: "Interstellar 2014 2160p REMUX DV HDR10+\n👤 900 💾 61.2 GB ⚙️ TorrentGalaxy",
        infoHash: "0a45f4e2b8e5c1b6e8a5d4c3b2a1908172635443",
        fileIdx: 0,
        behaviorHints: { filename: "Interstellar.2014.2160p.REMUX.DV.HDR10+.mkv" },
        sources: ["tracker:udp://tracker.opentrackr.org:1337/announce"],
      },
      {
        title: "Interstellar 2014 1080p BluRay x264\n👤 220 💾 2.1 GB ⚙️ YTS",
        infoHash: "1b45f4e2b8e5c1b6e8a5d4c3b2a1908172635444",
        fileIdx: 0,
        behaviorHints: { filename: "Interstellar.2014.1080p.BluRay.x264.YIFY.mp4" },
        sources: ["tracker:udp://open.stealth.si:80/announce"],
      },
      {
        title: "Interstellar 2014 HDCAM\n👤 40 💾 1.3 GB ⚙️ CamSite",
        infoHash: "2c45f4e2b8e5c1b6e8a5d4c3b2a1908172635445",
        fileIdx: 0,
        behaviorHints: { filename: "Interstellar.2014.HDCAM.mp4" },
        sources: ["tracker:udp://open.stealth.si:80/announce"],
      },
    ]);
    expect(sources.length).toBe(3);
    expect(sources[0].note).toBe("Interstellar.2014.1080p.BluRay.x264.YIFY.mp4");
    expect(sources[0].quality).toBe("1080p");
    expect(sources[sources.length - 1].quality).toBe("CAM");
  });

  it("ranks a lean episode above a bloated one at the same quality", () => {
    const runtimeSeconds = 47 * 60;
    const base = {
      fileIdx: 0,
      sources: ["tracker:udp://open.stealth.si:80/announce"],
    };
    const sources = torrentSources(
      [
        {
          ...base,
          title: "Breaking Bad S01E01 720p x264 WEB-DL\n👤 100 💾 3.2 GB ⚙️ Bloated",
          infoHash: "7a45f4e2b8e5c1b6e8a5d4c3b2a1908172635450",
          behaviorHints: { filename: "Breaking.Bad.S01E01.720p.WEB-DL.x264.Bloated.mp4" },
        },
        {
          ...base,
          title: "Breaking Bad S01E01 720p x264 WEB-DL\n👤 100 💾 620 MB ⚙️ Lean",
          infoHash: "8b45f4e2b8e5c1b6e8a5d4c3b2a1908172635451",
          behaviorHints: { filename: "Breaking.Bad.S01E01.720p.WEB-DL.x264.Lean.mp4" },
        },
      ],
      { runtimeSeconds },
    );
    expect(sources[0].note).toContain("Lean");
    expect(sources[1].note).toContain("Bloated");
  });

  it("prefers a live AVC release over HEVC and dead swarms", () => {
    const sources = torrentSources([
      {
        title: "Breaking Bad S01E01 1080p 10bit BluRay x265 HEVC\n👤 590 💾 928 MB ⚙️ PSA",
        infoHash: "3d45f4e2b8e5c1b6e8a5d4c3b2a1908172635446",
        fileIdx: 0,
        behaviorHints: { filename: "Breaking.Bad.S01E01.Pilot.1080p.x265.HEVC-PSA.mkv" },
        sources: ["tracker:udp://tracker.opentrackr.org:1337/announce"],
      },
      {
        title: "Breaking Bad S01E01 1080p BluRay x265\n👤 116 💾 927 MB ⚙️ RARBG",
        infoHash: "4e45f4e2b8e5c1b6e8a5d4c3b2a1908172635447",
        fileIdx: 0,
        behaviorHints: { filename: "Breaking.Bad.S01E01.1080p.BluRay.x265-RARBG.mp4" },
        sources: ["tracker:udp://open.stealth.si:80/announce"],
      },
      {
        title: "Breaking Bad S01E01 720p BRrip x264\n👤 210 💾 464 MB ⚙️ Sujaidr",
        infoHash: "5f45f4e2b8e5c1b6e8a5d4c3b2a1908172635448",
        fileIdx: 0,
        behaviorHints: { filename: "Breaking Bad s01e01 720p.BRrip.Sujaidr.mkv" },
        sources: ["tracker:udp://open.stealth.si:80/announce"],
      },
      {
        title: "Breaking Bad S01E01 1080p x264 dead\n👤 0 💾 800 MB ⚙️ DeadSite",
        infoHash: "6a45f4e2b8e5c1b6e8a5d4c3b2a1908172635449",
        fileIdx: 0,
        behaviorHints: { filename: "Breaking.Bad.S01E01.1080p.XviD.avi" },
        sources: ["tracker:udp://open.stealth.si:80/announce"],
      },
    ]);
    expect(sources).toHaveLength(4);
    expect(sources[0].quality).toContain("720p");
    expect(sources[sources.length - 1].note).toContain("XviD");
  });

  it("ignores torrent entries without a hash and de-duplicates", () => {
    const sources = torrentSources([
      { name: "no hash", title: "Nothing", url: "https://example.com/a.mp4" },
      {
        infoHash: hash,
        fileIdx: 1,
        behaviorHints: { filename: "Movie.mp4" },
      },
      {
        infoHash: hash,
        fileIdx: 1,
        behaviorHints: { filename: "Movie.mp4" },
      },
    ]);
    expect(sources).toHaveLength(1);
  });

  it("keeps direct HTTP, HLS and DASH streams with their upstream headers", () => {
    const sources = directSources([
      { name: "1080p", url: "https://cdn.example.com/movie.mp4" },
      { name: "Auto", url: "https://cdn.example.com/live/index.m3u8" },
      {
        name: "Sflix • Hindi dub [DASH]\n1080p/720p/480p Auto",
        title: "DASH • 1080p/720p/480p Auto",
        url: "https://cdn.example.com/dash/index_web.mpd",
        behaviorHints: {
          proxyHeaders: {
            request: { Referer: "https://mzfi.me/", "X-MB-Token": "Edge-Cache-Cookie=x" },
          },
        },
      },
      { name: "Broken", url: "ftp://example.com/movie.mp4" },
    ]);
    expect(sources).toHaveLength(3);
    expect(sources[0].kind).toBe("http");
    expect(sources[0].type).toBe("mp4");
    expect(sources[1].type).toBe("hls");
    expect(sources[2].type).toBe("dash");
    expect(sources[2].quality).toBe("1080p");
    expect(sources[2].label).toContain("Hindi dub");
    expect(sources[2].label).not.toContain("\n");
    expect(sources[2].headers).toEqual({
      referer: "https://mzfi.me/",
      "x-mb-token": "Edge-Cache-Cookie=x",
    });
  });

  it("labels quality and languages", () => {
    expect(qualityOf("Movie 2160p UHD")).toBe("4K");
    expect(qualityOf("Movie 720p")).toBe("720p");
    expect(qualityOf("Movie CAM")).toBe("CAM");
    expect(languagesOf("🇬🇧 / HIN")).toBe("HIN");
    expect(languagesOf("no tags")).toBe("");
  });
});

describe("addon manifest helpers", () => {
  it("normalises manifest URLs to their base", () => {
    expect(normalizeAddonUrl("https://v3-cinemeta.strem.io/manifest.json").url).toBe(
      "https://v3-cinemeta.strem.io",
    );
    expect(normalizeAddonUrl("https://v3-cinemeta.strem.io/").url).toBe(
      "https://v3-cinemeta.strem.io",
    );
    expect(() => normalizeAddonUrl("ftp://example.com")).toThrow();
  });

  it("detects resources and parses stored manifests", () => {
    const manifest = parseStoredManifest(
      JSON.stringify({
        id: "com.linvo.cinemeta",
        version: "3.0.14",
        name: "Cinemeta",
        types: ["movie", "series"],
        resources: ["catalog", { name: "meta", types: ["movie"] }],
        catalogs: [{ type: "movie", id: "top" }],
      }),
    );
    expect(manifest).not.toBeNull();
    expect(addonHasResource(manifest!, "catalog")).toBe(true);
    expect(addonHasResource(manifest!, "meta")).toBe(true);
    expect(addonHasResource(manifest!, "stream")).toBe(false);
    expect(parseStoredManifest("{")).toBeNull();
  });
});

describe("byte ranges", () => {
  it("parses closed, open and suffix ranges", () => {
    expect(parseByteRange("bytes=0-1023", 10_000)).toEqual({ start: 0, end: 1023 });
    expect(parseByteRange("bytes=100-", 10_000)).toEqual({ start: 100, end: 9999 });
    expect(parseByteRange("bytes=-500", 10_000)).toEqual({ start: 9500, end: 9999 });
    expect(parseByteRange(null, 10_000)).toBeNull();
  });

  it("rejects unsatisfiable ranges", () => {
    expect(parseByteRange("bytes=10000-", 10_000)).toBe("invalid");
    expect(parseByteRange("bytes=5-1", 10_000)).toBe("invalid");
    expect(parseByteRange("bytes=abc", 10_000)).toBe("invalid");
  });
});
