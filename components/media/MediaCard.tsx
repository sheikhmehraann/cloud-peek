import Link from "next/link";
import { Play, Tv } from "lucide-react";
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
      <div className="card-hover relative aspect-[2/3] overflow-hidden rounded-2xl border border-white/[0.07] bg-panel">
        <Poster
          src={item.poster}
          title={item.title}
          eager={eager}
          sizes="(max-width: 640px) 45vw, (max-width: 1024px) 24vw, 190px"
          className="absolute inset-0"
        />
        <div className="absolute inset-x-0 top-0 flex items-start justify-between p-2.5">
          <span className="rounded-full border border-white/10 bg-black/45 px-2 py-0.5 text-[0.6rem] font-semibold uppercase tracking-[0.14em] text-white/80 backdrop-blur">
            {item.type === "series" ? "Series" : "Film"}
          </span>
        </div>
        <div className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 transition duration-200 group-hover:opacity-100">
          <span className="grid size-12 place-items-center rounded-full bg-accent text-ink shadow-xl">
            <Play className="ml-0.5 size-5 fill-current" />
          </span>
        </div>
        <div className="absolute inset-x-0 bottom-0 p-3">
          <p className="flex items-center gap-1.5 text-[0.68rem] text-white/70">
            {item.type === "series" && <Tv className="size-3" />}
            {item.year ?? "—"} <span className="text-white/25">·</span>{" "}
            <span className="truncate">{item.provider.name}</span>
          </p>
        </div>
      </div>
      <h3 className="mt-2.5 line-clamp-1 text-sm font-medium text-white/90 transition group-hover:text-accent-soft">
        {item.title}
      </h3>
    </Link>
  );
}
