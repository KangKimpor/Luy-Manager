"use client";

import { useState, type MouseEvent } from "react";
import { usePathname } from "next/navigation";
import Image from "next/image";

import { Plus } from "@/components/app-icon";
import { AppLink as Link } from "@/components/app-link";
import { SIDEBAR_NAV, isNavActive } from "@/lib/navigation";

function isPlainLeftClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function Sidebar() {
  const pathname = usePathname();
  const [prevPathname, setPrevPathname] = useState(pathname);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    if (pendingHref !== null) setPendingHref(null);
  }

  if (pathname === "/login") return null;

  // Highlight the destination immediately while the route transition runs.
  const effectivePathname = pendingHref ?? pathname;

  function selectOptimistically(event: MouseEvent<HTMLAnchorElement>, href: string) {
    if (!isPlainLeftClick(event)) return;
    setPendingHref(isNavActive(pathname, href) ? null : href);
  }

  return (
    <aside className="app-chrome-sidebar sidebar-glass fixed inset-y-0 left-0 z-50 hidden w-60 flex-col px-4 py-6 lg:flex">
      <Link
        href="/"
        onClick={(event) => selectOptimistically(event, "/")}
        className="text-ink mb-6 flex items-center gap-2.5 rounded-xl px-2 py-1 text-lg font-bold tracking-tight"
      >
        <Image src="/icon.svg" alt="" width={30} height={30} className="shrink-0 rounded-lg" />
        <span>Luy Manager</span>
      </Link>

      <Link href="/add" prefetch={true} className="sidebar-add-btn mb-5">
        <Plus size={18} aria-hidden="true" />
        <span>Add transaction</span>
      </Link>

      <nav aria-label="Main" className="space-y-1">
        {SIDEBAR_NAV.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={isNavActive(effectivePathname, href) ? "page" : undefined}
            data-pending={pendingHref === href ? "true" : undefined}
            onClick={(event) => selectOptimistically(event, href)}
            className="side-nav-item"
          >
            <Icon size={19} className="nav-icon" aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
    </aside>
  );
}
