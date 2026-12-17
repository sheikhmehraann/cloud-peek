import Link from "next/link";
import { Play, Star } from "lucide-react";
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
      <div className="card-hover poster-frame relative aspect-[2/3] overflow-hidden">
        <Poster
          src={item.poster}
          title={item.title}
          eager={eager}
          fade={false}
          sizes="(max-width: 640px) 45vw, (max-width: 1024px) 24vw, 200px"
          className="absolute inset-0 transition-transform duration-300 ease-out group-hover:scale-[1.04]"
        />

        {item.rating ? (
          <span className="rating-pill absolute right-1.5 top-1.5">
            <Star className="size-2.5 fill-accent text-accent" aria-hidden="true" />
            {item.rating.toFixed(1)}
          </span>
        ) : null}

        <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/25 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
          <span className="grid size-10 place-items-center rounded-full bg-accent text-accent-ink">
            <Play className="ml-0.5 size-4 fill-current" aria-hidden="true" />
          </span>
        </span>
      </div>
      <h3 className="mt-2 line-clamp-1 text-[0.86rem] font-medium leading-5 text-text/90 transition-colors group-hover:text-text">
        {item.title}
      </h3>
      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-faint">
        {item.year ? <span>{item.year}</span> : null}
        {item.year && item.type === "series" ? <span aria-hidden="true">·</span> : null}
        {item.type === "series" ? <span>Series</span> : null}
      </p>
    </Link>
  );
}
