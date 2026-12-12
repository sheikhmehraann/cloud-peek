"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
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
  const inputRef = useRef<HTMLInputElement>(null);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = query.trim();
    if (!value) return;
    router.push(`/search?q=${encodeURIComponent(value)}`);
  }

  // "/" jumps to search from anywhere, except while typing in a field.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (target?.isContentEditable) return;
      event.preventDefault();
      inputRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <header className="sticky top-0 z-50 px-3 pb-2 pt-3 sm:px-5 sm:pt-4 lg:px-8">
      <div className="glass glass-sheen mx-auto flex h-16 w-full max-w-[1560px] items-center gap-2 rounded-2xl px-3 sm:gap-4 sm:px-4">
        <Logo />

        <nav className="ml-3 hidden items-center gap-0.5 lg:flex" aria-label="Primary">
          {NAV.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative rounded-lg px-3.5 py-2 text-[0.82rem] font-medium transition-colors",
                  active ? "text-[#fff8ec]" : "text-mist/80 hover:text-[#fff8ec]",
                )}
              >
                {item.label}
                <span
                  className={cn(
                    "absolute inset-x-3.5 -bottom-0.5 h-px bg-accent transition-opacity",
                    active ? "opacity-100" : "opacity-0",
                  )}
                />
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
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-mist/60 transition group-focus-within:text-accent"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            name="q"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search the catalogue"
            aria-label="Search"
            className="h-10 w-full rounded-full border border-white/[0.08] bg-black/25 pl-10 pr-12 text-sm text-[#f4efe5] placeholder:text-mist/55 transition focus:border-accent/40 focus:bg-black/35 focus:outline-none"
          />
          <kbd className="mono pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-white/10 px-1.5 py-0.5 text-[0.58rem] text-mist/50 lg:block">
            /
          </kbd>
        </form>

        <Link
          href="/search"
          className="ml-auto grid size-10 place-items-center rounded-full border border-white/[0.08] bg-white/[0.03] text-mist transition hover:border-white/20 hover:text-white md:hidden"
          aria-label="Search"
        >
          <Search className="size-4" />
        </Link>

        <Link
          href="/library"
          className={cn(
            "hidden size-10 place-items-center rounded-full border border-white/[0.08] bg-white/[0.03] text-mist transition hover:border-white/20 hover:text-white md:grid",
            pathname.startsWith("/library") && "border-accent/40 bg-accent/10 text-accent-soft",
          )}
          aria-label="Library"
        >
          <LibraryBig className="size-4" />
        </Link>

        <Link
          href="/settings"
          className={cn(
            "hidden size-10 place-items-center rounded-full border border-white/[0.08] bg-white/[0.03] text-mist transition hover:border-white/20 hover:text-white sm:grid",
            pathname.startsWith("/settings") && "border-accent/40 bg-accent/10 text-accent-soft",
          )}
          aria-label="Settings"
        >
          <Settings2 className="size-4" />
        </Link>
      </div>
    </header>
  );
}
