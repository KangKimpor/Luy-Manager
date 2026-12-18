import { describe, expect, test } from "vitest";

import { readReportState, reportKey, reportRequest } from "./report-state";

const valid = {
  kind: "report",
  messageId: 42,
  request: { kind: "summary", window: "month" },
  at: "2026-12-18T03:00:00.000Z",
  timezone: "Asia/Phnom_Penh",
};

describe("readReportState", () => {
  test("accepts a well-formed state and copies only the known fields", () => {
    expect(readReportState({ ...valid, extra: "ignored" })).toEqual(valid);
    expect(readReportState({ ...valid, request: { kind: "ledger" } })).toMatchObject({ request: { kind: "ledger" } });
  });

  // The state comes back out of an untyped JSON log, and the message id is used
  // to edit a Telegram message. Anything doubtful must read as "no state".
  test.each([
    ["null", null],
    ["a string", "report"],
    ["another kind", { ...valid, kind: "entry" }],
    ["a zero message id", { ...valid, messageId: 0 }],
    ["a negative message id", { ...valid, messageId: -1 }],
    ["a fractional message id", { ...valid, messageId: 1.5 }],
    ["a string message id", { ...valid, messageId: "42" }],
    ["an unsafe message id", { ...valid, messageId: 2 ** 53 }],
    ["an unparseable time", { ...valid, at: "yesterday" }],
    ["an unknown timezone", { ...valid, timezone: "Mars/Olympus" }],
    ["a missing request", { ...valid, request: undefined }],
    ["an unknown request kind", { ...valid, request: { kind: "export" } }],
    ["an unknown summary window", { ...valid, request: { kind: "summary", window: "year" } }],
  ])("rejects %s", (_label, value) => {
    expect(readReportState(value)).toBeNull();
  });
});

describe("reportRequest and reportKey", () => {
  test("maps report intents and ignores everything else", () => {
    expect(reportRequest({ kind: "summary", window: "today" } as never)).toEqual({ kind: "summary", window: "today" });
    expect(reportRequest({ kind: "budget" } as never)).toEqual({ kind: "budget" });
    expect(reportRequest({ kind: "undo", confidence: 1 })).toBeNull();
  });

  test("keys distinguish summary windows", () => {
    expect(reportKey({ kind: "summary", window: "today" })).toBe("summary:today");
    expect(reportKey({ kind: "summary", window: "month" })).not.toBe(reportKey({ kind: "summary", window: "today" }));
    expect(reportKey({ kind: "accounts" })).toBe("accounts");
  });
});
