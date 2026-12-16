import Link from "next/link";
import { ArrowLeft, Compass, Film, Search } from "lucide-react";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[68vh] w-full max-w-2xl flex-col items-center justify-center px-6 py-16 text-center">
      <div className="glass-card glass-sheen relative w-full overflow-hidden px-6 py-12 sm:px-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(ellipse_60%_100%_at_50%_0%,rgba(233,180,76,0.16),transparent_70%)]"
        />
        <span className="glass-soft relative mx-auto grid size-16 place-items-center rounded-2xl text-accent">
          <Film className="size-7" />
        </span>
        <p className="eyebrow eyebrow-accent relative mt-6">Lost reel · 404</p>
        <h1 className="display relative mt-3 text-balance text-[clamp(2.4rem,6vw,3.6rem)] text-[#f6f0e3]">
          This frame is <span className="italic text-accent">missing</span>
        </h1>
        <p className="relative mx-auto mt-4 max-w-md text-sm leading-7 text-mist/85">
          The page you were looking for is not in this print. Try searching the catalogue, or head
          back to the front row.
        </p>
        <div className="relative mt-7 flex flex-wrap items-center justify-center gap-2.5">
          <Link href="/" className="btn-primary h-11 px-5 text-sm">
            <ArrowLeft className="size-4" />
            Back to home
          </Link>
          <Link href="/browse" className="btn-glass h-11 px-5 text-sm">
            <Compass className="size-4" />
            Browse the catalogue
          </Link>
          <Link href="/search" className="btn-glass h-11 px-5 text-sm">
            <Search className="size-4" />
            Search titles
          </Link>
        </div>
      </div>
    </div>
  );
}
