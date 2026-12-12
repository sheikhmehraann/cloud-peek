"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Film, LoaderCircle, Search, Sparkles, TriangleAlert, Tv } from "lucide-react";
import { api, ApiError } from "@/lib/client/api";
import type { PublicSummary, SearchData } from "@/lib/client/types";
import { MediaCard } from "@/components/media/MediaCard";
import { GridSkeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/cn";

const SUGGESTIONS = [
  "Chaplin",
  "Film noir",
  "Sci-fi",
  "Western",
  "Cartoon",
  "Silent film",
  "Hitchcock",
  "Monster",
];

const TYPES = [
  { value: "all", label: "All", icon: Sparkles },
  { value: "movie", label: "Films", icon: Film },
  { value: "series", label: "Series", icon: Tv },
] as const;

type SearchType = (typeof TYPES)[number]["value"];

export function SearchClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";
  const initialType = (searchParams.get("type") ?? "all") as SearchType;
  const validInitialType: SearchType = ["all", "movie", "series"].includes(initialType)
    ? initialType
    : "all";

  const [input, setInput] = useState(initialQuery);
  const [query, setQuery] = useState(initialQuery);
  const [type, setType] = useState<SearchType>(validInitialType);
  const [items, setItems] = useState<PublicSummary[]>([]);
  const [hasNext, setHasNext] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [providerErrors, setProviderErrors] = useState<SearchData["providerErrors"]>([]);
  const [searched, setSearched] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    setInput(initialQuery);
    setQuery(initialQuery);
    setType(validInitialType);
    setPage(1);
  }, [initialQuery, validInitialType]);

  const runSearch = useCallback(
    async (searchQuery: string, searchPage: number, searchType: SearchType, append: boolean) => {
      if (!searchQuery.trim()) {
        setItems([]);
        setHasNext(false);
        setSearched(false);
        setError(null);
        return;
      }
      const id = ++requestId.current;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          q: searchQuery,
          page: String(searchPage),
          type: searchType,
        });
        const data = await api<SearchData>(`/api/search?${params.toString()}`);
        if (id !== requestId.current) return;
        setItems((current) => (append ? [...current, ...data.items] : data.items));
        setHasNext(data.hasNext);
        setProviderErrors(data.providerErrors);
        setSearched(true);
      } catch (searchError) {
        if (id !== requestId.current) return;
        setError(
          searchError instanceof ApiError ? searchError.message : "Search could not be completed.",
        );
        if (!append) setItems([]);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void runSearch(query, page, type, page > 1);
  }, [query, page, type, runSearch]);

  function pushUrl(nextQuery: string, nextType: SearchType) {
    const params = new URLSearchParams();
    if (nextQuery.trim()) params.set("q", nextQuery.trim());
    if (nextType !== "all") params.set("type", nextType);
    router.replace(`/search${params.toString() ? `?${params.toString()}` : ""}`, {
      scroll: false,
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = input.trim();
    setQuery(value);
    setPage(1);
    setItems([]);
    pushUrl(value, type);
  }

  function changeType(nextType: SearchType) {
    setType(nextType);
    setPage(1);
    setItems([]);
    pushUrl(query, nextType);
  }

  function searchSuggestion(value: string) {
    setInput(value);
    setQuery(value);
    setPage(1);
    setItems([]);
    pushUrl(value, type);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-20 pt-5 sm:px-6 sm:pt-7 lg:px-10">
      <div className="mx-auto max-w-3xl text-center">
        <p className="text-[0.66rem] font-semibold uppercase tracking-[0.26em] text-white/40">
          Search worldwide
        </p>
        <h1 className="mt-3 text-balance font-display text-4xl font-semibold tracking-[-0.035em] text-white sm:text-5xl">
          Find your next watch
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-mist">
          Every movie and series on IMDb, playable through your installed addons — plus Internet
          Archive, Wikimedia, NASA, TED and any repository you add.
        </p>

        <form onSubmit={submit} className="relative mx-auto mt-8 max-w-2xl" role="search">
          <div className="glass-strong flex h-14 items-center gap-2 rounded-full p-1.5 pl-5 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]">
            <Search className="size-5 shrink-0 text-white/45" />
            <input
              type="search"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Search by title, actor, director, genre…"
              aria-label="Search"
              autoFocus
              className="h-full min-w-0 flex-1 bg-transparent text-base text-white outline-none placeholder:text-white/35"
            />
            <button
              type="submit"
              className="h-full shrink-0 rounded-full bg-white px-5 text-sm font-semibold text-[#0a0b0f] transition hover:bg-white/90 sm:px-6"
            >
              Search
            </button>
          </div>
        </form>

        {!query && (
          <div className="mx-auto mt-5 flex max-w-2xl flex-wrap justify-center gap-2">
            {SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => searchSuggestion(suggestion)}
                className="glass-soft rounded-full px-3.5 py-1.5 text-xs text-white/65 transition hover:border-white/25 hover:text-white"
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}
      </div>

      {query && (
        <div className="mt-10">
          <div className="flex flex-col gap-4 border-b border-white/[0.06] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="glass-soft flex items-center gap-1 rounded-full p-1">
              {TYPES.map((entry) => {
                const Icon = entry.icon;
                return (
                  <button
                    key={entry.value}
                    type="button"
                    onClick={() => changeType(entry.value)}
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
            <p className="text-xs text-mist">
              {loading && page === 1
                ? "Searching providers…"
                : searched
                  ? `${items.length} result${items.length === 1 ? "" : "s"} for “${query}”`
                  : `No results yet for “${query}”`}
            </p>
          </div>

          {providerErrors.length > 0 && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-400/15 bg-amber-400/[0.05] px-4 py-3 text-xs text-amber-100/75">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-300" />
              <p>
                {providerErrors.map((entry) => `${entry.providerName}: ${entry.message}`).join(" · ")}
              </p>
            </div>
          )}

          {error && (
            <div className="mt-6 rounded-2xl border border-red-500/20 bg-red-500/[0.06] px-5 py-4 text-sm text-red-200">
              {error}
            </div>
          )}

          {loading && page === 1 ? (
            <div className="mt-7">
              <GridSkeleton count={12} />
            </div>
          ) : items.length > 0 ? (
            <>
              <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                {items.map((item, index) => (
                  <MediaCard key={`${item.key}-${index}`} item={item} eager={index < 6} />
                ))}
              </div>
              {hasNext && (
                <div className="mt-10 flex justify-center">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => setPage((current) => current + 1)}
                    className="glass-strong inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-medium text-white transition hover:bg-white/[0.08] disabled:opacity-50"
                  >
                    {loading ? (
                      <LoaderCircle className="size-4 spinner" />
                    ) : (
                      <Sparkles className="size-4 text-accent" />
                    )}
                    {loading ? "Loading" : "Load more results"}
                  </button>
                </div>
              )}
            </>
          ) : !loading && searched ? (
            <div className="mt-16 flex flex-col items-center text-center">
              <span className="glass grid size-14 place-items-center rounded-2xl text-mist">
                <Search className="size-6" />
              </span>
              <h2 className="mt-5 font-display text-xl font-semibold text-white">
                Nothing matching “{query}”
              </h2>
              <p className="mt-2 max-w-sm text-sm leading-6 text-mist">
                Try a shorter title, a year, or a broader genre. Not every provider indexes the
                same catalog.
              </p>
              <Link
                href="/"
                className="glass mt-5 rounded-full px-4 py-2 text-xs font-medium text-white transition hover:border-white/25"
              >
                Back to home
              </Link>
            </div>
          ) : null}
        </div>
      )}

      {!query && (
        <div className="mx-auto mt-16 grid max-w-4xl gap-3 sm:grid-cols-3">
          {[
            {
              title: "Worldwide catalogue",
              body: "Cinemeta supplies every IMDb movie and series, Torrentio supplies playable releases and OpenSubtitles adds subtitles.",
            },
            {
              title: "Addons, not scraping",
              body: "Every source comes from an open Stremio addon you can install, disable or remove. Streams are fetched and signed server-side.",
            },
            {
              title: "Your library stays yours",
              body: "History, favourites and continue-watching live in your own Cloud Peek database, keyed by an anonymous cookie.",
            },
          ].map((card) => (
            <div
              key={card.title}
              className="glass rounded-2xl p-5"
            >
              <h2 className="font-display text-sm font-semibold text-white">{card.title}</h2>
              <p className="mt-2 text-xs leading-6 text-mist">{card.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
