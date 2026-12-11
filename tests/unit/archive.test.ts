import { describe, expect, it } from "vitest";
import { parseArchiveItem, sanitizeArchiveQuery } from "@/lib/providers/internet-archive";

type ArchiveMetadataInput = Parameters<typeof parseArchiveItem>[1];

function metadata(
  overrides: Record<string, unknown> = {},
  files: unknown[] = [],
): ArchiveMetadataInput {
  return {
    metadata: {
      title: "Test Feature",
      year: "1954",
      description: "<p>A <b>test</b> film.</p>",
      collection: ["feature_films"],
      subject: ["Drama", "Noir"],
      creator: "Test Studio",
      ...overrides,
    },
    files,
  } as ArchiveMetadataInput;
}

describe("Internet Archive provider", () => {
  it("normalizes a movie and its sidecar subtitle", () => {
    const details = parseArchiveItem(
      "test_movie",
      metadata(
        {},
        [
          { name: "test_movie.mp4", format: "h.264", size: "100000000", height: "720", length: "5400" },
          { name: "test_movie.asr.srt", format: "SubRip", size: "12000" },
          { name: "test_movie.ogv", format: "Ogg Video", size: "80000000" },
          { name: "test_movie_512kb.mp4", format: "512Kb MPEG4", size: "30000000", height: "240" },
        ],
      ),
    );

    expect(details.type).toBe("movie");
    expect(details.title).toBe("Test Feature");
    expect(details.year).toBe(1954);
    expect(details.description).toBe("A test film.");
    expect(details.genres).toEqual(["Drama", "Noir"]);
    expect(details.runtimeMinutes).toBe(90);
    expect(details.streamData).toBeTruthy();
    const encoded = JSON.parse(details.streamData ?? "{}");
    expect(encoded.videos.length).toBe(2);
    expect(encoded.videos[0].name).toBe("test_movie.mp4");
    expect(encoded.subtitles[0].name).toBe("test_movie.asr.srt");
  });

  it("groups duplicate encodes into one episode instead of two", () => {
    const details = parseArchiveItem(
      "get_smart",
      metadata(
        { title: "Get Smart", collection: ["classic_tv"] },
        [
          { name: "Get Smart S01E01 (Mr. Big).mp4", size: "182697479", height: "432", length: "1535" },
          { name: "Get Smart S01E01 (Mr. Big).ia.mp4", size: "159033729", height: "432", length: "1535" },
          {
            name: "Get Smart S01E02 (Diplomat's Daughter).mp4",
            size: "183004204",
            height: "432",
            length: "1521",
          },
          {
            name: "Get Smart S01E03 (School Days).ia.mp4",
            size: "157531702",
            height: "432",
            length: "1522",
          },
        ],
      ),
    );

    expect(details.type).toBe("series");
    expect(details.seasons).toHaveLength(1);
    expect(details.seasons?.[0].episodes).toHaveLength(3);
    expect(details.seasons?.[0].episodes.map((episode) => episode.number)).toEqual([1, 2, 3]);
    expect(details.seasons?.[0].episodes[0].title).toBe("(Mr Big)");
    expect(details.seasons?.[0].episodes[0].streamData).toBeTruthy();
    const encoded = JSON.parse(details.seasons?.[0].episodes[0].streamData ?? "{}");
    expect(encoded.videos).toHaveLength(2);
  });

  it("detects seasons from folder names and 'Season N - Episode' filenames", () => {
    const details = parseArchiveItem(
      "green_acres",
      metadata(
        { title: "Green Acres", collection: ["classic_tv"] },
        [
          {
            name: "Green Acres Season 2/Green Acres - 020 - The Price of Apples.mp4",
            size: "50000000",
            height: "480",
            length: "1500",
          },
          {
            name: "Green Acres Season 2/Green Acres - 031 - Season Opener.mp4",
            size: "50000000",
            height: "480",
            length: "1500",
          },
          {
            name: "Green Acres Season 3/Green Acres - 062 - The Ballad.mp4",
            size: "50000000",
            height: "480",
            length: "1500",
          },
        ],
      ),
    );

    expect(details.seasons?.map((season) => season.number)).toEqual([2, 3]);
    expect(details.seasons?.[0].episodes).toHaveLength(2);
    expect(details.seasons?.[1].episodes).toHaveLength(1);
  });

  it("treats a multi-file feature film as a movie when filenames have no episode markers", () => {
    const details = parseArchiveItem(
      "feature",
      metadata(
        {},
        [
          { name: "feature_1080p.mp4", size: "900000000", height: "1080", length: "6000" },
          { name: "feature_720p.mp4", size: "500000000", height: "720", length: "6000" },
        ],
      ),
    );
    expect(details.type).toBe("movie");
  });

  it("sanitizes Lucene query input", () => {
    expect(sanitizeArchiveQuery('  "night" AND (of:the) living:dead  ')).toBe(
      "night AND of the living dead",
    );
    expect(sanitizeArchiveQuery("x".repeat(400))).toHaveLength(160);
    expect(sanitizeArchiveQuery("a\u0000b")).toBe("a b");
  });
});
