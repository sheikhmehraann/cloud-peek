"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Heart, Home, Layers, Search, Settings } from "lucide-react";

const ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/browse", label: "Browse", icon: Compass },
  { href: "/search", label: "Search", icon: Search },
  { href: "/library", label: "Library", icon: Heart },
  { href: "/providers", label: "Providers", icon: Layers },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Bottom tab bar for phones and small tablets; the header covers desktop. */
export function MobileDock() {
  const pathname = usePathname() ?? "/";
  if (pathname.startsWith("/watch/")) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:hidden">
      <nav
        aria-label="Primary mobile"
        className="dock pointer-events-auto mx-auto grid w-full max-w-[26rem] grid-cols-6 px-1 py-1"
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
              className="dock-item flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5"
            >
              <Icon className="size-[18px]" strokeWidth={active ? 2.2 : 1.8} />
              <span className="text-[0.66rem] font-medium leading-none">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
