import { describe, expect, it } from "vitest";
import {
  candidateTitle,
  detectMovieBoxLanguages,
  queryTitle,
  rankMovieBoxCandidates,
  type MatchableSubject,
} from "@/lib/providers/moviebox-match";

function subject(overrides: Partial<MatchableSubject>): MatchableSubject {
  return {
    subjectId: "1",
    subjectType: 1,
    title: "Untitled",
    releaseDate: "2021-01-01",
    detailPath: "untitled-slug",
    hasResource: true,
    ...overrides,
  };
}

describe("MovieBox title normalisation", () => {
  it("strips release tags, season markers and language words", () => {
    expect(queryTitle("Spider-Man: No Way Home (2021)")).toBe("spider man no way home");
    expect(queryTitle("Arcane Season 2")).toBe("arcane");
    expect(candidateTitle("Spider-Man: No Way Home [Hindi]")).toBe("spider man no way home");
    expect(candidateTitle("Breaking Bad [Hindi] S1-S5")).toBe("breaking bad");
    expect(candidateTitle("Arcane [Hindi] S1")).toBe("arcane");
  });
});

describe("MovieBox candidate ranking", () => {
  it("prefers the Hindi movie release over unrelated Spider-Man titles", () => {
    const results = rankMovieBoxCandidates(
      [
        subject({
          subjectId: "3559038435602089312",
          title: "Spider-Man: No Way Home [Hindi]",
          corner: "Hindi",
          detailPath: "spider-man-no-way-home-hindi-y5aSbvTqUe4",
        }),
        subject({
          subjectId: "8885649156971317408",
          title: "Spider-Man: Far from Home",
          releaseDate: "2019-06-28",
          detailPath: "spider-man-far-from-home",
        }),
        subject({
          subjectId: "578",
          title: "The Amazing Spider-Man",
          releaseDate: "2012-07-03",
          detailPath: "the-amazing-spider-man",
        }),
      ],
      { title: "Spider-Man: No Way Home", year: 2021, type: "movie" },
    );
    expect(results.map((item) => item.subjectId)).toEqual(["3559038435602089312"]);
  });

  it("matches series only against series subjects and keeps the right year", () => {
    const results = rankMovieBoxCandidates(
      [
        subject({
          subjectId: "movie-entry",
          subjectType: 1,
          title: "Breaking Bad [Hindi]",
          detailPath: "breaking-bad-movie",
        }),
        subject({
          subjectId: "1382465867459478920",
          subjectType: 2,
          title: "Breaking Bad [Hindi]",
          releaseDate: "2008-01-20",
          corner: "Hindi",
          detailPath: "breaking-bad-hindi-mz0TdRUH7E1",
        }),
      ],
      { title: "Breaking Bad", year: 2010, type: "series" },
    );
    expect(results).toHaveLength(1);
    expect(results[0].subjectId).toBe("1382465867459478920");
  });

  it("drops unrelated titles and subjects without a resource", () => {
    const results = rankMovieBoxCandidates(
      [
        subject({
          subjectId: "unrelated",
          title: "Shanghai Knights",
          releaseDate: "2003-01-01",
          detailPath: "shanghai-knights",
        }),
        subject({
          subjectId: "empty",
          title: "Shang-Chi and the Legend of the Ten Rings [Hindi]",
          detailPath: "shang-chi-empty",
          hasResource: false,
        }),
        subject({
          subjectId: "7483450801005233712",
          title: "Shang-Chi and the Legend of the Ten Rings [Hindi]",
          corner: "Hindi",
          detailPath: "shang-chi-hindi-EEiIZVBhOU8",
        }),
      ],
      { title: "Shang-Chi and the Legend of the Ten Rings", year: 2021, type: "movie" },
    );
    expect(results.map((item) => item.subjectId)).toEqual(["7483450801005233712"]);
  });

  it("labels Hindi releases from either the title or the corner badge", () => {
    expect(detectMovieBoxLanguages("Spider-Man: No Way Home [Hindi]", "Hindi")).toBe("Hindi");
    expect(detectMovieBoxLanguages("Interstellar", undefined)).toBeUndefined();
  });
});
