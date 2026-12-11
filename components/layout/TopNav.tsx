"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Home, Library, Menu, Search, Settings2, X } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/", label: "Home", icon: Home },
  { href: "/search", label: "Search", icon: Search },
  { href: "/library", label: "Library", icon: Library },
  { href: "/providers", label: "Providers", icon: Settings2 },
] as const;

export function TopNav() {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = query.trim();
    if (!value) return;
    setMenuOpen(false);
    router.push(`/search?q=${encodeURIComponent(value)}`);
  }

  return (
    <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-ink/75 backdrop-blur-2xl">
      <div className="mx-auto flex h-[68px] w-full max-w-[1500px] items-center gap-5 px-4 sm:px-6 lg:px-10">
        <Logo />

        <nav className="ml-3 hidden items-center gap-0.5 lg:flex" aria-label="Primary">
          {NAV.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "relative rounded-full px-3.5 py-2 text-sm font-medium transition",
                  active ? "text-white" : "text-mist hover:text-white",
                )}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-3.5 -bottom-[1px] h-[2px] rounded-full bg-accent" />
                )}
              </Link>
            );
          })}
        </nav>

        <form
          onSubmit={submitSearch}
          className="group relative ml-auto hidden w-full max-w-[340px] md:block"
          role="search"
        >
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-mist transition group-focus-within:text-accent"
            aria-hidden="true"
          />
          <input
            type="search"
            name="q"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search films, series, public domain…"
            aria-label="Search"
            className="h-10 w-full rounded-full border border-white/10 bg-white/[0.035] pl-10 pr-20 text-sm text-white placeholder:text-mist/60 transition focus:border-accent/40 focus:bg-white/[0.055] focus:outline-none"
          />
          <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-white/10 px-1.5 py-0.5 text-[0.6rem] font-medium text-mist/60 lg:block">
            Enter
          </kbd>
        </form>

        <Link
          href="/search"
          className="ml-auto grid size-10 place-items-center rounded-full border border-white/10 text-mist transition hover:border-accent/30 hover:text-white md:hidden"
          aria-label="Search"
        >
          <Search className="size-4" />
        </Link>

        <Link
          href="/settings"
          className={cn(
            "hidden items-center gap-2 rounded-full border border-white/10 px-3.5 py-2 text-xs font-medium text-mist transition hover:border-accent/30 hover:text-white sm:flex",
            pathname.startsWith("/settings") && "border-accent/30 text-accent",
          )}
        >
          <Settings2 className="size-3.5" />
          Settings
        </Link>

        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          className="grid size-10 place-items-center rounded-full border border-white/10 text-mist transition hover:text-white lg:hidden"
          aria-expanded={menuOpen}
          aria-label="Toggle navigation"
        >
          {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>

      {menuOpen && (
        <div className="border-t border-white/[0.06] bg-ink/95 px-4 pb-4 pt-2 lg:hidden">
          <nav className="grid gap-1" aria-label="Mobile">
            {NAV.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-mist transition hover:bg-white/[0.04] hover:text-white"
                >
                  <Icon className="size-4" />
                  {item.label}
                </Link>
              );
            })}
            <Link
              href="/settings"
              onClick={() => setMenuOpen(false)}
              className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-mist transition hover:bg-white/[0.04] hover:text-white"
            >
              <Settings2 className="size-4" />
              Settings
            </Link>
          </nav>
        </div>
      )}
    </header>
  );
}
