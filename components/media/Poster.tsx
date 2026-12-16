"use client";

import { useState } from "react";
import { Clapperboard } from "lucide-react";
import { cn } from "@/lib/cn";

function initialsFor(title: string): string {
  const words = title.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "CP";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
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
  // Callers often position the poster with `absolute inset-0`. Emitting
  // `relative` as well makes Tailwind's cascade pick one arbitrarily and can
  // collapse the poster to zero height, so only add a default when the caller
  // did not provide a position utility.
  const callerPositions = className
    ?.split(/\s+/)
    .some((value) => /^(?:absolute|fixed|relative|sticky)$/.test(value));
  const position = callerPositions ? "" : "relative";

  return (
    <div
      className={cn(
        "poster-fallback isolate overflow-hidden bg-panel",
        position,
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
          <Clapperboard className="size-5 text-accent/40" aria-hidden="true" />
          <span className="display text-3xl text-white/55">
            {initialsFor(title) || "CP"}
          </span>
          <span className="line-clamp-2 text-[0.68rem] leading-4 text-white/60">{title}</span>
        </div>
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent opacity-80" />
    </div>
  );
}
