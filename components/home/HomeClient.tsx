"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, RefreshCw, TriangleAlert } from "lucide-react";
import { api, ApiError } from "@/lib/client/api";
import type { HomeData } from "@/lib/client/types";
import { FeaturedHero } from "@/components/home/FeaturedHero";
import { ContinueWatching } from "@/components/home/ContinueWatching";
import { MediaRail } from "@/components/media/MediaRail";
import { RailSkeleton } from "@/components/ui/Skeleton";

const SHORTCUTS = [
  { label: "New releases", href: "/browse?sort=new" },
  { label: "Top rated", href: "/browse?sort=top" },
  { label: "Movies", href: "/browse?type=movie" },
  { label: "Series", href: "/browse?type=series" },
  { label: "All genres", href: "/browse" },
  { label: "Manage sources", href: "/providers" },
];

const SHELF_LIMIT = 14;

export function HomeClient() {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showWarnings, setShowWarnings] = useState(true);
  // Rendering every shelf puts a thousand posters in the DOM before the
  // viewer has scrolled once. The first screen keeps fourteen rows; the rest
  // stay one click away and every title is indexed in /browse.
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
      <div>
        <div className="relative min-h-[560px] border-b border-line-soft sm:min-h-[620px] lg:min-h-[680px]">
          <div className="skeleton absolute inset-0 rounded-none" />
          <div className="relative mx-auto flex min-h-[560px] max-w-[1600px] items-end px-[var(--page-gutter)] pb-12 sm:min-h-[620px] lg:min-h-[680px]">
            <div className="w-full max-w-xl">
              <div className="skeleton h-4 w-32 rounded" />
              <div className="skeleton mt-4 h-16 w-[min(520px,90%)] rounded-lg" />
              <div className="skeleton mt-4 h-3.5 w-64 rounded" />
              <div className="skeleton mt-6 h-11 w-44 rounded-lg" />
            </div>
          </div>
        </div>
        <div className="mx-auto mt-10 max-w-[1600px] space-y-10">
          <RailSkeleton />
          <RailSkeleton />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto flex min-h-[62vh] max-w-lg flex-col items-center justify-center px-6 text-center">
        <span className="grid size-12 place-items-center rounded-xl border border-danger/30 bg-danger/10 text-danger">
          <TriangleAlert className="size-5" aria-hidden="true" />
        </span>
        <h1 className="display mt-5 text-3xl text-text">The catalogue did not load</h1>
        <p className="mt-2 text-sm leading-6 text-muted">{error}</p>
        <button type="button" onClick={() => void load()} className="btn-primary mt-6 h-11 px-5">
          <RefreshCw className="size-4" aria-hidden="true" />
          Try again
        </button>
        <p className="mt-4 text-xs text-faint">
          Check the{" "}
          <a href="/api/health" className="text-accent hover:underline">
            API health endpoint
          </a>{" "}
          or provider status in Settings.
        </p>
      </div>
    );
  }

  if (!data) return null;

  const hasContent = data.shelves.length > 0;
  const errors = data.providerErrors;
  const visibleShelves = showAllShelves ? data.shelves : data.shelves.slice(0, SHELF_LIMIT);

  return (
    <div className="pb-4">
      {data.featured && <FeaturedHero featured={data.featured} />}

      <div className="mx-auto max-w-[1600px] px-[var(--page-gutter)]">
        <nav aria-label="Quick links" className="flex flex-wrap gap-2 border-b border-line-soft py-4">
          {SHORTCUTS.map((item) => (
            <Link key={item.href} href={item.href} className="chip">
              {item.label}
            </Link>
          ))}
        </nav>
      </div>

      {errors.length > 0 && showWarnings && (
        <div className="mx-auto mt-5 w-full max-w-[1600px] px-[var(--page-gutter)]">
          <div className="flex flex-col gap-3 rounded-xl border border-warn/30 bg-warn/[0.06] px-4 py-3.5 text-sm text-text sm:flex-row sm:items-start">
            <TriangleAlert className="mt-0.5 hidden size-4 shrink-0 text-warn sm:block" aria-hidden="true" />
            <div className="flex-1">
              <p className="font-semibold text-warn">Some providers did not respond</p>
              <p className="mt-1 text-sm leading-6 text-muted">
                {errors.map((entry) => `${entry.providerName}: ${entry.message}`).join(" · ")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowWarnings(false)}
              aria-label="Dismiss provider warnings"
              className="self-start rounded-md border border-line-strong px-3 py-1.5 text-xs font-medium text-text transition hover:bg-white/5"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="mt-8 space-y-10">
        <ContinueWatching items={data.continue} />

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
                  <ArrowRight className="size-4 rotate-90" aria-hidden="true" />
                </button>
                <p className="text-xs text-faint">Or page through every title in Browse</p>
              </div>
            )}
          </>
        ) : (
          <div className="mx-auto max-w-lg px-6 py-20 text-center">
            <h2 className="display text-2xl text-text">No shelves yet</h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              Every provider is disabled or returned no rows. Enable a provider in{" "}
              <Link href="/providers" className="text-accent hover:underline">
                Providers
              </Link>{" "}
              to populate your home page.
            </p>
          </div>
        )}
      </div>

      <div className="mx-auto mt-14 flex max-w-[1600px] flex-wrap items-center justify-between gap-3 border-t border-line-soft px-[var(--page-gutter)] pt-5">
        <p className="max-w-xl text-xs leading-relaxed text-faint">
          Cloud Peek hosts no video files. Every title streams through the signed proxy.
        </p>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="btn-ghost text-sm"
        >
          <RefreshCw className={`size-3.5 ${loading ? "spinner" : ""}`} aria-hidden="true" />
          Refresh shelves
        </button>
      </div>
    </div>
  );
}
