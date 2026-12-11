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
      className={cn("group flex items-center gap-2.5 rounded-xl", className)}
      aria-label="Cloud Peek home"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/icons/cloud-peek.svg"
        alt=""
        className="size-9 transition-transform duration-300 group-hover:scale-105"
        width={36}
        height={36}
      />
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className="font-display text-[1.05rem] font-semibold tracking-[-0.01em] text-white">
            Cloud<span className="text-accent">Peek</span>
          </span>
          <span className="mt-1 text-[0.6rem] font-medium uppercase tracking-[0.24em] text-mist/60">
            browser cinema
          </span>
        </span>
      )}
    </Link>
  );
}
