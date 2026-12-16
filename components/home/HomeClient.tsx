"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Film, RefreshCw, TriangleAlert, Tv } from "lucide-react";
import { api, ApiError } from "@/lib/client/api";
import type { HomeData } from "@/lib/client/types";
import { FeaturedHero } from "@/components/home/FeaturedHero";
import { ContinueWatching } from "@/components/home/ContinueWatching";
import { MediaRail } from "@/components/media/MediaRail";
import { RailSkeleton } from "@/components/ui/Skeleton";

const MARQUEE = [
  { label: "Every genre", href: "/browse" },
  { label: "Top rated", href: "/browse?sort=top" },
  { label: "New releases", href: "/browse?sort=new" },
  { label: "Series", href: "/browse?type=series" },
  { label: "Movies", href: "/browse?type=movie" },
  { label: "Worldwide addons", href: "/providers" },
];

export function HomeClient() {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showWarnings, setShowWarnings] = useState(true);
  // Rendering all ~47 shelves puts a thousand posters in the DOM before the
  // viewer has scrolled once. The first screen keeps the cinematic rows; the
  // rest are one click away and still fully indexed in /browse.
  const [showAllShelves, setShowAllShelves] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const home = await api<HomeData>("/api/home");
      setData(home);
    } catch (loadError) {
      setError(
        loadError instanceof ApiError ? loadError.message : "The home page could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="-mt-[76px]">
        <div className="px-[var(--page-gutter)] pt-[92px]">
          <div className="skeleton relative h-[520px] w-full rounded-[1.5rem] sm:h-[600px] lg:h-[660px]">
            <div className="absolute inset-x-0 bottom-12 max-w-2xl px-8">
              <div className="skeleton h-3 w-32 rounded" />
              <div className="skeleton mt-5 h-20 w-[min(560px,86%)] rounded-xl" />
              <div className="skeleton mt-4 h-3.5 w-64 rounded" />
              <div className="skeleton mt-7 h-12 w-48 rounded-full" />
            </div>
          </div>
        </div>
        <div className="mx-auto max-w-[1560px]">
          <RailSkeleton />
          <RailSkeleton />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto flex min-h-[62vh] max-w-lg flex-col items-center justify-center px-6 text-center">
        <span className="grid size-14 place-items-center rounded-2xl border border-red-400/20 bg-red-500/10 text-red-300">
          <TriangleAlert className="size-6" />
        </span>
        <h1 className="display mt-5 text-3xl text-[#f6f0e3]">The projector jammed</h1>
        <p className="mt-2 text-sm leading-6 text-mist">{error}</p>
        <button type="button" onClick={() => void load()} className="btn-primary mt-6 h-11 px-5">
          <RefreshCw className="size-4" />
          Try again
        </button>
        <p className="mono mt-4 text-[0.68rem] uppercase tracking-[0.14em] text-mist/65">
          Check the{" "}
          <a href="/api/health" className="text-accent hover:underline">
            API health endpoint
          </a>{" "}
          or provider status in Settings
        </p>
      </div>
    );
  }

  if (!data) return null;

  const hasContent = data.shelves.length > 0;
  const errors = data.providerErrors;
  const SHELF_LIMIT = 14;
  const visibleShelves = showAllShelves ? data.shelves : data.shelves.slice(0, SHELF_LIMIT);

  return (
    <div className="pb-4">
      {data.featured && (
        <div className="-mt-[76px] animate-fade-up">
          <div className="pt-[88px]">
            <FeaturedHero featured={data.featured} />
          </div>
        </div>
      )}

      {errors.length > 0 && showWarnings && (
        <div className="mx-auto mt-5 w-full max-w-[1600px] px-[var(--page-gutter)]">
          <div className="glass-soft flex flex-col gap-3 rounded-2xl border-accent/25 px-4 py-3.5 text-xs text-accent-soft/90 sm:flex-row sm:items-start">
            <TriangleAlert className="mt-0.5 hidden size-4 shrink-0 text-accent sm:block" />
            <div className="flex-1">
              <p className="mono flex items-center gap-2 text-[0.68rem] uppercase tracking-[0.14em] text-accent">
                <TriangleAlert className="size-3.5 shrink-0 sm:hidden" />
                Some providers did not respond
              </p>
              <p className="mt-1.5 leading-5 text-mist/85">
                {errors.map((entry) => `${entry.providerName}: ${entry.message}`).join(" · ")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowWarnings(false)}
              aria-label="Dismiss provider warnings"
              className="self-start rounded-full border border-accent/25 px-3.5 py-1.5 font-medium text-accent-soft transition hover:bg-accent/10"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="marquee mt-7 overflow-hidden border-y border-white/[0.07] bg-white/[0.012] py-2.5">
        <div className="marquee-track gap-10">
          {[0, 1].map((pass) => (
            <div key={pass} className="flex shrink-0 items-center gap-10" aria-hidden={pass === 1}>
              {MARQUEE.map((entry) => (
                <Link
                  key={entry.label}
                  href={entry.href}
                  tabIndex={pass === 1 ? -1 : undefined}
                  className="mono flex items-center gap-3 whitespace-nowrap px-1 py-1.5 text-[0.68rem] uppercase tracking-[0.2em] text-mist/70 transition hover:text-accent"
                >
                  <span className="size-1 rounded-full bg-accent/70" />
                  {entry.label}
                </Link>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className={`space-y-11 ${data.featured ? "mt-8" : "mt-14"}`}>
        <ContinueWatching items={data.continue} />

        <section className="mx-auto w-full max-w-[1600px] px-[var(--page-gutter)]">
          <div className="grid gap-3 sm:grid-cols-2">
            <Link
              href="/browse?type=movie"
              className="glass-card glass-sheen group relative flex min-h-[156px] flex-col justify-between overflow-hidden p-6 transition duration-300 hover:-translate-y-0.5 hover:border-accent/40"
            >
              <span
                aria-hidden="true"
                className="absolute -right-6 -top-8 text-accent/[0.07] transition duration-500 group-hover:rotate-6 group-hover:text-accent/[0.13]"
              >
                <Film className="size-40" strokeWidth={0.6} />
              </span>
              <div>
                <p className="eyebrow">The whole catalogue</p>
                <h2 className="display mt-2 text-4xl text-[#f6f0e3]">Every movie</h2>
              </div>
              <p className="mt-4 flex items-center justify-between gap-4">
                <span className="mono text-[0.68rem] uppercase tracking-[0.12em] text-mist/70">
                  50 per page · 19 genres
                </span>
                <span className="grid size-9 shrink-0 place-items-center rounded-full border border-white/15 bg-white/[0.04] text-mist transition group-hover:border-accent/50 group-hover:bg-accent/15 group-hover:text-accent">
                  <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
                </span>
              </p>
            </Link>
            <Link
              href="/browse?type=series"
              className="glass-card glass-sheen group relative flex min-h-[156px] flex-col justify-between overflow-hidden p-6 transition duration-300 hover:-translate-y-0.5 hover:border-accent/40"
            >
              <span
                aria-hidden="true"
                className="absolute -right-6 -top-8 text-accent/[0.07] transition duration-500 group-hover:-rotate-6 group-hover:text-accent/[0.13]"
              >
                <Tv className="size-40" strokeWidth={0.6} />
              </span>
              <div>
                <p className="eyebrow">Season after season</p>
                <h2 className="display mt-2 text-4xl text-[#f6f0e3]">Every series</h2>
              </div>
              <p className="mt-4 flex items-center justify-between gap-4">
                <span className="mono text-[0.68rem] uppercase tracking-[0.12em] text-mist/70">
                  Full episode lists · subtitles
                </span>
                <span className="grid size-9 shrink-0 place-items-center rounded-full border border-white/15 bg-white/[0.04] text-mist transition group-hover:border-accent/50 group-hover:bg-accent/15 group-hover:text-accent">
                  <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
                </span>
              </p>
            </Link>
          </div>
        </section>

        {hasContent ? (
          <>
            {visibleShelves.map((shelf) => (
              <MediaRail key={shelf.id} shelf={shelf} />
            ))}
            {!showAllShelves && data.shelves.length > SHELF_LIMIT && (
              <div className="flex flex-col items-center gap-3 px-[var(--page-gutter)] pt-2">
                <button
                  type="button"
                  onClick={() => setShowAllShelves(true)}
                  className="btn-glass h-11 px-6"
                >
                  Show all {data.shelves.length} shelves
                  <ArrowRight className="size-3.5 rotate-90" />
                </button>
                <p className="mono text-[0.66rem] uppercase tracking-[0.14em] text-mist/60">
                  Or page through every title in Browse
                </p>
              </div>
            )}
          </>
        ) : (
          <div className="mx-auto max-w-lg px-6 py-20 text-center">
            <h2 className="display text-2xl text-[#f6f0e3]">No shelves yet</h2>
            <p className="mt-2 text-sm leading-6 text-mist">
              Every provider is disabled or returned no rows. Enable a provider in{" "}
              <Link href="/providers" className="text-accent hover:underline">
                Providers
              </Link>{" "}
              to populate your home page.
            </p>
          </div>
        )}
      </div>

      <div className="mx-auto mt-16 flex max-w-[1600px] flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] px-[var(--page-gutter)] pt-6">
        <p className="mono max-w-xl text-[0.66rem] uppercase leading-relaxed tracking-[0.12em] text-mist/60">
          Cloud Peek hosts no video files · every title streams through the signed proxy
        </p>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="btn-ghost"
        >
          <RefreshCw className={`size-3.5 ${loading ? "spinner" : ""}`} />
          Refresh shelves
        </button>
      </div>
    </div>
  );
}
