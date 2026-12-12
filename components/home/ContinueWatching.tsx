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
      <div className="mb-4 flex items-end justify-between px-4 sm:px-6 lg:px-10">
        <div>
          <h2 className="font-display text-lg font-semibold text-white sm:text-xl">Continue watching</h2>
          <p className="mt-1 text-[0.7rem] uppercase tracking-[0.18em] text-mist/50">
            Picked up where you left off
          </p>
        </div>
        <Link href="/library" className="glass-soft rounded-full px-3.5 py-1.5 text-[0.7rem] font-medium text-white/75 transition hover:border-white/25 hover:text-white">
          View library →
        </Link>
      </div>
      <div className="no-scrollbar flex snap-x gap-3.5 overflow-x-auto px-4 pb-2 sm:px-6 lg:px-10">
        {items.map((item) => {
          const percent =
            item.duration > 0 ? Math.min(100, Math.max(2, (item.position / item.duration) * 100)) : 2;
          return (
            <Link
              key={item.id}
              href={watchHref(item)}
              className="glass group flex w-[300px] shrink-0 snap-start gap-3 rounded-2xl p-2.5 transition hover:border-white/25 hover:bg-white/[0.06]"
            >
              <div className="relative aspect-video w-[132px] shrink-0 overflow-hidden rounded-xl">
                <Poster
                  src={item.poster}
                  title={item.title}
                  className="absolute inset-0"
                  sizes="132px"
                />
                <span className="absolute inset-0 grid place-items-center bg-black/20 opacity-0 transition group-hover:opacity-100">
                  <span className="grid size-9 place-items-center rounded-full bg-white text-ink">
                    <Play className="ml-0.5 size-4 fill-current" />
                  </span>
                </span>
                <span className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
                  <span
                    className="block h-full bg-accent"
                    style={{ width: `${percent}%` }}
                  />
                </span>
              </div>
              <div className="flex min-w-0 flex-1 flex-col justify-center py-1">
                <p className="line-clamp-2 text-sm font-medium leading-5 text-white/90">
                  {item.title}
                </p>
                <p className="mt-1 truncate text-xs text-mist/65">
                  {item.type === "series" ? (
                    <span className="flex items-center gap-1">
                      <Tv className="size-3" />S{item.season} · E{item.episode}
                      {item.episodeTitle ? ` · ${item.episodeTitle}` : ""}
                    </span>
                  ) : (
                    item.providerName ?? "Movie"
                  )}
                </p>
                <p className="mt-auto text-[0.7rem] font-medium text-accent/80">
                  {formatTime(Math.max(0, item.duration - item.position))} left
                </p>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
