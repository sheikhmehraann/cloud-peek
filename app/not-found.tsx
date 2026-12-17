import Link from "next/link";
import { ArrowLeft, Compass, Film, Search } from "lucide-react";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[68vh] w-full max-w-2xl flex-col items-center justify-center px-6 py-16 text-center">
      <div className="w-full rounded-xl border border-line bg-surface px-6 py-12 sm:px-12">
        <span className="mx-auto grid size-14 place-items-center rounded-xl border border-line bg-bg text-accent">
          <Film className="size-6" aria-hidden="true" />
        </span>
        <p className="mono mt-6 text-xs uppercase tracking-[0.14em] text-accent">Error 404</p>
        <h1 className="display mt-3 text-balance text-[clamp(2.4rem,6vw,3.6rem)] text-text">
          This frame is missing
        </h1>
        <p className="mx-auto mt-4 max-w-md text-sm leading-7 text-muted">
          The page you were looking for is not in this print. Try searching the catalogue, or head
          back to the front row.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
          <Link href="/" className="btn-primary h-11 px-5 text-sm">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to home
          </Link>
          <Link href="/browse" className="btn-glass h-11 px-5 text-sm">
            <Compass className="size-4" aria-hidden="true" />
            Browse the catalogue
          </Link>
          <Link href="/search" className="btn-glass h-11 px-5 text-sm">
            <Search className="size-4" aria-hidden="true" />
            Search titles
          </Link>
        </div>
      </div>
    </div>
  );
}
