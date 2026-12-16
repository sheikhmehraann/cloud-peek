"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Compass, Home, Layers, LibraryBig, Search, Settings2, X } from "lucide-react";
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
  const [scrolled, setScrolled] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Keep the header field in sync when landing on a search URL.
  useEffect(() => {
    if (pathname === "/search") {
      const fromUrl = new URLSearchParams(window.location.search).get("q") ?? "";
      setQuery(fromUrl);
    }
  }, [pathname]);

  useEffect(() => {
    function onScroll() {
      setScrolled(window.scrollY > 12);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = query.trim();
    if (!value) {
      router.push("/search");
      return;
    }
    router.push(`/search?q=${encodeURIComponent(value)}`);
  }

  // "/" jumps to search from anywhere, except while typing in a field.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && document.activeElement === inputRef.current) {
        inputRef.current?.blur();
        return;
      }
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
    <header
      className="sticky top-0 z-50 px-3 pb-2 pt-3 sm:px-5 sm:pt-4 lg:px-8"
      aria-label="Site header"
    >
      <div
        className={cn(
          "glass glass-sheen mx-auto flex h-16 w-full max-w-[1560px] items-center gap-2 rounded-2xl px-3 transition-[border-color,box-shadow] duration-300 sm:gap-4 sm:px-4",
          scrolled && "nav-scrolled",
        )}
      >
        <Logo />

        <nav className="ml-2 hidden items-center gap-0.5 lg:flex" aria-label="Primary">
          {NAV.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative rounded-lg px-3.5 py-2 text-[0.84rem] font-medium transition-colors",
                  active ? "text-[#fff8ec]" : "text-mist/80 hover:text-[#fff8ec]",
                )}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute inset-x-3.5 -bottom-0.5 h-px bg-accent shadow-[0_0_10px_rgba(233,180,76,0.7)] transition-opacity",
                    active ? "opacity-100" : "opacity-0",
                  )}
                />
              </Link>
            );
          })}
        </nav>

        <form
          onSubmit={submitSearch}
          className="group relative ml-auto hidden w-full max-w-[360px] md:block"
          role="search"
          aria-label="Search the catalogue"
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
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            className={cn(
              "h-10 w-full rounded-full border border-white/[0.09] bg-black/30 pl-10 text-[0.9rem] text-[#f4efe5] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] placeholder:text-mist/55 transition focus:border-accent/45 focus:bg-black/40 focus:shadow-[0_0_0_3px_rgba(233,180,76,0.12)] focus:outline-none",
              query ? "pr-10" : "pr-12",
            )}
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-mist/65 transition hover:bg-white/10 hover:text-white"
            >
              <X className="size-3.5" />
            </button>
          ) : (
            <kbd className="mono pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[0.66rem] text-mist/50 lg:block">
              /
            </kbd>
          )}
        </form>

        <Link
          href="/search"
          className="ml-auto grid size-10 place-items-center rounded-full border border-white/[0.09] bg-white/[0.035] text-mist transition hover:border-white/25 hover:text-white md:hidden"
          aria-label="Search"
        >
          <Search className="size-4" />
        </Link>

        <Link
          href="/library"
          className={cn(
            "hidden size-10 place-items-center rounded-full border border-white/[0.09] bg-white/[0.035] text-mist transition hover:border-white/25 hover:text-white md:grid",
            pathname.startsWith("/library") && "border-accent/40 bg-accent/10 text-accent-soft",
          )}
          aria-label="Library"
          aria-current={pathname.startsWith("/library") ? "page" : undefined}
        >
          <LibraryBig className="size-4" />
        </Link>

        <Link
          href="/settings"
          className={cn(
            "hidden size-10 place-items-center rounded-full border border-white/[0.09] bg-white/[0.035] text-mist transition hover:border-white/25 hover:text-white md:grid",
            pathname.startsWith("/settings") && "border-accent/40 bg-accent/10 text-accent-soft",
          )}
          aria-label="Settings"
          aria-current={pathname.startsWith("/settings") ? "page" : undefined}
        >
          <Settings2 className="size-4" />
        </Link>
      </div>
    </header>
  );
}
