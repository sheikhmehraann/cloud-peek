"use client";

import { useState } from "react";
import { Clapperboard } from "lucide-react";
import { cn } from "@/lib/cn";

function initialsFor(title: string): string {
  return title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");
}

export function Poster({
  src,
  title,
  className,
  sizes,
  eager = false,
}: {
  src?: string | null;
  title: string;
  className?: string;
  sizes?: string;
  eager?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const showImage = src && !failed;

  return (
    <div
      className={cn(
        "poster-fallback relative isolate overflow-hidden bg-panel",
        className,
      )}
    >
      {showImage ? (
        // Provider artwork can come from arbitrary installed domains, so a plain img is intentional.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          referrerPolicy="no-referrer"
          sizes={sizes}
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center">
          <Clapperboard className="size-5 text-accent/50" aria-hidden="true" />
          <span className="font-display text-2xl font-semibold tracking-tight text-white/55">
            {initialsFor(title) || "CP"}
          </span>
          <span className="line-clamp-2 text-[0.65rem] leading-4 text-white/35">{title}</span>
        </div>
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent opacity-80" />
    </div>
  );
}
