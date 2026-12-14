"use client";

import { memo, useId, useMemo, useRef, useState } from "react";

import { type CurrencyCode, formatMoney, money } from "@/lib/money";

const PLOT_WIDTH = 600;
const PLOT_HEIGHT = 160;
const PAD_X = 8;
const PAD_TOP = 14;
const PAD_BOTTOM = 10;

interface PlotPoint {
  x: number;
  y: number;
  xPercent: number;
  yPercent: number;
  shortLabel: string;
  fullLabel: string;
  raw: number;
}

/**
 * Fritsch-Carlson monotone cubic Hermite spline (matches d3.curveMonotoneX),
 * ensuring the curve stays smooth without overshooting local extrema.
 */
function buildMonotoneLine(coords: readonly PlotPoint[]): string {
  const n = coords.length;
  if (n === 0) return "";
  if (n === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;

  const dx: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const step = coords[i + 1].x - coords[i].x;
    dx.push(step);
    slopes.push(step === 0 ? 0 : (coords[i + 1].y - coords[i].y) / step);
  }

  const tangents = new Array<number>(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    const prev = slopes[i - 1];
    const next = slopes[i];
    if (prev * next <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / prev + w2 / next);
    }
  }

  const parts = [`M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`];
  for (let i = 0; i < n - 1; i += 1) {
    const h = dx[i] / 3;
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cp1x = p0.x + h;
    const cp1y = p0.y + tangents[i] * h;
    const cp2x = p1.x - h;
    const cp2y = p1.y - tangents[i + 1] * h;
    parts.push(
      `C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`,
    );
  }
  return parts.join(" ");
}

function buildGeometry(
  points: ReadonlyArray<{ label: string; minor: number }>,
): { coords: PlotPoint[]; linePath: string; areaPath: string } {
  const values = points.map((p) => p.minor);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low;
  const usableWidth = PLOT_WIDTH - PAD_X * 2;
  const usableHeight = PLOT_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const coords: PlotPoint[] = points.map((point, index) => {
    const raw = point.minor;
    const xRatio = points.length === 1 ? 0.5 : index / (points.length - 1);
    const x = PAD_X + xRatio * usableWidth;
    const yRatio = span === 0 ? 0.5 : (raw - low) / span;
    const y = PAD_TOP + (1 - yRatio) * usableHeight;
    return {
      x,
      y,
      xPercent: (x / PLOT_WIDTH) * 100,
      yPercent: (y / PLOT_HEIGHT) * 100,
      // Just the month, so twelve labels fit cleanly on a phone.
      shortLabel: point.label.split(" ")[0].slice(0, 3),
      fullLabel: point.label,
      raw,
    };
  });

  const linePath = buildMonotoneLine(coords);
  const first = coords[0];
  const last = coords[coords.length - 1];
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${last.x.toFixed(1)} ${PLOT_HEIGHT} L ${first.x.toFixed(1)} ${PLOT_HEIGHT} Z`
      : "";

  return { coords, linePath, areaPath };
}

/**
 * Net worth over the last twelve months.
 *
 * The chart receives integer minor units and formats them through the money layer
 * at the tooltip only. Keeping minor units intact avoids float-conversion rounding
 * drift and removes the Recharts runtime from the client bundle.
 */
export const NetWorthTrend = memo(function NetWorthTrend({
  points,
  currency,
}: {
  points: ReadonlyArray<{ label: string; minor: number }>;
  currency: CurrencyCode;
}) {
  const gradientId = useId();
  const plotRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const geometry = useMemo(() => (points.length > 0 ? buildGeometry(points) : null), [points]);

  if (!geometry || points.length === 0) {
    return <p className="text-ink-faint py-6 text-center text-sm">Not enough history yet.</p>;
  }

  const { coords, linePath, areaPath } = geometry;
  const active = activeIndex !== null ? coords[activeIndex] ?? null : null;

  const updateFromClientX = (clientX: number) => {
    const rect = plotRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const idx = Math.round(ratio * (coords.length - 1));
    setActiveIndex(idx);
  };

  return (
    <div
      className="flex h-52 w-full flex-col select-none"
      role="img"
      aria-label={`Estimated net worth over twelve months in ${currency}`}
    >
      <div
        ref={plotRef}
        className="relative min-h-0 flex-1 touch-pan-y"
        onPointerMove={(event) => updateFromClientX(event.clientX)}
        onPointerDown={(event) => updateFromClientX(event.clientX)}
        onPointerLeave={() => setActiveIndex(null)}
      >
        <svg
          viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`}
          preserveAspectRatio="none"
          className="block h-full w-full overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-brand)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--color-brand)" stopOpacity={0} />
            </linearGradient>
          </defs>

          {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}
          <path
            d={linePath}
            fill="none"
            stroke="var(--color-brand)"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {active ? (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 w-px bg-hairline"
              style={{ left: `${active.xPercent}%` }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand ring-[3px] ring-surface"
              style={{ left: `${active.xPercent}%`, top: `${active.yPercent}%` }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 whitespace-nowrap px-3 py-2 text-xs"
              style={{
                left: `${Math.min(82, Math.max(18, active.xPercent))}%`,
                backgroundColor: "var(--glass)",
                backdropFilter: "var(--glass-blur)",
                WebkitBackdropFilter: "var(--glass-blur)",
                color: "var(--color-ink)",
                border: "0.5px solid var(--glass-border)",
                borderRadius: "14px",
                boxShadow: "var(--shadow-float)",
              }}
            >
              <div className="font-semibold">{active.fullLabel}</div>
              <div className="font-num tabular text-ink-muted mt-0.5">
                Net worth: {formatMoney(money(active.raw, currency))}
              </div>
            </div>
          </>
        ) : null}
      </div>

      <div
        aria-hidden="true"
        className="font-num text-ink-faint flex justify-between px-1 pt-1.5 text-[10px] leading-none"
      >
        {coords.map((point) => (
          <span key={point.fullLabel}>{point.shortLabel}</span>
        ))}
      </div>
    </div>
  );
});
