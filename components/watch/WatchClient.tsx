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

  const [data, setData] = useState<PlaybackData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; status: number } | null>(null);
  const [favorite, setFavorite] = useState(false);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState(1);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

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
      <div className="mx-auto w-full max-w-[1500px] px-4 pb-20 pt-6 sm:px-6 lg:px-10">
        <div className="skeleton h-5 w-28 rounded" />
        <div className="mt-5 overflow-hidden rounded-2xl">
          <div className="skeleton aspect-video w-full" />
        </div>
        <div className="mt-8 flex gap-6">
          <div className="skeleton hidden aspect-[2/3] w-48 rounded-2xl md:block" />
          <div className="flex-1 space-y-4">
            <div className="skeleton h-10 w-2/3 rounded-xl" />
            <div className="skeleton h-4 w-1/2 rounded" />
            <div className="skeleton h-24 w-full rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto flex min-h-[64vh] max-w-lg flex-col items-center justify-center px-6 text-center">
        <span className="grid size-14 place-items-center rounded-2xl border border-red-500/20 bg-red-500/10 text-red-300">
          <TriangleAlert className="size-6" />
        </span>
        <h1 className="mt-5 font-display text-2xl font-semibold text-white">
          {error.status === 404 ? "Title not found" : "Could not start playback"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-mist">{error.message}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#0a0b0f] transition hover:bg-white/90"
          >
            <RefreshCw className="size-4" />
            Try again
          </button>
          <Link
            href="/providers"
            className="inline-flex items-center gap-2 rounded-full border border-white/12 px-5 py-2.5 text-sm text-white transition hover:border-accent/30"
          >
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

  return (
    <div className="mx-auto w-full max-w-[1500px] px-3 pb-20 pt-4 sm:px-6 lg:px-10">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 px-1">
        <Link
          href={`/search?q=${encodeURIComponent(media.title)}`}
          className="inline-flex items-center gap-1.5 text-xs text-mist transition hover:text-white"
        >
          <ArrowLeft className="size-3.5" />
          Back
        </Link>
        <div className="flex items-center gap-2">
          <span className="glass-soft hidden rounded-full px-2.5 py-1 text-[0.65rem] uppercase tracking-[0.16em] text-mist/75 sm:inline">
            {media.provider.name}
          </span>
          <button
            type="button"
            onClick={() => void toggleFavorite()}
            disabled={favoriteBusy}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50",
              favorite
                ? "border-accent/35 bg-accent/10 text-accent"
                : "border-white/10 text-mist hover:border-accent/30 hover:text-white",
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

      <div className="glass overflow-hidden rounded-[1.6rem] p-1.5 shadow-2xl shadow-black/60 sm:p-2">
        <div className="overflow-hidden rounded-[1.2rem] bg-black ring-1 ring-white/[0.04]">
        <VideoPlayer
          key={`${media.key}-${data.episode?.season ?? 0}-${data.episode?.number ?? 0}-${data.sources.map((source) => source.id).join("-")}`}
          sources={data.sources.slice(0, 48)}
          subtitles={data.subtitles}
          poster={media.backdrop ?? media.poster}
          title={data.episode ? `${media.title} — ${currentEpisodeLabel(data)}` : media.title}
          startPosition={resumeAt}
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
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-xs text-mist/55">
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-accent" />
          {data.sources.length} source{data.sources.length === 1 ? "" : "s"} ranked for smooth playback
        </span>
        <span>Streamed through Cloud Peek's signed proxy</span>
        <span className="hidden sm:inline">Space play · ←/→ seek · C subtitles · F fullscreen</span>
      </div>

      {hasSeasons && season && (
        <section className="glass mt-10 rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-white">Episodes</h2>
              <p className="mt-1 text-xs text-mist">
                {currentEpisodeLabel(data)}
              </p>
            </div>
            <div className="relative">
              <select
                value={season.number}
                onChange={(event) => {
                  const nextSeason = Number(event.target.value);
                  setSelectedSeason(nextSeason);
                  const target =
                    data.media.seasons?.find((entry) => entry.number === nextSeason)?.episodes[0];
                  if (target) goToEpisode(nextSeason, target.number);
                }}
                className="glass-soft appearance-none rounded-full py-2 pl-4 pr-9 text-xs font-medium text-white outline-none transition focus:border-white/30"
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
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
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
                    "group flex items-center gap-3 rounded-xl border p-2.5 text-left transition",
                    active
                      ? "border-white/25 bg-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                      : "glass-soft border-transparent hover:border-white/15",
                  )}
                >
                  <span className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-lg">
                    <Poster
                      src={episode.poster ?? media.poster}
                      title={episode.title}
                      className="absolute inset-0"
                      sizes="112px"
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
                    <span className="block text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-mist/55">
                      E{String(episode.number).padStart(2, "0")}
                    </span>
                    <span className="mt-0.5 line-clamp-2 text-xs font-medium leading-5 text-white/85">
                      {episode.title}
                    </span>
                    {episode.durationSeconds && (
                      <span className="mt-1 flex items-center gap-1 text-[0.65rem] text-mist/45">
                        <Clock3 className="size-2.5" />
                        {formatRuntime(Math.round(episode.durationSeconds / 60))}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {data.nextEpisode && (
        <section className="glass mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4">
          <div>
            <p className="text-[0.62rem] font-semibold uppercase tracking-[0.18em] text-accent/75">
              Up next
            </p>
            <p className="mt-1 text-sm font-medium text-white">
              S{data.nextEpisode.season} E{data.nextEpisode.number} · {data.nextEpisode.title}
            </p>
          </div>
          <button
            type="button"
            onClick={goToNextEpisode}
            className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#0a0b0f] transition hover:bg-white/90"
          >
            <Play className="size-3.5 fill-current" />
            Play next episode
          </button>
        </section>
      )}

      <section id="details" className="mt-12 grid gap-8 md:grid-cols-[220px_1fr] lg:gap-12">
        <div className="mx-auto w-40 md:mx-0 md:w-full">
          <div className="relative aspect-[2/3] overflow-hidden rounded-2xl border border-white/[0.1] shadow-[0_24px_60px_-30px_rgba(0,0,0,0.9)]">
            <Poster src={media.poster} title={media.title} className="absolute inset-0" eager />
          </div>
        </div>
        <div className="min-w-0">
          <p className="text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-white/45">
            {media.type === "series" ? "Series" : "Feature film"}
          </p>
          <h1 className="mt-2 text-balance font-display text-3xl font-semibold tracking-[-0.025em] text-white sm:text-4xl">
            {media.title}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-mist">
            {media.year && (
              <span className="flex items-center gap-1.5">
                <CalendarDays className="size-3.5" />
                {media.year}
              </span>
            )}
            {formatRuntime(media.runtimeMinutes) && (
              <span className="flex items-center gap-1.5">
                <Clock3 className="size-3.5" />
                {formatRuntime(media.runtimeMinutes)}
              </span>
            )}
            {media.rating && (
              <span className="flex items-center gap-1.5 text-amber-300">
                <Star className="size-3.5 fill-current" />
                {media.rating.toFixed(1)}
              </span>
            )}
            {media.provider && (
              <span className="flex items-center gap-1.5">
                <Tv className="size-3.5" />
                {media.provider.name}
              </span>
            )}
            {data.episode && (
              <span className="rounded-full border border-accent/20 bg-accent/[0.06] px-2 py-0.5 text-accent/90">
                S{data.episode.season} E{data.episode.number}
              </span>
            )}
          </div>

          {(media.genres?.length ?? 0) > 0 && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {media.genres?.map((genre) => (
                <Link
                  key={genre}
                  href={`/search?q=${encodeURIComponent(genre)}`}
                  className="rounded-full border border-white/[0.08] bg-white/[0.025] px-2.5 py-1 text-[0.7rem] text-mist transition hover:border-accent/25 hover:text-white"
                >
                  {genre}
                </Link>
              ))}
            </div>
          )}

          <p className="mt-5 max-w-3xl whitespace-pre-line text-sm leading-7 text-mist">
            {media.description || "No synopsis was supplied by this provider."}
          </p>

          {(media.cast?.length ?? 0) > 0 && (
            <div className="mt-6">
              <p className="flex items-center gap-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-mist/55">
                <Users className="size-3.5" />
                Cast &amp; crew
              </p>
              <p className="mt-2 max-w-3xl text-xs leading-6 text-mist/75">
                {media.cast?.slice(0, 12).join(" · ")}
              </p>
            </div>
          )}

          {data.subtitles.length > 0 && (
            <p className="mt-6 text-xs text-mist/45">
              Subtitles available:{" "}
              {[...new Set(data.subtitles.map((subtitle) => languageLabel(subtitle.language)))].join(
                ", ",
              )}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
