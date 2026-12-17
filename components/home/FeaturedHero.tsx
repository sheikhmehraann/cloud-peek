"use client";

import Link from "next/link";
import { Info, Play, Star } from "lucide-react";
import type { PublicDetails } from "@/lib/client/types";
import { Poster } from "@/components/media/Poster";
import { formatRuntime } from "@/lib/format";

export function FeaturedHero({ featured }: { featured: PublicDetails }) {
  const runtime = formatRuntime(featured.runtimeMinutes);
  const genres = featured.genres?.slice(0, 4) ?? [];
  const meta = [
    featured.year ? String(featured.year) : null,
    runtime,
    featured.type === "series" ? "Series" : "Film",
    featured.provider.name,
  ].filter(Boolean);

  return (
    <section className="relative isolate min-h-[560px] w-full overflow-hidden border-b border-line-soft sm:min-h-[620px] lg:min-h-[680px]">
      <Poster
        src={featured.backdrop ?? featured.poster}
        title={featured.title}
        eager
        fade={false}
        className="absolute inset-0"
      />
      <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(10,12,16,0.96)_0%,rgba(10,12,16,0.82)_30%,rgba(10,12,16,0.35)_62%,rgba(10,12,16,0.1)_100%)]" />
      <div className="absolute inset-x-0 bottom-0 h-48 bg-[linear-gradient(180deg,transparent,var(--color-bg))]" />
      <div className="absolute inset-x-0 top-0 h-24 bg-[linear-gradient(180deg,rgba(10,12,16,0.5),transparent)]" />

      <div className="relative mx-auto flex min-h-[560px] max-w-[1600px] items-end px-[var(--page-gutter)] pb-10 pt-24 sm:min-h-[620px] sm:pb-14 lg:min-h-[680px] lg:pb-16">
        <div className="max-w-[46rem] animate-fade-up">
          {genres.length > 0 ? (
            <p className="text-sm font-medium text-accent">{genres.join(" · ")}</p>
          ) : null}

          <h1 className="display mt-2.5 text-balance text-[clamp(2.5rem,6.4vw,5.25rem)] text-text">
            {featured.title}
          </h1>

          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted">
            {featured.rating ? (
              <span className="inline-flex items-center gap-1 font-medium text-text">
                <Star className="size-3.5 fill-accent text-accent" aria-hidden="true" />
                {featured.rating.toFixed(1)}
              </span>
            ) : null}
            {meta.map((entry) => (
              <span key={entry} className="flex items-center gap-3">
                <span aria-hidden="true" className="size-1 rounded-full bg-faint" />
                {entry}
              </span>
            ))}
          </div>

          {featured.description ? (
            <p className="mt-4 line-clamp-3 max-w-[40rem] text-[0.97rem] leading-7 text-muted">
              {featured.description}
            </p>
          ) : null}

          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <Link
              href={`/watch/${encodeURIComponent(featured.key)}`}
              className="btn-primary h-11 px-5 text-[0.92rem]"
            >
              <Play className="size-4 fill-current" aria-hidden="true" />
              {featured.type === "series" ? "Play first episode" : "Play now"}
            </Link>
            <Link
              href={`/watch/${encodeURIComponent(featured.key)}#details`}
              className="btn-glass h-11 px-5 text-[0.9rem]"
            >
              <Info className="size-4" aria-hidden="true" />
              More info
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
