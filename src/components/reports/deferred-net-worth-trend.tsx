import type { CurrencyCode } from "@/lib/money";
import { NetWorthTrend } from "./net-worth-trend";

/**
 * Keeps the net worth chart slot at a fixed h-52 height to prevent CLS.
 *
 * The trend is now a lightweight pure-SVG chart with zero Recharts dependency,
 * so it renders directly in SSR HTML on frame 1 with no skeleton flash or
 * lazy chunk waterfall.
 */
export function DeferredNetWorthTrend({
  points,
  currency,
}: {
  points: ReadonlyArray<{ label: string; minor: number }>;
  currency: CurrencyCode;
}) {
  return (
    <div className="h-52 min-w-0">
      <NetWorthTrend points={points} currency={currency} />
    </div>
  );
}
