import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { REPO_URL } from "@/lib/constants";

export function Footer() {
  return (
    <footer className="relative mt-20 px-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))] pt-6 sm:px-6 lg:mt-28 lg:px-10 lg:pb-12">
      <div className="mx-auto max-w-[1560px]">
        <div
          aria-hidden="true"
          className="h-px w-full bg-[linear-gradient(90deg,transparent,rgba(255,244,225,0.14)_18%,rgba(233,180,76,0.28)_50%,rgba(255,244,225,0.14)_82%,transparent)]"
        />
        <div className="grid gap-10 pt-10 md:grid-cols-[1.4fr_1fr_1fr]">
          <div className="max-w-md">
            <p className="display text-3xl text-[#f6f0e3]">
              Cloud <span className="italic text-accent">Peek</span>
            </p>
            <p className="mt-3 text-sm leading-6 text-mist/80">
              A browser cinema for the world&apos;s catalogue. Cloud Peek hosts no media — it plays
              public-domain archives and installable addon sources through a signed proxy.
            </p>
            <p className="mono mt-5 text-[0.66rem] uppercase tracking-[0.2em] text-mist/55">
              GPL-3.0 · Self-hosted · No accounts
            </p>
          </div>

          <nav aria-label="Product">
            <p className="eyebrow">The house</p>
            <ul className="mt-4 space-y-3 text-sm text-mist/90">
              <li>
                <Link
                  href="/browse"
                  className="inline-flex min-h-6 items-center transition hover:text-[#f6f0e3]"
                >
                  Browse the catalogue
                </Link>
              </li>
              <li>
                <Link
                  href="/library"
                  className="inline-flex min-h-6 items-center transition hover:text-[#f6f0e3]"
                >
                  Your library
                </Link>
              </li>
              <li>
                <Link
                  href="/providers"
                  className="inline-flex min-h-6 items-center transition hover:text-[#f6f0e3]"
                >
                  Providers &amp; plugins
                </Link>
              </li>
              <li>
                <Link
                  href="/settings"
                  className="inline-flex min-h-6 items-center transition hover:text-[#f6f0e3]"
                >
                  Settings
                </Link>
              </li>
            </ul>
          </nav>

          <nav aria-label="Technical">
            <p className="eyebrow">Projection booth</p>
            <ul className="mt-4 space-y-3 text-sm text-mist/90">
              <li>
                <a
                  href="/api/health"
                  className="inline-flex min-h-6 items-center transition hover:text-[#f6f0e3]"
                >
                  API health
                </a>
              </li>
              <li>
                <a
                  href={`${REPO_URL}/blob/main/docs/PLUGIN_API.md`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-6 items-center gap-1 transition hover:text-[#f6f0e3]"
                >
                  Plugin API <ArrowUpRight className="size-3.5" />
                </a>
              </li>
              <li>
                <a
                  href={REPO_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-6 items-center gap-1 transition hover:text-[#f6f0e3]"
                >
                  Source <ArrowUpRight className="size-3.5" />
                </a>
              </li>
            </ul>
          </nav>
        </div>

        <p className="mono mt-10 text-[0.66rem] uppercase tracking-[0.18em] text-mist/50">
          Only add repositories you trust · Built for one person and a browser
        </p>
      </div>
    </footer>
  );
}
