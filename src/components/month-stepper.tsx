"use client";

import { useState, type MouseEvent } from "react";

import { ChevronLeft, ChevronRight } from "@/components/app-icon-shell";
import { AppLink as Link } from "@/components/app-link";
import { monthFromParam } from "@/lib/period";
import { cn } from "@/lib/utils";

/**
 * Period navigation for the dashboard, activity and insights screens.
 *
 * Links rather than buttons, because the month is a URL parameter: a particular
 * month is then shareable, survives a refresh, and the arithmetic stays on the
 * server. Clicking steps the label optimistically on frame 1 so moving between
 * months feels immediate while the new period's figures stream in.
 */

function optimisticLabelFor(href: string, fallback: string): string {
  const queryIndex = href.indexOf("?");
  if (queryIndex < 0) return fallback;
  const params = new URLSearchParams(href.slice(queryIndex + 1));
  if (params.has("day")) return fallback;
  const month = params.get("month");
  if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fallback;
  return monthFromParam(month).label;
}

function isPlainLeftClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function MonthStepper({
  label,
  hint,
  prevHref,
  nextHref,
  compact = false,
}: {
  label: string;
  hint?: string;
  prevHref: string;
  nextHref: string;
  /** Sits inside a section heading instead of standing as its own card. */
  compact?: boolean;
}) {
  const [prevKey, setPrevKey] = useState(`${label}|${prevHref}|${nextHref}`);
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);
  const currentKey = `${label}|${prevHref}|${nextHref}`;

  if (prevKey !== currentKey) {
    setPrevKey(currentKey);
    if (pendingLabel !== null) setPendingLabel(null);
  }

  const shownLabel = pendingLabel ?? label;
  const isPending = pendingLabel !== null;

  function stepTo(event: MouseEvent<HTMLAnchorElement>, href: string) {
    if (!isPlainLeftClick(event)) return;
    setPendingLabel(optimisticLabelFor(href, label));
  }

  if (compact) {
    return (
      <div className="month-head-left" aria-busy={isPending || undefined}>
        <Link
          href={prevHref}
          aria-label={`Previous period, ${label}`}
          rel="prev"
          onClick={(event) => stepTo(event, prevHref)}
          className="stepper-btn"
        >
          <ChevronLeft size={18} aria-hidden="true" />
        </Link>
        <h2 key={shownLabel} className={cn("selection-label sec-title transition-opacity", isPending && "opacity-65")}>
          {shownLabel}
        </h2>
        <Link
          href={nextHref}
          aria-label={`Next period, ${label}`}
          rel="next"
          onClick={(event) => stepTo(event, nextHref)}
          className="stepper-btn"
        >
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      </div>
    );
  }

  return (
    <div
      className="rounded-card border-card-edge bg-surface shadow-card flex items-center justify-between border-[0.5px] p-1"
      aria-busy={isPending || undefined}
    >
      <Link
        href={prevHref}
        aria-label={`Previous period, ${label}`}
        rel="prev"
        onClick={(event) => stepTo(event, prevHref)}
        className="text-brand hover:bg-fill flex size-11 items-center justify-center rounded-full transition-colors"
      >
        <ChevronLeft size={20} aria-hidden="true" />
      </Link>

      <div key={shownLabel} className={cn("selection-label flex min-w-0 flex-col items-center px-2 transition-opacity", isPending && "opacity-65")}>
        <span className="text-numeric-md text-ink truncate">{shownLabel}</span>
        {hint ? <span className="text-ink-muted text-xs">{hint}</span> : null}
      </div>

      <Link
        href={nextHref}
        aria-label={`Next period, ${label}`}
        rel="next"
        onClick={(event) => stepTo(event, nextHref)}
        className="text-brand hover:bg-fill flex size-11 items-center justify-center rounded-full transition-colors"
      >
        <ChevronRight size={20} aria-hidden="true" />
      </Link>
    </div>
  );
}
