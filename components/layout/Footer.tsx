import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { REPO_URL } from "@/lib/constants";
import { Logo } from "@/components/brand/Logo";

const PRODUCT_LINKS = [
  { href: "/browse", label: "Browse" },
  { href: "/library", label: "Library" },
  { href: "/providers", label: "Providers and plugins" },
  { href: "/settings", label: "Settings" },
];

export function Footer() {
  return (
    <footer className="mt-16 border-t border-line-soft pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-10 lg:mt-24 lg:pb-12">
      <div className="mx-auto max-w-[1600px] px-[var(--page-gutter)]">
        <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr]">
          <div className="max-w-sm">
            <Logo link={false} />
            <p className="mt-4 text-sm leading-6 text-muted">
              Cloud Peek hosts no media. It plays public-domain archives and streams from the
              addons and providers you enable, through a signed proxy.
            </p>
            <p className="mono mt-5 text-[0.7rem] text-faint">
              GPL-3.0 · Self-hosted · No accounts
            </p>
          </div>

          <nav aria-label="Product">
            <p className="text-sm font-semibold text-text">Product</p>
            <ul className="mt-3 space-y-2 text-sm text-muted">
              {PRODUCT_LINKS.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="transition-colors hover:text-text">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-label="Technical">
            <p className="text-sm font-semibold text-text">Project</p>
            <ul className="mt-3 space-y-2 text-sm text-muted">
              <li>
                <a href="/api/health" className="transition-colors hover:text-text">
                  API health
                </a>
              </li>
              <li>
                <a
                  href={`${REPO_URL}/blob/main/docs/PLUGIN_API.md`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 transition-colors hover:text-text"
                >
                  Plugin API <ArrowUpRight className="size-3.5" />
                </a>
              </li>
              <li>
                <a
                  href={REPO_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 transition-colors hover:text-text"
                >
                  Source code <ArrowUpRight className="size-3.5" />
                </a>
              </li>
            </ul>
          </nav>
        </div>

        <p className="mt-10 border-t border-line-soft pt-5 text-xs text-faint">
          Only add repositories you trust. Built for one person and a browser.
        </p>
      </div>
    </footer>
  );
}
