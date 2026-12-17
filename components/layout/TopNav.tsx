"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Heart, Search, Settings2, X } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/browse", label: "Browse" },
  { href: "/search", label: "Search" },
  { href: "/library", label: "Library" },
  { href: "/providers", label: "Providers" },
] as const;

export function TopNav() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (pathname === "/search") {
      const fromUrl = new URLSearchParams(window.location.search).get("q") ?? "";
      setQuery(fromUrl);
    }
  }, [pathname]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = query.trim();
    if (!value) {
      router.push("/search");
      return;
    }
    router.push(`/search?q=${encodeURIComponent(value)}`);
  }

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
    <header className="sticky top-0 z-50 border-b border-line-soft bg-bg/90 backdrop-blur-xl">
      <div className="mx-auto flex h-[var(--bar-height)] max-w-[1600px] items-center gap-3 px-[var(--page-gutter)] sm:gap-5">
        <Logo />

        <nav className="hidden h-full items-center gap-1 lg:flex" aria-label="Primary">
          {NAV.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-full items-center px-3 text-[0.9rem] font-medium transition-colors",
                  active ? "text-text" : "text-muted hover:text-text",
                )}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute inset-x-3 bottom-0 h-[2px] bg-accent transition-opacity",
                    active ? "opacity-100" : "opacity-0",
                  )}
                />
              </Link>
            );
          })}
        </nav>

        <form
          onSubmit={submitSearch}
          className="relative ml-auto hidden w-full max-w-[340px] md:block"
          role="search"
          aria-label="Search the catalogue"
        >
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            name="q"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search titles"
            aria-label="Search"
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            className={cn("search-input h-9 pl-9 text-sm", query ? "pr-9" : "pr-3")}
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-faint transition hover:bg-white/10 hover:text-text"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </form>

        <Link
          href="/search"
          className="ml-auto grid size-9 place-items-center rounded-lg border border-line text-muted transition hover:border-line-strong hover:text-text md:hidden"
          aria-label="Search"
        >
          <Search className="size-4" />
        </Link>

        <div className="hidden items-center gap-1.5 md:flex">
          <Link
            href="/library"
            className={cn(
              "grid size-9 place-items-center rounded-lg border border-transparent text-muted transition hover:bg-white/5 hover:text-text",
              pathname.startsWith("/library") && "border-line bg-surface text-accent",
            )}
            aria-label="Library"
            aria-current={pathname.startsWith("/library") ? "page" : undefined}
          >
            <Heart className="size-4" />
          </Link>
          <Link
            href="/settings"
            className={cn(
              "grid size-9 place-items-center rounded-lg border border-transparent text-muted transition hover:bg-white/5 hover:text-text",
              pathname.startsWith("/settings") && "border-line bg-surface text-accent",
            )}
            aria-label="Settings"
            aria-current={pathname.startsWith("/settings") ? "page" : undefined}
          >
            <Settings2 className="size-4" />
          </Link>
        </div>
      </div>
    </header>
  );
}
