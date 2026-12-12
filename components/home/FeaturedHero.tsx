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
    <section className="relative isolate overflow-hidden">
      <div className="absolute inset-0">
        <div className="absolute inset-0 scale-[1.04]">
          <Poster
            src={featured.backdrop ?? featured.poster}
            title={featured.title}
            eager
            className="absolute inset-0 opacity-95"
          />
        </div>
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_75%_60%_at_50%_20%,transparent_0%,rgba(5,5,8,0.18)_55%,rgba(5,5,8,0.9)_100%)]" />
        <div className="hero-wash absolute inset-0 opacity-90" />
      </div>

      <div className="relative mx-auto flex min-h-[540px] w-full max-w-[1500px] flex-col items-center justify-end px-4 pb-24 pt-24 text-center sm:min-h-[600px] sm:px-6 sm:pb-16 lg:min-h-[660px] lg:pb-20">
        <div className="max-w-3xl animate-fade-up">
          <div className="mb-4 flex flex-wrap items-center justify-center gap-2 text-[0.64rem] font-medium">
            <span className="glass-soft flex items-center gap-1.5 rounded-full px-3 py-1.5 uppercase tracking-[0.18em] text-white/80">
              {featured.type === "series" ? <Tv className="size-3" /> : <Play className="size-3 fill-current" />}
              Featured today
            </span>
            <span className="glass-soft rounded-full px-3 py-1.5 text-white/65">
              {featured.provider.name}
            </span>
          </div>

          <h1 className="text-balance font-display text-[2.4rem] font-semibold leading-[0.98] tracking-[-0.04em] text-white drop-shadow-[0_18px_40px_rgba(0,0,0,0.55)] sm:text-5xl lg:text-[5rem]">
            {featured.title}
          </h1>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[0.8rem] text-white/70">
            {featured.rating ? (
              <span className="rating-pill text-[0.7rem]">
                <Star className="size-3 fill-amber-300 text-amber-300" />
                {featured.rating.toFixed(1)}
              </span>
            ) : null}
            {featured.year && (
              <span className="flex items-center gap-1.5">
                <CalendarDays className="size-3.5" />
                {featured.year}
              </span>
            )}
            {runtime && <span>{runtime}</span>}
            {genres.length > 0 && (
              <span className="text-white/45">{genres.join(" · ")}</span>
            )}
          </div>

          <p className="mx-auto mt-4 line-clamp-2 max-w-2xl text-[0.88rem] leading-7 text-white/65 sm:text-[0.95rem]">
            {featured.description ||
              "A freely available feature from a public media library."}
          </p>

          <div className="mt-6 flex items-center justify-center gap-2.5 sm:mt-8">
            <Link
              href={`/watch/${encodeURIComponent(featured.key)}`}
              className="group inline-flex h-12 items-center gap-2.5 rounded-full bg-white px-8 text-[0.92rem] font-semibold text-[#0a0b0f] shadow-[0_20px_60px_-18px_rgba(255,255,255,0.55)] transition hover:scale-[1.02] hover:bg-white"
            >
              <Play className="size-[18px] fill-current transition group-hover:scale-110" />
              {featured.type === "series" ? "Play first episode" : "Play now"}
            </Link>
            <Link
              href={`/watch/${encodeURIComponent(featured.key)}#details`}
              aria-label="Details"
              className="glass grid size-12 place-items-center rounded-full text-white transition hover:border-white/30 hover:bg-white/10"
            >
              <Info className="size-5" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
