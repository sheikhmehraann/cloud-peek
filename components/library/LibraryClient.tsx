"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Clock3,
  Heart,
  History,
  LoaderCircle,
  Play,
  RefreshCw,
  Trash2,
  TriangleAlert,
  Tv,
} from "lucide-react";
import { api, ApiError } from "@/lib/client/api";
import type { FavoriteEntry, HistoryEntry, LibraryData, PublicSummary } from "@/lib/client/types";
import { ContinueWatching } from "@/components/home/ContinueWatching";
import { MediaCard } from "@/components/media/MediaCard";
import { Poster } from "@/components/media/Poster";
import { useToast } from "@/components/ui/ToastProvider";
import { formatDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";

function historyHref(entry: HistoryEntry): string {
  const params = new URLSearchParams();
  if (entry.type === "series") {
    params.set("season", String(entry.season));
    params.set("episode", String(entry.episode));
  }
  const query = params.toString();
  return `/watch/${encodeURIComponent(entry.mediaKey)}${query ? `?${query}` : ""}`;
}

function favoriteToSummary(entry: FavoriteEntry): PublicSummary {
  return {
    key: entry.mediaKey,
    title: entry.title,
    type: entry.type,
    year: entry.year,
    poster: entry.poster,
    provider: {
      id: entry.providerId ?? "unknown",
      name: entry.providerName ?? "Unknown provider",
    },
  };
}

export function LibraryClient() {
  const router = useRouter();
  const { toast } = useToast();
  const [data, setData] = useState<LibraryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"history" | "favorites">("history");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const library = await api<LibraryData>("/api/library");
      setData(library);
    } catch (loadError) {
      setError(
        loadError instanceof ApiError ? loadError.message : "Your library could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function removeHistory(entry: HistoryEntry) {
    setBusy(entry.id);
    try {
      const params = new URLSearchParams({
        key: entry.mediaKey,
        season: String(entry.season),
        episode: String(entry.episode),
      });
      await api(`/api/library/history?${params.toString()}`, { method: "DELETE" });
      setData((current) =>
        current
          ? {
              ...current,
              history: current.history.filter((item) => item.id !== entry.id),
              continue: current.continue.filter((item) => item.id !== entry.id),
            }
          : current,
      );
      toast("Removed from watch history", "info");
    } catch (removeError) {
      toast(
        removeError instanceof ApiError ? removeError.message : "Could not remove entry",
        "error",
      );
    } finally {
      setBusy(null);
    }
  }

  async function removeFavorite(entry: FavoriteEntry) {
    setBusy(entry.id);
    try {
      await api(`/api/library/favorites?key=${encodeURIComponent(entry.mediaKey)}`, {
        method: "DELETE",
      });
      setData((current) =>
        current
          ? {
              ...current,
              favorites: current.favorites.filter((item) => item.id !== entry.id),
            }
          : current,
      );
      toast("Removed from favourites", "info");
    } catch (removeError) {
      toast(
        removeError instanceof ApiError ? removeError.message : "Could not remove favourite",
        "error",
      );
    } finally {
      setBusy(null);
    }
  }

  async function clearAll(kind: "history" | "favorites") {
    const label = kind === "history" ? "watch history" : "favourites";
    if (!window.confirm(`Clear all ${label}? This cannot be undone.`)) return;
    setBusy(`all-${kind}`);
    try {
      await api(`/api/library/${kind}?all=1`, { method: "DELETE" });
      await load();
      toast(`Cleared ${label}`, "success");
    } catch (clearError) {
      toast(
        clearError instanceof ApiError ? clearError.message : `Could not clear ${label}`,
        "error",
      );
    } finally {
      setBusy(null);
    }
  }

  if (loading && !data) {
    return (
      <div className="mx-auto w-full max-w-[1500px] px-4 py-10 sm:px-6 lg:px-10">
        <div className="skeleton h-10 w-52 rounded-xl" />
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="skeleton h-28 rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-6 text-center">
        <span className="grid size-14 place-items-center rounded-2xl border border-red-500/20 bg-red-500/10 text-red-300">
          <TriangleAlert className="size-6" />
        </span>
        <h1 className="mt-5 font-display text-2xl font-semibold text-white">Library unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-mist">{error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-ink"
        >
          <RefreshCw className="size-4" />
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const empty = data.history.length === 0 && data.favorites.length === 0;

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-20 pt-10 sm:px-6 lg:px-10">
      <div className="flex flex-col gap-5 border-b border-white/[0.06] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-accent/80">
            Your space
          </p>
          <h1 className="mt-2 font-display text-4xl font-semibold tracking-[-0.03em] text-white">
            Library
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-mist">
            Watch history and favourites are stored in this deployment and tied to an anonymous
            browser cookie. No account, no email.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="grid size-9 place-items-center rounded-full border border-white/10 text-mist transition hover:text-white"
            aria-label="Refresh library"
          >
            <RefreshCw className={cn("size-4", loading && "spinner")} />
          </button>
          <Link
            href="/settings"
            className="rounded-full border border-white/10 px-4 py-2 text-xs font-medium text-white/80 transition hover:border-accent/30 hover:text-white"
          >
            Local profile
          </Link>
        </div>
      </div>

      {data.continue.length > 0 && (
        <div className="mt-8">
          <ContinueWatching items={data.continue} />
        </div>
      )}

      <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.02] p-1">
          <button
            type="button"
            onClick={() => setTab("history")}
            className={cn(
              "flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition",
              tab === "history" ? "bg-white/[0.09] text-white" : "text-mist hover:text-white",
            )}
          >
            <History className="size-3.5" />
            History
            <span className="rounded-full bg-white/[0.08] px-1.5 text-[0.62rem] text-white/60">
              {data.history.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab("favorites")}
            className={cn(
              "flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition",
              tab === "favorites" ? "bg-white/[0.09] text-white" : "text-mist hover:text-white",
            )}
          >
            <Heart className="size-3.5" />
            Favourites
            <span className="rounded-full bg-white/[0.08] px-1.5 text-[0.62rem] text-white/60">
              {data.favorites.length}
            </span>
          </button>
        </div>
        {(tab === "history" ? data.history.length : data.favorites.length) > 0 && (
          <button
            type="button"
            onClick={() => void clearAll(tab)}
            disabled={busy === `all-${tab}`}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs text-mist transition hover:border-red-400/30 hover:text-red-300 disabled:opacity-50"
          >
            {busy === `all-${tab}` ? (
              <LoaderCircle className="size-3.5 spinner" />
            ) : (
              <Trash2 className="size-3.5" />
            )}
            Clear {tab === "history" ? "history" : "favourites"}
          </button>
        )}
      </div>

      {empty ? (
        <div className="mt-20 flex flex-col items-center text-center">
          <span className="grid size-16 place-items-center rounded-2xl border border-white/10 bg-white/[0.03] text-mist">
            <History className="size-7" />
          </span>
          <h2 className="mt-5 font-display text-2xl font-semibold text-white">Nothing here yet</h2>
          <p className="mt-2 max-w-md text-sm leading-6 text-mist">
            Start watching something and Cloud Peek will remember your place. Favourite a title to
            find it quickly later.
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-ink"
          >
            <Play className="size-4 fill-current" />
            Browse films
          </Link>
        </div>
      ) : tab === "history" ? (
        data.history.length === 0 ? (
          <p className="mt-16 text-center text-sm text-mist">No watch history yet.</p>
        ) : (
          <div className="mt-6 space-y-2">
            {data.history.map((entry) => {
              const percent =
                entry.duration > 0
                  ? Math.min(100, Math.round((entry.position / entry.duration) * 100))
                  : 0;
              return (
                <div
                  key={entry.id}
                  className="group flex flex-wrap items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-3 transition hover:border-white/[0.12] sm:flex-nowrap"
                >
                  <Link
                    href={historyHref(entry)}
                    className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-lg sm:w-36"
                  >
                    <Poster
                      src={entry.poster}
                      title={entry.title}
                      className="absolute inset-0"
                      sizes="144px"
                    />
                    <span className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
                      <span className="block h-full bg-accent" style={{ width: `${percent}%` }} />
                    </span>
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={historyHref(entry)}
                      className="line-clamp-1 text-sm font-medium text-white/90 transition hover:text-accent-soft"
                    >
                      {entry.title}
                    </Link>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-mist/60">
                      {entry.type === "series" ? (
                        <span className="flex items-center gap-1">
                          <Tv className="size-3" />
                          S{entry.season} E{entry.episode}
                          {entry.episodeTitle ? ` · ${entry.episodeTitle}` : ""}
                        </span>
                      ) : (
                        <span>{entry.providerName ?? "Movie"}</span>
                      )}
                      <span className="text-white/20">·</span>
                      <span>{entry.completed ? "Finished" : `${percent}% watched`}</span>
                    </p>
                    <p className="mt-1 flex items-center gap-1 text-[0.68rem] text-mist/40">
                      <Clock3 className="size-3" />
                      {entry.completed
                        ? `Watched ${formatDate(entry.updatedAt)}`
                        : `${formatTime(entry.position)} of ${formatTime(entry.duration)}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Link
                      href={historyHref(entry)}
                      className="grid size-9 place-items-center rounded-full border border-white/10 text-white transition hover:border-accent/35 hover:text-accent"
                      aria-label={`Play ${entry.title}`}
                    >
                      <Play className="ml-0.5 size-3.5 fill-current" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => void removeHistory(entry)}
                      disabled={busy === entry.id}
                      className="grid size-9 place-items-center rounded-full border border-white/10 text-mist transition hover:border-red-400/30 hover:text-red-300 disabled:opacity-50"
                      aria-label={`Remove ${entry.title} from history`}
                    >
                      {busy === entry.id ? (
                        <LoaderCircle className="size-3.5 spinner" />
                      ) : (
                        <Trash2 className="size-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : data.favorites.length === 0 ? (
        <div className="mt-16 text-center">
          <p className="text-sm text-mist">No favourites yet.</p>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="mt-3 text-xs text-accent hover:underline"
          >
            Browse the catalogue →
          </button>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-x-3.5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {data.favorites.map((entry) => (
            <div key={entry.id} className="group/fav relative">
              <MediaCard item={favoriteToSummary(entry)} />
              <button
                type="button"
                onClick={() => void removeFavorite(entry)}
                disabled={busy === entry.id}
                className="absolute right-2 top-2 grid size-8 place-items-center rounded-full border border-white/15 bg-black/65 text-white/75 opacity-0 backdrop-blur transition hover:border-red-400/40 hover:text-red-300 group-hover/fav:opacity-100 disabled:opacity-50"
                aria-label={`Remove ${entry.title} from favourites`}
              >
                {busy === entry.id ? (
                  <LoaderCircle className="size-3.5 spinner" />
                ) : (
                  <Heart className="size-3.5 fill-current" />
                )}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
