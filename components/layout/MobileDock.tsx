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
  { href: "/providers", label: "Providers", icon: Layers },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** iOS style floating frosted dock, visible on phones and tablets. */
export function MobileDock() {
  const pathname = usePathname() ?? "/";
  if (pathname.startsWith("/watch/")) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-5 pb-[calc(0.85rem+env(safe-area-inset-bottom))] lg:hidden">
      <nav className="dock pointer-events-auto flex w-full max-w-sm items-center justify-between gap-1 px-2.5 py-2">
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
                "dock-item grid size-11 place-items-center rounded-full text-white/55 transition hover:text-white",
                active ? "text-white" : "",
              )}
            >
              <Icon className="size-[19px]" strokeWidth={active ? 2.2 : 1.8} />
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
