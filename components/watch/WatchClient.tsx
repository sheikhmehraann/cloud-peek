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
  TriangleAlert,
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
  return `S${data.episode.season} E${data.episode.number} — ${data.episode.title}`;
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
          `Up next: S${data.nextEpisode.season} E${data.nextEpisode.number} — ${data.nextEpisode.title}`,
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
      <div className="mx-auto w-full max-w-[1560px] px-[var(--page-gutter)] pb-20 pt-5">
        <div className="skeleton h-8 w-32 rounded-lg" />
        <div className="skeleton mt-4 aspect-video w-full rounded-xl" />
        <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-4">
            <div className="skeleton h-3 w-24 rounded" />
            <div className="skeleton h-12 w-2/3 rounded-lg" />
            <div className="skeleton h-3.5 w-1/2 rounded" />
            <div className="skeleton h-24 w-full rounded-lg" />
          </div>
          <div className="skeleton hidden h-72 rounded-xl lg:block" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto flex min-h-[64vh] max-w-lg flex-col items-center justify-center px-6 text-center">
        <span className="grid size-12 place-items-center rounded-xl border border-danger/30 bg-danger/10 text-danger">
          <TriangleAlert className="size-5" aria-hidden="true" />
        </span>
        <h1 className="display mt-5 text-3xl text-text">
          {error.status === 404 ? "Title not found" : "Could not start playback"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted">{error.message}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2.5">
          <button type="button" onClick={() => void load()} className="btn-primary h-10 px-4 text-sm">
            <RefreshCw className="size-4" aria-hidden="true" />
            Try again
          </button>
          <Link href="/providers" className="btn-glass h-10 px-4 text-sm">
            Check providers
          </Link>
          <Link href="/" className="btn-glass h-10 px-4 text-sm">
            Back to home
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
  const runtime = formatRuntime(media.runtimeMinutes);

  return (
    <div className="mx-auto w-full max-w-[1560px] px-[var(--page-gutter)] pb-20 pt-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/search?q=${encodeURIComponent(media.title)}`}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-muted transition-colors hover:bg-white/5 hover:text-text"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to search
        </Link>
        <div className="flex items-center gap-2">
          <span className="hidden items-center rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-muted sm:inline-flex">
            {media.provider.name}
          </span>
          <button
            type="button"
            onClick={() => void toggleFavorite()}
            disabled={favoriteBusy}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3.5 text-sm font-medium transition-colors disabled:opacity-50",
              favorite
                ? "border-accent/50 bg-accent/10 text-accent"
                : "border-line bg-surface text-muted hover:border-line-strong hover:text-text",
            )}
            aria-pressed={favorite}
          >
            {favoriteBusy ? (
              <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
            ) : favorite ? (
              <Check className="size-3.5" aria-hidden="true" />
            ) : (
              <Heart className="size-3.5" aria-hidden="true" />
            )}
            {favorite ? "In favourites" : "Favourite"}
          </button>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-line bg-black">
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

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface px-3.5 py-2.5 font-mono text-[0.7rem] text-muted">
        <span className="flex items-center gap-1.5 text-text">
          <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
          {data.sources.length} source{data.sources.length === 1 ? "" : "s"} ranked
        </span>
        <span aria-hidden="true" className="hidden h-3 w-px bg-line-strong sm:block" />
        <span>
          {audioLanguage} preferred · {qualityLabel} · Subtitles{" "}
          {preferences.subtitles === "off" ? "off" : "auto"}
        </span>
        <span aria-hidden="true" className="hidden h-3 w-px bg-line-strong md:block" />
        <span className="hidden sm:inline">Signed proxy</span>
        <span className="ml-auto hidden items-center gap-1.5 text-faint xl:flex">
          <kbd className="rounded border border-line-strong bg-bg px-1.5 py-0.5">Space</kbd>
          play
          <kbd className="rounded border border-line-strong bg-bg px-1.5 py-0.5">← →</kbd>
          seek
          <kbd className="rounded border border-line-strong bg-bg px-1.5 py-0.5">C</kbd>
          subtitles
          <kbd className="rounded border border-line-strong bg-bg px-1.5 py-0.5">F</kbd>
          fullscreen
        </span>
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
        <section id="details" className="min-w-0">
          <p className="font-mono text-xs uppercase tracking-[0.12em] text-accent">
            {data.episode
              ? `S${data.episode.season} E${data.episode.number}`
              : media.type === "series"
                ? "Series"
                : "Feature film"}
          </p>
          <h1 className="display mt-2 text-balance text-[clamp(2.1rem,4.4vw,3.7rem)] text-text">
            {media.title}
          </h1>
          {data.episode ? (
            <p className="mt-2 text-base text-muted">{data.episode.title}</p>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
            {media.year && (
              <span className="flex items-center gap-1.5">
                <CalendarDays className="size-3.5 text-faint" aria-hidden="true" />
                {media.year}
              </span>
            )}
            {runtime && (
              <span className="flex items-center gap-1.5">
                <Clock3 className="size-3.5 text-faint" aria-hidden="true" />
                {runtime}
              </span>
            )}
            {media.rating ? (
              <span className="rating-pill gap-1 text-xs">
                <Star className="size-3 fill-accent text-accent" aria-hidden="true" />
                {media.rating.toFixed(1)}
              </span>
            ) : null}
          </div>

          {(media.genres?.length ?? 0) > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {media.genres?.map((genre) => (
                <Link
                  key={genre}
                  href={`/search?q=${encodeURIComponent(genre)}`}
                  className="chip h-7 px-2.5 text-xs"
                >
                  {genre}
                </Link>
              ))}
            </div>
          )}

          <p className="mt-5 max-w-3xl whitespace-pre-line text-[0.97rem] leading-7 text-muted">
            {media.description || "No synopsis was supplied by this provider."}
          </p>

          {(media.cast?.length ?? 0) > 0 && (
            <div className="mt-7 border-t border-line-soft pt-5">
              <h2 className="text-sm font-semibold text-text">Cast &amp; crew</h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
                {media.cast?.slice(0, 12).join(" · ")}
              </p>
            </div>
          )}

          {data.subtitles.length > 0 && (
            <div className="mt-5 flex flex-wrap items-center gap-2 text-sm text-muted">
              <span className="rounded-md border border-line bg-surface px-2 py-0.5 text-xs font-medium">
                Subtitles
              </span>
              <span>
                {[...new Set(data.subtitles.map((subtitle) => languageLabel(subtitle.language)))].join(
                  " · ",
                )}
              </span>
            </div>
          )}

          {data.nextEpisode && (
            <div className="mt-7 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-surface px-4 py-4">
              <div className="min-w-0">
                <p className="font-mono text-[0.7rem] uppercase tracking-[0.12em] text-accent">
                  Up next
                </p>
                <p className="mt-1.5 text-sm font-medium text-text">
                  S{data.nextEpisode.season} E{data.nextEpisode.number} —{" "}
                  {data.nextEpisode.title}
                </p>
              </div>
              <button
                type="button"
                onClick={goToNextEpisode}
                className="btn-primary h-10 shrink-0 px-4 text-sm"
              >
                <Play className="size-3.5 fill-current" aria-hidden="true" />
                Play next
              </button>
            </div>
          )}
        </section>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          {hasSeasons && season ? (
            <div className="glass-card overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-line-soft px-4 py-3.5">
                <div>
                  <h2 className="text-sm font-semibold text-text">Episodes</h2>
                  <p className="mt-0.5 text-xs text-muted">{seasonLabel(season)}</p>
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
                    className="h-8 appearance-none rounded-lg border border-line bg-bg pl-2.5 pr-8 text-xs text-text outline-none transition-colors hover:border-line-strong focus:border-accent"
                    aria-label="Choose season"
                  >
                    {data.media.seasons?.map((entry) => (
                      <option key={entry.number} value={entry.number}>
                        {seasonLabel(entry)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted"
                    aria-hidden="true"
                  />
                </div>
              </div>
              <div className="no-scrollbar max-h-[560px] overflow-y-auto p-1.5">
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
                        "group flex w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors",
                        active
                          ? "border-accent/40 bg-accent/[0.07]"
                          : "border-transparent hover:bg-white/[0.04]",
                      )}
                    >
                      <span className="poster-frame relative aspect-video w-24 shrink-0 overflow-hidden">
                        <Poster
                          src={episode.poster ?? media.poster}
                          title={episode.title}
                          fade={false}
                          className="absolute inset-0"
                          sizes="96px"
                        />
                        <span
                          className={cn(
                            "absolute inset-0 grid place-items-center transition-colors",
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
                            <span className="grid size-8 place-items-center rounded-full bg-accent text-accent-ink opacity-0 transition-opacity group-hover:opacity-100">
                              <Play className="ml-0.5 size-3.5 fill-current" aria-hidden="true" />
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="font-mono text-[0.68rem] uppercase tracking-[0.1em] text-faint">
                          Episode {String(episode.number).padStart(2, "0")}
                        </span>
                        <span className="mt-1 line-clamp-2 block text-sm font-medium leading-5 text-text">
                          {episode.title}
                        </span>
                        {episode.durationSeconds ? (
                          <span className="mt-1 flex items-center gap-1.5 text-xs text-faint">
                            <Clock3 className="size-3" aria-hidden="true" />
                            {formatRuntime(Math.round(episode.durationSeconds / 60))}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="glass-card p-5">
              <h2 className="text-sm font-semibold text-text">Screening details</h2>
              <dl className="mt-4 divide-y divide-line-soft text-sm">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-muted">Provider</dt>
                  <dd className="text-text">{media.provider.name}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-muted">Sources</dt>
                  <dd className="font-mono text-text">{data.sources.length}</dd>
                </div>
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-muted">Subtitles</dt>
                  <dd className="font-mono text-text">{data.subtitles.length}</dd>
                </div>
                {runtime && (
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-muted">Runtime</dt>
                    <dd className="font-mono text-text">{runtime}</dd>
                  </div>
                )}
              </dl>
              {data.sources.length > 0 && (
                <div className="mt-4 border-t border-line-soft pt-4">
                  <p className="text-xs font-medium text-muted">Available sources</p>
                  <ul className="mt-2 space-y-1.5">
                    {data.sources.slice(0, 6).map((source) => (
                      <li
                        key={source.id}
                        className="flex items-center justify-between gap-2 text-xs text-muted"
                      >
                        <span className="truncate">{source.label}</span>
                        <span className="shrink-0 font-mono text-[0.68rem] text-faint">
                          {source.quality}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
