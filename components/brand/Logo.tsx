import Link from "next/link";
import { cn } from "@/lib/cn";

export function Logo({
  compact = false,
  link = true,
  className,
}: {
  compact?: boolean;
  link?: boolean;
  className?: string;
}) {
  const content = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/icons/cloud-peek.svg"
        alt=""
        className="size-8"
        width={32}
        height={32}
      />
      {!compact && (
        <span className="display text-[1.3rem] leading-none tracking-[-0.03em] text-text">
          Cloud<span className="text-accent">Peek</span>
        </span>
      )}
    </>
  );
  const classes = cn("flex shrink-0 items-center gap-2.5 rounded-lg", className);

  if (!link) {
    return <div className={classes}>{content}</div>;
  }

  return (
    <Link href="/" className={classes} aria-label="Cloud Peek home">
      {content}
    </Link>
  );
}
