"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { api, ApiError } from "@/lib/client/api";
import type { HomeData } from "@/lib/client/types";
import { FeaturedHero } from "@/components/home/FeaturedHero";
import { ContinueWatching } from "@/components/home/ContinueWatching";
import { MediaRail } from "@/components/media/MediaRail";
import { RailSkeleton } from "@/components/ui/Skeleton";

export function HomeClient() {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showWarnings, setShowWarnings] = useState(true);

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
        <div className="skeleton relative h-[560px] w-full overflow-hidden lg:h-[640px]">
          <div className="absolute inset-x-0 bottom-16 mx-auto w-full max-w-[1500px] px-4 sm:px-6 lg:px-10">
            <div className="skeleton h-4 w-36 rounded" />
            <div className="skeleton mt-5 h-20 w-[min(640px,80%)] rounded-2xl" />
            <div className="skeleton mt-4 h-4 w-64 rounded" />
            <div className="skeleton mt-6 h-12 w-52 rounded-full" />
          </div>
        </div>
        <div className="mx-auto max-w-[1500px]">
          <RailSkeleton />
          <RailSkeleton />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto flex min-h-[62vh] max-w-lg flex-col items-center justify-center px-6 text-center">
        <span className="grid size-14 place-items-center rounded-2xl border border-red-500/20 bg-red-500/10 text-red-300">
          <TriangleAlert className="size-6" />
        </span>
        <h1 className="mt-5 font-display text-2xl font-semibold text-white">The projector jammed</h1>
        <p className="mt-2 text-sm leading-6 text-mist">{error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-ink transition hover:bg-accent-soft"
        >
          <RefreshCw className="size-4" />
          Try again
        </button>
        <p className="mt-4 text-xs text-mist/50">
          Check the{" "}
          <a href="/api/health" className="text-accent hover:underline">
            API health endpoint
          </a>{" "}
          or the provider status in Settings.
        </p>
      </div>
    );
  }

  if (!data) return null;

  const hasContent = data.shelves.length > 0;
  const errors = data.providerErrors;

  return (
    <div className="pb-4">
      {data.featured && <FeaturedHero featured={data.featured} />}

      {errors.length > 0 && showWarnings && (
        <div className="mx-auto mt-6 w-full max-w-[1500px] px-4 sm:px-6 lg:px-10">
          <div className="flex items-start gap-3 rounded-2xl border border-amber-400/15 bg-amber-400/[0.06] px-4 py-3 text-xs text-amber-100/80">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-300" />
            <div className="flex-1">
              <p className="font-medium text-amber-200">Some providers did not respond</p>
              <p className="mt-1 leading-5">
                {errors.map((entry) => `${entry.providerName}: ${entry.message}`).join(" · ")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowWarnings(false)}
              className="text-amber-200/60 transition hover:text-amber-100"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className={`space-y-10 ${data.featured ? "mt-2" : "mt-10"}`}>
        <ContinueWatching items={data.continue} />

        {hasContent ? (
          data.shelves.map((shelf) => <MediaRail key={shelf.id} shelf={shelf} />)
        ) : (
          <div className="mx-auto max-w-lg px-6 py-20 text-center">
            <h2 className="font-display text-xl font-semibold text-white">No shelves yet</h2>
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

      <div className="mx-auto mt-14 flex max-w-[1500px] flex-wrap items-center justify-between gap-3 border-t border-white/[0.05] px-4 pt-6 text-xs text-mist/50 sm:px-6 lg:px-10">
        <p>
          Streaming public-domain and openly licensed media from Internet Archive, Wikimedia
          Commons, NASA and TED. Cloud Peek hosts no video files.
        </p>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 transition hover:border-accent/30 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`size-3 ${loading ? "spinner" : ""}`} />
          Refresh
        </button>
      </div>
    </div>
  );
}
