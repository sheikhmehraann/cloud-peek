"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CalendarClock,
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
    <div className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)] pb-24 pt-10 sm:pt-14">
      <div className="max-w-3xl">
        <p className="eyebrow eyebrow-accent">Worldwide catalogue</p>
        <h1 className="display mt-3 text-balance text-[clamp(2.6rem,6vw,4.8rem)] text-[#f6f0e3]">
          The whole <span className="italic text-accent">catalogue</span>
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-7 text-mist">
          Every movie and series the catalogue addons know about, page after page — not just the
          rows on the home page. Pick a lane and keep loading.
        </p>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-2.5">
        <div className="flex w-full items-center gap-1 rounded-full border border-white/[0.09] bg-black/25 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-xl sm:w-auto">
          {TYPES.map((entry) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.value}
                type="button"
                onClick={() => setParams({ type: entry.value })}
                aria-pressed={type === entry.value}
                className={cn(
                  "flex min-h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-[0.8rem] font-medium transition sm:flex-none",
                  type === entry.value
                    ? "bg-[#f6f0e3] text-[#14110c] shadow-[0_8px_20px_-10px_rgba(246,240,227,0.5)]"
                    : "text-mist/80 hover:text-white",
                )}
              >
                <Icon className="size-3.5" />
                {entry.label}
              </button>
            );
          })}
        </div>

        <div className="flex w-full items-center gap-1 rounded-full border border-white/[0.09] bg-black/25 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-xl sm:w-auto">
          {SORTS.map((entry) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.value}
                type="button"
                onClick={() => setParams({ sort: entry.value })}
                aria-pressed={sort === entry.value}
                className={cn(
                  "flex min-h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-[0.8rem] font-medium transition sm:flex-none sm:px-3.5",
                  sort === entry.value
                    ? "bg-[#f6f0e3] text-[#14110c] shadow-[0_8px_20px_-10px_rgba(246,240,227,0.5)]"
                    : "text-mist/80 hover:text-white",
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
        <div className="no-scrollbar -mx-[var(--page-gutter)] mt-4 flex gap-2 overflow-x-auto px-[var(--page-gutter)] pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" style={{ scrollPaddingLeft: "var(--page-gutter)" }}>
          <button
            type="button"
            onClick={() => setParams({ genre: "" })}
            aria-pressed={!genre}
            className={cn(
              "chip min-h-8 shrink-0 px-3.5 py-1.5 text-[0.68rem] transition hover:text-white",
              !genre && "chip-active",
            )}
          >
            All genres
          </button>
          {genres.map((entry) => (
            <button
              key={entry}
              type="button"
              onClick={() => setParams({ genre: entry })}
              aria-pressed={genre === entry}
              className={cn(
                "chip min-h-8 shrink-0 px-3.5 py-1.5 text-[0.68rem] transition hover:text-white",
                genre === entry && "chip-active",
              )}
            >
              {entry}
            </button>
          ))}
        </div>
      )}

      <div className="mt-7 flex items-center justify-between gap-4 border-b border-white/[0.08] pb-3.5">
        <p className="mono flex min-w-0 items-center gap-2 text-[0.68rem] uppercase tracking-[0.14em] text-mist/70">
          <span className="size-1.5 shrink-0 rounded-full bg-accent" />
          <span className="truncate">
            {type === "movie" ? "Films" : "Series"}
            {genre ? ` · ${genre}` : ""} · page {page}
          </span>
        </p>
        <p className="mono shrink-0 text-[0.68rem] uppercase tracking-[0.14em] text-mist/55">
          {items.length} loaded
        </p>
      </div>

      {error && (
        <div className="glass-soft mt-8 flex items-start gap-2.5 rounded-2xl border-red-400/25 px-5 py-4 text-sm text-red-200">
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
          <div className="mt-7 grid grid-cols-2 gap-x-3.5 gap-y-7 sm:grid-cols-3 sm:gap-y-8 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
            {items.map((item, index) => (
              <MediaCard key={`${item.key}-${index}`} item={item} eager={index < 8} />
            ))}
          </div>
          {hasNext && (
            <div className="mt-12 flex justify-center">
              <button
                type="button"
                disabled={loading}
                onClick={() => void load(page + 1, false)}
                className="btn-glass h-12 w-full px-7 sm:w-auto"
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
          <div className="mt-20 text-center">
            <h2 className="display text-2xl text-[#f6f0e3]">Nothing in this lane</h2>
            <p className="mt-2 text-sm text-mist">
              The catalogue returned no titles for this combination. Try another genre.
            </p>
          </div>
        )
      )}
    </div>
  );
}
