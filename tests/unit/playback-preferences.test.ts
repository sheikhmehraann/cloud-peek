import { describe, expect, it } from "vitest";
import {
  DEFAULT_PLAYBACK_PREFERENCES,
  languageMatches,
  normalizeLanguageTag,
  normalizePlaybackPreferences,
  orderSourcesForPreferences,
  orderSubtitlesForPreferences,
  pickAudioTrack,
  pickSubtitle,
  qualityPreferenceFromLabel,
  qualityRank,
  readPlaybackPreferences,
  writePlaybackPreferences,
  type PlaybackPreferences,
  type RankableSource,
} from "@/lib/playback/preferences";

const hindiPreferred: PlaybackPreferences = {
  ...DEFAULT_PLAYBACK_PREFERENCES,
  audioLanguage: "hi",
  quality: "highest",
};

function source(overrides: Partial<RankableSource>) {
  return {
    quality: "480p",
    availability: "ready" as const,
    kind: "http" as const,
    label: "Source",
    ...overrides,
  };
}

describe("playback defaults", () => {
  it("starts Hindi, highest quality and subtitles off", () => {
    expect(DEFAULT_PLAYBACK_PREFERENCES).toEqual({
      audioLanguage: "hi",
      subtitleLanguage: "hi",
      subtitles: "off",
      quality: "highest",
    });
  });

  it("normalizes stored values and ignores junk", () => {
    expect(normalizePlaybackPreferences(null)).toEqual(DEFAULT_PLAYBACK_PREFERENCES);
    expect(
      normalizePlaybackPreferences({
        audioLanguage: "hin",
        subtitleLanguage: "en-IN",
        subtitles: "on",
        quality: "1080p",
      }),
    ).toEqual({
      audioLanguage: "hi",
      subtitleLanguage: "en",
      subtitles: "auto",
      quality: "1080p",
    });
    expect(
      normalizePlaybackPreferences({ audioLanguage: 7, subtitles: "yes", quality: "cinema" }),
    ).toEqual(DEFAULT_PLAYBACK_PREFERENCES);
  });

  it("reads and writes through a storage surface", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    writePlaybackPreferences({ ...DEFAULT_PLAYBACK_PREFERENCES, audioLanguage: "ta" }, storage);
    expect(readPlaybackPreferences(storage).audioLanguage).toBe("ta");
    store.set("cloud-peek.playback.v1", "{not json");
    expect(readPlaybackPreferences(storage)).toEqual(DEFAULT_PLAYBACK_PREFERENCES);
  });
});

describe("language matching", () => {
  it("maps tags, codes and native names to ISO codes", () => {
    expect(normalizeLanguageTag("Hindi")).toBe("hi");
    expect(normalizeLanguageTag("hin")).toBe("hi");
    expect(normalizeLanguageTag("हिन्दी")).toBe("hi");
    expect(normalizeLanguageTag("en-US")).toBe("en");
    expect(normalizeLanguageTag("ENG")).toBe("en");
    expect(normalizeLanguageTag("und")).toBeNull();
    expect(normalizeLanguageTag("")).toBeNull();
  });

  it("matches source notes and manifest labels", () => {
    expect(languageMatches("HIN-ENG 1080p", "hi")).toBe(true);
    expect(languageMatches("Hindi + English", "hi")).toBe(true);
    expect(languageMatches("हिन्दी", "hi")).toBe(true);
    expect(languageMatches("English only", "hi")).toBe(false);
    expect(languageMatches("", "hi")).toBe(false);
  });
});

describe("source ordering", () => {
  it("keeps the direct HTTP source ahead of larger torrents", () => {
    const ordered = orderSourcesForPreferences(
      [
        source({ quality: "1080p", kind: "torrent", languages: "ENG", availability: "ready" }),
        source({ quality: "4K", kind: "torrent", languages: "HIN", availability: "ready" }),
        source({ quality: "480p", kind: "http", languages: "eng" }),
      ],
      hindiPreferred,
    );
    expect(ordered.map((entry) => entry.kind)).toEqual(["http", "torrent", "torrent"]);
    expect(ordered.map((entry) => entry.quality)).toEqual(["480p", "4K", "1080p"]);
  });

  it("prefers Hindi torrents once the direct source is gone", () => {
    const ordered = orderSourcesForPreferences(
      [
        source({ quality: "1080p", kind: "torrent", languages: "ENG", availability: "ready" }),
        source({ quality: "4K", kind: "torrent", languages: "HIN", availability: "ready" }),
      ],
      hindiPreferred,
    );
    expect(ordered.map((entry) => entry.languages)).toEqual(["HIN", "ENG"]);
  });

  it("prefers HTTP when language and quality are equal", () => {
    const ordered = orderSourcesForPreferences(
      [
        source({ quality: "1080p", kind: "torrent", languages: "ENG", availability: "ready" }),
        source({ quality: "1080p", kind: "http", languages: "eng" }),
      ],
      hindiPreferred,
    );
    expect(ordered[0].kind).toBe("http");
  });

  it("prefers Hindi releases within a reliability tier", () => {
    const ordered = orderSourcesForPreferences(
      [
        source({ quality: "1080p", kind: "torrent", languages: "ENG" }),
        source({ quality: "720p", kind: "torrent", languages: "HIN" }),
      ],
      hindiPreferred,
    );
    expect(ordered.map((entry) => entry.languages)).toEqual(["HIN", "ENG"]);
  });

  it("sorts by quality within a tier when no preferred language exists", () => {
    const ordered = orderSourcesForPreferences(
      [
        source({ quality: "480p", languages: "eng" }),
        source({ quality: "1080p", languages: "eng" }),
        source({ quality: "720p", languages: "eng" }),
      ],
      { ...hindiPreferred, audioLanguage: "hi" },
    );
    expect(ordered.map((entry) => entry.quality)).toEqual(["1080p", "720p", "480p"]);
  });

  it("pushes dead swarms to the tail", () => {
    const ordered = orderSourcesForPreferences(
      [
        source({ quality: "4K", kind: "torrent", availability: "dead" }),
        source({ quality: "480p", kind: "torrent", availability: "slow" }),
        source({ quality: "720p", kind: "torrent", availability: "ready" }),
        source({ quality: "480p", kind: "http", availability: "ready" }),
      ],
      hindiPreferred,
    );
    expect(ordered.map((entry) => entry.availability)).toEqual([
      "ready",
      "ready",
      "slow",
      "dead",
    ]);
    expect(ordered[0].kind).toBe("http");
  });

  it("honours an explicit target resolution", () => {
    const ordered = orderSourcesForPreferences(
      [
        source({ quality: "4K" }),
        source({ quality: "1080p" }),
        source({ quality: "480p" }),
      ],
      { ...hindiPreferred, quality: "1080p" },
    );
    expect(ordered[0].quality).toBe("1080p");
  });
});

describe("track selection", () => {
  it("picks Hindi audio and subtitle tracks", () => {
    const audio = [
      { lang: "eng", label: "English" },
      { lang: "hin", label: "Hindi" },
    ];
    expect(pickAudioTrack(audio, "hi")?.label).toBe("Hindi");
    const subtitles = [
      { id: "en", language: "English", label: "English" },
      { id: "hi", language: "हिन्दी", label: "Hindi" },
    ];
    expect(pickSubtitle(subtitles, "hi")?.id).toBe("hi");
    expect(pickSubtitle(subtitles, "ta")).toBeNull();
  });

  it("puts Hindi subtitles first", () => {
    const ordered = orderSubtitlesForPreferences(
      [
        { language: "en", label: "English" },
        { language: "ta", label: "Tamil" },
        { language: "hi", label: "Hindi" },
      ],
      DEFAULT_PLAYBACK_PREFERENCES,
    );
    expect(ordered.map((entry) => entry.language)).toEqual(["hi", "en", "ta"]);
  });
});

describe("quality labels", () => {
  it("ranks releases and maps labels to preferences", () => {
    expect(qualityRank("4K")).toBe(5);
    expect(qualityRank("2160p")).toBe(5);
    expect(qualityRank("1080p")).toBe(4);
    expect(qualityRank("720p")).toBe(3);
    expect(qualityRank("480p")).toBe(2);
    expect(qualityRank("CAM")).toBe(0);
    expect(qualityPreferenceFromLabel("1080p")).toBe("1080p");
    expect(qualityPreferenceFromLabel("4K")).toBe("highest");
    expect(qualityPreferenceFromLabel("CAM")).toBe("auto");
  });
});
