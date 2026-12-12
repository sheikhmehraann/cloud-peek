"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CalendarClock,
  Compass,
  Film,
  Flame,
  LoaderCircle,
  Sparkles,
  Star,
  TriangleAlert,
  Tv,
} from "lucide-react";
import { api, ApiError } from "@/lib/client/api";
import type { PublicSummary } from "@/lib/client/types";
import { MediaCard } from "@/components/media/MediaCard";
import { GridSkeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/cn";

interface CatalogueResponse {
  items: PublicSummary[];
  hasNext: boolean;
  genres: string[];
}

const TYPES = [
  { value: "movie", label: "Movies", icon: Film },
  { value: "series", label: "Series", icon: Tv },
] as const;

const SORTS = [
  { value: "popular", label: "Popular now", icon: Flame },
  { value: "top", label: "Top rated", icon: Star },
  { value: "new", label: "New releases", icon: CalendarClock },
] as const;

type BrowseType = (typeof TYPES)[number]["value"];
type BrowseSort = (typeof SORTS)[number]["value"];

function parseType(value: string | null): BrowseType {
  return value === "series" ? "series" : "movie";
}

function parseSort(value: string | null): BrowseSort {
  return value === "top" || value === "new" ? value : "popular";
}

export function BrowseClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const type = parseType(searchParams.get("type"));
  const sort = parseSort(searchParams.get("sort"));
  const genre = searchParams.get("genre") ?? "";

  const [items, setItems] = useState<PublicSummary[]>([]);
  const [genres, setGenres] = useState<string[]>([]);
  const [hasNext, setHasNext] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const setParams = useCallback(
    (next: { type?: BrowseType; sort?: BrowseSort; genre?: string }) => {
      const params = new URLSearchParams();
      params.set("type", next.type ?? type);
      params.set("sort", next.sort ?? sort);
      const nextGenre = next.genre === undefined ? genre : next.genre;
      if (nextGenre) params.set("genre", nextGenre);
      router.replace(`/browse?${params.toString()}`, { scroll: false });
    },
    [genre, router, sort, type],
  );

  const load = useCallback(
    async (nextPage: number, replace: boolean) => {
      const id = ++requestId.current;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          type,
          sort,
          page: String(nextPage),
        });
        if (genre) params.set("genre", genre);
        const data = await api<CatalogueResponse>(`/api/catalogue?${params.toString()}`);
        if (id !== requestId.current) return;
        setItems((current) => (replace ? data.items : [...current, ...data.items]));
        setHasNext(data.hasNext);
        if (data.genres.length > 0) setGenres(data.genres);
        setPage(nextPage);
      } catch (loadError) {
        if (id !== requestId.current) return;
        setError(
          loadError instanceof ApiError
            ? loadError.message
            : "The catalogue could not be reached.",
        );
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [genre, sort, type],
  );

  useEffect(() => {
    void load(1, true);
  }, [load]);

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-24 pt-10 sm:px-6 lg:px-10">
      <div className="max-w-3xl">
        <p className="flex items-center gap-2 text-[0.65rem] font-semibold uppercase tracking-[0.22em] text-accent/80">
          <Compass className="size-3.5" />
          Worldwide catalogue
        </p>
        <h1 className="mt-3 text-balance font-display text-4xl font-semibold tracking-[-0.035em] text-white sm:text-5xl">
          Everything, all the way down
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-mist">
          Every movie and series the catalogue addons know about, page after page — not just the
          rows on the home page. Pick a lane and keep loading.
        </p>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-2">
        <div className="glass-soft flex items-center gap-1 rounded-full p-1">
          {TYPES.map((entry) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.value}
                type="button"
                onClick={() => setParams({ type: entry.value })}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition",
                  type === entry.value
                    ? "bg-white text-[#0a0b0f]"
                    : "text-white/60 hover:text-white",
                )}
              >
                <Icon className="size-3.5" />
                {entry.label}
              </button>
            );
          })}
        </div>

        <div className="glass-soft flex items-center gap-1 rounded-full p-1">
          {SORTS.map((entry) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.value}
                type="button"
                onClick={() => setParams({ sort: entry.value })}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition",
                  sort === entry.value
                    ? "bg-white text-[#0a0b0f]"
                    : "text-white/60 hover:text-white",
                )}
              >
                <Icon className="size-3.5" />
                {entry.label}
              </button>
            );
          })}
        </div>
      </div>

      {genres.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setParams({ genre: "" })}
            className={cn(
              "rounded-full border px-3 py-1 text-[0.7rem] transition",
              genre
                ? "border-white/[0.08] bg-white/[0.025] text-mist hover:border-accent/25 hover:text-white"
                : "border-white/30 bg-white text-[#0a0b0f]",
            )}
          >
            All genres
          </button>
          {genres.map((entry) => (
            <button
              key={entry}
              type="button"
              onClick={() => setParams({ genre: entry })}
              className={cn(
                "rounded-full border px-3 py-1 text-[0.7rem] transition",
                genre === entry
                  ? "border-white/30 bg-white text-[#0a0b0f]"
                  : "border-white/[0.08] bg-white/[0.025] text-mist hover:border-accent/25 hover:text-white",
              )}
            >
              {entry}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="mt-8 flex items-start gap-2.5 rounded-2xl border border-red-500/20 bg-red-500/[0.06] px-5 py-4 text-sm text-red-200">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <p>{error}</p>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="mt-8">
          <GridSkeleton count={18} />
        </div>
      ) : items.length > 0 ? (
        <>
          <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
            {items.map((item, index) => (
              <MediaCard key={`${item.key}-${index}`} item={item} eager={index < 8} />
            ))}
          </div>
          {hasNext && (
            <div className="mt-10 flex justify-center">
              <button
                type="button"
                disabled={loading}
                onClick={() => void load(page + 1, false)}
                className="glass-strong inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-medium text-white transition hover:bg-white/[0.08] disabled:opacity-50"
              >
                {loading ? (
                  <LoaderCircle className="size-4 spinner" />
                ) : (
                  <Sparkles className="size-4 text-accent" />
                )}
                {loading ? "Loading" : `Load page ${page + 1}`}
              </button>
            </div>
          )}
        </>
      ) : (
        !loading && (
          <div className="mt-16 text-center">
            <h2 className="font-display text-xl font-semibold text-white">Nothing in this lane</h2>
            <p className="mt-2 text-sm text-mist">
              The catalogue returned no titles for this combination. Try another genre.
            </p>
          </div>
        )
      )}
    </div>
  );
}
