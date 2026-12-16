"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Film,
  LoaderCircle,
  Search,
  Sparkles,
  TriangleAlert,
  Tv,
  X,
} from "lucide-react";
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
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Auto-focus is helpful with a keyboard, but popping the soft keyboard on
    // phones hides the results before the viewer has even typed.
    if (window.matchMedia("(min-width: 768px)").matches) inputRef.current?.focus();
  }, []);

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
        <div className="glass glass-sheen flex h-[3.75rem] items-center gap-2 rounded-full p-1.5 pl-5 transition-[border-color,box-shadow] duration-200 focus-within:border-accent/50 focus-within:shadow-[0_0_0_4px_rgba(233,180,76,0.1),0_22px_54px_-30px_rgba(0,0,0,0.9)]">
          <Search className="size-5 shrink-0 text-mist/75" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Search by title, actor, director, genre…"
            aria-label="Search"
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            className="search-input h-full min-w-0 flex-1 bg-transparent text-base text-[#f4efe5] outline-none placeholder:text-mist/55 focus-visible:outline-none"
          />
          {input && (
            <button
              type="button"
              onClick={() => {
                setInput("");
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="grid size-8 shrink-0 place-items-center rounded-full text-mist/70 transition hover:bg-white/[0.08] hover:text-white"
            >
              <X className="size-4" />
            </button>
          )}
          <button type="submit" className="btn-accent h-full shrink-0 px-5 text-sm sm:px-6">
            Search
          </button>
        </div>
      </form>

      {!query && (
        <div className="mt-5 flex max-w-3xl flex-wrap items-center gap-2">
          <span className="mono mr-1 text-[0.68rem] uppercase tracking-[0.14em] text-mist/55">
            Try
          </span>
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => searchSuggestion(suggestion)}
              className="chip min-h-8 px-3.5 py-1.5 text-[0.68rem] transition hover:border-accent/40 hover:text-accent-soft"
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      {query && (
        <div className="mt-10">
          <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex w-full items-center gap-1 rounded-full border border-white/[0.09] bg-black/25 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-xl sm:w-auto">
              {TYPES.map((entry) => {
                const Icon = entry.icon;
                return (
                  <button
                    key={entry.value}
                    type="button"
                    onClick={() => changeType(entry.value)}
                    aria-pressed={type === entry.value}
                    className={cn(
                      "flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-4 py-2 text-[0.8rem] font-medium transition sm:flex-none",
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
            <p className="mono flex items-center gap-2 text-[0.68rem] uppercase tracking-[0.14em] text-mist/70">
              {loading && page === 1 ? (
                <>
                  <LoaderCircle className="size-3.5 spinner text-accent" />
                  Searching providers…
                </>
              ) : searched ? (
                `${items.length} result${items.length === 1 ? "" : "s"} for “${query}”`
              ) : (
                `No results yet for “${query}”`
              )}
            </p>
          </div>

          {providerErrors.length > 0 && (
            <div className="glass-soft mt-4 flex items-start gap-2.5 rounded-2xl border-accent/25 px-4 py-3 text-xs text-accent-soft/90">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-accent" />
              <p className="leading-5">
                {providerErrors.map((entry) => `${entry.providerName}: ${entry.message}`).join(" · ")}
              </p>
            </div>
          )}

          {error && (
            <div className="glass-soft mt-6 rounded-2xl border-red-400/25 px-5 py-4 text-sm text-red-200">
              {error}
            </div>
          )}

          {loading && page === 1 ? (
            <div className="mt-8">
              <GridSkeleton count={12} />
            </div>
          ) : items.length > 0 ? (
            <>
              <div className="mt-7 grid grid-cols-2 gap-x-3.5 gap-y-7 sm:grid-cols-3 sm:gap-y-8 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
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
                    className="btn-glass h-12 w-full px-7 sm:w-auto"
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
            <div className="mx-auto mt-16 flex max-w-md flex-col items-center text-center">
              <span className="glass-soft grid size-16 place-items-center rounded-2xl text-mist">
                <Search className="size-6 text-accent" />
              </span>
              <h2 className="display mt-5 text-3xl text-[#f6f0e3]">
                Nothing matching “{query}”
              </h2>
              <p className="mt-2 text-sm leading-6 text-mist/85">
                Try a shorter title, a year, or a broader genre. Not every provider indexes the
                same catalogue.
              </p>
              <Link href="/browse" className="btn-glass mt-6 h-11 px-5 text-sm">
                Browse the catalogue <ArrowRight className="size-3.5" />
              </Link>
            </div>
          ) : null}
        </div>
      )}

      {!query && (
        <div className="mt-14 grid max-w-5xl gap-3 sm:grid-cols-3">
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
            <div key={card.title} className="glass-card glass-sheen p-6">
              <span className="mono text-[0.68rem] tracking-[0.2em] text-accent/80">
                0{index + 1}
              </span>
              <h2 className="display mt-3 text-2xl text-[#f6f0e3]">{card.title}</h2>
              <p className="mt-2 text-[0.82rem] leading-6 text-mist/85">{card.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
