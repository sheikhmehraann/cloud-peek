import { describe, expect, it } from "vitest";
import { commonsTitle } from "@/lib/providers/wikimedia";
import { qualityLabel, streamsFromAssets } from "@/lib/providers/nasa";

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
