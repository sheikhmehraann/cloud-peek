import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { REPO_URL } from "@/lib/constants";

export function Footer() {
  return (
    <footer className="mt-24 px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-12">
      <div className="mx-auto max-w-[1560px] border-t border-white/[0.07] pt-10">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
          <div className="max-w-md">
            <p className="display text-3xl text-[#f6f0e3]">
              Cloud <span className="italic text-accent">Peek</span>
            </p>
            <p className="mt-3 text-sm leading-6 text-mist/75">
              A browser cinema for the world&apos;s catalogue. Cloud Peek hosts no media — it plays
              public-domain archives and installable addon sources through a signed proxy.
            </p>
            <p className="mono mt-5 text-[0.58rem] uppercase tracking-[0.22em] text-mist/45">
              GPL-3.0 · Self-hosted · No accounts
            </p>
          </div>

          <nav aria-label="Product">
            <p className="eyebrow">The house</p>
            <ul className="mt-4 space-y-2.5 text-sm text-mist">
              <li>
                <Link href="/browse" className="transition hover:text-[#f6f0e3]">
                  Browse the catalogue
                </Link>
              </li>
              <li>
                <Link href="/library" className="transition hover:text-[#f6f0e3]">
                  Your library
                </Link>
              </li>
              <li>
                <Link href="/providers" className="transition hover:text-[#f6f0e3]">
                  Providers &amp; plugins
                </Link>
              </li>
              <li>
                <Link href="/settings" className="transition hover:text-[#f6f0e3]">
                  Settings
                </Link>
              </li>
            </ul>
          </nav>

          <nav aria-label="Technical">
            <p className="eyebrow">Projection booth</p>
            <ul className="mt-4 space-y-2.5 text-sm text-mist">
              <li>
                <a href="/api/health" className="transition hover:text-[#f6f0e3]">
                  API health
                </a>
              </li>
              <li>
                <a
                  href={`${REPO_URL}/blob/main/docs/PLUGIN_API.md`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 transition hover:text-[#f6f0e3]"
                >
                  Plugin API <ArrowUpRight className="size-3.5" />
                </a>
              </li>
              <li>
                <a
                  href={REPO_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 transition hover:text-[#f6f0e3]"
                >
                  Source <ArrowUpRight className="size-3.5" />
                </a>
              </li>
            </ul>
          </nav>
        </div>

        <p className="mono mt-10 text-[0.55rem] uppercase tracking-[0.2em] text-mist/35">
          Only add repositories you trust · Built for one person and a browser
        </p>
      </div>
    </footer>
  );
}
