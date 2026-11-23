/**
 * One short tap on a committed action, on devices that can vibrate.
 *
 * Reserved for the moment an entry is saved. Feedback on every keypress would
 * teach people to ignore all of it, and the saved state is the one event worth
 * confirming with more than the screen.
 */
export function confirmSaved(): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(12);
  } catch {
    // Vibration is an enhancement. Some browsers throw when it is not allowed.
  }
}
