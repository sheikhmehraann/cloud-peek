"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Compass, Home, Layers, LibraryBig, Search, Settings2 } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/", label: "Home", icon: Home },
  { href: "/browse", label: "Browse", icon: Compass },
  { href: "/search", label: "Search", icon: Search },
  { href: "/library", label: "Library", icon: LibraryBig },
  { href: "/providers", label: "Providers", icon: Layers },
] as const;

export function TopNav() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const [query, setQuery] = useState("");

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = query.trim();
    if (!value) return;
    router.push(`/search?q=${encodeURIComponent(value)}`);
  }

  return (
    <header className="sticky top-0 z-50 px-3 pb-1 pt-3 sm:px-5 sm:pt-4 lg:px-8">
      <div className="glass glass-sheen mx-auto flex h-[60px] w-full max-w-[1480px] items-center gap-3 rounded-full px-2.5 sm:h-[64px] sm:gap-4 sm:px-4">
        <Logo className="pl-1" />

        <nav className="ml-2 hidden items-center gap-1 lg:flex" aria-label="Primary">
          {NAV.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "rounded-full px-4 py-2 text-[0.82rem] font-medium transition",
                  active
                    ? "bg-white text-[#0a0b0f] shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_8px_24px_-12px_rgba(255,255,255,0.5)]"
                    : "text-white/60 hover:bg-white/[0.06] hover:text-white",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <form
          onSubmit={submitSearch}
          className="group relative ml-auto hidden w-full max-w-[330px] md:block"
          role="search"
        >
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-white/45 transition group-focus-within:text-white"
            aria-hidden="true"
          />
          <input
            type="search"
            name="q"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search films, series, anything…"
            aria-label="Search"
            className="h-10 w-full rounded-full border border-white/[0.09] bg-white/[0.045] pl-10 pr-16 text-sm text-white placeholder:text-white/35 transition focus:border-white/25 focus:bg-white/[0.075] focus:outline-none"
          />
          <kbd className="pointer-events-none absolute right-3.5 top-1/2 hidden -translate-y-1/2 rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[0.6rem] font-medium text-white/45 lg:block">
            Enter
          </kbd>
        </form>

        <Link
          href="/search"
          className="ml-auto grid size-10 place-items-center rounded-full border border-white/[0.09] bg-white/[0.04] text-white/70 transition hover:border-white/20 hover:text-white md:hidden"
          aria-label="Search"
        >
          <Search className="size-4" />
        </Link>

        <Link
          href="/settings"
          className={cn(
            "hidden size-10 place-items-center rounded-full border border-white/[0.09] bg-white/[0.04] text-white/70 transition hover:border-white/20 hover:text-white sm:grid",
            pathname.startsWith("/settings") && "border-white/25 bg-white/10 text-white",
          )}
          aria-label="Settings"
        >
          <Settings2 className="size-4" />
        </Link>
      </div>
    </header>
  );
}
