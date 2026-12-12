import Link from "next/link";
import { Code2, ShieldCheck } from "lucide-react";
import { REPO_URL } from "@/lib/constants";

export function Footer() {
  return (
    <footer className="mt-20 px-4 pb-24 pt-4 sm:px-6 lg:px-10 lg:pb-10">
      <div className="glass mx-auto flex max-w-[1480px] flex-col gap-6 rounded-3xl p-6 md:flex-row md:items-start md:justify-between md:p-7">
        <div className="max-w-xl">
          <p className="font-display text-sm font-semibold text-white">
            Cloud<span className="text-accent">Peek</span>
          </p>
          <p className="mt-2 text-xs leading-6 text-mist/70">
            Cloud Peek hosts no media. It is an extensible player that streams from public-domain
            and openly licensed sources plus installable addons through a signed proxy. Only add
            repositories you trust.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-mist">
          <Link href="/providers" className="transition hover:text-white">
            Providers &amp; plugins
          </Link>
          <Link href="/settings" className="transition hover:text-white">
            Settings
          </Link>
          <a href="/api/health" className="transition hover:text-white">
            API health
          </a>
          <a
            href={`${REPO_URL}/blob/main/docs/PLUGIN_API.md`}
            className="flex items-center gap-1.5 transition hover:text-white"
            target="_blank"
            rel="noreferrer"
          >
            <Code2 className="size-3.5" />
            Plugin API
          </a>
          <span className="flex items-center gap-1.5 text-mist/55">
            <ShieldCheck className="size-3.5" />
            GPL-3.0
          </span>
        </div>
      </div>
    </footer>
  );
}
