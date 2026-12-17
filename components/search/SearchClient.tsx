"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, LoaderCircle, Search, TriangleAlert, X } from "lucide-react";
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
  { value: "all", label: "All" },
  { value: "movie", label: "Movies" },
  { value: "series", label: "Series" },
] as const;

const NOTES = [
  {
    title: "Worldwide catalogue",
    body: "Cinemeta supplies every IMDb movie and series, stream addons supply playable releases, and OpenSubtitles fills in subtitles.",
  },
  {
    title: "Addons, not scraping",
    body: "Every source comes from an open Stremio addon you can install, disable or remove. Streams are fetched and signed server-side.",
  },
  {
    title: "Your library stays yours",
    body: "History, favourites and continue-watching live in your own Cloud Peek database, keyed by an anonymous cookie.",
  },
];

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
    // Auto-focus helps with a keyboard, but popping the soft keyboard on phones
    // hides the results before the viewer has typed anything.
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
    <div className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)] pb-20 pt-8 sm:pt-12">
      <div className="max-w-2xl">
        <h1 className="display text-balance text-[clamp(2.1rem,4.6vw,3.5rem)] text-text">
          Find your next watch
        </h1>
        <p className="mt-3 text-[0.95rem] leading-7 text-muted">
          Search every movie and series on IMDb through your installed addons, plus Internet
          Archive, Wikimedia, PeerTube, NASA, TED and any repository you add.
        </p>
      </div>

      <form onSubmit={submit} className="mt-7 max-w-2xl" role="search">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-faint"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="search"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Title, actor, director or genre"
              aria-label="Search"
              enterKeyHint="search"
              autoComplete="off"
              spellCheck={false}
              className="search-input h-12 pl-11 pr-10 text-base"
            />
            {input && (
              <button
                type="button"
                onClick={() => {
                  setInput("");
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-faint transition hover:bg-white/10 hover:text-text"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          <button type="submit" className="btn-accent h-12 shrink-0 px-6 text-[0.92rem]">
            Search
          </button>
        </div>
      </form>

      {!query && (
        <div className="mt-5 flex max-w-2xl flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-faint">Try</span>
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => searchSuggestion(suggestion)}
              className="chip"
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      {query && (
        <div className="mt-9">
          <div className="flex flex-col gap-4 border-b border-line-soft pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div role="group" aria-label="Result type" className="flex items-center gap-2">
              {TYPES.map((entry) => (
                <button
                  key={entry.value}
                  type="button"
                  onClick={() => changeType(entry.value)}
                  aria-pressed={type === entry.value}
                  className={cn("chip", type === entry.value && "chip-active")}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <p className="flex items-center gap-2 text-sm text-muted">
              {loading && page === 1 ? (
                <>
                  <LoaderCircle className="size-3.5 spinner text-accent" aria-hidden="true" />
                  Searching providers
                </>
              ) : searched ? (
                `${items.length} result${items.length === 1 ? "" : "s"} for “${query}”`
              ) : (
                `No results yet for “${query}”`
              )}
            </p>
          </div>

          {providerErrors.length > 0 && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-warn/30 bg-warn/[0.06] px-4 py-3 text-sm text-text">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
              <p className="leading-6">
                {providerErrors.map((entry) => `${entry.providerName}: ${entry.message}`).join(" · ")}
              </p>
            </div>
          )}

          {error && (
            <div className="mt-6 rounded-xl border border-danger/30 bg-danger/[0.06] px-4 py-3.5 text-sm text-text">
              {error}
            </div>
          )}

          {loading && page === 1 ? (
            <div className="mt-6">
              <GridSkeleton count={12} />
            </div>
          ) : items.length > 0 ? (
            <>
              <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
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
                    className="btn-glass h-11 w-full px-6 sm:w-auto"
                  >
                    {loading ? (
                      <LoaderCircle className="size-4 spinner" aria-hidden="true" />
                    ) : null}
                    {loading ? "Loading" : "Load more results"}
                  </button>
                </div>
              )}
            </>
          ) : !loading && searched ? (
            <div className="mx-auto mt-14 flex max-w-md flex-col items-center text-center">
              <span className="grid size-12 place-items-center rounded-xl border border-line bg-surface text-faint">
                <Search className="size-5" aria-hidden="true" />
              </span>
              <h2 className="display mt-4 text-2xl text-text">Nothing matching “{query}”</h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                Try a shorter title, a year, or a broader genre. Not every provider indexes the same
                catalogue.
              </p>
              <Link href="/browse" className="btn-glass mt-5 h-10 px-4 text-sm">
                Browse the catalogue <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>
      )}

      {!query && (
        <div className="mt-12 grid max-w-5xl gap-3 sm:grid-cols-3">
          {NOTES.map((card) => (
            <div key={card.title} className="rounded-xl border border-line bg-surface p-5">
              <h2 className="text-[0.95rem] font-semibold text-text">{card.title}</h2>
              <p className="mt-1.5 text-sm leading-6 text-muted">{card.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
