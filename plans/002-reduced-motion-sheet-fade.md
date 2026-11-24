# 002: Let the picker sheet fade under reduced motion, as designed

- **Status**: DONE
- **Commit**: 7c4f596
- **Severity**: MEDIUM
- **Category**: Accessibility
- **Estimated scope**: 1 file (`src/app/globals.css`), 1 selector

## Problem

Under reduced motion, the picker sheet is supposed to fade in instead of sliding:

```css
/* src/app/globals.css:2848-2857, current */
/* Reduced motion keeps the information and drops the travel: the sheet fades instead of sliding. */
@media (prefers-reduced-motion: reduce) {
  .picker-dialog-panel {
    animation: scrim-in 160ms ease backwards;
  }
  .picker-dialog[open]::backdrop {
    animation-duration: 160ms;
  }
}
```

It never fades, because of a global rule inside `@layer base`:

```css
/* src/app/globals.css:391-401, current (inside @layer base) */
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-delay: 0ms !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-delay: 0ms !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

For `!important` declarations, a declaration inside a layer beats any unlayered one, whatever its specificity. So `animation-duration: 0.01ms` wins, and the sheet just pops in. Reduced motion should mean gentler motion, not none. A sheet that appears out of nowhere is the jarring change the fade was written to prevent. `::backdrop` is not matched by `*`, so the scrim's 160ms fade already works. Only the panel is broken.

## Target

Exclude the sheet panel from the universal reduced-motion rule, so its own reduced-motion block takes effect:

```css
/* target, inside @layer base */
@media (prefers-reduced-motion: reduce) {
  *:not(.picker-dialog-panel),
  *::before,
  *::after {
    /* unchanged declarations */
  }
}
```

With that change, the panel uses `animation: scrim-in 160ms ease backwards` under reduced motion. That is an opacity fade from 0 to 1 with no travel, which is within the 200 to 500ms sheet budget and gentler than the 420ms slide.

## Repo conventions to follow

- Keep the comment style used in this file: a short sentence above the rule that says why.
- The JS gesture in `src/components/use-sheet-gesture.ts:30-32,67-70` already skips springs under reduced motion. Leave it alone.

## Steps

1. At `globals.css:392`, change `*,` to `*:not(.picker-dialog-panel),`.
2. Add this one-line comment above the `@media` at `globals.css:391`: `/* The picker sheet keeps its own gentler fade, defined with the sheet. */`

## Boundaries

- Do NOT change any other declaration in the universal rule.
- Do NOT touch `use-sheet-gesture.ts`.
- If line 392 does not read `*,` inside that block, STOP and report.

## Verification

- **Mechanical**: `npm run typecheck && npm run lint && npm test && npm run build` all pass.
- **Feel check**: in DevTools, open Rendering and turn on Emulate `prefers-reduced-motion: reduce`. On `/add`, tap the From account row.
  - The sheet fades in over about 160ms and does not slide.
  - The scrim fades with it.
  - Closing is instant, which is expected: the JS path skips the spring.
  - With emulation off, the normal 420ms slide is unchanged.
- **Done when**: with reduced motion on, `getComputedStyle(document.querySelector('.picker-dialog-panel')).animationDuration` returns `0.16s` while the sheet is open.
