import Link from "next/link";
import { Play, Star, Tv } from "lucide-react";
import type { PublicSummary } from "@/lib/client/types";
import { Poster } from "@/components/media/Poster";
import { cn } from "@/lib/cn";

export function MediaCard({
  item,
  className,
  eager = false,
}: {
  item: PublicSummary;
  className?: string;
  eager?: boolean;
}) {
  return (
    <Link
      href={`/watch/${encodeURIComponent(item.key)}`}
      className={cn("group block min-w-0", className)}
      prefetch={false}
    >
      <div className="card-hover poster-frame relative aspect-[2/3] overflow-hidden border border-white/[0.08] bg-panel">
        <Poster
          src={item.poster}
          title={item.title}
          eager={eager}
          sizes="(max-width: 640px) 45vw, (max-width: 1024px) 24vw, 200px"
          className="absolute inset-0 transition duration-700 group-hover:scale-[1.05]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/0 to-black/0 opacity-90 transition group-hover:from-black/90" />

        <div className="absolute inset-x-0 top-0 flex items-start justify-between p-2">
          {item.type === "series" ? (
            <span className="chip border-white/15 bg-black/40 px-1.5 py-0.5 text-[0.52rem] text-white/80">
              <Tv className="size-2.5" /> Series
            </span>
          ) : (
            <span />
          )}
          {item.rating ? (
            <span className="rating-pill">
              <Star className="size-2.5 fill-accent text-accent" />
              {item.rating.toFixed(1)}
            </span>
          ) : null}
        </div>

        <div className="absolute inset-x-0 bottom-0 p-2.5">
          <div className="flex items-end justify-between gap-2">
            <p className="mono text-[0.58rem] uppercase tracking-[0.08em] text-white/65">
              {item.year ?? "—"}
            </p>
            <span className="mono truncate text-[0.55rem] uppercase tracking-[0.08em] text-white/40">
              {item.provider.name}
            </span>
          </div>
        </div>

        <span className="pointer-events-none absolute inset-0 grid place-items-center opacity-0 transition duration-300 group-hover:opacity-100">
          <span className="grid size-11 place-items-center rounded-full bg-[#f6f0e3] text-[#14110c] shadow-[0_16px_40px_-12px_rgba(0,0,0,0.9)]">
            <Play className="ml-0.5 size-4 fill-current" />
          </span>
        </span>
      </div>
      <h3 className="mt-2.5 line-clamp-1 text-[0.84rem] font-medium text-[#f0e9db]/90 transition group-hover:text-white">
        {item.title}
      </h3>
    </Link>
  );
}
