import { expect, test, vi } from "vitest";

const context = vi.hoisted(() => vi.fn());
vi.mock("./client", async (original) => ({ ...(await original<typeof import("./client")>()), dataContext: context }));

import { DEMO_ENTRY_SHORTCUTS } from "@/lib/demo-data";
import { toEntryShortcut } from "./mappers";
import { listEntryShortcuts } from "./shortcuts";

test("demo mode serves the sample shortcut without a query", async () => {
  context.mockResolvedValue(null);
  expect(await listEntryShortcuts()).toEqual(DEMO_ENTRY_SHORTCUTS);
});

test("a shortcut read is scoped to the signed-in user and mapped to a habit", async () => {
  const eq = vi.fn().mockReturnThis();
  const order = vi.fn().mockReturnThis();
  const secondOrder = vi.fn().mockResolvedValue({
    data: [{ type: "expense", amount: 600000, currency: "KHR", note: "Coffee", category_id: "cat-1", account_id: "acc-1" }],
    error: null,
  });
  order.mockReturnValueOnce({ order: secondOrder });
  context.mockResolvedValue({ userId: "owner", supabase: { from: () => ({ select: () => ({ eq, order }) }) } });

  const result = await listEntryShortcuts();

  expect(eq).toHaveBeenCalledWith("user_id", "owner");
  expect(result).toEqual([
    { amount: { minor: 600000, currency: "KHR" }, type: "expense", categoryId: "cat-1", note: "Coffee", accountId: "acc-1" },
  ]);
});

test("the mapper rejects a row whose amount is not whole minor units", () => {
  expect(() => toEntryShortcut({ type: "expense", amount: 12.5, currency: "KHR", note: "x", category_id: "c", account_id: null })).toThrow();
});
