"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  Heart,
  LoaderCircle,
  Play,
  RefreshCw,
  Star,
  Tv,
  TriangleAlert,
  Users,
} from "lucide-react";
import { api, ApiError, jsonBody } from "@/lib/client/api";
import type {
  FavoriteEntry,
  LibraryData,
  PlaybackData,
  PublicSeason,
} from "@/lib/client/types";
import { VideoPlayer } from "@/components/player/VideoPlayer";
import { Poster } from "@/components/media/Poster";
import { useToast } from "@/components/ui/ToastProvider";
import { usePlaybackPreferences } from "@/lib/client/usePlaybackPreferences";
import { PLAYBACK_LANGUAGE_OPTIONS, PLAYBACK_QUALITY_OPTIONS } from "@/lib/playback/preferences";
import { formatRuntime, languageLabel } from "@/lib/format";
import { cn } from "@/lib/cn";

function parsePositive(value: string | null): number | null {
  if (!value) return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : null;
}

function historyBody(
  data: PlaybackData,
  position: number,
  duration: number,
): Record<string, unknown> {
  return {
    mediaKey: data.media.key,
    title: data.media.title,
    type: data.media.type,
    poster: data.media.poster,
    providerId: data.media.provider.id,
    providerName: data.media.provider.name,
    season: data.episode?.season ?? 0,
    episode: data.episode?.number ?? 0,
    episodeTitle: data.episode?.title ?? null,
    position: Math.max(0, position),
    duration: Math.max(0, duration),
  };
}

function currentEpisodeLabel(data: PlaybackData): string {
  if (!data.episode) return data.media.title;
  return `S${data.episode.season} · E${data.episode.number} · ${data.episode.title}`;
}

function seasonLabel(season: PublicSeason): string {
  return `Season ${season.number}`;
}

export function WatchClient({ mediaKey }: { mediaKey: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const seasonParam = parsePositive(searchParams.get("season"));
  const episodeParam = parsePositive(searchParams.get("episode"));
  const { preferences, update: updatePreferences } = usePlaybackPreferences();

  const [data, setData] = useState<PlaybackData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; status: number } | null>(null);
  const [favorite, setFavorite] = useState(false);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState(1);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  // The player memoizes its ranked source list on this prop. Rebuilding the
  // array on every render of this page (a menu closing, a preference saved)
  // used to look like a new source list and re-attached the media element,
  // which dropped playback back to zero mid-film.
  const playerSources = useMemo(() => data?.sources.slice(0, 48) ?? [], [data]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ key: mediaKey });
      if (seasonParam !== null) params.set("season", String(seasonParam));
      if (episodeParam !== null) params.set("episode", String(episodeParam));
      const playback = await api<PlaybackData>(`/api/streams?${params.toString()}`);
      setData(playback);
      setSelectedSeason(playback.episode?.season ?? playback.media.seasons?.[0]?.number ?? 1);
    } catch (loadError) {
      setError({
        message:
          loadError instanceof ApiError
            ? loadError.message
            : "This title could not be prepared for playback.",
        status: loadError instanceof ApiError ? loadError.status : 500,
      });
    } finally {
      setLoading(false);
    }
  }, [episodeParam, mediaKey, seasonParam]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    api<LibraryData>("/api/library")
      .then((library) => {
        if (cancelled) return;
        setFavorite(library.favorites.some((entry) => entry.mediaKey === mediaKey));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [mediaKey]);

  const saveProgress = useCallback(
    (position: number, duration: number) => {
      if (!data) return;
      const body = jsonBody(historyBody(data, position, duration));
      saveQueue.current = saveQueue.current
        .then(() =>
          api("/api/library/history", { method: "PUT", body, timeoutMs: 20_000 }).then(
            () => undefined,
          ),
        )
        .catch((saveError) => {
          console.warn("[cloud-peek] progress save failed", saveError);
        });
    },
    [data],
  );

  const onEnded = useCallback(
    (position: number, duration: number) => {
      if (!data) return;
      saveProgress(position, duration);
      if (data.nextEpisode) {
        toast(
          `Up next: S${data.nextEpisode.season} E${data.nextEpisode.number} · ${data.nextEpisode.title}`,
          "info",
        );
      }
    },
    [data, saveProgress, toast],
  );

  const goToNextEpisode = useCallback(() => {
    if (!data?.nextEpisode) return;
    const params = new URLSearchParams({
      season: String(data.nextEpisode.season),
      episode: String(data.nextEpisode.number),
    });
    router.push(`/watch/${encodeURIComponent(mediaKey)}?${params.toString()}`);
  }, [data, mediaKey, router]);

  function goToEpisode(season: number, episode: number) {
    const params = new URLSearchParams({ season: String(season), episode: String(episode) });
    router.replace(`/watch/${encodeURIComponent(mediaKey)}?${params.toString()}`, {
      scroll: false,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function toggleFavorite() {
    if (!data || favoriteBusy) return;
    setFavoriteBusy(true);
    try {
      if (favorite) {
        await api(`/api/library/favorites?key=${encodeURIComponent(data.media.key)}`, {
          method: "DELETE",
        });
        setFavorite(false);
        toast("Removed from favourites", "info");
      } else {
        const body: Omit<FavoriteEntry, "id" | "createdAt"> = {
          mediaKey: data.media.key,
          title: data.media.title,
          type: data.media.type,
          poster: data.media.poster ?? null,
          providerId: data.media.provider.id,
          providerName: data.media.provider.name,
          year: data.media.year ?? null,
        };
        await api("/api/library/favorites", {
          method: "POST",
          body: jsonBody(body),
        });
        setFavorite(true);
        toast("Added to favourites", "success");
      }
    } catch (favoriteError) {
      toast(
        favoriteError instanceof ApiError ? favoriteError.message : "Could not update favourites",
        "error",
      );
    } finally {
      setFavoriteBusy(false);
    }
  }

  const season = useMemo(() => {
    if (!data?.media.seasons || data.media.seasons.length === 0) return null;
    return (
      data.media.seasons.find((entry) => entry.number === selectedSeason) ??
      data.media.seasons[0]
    );
  }, [data, selectedSeason]);

  if (loading && !data) {
    return (
      <div className="mx-auto w-full max-w-[1700px] px-[var(--page-gutter)] pb-20 pt-6">
        <div className="skeleton h-3 w-28 rounded" />
        <div className="skeleton mt-4 aspect-video w-full rounded-xl" />
        <div className="mt-9 grid gap-10 lg:grid-cols-[minmax(0,1fr)_370px]">
          <div className="space-y-4">
            <div className="skeleton h-3 w-24 rounded" />
            <div className="skeleton h-14 w-2/3 rounded-xl" />
            <div className="skeleton h-3.5 w-1/2 rounded" />
            <div className="skeleton h-28 w-full rounded-xl" />
          </div>
          <div className="skeleton hidden h-80 rounded-xl lg:block" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto flex min-h-[64vh] max-w-lg flex-col items-center justify-center px-6 text-center">
        <span className="grid size-14 place-items-center rounded-2xl border border-red-400/20 bg-red-500/10 text-red-300">
          <TriangleAlert className="size-6" />
        </span>
        <h1 className="display mt-5 text-3xl text-[#f6f0e3]">
          {error.status === 404 ? "Title not found" : "Could not start playback"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-mist">{error.message}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => void load()} className="btn-primary h-11 px-5">
            <RefreshCw className="size-4" />
            Try again
          </button>
          <Link href="/providers" className="btn-glass h-11 px-5">
            Check providers
          </Link>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const media = data.media;
  const hasSeasons = !!data.media.seasons && data.media.seasons.length > 0;
  const resumeAt = data.progress && !data.progress.completed ? data.progress.position : 0;
  const audioLanguage =
    PLAYBACK_LANGUAGE_OPTIONS.find((option) => option.code === preferences.audioLanguage)?.label ??
    languageLabel(preferences.audioLanguage);
  const qualityLabel =
    PLAYBACK_QUALITY_OPTIONS.find((option) => option.value === preferences.quality)?.label ??
    "Highest";

  return (
    <div className="mx-auto w-full max-w-[1700px] px-[var(--page-gutter)] pb-20 pt-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/search?q=${encodeURIComponent(media.title)}`}
          className="btn-ghost min-h-9 -ml-1 px-2"
        >
          <ArrowLeft className="size-3.5" />
          Back to search
        </Link>
        <div className="flex items-center gap-2">
          <span className="hidden sm:block">
            <span className="chip">{media.provider.name}</span>
          </span>
          <button
            type="button"
            onClick={() => void toggleFavorite()}
            disabled={favoriteBusy}
            className={cn(
              "glass-soft inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[0.8rem] font-medium transition disabled:opacity-50",
              favorite
                ? "border-accent/45 bg-accent/12 text-accent-soft"
                : "text-mist hover:border-accent/35 hover:text-white",
            )}
            aria-pressed={favorite}
          >
            {favoriteBusy ? (
              <LoaderCircle className="size-3.5 spinner" />
            ) : favorite ? (
              <Check className="size-3.5" />
            ) : (
              <Heart className="size-3.5" />
            )}
            {favorite ? "In favourites" : "Favourite"}
          </button>
        </div>
      </div>

      <div className="poster-frame relative overflow-hidden border border-white/[0.12] bg-black shadow-[0_40px_120px_-50px_rgba(0,0,0,0.95),0_0_90px_-54px_rgba(233,180,76,0.3)]">
        <VideoPlayer
          key={`${media.key}-${data.episode?.season ?? 0}-${data.episode?.number ?? 0}-${data.sources.map((source) => source.id).join("-")}`}
          sources={playerSources}
          subtitles={data.subtitles}
          poster={media.backdrop ?? media.poster}
          title={data.episode ? `${media.title} — ${currentEpisodeLabel(data)}` : media.title}
          startPosition={resumeAt}
          preferences={preferences}
          onPreferencesChange={updatePreferences}
          nextLabel={
            data.nextEpisode
              ? `Next: S${data.nextEpisode.season} E${data.nextEpisode.number}`
              : null
          }
          onProgress={saveProgress}
          onPause={saveProgress}
          onEnded={onEnded}
          onNext={goToNextEpisode}
        />
      </div>

      <div className="glass-soft mono mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-3.5 py-2.5 text-[0.66rem] uppercase tracking-[0.1em] text-mist/75">
        <span className="flex items-center gap-1.5 text-[#f0e9db]">
          <span className="size-1.5 rounded-full bg-accent shadow-[0_0_8px_rgba(233,180,76,0.8)]" />
          {data.sources.length} source{data.sources.length === 1 ? "" : "s"} ranked
        </span>
        <span aria-hidden="true" className="hidden h-3 w-px bg-white/15 sm:block" />
        <span className="text-accent-soft/85">
          {audioLanguage} preferred · {qualityLabel} · Subtitles{" "}
          {preferences.subtitles === "off" ? "off" : "auto"}
        </span>
        <span aria-hidden="true" className="hidden h-3 w-px bg-white/15 md:block" />
        <span className="hidden sm:inline">Signed proxy</span>
        <span className="ml-auto hidden items-center gap-2 text-mist/55 xl:flex">
          <kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5">Space</kbd>
          play
          <kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5">← →</kbd>
          seek
          <kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5">C</kbd>
          subtitles
          <kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5">F</kbd>
          fullscreen
        </span>
      </div>

      <div className="mt-9 grid gap-10 lg:grid-cols-[minmax(0,1fr)_370px] lg:gap-14">
        <section id="details" className="min-w-0">
          <p className="eyebrow eyebrow-accent">
            {data.episode
              ? `S${data.episode.season} · E${data.episode.number}`
              : media.type === "series"
                ? "Series"
                : "Feature film"}
          </p>
          <h1 className="display mt-2 text-balance text-[clamp(2.2rem,4.4vw,3.8rem)] text-[#f6f0e3]">
            {media.title}
          </h1>

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-mist">
            {media.year && (
              <span className="mono flex items-center gap-1.5 text-[0.68rem] tracking-[0.08em]">
                <CalendarDays className="size-3.5 text-mist/60" />
                {media.year}
              </span>
            )}
            {formatRuntime(media.runtimeMinutes) && (
              <span className="mono flex items-center gap-1.5 text-[0.68rem] tracking-[0.08em]">
                <Clock3 className="size-3.5 text-mist/60" />
                {formatRuntime(media.runtimeMinutes)}
              </span>
            )}
            {media.rating && (
              <span className="rating-pill gap-1">
                <Star className="size-3 fill-accent text-accent" />
                {media.rating.toFixed(1)}
              </span>
            )}
            <span className="mono flex items-center gap-1.5 text-[0.68rem] tracking-[0.08em]">
              <Tv className="size-3.5 text-mist/60" />
              {media.provider.name}
            </span>
          </div>

          {(media.genres?.length ?? 0) > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {media.genres?.map((genre) => (
                <Link
                  key={genre}
                  href={`/search?q=${encodeURIComponent(genre)}`}
                  className="chip min-h-8 px-3 py-1.5 text-[0.68rem] transition hover:border-accent/45 hover:text-accent-soft"
                >
                  {genre}
                </Link>
              ))}
            </div>
          )}

          <p className="mt-6 max-w-3xl whitespace-pre-line text-[0.95rem] leading-7 text-[#e9e1d2]/85">
            {media.description || "No synopsis was supplied by this provider."}
          </p>

          {(media.cast?.length ?? 0) > 0 && (
            <div className="mt-8 border-t border-white/[0.08] pt-5">
              <p className="eyebrow flex items-center gap-2">
                <Users className="size-3.5 text-accent/80" />
                Cast &amp; crew
              </p>
              <p className="mt-2.5 max-w-3xl text-[0.82rem] leading-6 text-mist/90">
                {media.cast?.slice(0, 12).join(" · ")}
              </p>
            </div>
          )}

          {data.subtitles.length > 0 && (
            <p className="mono mt-6 flex items-start gap-2 text-[0.68rem] uppercase leading-5 tracking-[0.08em] text-mist/60">
              <span className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 text-mist/85">
                Subtitles
              </span>
              <span>
                {[...new Set(data.subtitles.map((subtitle) => languageLabel(subtitle.language)))].join(
                  " · ",
                )}
              </span>
            </p>
          )}

          {data.nextEpisode && (
            <div className="glass-card glass-sheen mt-8 flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div className="min-w-0">
                <p className="eyebrow eyebrow-accent">Up next</p>
                <p className="mt-1.5 text-sm font-medium text-[#f0e9db]">
                  S{data.nextEpisode.season} E{data.nextEpisode.number} ·{" "}
                  {data.nextEpisode.title}
                </p>
              </div>
              <button
                type="button"
                onClick={goToNextEpisode}
                className="btn-primary h-10 shrink-0 px-4 text-xs"
              >
                <Play className="size-3.5 fill-current" />
                Play next
              </button>
            </div>
          )}
        </section>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          {hasSeasons && season ? (
            <div className="glass-card glass-sheen overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-4">
                <div>
                  <p className="eyebrow">Episodes</p>
                  <p className="mt-1 text-sm font-medium text-[#f0e9db]">
                    {seasonLabel(season)}
                  </p>
                </div>
                <div className="relative">
                  <select
                    value={season.number}
                    onChange={(event) => {
                      const nextSeason = Number(event.target.value);
                      setSelectedSeason(nextSeason);
                      const target =
                        data.media.seasons?.find((entry) => entry.number === nextSeason)
                          ?.episodes[0];
                      if (target) goToEpisode(nextSeason, target.number);
                    }}
                    className="mono h-9 appearance-none rounded-full border border-white/15 bg-white/[0.05] pl-3.5 pr-9 text-[0.68rem] uppercase tracking-[0.08em] text-[#f0e9db] outline-none transition hover:border-white/25 focus:border-accent/50"
                    aria-label="Choose season"
                  >
                    {data.media.seasons?.map((entry) => (
                      <option key={entry.number} value={entry.number}>
                        {seasonLabel(entry)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-3.5 -translate-y-1/2 text-mist" />
                </div>
              </div>
              <div className="no-scrollbar max-h-[560px] overflow-y-auto p-2">
                {season.episodes.map((episode) => {
                  const active =
                    data.episode?.season === episode.season &&
                    data.episode?.number === episode.number;
                  return (
                    <button
                      key={`${episode.season}-${episode.number}`}
                      type="button"
                      onClick={() => goToEpisode(episode.season, episode.number)}
                      aria-current={active ? "true" : undefined}
                      className={cn(
                        "group flex w-full items-center gap-3 rounded-xl border p-2 text-left transition",
                        active
                          ? "border-accent/35 bg-accent/[0.09] shadow-[inset_0_1px_0_rgba(255,233,194,0.08)]"
                          : "border-transparent hover:border-white/10 hover:bg-white/[0.045]",
                      )}
                    >
                      <span className="poster-frame relative aspect-video w-24 shrink-0 overflow-hidden border border-white/[0.08] bg-black">
                        <Poster
                          src={episode.poster ?? media.poster}
                          title={episode.title}
                          className="absolute inset-0"
                          sizes="96px"
                        />
                        <span
                          className={cn(
                            "absolute inset-0 grid place-items-center transition",
                            active ? "bg-black/35" : "bg-black/20 group-hover:bg-black/35",
                          )}
                        >
                          {active ? (
                            <span className="flex h-5 items-end gap-[3px]">
                              <span className="h-2.5 w-[3px] animate-pulse rounded-full bg-accent" />
                              <span className="h-4 w-[3px] animate-pulse rounded-full bg-accent [animation-delay:150ms]" />
                              <span className="h-3 w-[3px] animate-pulse rounded-full bg-accent [animation-delay:300ms]" />
                            </span>
                          ) : (
                            <span className="grid size-8 place-items-center rounded-full bg-white/90 text-[#14110c] opacity-0 transition group-hover:opacity-100">
                              <Play className="ml-0.5 size-3.5 fill-current" />
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="mono block text-[0.66rem] uppercase tracking-[0.12em] text-mist/60">
                          Episode {String(episode.number).padStart(2, "0")}
                        </span>
                        <span className="mt-1 line-clamp-2 text-[0.82rem] font-medium leading-5 text-[#f0e9db]/95">
                          {episode.title}
                        </span>
                        {episode.durationSeconds && (
                          <span className="mono mt-1.5 flex items-center gap-1.5 text-[0.66rem] text-mist/60">
                            <Clock3 className="size-3" />
                            {formatRuntime(Math.round(episode.durationSeconds / 60))}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="glass-card glass-sheen p-5">
              <p className="eyebrow">The screening</p>
              <dl className="mt-4 space-y-3.5 text-[0.82rem]">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-mist/70">Provider</dt>
                  <dd className="text-[#f0e9db]">{media.provider.name}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-mist/70">Sources</dt>
                  <dd className="mono text-[#f0e9db]">{data.sources.length}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-mist/70">Subtitles</dt>
                  <dd className="mono text-[#f0e9db]">{data.subtitles.length}</dd>
                </div>
                {formatRuntime(media.runtimeMinutes) && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-mist/70">Runtime</dt>
                    <dd className="mono text-[#f0e9db]">{formatRuntime(media.runtimeMinutes)}</dd>
                  </div>
                )}
              </dl>
              <button
                type="button"
                onClick={() => void toggleFavorite()}
                disabled={favoriteBusy}
                className="btn-glass mt-5 h-11 w-full text-[0.82rem]"
              >
                <Heart className={cn("size-3.5", favorite && "fill-current text-accent")} />
                {favorite ? "Remove from favourites" : "Add to favourites"}
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
