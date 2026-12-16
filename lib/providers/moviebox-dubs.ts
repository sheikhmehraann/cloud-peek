/**
 * Pure parsing/ranking helpers for MovieBox's per-title audio variants.
 *
 * A MovieBox detail response lists every dub as a separate subject
 * (`dubs: [{ subjectId, detailPath, lanCode, lanName, type, original }]`)
 * and each one has its own play endpoint response with different audio
 * languages and resolutions. Kept free of server-only imports so the
 * selection rules can be unit-tested directly.
 */

import { languageLabelFor, normalizeLanguageTag } from "@/lib/playback/preferences";

export interface MovieBoxAudioVariant {
  subjectId: string;
  detailPath: string;
  /** ISO 639-1 code when known. */
  language: string | null;
  /** Display label, e.g. "Hindi" or "Portuguese (Brazil)". */
  label: string;
  /** True for the title's original audio release. */
  original: boolean;
}

export interface MovieBoxMainSubject {
  subjectId: string;
  detailPath: string;
  /** Language implied by the title/corner of the main subject, if any. */
  language?: string | null;
}

export const MAX_MOVIEBOX_AUDIO_VARIANTS = 10;

// MovieBox uses a few non-standard codes for regional dubs.
const REGION_CODES: Record<string, { language: string; label: string }> = {
  ptbr: { language: "pt", label: "Portuguese (Brazil)" },
  "pt-br": { language: "pt", label: "Portuguese (Brazil)" },
  esla: { language: "es", label: "Spanish (Latin America)" },
  "es-la": { language: "es", label: "Spanish (Latin America)" },
  "es-419": { language: "es", label: "Spanish (Latin America)" },
};

// Three-letter ISO 639-2 codes that MovieBox occasionally returns.
const ISO3_CODES: Record<string, string> = {
  eng: "en",
  hin: "hi",
  tam: "ta",
  tel: "te",
  mal: "ml",
  kan: "kn",
  ben: "bn",
  mar: "mr",
  guj: "gu",
  pan: "pa",
  urd: "ur",
  ara: "ar",
  fra: "fr",
  fre: "fr",
  spa: "es",
  rus: "ru",
  por: "pt",
  deu: "de",
  ger: "de",
  ita: "it",
  jpn: "ja",
  kor: "ko",
  zho: "zh",
  chi: "zh",
  ind: "id",
  tha: "th",
  vie: "vi",
  tur: "tr",
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

function cleanName(value: string): string {
  return value
    .replace(/\s+(?:dub|dubbed|sub|subs|subtitle|subtitles|audio)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveLanguage(rawCode: string, rawName: string): { language: string | null; label: string } {
  const code = rawCode.toLowerCase();
  const region = REGION_CODES[code];
  if (region) return region;

  const mappedCode = ISO3_CODES[code] ?? code;
  const fromCode = normalizeLanguageTag(mappedCode);
  const cleaned = cleanName(rawName);
  const fromName = normalizeLanguageTag(cleaned);
  const language = fromCode ?? fromName ?? null;
  if (language) {
    return { language, label: languageLabelFor(language) };
  }
  const fallback = cleaned || rawName;
  return {
    language: null,
    label: fallback ? fallback.charAt(0).toUpperCase() + fallback.slice(1) : "Original audio",
  };
}

function isSubtitleOnly(entry: Record<string, unknown>): boolean {
  if (entry.type === 1 || entry.type === "1") return true;
  const name = `${text(entry.lanName)} ${text(entry.lanCode)}`.toLowerCase();
  if (/\b(?:sub|subs|subtitle|subtitles)\b/.test(name)) return true;
  if (entry.type === undefined || entry.type === null) {
    // Older payloads omit `type`; only trust explicit dub/original wording.
    return !/\b(?:dub|original)\b/.test(name);
  }
  return false;
}

function priority(variant: MovieBoxAudioVariant): number {
  if (variant.original) return 0;
  if (variant.language === "hi") return 1;
  if (variant.language === "en") return 2;
  return 3;
}

/**
 * Turn a raw `dubs` payload from a MovieBox detail response into the list of
 * audio releases whose streams should be queried. Subtitle tracks are skipped,
 * regional codes are normalised, and the original/Hindi/English releases are
 * kept first so the list can be capped without dropping preferred audio.
 */
export function parseMovieBoxAudioVariants(
  raw: unknown,
  main: MovieBoxMainSubject,
  limit = MAX_MOVIEBOX_AUDIO_VARIANTS,
): MovieBoxAudioVariant[] {
  const entries = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const parsed: MovieBoxAudioVariant[] = [];

  for (const item of entries) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    if (isSubtitleOnly(entry)) continue;
    const subjectId = text(entry.subjectId);
    if (!subjectId || subjectId === "0" || seen.has(subjectId)) continue;
    seen.add(subjectId);

    const lanCode = text(entry.lanCode);
    const lanName = text(entry.lanName);
    const original =
      entry.original === true ||
      entry.original === 1 ||
      /^original(?:\s+audio)?$/i.test(lanName) ||
      /\boriginal\s+audio\b/i.test(lanName);

    const detailPath = text(entry.detailPath) || main.detailPath;
    if (original && !lanCode) {
      parsed.push({
        subjectId,
        detailPath,
        language: null,
        label: "Original audio",
        original: true,
      });
      continue;
    }
    const { language, label } = resolveLanguage(lanCode, lanName);
    parsed.push({
      subjectId,
      detailPath,
      language: language === "und" ? null : language,
      label: original && !lanCode && !lanName ? "Original audio" : label,
      original,
    });
  }

  // The searched subject itself must always be playable, even when the detail
  // payload has no dubs list (or omits the main release from it).
  if (!seen.has(main.subjectId)) {
    const language = normalizeLanguageTag(main.language ?? null);
    parsed.unshift({
      subjectId: main.subjectId,
      detailPath: main.detailPath,
      language,
      label: language ? languageLabelFor(language) : "Original audio",
      original: parsed.length === 0,
    });
  }

  const sorted = parsed.sort((a, b) => priority(a) - priority(b));
  return sorted.slice(0, Math.max(1, limit));
}
