import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { isScreenshotImportConfigured, readTransactionScreenshot, ScreenshotReadError } from "./gemini";

const image = { data: "aGVsbG8=", mimeType: "image/jpeg" };
const options = { today: "2026-12-18", expenseCategories: ["Food", "Drinks"], incomeCategories: ["Refund", "Salary"] };

const entry = {
  direction: "paid", counterparty: "PURADAK CHICKEN", amount: "28.60", currency: "USD",
  accountNumber: "020 137 520", date: "2026-12-17", time: "19:43", category: "Food",
};

function reply(body: unknown, status = 200) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
}

const answer = (entries: unknown[]) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ entries }) }] } }] });

beforeEach(() => vi.stubEnv("GEMINI_API_KEY", "test-key"));
afterEach(() => vi.unstubAllEnvs());

describe("isScreenshotImportConfigured", () => {
  test("follows the key", () => {
    expect(isScreenshotImportConfigured()).toBe(true);
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(isScreenshotImportConfigured()).toBe(false);
  });
});

describe("readTransactionScreenshot", () => {
  test("sends the image, today's date and only category names, asking for JSON", async () => {
    const fetchImpl = reply(answer([entry]));
    await readTransactionScreenshot(image, { ...options, fetchImpl });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    const body = JSON.parse(String(init?.body));
    expect(body.contents[0].parts[0]).toEqual({ inlineData: { mimeType: "image/jpeg", data: "aGVsbG8=" } });
    const prompt: string = body.contents[0].parts[1].text;
    expect(prompt).toContain("2026-12-18");
    expect(prompt).toContain("Food, Drinks");
    expect(prompt).toContain("Refund, Salary");
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseSchema.properties.entries.type).toBe("ARRAY");
  });

  test("uses the configured model", async () => {
    vi.stubEnv("GEMINI_MODEL", "gemini-3.8-flash");
    const fetchImpl = reply(answer([]));
    await readTransactionScreenshot(image, { ...options, fetchImpl });
    expect(String(fetchImpl.mock.calls[0][0])).toContain("/models/gemini-3.8-flash:generateContent");
  });

  test("returns lines with digits-only account numbers and text amounts", async () => {
    const lines = await readTransactionScreenshot(image, {
      ...options,
      fetchImpl: reply(answer([entry, { ...entry, direction: "received", counterparty: "MAK SOKVISAL", amount: "7,15", category: null }])),
    });
    expect(lines).toEqual([
      { direction: "paid", counterparty: "PURADAK CHICKEN", amount: "28.60", currency: "USD", accountNumber: "020137520", date: "2026-12-17", time: "19:43", categoryGuess: "Food" },
      { direction: "received", counterparty: "MAK SOKVISAL", amount: "7,15", currency: "USD", accountNumber: "020137520", date: "2026-12-17", time: "19:43", categoryGuess: null },
    ]);
  });

  test("the free limit has its own message", async () => {
    await expect(readTransactionScreenshot(image, { ...options, fetchImpl: reply({ error: {} }, 429) }))
      .rejects.toThrow("The free AI limit is used up for now. Try again in a minute.");
  });

  test.each([
    ["a server error", reply({ error: {} }, 500)],
    ["no candidates", reply({ promptFeedback: { blockReason: "SAFETY" } })],
    ["text that is not JSON", reply({ candidates: [{ content: { parts: [{ text: "Sorry" }] } }] })],
    ["a line with a twelve-hour time", reply(answer([{ ...entry, time: "7:43 PM" }]))],
    ["a line in another currency", reply(answer([{ ...entry, currency: "THB" }]))],
    ["a line without an account number", reply(answer([{ ...entry, accountNumber: "" }]))],
  ])("%s means the screenshot could not be read", async (_label, fetchImpl) => {
    const reading = readTransactionScreenshot(image, { ...options, fetchImpl });
    await expect(reading).rejects.toBeInstanceOf(ScreenshotReadError);
    await expect(reading).rejects.toThrow("Could not read this screenshot.");
  });

  test("a network failure says so plainly", async () => {
    const fetchImpl = vi.fn(async () => { throw new TypeError("fetch failed"); });
    await expect(readTransactionScreenshot(image, { ...options, fetchImpl })).rejects.toThrow("Could not reach the AI service. Try again.");
  });

  test("refuses to run without a key", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    await expect(readTransactionScreenshot(image, { ...options, fetchImpl: reply(answer([])) })).rejects.toThrow(/not set up/);
  });
});
