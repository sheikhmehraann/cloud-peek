"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Film, LoaderCircle, Search, Sparkles, TriangleAlert, Tv } from "lucide-react";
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
    <div className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)] pb-20 pt-10 sm:pt-14">
      <div className="max-w-3xl">
        <p className="eyebrow eyebrow-accent">Search worldwide</p>
        <h1 className="display mt-3 text-balance text-[clamp(2.6rem,6vw,4.6rem)] text-[#f6f0e3]">
          Find your next <span className="italic text-accent">watch</span>
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-7 text-mist">
          Every movie and series on IMDb, playable through your installed addons — plus Internet
          Archive, Wikimedia, NASA, TED and any repository you add.
        </p>
      </div>

      <form onSubmit={submit} className="relative mt-8 max-w-3xl" role="search">
        <div className="surface-raised flex h-[3.65rem] items-center gap-2 rounded-full p-1.5 pl-5 transition focus-within:border-accent/45">
          <Search className="size-5 shrink-0 text-mist/70" />
          <input
            type="search"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Search by title, actor, director, genre…"
            aria-label="Search"
            autoFocus
            className="h-full min-w-0 flex-1 bg-transparent text-base text-[#f4efe5] outline-none placeholder:text-mist/45 focus-visible:outline-none"
          />
          <button type="submit" className="btn-accent h-full shrink-0 px-6 text-sm">
            Search
          </button>
        </div>
      </form>

      {!query && (
        <div className="mt-4 flex max-w-3xl flex-wrap gap-2">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => searchSuggestion(suggestion)}
              className="chip px-3 py-1.5 text-[0.6rem] transition hover:border-accent/40 hover:text-accent-soft"
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      {query && (
        <div className="mt-12">
          <div className="flex flex-col gap-4 border-b border-white/[0.07] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.02] p-1">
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
                        ? "bg-[#f6f0e3] text-[#14110c]"
                        : "text-mist/75 hover:text-white",
                    )}
                  >
                    <Icon className="size-3.5" />
                    {entry.label}
                  </button>
                );
              })}
            </div>
            <p className="mono text-[0.6rem] uppercase tracking-[0.14em] text-mist/60">
              {loading && page === 1
                ? "Searching providers…"
                : searched
                  ? `${items.length} result${items.length === 1 ? "" : "s"} for “${query}”`
                  : `No results yet for “${query}”`}
            </p>
          </div>

          {providerErrors.length > 0 && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-accent/15 bg-accent/[0.04] px-4 py-3 text-xs text-accent-soft/75">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-accent" />
              <p>
                {providerErrors.map((entry) => `${entry.providerName}: ${entry.message}`).join(" · ")}
              </p>
            </div>
          )}

          {error && (
            <div className="mt-6 rounded-xl border border-red-400/20 bg-red-500/[0.06] px-5 py-4 text-sm text-red-200">
              {error}
            </div>
          )}

          {loading && page === 1 ? (
            <div className="mt-8">
              <GridSkeleton count={12} />
            </div>
          ) : items.length > 0 ? (
            <>
              <div className="mt-8 grid grid-cols-2 gap-x-3.5 gap-y-8 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                {items.map((item, index) => (
                  <MediaCard key={`${item.key}-${index}`} item={item} eager={index < 6} />
                ))}
              </div>
              {hasNext && (
                <div className="mt-12 flex justify-center">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => setPage((current) => current + 1)}
                    className="btn-glass h-12 px-7"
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
            <div className="mt-20 flex flex-col items-center text-center">
              <span className="grid size-14 place-items-center rounded-2xl border border-white/10 bg-white/[0.03] text-mist">
                <Search className="size-6" />
              </span>
              <h2 className="display mt-5 text-2xl text-[#f6f0e3]">
                Nothing matching “{query}”
              </h2>
              <p className="mt-2 max-w-sm text-sm leading-6 text-mist">
                Try a shorter title, a year, or a broader genre. Not every provider indexes the
                same catalogue.
              </p>
              <Link href="/browse" className="btn-glass mt-6 h-10 px-4 text-xs">
                Browse the catalogue <ArrowRight className="size-3.5" />
              </Link>
            </div>
          ) : null}
        </div>
      )}

      {!query && (
        <div className="mt-20 grid max-w-5xl gap-px overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.06] sm:grid-cols-3">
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
          ].map((card, index) => (
            <div key={card.title} className="bg-[#0e0c09] p-6">
              <span className="mono text-[0.55rem] tracking-[0.2em] text-accent/70">
                0{index + 1}
              </span>
              <h2 className="display mt-3 text-xl text-[#f6f0e3]">{card.title}</h2>
              <p className="mt-2 text-xs leading-6 text-mist/80">{card.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
