# 004: Animate budget and category bars with clip-path, not width

- **Status**: DONE
- **Commit**: 7c4f596
- **Severity**: LOW
- **Category**: Performance
- **Estimated scope**: 4 files, small

## Problem

The budget and category bars animate `width`, which is a layout property:

```css
/* src/app/globals.css:1684-1687, current */
.budget-fill {
  height: 100%;
  border-radius: var(--radius-pill);
  transition: width var(--dur-chart) var(--ease-spring);
}

/* src/app/globals.css:1783-1787, current */
.cat-bar-fill {
  height: 100%;
  border-radius: var(--radius-pill);
  transition: width var(--dur-chart) var(--ease-spring);
}
```

The width is set inline:

- `src/components/budget-progress-bar.tsx:50-53`: `style={{ width: \`${fillPercent}%\` }}`
- `src/components/dashboard/category-breakdown.tsx:60-63`: `style={{ width: \`${widthPercent}%\`, backgroundColor: color }}`
- `src/app/reports/page.tsx:148-153`: `style={{ width: \`${slice.share * 100}%\`, backgroundColor: slice.color }}`

These transitions fire when the data changes under the same elements, for example when the month changes. That is exactly when the page is fetching and rendering, so the main thread is busy. The cost is small, because each track is a fixed 6px box with `overflow: hidden`. This is polish, not a fire.

`scaleX` is not the fix here: it would squash the pill's rounded end. `clip-path: inset(... round ...)` keeps the rounded end and does not trigger layout.

## Target

Each fill always takes the full width of its track. The visible part is clipped, and the right inset is driven by a per-element custom property, `--fill`. The property is set on the fill element itself, which has no children, so the inherited-variable trap does not apply.

```css
/* target */
.budget-fill,
.cat-bar-fill {
  width: 100%;
  height: 100%;
  clip-path: inset(0 calc(100% - var(--fill, 0%)) 0 0 round var(--radius-pill));
  transition: clip-path var(--dur-chart) var(--ease-spring);
}
```

The TSX changes as follows:

- `budget-progress-bar.tsx`: `style={{ "--fill": \`${fillPercent}%\` } as CSSProperties}`
- `category-breakdown.tsx`: `style={{ "--fill": \`${widthPercent}%\`, backgroundColor: color } as CSSProperties}`
- `reports/page.tsx`: `style={{ "--fill": \`${slice.share * 100}%\`, backgroundColor: slice.color } as CSSProperties}`

Add `import type { CSSProperties } from "react";` wherever it is missing. `bottom-nav.tsx` already uses the same `as CSSProperties` pattern for `--tab-count`.

## Repo conventions to follow

- Exemplar for a custom property in inline style: `src/components/bottom-nav.tsx` (`style={{ "--tab-count": MAIN_NAV.length } as CSSProperties}`).
- `--dur-chart` is already zeroed under reduced motion (`globals.css:363-370`). No extra handling is needed.

## Steps

1. Edit `.budget-fill` and `.cat-bar-fill` in `globals.css` to match Target. Keep their colour classes (`.budget-fill.is-ok` and the others) unchanged.
2. Update the three inline styles listed in Target.
3. Update any tests that assert `style.width` on these fills: `grep -rn "budget-fill\|cat-bar-fill\|width:" src --include=*.test.tsx`. They should assert `--fill` instead.

## Boundaries

- Do NOT touch `.daily-bar-fill`. The today dot sits above the bar in a flex column, so clipping the bar would move the dot. That needs its own design.
- Do NOT touch `.pocket-seg`. Its two flex segments split the track by width, so a clip-path would change the layout.
- Do NOT touch `.progress-fill` on the reports overall page.

## Verification

- **Mechanical**: `npm run typecheck && npm run lint && npm test && npm run build` all pass, and the money scanner still reports 6 low findings.
- **Feel check**:
  - On `/budgets` and Home, step the month back and forth. The bars grow and shrink from the left, with both ends staying round at every frame. Check this at 10% speed in the Animations panel.
  - A 0% bar shows nothing. A 100% bar fills the track exactly, with no visible gap at the right.
  - In a Performance recording of a month change, there are no Layout entries attributed to these fills.
- **Done when**: no rule in `globals.css` transitions `width` for `.budget-fill` or `.cat-bar-fill`.
