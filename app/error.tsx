"use client";

import Link from "next/link";
import { ArrowLeft, RefreshCw, TriangleAlert } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-[68vh] w-full max-w-2xl flex-col items-center justify-center px-6 py-16 text-center">
      <div className="w-full rounded-xl border border-line bg-surface px-6 py-12 sm:px-12">
        <span className="mx-auto grid size-14 place-items-center rounded-xl border border-danger/30 bg-danger/10 text-danger">
          <TriangleAlert className="size-6" aria-hidden="true" />
        </span>
        <p className="mono mt-6 text-xs uppercase tracking-[0.14em] text-danger">Projection interrupted</p>
        <h1 className="display mt-3 text-balance text-[clamp(2.4rem,6vw,3.6rem)] text-text">
          The projector jammed
        </h1>
        <p className="mx-auto mt-4 max-w-md text-sm leading-7 text-muted">
          Something went wrong while rendering this page. Try rolling the film again. Your profile
          and playlist are untouched.
        </p>
        {error.digest && (
          <p className="mono mt-3 text-[0.68rem] uppercase tracking-[0.14em] text-faint">
            Reference {error.digest}
          </p>
        )}
        <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
          <button type="button" onClick={reset} className="btn-primary h-11 px-5 text-sm">
            <RefreshCw className="size-4" aria-hidden="true" />
            Try again
          </button>
          <Link href="/" className="btn-glass h-11 px-5 text-sm">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
