# 003: Keep the moving sheet's backdrop blur inside budget

- **Status**: DONE
- **Commit**: 7c4f596
- **Severity**: MEDIUM if a recording confirms dropped frames, otherwise LOW
- **Category**: Performance
- **Estimated scope**: 1 file (`src/app/globals.css`), 2 values

## Problem

The picker sheet stacks two backdrop blurs:

```css
/* src/app/globals.css:2755-2759, current */
.picker-dialog::backdrop {
  background: var(--scrim);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}

/* src/app/globals.css:2769-2772, current */
.picker-dialog-panel {
  background: var(--material-sheet);
  backdrop-filter: saturate(180%) blur(28px);
  -webkit-backdrop-filter: saturate(180%) blur(28px);
  ...
}
```

The panel moves every frame: during the 420ms `sheet-in`, during a finger drag (`use-sheet-gesture.ts:162`), and during the spring settle or leave. While it moves, the browser has to re-sample and re-blur the page behind it at 28px on every frame, on top of the 6px blur of the full-screen backdrop. Blur cost grows with radius and is worst in Safari, which is the likely browser for this app on iPhone. The animation-performance guidance is to keep a moving blur under 20px.

This has not been confirmed. The sheet may hold 120Hz on a recent iPhone. Record it before changing anything.

## Target

Apply this only if the recording shows dropped frames while dragging the sheet:

```css
/* target */
.picker-dialog::backdrop {
  background: var(--scrim);
  /* No blur: the scrim alone separates the sheet, and a full-screen blur under a moving panel costs every frame. */
}

.picker-dialog-panel {
  backdrop-filter: saturate(180%) blur(20px);
  -webkit-backdrop-filter: saturate(180%) blur(20px);
}
```

Before removing the backdrop blur, check `--scrim` in light and dark mode (`globals.css:205` and its dark-mode counterpart). If the sheet's edge looks muddy without the blur, raise the scrim opacity a little in the token, for example from 0.32 to 0.38. Do not hardcode a colour.

## Repo conventions to follow

- Colours come only from tokens in `globals.css`. Never use a hex literal.
- `prefers-reduced-transparency` and `prefers-contrast` already have blocks for this sheet (around `globals.css:2840-2846`). Leave them as they are.

## Steps

1. Record a baseline. On an iPhone, using Safari Web Inspector remote debugging, open `/add`, open the From sheet, and drag it up and down for 3 seconds. Save the Timelines recording and note the frame rate and any long frames.
2. If the frames are consistently on time at 120Hz (8ms), mark this plan **NOT NEEDED** with the recording result, and stop.
3. Otherwise, change the panel blur from `blur(28px)` to `blur(20px)` in both declarations, and remove both `backdrop-filter` lines from `.picker-dialog::backdrop`.
4. Record again in the same way and compare.

## Boundaries

- Do NOT change the sheet motion, its timing, or `use-sheet-gesture.ts`.
- Do NOT add `will-change` unless a recording shows a 1px shift at the start or end of the drag.

## Verification

- **Mechanical**: `npm run build` passes.
- **Feel check**: on a real phone, drag the sheet slowly and then flick it. It tracks the finger with no hitching. The panel still reads as frosted glass over the page in both light and dark mode.
- **Done when**: the after recording shows fewer dropped frames than the baseline, or the plan is marked NOT NEEDED with evidence.
