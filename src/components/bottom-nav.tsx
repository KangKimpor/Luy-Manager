"use client";

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { usePathname } from "next/navigation";

import { Plus } from "@/components/app-icon-shell";
import { AppLink as Link } from "@/components/app-link";
import { MAIN_NAV, isFormRoute, isNavActive } from "@/lib/navigation";
import { cn } from "@/lib/utils";

function isPlainLeftClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function BottomNav() {
  const pathname = usePathname();
  const [prevPathname, setPrevPathname] = useState(pathname);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const lastYRef = useRef(0);

  // Clear optimistic tab highlight and restore expanded dock on route arrival.
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    if (pendingHref !== null) setPendingHref(null);
    if (collapsed) setCollapsed(false);
  }

  useEffect(() => {
    if (pathname === "/login" || isFormRoute(pathname)) return;
    if (typeof window === "undefined") return;

    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduceMotion) return;

    lastYRef.current = window.scrollY;

    let rafId = 0;
    function onScroll() {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const y = window.scrollY;
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

        if (y < 40 || (maxScroll > 0 && y >= maxScroll - 24)) {
          setCollapsed(false);
        } else {
          const delta = y - lastYRef.current;
          if (delta > 6) setCollapsed(true);
          else if (delta < -6) setCollapsed(false);
        }
        lastYRef.current = y;
      });
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [pathname]);

  if (pathname === "/login" || isFormRoute(pathname)) return null;

  // Slide the active capsule on frame 1 while the server route streams in.
  const effectivePathname = pendingHref ?? pathname;
  const activeIndex = MAIN_NAV.findIndex((item) => isNavActive(effectivePathname, item.href));

  return (
    <nav
      aria-label="Main"
      className={cn("floating-dock app-chrome-nav lg:hidden", collapsed && "is-collapsed")}
    >
      <div className="tab-capsule" style={{ "--tab-count": MAIN_NAV.length } as CSSProperties}>
        <span
          className="tab-indicator"
          aria-hidden="true"
          style={{
            opacity: activeIndex >= 0 ? 1 : 0,
            transform: `translate3d(${Math.max(0, activeIndex) * 100}%, 0, 0)`,
          }}
        />
        {MAIN_NAV.map((item) => {
          const active = isNavActive(effectivePathname, item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              data-pending={pendingHref === item.href ? "true" : undefined}
              onClick={(event) => {
                if (!isPlainLeftClick(event)) return;
                setPendingHref(isNavActive(pathname, item.href) ? null : item.href);
              }}
              className="bnav-item"
            >
              <Icon size={20} aria-hidden="true" />
              <span className="bnav-label">{item.label}</span>
            </Link>
          );
        })}
      </div>

      <Link
        href="/add"
        prefetch={true}
        aria-label="Add transaction"
        aria-current={pathname === "/add" ? "page" : undefined}
        className="dock-add-btn"
      >
        <Plus size={22} aria-hidden="true" />
      </Link>
    </nav>
  );
}
