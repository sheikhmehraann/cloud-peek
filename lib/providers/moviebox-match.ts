/**
 * Pure title-matching helpers for MovieBox search results. Kept free of
 * server-only imports so the ranking rules can be unit-tested directly.
 */

export interface MatchableSubject {
  subjectId: string;
  subjectType?: number;
  title: string;
  releaseDate?: string;
  detailPath: string;
  corner?: string;
  hasResource?: boolean;
}

const LANGUAGE_WORDS =
  /\b(?:hindi|tamil|telugu|malayalam|kannada|english|punjabi|bengali|marathi|gujarati|urdu|dual\s*audio|multi\s*audio|multi|dubbed|dub)\b/gi;
const SEASON_SUFFIX = /\b(?:season\s*\d+|s\d+(?:\s*[-–]\s*s\d+)?)\b/gi;

export function normalizeTitle(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function queryTitle(value: string): string {
  return normalizeTitle(
    value
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/\([^)]*\)/g, " ")
      .replace(/\b(?:season\s*\d+|s\d+)\b/gi, " "),
  );
}

export function candidateTitle(value: string): string {
  return normalizeTitle(
    value
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/\([^)]*\)/g, " ")
      .replace(LANGUAGE_WORDS, " ")
      .replace(SEASON_SUFFIX, " "),
  );
}

export function titleScore(query: string, candidate: string): number {
  if (!query || !candidate) return 0;
  if (query === candidate) return 1;
  const queryTokens = new Set(query.split(" ").filter(Boolean));
  const candidateTokens = new Set(candidate.split(" ").filter(Boolean));
  if (queryTokens.size === 0 || candidateTokens.size === 0) return 0;
  let shared = 0;
  for (const token of queryTokens) if (candidateTokens.has(token)) shared++;
  if (shared === 0) return 0;
  const union = queryTokens.size + candidateTokens.size - shared;
  const jaccard = shared / union;
  const smaller = Math.min(queryTokens.size, candidateTokens.size);
  const contained =
    shared === smaller && Math.abs(queryTokens.size - candidateTokens.size) <= 1;
  return contained ? Math.max(jaccard, 0.9) : jaccard;
}

function subjectYear(subject: MatchableSubject): number | null {
  const match = /^(\d{4})/.exec(subject.releaseDate ?? "");
  return match ? Number(match[1]) : null;
}

export function rankMovieBoxCandidates<T extends MatchableSubject>(
  subjects: T[],
  params: { title: string; year?: number | null; type: "movie" | "series" },
  limit = 4,
): T[] {
  const query = queryTitle(params.title);
  if (!query) return [];
  const wantedType = params.type === "series" ? 2 : 1;
  const scored = new Map<string, { subject: T; score: number }>();

  for (const subject of subjects) {
    if (!subject?.subjectId || !subject.detailPath || !subject.title) continue;
    if (subject.subjectType !== wantedType) continue;
    if (subject.hasResource === false) continue;
    const base = candidateTitle(subject.title);
    let score = titleScore(query, base);
    if (score < 0.68) continue;

    const year = subjectYear(subject);
    if (params.year && year) {
      const delta = Math.abs(params.year - year);
      if (delta === 0) score += 0.1;
      else if (delta <= 1) score += 0.03;
      else if (params.type === "movie") score -= 0.4;
      else if (delta > 3) score -= 0.12;
    }
    if (/\bhindi\b/i.test(`${subject.title} ${subject.corner ?? ""}`)) score += 0.12;
    if (/\b(?:dual|multi)\s*audio\b/i.test(subject.title)) score += 0.04;

    const existing = scored.get(subject.subjectId);
    if (!existing || score > existing.score) scored.set(subject.subjectId, { subject, score });
  }

  return [...scored.values()]
    .filter((entry) => entry.score >= 0.68)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.subject);
}

export function detectMovieBoxLanguages(title: string, corner?: string): string | undefined {
  const text = `${title} ${corner ?? ""}`.toLowerCase();
  const found: string[] = [];
  if (/\bhindi\b/.test(text)) found.push("Hindi");
  if (/\bdual\s*audio\b|\bmulti\s*audio\b/.test(text)) found.push("Multi");
  return found.length > 0 ? found.join(" / ") : undefined;
}
