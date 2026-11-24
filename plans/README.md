# Animation plans

Written by the `improve-animations` audit at commit 7c4f596. Each plan is self-contained, so any agent can carry it out.

| # | Plan | Severity | Status |
| --- | --- | --- | --- |
| 001 | [Collapse the phone dock with transforms, not size changes](001-dock-collapse-transform-only.md) | MEDIUM | DONE |
| 002 | [Let the picker sheet fade under reduced motion, as designed](002-reduced-motion-sheet-fade.md) | MEDIUM | DONE |
| 003 | [Keep the moving sheet's backdrop blur inside budget](003-sheet-blur-budget.md) | MEDIUM or LOW | DONE, applied without a device recording |
| 004 | [Animate budget and category bars with clip-path, not width](004-bar-fills-clip-path.md) | LOW | DONE |

## Order

1. **002 first.** It is a one-selector fix with no visual change for most users.
2. **001.** It has the highest performance leverage, because it runs during every scroll on phones.
3. **004.**
4. **003 last.** Do it only after an iPhone recording shows the sheet dropping frames.

The plans do not depend on each other. 002 and 003 both edit the sheet's CSS block in `globals.css`, but on different lines.

## Applied

All four plans were applied, along with one extra fix: the desktop sidebar's `nav-in` icon bounce was deleted.

- **001**: the tab icon is a masked `<span>`, not an `<svg>`, so the rules target `.bnav-item > :first-child`.
- **003**: applied at the user's request without first recording on an iPhone. Recheck the frosted look on a device.
