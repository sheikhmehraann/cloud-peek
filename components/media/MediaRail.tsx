import type { PublicShelf } from "@/lib/client/types";
import { MediaCard } from "@/components/media/MediaCard";

export function MediaRail({ shelf }: { shelf: PublicShelf }) {
  return (
    <section className="group/rail">
      <div className="mb-4 flex items-end justify-between gap-4 px-4 sm:px-6 lg:px-10">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-[-0.015em] text-white sm:text-xl">
            {shelf.title}
          </h2>
          <div className="mt-1.5 flex items-center gap-2">
            <span className="size-1.5 rounded-full bg-accent/80 shadow-[0_0_10px_rgba(124,245,198,0.8)]" />
            <p className="text-[0.66rem] uppercase tracking-[0.18em] text-mist/55">
              {shelf.provider.name}
            </p>
            <span className="hidden text-[0.66rem] text-mist/35 sm:inline">
              {shelf.items.length} titles
            </span>
          </div>
        </div>
      </div>
      <div className="no-scrollbar flex snap-x snap-mandatory gap-3.5 overflow-x-auto px-4 pb-2 sm:px-6 lg:px-10">
        {shelf.items.map((item, index) => (
          <MediaCard
            key={item.key}
            item={item}
            eager={index < 2}
            className="w-[42vw] shrink-0 snap-start sm:w-[28vw] md:w-[22vw] lg:w-[184px]"
          />
        ))}
      </div>
    </section>
  );
}
