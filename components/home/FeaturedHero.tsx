"use client";

import Link from "next/link";
import { CalendarDays, Info, Play, Star, Tv } from "lucide-react";
import type { PublicDetails } from "@/lib/client/types";
import { Poster } from "@/components/media/Poster";
import { formatRuntime } from "@/lib/format";

export function FeaturedHero({ featured }: { featured: PublicDetails }) {
  const runtime = formatRuntime(featured.runtimeMinutes);
  const genres = featured.genres?.slice(0, 3) ?? [];

  return (
    <section className="px-[var(--page-gutter)]">
      <div className="relative isolate mx-auto min-h-[560px] w-full max-w-[1600px] overflow-hidden rounded-[1.5rem] border border-white/[0.09] sm:min-h-[600px] lg:min-h-[660px]">
        <div className="absolute inset-0">
          <Poster
            src={featured.backdrop ?? featured.poster}
            title={featured.title}
            eager
            className="absolute inset-0"
          />
          <div className="hero-scrim absolute inset-0" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_80%_at_15%_40%,rgba(8,7,6,0.72),transparent_70%)]" />
          <div className="absolute inset-0 bg-[linear-gradient(96deg,rgba(8,7,6,0.66)_0%,rgba(8,7,6,0.38)_34%,rgba(8,7,6,0.06)_62%,transparent_80%)]" />
        </div>

        <div className="relative flex h-full min-h-[560px] flex-col justify-end px-5 pb-8 pt-36 sm:min-h-[600px] sm:px-9 sm:pb-10 lg:min-h-[660px] lg:px-12 lg:pb-14">
          <div className="max-w-[46rem] animate-fade-up">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="eyebrow eyebrow-accent">Now showing</span>
              <span className="size-1 rounded-full bg-accent/60" />
              <span className="mono text-[0.6rem] uppercase tracking-[0.18em] text-mist/75">
                {featured.provider.name}
              </span>
            </div>

            <h1 className="display mt-4 text-balance text-[clamp(2.9rem,7.2vw,6.2rem)] text-[#f8f2e6] drop-shadow-[0_24px_60px_rgba(0,0,0,0.55)]">
              {featured.title}
            </h1>

            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.78rem] text-mist">
              {featured.rating ? (
                <span className="rating-pill gap-1 px-2 py-1">
                  <Star className="size-3 fill-accent text-accent" />
                  {featured.rating.toFixed(1)}
                </span>
              ) : null}
              {featured.year ? (
                <span className="mono flex items-center gap-1.5 text-[0.66rem] tracking-[0.06em]">
                  <CalendarDays className="size-3.5 text-mist/60" />
                  {featured.year}
                </span>
              ) : null}
              {runtime ? (
                <span className="mono text-[0.66rem] tracking-[0.06em]">{runtime}</span>
              ) : null}
              <span className="mono flex items-center gap-1.5 text-[0.66rem] tracking-[0.06em]">
                {featured.type === "series" ? <Tv className="size-3.5" /> : null}
                {featured.type === "series" ? "Series" : "Feature film"}
              </span>
            </div>

            {genres.length > 0 ? (
              <p className="mono mt-2 text-[0.62rem] uppercase tracking-[0.16em] text-mist/55">
                {genres.join("  ·  ")}
              </p>
            ) : null}

            <p className="mt-5 line-clamp-2 max-w-[38rem] text-[0.92rem] leading-7 text-[#efe7d8]/72">
              {featured.description || "A freely available feature from a public media library."}
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-2.5">
              <Link
                href={`/watch/${encodeURIComponent(featured.key)}`}
                className="btn-primary group h-12 px-7 text-[0.92rem]"
              >
                <Play className="size-[17px] fill-current transition group-hover:scale-110" />
                {featured.type === "series" ? "Play first episode" : "Play now"}
              </Link>
              <Link
                href={`/watch/${encodeURIComponent(featured.key)}#details`}
                className="btn-glass h-12 px-5 text-[0.86rem]"
              >
                <Info className="size-4" />
                Details
              </Link>
            </div>
          </div>

          <div className="mono absolute right-5 top-5 hidden items-center gap-2 rounded-full border border-white/15 bg-[#080706]/65 px-3 py-1 text-[0.55rem] uppercase tracking-[0.2em] text-white/75 backdrop-blur-md sm:flex lg:right-8 lg:top-8">
            <span className="size-1.5 rounded-full bg-accent pulse-soft" />
            Feature · 01
          </div>
        </div>
      </div>
    </section>
  );
}
