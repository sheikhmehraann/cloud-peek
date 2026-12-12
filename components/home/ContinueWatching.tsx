import Link from "next/link";
import { ArrowRight, Play, Tv } from "lucide-react";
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
      <div className="mb-4 flex items-end justify-between px-[var(--page-gutter)]">
        <div>
          <p className="eyebrow">Picked up where you left off</p>
          <h2 className="display mt-1.5 text-[1.65rem] leading-none text-[#f6f0e3] sm:text-[1.9rem]">
            Continue watching
          </h2>
        </div>
        <Link href="/library" className="btn-ghost">
          View library <ArrowRight className="size-3.5" />
        </Link>
      </div>
      <div className="no-scrollbar flex snap-x gap-3.5 overflow-x-auto px-[var(--page-gutter)] pb-3">
        {items.map((item) => {
          const percent =
            item.duration > 0 ? Math.min(100, Math.max(2, (item.position / item.duration) * 100)) : 2;
          return (
            <Link
              key={item.id}
              href={watchHref(item)}
              className="group w-[290px] shrink-0 snap-start sm:w-[320px]"
            >
              <div className="poster-frame relative aspect-video overflow-hidden border border-white/[0.08] bg-panel">
                <Poster
                  src={item.poster}
                  title={item.title}
                  className="absolute inset-0"
                  sizes="320px"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
                <span className="absolute inset-0 grid place-items-center opacity-0 transition duration-300 group-hover:opacity-100">
                  <span className="grid size-11 place-items-center rounded-full bg-[#f6f0e3] text-[#14110c]">
                    <Play className="ml-0.5 size-4 fill-current" />
                  </span>
                </span>
                <div className="absolute inset-x-3 bottom-3">
                  <p className="line-clamp-1 text-sm font-medium text-white">{item.title}</p>
                  <p className="mono mt-1 flex items-center gap-1.5 text-[0.55rem] uppercase tracking-[0.1em] text-white/65">
                    {item.type === "series" ? (
                      <>
                        <Tv className="size-2.5" /> S{item.season} · E{item.episode}
                      </>
                    ) : (
                      item.providerName ?? "Movie"
                    )}
                    <span className="ml-auto text-accent-soft">
                      {formatTime(Math.max(0, item.duration - item.position))} left
                    </span>
                  </p>
                </div>
                <span className="absolute inset-x-0 bottom-0 h-[3px] bg-white/15">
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
