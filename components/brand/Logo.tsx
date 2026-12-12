import Link from "next/link";
import { cn } from "@/lib/cn";

export function Logo({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  return (
    <Link
      href="/"
      className={cn("group flex shrink-0 items-center gap-2.5 rounded-xl", className)}
      aria-label="Cloud Peek home"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/icons/cloud-peek.svg"
        alt=""
        className="size-8 transition-transform duration-300 group-hover:scale-105 sm:size-9"
        width={36}
        height={36}
      />
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className="display text-[1.35rem] leading-none text-[#f6f0e3]">
            Cloud <span className="italic text-accent">Peek</span>
          </span>
          <span className="mono mt-1 text-[0.52rem] uppercase tracking-[0.28em] text-mist/55">
            browser cinema
          </span>
        </span>
      )}
    </Link>
  );
}
