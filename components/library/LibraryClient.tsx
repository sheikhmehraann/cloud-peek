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
      <div className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)] py-10">
        <div className="skeleton h-12 w-64 rounded-lg" />
        <div className="mt-8 grid grid-cols-3 gap-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="skeleton h-20 rounded-xl" />
          ))}
        </div>
        <div className="mt-8 space-y-2">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="skeleton h-24 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-6 text-center">
        <span className="grid size-12 place-items-center rounded-xl border border-danger/30 bg-danger/10 text-danger">
          <TriangleAlert className="size-5" aria-hidden="true" />
        </span>
        <h1 className="display mt-5 text-3xl text-text">Library unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-muted">{error}</p>
        <button type="button" onClick={() => void load()} className="btn-primary mt-6 h-11 px-5">
          <RefreshCw className="size-4" aria-hidden="true" />
          Try again
        </button>
      </div>
    );
  }

  if (!data) return null;

  const empty = data.history.length === 0 && data.favorites.length === 0;
  const activeCount = tab === "history" ? data.history.length : data.favorites.length;

  return (
    <div className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)] pb-24 pt-8 sm:pt-12">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="display text-[clamp(2.1rem,4.6vw,3.5rem)] text-text">The library</h1>
          <p className="mt-3 max-w-xl text-[0.95rem] leading-7 text-muted">
            Watch history and favourites are stored in this deployment and tied to an anonymous
            browser cookie. No account, no email.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="btn-glass grid size-10 place-items-center px-0"
            aria-label="Refresh library"
          >
            <RefreshCw className={cn("size-4", loading && "spinner")} aria-hidden="true" />
          </button>
          <Link href="/settings" className="btn-glass h-10 px-4 text-sm">
            Local profile
          </Link>
          <Link href="/" className="btn-primary h-10 px-4 text-sm">
            <Play className="size-3.5 fill-current" aria-hidden="true" />
            Find something to watch
          </Link>
        </div>
      </div>

      <dl className="mt-8 grid grid-cols-3 gap-3">
        {[
          { label: "In progress", value: data.continue.length },
          { label: "Watch history", value: data.history.length },
          { label: "Favourites", value: data.favorites.length },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-line bg-surface px-4 py-3.5">
            <dt className="text-xs font-medium text-faint">{stat.label}</dt>
            <dd className="display mt-1 text-3xl leading-none text-text">{stat.value}</dd>
          </div>
        ))}
      </dl>

      {data.continue.length > 0 && (
        <div className="mt-10">
          <ContinueWatching items={data.continue} />
        </div>
      )}

      <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-b border-line-soft">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab("history")}
            aria-pressed={tab === "history"}
            className={cn(
              "relative flex min-h-11 items-center gap-2 px-3 pb-3 pt-1 text-sm font-medium transition-colors",
              tab === "history" ? "text-text" : "text-muted hover:text-text",
            )}
          >
            <History className="size-4" aria-hidden="true" />
            History
            <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-xs text-muted">
              {data.history.length}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "absolute inset-x-2 bottom-0 h-[2px] bg-accent transition-opacity",
                tab === "history" ? "opacity-100" : "opacity-0",
              )}
            />
          </button>
          <button
            type="button"
            onClick={() => setTab("favorites")}
            aria-pressed={tab === "favorites"}
            className={cn(
              "relative flex min-h-11 items-center gap-2 px-3 pb-3 pt-1 text-sm font-medium transition-colors",
              tab === "favorites" ? "text-text" : "text-muted hover:text-text",
            )}
          >
            <Heart className="size-4" aria-hidden="true" />
            Favourites
            <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-xs text-muted">
              {data.favorites.length}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "absolute inset-x-2 bottom-0 h-[2px] bg-accent transition-opacity",
                tab === "favorites" ? "opacity-100" : "opacity-0",
              )}
            />
          </button>
        </div>
        {activeCount > 0 && (
          <button
            type="button"
            onClick={() => void clearAll(tab)}
            disabled={busy === `all-${tab}`}
            className="mb-1.5 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted transition hover:bg-danger/10 hover:text-danger disabled:opacity-50"
          >
            {busy === `all-${tab}` ? (
              <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
            ) : (
              <Trash2 className="size-3.5" aria-hidden="true" />
            )}
            Clear {tab === "history" ? "history" : "favourites"}
          </button>
        )}
      </div>

      {empty ? (
        <div className="mx-auto mt-12 flex max-w-lg flex-col items-center rounded-xl border border-line bg-surface px-6 py-12 text-center">
          <span className="grid size-12 place-items-center rounded-xl border border-line bg-elevated text-accent">
            <History className="size-5" aria-hidden="true" />
          </span>
          <h2 className="display mt-4 text-2xl text-text">Nothing here yet</h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-muted">
            Start watching something and Cloud Peek will remember your place. Favourite a title to
            find it quickly later.
          </p>
          <Link href="/" className="btn-primary mt-5 h-10 px-4 text-sm">
            <Play className="size-3.5 fill-current" aria-hidden="true" />
            Browse films
          </Link>
        </div>
      ) : tab === "history" ? (
        data.history.length === 0 ? (
          <p className="mt-12 text-center text-sm text-muted">No watch history yet.</p>
        ) : (
          <div className="mt-5 flex flex-col gap-2">
            {data.history.map((entry) => {
              const percent =
                entry.duration > 0
                  ? Math.min(100, Math.round((entry.position / entry.duration) * 100))
                  : 0;
              return (
                <div
                  key={entry.id}
                  className="group flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-3 transition-colors hover:border-line-strong sm:gap-4 sm:px-4"
                >
                  <Link
                    href={historyHref(entry)}
                    className="poster-frame relative aspect-video w-24 shrink-0 overflow-hidden sm:w-36"
                  >
                    <Poster
                      src={entry.poster}
                      title={entry.title}
                      fade={false}
                      className="absolute inset-0"
                      sizes="(max-width: 640px) 96px, 144px"
                    />
                    <span className="absolute inset-x-0 bottom-0 h-1 bg-black/55">
                      <span className="block h-full bg-accent" style={{ width: `${percent}%` }} />
                    </span>
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={historyHref(entry)}
                      className="line-clamp-1 text-[0.95rem] font-semibold text-text transition hover:text-accent"
                    >
                      {entry.title}
                    </Link>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                      {entry.type === "series" ? (
                        <span className="flex items-center gap-1">
                          <Tv className="size-3" aria-hidden="true" />
                          S{entry.season} E{entry.episode}
                          {entry.episodeTitle ? ` · ${entry.episodeTitle}` : ""}
                        </span>
                      ) : (
                        <span>{entry.providerName ?? "Movie"}</span>
                      )}
                      <span aria-hidden="true" className="text-faint">
                        ·
                      </span>
                      <span className={entry.completed ? "text-muted" : "text-accent"}>
                        {entry.completed ? "Finished" : `${percent}% watched`}
                      </span>
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-faint">
                      <Clock3 className="size-3 shrink-0" aria-hidden="true" />
                      {entry.completed
                        ? `Watched ${formatDate(entry.updatedAt)}`
                        : `${formatTime(entry.position)} of ${formatTime(entry.duration)}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                    <Link
                      href={historyHref(entry)}
                      className="btn-glass grid size-9 place-items-center px-0"
                      aria-label={`Play ${entry.title}`}
                    >
                      <Play className="ml-0.5 size-3.5 fill-current" aria-hidden="true" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => void removeHistory(entry)}
                      disabled={busy === entry.id}
                      className="grid size-9 place-items-center rounded-lg border border-line text-muted transition hover:border-danger/40 hover:text-danger disabled:opacity-50"
                      aria-label={`Remove ${entry.title} from history`}
                    >
                      {busy === entry.id ? (
                        <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
                      ) : (
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : data.favorites.length === 0 ? (
        <div className="mx-auto mt-12 max-w-md rounded-xl border border-line bg-surface px-6 py-10 text-center">
          <p className="text-sm text-muted">No favourites yet.</p>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="mt-3 text-sm font-medium text-accent hover:underline"
          >
            Browse the catalogue
          </button>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {data.favorites.map((entry) => (
            <div key={entry.id} className="group/fav relative">
              <MediaCard item={favoriteToSummary(entry)} />
              <button
                type="button"
                onClick={() => void removeFavorite(entry)}
                disabled={busy === entry.id}
                className="absolute right-1.5 top-1.5 grid size-8 place-items-center rounded-md border border-white/25 bg-black/70 text-white transition hover:border-danger/50 hover:text-danger focus-visible:opacity-100 disabled:opacity-50 md:opacity-0 md:group-hover/fav:opacity-100"
                aria-label={`Remove ${entry.title} from favourites`}
              >
                {busy === entry.id ? (
                  <LoaderCircle className="size-3.5 spinner" aria-hidden="true" />
                ) : (
                  <Heart className="size-3.5 fill-current" aria-hidden="true" />
                )}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
