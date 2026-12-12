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
            className="grid size-10 place-items-center rounded-full border border-white/10 text-mist transition hover:border-white/25 hover:text-white"
            aria-label="Refresh library"
          >
            <RefreshCw className={cn("size-4", loading && "spinner")} />
          </button>
          <Link href="/settings" className="btn-glass h-10 px-4 text-xs">
            Local profile
          </Link>
        </div>
      </div>

      <div className="mt-9 grid gap-px overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.06] sm:grid-cols-3">
        {[
          { label: "In progress", value: data.continue.length, href: null },
          { label: "Watch history", value: data.history.length, href: null },
          { label: "Favourites", value: data.favorites.length, href: null },
        ].map((stat) => (
          <div key={stat.label} className="bg-[#0e0c09] px-5 py-4">
            <p className="mono text-[0.55rem] uppercase tracking-[0.18em] text-mist/50">
              {stat.label}
            </p>
            <p className="display mt-1 text-3xl text-[#f6f0e3]">{stat.value}</p>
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
            className={cn(
              "relative flex items-center gap-2 pb-3 text-sm font-medium transition",
              tab === "history" ? "text-[#f6f0e3]" : "text-mist/60 hover:text-white",
            )}
          >
            <History className="size-4" />
            History
            <span className="mono text-[0.6rem] text-mist/50">{data.history.length}</span>
            <span
              className={cn(
                "absolute inset-x-0 bottom-0 h-px bg-accent",
                tab === "history" ? "opacity-100" : "opacity-0",
              )}
            />
          </button>
          <button
            type="button"
            onClick={() => setTab("favorites")}
            className={cn(
              "relative flex items-center gap-2 pb-3 text-sm font-medium transition",
              tab === "favorites" ? "text-[#f6f0e3]" : "text-mist/60 hover:text-white",
            )}
          >
            <Heart className="size-4" />
            Favourites
            <span className="mono text-[0.6rem] text-mist/50">{data.favorites.length}</span>
            <span
              className={cn(
                "absolute inset-x-0 bottom-0 h-px bg-accent",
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
            className="mb-2 inline-flex items-center gap-1.5 text-xs text-mist/60 transition hover:text-red-300 disabled:opacity-50"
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
          <h2 className="display mt-5 text-2xl text-[#f6f0e3]">Nothing here yet</h2>
          <p className="mt-2 max-w-md text-sm leading-6 text-mist">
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
          <div className="mt-6 divide-y divide-white/[0.05]">
            {data.history.map((entry) => {
              const percent =
                entry.duration > 0
                  ? Math.min(100, Math.round((entry.position / entry.duration) * 100))
                  : 0;
              return (
                <div key={entry.id} className="group flex flex-wrap items-center gap-4 py-4 sm:flex-nowrap">
                  <Link
                    href={historyHref(entry)}
                    className="poster-frame relative aspect-video w-32 shrink-0 overflow-hidden border border-white/[0.08] sm:w-40"
                  >
                    <Poster
                      src={entry.poster}
                      title={entry.title}
                      className="absolute inset-0"
                      sizes="160px"
                    />
                    <span className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
                      <span className="block h-full bg-accent" style={{ width: `${percent}%` }} />
                    </span>
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={historyHref(entry)}
                      className="line-clamp-1 text-[0.94rem] font-medium text-[#f0e9db] transition hover:text-accent-soft"
                    >
                      {entry.title}
                    </Link>
                    <p className="mono mt-1.5 flex flex-wrap items-center gap-2 text-[0.56rem] uppercase tracking-[0.1em] text-mist/55">
                      {entry.type === "series" ? (
                        <span className="flex items-center gap-1">
                          <Tv className="size-3" />
                          S{entry.season} E{entry.episode}
                          {entry.episodeTitle ? ` · ${entry.episodeTitle}` : ""}
                        </span>
                      ) : (
                        <span>{entry.providerName ?? "Movie"}</span>
                      )}
                      <span className="text-white/15">·</span>
                      <span>{entry.completed ? "Finished" : `${percent}% watched`}</span>
                    </p>
                    <p className="mt-1.5 flex items-center gap-1.5 text-[0.68rem] text-mist/45">
                      <Clock3 className="size-3" />
                      {entry.completed
                        ? `Watched ${formatDate(entry.updatedAt)}`
                        : `${formatTime(entry.position)} of ${formatTime(entry.duration)}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Link
                      href={historyHref(entry)}
                      className="grid size-9 place-items-center rounded-full border border-white/10 text-[#f6f0e3] transition hover:border-accent/40 hover:text-accent"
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
        <div className="mt-8 grid grid-cols-2 gap-x-3.5 gap-y-8 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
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
