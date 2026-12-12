import { describe, expect, it } from "vitest";
import { commonsTitle } from "@/lib/providers/wikimedia";
import { qualityLabel, streamsFromAssets } from "@/lib/providers/nasa";
import { summaryFromTalk } from "@/lib/providers/ted";
import {
  appleSummary,
  decodeAppleItem,
  encodeAppleItem,
  parseAppleRssEntry,
  parseAppleSearchResult,
} from "@/lib/providers/apple-tv";
import { SUGGESTED_REPOSITORIES } from "@/lib/plugins/directory";

describe("Wikimedia Commons parsing", () => {
  it("cleans file titles into display titles", () => {
    expect(commonsTitle("File:Alice_In_Wonderland_(1903)_-_Public_Domain_Silent_Fantasy.webm")).toBe(
      "Alice In Wonderland (1903) - Public Domain Silent Fantasy",
    );
    expect(commonsTitle("File:Charlie Chaplin - The Kid (1921).ogv")).toBe(
      "Charlie Chaplin - The Kid (1921)",
    );
  });
});

describe("NASA asset parsing", () => {
  const base = "https://images-assets.nasa.gov/video/ARTEMIS/ARTEMIS";

  it("labels asset sizes", () => {
    expect(qualityLabel(`${base}~orig.mp4`)).toBe("Original");
    expect(qualityLabel(`${base}~large.mp4`)).toBe("Large");
    expect(qualityLabel(`${base}~medium.mp4`)).toBe("Medium");
    expect(qualityLabel(`${base}~mobile.mp4`)).toBe("Mobile");
    expect(qualityLabel(`${base}.mp4`)).toBe("Source");
  });

  it("keeps real mp4 assets, upgrades http, drops previews and duplicates", () => {
    const streams = streamsFromAssets("ARTEMIS", [
      `http://images-assets.nasa.gov/video/ARTEMIS/ARTEMIS~orig.mp4`,
      `${base}~large.mp4`,
      `${base}~preview.mp4`,
      `${base}~orig.mp4`,
      `${base}.srt`,
    ]);
    expect(streams.sources).toHaveLength(2);
    expect(streams.sources[0].url.startsWith("https://")).toBe(true);
    expect(streams.sources.map((source) => source.quality)).toEqual(["Original", "Large"]);
    expect(streams.subtitles).toHaveLength(1);
    expect(streams.subtitles[0].language).toBe("en");
  });

  it("builds unique ids for long asset names", () => {
    const streams = streamsFromAssets("NDTV000908_Apollo_Digest_Series_Spacecraft for Apollo", [
      `${base}~orig.mp4`,
      `${base}~large.mp4`,
    ]);
    expect(new Set(streams.sources.map((source) => source.id)).size).toBe(streams.sources.length);
  });
});

describe("TED parsing", () => {
  it("maps a search talk to a media summary", () => {
    const summary = summaryFromTalk({
      __typename: "SearchTalk",
      slug: "apollo_robbins_the_art_of_misdirection",
      title: "The art of misdirection",
      description: "<p>Hailed as the greatest pickpocket in the world.</p>",
      thumbnailUrl: "https://talkstar-photos.s3.amazonaws.com/uploads/apollo-1350x675.jpg",
      durationSeconds: 510,
      publishedAt: "2013-09-13T15:02:39.000Z",
    });
    expect(summary).toMatchObject({
      itemId: "apollo_robbins_the_art_of_misdirection",
      title: "The art of misdirection",
      type: "movie",
      year: 2013,
      poster: "https://talkstar-photos.s3.amazonaws.com/uploads/apollo-1350x675.jpg",
    });
    expect(summary?.description).toBe("Hailed as the greatest pickpocket in the world.");
  });

  it("prefers a 16x9 image and rejects talks without a slug", () => {
    const summary = summaryFromTalk({
      slug: "sample_talk",
      title: "Sample",
      primaryImageSet: [
        { url: "https://pi.tedcdn.com/portrait.jpg", aspectRatioName: "4x3" },
        { url: "https://pi.tedcdn.com/wide.jpg", aspectRatioName: "16x9" },
      ],
    });
    expect(summary?.poster).toBe("https://pi.tedcdn.com/wide.jpg");
    expect(summaryFromTalk({ title: "No slug" })).toBeNull();
  });
});

describe("Apple TV storefront parsing", () => {
  it("parses a top-movie RSS entry with its official preview", () => {
    const item = parseAppleRssEntry({
      "im:name": { label: "The Odyssey (2026)" },
      "im:image": [{ label: "https://is1-ssl.mzstatic.com/image/thumb/x/100x150bb.png" }],
      summary: { label: "Christopher Nolan brings Homer's saga to the screen." },
      id: {
        label: "https://itunes.apple.com/in/movie/the-odyssey-2026/id6822007631?uo=2",
      },
      link: [
        {
          attributes: {
            rel: "enclosure",
            type: "video/x-m4v",
            "im:assetType": "preview",
            href: "https://video-ssl.itunes.apple.com/itunes-assets/Video211/preview.m4v",
          },
          "im:duration": { label: "148051.0" },
        },
      ],
      "im:artist": { label: "Christopher Nolan" },
      category: { attributes: { term: "Action & Adventure" } },
      "im:releaseDate": { label: "2026-07-17T00:00:00-07:00" },
    });

    expect(item).not.toBeNull();
    expect(item?.id).toBe("6822007631");
    expect(item?.kind).toBe("movie");
    expect(item?.title).toBe("The Odyssey");
    expect(item?.year).toBe(2026);
    expect(item?.previewUrl).toContain("preview.m4v");
    expect(item?.durationSeconds).toBe(148);
    expect(item?.poster).toContain("600x600bb.jpg");
    expect(item?.storeUrl).toContain("apple.com/in/movie");
  });

  it("parses a top-TV-episode entry into a series item", () => {
    const item = parseAppleRssEntry({
      "im:name": { label: "Un-Happy Hour" },
      "im:image": [{ label: "https://is1-ssl.mzstatic.com/image/thumb/y/100x100bb.png" }],
      summary: { label: "A girls' night out turns tense." },
      id: {
        label:
          "https://itunes.apple.com/us/tv-show/un-happy-hour/id1861842268?i=6816294490&uo=2",
      },
      "im:collection": {
        "im:name": { label: "Tyler Perry's Sistas, Season 10" },
      },
      link: [
        {
          attributes: {
            rel: "enclosure",
            type: "video/x-m4v",
            "im:assetType": "preview",
            href: "https://video-ssl.itunes.apple.com/itunes-assets/Video211/tv.m4v",
          },
        },
      ],
      "im:artist": { label: "Tyler Perry's Sistas" },
      "im:releaseDate": { label: "2026-12-09T00:00:00-07:00" },
    });

    expect(item?.kind).toBe("episode");
    expect(item?.id).toBe("6816294490");
    expect(item?.show).toBe("Tyler Perry's Sistas");
    expect(item?.season).toBe(10);
    const summary = appleSummary(item!);
    expect(summary.type).toBe("series");
    expect(summary.title).toBe("Tyler Perry's Sistas");
  });

  it("parses iTunes search results and filters non-video kinds", () => {
    const movie = parseAppleSearchResult({
      kind: "feature-movie",
      trackId: 6822007631,
      trackName: "The Odyssey",
      artistName: "Christopher Nolan",
      primaryGenreName: "Action & Adventure",
      artworkUrl100: "https://is1-ssl.mzstatic.com/image/thumb/z/100x150bb.png",
      previewUrl: "https://video-ssl.itunes.apple.com/itunes-assets/Video211/search.m4v",
      trackViewUrl: "https://itunes.apple.com/us/movie/the-odyssey/id6822007631?uo=2",
      releaseDate: "2026-07-17T07:00:00Z",
      trackTimeMillis: 9_480_000,
    });
    expect(movie?.kind).toBe("movie");
    expect(movie?.year).toBe(2026);

    expect(
      parseAppleSearchResult({
        kind: "song",
        trackId: 1,
        trackName: "Not a film",
        previewUrl: "https://example.com/audio.m4a",
      }),
    ).toBeNull();
    expect(
      parseAppleSearchResult({
        kind: "feature-movie",
        trackId: 2,
        trackName: "No preview",
      }),
    ).toBeNull();
  });

  it("round-trips stateless item ids and keeps them under the media-id limit", () => {
    const long = "x".repeat(4000);
    const item = {
      id: "123",
      kind: "movie" as const,
      title: "Long description test",
      show: null,
      season: null,
      year: 2026,
      poster: null,
      description: long,
      genres: ["Drama"],
      creator: "Someone",
      durationSeconds: 120,
      previewUrl: "https://video-ssl.itunes.apple.com/a.m4v",
      storeUrl: "https://itunes.apple.com/us/movie/x/id123",
    };
    const encoded = encodeAppleItem(item);
    expect(encoded.length).toBeLessThan(3000);
    const decoded = decodeAppleItem(encoded);
    expect(decoded?.id).toBe("123");
    expect(decoded?.description?.length).toBeLessThanOrEqual(420);
    expect(decodeAppleItem("nope")).toBeNull();
  });
});

describe("community repository directory", () => {
  it("lists unique HTTPS repositories with positive plugin counts", () => {
    expect(SUGGESTED_REPOSITORIES.length).toBeGreaterThan(0);
    const urls = new Set(SUGGESTED_REPOSITORIES.map((entry) => entry.url));
    expect(urls.size).toBe(SUGGESTED_REPOSITORIES.length);
    for (const entry of SUGGESTED_REPOSITORIES) {
      expect(entry.url.startsWith("https://")).toBe(true);
      expect(entry.url.endsWith(".json")).toBe(true);
      expect(entry.name.length).toBeGreaterThan(0);
      expect(entry.pluginCount).toBeGreaterThan(0);
    }
  });
});
