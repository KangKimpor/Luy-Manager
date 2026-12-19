import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { isScreenshotImportConfigured, normalizeClockTime, readTransactionScreenshot, ScreenshotReadError } from "./screenshot-reader";

const image = { data: "aGVsbG8=", mimeType: "image/jpeg" };
const noWait = vi.fn(async () => {});
const options = { today: "2026-12-18", expenseCategories: ["Food", "Drinks"], incomeCategories: ["Refund", "Salary"], sleep: noWait };

const entry = {
  direction: "paid", counterparty: "PURADAK CHICKEN", amount: "28.60", currency: "USD",
  accountNumber: "020 137 520", date: "2026-12-17", time: "19:43", dateHeader: "explicit", category: "Food",
};

const answer = (entries: unknown[]) => ({ choices: [{ message: { role: "assistant", content: JSON.stringify({ entries }) } }] });

function reply(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status, headers }));
}

/** Answers in order, one per call. */
function replies(...responses: Array<() => Response>) {
  const fetchImpl = vi.fn<typeof fetch>();
  for (const make of responses) fetchImpl.mockImplementationOnce(async () => make());
  return fetchImpl;
}

const limited = (retryAfter: string) => () =>
  new Response(JSON.stringify({ error: { message: "Rate limit reached" } }), { status: 429, headers: { "retry-after": retryAfter } });
const ok = (entries: unknown[]) => () => new Response(JSON.stringify(answer(entries)), { status: 200 });

beforeEach(() => {
  noWait.mockClear();
  vi.stubEnv("GROQ_API_KEY", "test-key");
});
afterEach(() => vi.unstubAllEnvs());

describe("isScreenshotImportConfigured", () => {
  test("follows the key", () => {
    expect(isScreenshotImportConfigured()).toBe(true);
    vi.stubEnv("GROQ_API_KEY", "");
    expect(isScreenshotImportConfigured()).toBe(false);
  });
});

describe("readTransactionScreenshot", () => {
  test("sends the image, today's date and only category names to Groq, asking for strict JSON", async () => {
    const fetchImpl = reply(answer([entry]));
    await readTransactionScreenshot(image, { ...options, fetchImpl });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer test-key");
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe("qwen/qwen3.8-27b");
    expect(body.reasoning_effort).toBe("none");
    const [text, picture] = body.messages[0].content;
    expect(picture).toEqual({ type: "image_url", image_url: { url: "data:image/jpeg;base64,aGVsbG8=" } });
    expect(text.text).toContain("2026-12-18");
    expect(text.text).toContain("Food, Drinks");
    expect(text.text).toContain("Refund, Salary");
    expect(body.response_format.type).toBe("json_schema");
    expect(body.response_format.json_schema.strict).toBe(true);
    const item = body.response_format.json_schema.schema.properties.entries.items;
    expect(item.additionalProperties).toBe(false);
    expect([...item.required].sort()).toEqual(Object.keys(item.properties).sort());
  });

  test("uses the configured model", async () => {
    vi.stubEnv("GROQ_MODEL", "meta-models/muse-spark-open");
    const fetchImpl = reply(answer([]));
    await readTransactionScreenshot(image, { ...options, fetchImpl });
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body)).model).toBe("meta-models/muse-spark-open");
  });

  test("returns lines with digits-only account numbers, normalized 24h times, and text amounts", async () => {
    const lines = await readTransactionScreenshot(image, {
      ...options,
      fetchImpl: reply(answer([
        entry,
        { ...entry, direction: "received", counterparty: "MAK SOKVISAL", amount: "7,15", time: "8:03 PM", dateHeader: "today", category: "" },
      ])),
    });
    expect(lines).toEqual([
      { direction: "paid", counterparty: "PURADAK CHICKEN", amount: "28.60", currency: "USD", accountNumber: "020137520", date: "2026-12-17", time: "19:43", dateHeader: "explicit", categoryGuess: "Food" },
      { direction: "received", counterparty: "MAK SOKVISAL", amount: "7,15", currency: "USD", accountNumber: "020137520", date: "2026-12-17", time: "20:03", dateHeader: "today", categoryGuess: null },
    ]);
  });

  test("normalizes 12-hour and 24-hour clock strings deterministically", () => {
    expect(normalizeClockTime("8:03 PM")).toBe("20:03");
    expect(normalizeClockTime("12:05 AM")).toBe("00:05");
    expect(normalizeClockTime("12:30 PM")).toBe("12:30");
    expect(normalizeClockTime("9:15 am")).toBe("09:15");
    expect(normalizeClockTime("07:45")).toBe("07:45");
    expect(normalizeClockTime("25:10")).toBeNull();
    expect(normalizeClockTime("0:15 PM")).toBeNull();
  });

  test("a short wait from the free limit is waited out once", async () => {
    const fetchImpl = replies(limited("7"), ok([entry]));
    const lines = await readTransactionScreenshot(image, { ...options, fetchImpl });
    expect(lines).toHaveLength(1);
    expect(noWait).toHaveBeenCalledWith(7000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("a long wait, or a second refusal, has its own message", async () => {
    await expect(readTransactionScreenshot(image, { ...options, fetchImpl: replies(limited("3600")) }))
      .rejects.toThrow("The free AI limit is used up for now. Try again later.");
    expect(noWait).not.toHaveBeenCalled();
    await expect(readTransactionScreenshot(image, { ...options, fetchImpl: replies(limited("2"), limited("2")) }))
      .rejects.toThrow("The free AI limit is used up for now. Try again later.");
  });

  test.each([
    ["a server error", reply({ error: {} }, 500)],
    ["no choices", reply({ choices: [] })],
    ["text that is not JSON", reply({ choices: [{ message: { content: "Sorry" } }] })],
    ["a line with an impossible time", reply(answer([{ ...entry, time: "25:43" }]))],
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
    vi.stubEnv("GROQ_API_KEY", "");
    await expect(readTransactionScreenshot(image, { ...options, fetchImpl: reply(answer([])) })).rejects.toThrow(/not set up/);
  });
});
