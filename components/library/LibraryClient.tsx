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
      <div className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)] py-12">
        <div className="skeleton h-3 w-28 rounded" />
        <div className="skeleton mt-4 h-14 w-72 rounded-xl" />
        <div className="mt-10 grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="skeleton h-24 rounded-xl" />
          ))}
        </div>
        <div className="mt-10 space-y-2">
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
        <span className="grid size-14 place-items-center rounded-2xl border border-red-400/20 bg-red-500/10 text-red-300">
          <TriangleAlert className="size-6" />
        </span>
        <h1 className="display mt-5 text-3xl text-[#f6f0e3]">Library unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-mist">{error}</p>
        <button type="button" onClick={() => void load()} className="btn-primary mt-6 h-11 px-5">
          <RefreshCw className="size-4" />
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const empty = data.history.length === 0 && data.favorites.length === 0;
  const activeCount = tab === "history" ? data.history.length : data.favorites.length;

  return (
    <div className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)] pb-24 pt-10 sm:pt-14">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow eyebrow-accent">Your space</p>
          <h1 className="display mt-3 text-[clamp(2.6rem,6vw,4.6rem)] text-[#f6f0e3]">
            The <span className="italic text-accent">library</span>
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-7 text-mist">
            Watch history and favourites are stored in this deployment and tied to an anonymous
            browser cookie. No account, no email.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="glass-soft grid size-10 place-items-center rounded-full text-mist transition hover:border-white/25 hover:text-white"
            aria-label="Refresh library"
          >
            <RefreshCw className={cn("size-4", loading && "spinner")} />
          </button>
          <Link href="/settings" className="btn-glass h-10 px-4 text-xs">
            Local profile
          </Link>
        </div>
      </div>

      <div className="mt-9 grid grid-cols-3 gap-2 sm:gap-3">
        {[
          { label: "In progress", short: "Watching", value: data.continue.length, accent: true },
          { label: "Watch history", short: "History", value: data.history.length, accent: false },
          { label: "Favourites", short: "Favourites", value: data.favorites.length, accent: false },
        ].map((stat) => (
          <div
            key={stat.label}
            className="glass-card glass-sheen relative overflow-hidden px-3.5 py-3.5 sm:px-5 sm:py-4"
          >
            <span
              aria-hidden="true"
              className={cn(
                "absolute inset-y-0 left-0 w-[2px]",
                stat.accent ? "bg-accent/70" : "bg-white/10",
              )}
            />
            <p className="mono text-[0.66rem] uppercase tracking-[0.08em] text-mist/70 sm:text-[0.68rem] sm:tracking-[0.16em]">
              <span className="sm:hidden">{stat.short}</span>
              <span className="hidden sm:inline">{stat.label}</span>
            </p>
            <p className="display mt-1.5 text-3xl leading-none text-[#f6f0e3] sm:text-4xl">
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {data.continue.length > 0 && (
        <div className="mt-12">
          <ContinueWatching items={data.continue} />
        </div>
      )}

      <div className="mt-12 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07]">
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => setTab("history")}
            aria-pressed={tab === "history"}
            className={cn(
              "relative flex min-h-11 items-center gap-2 pb-3 pt-1 text-sm font-medium transition",
              tab === "history" ? "text-[#f6f0e3]" : "text-mist/70 hover:text-white",
            )}
          >
            <History className="size-4" />
            History
            <span className="mono rounded-full bg-white/[0.06] px-2 py-0.5 text-[0.68rem] text-mist/70">
              {data.history.length}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-accent shadow-[0_0_10px_rgba(233,180,76,0.7)] transition-opacity",
                tab === "history" ? "opacity-100" : "opacity-0",
              )}
            />
          </button>
          <button
            type="button"
            onClick={() => setTab("favorites")}
            aria-pressed={tab === "favorites"}
            className={cn(
              "relative flex min-h-11 items-center gap-2 pb-3 pt-1 text-sm font-medium transition",
              tab === "favorites" ? "text-[#f6f0e3]" : "text-mist/70 hover:text-white",
            )}
          >
            <Heart className="size-4" />
            Favourites
            <span className="mono rounded-full bg-white/[0.06] px-2 py-0.5 text-[0.68rem] text-mist/70">
              {data.favorites.length}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-accent shadow-[0_0_10px_rgba(233,180,76,0.7)] transition-opacity",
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
            className="mb-1.5 inline-flex min-h-9 items-center gap-1.5 rounded-full px-2 text-xs text-mist/70 transition hover:bg-red-500/10 hover:text-red-300 disabled:opacity-50"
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
        <div className="glass-card glass-sheen mx-auto mt-14 flex max-w-xl flex-col items-center px-6 py-12 text-center">
          <span className="glass-soft grid size-16 place-items-center rounded-full text-accent">
            <History className="size-7" />
          </span>
          <h2 className="display mt-5 text-3xl text-[#f6f0e3]">Nothing here yet</h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-mist/85">
            Start watching something and Cloud Peek will remember your place. Favourite a title to
            find it quickly later.
          </p>
          <Link href="/" className="btn-primary mt-6 h-11 px-5">
            <Play className="size-4 fill-current" />
            Browse films
          </Link>
        </div>
      ) : tab === "history" ? (
        data.history.length === 0 ? (
          <p className="mt-16 text-center text-sm text-mist">No watch history yet.</p>
        ) : (
          <div className="mt-6 flex flex-col gap-2.5">
            {data.history.map((entry) => {
              const percent =
                entry.duration > 0
                  ? Math.min(100, Math.round((entry.position / entry.duration) * 100))
                  : 0;
              return (
                <div
                  key={entry.id}
                  className="group glass-card flex items-center gap-3 px-3 py-3 transition duration-300 hover:border-white/20 sm:gap-4 sm:px-4"
                >
                  <Link
                    href={historyHref(entry)}
                    className="poster-frame relative aspect-video w-24 shrink-0 overflow-hidden border border-white/[0.09] bg-black sm:w-36"
                  >
                    <Poster
                      src={entry.poster}
                      title={entry.title}
                      className="absolute inset-0 transition duration-700 group-hover:scale-[1.05]"
                      sizes="(max-width: 640px) 96px, 144px"
                    />
                    <span className="absolute inset-x-0 bottom-0 h-1 bg-black/55">
                      <span
                        className="block h-full rounded-r-full bg-accent shadow-[0_0_8px_rgba(233,180,76,0.8)]"
                        style={{ width: `${percent}%` }}
                      />
                    </span>
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={historyHref(entry)}
                      className="line-clamp-1 text-[0.92rem] font-medium text-[#f0e9db] transition hover:text-accent-soft sm:text-[0.96rem]"
                    >
                      {entry.title}
                    </Link>
                    <p className="mono mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.66rem] uppercase tracking-[0.08em] text-mist/70">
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
                      <span className={entry.completed ? "text-mist/70" : "text-accent-soft/85"}>
                        {entry.completed ? "Finished" : `${percent}% watched`}
                      </span>
                    </p>
                    <p className="mt-1.5 flex items-center gap-1.5 text-[0.7rem] text-mist/65">
                      <Clock3 className="size-3 shrink-0" />
                      {entry.completed
                        ? `Watched ${formatDate(entry.updatedAt)}`
                        : `${formatTime(entry.position)} of ${formatTime(entry.duration)}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-center gap-1.5 sm:flex-row sm:gap-2">
                    <Link
                      href={historyHref(entry)}
                      className="glass-soft grid size-10 place-items-center rounded-full text-[#f6f0e3] transition hover:border-accent/45 hover:text-accent"
                      aria-label={`Play ${entry.title}`}
                    >
                      <Play className="ml-0.5 size-3.5 fill-current" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => void removeHistory(entry)}
                      disabled={busy === entry.id}
                      className="glass-soft grid size-10 place-items-center rounded-full text-mist transition hover:border-red-400/35 hover:text-red-300 disabled:opacity-50"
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
        <div className="glass-card mx-auto mt-12 max-w-md px-6 py-10 text-center">
          <p className="text-sm text-mist">No favourites yet.</p>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="mt-3 inline-flex min-h-9 items-center text-xs text-accent hover:underline"
          >
            Browse the catalogue →
          </button>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-2 gap-x-3.5 gap-y-7 sm:grid-cols-3 sm:gap-y-8 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {data.favorites.map((entry) => (
            <div key={entry.id} className="group/fav relative">
              <MediaCard item={favoriteToSummary(entry)} />
              <button
                type="button"
                onClick={() => void removeFavorite(entry)}
                disabled={busy === entry.id}
                className="absolute right-2 top-2 grid size-8 place-items-center rounded-full border border-white/20 bg-black/65 text-white/85 backdrop-blur-md transition hover:border-red-400/40 hover:text-red-300 focus-visible:opacity-100 disabled:opacity-50 md:opacity-0 md:group-hover/fav:opacity-100"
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
