import type { ComponentProps } from "react";
import { CategoryDonut } from "./category-donut";

/**
 * Keeps the report donut slot at a fixed h-72 height to prevent CLS.
 *
 * The donut is now a lightweight pure-SVG chart with zero Recharts dependency,
 * so it renders directly in SSR HTML on frame 1 with no skeleton flash or
 * lazy chunk waterfall.
 */
export function DeferredCategoryDonut(props: ComponentProps<typeof CategoryDonut>) {
  return (
    <div className="h-72 min-w-0">
      <CategoryDonut {...props} />
    </div>
  );
}
