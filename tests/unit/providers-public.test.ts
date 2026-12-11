import { describe, expect, it } from "vitest";
import { commonsTitle } from "@/lib/providers/wikimedia";
import { qualityLabel, streamsFromAssets } from "@/lib/providers/nasa";
import { summaryFromTalk } from "@/lib/providers/ted";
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

describe("community repository directory", () => {
  it("lists unique HTTPS repositories with positive plugin counts", () => {
    expect(SUGGESTED_REPOSITORIES.length).toBeGreaterThan(0);
    const urls = new Set(SUGGESTED_REPOSITORIES.map((entry) => entry.url));
    expect(urls.size).toBe(SUGGESTED_REPOSITORIES.length);
    for (const entry of SUGGESTED_REPOSITORIES) {
      expect(entry.url.startsWith("https://")).toBe(true);
      expect(entry.url.endsWith("/repo.json")).toBe(true);
      expect(entry.name.length).toBeGreaterThan(0);
      expect(entry.pluginCount).toBeGreaterThan(0);
    }
  });
});
