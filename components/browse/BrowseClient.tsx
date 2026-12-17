"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle, TriangleAlert } from "lucide-react";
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
  { value: "movie", label: "Movies" },
  { value: "series", label: "Series" },
] as const;

const SORTS = [
  { value: "popular", label: "Popular" },
  { value: "top", label: "Top rated" },
  { value: "new", label: "New releases" },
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
    <div className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)] pb-24 pt-8 sm:pt-12">
      <div className="max-w-2xl">
        <h1 className="display text-balance text-[clamp(2.1rem,4.6vw,3.5rem)] text-text">
          Browse the catalogue
        </h1>
        <p className="mt-3 text-[0.95rem] leading-7 text-muted">
          Every movie and series the enabled addons know about. Filter by type, sort order or
          genre, and load more as you go.
        </p>
      </div>

      <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div role="group" aria-label="Media type" className="flex items-center gap-2">
          <span className="text-xs font-medium text-faint">Type</span>
          {TYPES.map((entry) => (
            <button
              key={entry.value}
              type="button"
              onClick={() => setParams({ type: entry.value })}
              aria-pressed={type === entry.value}
              className={cn("chip", type === entry.value && "chip-active")}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div role="group" aria-label="Sort order" className="flex items-center gap-2">
          <span className="text-xs font-medium text-faint">Sort</span>
          {SORTS.map((entry) => (
            <button
              key={entry.value}
              type="button"
              onClick={() => setParams({ sort: entry.value })}
              aria-pressed={sort === entry.value}
              className={cn("chip", sort === entry.value && "chip-active")}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>

      {genres.length > 0 && (
        <div
          role="group"
          aria-label="Genre"
          style={{ scrollPaddingLeft: "var(--page-gutter)" }}
          className="no-scrollbar -mx-[var(--page-gutter)] mt-3 flex gap-2 overflow-x-auto px-[var(--page-gutter)] pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
        >
          <button
            type="button"
            onClick={() => setParams({ genre: "" })}
            aria-pressed={!genre}
            className={cn("chip shrink-0", !genre && "chip-active")}
          >
            All genres
          </button>
          {genres.map((entry) => (
            <button
              key={entry}
              type="button"
              onClick={() => setParams({ genre: entry })}
              aria-pressed={genre === entry}
              className={cn("chip shrink-0", genre === entry && "chip-active")}
            >
              {entry}
            </button>
          ))}
        </div>
      )}

      <div className="mt-7 flex items-center justify-between gap-4 border-b border-line-soft pb-3 text-sm text-muted">
        <p className="truncate">
          {type === "movie" ? "Movies" : "Series"}
          {genre ? ` / ${genre}` : ""} / page {page}
        </p>
        <p className="shrink-0 text-faint" aria-live="polite">
          {loading && items.length === 0 ? "Loading…" : `${items.length} loaded`}
        </p>
      </div>

      {error && (
        <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/[0.06] px-4 py-3.5 text-sm text-text">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />
          <p>{error}</p>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="mt-6">
          <GridSkeleton count={18} />
        </div>
      ) : items.length > 0 ? (
        <>
          <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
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
                className="btn-glass h-11 w-full px-6 sm:w-auto"
              >
                {loading ? (
                  <LoaderCircle className="size-4 spinner" aria-hidden="true" />
                ) : null}
                {loading ? "Loading" : `Load page ${page + 1}`}
              </button>
            </div>
          )}
        </>
      ) : (
        !loading && (
          <div className="mt-16 text-center">
            <h2 className="display text-2xl text-text">No titles for this filter</h2>
            <p className="mt-2 text-sm text-muted">
              Nothing matched this type, sort order and genre together. Pick another genre or
              switch between movies and series.
            </p>
          </div>
        )
      )}
    </div>
  );
}
