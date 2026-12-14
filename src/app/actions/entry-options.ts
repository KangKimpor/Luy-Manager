"use server";

import { requireUserId } from "@/lib/auth";
import { transactionDate, validTimezone } from "@/lib/calendar";
import { getProfile } from "@/lib/data/reference";
import type { ExchangeRate } from "@/lib/money";
import { loadUsdKhrRate } from "@/lib/rates/repository";
import type { ActionResult } from "./transactions";

/** A changed calendar date must update conversion previews before saving. */
export async function readEntryRate(date: string): Promise<ActionResult<ExchangeRate>> {
  try {
    await requireUserId();
    // Almost all users are in Asia/Phnom_Penh; start the default-timezone rate
    // read alongside profile instead of serializing two DB round trips.
    const defaultTimezone = "Asia/Phnom_Penh";
    const [profile, defaultSnapshot] = await Promise.all([
      getProfile(),
      loadUsdKhrRate({ asOf: transactionDate(date, defaultTimezone), timezone: defaultTimezone }),
    ]);
    const timezone = validTimezone(profile?.timezone);
    const { rate } = timezone === defaultTimezone
      ? defaultSnapshot
      : await loadUsdKhrRate({ asOf: transactionDate(date, timezone), timezone });
    return { ok: true, data: rate };
  } catch (cause) { return { ok: false, error: cause instanceof Error ? cause.message : "Could not load the rate for this date." }; }
}
