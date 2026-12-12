import type { PublicSummary } from "@/lib/providers/types";

function normalizeTitle(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Relevance score for the merged multi-provider result set. Round-robin
 * interleaving buried obvious matches ("Breaking Bad" returned El Camino and
 * archive clips first), which made most titles look missing even though they
 * were present. Exact and prefix title matches win, with a bonus for the
 * worldwide catalogue and for well-rated titles.
 */
export function searchScore(item: PublicSummary, query: string): number {
  const normalizedQuery = normalizeTitle(query);
  const title = normalizeTitle(item.title);
  const tokens = normalizedQuery.split(" ").filter(Boolean);
  let score = 0;

  if (title === normalizedQuery) score += 140;
  else if (title.startsWith(`${normalizedQuery} `)) score += 85;
  else if (title.startsWith(normalizedQuery)) score += 70;
  else if (title.includes(normalizedQuery)) score += 40;
  else {
    const hits = tokens.filter((token) => title.includes(token)).length;
    score += hits * 9;
    if (hits === tokens.length) score += 14;
  }

  if (item.provider.id === "stremio") score += 16;
  else if (item.provider.id === "internet-archive") score += 6;

  if (item.rating) score += Math.min(item.rating, 10) * 0.9;
  score -= Math.min(title.length, 90) * 0.04;
  return score;
}

/** De-duplicate and rank merged search results by relevance. */
export function rankSearchResults(items: PublicSummary[], query: string): PublicSummary[] {
  const indexByKey = new Map<string, number>();
  const unique: PublicSummary[] = [];
  for (const item of items) {
    const key = `${normalizeTitle(item.title)}:${item.type}:${item.year ?? ""}`;
    const existing = indexByKey.get(key);
    if (existing !== undefined) {
      // Keep the better copy of a duplicated title (the worldwide catalogue
      // outranks archive duplicates for the same film).
      if (searchScore(item, query) > searchScore(unique[existing], query)) {
        unique[existing] = item;
      }
      continue;
    }
    indexByKey.set(key, unique.length);
    unique.push(item);
  }
  return unique.sort((a, b) => searchScore(b, query) - searchScore(a, query));
}
