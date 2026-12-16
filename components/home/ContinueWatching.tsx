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
      <div
        style={{ scrollPaddingLeft: "var(--page-gutter)", scrollPaddingRight: "var(--page-gutter)" }}
        className="no-scrollbar flex snap-x snap-proximity gap-3.5 overflow-x-auto px-[var(--page-gutter)] pb-4 pt-1"
      >
        {items.map((item) => {
          const percent =
            item.duration > 0 ? Math.min(100, Math.max(2, (item.position / item.duration) * 100)) : 2;
          return (
            <Link
              key={item.id}
              href={watchHref(item)}
              className="group w-[280px] shrink-0 snap-start sm:w-[320px]"
            >
              <div
                className="poster-frame card-hover relative aspect-video overflow-hidden border border-white/[0.09] bg-panel"
                style={{ borderRadius: "0.85rem" }}
              >
                <Poster
                  src={item.poster}
                  title={item.title}
                  className="absolute inset-0 transition duration-700 group-hover:scale-[1.04]"
                  sizes="320px"
                />
                <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0.1)_0%,rgba(0,0,0,0.08)_40%,rgba(0,0,0,0.88)_100%)]" />
                <span className="absolute inset-0 grid place-items-center opacity-0 transition duration-300 group-hover:opacity-100 group-focus-visible:opacity-100">
                  <span className="grid size-11 scale-90 place-items-center rounded-full bg-[#f6f0e3] text-[#14110c] shadow-[0_16px_40px_-12px_rgba(0,0,0,0.9)] transition duration-300 group-hover:scale-100">
                    <Play className="ml-0.5 size-4 fill-current" />
                  </span>
                </span>
                <span className="mono absolute left-3 top-3 flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[0.64rem] uppercase tracking-[0.14em] text-white/85 backdrop-blur-md">
                  <span className="size-1.5 rounded-full bg-accent" /> Resume
                </span>
                <div className="absolute inset-x-3 bottom-3.5">
                  <p className="line-clamp-1 text-[0.92rem] font-medium text-white">{item.title}</p>
                  <p className="mono mt-1.5 flex items-center gap-1.5 text-[0.68rem] uppercase tracking-[0.08em] text-white/70">
                    {item.type === "series" ? (
                      <>
                        <Tv className="size-3" /> S{item.season} · E{item.episode}
                      </>
                    ) : (
                      (item.providerName ?? "Movie")
                    )}
                    <span className="ml-auto text-accent-soft">
                      {formatTime(Math.max(0, item.duration - item.position))} left
                    </span>
                  </p>
                </div>
                <span className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
                  <span
                    className="block h-full rounded-r-full bg-accent shadow-[0_0_12px_rgba(233,180,76,0.8)]"
                    style={{ width: `${percent}%` }}
                  />
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
