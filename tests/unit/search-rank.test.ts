import { describe, expect, it } from "vitest";
import { rankSearchResults, searchScore } from "@/lib/providers/search-rank";
import type { PublicSummary } from "@/lib/providers/types";

function summary(
  title: string,
  overrides: Partial<PublicSummary> = {},
): PublicSummary {
  return {
    key: `stremio~${title}`,
    provider: { id: "stremio", name: "Worldwide Addons" },
    title,
    type: "movie",
    year: null,
    poster: null,
    rating: null,
    ...overrides,
  };
}

describe("search relevance ranking", () => {
  it("puts an exact title match above spin-offs and older films", () => {
    const ranked = rankSearchResults(
      [
        summary("A Wednesday", { year: 2008, provider: { id: "internet-archive", name: "Internet Archive" } }),
        summary("Breaking Bad", { type: "series", year: 2008, rating: 9.5 }),
        summary("El Camino: A Breaking Bad Movie", { year: 2019, rating: 7.3 }),
        summary("Breaking Bad: Original Minisodes", { type: "series", year: 2009 }),
      ],
      "Breaking Bad",
    );
    expect(ranked[0].title).toBe("Breaking Bad");
    expect(ranked[1].title).toBe("Breaking Bad: Original Minisodes");
  });

  it("de-duplicates the same title from several providers", () => {
    const ranked = rankSearchResults(
      [
        summary("Inception", { year: 2010, provider: { id: "internet-archive", name: "Internet Archive" } }),
        summary("Inception", { year: 2010 }),
      ],
      "Inception",
    );
    expect(ranked).toHaveLength(1);
    expect(ranked[0].provider.id).toBe("stremio");
  });

  it("keeps token matches relevant and prefers the worldwide catalogue", () => {
    const exact = summary("Squid Game", { type: "series", rating: 8 });
    const making = summary("Squid Game: Making Season 2", { rating: 7 });
    const score = searchScore(exact, "Squid Game");
    expect(score).toBeGreaterThan(searchScore(making, "Squid Game"));
    expect(score).toBeGreaterThan(searchScore(summary("Game Night"), "Squid Game"));
  });
});
