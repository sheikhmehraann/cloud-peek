/**
 * Playback defaults and ordering, shared by the watch page, the player and the
 * settings screen. Kept free of browser and server imports so the same rules
 * decide what an API test sees and what a viewer sees.
 */

export type PlaybackQuality = "highest" | "auto" | "1080p" | "720p" | "480p";
export type SubtitleMode = "off" | "auto";

export interface PlaybackPreferences {
  /** ISO 639-1 code. Hindi is the default audio language. */
  audioLanguage: string;
  /** Language a subtitle should open with when subtitles are enabled. */
  subtitleLanguage: string;
  /** Subtitles start hidden; "auto" opts into the preferred language. */
  subtitles: SubtitleMode;
  /** Highest available by default; "auto" hands the choice back to ABR. */
  quality: PlaybackQuality;
}

export const PLAYBACK_STORAGE_KEY = "cloud-peek.playback.v1";

export const DEFAULT_PLAYBACK_PREFERENCES: PlaybackPreferences = {
  audioLanguage: "hi",
  subtitleLanguage: "hi",
  subtitles: "off",
  quality: "highest",
};

export interface LanguageOption {
  code: string;
  label: string;
  native: string;
}

/**
 * The languages the player offers first. Any other language found in a
 * manifest or source note is still accepted; this list only fixes the order
 * and the names shown in the picker.
 */
export const PLAYBACK_LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: "hi", label: "Hindi", native: "हिन्दी" },
  { code: "en", label: "English", native: "English" },
  { code: "ta", label: "Tamil", native: "தமிழ்" },
  { code: "te", label: "Telugu", native: "తెలుగు" },
  { code: "bn", label: "Bengali", native: "বাংলা" },
  { code: "mr", label: "Marathi", native: "मराठी" },
  { code: "pa", label: "Punjabi", native: "ਪੰਜਾਬੀ" },
  { code: "ml", label: "Malayalam", native: "മലയാളം" },
  { code: "kn", label: "Kannada", native: "ಕನ್ನಡ" },
  { code: "gu", label: "Gujarati", native: "ગુજરાતી" },
  { code: "ur", label: "Urdu", native: "اُردُو" },
  { code: "ar", label: "Arabic", native: "اَلْعَرَبِيَّةُ" },
  { code: "es", label: "Spanish", native: "Español" },
  { code: "fr", label: "French", native: "Français" },
  { code: "de", label: "German", native: "Deutsch" },
  { code: "pt", label: "Portuguese", native: "Português" },
  { code: "ru", label: "Russian", native: "Русский" },
  { code: "ja", label: "Japanese", native: "日本語" },
  { code: "ko", label: "Korean", native: "한국어" },
  { code: "zh", label: "Chinese", native: "中文" },
  { code: "tr", label: "Turkish", native: "Türkçe" },
  { code: "id", label: "Indonesian", native: "Bahasa Indonesia" },
  { code: "th", label: "Thai", native: "ไทย" },
  { code: "vi", label: "Vietnamese", native: "Tiếng Việt" },
  { code: "nl", label: "Dutch", native: "Nederlands" },
  { code: "pl", label: "Polish", native: "Polski" },
  { code: "sv", label: "Swedish", native: "Svenska" },
  { code: "da", label: "Danish", native: "Dansk" },
  { code: "no", label: "Norwegian", native: "Norsk" },
  { code: "fi", label: "Finnish", native: "Suomi" },
  { code: "el", label: "Greek", native: "Ελληνικά" },
  { code: "he", label: "Hebrew", native: "עברית" },
  { code: "sw", label: "Swahili", native: "Kiswahili" },
  { code: "fil", label: "Filipino", native: "Filipino" },
];

export const PLAYBACK_QUALITY_OPTIONS: Array<{
  value: PlaybackQuality;
  label: string;
  note: string;
}> = [
  { value: "highest", label: "Highest", note: "Best resolution the release carries" },
  { value: "auto", label: "Auto", note: "Let the player adapt to the connection" },
  { value: "1080p", label: "1080p", note: "Prefer full HD" },
  { value: "720p", label: "720p", note: "Prefer HD" },
  { value: "480p", label: "480p", note: "Smallest data use" },
];

const LANGUAGE_ALIASES: Record<string, string[]> = {
  hi: ["hi", "hin", "hindi", "हिन्दी", "हिंदी", "hind"],
  en: ["en", "eng", "english", "अंग्रेज़ी", "ingles", "inglés"],
  ta: ["ta", "tam", "tamil", "தமிழ்"],
  te: ["te", "tel", "telugu", "తెలుగు"],
  bn: ["bn", "ben", "bengali", "বাংলা"],
  mr: ["mr", "mar", "marathi", "मराठी"],
  pa: ["pa", "pan", "punjabi", "ਪੰਜਾਬੀ"],
  ml: ["ml", "mal", "malayalam", "മലയാളം"],
  kn: ["kn", "kan", "kannada", "ಕನ್ನಡ"],
  gu: ["gu", "guj", "gujarati", "ગુજરાતી"],
  ur: ["ur", "urd", "urdu", "اُردُو"],
  ar: ["ar", "ara", "arabic", "اَلْعَرَبِيَّةُ"],
  es: ["es", "spa", "spanish", "español", "espanol", "castellano", "latino"],
  fr: ["fr", "fre", "fra", "french", "français", "francais", "truefrench", "vff", "vfq"],
  de: ["de", "ger", "deu", "german", "deutsch"],
  pt: ["pt", "por", "portuguese", "português", "portugues", "dublado", "brazilian"],
  ru: ["ru", "rus", "russian", "русский"],
  ja: ["ja", "jpn", "japanese", "日本語"],
  ko: ["ko", "kor", "korean", "한국어"],
  zh: ["zh", "chi", "zho", "chinese", "中文", "mandarin", "cantonese"],
  tr: ["tr", "tur", "turkish", "türkçe", "turkce"],
  id: ["id", "ind", "indonesian", "bahasa indonesia"],
  th: ["th", "tha", "thai", "ไทย"],
  vi: ["vi", "vie", "vietnamese", "tiếng việt"],
  nl: ["nl", "dut", "nld", "dutch", "nederlands"],
  pl: ["pl", "pol", "polish", "polski"],
  sv: ["sv", "swe", "swedish", "svenska"],
  da: ["da", "dan", "danish", "dansk"],
  no: ["no", "nor", "norwegian", "norsk"],
  fi: ["fi", "fin", "finnish", "suomi"],
  el: ["el", "gre", "ell", "greek", "ελληνικά"],
  he: ["he", "heb", "hebrew", "עברית"],
  sw: ["sw", "swa", "swahili", "kiswahili"],
  fil: ["fil", "tl", "tgl", "filipino", "tagalog"],
  und: [],
};

const ALIAS_TO_CODE = new Map<string, string>();
for (const [code, aliases] of Object.entries(LANGUAGE_ALIASES)) {
  if (code === "und") continue;
  ALIAS_TO_CODE.set(code, code);
  for (const alias of aliases) ALIAS_TO_CODE.set(alias.toLowerCase(), code);
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/_/g, "-");
}

/**
 * Resolve a language tag, display name or native name to an ISO 639-1 code.
 * `hin`, `Hindi`, `हिन्दी` and `hi-IN` all become `hi`.
 */
export function normalizeLanguageTag(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = normalizeToken(value);
  if (!normalized || normalized === "und" || normalized === "unknown") return null;
  const direct = ALIAS_TO_CODE.get(normalized);
  if (direct) return direct;
  const primary = normalized.split("-")[0];
  if (primary === "und" || primary === "unknown") return null;
  return ALIAS_TO_CODE.get(primary) ?? primary;
}

export function languageLabelFor(code: string | null | undefined): string {
  if (!code) return "Original audio";
  const normalized = normalizeLanguageTag(code) ?? code;
  const known = PLAYBACK_LANGUAGE_OPTIONS.find((option) => option.code === normalized);
  if (known) return known.label;
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(normalized) ?? normalized.toUpperCase();
  } catch {
    return normalized.toUpperCase();
  }
}

/** True when a source note, stream title or manifest label names `code`. */
export function languageMatches(value: string | null | undefined, code: string): boolean {
  const target = normalizeLanguageTag(code);
  if (!target || !value) return false;
  const tokens = value
    .split(/[^A-Za-z\u0080-\uFFFF]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (normalizeLanguageTag(value) === target) return true;
  return tokens.some((token) => normalizeLanguageTag(token) === target);
}

export function normalizePlaybackPreferences(value: unknown): PlaybackPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_PLAYBACK_PREFERENCES };
  }
  const record = value as Record<string, unknown>;
  const audioLanguage =
    typeof record.audioLanguage === "string"
      ? normalizeLanguageTag(record.audioLanguage)
      : null;
  const subtitleLanguage =
    typeof record.subtitleLanguage === "string"
      ? normalizeLanguageTag(record.subtitleLanguage)
      : null;
  const subtitles =
    record.subtitles === "auto" || record.subtitles === "on" ? "auto" : "off";
  const quality = PLAYBACK_QUALITY_OPTIONS.some((option) => option.value === record.quality)
    ? (record.quality as PlaybackQuality)
    : DEFAULT_PLAYBACK_PREFERENCES.quality;

  return {
    audioLanguage: audioLanguage ?? DEFAULT_PLAYBACK_PREFERENCES.audioLanguage,
    subtitleLanguage: subtitleLanguage ?? DEFAULT_PLAYBACK_PREFERENCES.subtitleLanguage,
    subtitles,
    quality,
  };
}

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readPlaybackPreferences(storage?: ReadableStorage | null): PlaybackPreferences {
  const store = storage ?? browserStorage();
  if (!store) return { ...DEFAULT_PLAYBACK_PREFERENCES };
  try {
    const raw = store.getItem(PLAYBACK_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PLAYBACK_PREFERENCES };
    return normalizePlaybackPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PLAYBACK_PREFERENCES };
  }
}

export function writePlaybackPreferences(
  preferences: PlaybackPreferences,
  storage?: WritableStorage | null,
): void {
  const store = storage ?? browserStorage();
  if (!store) return;
  try {
    store.setItem(PLAYBACK_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // A full or blocked localStorage must not stop playback.
  }
}

export function qualityRank(quality: string): number {
  const value = quality.trim().toLowerCase();
  if (/^(4k|2160p?|uhd)$/.test(value) || value.startsWith("2160")) return 5;
  if (value.startsWith("1080") || /^fhd$/.test(value)) return 4;
  if (value.startsWith("720") || /^hd$/.test(value)) return 3;
  if (value.startsWith("480") || value.startsWith("576") || value.startsWith("540")) return 2;
  if (/^(cam|ts|tc|screener)$/.test(value)) return 0;
  return 1;
}

export function qualityPreferenceFromLabel(quality: string): PlaybackQuality | null {
  const rank = qualityRank(quality);
  if (rank === 5) return "highest";
  if (rank === 4) return "1080p";
  if (rank === 3) return "720p";
  if (rank === 2) return "480p";
  if (rank <= 1) return "auto";
  return null;
}

export interface RankableSource {
  quality: string;
  languages?: string;
  label?: string;
  note?: string;
  streamTitle?: string;
  availability?: "ready" | "slow" | "unproven" | "dead";
  kind?: "http" | "torrent";
}

function sourceText(source: RankableSource): string {
  return [source.languages, source.streamTitle, source.note, source.label]
    .filter(Boolean)
    .join(" ");
}

export function sourceMatchesLanguage(source: RankableSource, code: string): boolean {
  return languageMatches(sourceText(source), code);
}

/**
 * The direct HTTP source holds the head of the list. It is the one path that
 * never waits on a swarm, and the standing complaint about this player is
 * buffering, not file size. Language and resolution then order the rest, with
 * dead releases at the tail. A viewer who wants a larger torrent can still
 * pick it from Playback settings — every source stays listed.
 */
function sourceTier(source: RankableSource): number {
  if (source.availability === "dead") return 4;
  if (source.kind !== "torrent") return source.availability === "slow" ? 1 : 0;
  if (source.availability === "ready") return 1;
  if (source.availability === "slow") return 2;
  return 3;
}

function sourceKind(source: RankableSource): number {
  return source.kind === "torrent" ? 1 : 0;
}

function qualityScore(quality: string, preference: PlaybackQuality): number {
  const rank = qualityRank(quality);
  if (preference === "highest") return rank * 10;
  if (preference === "auto") return 0;
  const target = qualityRank(preference);
  return 100 - Math.abs(rank - target) * 10 + rank * 0.1;
}

export function orderSourcesForPreferences<T extends RankableSource>(
  sources: T[],
  preferences: PlaybackPreferences,
): T[] {
  const hasPreferredLanguage = sources.some((source) =>
    sourceMatchesLanguage(source, preferences.audioLanguage),
  );

  return sources
    .map((source, index) => ({ source, index }))
    .sort((a, b) => {
      const tierDelta = sourceTier(a.source) - sourceTier(b.source);
      if (tierDelta !== 0) return tierDelta;

      if (hasPreferredLanguage) {
        const languageDelta =
          Number(!sourceMatchesLanguage(a.source, preferences.audioLanguage)) -
          Number(!sourceMatchesLanguage(b.source, preferences.audioLanguage));
        if (languageDelta !== 0) return languageDelta;
      }

      const qualityDelta =
        qualityScore(b.source.quality, preferences.quality) -
        qualityScore(a.source.quality, preferences.quality);
      if (qualityDelta !== 0) return qualityDelta;

      const kindDelta = sourceKind(a.source) - sourceKind(b.source);
      if (kindDelta !== 0) return kindDelta;

      return a.index - b.index;
    })
    .map(({ source }) => source);
}

export interface AudioTrackLike {
  lang?: string | null;
  label?: string | null;
}

export function pickAudioTrack<T extends AudioTrackLike>(
  tracks: T[],
  code: string,
): T | null {
  return (
    tracks.find(
      (track) =>
        languageMatches(track.lang, code) || languageMatches(track.label, code),
    ) ?? null
  );
}

export interface SubtitleLike {
  language: string;
  label?: string;
}

export function pickSubtitle<T extends SubtitleLike>(
  subtitles: T[],
  code: string,
): T | null {
  return (
    subtitles.find(
      (subtitle) =>
        languageMatches(subtitle.language, code) ||
        languageMatches(subtitle.label, code),
    ) ?? null
  );
}

export function orderSubtitlesForPreferences<T extends SubtitleLike>(
  subtitles: T[],
  preferences: PlaybackPreferences,
): T[] {
  const rank = (subtitle: T): number => {
    if (languageMatches(subtitle.language, preferences.subtitleLanguage)) return 0;
    if (languageMatches(subtitle.language, "hi")) return 1;
    if (languageMatches(subtitle.language, "en")) return 2;
    return 3;
  };
  return [...subtitles].sort(
    (a, b) => rank(a) - rank(b) || (a.label ?? "").localeCompare(b.label ?? ""),
  );
}
