"use client";

import Link from "next/link";
import { CalendarDays, Info, Play, Star, Tv } from "lucide-react";
import type { PublicDetails } from "@/lib/client/types";
import { Poster } from "@/components/media/Poster";
import { formatRuntime } from "@/lib/format";

export function FeaturedHero({ featured }: { featured: PublicDetails }) {
  return (
    <section className="relative isolate overflow-hidden">
      <div className="absolute inset-0">
        <div className="absolute inset-0 scale-[1.02]">
          <Poster
            src={featured.backdrop ?? featured.poster}
            title={featured.title}
            eager
            className="absolute inset-0 opacity-70 blur-[1px]"
          />
        </div>
        <div className="hero-wash absolute inset-0" />
      </div>

      <div className="relative mx-auto flex min-h-[560px] w-full max-w-[1500px] flex-col justify-end px-4 pb-14 pt-24 sm:px-6 lg:min-h-[640px] lg:px-10 lg:pb-20">
        <div className="max-w-2xl animate-fade-up">
          <div className="mb-4 flex flex-wrap items-center gap-2.5 text-[0.68rem] font-medium">
            <span className="flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent/10 px-2.5 py-1 uppercase tracking-[0.16em] text-accent">
              {featured.type === "series" ? <Tv className="size-3" /> : <Play className="size-3" />}
              Featured today
            </span>
            <span className="rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-white/70 backdrop-blur">
              {featured.provider.name}
            </span>
          </div>

          <h1 className="text-balance font-display text-[2.6rem] font-semibold leading-[0.98] tracking-[-0.035em] text-white sm:text-6xl lg:text-7xl">
            {featured.title}
          </h1>

          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-white/65">
            {featured.year && (
              <span className="flex items-center gap-1.5">
                <CalendarDays className="size-3.5" />
                {featured.year}
              </span>
            )}
            {featured.rating && (
              <span className="flex items-center gap-1.5 text-amber-300">
                <Star className="size-3.5 fill-current" />
                {featured.rating.toFixed(1)}/10
              </span>
            )}
            {formatRuntime(featured.runtimeMinutes) && <span>{formatRuntime(featured.runtimeMinutes)}</span>}
            {featured.genres?.slice(0, 2).map((genre) => (
              <span key={genre} className="rounded-md border border-white/10 px-2 py-0.5 text-xs">
                {genre}
              </span>
            ))}
          </div>

          <p className="mt-5 line-clamp-3 max-w-xl text-sm leading-7 text-white/65 sm:text-[0.95rem]">
            {featured.description || "A freely available feature from a public media library."}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href={`/watch/${encodeURIComponent(featured.key)}`}
              className="group inline-flex items-center gap-2.5 rounded-full bg-accent px-6 py-3 text-sm font-semibold text-ink shadow-[0_0_50px_-12px_rgba(124,245,198,0.55)] transition hover:bg-accent-soft"
            >
              <Play className="size-4 fill-current transition group-hover:scale-110" />
              {featured.type === "series" ? "Play first episode" : "Watch now"}
            </Link>
            <Link
              href={`/watch/${encodeURIComponent(featured.key)}#details`}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-5 py-3 text-sm font-medium text-white/85 backdrop-blur transition hover:border-white/30 hover:bg-white/[0.08]"
            >
              <Info className="size-4" />
              Details
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
