"use client";

import { memo, useMemo, useState } from "react";
import { MoneyAmount } from "@/components/money-amount";
import { formatMoney, type Money } from "@/lib/money";

export interface CategorySlice {
  name: string;
  share: number;
  color: string;
  total: Money;
  transactionCount: number;
}

const VIEWBOX_SIZE = 288;
const CENTER = VIEWBOX_SIZE / 2;
const OUTER_RADIUS = 135;
const INNER_RADIUS = 85;
const LABEL_RADIUS = (OUTER_RADIUS + INNER_RADIUS) / 2;
const CORNER_RADIUS = 12;
const PAD_RAD = (3 * Math.PI) / 180;
const FULL_CIRCLE = Math.PI * 2;
const START_ANGLE = Math.PI / 2;
const MIN_LABEL_SHARE = 6 / 100;

function polar(radius: number, angle: number): [number, number] {
  return [
    CENTER + radius * Math.cos(angle),
    CENTER - radius * Math.sin(angle),
  ];
}

function fmt(n: number): string {
  return n.toFixed(2);
}

/**
 * Builds an annular sector path with rounded corners matching Recharts Pie
 * geometry (59% inner, 94% outer, 12px corner radius, 3deg padding).
 */
function buildDonutArc(startAngle: number, endAngle: number, pad: number): string {
  const rawSpan = startAngle - endAngle;
  if (rawSpan >= FULL_CIRCLE - 0.005) {
    // Full 360-degree ring with an even-odd cutout avoids a seam on single-slice data.
    const rOut = OUTER_RADIUS;
    const rIn = INNER_RADIUS;
    return [
      `M ${fmt(CENTER)} ${fmt(CENTER - rOut)}`,
      `A ${rOut} ${rOut} 0 1 1 ${fmt(CENTER)} ${fmt(CENTER + rOut)}`,
      `A ${rOut} ${rOut} 0 1 1 ${fmt(CENTER)} ${fmt(CENTER - rOut)} Z`,
      `M ${fmt(CENTER)} ${fmt(CENTER - rIn)}`,
      `A ${rIn} ${rIn} 0 1 0 ${fmt(CENTER)} ${fmt(CENTER + rIn)}`,
      `A ${rIn} ${rIn} 0 1 0 ${fmt(CENTER)} ${fmt(CENTER - rIn)} Z`,
    ].join(" ");
  }

  const effectivePad = Math.min(pad, rawSpan * 0.4);
  const a0 = startAngle - effectivePad / 2;
  const a1 = endAngle + effectivePad / 2;
  const span = Math.max(0.001, a0 - a1);

  const maxCorner = Math.min(
    CORNER_RADIUS,
    (OUTER_RADIUS - INNER_RADIUS) / 2,
    (INNER_RADIUS * span) / 2.2,
  );

  if (maxCorner < 0.75) {
    const [ox0, oy0] = polar(OUTER_RADIUS, a0);
    const [ox1, oy1] = polar(OUTER_RADIUS, a1);
    const [ix1, iy1] = polar(INNER_RADIUS, a1);
    const [ix0, iy0] = polar(INNER_RADIUS, a0);
    const large = span > Math.PI ? 1 : 0;
    return [
      `M ${fmt(ox0)} ${fmt(oy0)}`,
      `A ${OUTER_RADIUS} ${OUTER_RADIUS} 0 ${large} 1 ${fmt(ox1)} ${fmt(oy1)}`,
      `L ${fmt(ix1)} ${fmt(iy1)}`,
      `A ${INNER_RADIUS} ${INNER_RADIUS} 0 ${large} 0 ${fmt(ix0)} ${fmt(iy0)} Z`,
    ].join(" ");
  }

  const dOuter = Math.min(maxCorner / Math.max(OUTER_RADIUS - maxCorner, 1), span / 2);
  const dInner = Math.min(maxCorner / Math.max(INNER_RADIUS + maxCorner, 1), span / 2);
  const outerLarge = a0 - dOuter - (a1 + dOuter) > Math.PI ? 1 : 0;
  const innerLarge = a0 - dInner - (a1 + dInner) > Math.PI ? 1 : 0;

  const [p0x, p0y] = polar(OUTER_RADIUS - maxCorner, a0);
  const [p1x, p1y] = polar(OUTER_RADIUS, a0 - dOuter);
  const [p2x, p2y] = polar(OUTER_RADIUS, a1 + dOuter);
  const [p3x, p3y] = polar(OUTER_RADIUS - maxCorner, a1);
  const [p4x, p4y] = polar(INNER_RADIUS + maxCorner, a1);
  const [p5x, p5y] = polar(INNER_RADIUS, a1 + dInner);
  const [p6x, p6y] = polar(INNER_RADIUS, a0 - dInner);
  const [p7x, p7y] = polar(INNER_RADIUS + maxCorner, a0);

  return [
    `M ${fmt(p0x)} ${fmt(p0y)}`,
    `A ${fmt(maxCorner)} ${fmt(maxCorner)} 0 0 1 ${fmt(p1x)} ${fmt(p1y)}`,
    `A ${OUTER_RADIUS} ${OUTER_RADIUS} 0 ${outerLarge} 1 ${fmt(p2x)} ${fmt(p2y)}`,
    `A ${fmt(maxCorner)} ${fmt(maxCorner)} 0 0 1 ${fmt(p3x)} ${fmt(p3y)}`,
    `L ${fmt(p4x)} ${fmt(p4y)}`,
    `A ${fmt(maxCorner)} ${fmt(maxCorner)} 0 0 1 ${fmt(p5x)} ${fmt(p5y)}`,
    `A ${INNER_RADIUS} ${INNER_RADIUS} 0 ${innerLarge} 0 ${fmt(p6x)} ${fmt(p6y)}`,
    `A ${fmt(maxCorner)} ${fmt(maxCorner)} 0 0 1 ${fmt(p7x)} ${fmt(p7y)} Z`,
  ].join(" ");
}

interface ComputedArc {
  slice: CategorySlice;
  path: string;
  labelX: number;
  labelY: number;
  showLabel: boolean;
  percentText: string;
}

function computeArcs(slices: readonly CategorySlice[]): ComputedArc[] {
  const shareSum = slices.reduce((acc, s) => acc + Math.max(0, s.share), 0);
  if (shareSum <= 0) return [];
  const pad = slices.length > 1 ? PAD_RAD : 0;
  let cursor = START_ANGLE;

  return slices.map((slice) => {
    const normalized = Math.max(0, slice.share) / shareSum;
    const sweep = normalized * FULL_CIRCLE;
    const start = cursor;
    const end = cursor - sweep;
    cursor = end;

    const midAngle = slices.length === 1 ? START_ANGLE : (start + end) / 2;
    const [labelX, labelY] = polar(LABEL_RADIUS, midAngle);

    return {
      slice,
      path: buildDonutArc(start, end, pad),
      labelX,
      labelY,
      showLabel: normalized >= MIN_LABEL_SHARE,
      percentText: `${(normalized * 100).toFixed(0)}%`,
    };
  });
}

export const CategoryDonut = memo(function CategoryDonut({
  slices,
  total,
  label,
}: {
  slices: readonly CategorySlice[];
  total: Money;
  label: string;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const arcs = useMemo(() => computeArcs(slices), [slices]);
  const activeSlice = activeIndex !== null ? slices[activeIndex] ?? null : null;

  const ariaLabel = `${label}: ${formatMoney(total)}. ${slices
    .map(
      (slice) =>
        `${slice.name}: ${formatMoney(slice.total)}, ${(slice.share * 100).toFixed(1)}%, ${slice.transactionCount} transactions`,
    )
    .join(". ")}`;

  return (
    <div
      className="relative h-72 w-full select-none"
      role="img"
      aria-label={ariaLabel}
      onPointerLeave={() => setActiveIndex(null)}
    >
      <svg
        viewBox={`0 0 ${VIEWBOX_SIZE} ${VIEWBOX_SIZE}`}
        className="mx-auto block h-full w-auto max-w-full overflow-visible"
        aria-hidden="true"
      >
        {arcs.map((arc, index) => {
          const dimmed = activeIndex !== null && activeIndex !== index;
          return (
            <g key={arc.slice.name}>
              <path
                d={arc.path}
                fill={arc.slice.color}
                fillRule="evenodd"
                className="cursor-pointer transition-opacity duration-150 outline-none"
                style={{ opacity: dimmed ? 0.45 : 1 }}
                onPointerEnter={() => setActiveIndex(index)}
                onClick={() => setActiveIndex((current) => (current === index ? null : index))}
              />
              {arc.showLabel ? (
                <text
                  x={arc.labelX}
                  y={arc.labelY}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="var(--color-on-action)"
                  className="tabular pointer-events-none text-xs font-bold"
                >
                  {arc.percentText}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1"
      >
        <span className="text-xs text-ink-muted">{label}</span>
        <MoneyAmount
          amount={total}
          className="max-w-[50%] break-all text-center text-numeric-md font-bold text-ink"
        />
      </div>

      {activeSlice ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1 left-1/2 z-10 max-w-[92%] -translate-x-1/2 whitespace-nowrap px-3 py-2 text-xs"
          style={{
            backgroundColor: "var(--glass)",
            backdropFilter: "var(--glass-blur)",
            WebkitBackdropFilter: "var(--glass-blur)",
            color: "var(--color-ink)",
            border: "0.5px solid var(--glass-border)",
            borderRadius: "14px",
            boxShadow: "var(--shadow-float)",
          }}
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <span
              className="inline-block size-2 shrink-0 rounded-full"
              style={{ backgroundColor: activeSlice.color }}
            />
            <span>{activeSlice.name}</span>
          </div>
          <div className="font-num tabular text-ink-muted mt-0.5">
            {formatMoney(activeSlice.total)} ({(activeSlice.share * 100).toFixed(1)}%) ·{" "}
            {activeSlice.transactionCount}{" "}
            {activeSlice.transactionCount === 1 ? "transaction" : "transactions"}
          </div>
        </div>
      ) : null}
    </div>
  );
});
