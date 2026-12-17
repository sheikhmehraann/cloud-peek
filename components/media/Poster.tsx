"use client";

import { useState } from "react";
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
  fade = true,
}: {
  src?: string | null;
  title: string;
  className?: string;
  sizes?: string;
  eager?: boolean;
  fade?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const showImage = src && !failed;
  // Callers often position the poster with `absolute inset-0`. Emitting
  // `relative` as well lets Tailwind pick one arbitrarily and can collapse the
  // poster to zero height, so only add a default when the caller gave none.
  const callerPositions = className
    ?.split(/\s+/)
    .some((value) => /^(?:absolute|fixed|relative|sticky)$/.test(value));
  const position = callerPositions ? "" : "relative";

  return (
    <div className={cn("poster-fallback isolate overflow-hidden", position, className)}>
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
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-3 text-center">
          <span className="display text-3xl text-white/40">{initialsFor(title) || "CP"}</span>
          <span className="line-clamp-2 text-[0.7rem] leading-4 text-white/45">{title}</span>
        </div>
      )}
      {fade ? (
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
      ) : null}
    </div>
  );
}
