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
          className="btn-ghost"
        >
          <ArrowLeft className="size-3.5" />
          Back to search
        </Link>
        <div className="flex items-center gap-2">
          <span className="chip hidden sm:inline-flex">{media.provider.name}</span>
          <button
            type="button"
            onClick={() => void toggleFavorite()}
            disabled={favoriteBusy}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition disabled:opacity-50",
              favorite
                ? "border-accent/40 bg-accent/10 text-accent-soft"
                : "border-white/10 text-mist hover:border-accent/35 hover:text-white",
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

      <div className="poster-frame overflow-hidden border border-white/[0.09] bg-black">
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

      <div className="mono mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[0.55rem] uppercase tracking-[0.12em] text-mist/45">
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-accent" />
          {data.sources.length} source{data.sources.length === 1 ? "" : "s"} ranked
        </span>
        <span className="text-accent-soft/70">
          {audioLanguage} audio · {qualityLabel} · Subtitles{" "}
          {preferences.subtitles === "off" ? "off" : "auto"}
        </span>
        <span>Signed proxy</span>
        <span className="hidden sm:inline">Space play · ←/→ seek · C subtitles · F fullscreen</span>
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
              <span className="mono flex items-center gap-1.5 text-[0.62rem] tracking-[0.08em]">
                <CalendarDays className="size-3.5 text-mist/60" />
                {media.year}
              </span>
            )}
            {formatRuntime(media.runtimeMinutes) && (
              <span className="mono flex items-center gap-1.5 text-[0.62rem] tracking-[0.08em]">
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
            <span className="mono flex items-center gap-1.5 text-[0.62rem] tracking-[0.08em]">
              <Tv className="size-3.5 text-mist/60" />
              {media.provider.name}
            </span>
          </div>

          {(media.genres?.length ?? 0) > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {media.genres?.map((genre) => (
                <Link
                  key={genre}
                  href={`/search?q=${encodeURIComponent(genre)}`}
                  className="chip px-2.5 py-1 text-[0.55rem] transition hover:border-accent/40 hover:text-accent-soft"
                >
                  {genre}
                </Link>
              ))}
            </div>
          )}

          <p className="mt-6 max-w-3xl whitespace-pre-line text-[0.9rem] leading-7 text-mist">
            {media.description || "No synopsis was supplied by this provider."}
          </p>

          {(media.cast?.length ?? 0) > 0 && (
            <div className="mt-7 border-t border-white/[0.06] pt-5">
              <p className="eyebrow flex items-center gap-1.5">
                <Users className="size-3.5" />
                Cast &amp; crew
              </p>
              <p className="mt-2 max-w-3xl text-xs leading-6 text-mist/75">
                {media.cast?.slice(0, 12).join(" · ")}
              </p>
            </div>
          )}

          {data.subtitles.length > 0 && (
            <p className="mono mt-5 text-[0.56rem] uppercase tracking-[0.1em] text-mist/40">
              Subtitles ·{" "}
              {[...new Set(data.subtitles.map((subtitle) => languageLabel(subtitle.language)))].join(
                " · ",
              )}
            </p>
          )}

          {data.nextEpisode && (
            <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-white/[0.02] px-5 py-4">
              <div>
                <p className="eyebrow eyebrow-accent">Up next</p>
                <p className="mt-1 text-sm font-medium text-[#f0e9db]">
                  S{data.nextEpisode.season} E{data.nextEpisode.number} ·{" "}
                  {data.nextEpisode.title}
                </p>
              </div>
              <button
                type="button"
                onClick={goToNextEpisode}
                className="btn-primary h-10 px-4 text-xs"
              >
                <Play className="size-3.5 fill-current" />
                Play next
              </button>
            </div>
          )}
        </section>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          {hasSeasons && season ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#0e0c09]">
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3.5">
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
                    className="mono appearance-none rounded-full border border-white/10 bg-white/[0.03] py-1.5 pl-3 pr-8 text-[0.62rem] uppercase tracking-[0.08em] text-[#f0e9db] outline-none transition focus:border-accent/40"
                    aria-label="Choose season"
                  >
                    {data.media.seasons?.map((entry) => (
                      <option key={entry.number} value={entry.number}>
                        {seasonLabel(entry)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-mist" />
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
                      className={cn(
                        "group flex w-full items-center gap-3 rounded-lg border p-2 text-left transition",
                        active
                          ? "border-accent/30 bg-accent/[0.07]"
                          : "border-transparent hover:bg-white/[0.04]",
                      )}
                    >
                      <span className="poster-frame relative aspect-video w-24 shrink-0 overflow-hidden border border-white/[0.06]">
                        <Poster
                          src={episode.poster ?? media.poster}
                          title={episode.title}
                          className="absolute inset-0"
                          sizes="96px"
                        />
                        <span className="absolute inset-0 grid place-items-center bg-black/25">
                          {active ? (
                            <span className="flex items-end gap-0.5">
                              <span className="h-2 w-1 rounded-full bg-accent" />
                              <span className="h-3.5 w-1 rounded-full bg-accent" />
                              <span className="h-2.5 w-1 rounded-full bg-accent" />
                            </span>
                          ) : (
                            <Play className="size-4 fill-white/80 text-white/80 opacity-0 transition group-hover:opacity-100" />
                          )}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="mono block text-[0.52rem] uppercase tracking-[0.14em] text-mist/45">
                          Episode {String(episode.number).padStart(2, "0")}
                        </span>
                        <span className="mt-0.5 line-clamp-2 text-xs font-medium leading-5 text-[#f0e9db]/90">
                          {episode.title}
                        </span>
                        {episode.durationSeconds && (
                          <span className="mono mt-1 flex items-center gap-1 text-[0.52rem] text-mist/40">
                            <Clock3 className="size-2.5" />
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
            <div className="rounded-xl border border-white/[0.08] bg-[#0e0c09] p-5">
              <p className="eyebrow">The screening</p>
              <dl className="mt-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-mist/55">Provider</dt>
                  <dd className="text-[#f0e9db]">{media.provider.name}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-mist/55">Sources</dt>
                  <dd className="mono text-[#f0e9db]">{data.sources.length}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-mist/55">Subtitles</dt>
                  <dd className="mono text-[#f0e9db]">{data.subtitles.length}</dd>
                </div>
                {formatRuntime(media.runtimeMinutes) && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-mist/55">Runtime</dt>
                    <dd className="mono text-[#f0e9db]">{formatRuntime(media.runtimeMinutes)}</dd>
                  </div>
                )}
              </dl>
              <button
                type="button"
                onClick={() => void toggleFavorite()}
                disabled={favoriteBusy}
                className="btn-glass mt-5 h-10 w-full text-xs"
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
