import Link from "next/link";
import { Play, Tv } from "lucide-react";
import type { HistoryEntry } from "@/lib/client/types";
import { Poster } from "@/components/media/Poster";
import { formatTime } from "@/lib/format";

function watchHref(entry: HistoryEntry): string {
  const params = new URLSearchParams();
  if (entry.type === "series") {
    params.set("season", String(entry.season));
    params.set("episode", String(entry.episode));
  }
  const query = params.toString();
  return `/watch/${encodeURIComponent(entry.mediaKey)}${query ? `?${query}` : ""}`;
}

export function ContinueWatching({ items }: { items: HistoryEntry[] }) {
  if (!items.length) return null;

  return (
    <section>
      <div className="mb-3 flex items-end justify-between gap-4 px-[var(--page-gutter)]">
        <h2 className="display text-[1.35rem] leading-tight text-text sm:text-[1.5rem]">
          Continue watching
        </h2>
        <Link href="/library" className="text-sm font-medium text-muted transition-colors hover:text-text">
          View library
        </Link>
      </div>
      <div
        style={{ scrollPaddingLeft: "var(--page-gutter)", scrollPaddingRight: "var(--page-gutter)" }}
        className="no-scrollbar flex snap-x snap-proximity gap-3 overflow-x-auto px-[var(--page-gutter)] pb-3 pt-1"
      >
        {items.map((item) => {
          const percent =
            item.duration > 0 ? Math.min(100, Math.max(2, (item.position / item.duration) * 100)) : 2;
          return (
            <Link
              key={item.id}
              href={watchHref(item)}
              className="group w-[264px] shrink-0 snap-start sm:w-[312px]"
            >
              <div className="poster-frame card-hover relative aspect-video overflow-hidden">
                <Poster
                  src={item.poster}
                  title={item.title}
                  fade={false}
                  className="absolute inset-0 transition-transform duration-300 group-hover:scale-[1.03]"
                  sizes="312px"
                />
                <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0.05)_0%,rgba(0,0,0,0.1)_45%,rgba(0,0,0,0.88)_100%)]" />
                <span className="pointer-events-none absolute inset-0 grid place-items-center opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
                  <span className="grid size-10 place-items-center rounded-full bg-accent text-accent-ink">
                    <Play className="ml-0.5 size-4 fill-current" aria-hidden="true" />
                  </span>
                </span>
                <div className="absolute inset-x-3 bottom-3">
                  <p className="line-clamp-1 text-sm font-semibold text-white">{item.title}</p>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-white/75">
                    {item.type === "series" ? (
                      <>
                        <Tv className="size-3" aria-hidden="true" /> S{item.season} E{item.episode}
                      </>
                    ) : (
                      (item.providerName ?? "Movie")
                    )}
                    <span className="ml-auto text-white/90">
                      {formatTime(Math.max(0, item.duration - item.position))} left
                    </span>
                  </p>
                </div>
                <span className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
                  <span className="block h-full bg-accent" style={{ width: `${percent}%` }} />
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
