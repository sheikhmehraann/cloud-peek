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
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-[calc(0.8rem+env(safe-area-inset-bottom))] lg:hidden">
      <nav className="dock pointer-events-auto grid w-full max-w-[24rem] grid-cols-6 items-center px-1.5 py-1.5">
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
                "dock-item relative flex flex-col items-center gap-1 rounded-xl py-1.5 text-mist/70 transition hover:text-white",
                active && "text-white",
              )}
            >
              <Icon className="size-[18px]" strokeWidth={active ? 2.1 : 1.7} />
              <span className="mono text-[0.5rem] uppercase tracking-[0.08em]">{item.label}</span>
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
  );
}
