import type { PublicShelf } from "@/lib/client/types";
import { MediaCard } from "@/components/media/MediaCard";

export function MediaRail({ shelf }: { shelf: PublicShelf }) {
  return (
    <section className="group/rail">
      <div className="mb-4 flex items-end justify-between gap-4 px-4 sm:px-6 lg:px-10">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-[-0.01em] text-white sm:text-xl">
            {shelf.title}
          </h2>
          <p className="mt-1 text-[0.7rem] uppercase tracking-[0.18em] text-mist/50">
            {shelf.provider.name}
          </p>
        </div>
        <span className="hidden text-xs text-mist/40 sm:block">{shelf.items.length} titles</span>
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
