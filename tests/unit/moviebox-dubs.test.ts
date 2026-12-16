import { describe, expect, it } from "vitest";
import { parseMovieBoxAudioVariants } from "@/lib/providers/moviebox-dubs";

describe("MovieBox audio variant parsing", () => {
  it("keeps dubs, skips subtitle tracks and normalises regional codes", () => {
    const variants = parseMovieBoxAudioVariants(
      [
        { subjectId: "10", detailPath: "p-en", lanCode: "en", lanName: "Original Audio", type: 0, original: true },
        { subjectId: "11", detailPath: "p-hi", lanCode: "hi", lanName: "Hindi dub", type: 0 },
        { subjectId: "12", detailPath: "p-fr", lanCode: "fr", lanName: "French dub", type: 0 },
        { subjectId: "13", detailPath: "p-pt", lanCode: "ptbr", lanName: "ptbr dub", type: 0 },
        { subjectId: "14", detailPath: "p-es", lanCode: "esla", lanName: "esla dub", type: 0 },
        { subjectId: "15", detailPath: "p-sub", lanCode: "ar", lanName: "Arabic sub", type: 1 },
        { subjectId: "16", detailPath: "p-zh", lanCode: "zh", lanName: "Chinese subtitles" },
      ],
      { subjectId: "10", detailPath: "p-en", language: "en" },
    );
    expect(variants.map((variant) => variant.subjectId)).toEqual(["10", "11", "12", "13", "14"]);
    expect(variants.find((variant) => variant.subjectId === "10")).toMatchObject({
      original: true,
      language: "en",
      label: "English",
    });
    expect(variants.find((variant) => variant.subjectId === "11")).toMatchObject({
      language: "hi",
      label: "Hindi",
    });
    expect(variants.find((variant) => variant.subjectId === "13")).toMatchObject({
      language: "pt",
      label: "Portuguese (Brazil)",
    });
    expect(variants.find((variant) => variant.subjectId === "14")).toMatchObject({
      language: "es",
      label: "Spanish (Latin America)",
    });
  });

  it("orders original, Hindi and English releases ahead of other dubs and caps the list", () => {
    const many: Array<{
      subjectId: string;
      detailPath: string;
      lanCode: string;
      lanName: string;
      type: number;
      original?: boolean;
    }> = Array.from({ length: 12 }, (_, index) => ({
      subjectId: String(100 + index),
      detailPath: `p-${index}`,
      lanCode: ["nl", "pl", "ru", "fr", "de", "it", "ja", "ko", "tr", "th", "vi", "id"][index],
      lanName: `lang ${index} dub`,
      type: 0,
    }));
    many.push(
      { subjectId: "1", detailPath: "p-hi", lanCode: "hi", lanName: "Hindi dub", type: 0 },
      { subjectId: "2", detailPath: "p-en", lanCode: "en", lanName: "English dub", type: 0 },
      { subjectId: "3", detailPath: "p-orig", lanCode: "en", lanName: "Original Audio", type: 0, original: true },
    );
    const variants = parseMovieBoxAudioVariants(many, { subjectId: "3", detailPath: "p-orig" });
    expect(variants).toHaveLength(10);
    expect(variants.slice(0, 3).map((variant) => variant.subjectId)).toEqual(["3", "1", "2"]);
    expect(variants[0].original).toBe(true);
  });

  it("always includes the main subject when the dubs list is empty", () => {
    expect(parseMovieBoxAudioVariants([], { subjectId: "77", detailPath: "main", language: "hi" })).toEqual([
      {
        subjectId: "77",
        detailPath: "main",
        language: "hi",
        label: "Hindi",
        original: true,
      },
    ]);
    expect(parseMovieBoxAudioVariants(undefined, { subjectId: "78", detailPath: "main" })).toEqual([
      {
        subjectId: "78",
        detailPath: "main",
        language: null,
        label: "Original audio",
        original: true,
      },
    ]);
  });

  it("falls back to the main subject when the dubs list omits it", () => {
    const variants = parseMovieBoxAudioVariants(
      [{ subjectId: "200", detailPath: "p-fr", lanCode: "fr", lanName: "French dub", type: 0 }],
      { subjectId: "50", detailPath: "main", language: "en" },
    );
    expect(variants.map((variant) => variant.subjectId)).toEqual(["50", "200"]);
    expect(variants[0]).toMatchObject({ subjectId: "50", detailPath: "main", language: "en" });
  });

  it("ignores malformed entries and duplicates", () => {
    const variants = parseMovieBoxAudioVariants(
      [
        null,
        "nope",
        { subjectId: "", lanCode: "fr", lanName: "French dub", type: 0 },
        { subjectId: "0", lanCode: "fr", lanName: "French dub", type: 0 },
        { subjectId: "9", lanCode: "hi", lanName: "Hindi dub", type: 0 },
        { subjectId: "9", lanCode: "hi", lanName: "Hindi dub", type: 0 },
      ],
      { subjectId: "9", detailPath: "main" },
    );
    expect(variants).toHaveLength(1);
    expect(variants[0].subjectId).toBe("9");
  });
});
