"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ComponentProps } from "react";
import { classifyNavigation, type NavTransitionType } from "@/lib/navigation";
import { cn } from "@/lib/utils";

function Pending() {
  const { pending } = useLinkStatus();
  return <span className="link-pending pointer-events-none absolute inset-0 rounded-[inherit] border-2 border-brand" data-pending={pending || undefined} aria-hidden="true" />;
}

const NAV_TRANSITIONS: Record<NavTransitionType, string[]> = {
  nav: ["nav"],
  "nav-push": ["nav-push"],
  "nav-pop": ["nav-pop"],
  "nav-modal": ["nav-modal"],
  "nav-dismiss": ["nav-dismiss"],
};

function hrefTarget(href: ComponentProps<typeof Link>["href"]): string {
  if (typeof href === "string") return href;
  return href.pathname ?? "";
}

/**
 * Whether a link leaves the current screen.
 *
 * The month stepper, the view tabs and the filters all link to the same path with
 * different parameters. Those change part of a screen the reader is already on,
 * so fading the whole page for them would be motion without meaning.
 */
function leavesScreen(href: ComponentProps<typeof Link>["href"], pathname: string): boolean {
  const target = hrefTarget(href);
  if (!target.startsWith("/")) return false;
  return target.split(/[?#]/)[0] !== pathname;
}

/**
 * Navigation link with intent-based full prefetch promotion.
 *
 * By default Next.js prefetches only the static/loading shell for dynamic routes
 * when a link enters the viewport, avoiding a burst of database queries on load.
 * Once the user shows intent (hover on a fine pointer, pointer-down on touch, or
 * keyboard focus), promoting `prefetch` to `true` starts fetching the full route
 * 80 to 200ms before the click completes, while respecting explicit `prefetch={false}`
 * opt-outs.
 */
export function AppLink({
  children,
  className,
  prefetch,
  transitionTypes,
  onPointerEnter,
  onPointerDown,
  onFocus,
  ...props
}: ComponentProps<typeof Link>) {
  const pathname = usePathname();
  const [warm, setWarm] = useState(false);
  const target = hrefTarget(props.href);
  const canWarm = prefetch === undefined && target.startsWith("/") && target !== pathname;
  const resolvedPrefetch = prefetch ?? (warm ? true : undefined);
  const types =
    transitionTypes ??
    (leavesScreen(props.href, pathname)
      ? NAV_TRANSITIONS[pathname ? classifyNavigation(pathname, target) : "nav"]
      : undefined);

  function promotePrefetch() {
    if (canWarm && !warm) setWarm(true);
  }

  return (
    <Link
      {...props}
      prefetch={resolvedPrefetch}
      transitionTypes={types}
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") promotePrefetch();
        onPointerEnter?.(event);
      }}
      onPointerDown={(event) => {
        promotePrefetch();
        onPointerDown?.(event);
      }}
      onFocus={(event) => {
        promotePrefetch();
        onFocus?.(event);
      }}
      className={cn("app-link relative", className)}
    >
      {children}
      <Pending />
    </Link>
  );
}
