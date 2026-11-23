/**
 * Pinned entry shortcuts for the Add again strip.
 *
 * Read separately from the learned habits because they come from their own
 * table and are chosen rather than inferred. They are returned in the same
 * shape as a learned habit so the strip and the Add screen treat both alike.
 */

import { cache } from "react";

import type { EntryHabit } from "@/lib/domain/entry-habits";
import { DEMO_ENTRY_SHORTCUTS } from "@/lib/demo-data";

import { asRows, DataError, dataContext, ENTRY_SHORTCUT_COLUMNS } from "./client";
import { mapRows, toEntryShortcut } from "./mappers";

export const listEntryShortcuts = cache(async (): Promise<EntryHabit[]> => {
  const context = await dataContext();
  if (!context) return DEMO_ENTRY_SHORTCUTS;

  const { data, error } = await context.supabase
    .from("entry_shortcuts")
    .select(ENTRY_SHORTCUT_COLUMNS)
    .eq("user_id", context.userId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) throw new DataError("load your shortcuts", error);
  return mapRows(asRows(data), toEntryShortcut, "entry_shortcuts");
});
