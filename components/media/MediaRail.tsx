"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PublicShelf } from "@/lib/client/types";
import { MediaCard } from "@/components/media/MediaCard";
import { cn } from "@/lib/cn";

export function MediaRail({ shelf }: { shelf: PublicShelf }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  const measure = useCallback(() => {
    const node = scroller.current;
    if (!node) return;
    setEdges({
      start: node.scrollLeft <= 8,
      end: node.scrollLeft + node.clientWidth >= node.scrollWidth - 8,
    });
  }, []);

  useEffect(() => {
    measure();
    const node = scroller.current;
    if (!node) return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [measure]);

  function scrollBy(direction: 1 | -1) {
    const node = scroller.current;
    if (!node) return;
    node.scrollBy({ left: direction * Math.round(node.clientWidth * 0.82), behavior: "smooth" });
  }

  return (
    <section className="group/rail">
      <div className="mb-4 flex items-end justify-between gap-4 px-[var(--page-gutter)]">
        <div>
          <p className="eyebrow">
            {shelf.provider.name} <span className="mx-1.5 text-mist/50">/</span>
            {shelf.items.length} titles
          </p>
          <h2 className="display mt-1.5 text-[1.65rem] leading-none text-[#f6f0e3] sm:text-[1.9rem]">
            {shelf.title}
          </h2>
        </div>
        <div className="hidden items-center gap-1.5 sm:flex">
          <button
            type="button"
            onClick={() => scrollBy(-1)}
            disabled={edges.start}
            aria-label={`Scroll ${shelf.title} back`}
            className="glass-soft grid size-9 place-items-center rounded-full text-mist transition hover:border-white/25 hover:text-white disabled:pointer-events-none disabled:opacity-25"
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollBy(1)}
            disabled={edges.end}
            aria-label={`Scroll ${shelf.title} forward`}
            className="glass-soft grid size-9 place-items-center rounded-full text-mist transition hover:border-white/25 hover:text-white disabled:pointer-events-none disabled:opacity-25"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>
      <div className="relative">
        <div
          ref={scroller}
          onScroll={measure}
          style={{ scrollPaddingLeft: "var(--page-gutter)", scrollPaddingRight: "var(--page-gutter)" }}
          className={cn(
            "no-scrollbar flex snap-x snap-mandatory gap-3.5 overflow-x-auto px-[var(--page-gutter)] pb-4 pt-1",
          )}
        >
          {shelf.items.map((item, index) => (
            <MediaCard
              key={item.key}
              item={item}
              eager={index < 3}
              className="w-[42vw] shrink-0 snap-start sm:w-[26vw] md:w-[20vw] lg:w-[172px]"
            />
          ))}
        </div>
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 left-0 w-10 bg-[linear-gradient(90deg,#080706,transparent)] transition-opacity duration-300 sm:w-14",
            edges.start ? "opacity-0" : "opacity-90",
          )}
        />
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 right-0 w-12 bg-[linear-gradient(270deg,#080706,transparent)] transition-opacity duration-300 sm:w-20",
            edges.end ? "opacity-0" : "opacity-90",
          )}
        />
      </div>
    </section>
  );
}
