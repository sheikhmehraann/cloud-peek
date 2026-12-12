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
      <div className="card-hover relative aspect-[2/3] overflow-hidden rounded-[1.15rem] border border-white/[0.09] bg-panel shadow-[0_18px_40px_-24px_rgba(0,0,0,0.9)]">
        <Poster
          src={item.poster}
          title={item.title}
          eager={eager}
          sizes="(max-width: 640px) 45vw, (max-width: 1024px) 24vw, 190px"
          className="absolute inset-0 transition duration-500 group-hover:scale-[1.045]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/5 to-transparent opacity-80" />

        <div className="absolute left-2 top-2 flex items-center gap-1">
          {item.type === "series" && (
            <span className="rating-pill gap-1 px-1.5 py-0.5 text-[0.55rem] font-medium uppercase tracking-wide text-white/85">
              <Tv className="size-2.5" /> Series
            </span>
          )}
        </div>

        {item.rating ? (
          <span className="rating-pill absolute right-2 top-2">
            <Star className="size-2.5 fill-amber-300 text-amber-300" />
            {item.rating.toFixed(1)}
          </span>
        ) : null}

        <div className="absolute inset-x-0 bottom-0 p-2.5">
          <p className="flex items-center gap-1.5 text-[0.65rem] font-medium text-white/80">
            {item.year ?? "—"}
            <span className="size-0.5 rounded-full bg-white/35" />
            <span className="truncate text-white/55">{item.provider.name}</span>
          </p>
        </div>

        <span className="pointer-events-none absolute inset-0 grid place-items-center opacity-0 transition duration-300 group-hover:opacity-100">
          <span className="glass-strong grid size-11 place-items-center rounded-full text-white">
            <Play className="ml-0.5 size-4 fill-current" />
          </span>
        </span>
      </div>
      <h3 className="mt-2.5 line-clamp-1 px-0.5 text-[0.85rem] font-medium text-white/90 transition group-hover:text-white">
        {item.title}
      </h3>
    </Link>
  );
}
