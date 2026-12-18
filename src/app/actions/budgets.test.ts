import { beforeEach, describe, expect, test, vi } from "vitest";

import { type FakeResponder, fakeSupabase, hasStep } from "@/test/fake-supabase";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), context: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUserId: mocks.auth }));
vi.mock("@/lib/data/client", () => ({ dataContext: mocks.context }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));

import { createBudget, deleteBudget, updateBudget } from "./budgets";

const ID = "11111111-2222-4333-8444-555555555555";
const CATEGORY = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const input = { amount: "400,000", currency: "KHR" as const, period: "monthly" as const };

let respond: FakeResponder;
let db: ReturnType<typeof fakeSupabase>;

beforeEach(() => {
  vi.clearAllMocks();
  respond = () => undefined;
  db = fakeSupabase((call) => respond(call));
  mocks.auth.mockResolvedValue("user");
  mocks.context.mockResolvedValue({ userId: "user", supabase: db.client });
});

describe("createBudget", () => {
  test("keeps the limit in the currency it was set in, with sensible defaults", async () => {
    respond = () => ({ data: { id: ID } });
    expect(await createBudget(input)).toEqual({ ok: true, data: { id: ID } });
    const row = db.callsTo("budgets", "insert")[0].payload;
    expect(row).toMatchObject({ user_id: "user", amount: 40000000, currency: "KHR", category_id: null, rollover: false, alert_threshold: 0.8 });
    expect((row as { starts_on: string }).starts_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(mocks.refresh).toHaveBeenCalledWith("/budgets");
  });

  test("a limit must be above zero", async () => {
    for (const amount of ["0", "-5", "0.00"]) {
      expect(await createBudget({ ...input, amount })).toEqual({ ok: false, error: "A budget needs a limit above zero." });
    }
    expect(db.calls).toHaveLength(0);
  });

  test("names the scope that already has a budget", async () => {
    respond = () => ({ error: { message: "duplicate key value violates unique constraint" } });
    expect(await createBudget({ ...input, categoryId: CATEGORY })).toEqual({ ok: false, error: "There is already a budget for that category and period." });
    expect(await createBudget(input)).toEqual({ ok: false, error: "There is already an overall budget for that period." });
  });

  test("rejects an out-of-range alert threshold and demo mode", async () => {
    expect(await createBudget({ ...input, alertThreshold: 2 })).toMatchObject({ ok: false });
    mocks.context.mockResolvedValue(null);
    expect(await createBudget(input)).toEqual({ ok: false, error: "Connect Supabase to save budgets." });
  });
});

describe("updateBudget", () => {
  test("writes only the caller's live budget", async () => {
    respond = () => ({ data: [{ id: ID }] });
    expect(await updateBudget({ ...input, id: ID })).toEqual({ ok: true, data: { id: ID } });
    const update = db.callsTo("budgets", "update")[0];
    expect(hasStep(update, "eq", "id", ID)).toBe(true);
    expect(hasStep(update, "eq", "user_id", "user")).toBe(true);
    expect(hasStep(update, "is", "deleted_at", null)).toBe(true);
  });

  test("reports a vanished budget and a malformed id plainly", async () => {
    respond = () => ({ data: [] });
    expect(await updateBudget({ ...input, id: ID })).toEqual({ ok: false, error: "That budget no longer exists." });
    expect(await updateBudget({ ...input, id: "nope" })).toEqual({ ok: false, error: "That is not a valid id." });
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});

describe("deleteBudget", () => {
  test("soft-deletes and deactivates only the caller's budget", async () => {
    respond = () => ({ data: [{ id: ID }] });
    expect(await deleteBudget(ID)).toEqual({ ok: true, data: undefined });
    const update = db.callsTo("budgets", "update")[0];
    expect(update.payload).toMatchObject({ is_active: false });
    expect(hasStep(update, "eq", "user_id", "user")).toBe(true);
    expect(hasStep(update, "is", "deleted_at", null)).toBe(true);
  });

  test("a second delete of the same budget is not reported as success", async () => {
    respond = () => ({ data: [] });
    expect(await deleteBudget(ID)).toEqual({ ok: false, error: "That budget no longer exists." });
    expect(await deleteBudget("nope")).toEqual({ ok: false, error: "That is not a valid id." });
  });
});
