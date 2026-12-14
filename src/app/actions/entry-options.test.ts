import { beforeEach, expect, test, vi } from "vitest";
import { DEFAULT_RATE, exchangeRate } from "@/lib/money";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  profile: vi.fn(),
  rate: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ requireUserId: mocks.auth }));
vi.mock("@/lib/data/reference", () => ({ getProfile: mocks.profile }));
vi.mock("@/lib/rates/repository", () => ({ loadUsdKhrRate: mocks.rate }));

import { readEntryRate } from "./entry-options";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue("user-1");
});

test("starts the default Phnom Penh rate read in parallel with profile", async () => {
  const profile = Promise.withResolvers<{ timezone: string }>();
  mocks.profile.mockReturnValue(profile.promise);
  mocks.rate.mockResolvedValue({ rate: DEFAULT_RATE });

  const pending = readEntryRate("2026-07-10");
  await vi.waitFor(() => expect(mocks.rate).toHaveBeenCalledOnce());
  expect(mocks.rate).toHaveBeenCalledWith(
    expect.objectContaining({ timezone: "Asia/Phnom_Penh" }),
  );

  profile.resolve({ timezone: "Asia/Phnom_Penh" });
  expect(await pending).toEqual({ ok: true, data: DEFAULT_RATE });
  expect(mocks.rate).toHaveBeenCalledOnce();
});

test("re-reads the rate when the user profile uses a non-default timezone", async () => {
  const utcRate = exchangeRate(4050, "USD", "KHR");
  mocks.profile.mockResolvedValue({ timezone: "UTC" });
  mocks.rate
    .mockResolvedValueOnce({ rate: DEFAULT_RATE })
    .mockResolvedValueOnce({ rate: utcRate });

  expect(await readEntryRate("2026-07-10")).toEqual({ ok: true, data: utcRate });
  expect(mocks.rate).toHaveBeenCalledTimes(2);
  expect(mocks.rate).toHaveBeenLastCalledWith(
    expect.objectContaining({ timezone: "UTC" }),
  );
});
