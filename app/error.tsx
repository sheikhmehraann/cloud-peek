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
      <div className="glass-card glass-sheen relative w-full overflow-hidden px-6 py-12 sm:px-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(ellipse_60%_100%_at_50%_0%,rgba(233,180,76,0.14),transparent_70%)]"
        />
        <span className="glass-soft relative mx-auto grid size-16 place-items-center rounded-2xl text-accent">
          <TriangleAlert className="size-7" />
        </span>
        <p className="eyebrow eyebrow-accent relative mt-6">Projection interrupted</p>
        <h1 className="display relative mt-3 text-balance text-[clamp(2.4rem,6vw,3.6rem)] text-[#f6f0e3]">
          The projector <span className="italic text-accent">jammed</span>
        </h1>
        <p className="relative mx-auto mt-4 max-w-md text-sm leading-7 text-mist/85">
          Something went wrong while rendering this page. Try rolling the film again — your profile
          and playlist are untouched.
        </p>
        {error.digest && (
          <p className="mono relative mt-3 text-[0.66rem] uppercase tracking-[0.14em] text-mist/55">
            Reference · {error.digest}
          </p>
        )}
        <div className="relative mt-7 flex flex-wrap items-center justify-center gap-2.5">
          <button type="button" onClick={reset} className="btn-primary h-11 px-5 text-sm">
            <RefreshCw className="size-4" />
            Try again
          </button>
          <Link href="/" className="btn-glass h-11 px-5 text-sm">
            <ArrowLeft className="size-4" />
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
