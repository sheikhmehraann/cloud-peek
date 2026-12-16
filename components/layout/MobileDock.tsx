"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Home, Layers, LibraryBig, Search, Settings } from "lucide-react";
import { cn } from "@/lib/cn";

const ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/browse", label: "Browse", icon: Compass },
  { href: "/search", label: "Search", icon: Search },
  { href: "/library", label: "Library", icon: LibraryBig },
  { href: "/providers", label: "Sources", icon: Layers },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Floating dock for phones and tablets; the top bar handles desktop. */
export function MobileDock() {
  const pathname = usePathname() ?? "/";
  if (pathname.startsWith("/watch/")) return null;

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-32 bg-[linear-gradient(180deg,transparent_0%,rgba(7,6,5,0.5)_42%,rgba(7,6,5,0.9)_100%)] lg:hidden"
      />
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-4 lg:hidden">
        <nav
          aria-label="Primary mobile"
          className="dock pointer-events-auto grid w-full max-w-[25rem] grid-cols-6 items-center px-1.5 py-1.5"
        >
        {ITEMS.map((item) => {
          const active = isActive(pathname, item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              data-active={active}
              className={cn(
                "dock-item relative flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-mist/75 hover:text-white",
                active && "text-white",
              )}
            >
              <Icon className="size-[18px]" strokeWidth={active ? 2.1 : 1.7} />
              <span className="mono text-[0.68rem] uppercase tracking-[0.08em]">{item.label}</span>
              <span
                className={cn(
                  "absolute -bottom-0.5 size-1 rounded-full bg-accent transition-opacity",
                  active ? "opacity-100" : "opacity-0",
                )}
              />
            </Link>
          );
        })}
        </nav>
      </div>
    </>
  );
}
