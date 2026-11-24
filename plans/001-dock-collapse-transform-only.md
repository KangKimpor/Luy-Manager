# 001: Collapse the phone dock with transforms, not size changes

- **Status**: DONE
- **Commit**: 7c4f596
- **Severity**: MEDIUM
- **Category**: Performance
- **Estimated scope**: 1 file (`src/app/globals.css`), about 30 lines

## Problem

When the user scrolls down, the floating dock on phones collapses, and it expands again when they scroll up. `src/components/bottom-nav.tsx:25-49` toggles `is-collapsed` from a scroll listener. This happens many times a day, and always mid-scroll, which is the moment the main thread is busiest.

The collapse animates layout properties on four glass elements that use `backdrop-filter`:

```css
/* src/app/globals.css:684 (.tab-capsule), current */
transition: height 300ms var(--ease-spring);

/* src/app/globals.css:721 (.bnav-item), current */
transition: color var(--dur-fade) ease, gap 300ms var(--ease-spring);

/* src/app/globals.css:725 (.bnav-item .bnav-label), current */
transition: opacity 180ms ease, max-height 300ms var(--ease-spring);

/* src/app/globals.css:751 (.dock-add-btn), current */
transition:
  width 300ms var(--ease-spring),
  height 300ms var(--ease-spring),
  scale 350ms var(--ease-spring),
  filter 350ms var(--ease-spring),
  background-color var(--dur-fade) ease;

/* src/app/globals.css:777-793, current */
.floating-dock.is-collapsed .tab-capsule { height: 52px; }
.floating-dock.is-collapsed .dock-add-btn { width: 52px; height: 52px; }
.floating-dock.is-collapsed .bnav-item { gap: 0; }
.floating-dock.is-collapsed .bnav-item .bnav-label { opacity: 0; max-height: 0; }
```

Each of those 300ms produces about 18 frames that each need layout, paint, and a fresh backdrop blur. `height`, `width`, `gap` and `max-height` always run on the main thread, so they compete with the scroll. On a mid-range phone this is where a dock stutters.

## Target

The collapsed dock should look the same as it does today (52px tall), but get there using only `scale`, `translate` and `opacity`:

- **Capsule**: keeps its 64px layout height and scales uniformly to 52/64 = `0.8125` from its bottom-left corner. Uniform scale keeps the pill a true pill. It also makes the capsule a little narrower, which reads like the iOS tab bar minimising.
- **Add button**: keeps 64px and scales to `0.8125` from its bottom-right corner. The two pieces separate a little toward the middle.
- **Labels**: fade out and do not change size.
- **Icons**: slide down 7px so they sit centred once the labels are gone.

```css
/* target */
.tab-capsule {
  transform-origin: left bottom;
  transition: scale 300ms var(--ease-spring);
}

.dock-add-btn {
  transform-origin: right bottom;
  transition:
    scale 300ms var(--ease-spring),
    filter 350ms var(--ease-spring),
    background-color var(--dur-fade) ease;
}

.bnav-item {
  transition: color var(--dur-fade) ease;
}

.bnav-item > svg {
  transition: translate 300ms var(--ease-spring);
}

.bnav-item .bnav-label {
  transition: opacity 180ms ease;
}

.floating-dock.is-collapsed .tab-capsule {
  scale: 0.8125;
}

.floating-dock.is-collapsed .dock-add-btn {
  scale: 0.8125;
}

.floating-dock.is-collapsed .bnav-item > svg {
  translate: 0 7px;
}

.floating-dock.is-collapsed .bnav-item .bnav-label {
  opacity: 0;
}

/* The scaled tabs keep a 44px touch target: 54px * 0.8125 is about 44px. */
.floating-dock.is-collapsed .bnav-item::after {
  content: "";
  position: absolute;
  inset: -5px 0;
}
```

Watch out for one conflict. `.dock-add-btn` already uses `scale` for press feedback, at `scale: 0.96` on `:active` (see the rule near `.dock-add-btn:active`). The collapsed state has to combine with it, so add this rule:

```css
.floating-dock.is-collapsed .dock-add-btn:active:not(:disabled) {
  scale: 0.78; /* 0.8125 * 0.96 */
}
```

## Repo conventions to follow

- Curves come from the existing token `--ease-spring: cubic-bezier(0.32, 0.72, 0, 1)` (`globals.css:210`). Do not add a new one.
- Use the individual `scale` and `translate` properties, not `transform`. This file does it that way throughout (for example `.icon-btn`, `globals.css:613-614`).
- Never use hex colours or em dashes.

## Steps

1. In `.tab-capsule` (`globals.css:668-685`), replace `transition: height 300ms var(--ease-spring);` with `transform-origin: left bottom;` and `transition: scale 300ms var(--ease-spring);`.
2. In `.bnav-item` (`globals.css:705-722`), change the transition to `transition: color var(--dur-fade) ease;`.
3. In `.bnav-item .bnav-label` (`globals.css:724-728`), change the transition to `transition: opacity 180ms ease;`. Keep `max-height: 14px; overflow: hidden;`.
4. Add `.bnav-item > svg { transition: translate 300ms var(--ease-spring); }` right after the label rule. First check that `bottom-nav.tsx` renders the icon as a direct `<svg>` child of the link. If it does not, STOP and report.
5. In `.dock-add-btn` (`globals.css:735-757`), add `transform-origin: right bottom;` and remove the `width` and `height` lines from `transition`.
6. Replace the four `.floating-dock.is-collapsed` rules (`globals.css:777-793`) with the collapsed rules from Target, including the `::after` touch target and the combined `:active` scale.

## Boundaries

- Do NOT touch `bottom-nav.tsx`. The scroll logic is fine: it is throttled with rAF and only sets state when the collapsed state flips.
- Do NOT change the expanded dock's look.
- Do NOT add `will-change`. Add it only if the feel check shows a 1px shift at the start or end.
- If any quoted line no longer matches, STOP and report.

## Verification

- **Mechanical**: `npm run typecheck && npm run lint && npm test && npm run build` all pass. `grep -n "height 300ms\|width 300ms\|gap 300ms\|max-height 300ms" src/app/globals.css` returns nothing.
- **Feel check** at 390px wide in the dev preview, then on a real phone:
  - Scroll the Home page down and up. The dock shrinks and grows without stutter, and the pill ends stay perfectly round.
  - In the DevTools Animations panel at 10%, the icons slide down while the labels fade. Nothing jumps at the end.
  - In the Performance panel, record a scroll. There should be no Layout entries caused by the dock during the collapse.
  - While the dock is collapsed, tapping each tab still lands reliably.
  - With `prefers-reduced-motion` turned on, the dock snaps to the collapsed state, because the global rule zeroes the duration.
- **Done when**: the collapse animates only `scale`, `translate` and `opacity`, and the collapsed dock looks the same as before or better.
