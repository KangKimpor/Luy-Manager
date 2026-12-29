import { describe, expect, test } from "vitest";

import {
  buildImportDrafts,
  type ExtractedLine,
  type ImportCandidate,
  type ImportContext,
  endingBalanceGapMinor,
  normalizeNote,
  resolveRelativeDates,
  selectAutoUpdateEntries,
} from "./screenshot-import";
import type { AccountBalance, Category, EntryHabitLine } from "./types";

const TZ = "Asia/Phnom_Penh";
const NOW = new Date("2026-12-18T05:00:00Z"); // 12:00 in Phnom Penh

function account(id: string, overrides: Partial<AccountBalance> = {}): AccountBalance {
  return {
    accountId: id, userId: "user", name: id, institution: "ABA", type: "bank", currency: "USD",
    icon: null, color: null, isActive: true, includeInNetWorth: true, sortOrder: 0,
    countsTowardNetWorth: true, currentBalance: 0, transactionCount: 0, lastActivityAt: null,
    ...overrides,
  };
}

function category(id: string, name: string, appliesTo: Category["appliesTo"]): Category {
  return { id, userId: "user", parentId: null, name, icon: null, color: null, appliesTo, isSystem: true, sortOrder: 0 };
}

const categories = [
  category("food", "Food", ["expense"]),
  category("drinks", "Drinks", ["expense"]),
  category("shopping", "Shopping", ["expense"]),
  category("refund", "Refund", ["income"]),
  category("salary", "Salary", ["income"]),
];

const line = (overrides: Partial<ExtractedLine> = {}): ExtractedLine => ({
  direction: "paid", counterparty: "PURADAK CHICKEN", amount: "28.60", currency: "USD",
  accountNumber: "020137520", date: "2026-12-17", time: "19:43", categoryGuess: null,
  ...overrides,
});

const history = (notes: string, categoryId: string, type: EntryHabitLine["type"] = "expense"): EntryHabitLine =>
  ({ type, amount: -100, currency: "USD", categoryId, notes, accountId: "usd", transferGroupId: null });

function context(overrides: Partial<ImportContext> = {}): ImportContext {
  return {
    accounts: [
      account("usd", { name: "ABA USD" }),
      account("usd2", { name: "ABA Savings" }),
      account("khr", { name: "ABA KHR", currency: "KHR" }),
    ],
    bankNumbers: { usd: "020137520", usd2: "004183366", khr: "020137561" },
    mainAccountIds: [],
    history: [],
    categories,
    ledger: [],
    timezone: TZ,
    now: NOW,
    ...overrides,
  };
}

describe("normalizeNote", () => {
  test("ignores case, punctuation, spacing and a leading From", () => {
    expect(normalizeNote("From MAK  SOKVISAL")).toBe("mak sokvisal");
    expect(normalizeNote("mak sokvisal")).toBe("mak sokvisal");
    expect(normalizeNote("TULIP D. by S.S")).toBe("tulip d by s s");
  });
});

describe("buildImportDrafts", () => {
  test("a payment becomes an expense on the numbered account, at Phnom Penh time", () => {
    const [draft] = buildImportDrafts([line()], context());
    expect(draft).toMatchObject({
      type: "expense", notes: "PURADAK CHICKEN", accountId: "usd", accountKnown: true,
      amount: { minor: 2860, currency: "USD" }, occurredAt: "2026-12-17T12:43:00.000Z",
      duplicate: false, include: true, problem: null,
    });
  });

  test("a receipt becomes income noted with who sent it", () => {
    const [draft] = buildImportDrafts([line({ direction: "received", counterparty: "MAK SOKVISAL", amount: "7.15", accountNumber: "004183366" })], context());
    expect(draft).toMatchObject({ type: "income", notes: "From MAK SOKVISAL", accountId: "usd2" });
  });

  test("bank riel keeps its two decimals", () => {
    const [draft] = buildImportDrafts([line({ amount: "6,000.00", currency: "KHR", accountNumber: "020137561" })], context());
    expect(draft.amount).toEqual({ minor: 600000, currency: "KHR" });
    expect(draft.accountId).toBe("khr");
  });

  describe("categories", () => {
    test("history wins: the category used most for the same name", () => {
      const ctx = context({
        history: [history("Puradak chicken", "food"), history("PURADAK CHICKEN", "food"), history("puradak chicken", "shopping")],
      });
      expect(buildImportDrafts([line({ categoryGuess: "Drinks" })], ctx)[0]).toMatchObject({ categoryId: "food", categorySource: "history" });
    });

    test("history only counts entries in the same direction", () => {
      const ctx = context({ history: [history("From MAK SOKVISAL", "salary", "income"), history("MAK SOKVISAL", "food")] });
      const [draft] = buildImportDrafts([line({ direction: "received", counterparty: "MAK SOKVISAL" })], ctx);
      expect(draft).toMatchObject({ categoryId: "salary", categorySource: "history" });
    });

    test("then the model's guess, if it names one of the user's categories for that type", () => {
      expect(buildImportDrafts([line({ counterparty: "KANEL COFFEE", categoryGuess: "drinks" })], context())[0])
        .toMatchObject({ categoryId: "drinks", categorySource: "ai" });
      expect(buildImportDrafts([line({ counterparty: "ZZZ", categoryGuess: "Refund" })], context())[0])
        .toMatchObject({ categoryId: null, categorySource: null });
    });

    test("then the keyword matcher, else nothing", () => {
      expect(buildImportDrafts([line({ counterparty: "Brown Coffee" })], context())[0])
        .toMatchObject({ categoryId: "drinks", categorySource: "keyword" });
      expect(buildImportDrafts([line({ counterparty: "TULIP D. by S.S" })], context())[0])
        .toMatchObject({ categoryId: null, categorySource: null });
    });
  });

  describe("accounts", () => {
    test("an unknown number falls back to the main account in that currency", () => {
      const ctx = context({ bankNumbers: {}, mainAccountIds: ["usd2"] });
      expect(buildImportDrafts([line()], ctx)[0]).toMatchObject({ accountId: "usd2", accountKnown: false });
    });

    test("without a main account, the most used one in that currency", () => {
      const ctx = context({
        bankNumbers: {},
        accounts: [account("usd", { transactionCount: 2 }), account("usd2", { transactionCount: 9 }), account("khr", { currency: "KHR" })],
      });
      expect(buildImportDrafts([line()], ctx)[0]).toMatchObject({ accountId: "usd2", accountKnown: false });
    });

    test("a remembered number on a closed account is not used", () => {
      const ctx = context({ accounts: [account("usd", { isActive: false }), account("usd2")], bankNumbers: { usd: "020137520" } });
      expect(buildImportDrafts([line()], ctx)[0]).toMatchObject({ accountId: "usd2", accountKnown: false });
    });

    test("no account in that currency is a problem to fix, not a guess", () => {
      const ctx = context({ accounts: [account("usd")], bankNumbers: {} });
      const [draft] = buildImportDrafts([line({ currency: "KHR", amount: "6,000.00" })], ctx);
      expect(draft).toMatchObject({ accountId: null, include: false, problem: "Add a KHR account first." });
    });
  });

  describe("duplicates", () => {
    test("the same line in two overlapping screenshots appears once", () => {
      expect(buildImportDrafts([line(), line(), line({ time: "19:54" })], context())).toHaveLength(2);
    });

    test("two people paying the same amount to the same account in the same minute are both kept", () => {
      const lines = [
        line({ direction: "received", counterparty: "MAK SOKVISAL", amount: "7.15", accountNumber: "004183366" }),
        line({ direction: "received", counterparty: "SAO MONYRAKSMEY", amount: "7.15", accountNumber: "004183366" }),
      ];
      const drafts = buildImportDrafts(lines, context());
      expect(drafts).toHaveLength(2);
      expect(drafts.every((draft) => draft.include)).toBe(true);
      expect(new Set(drafts.map((draft) => draft.key)).size).toBe(2);
    });

    const entry = (overrides: Partial<ImportCandidate>): ImportCandidate =>
      ({ id: "t", accountId: "usd", amount: -2860, occurredAt: "2026-12-17T12:43:00.000Z", notes: null, ...overrides });

    test("an entry already in the ledger within ten minutes arrives unticked", () => {
      const [draft] = buildImportDrafts([line()], context({ ledger: [entry({ occurredAt: "2026-12-17T12:50:00.000Z" })] }));
      expect(draft).toMatchObject({ duplicate: true, include: false });
    });

    test("a second payer in the same minute is not hidden by the first payer's imported entry", () => {
      const sao = line({ direction: "received", counterparty: "SAO MONYRAKSMEY", amount: "7.15", accountNumber: "004183366" });
      const mak = entry({ accountId: "usd2", amount: 715, notes: "From MAK SOKVISAL", createdVia: "screenshot" });
      const [draft] = buildImportDrafts([sao], context({ ledger: [mak] }));
      expect(draft).toMatchObject({ duplicate: false, include: true });
    });

    test("a hand-typed entry in the window still counts, whatever its note", () => {
      const [draft] = buildImportDrafts([line()], context({ ledger: [entry({ notes: "dinner", createdVia: "web" })] }));
      expect(draft.duplicate).toBe(true);
    });

    test("or later the same day with the same note", () => {
      const [draft] = buildImportDrafts([line()], context({ ledger: [entry({ occurredAt: "2026-12-17T15:30:00.000Z", notes: "Puradak Chicken" })] }));
      expect(draft.duplicate).toBe(true);
    });

    test("a different amount, account, sign or day is not a duplicate", () => {
      const ledger = [
        entry({ amount: -2861 }),
        entry({ accountId: "usd2" }),
        entry({ amount: 2860 }),
        entry({ occurredAt: "2026-12-16T12:43:00.000Z", notes: "PURADAK CHICKEN" }),
        entry({ occurredAt: "2026-12-17T15:30:00.000Z", notes: "Something else" }),
      ];
      expect(buildImportDrafts([line()], context({ ledger }))[0].duplicate).toBe(false);
    });
  });

  describe("problems", () => {
    test("an amount that is not readable is flagged and unticked", () => {
      const [draft] = buildImportDrafts([line({ amount: "7,15" })], context());
      expect(draft).toMatchObject({ amount: null, include: false });
      expect(draft.problem).toMatch(/amount/i);
    });

    test("a line dated in the future is refused", () => {
      const [draft] = buildImportDrafts([line({ date: "2026-12-19", time: "09:00" })], context());
      expect(draft).toMatchObject({ include: false, problem: "That date is in the future." });
    });

    test("an impossible time is refused", () => {
      const [draft] = buildImportDrafts([line({ time: "25:10" })], context());
      expect(draft.include).toBe(false);
      expect(draft.problem).toBeTruthy();
    });
  });
});

describe("resolveRelativeDates", () => {
  test("shifts TODAY cards back one day when uploaded the next morning and their clock time is in the future", () => {
    // 2026-12-19 09:25 in Phnom Penh (02:25Z)
    const morning = new Date("2026-12-19T02:25:00Z");
    const lines: ExtractedLine[] = [
      line({ counterparty: "OEM LYHOUR", date: "2026-12-19", time: "11:29", dateHeader: "today" }),
      line({ counterparty: "CHHENGHEANG SAO", date: "2026-12-19", time: "11:14", dateHeader: "today" }),
      line({ counterparty: "DY SOKUNNETA", date: "2026-12-17", time: "20:03", dateHeader: "explicit" }),
    ];

    const resolved = resolveRelativeDates(lines, TZ, morning);
    expect(resolved.map((item) => ({ who: item.counterparty, date: item.date, inferred: item.dateInferred }))).toEqual([
      { who: "OEM LYHOUR", date: "2026-12-18", inferred: true },
      { who: "CHHENGHEANG SAO", date: "2026-12-18", inferred: true },
      { who: "DY SOKUNNETA", date: "2026-12-17", inferred: undefined },
    ]);

    const drafts = buildImportDrafts(resolved, context({ now: morning }));
    expect(drafts.every((d) => d.problem === null && d.include)).toBe(true);
  });

  test("leaves relative dates alone when none fall in the future, and never shifts explicit dates", () => {
    const evening = new Date("2026-12-19T14:00:00Z"); // 21:00 in Phnom Penh
    const lines: ExtractedLine[] = [
      line({ counterparty: "OEM LYHOUR", date: "2026-12-19", time: "11:29", dateHeader: "today" }),
      line({ counterparty: "FUTURE EXPLICIT", date: "2026-12-25", time: "11:29", dateHeader: "explicit" }),
    ];

    const resolved = resolveRelativeDates(lines, TZ, evening);
    expect(resolved[0].date).toBe("2026-12-19");
    expect(resolved[0].dateInferred).toBeUndefined();
    expect(resolved[1].date).toBe("2026-12-25");
  });

  test("does not shift TODAY earlier than an explicit date header on the same screenshot", () => {
    const morning = new Date("2026-12-19T02:25:00Z");
    const lines: ExtractedLine[] = [
      line({ date: "2026-12-19", time: "11:29", dateHeader: "today" }),
      line({ date: "2026-12-19", time: "08:00", dateHeader: "explicit" }),
    ];
    expect(resolveRelativeDates(lines, TZ, morning)[0].date).toBe("2026-12-19");
  });
});

describe("selectAutoUpdateEntries", () => {
  const withFallbacks = [
    ...categories,
    category("other", "Other", ["expense"]),
    category("other-income", "Other Income", ["income"]),
  ];

  test("keeps every new row, fills the generic category, and skips duplicates, problems, and repeated keys", () => {
    const drafts = buildImportDrafts(
      [
        line({ counterparty: "PURADAK CHICKEN", reference: "100FTNEW1" }),
        line({ counterparty: "KANG KIMPOR", direction: "received", amount: "8.00", reference: "100FTNEW2" }),
        line({ counterparty: "ALREADY SAVED", amount: "3.20", reference: "100FTSAVED" }),
        line({ counterparty: "FUTURE ROW", date: "2026-12-25", amount: "1.00" }),
      ],
      context({
        ledger: [
          {
            id: "saved-1", accountId: "usd", amount: -320,
            occurredAt: "2026-12-17T12:43:00.000Z", notes: "ALREADY SAVED · REF# 100FTSAVED", createdVia: "statement",
          },
        ],
      }),
      { preserveAllLines: true, requireKnownAccount: true },
    );
    // The same statement uploaded twice in one batch must not double-post.
    const selection = selectAutoUpdateEntries([...drafts, ...drafts], withFallbacks);

    expect(selection.alreadyAdded).toBe(1);
    expect(selection.skipped).toBe(1);
    expect(selection.entries.map((entry) => entry.categoryId)).toEqual(["other", "other-income"]);
    expect(selection.entries.map((entry) => entry.accountId)).toEqual(["usd", "usd"]);
  });

  test("leaves the category empty when the user has no generic category", () => {
    const drafts = buildImportDrafts([line()], context(), { preserveAllLines: true, requireKnownAccount: true });
    const selection = selectAutoUpdateEntries(drafts, categories);
    expect(selection.entries).toHaveLength(1);
    expect(selection.entries[0].categoryId).toBeNull();
  });
});

describe("endingBalanceGapMinor", () => {
  test("counts this batch's new rows, which the ledger candidates cannot see yet", () => {
    // Statement ends at 71.40; the only row (28.60 out) saves in this same batch.
    expect(endingBalanceGapMinor(7140, 0, 0, -2860)).toBe(10000);
  });

  test("returns the shortfall when every statement row already matches but the balance is still off", () => {
    // USD joint account: bank ends at 196.43, app sits at 122.44 with nothing after the period.
    expect(endingBalanceGapMinor(19643, 12244, 0, 0)).toBe(7399);
    // KHR joint account: bank ends at 888,528.00, app sits at 849,028.00.
    expect(endingBalanceGapMinor(88852800, 84902800, 0, 0)).toBe(3950000);
  });

  test("ignores transactions posted after the period ends, and is zero once corrected", () => {
    // A later 800.00 inflow lifts today's balance but not the period-end one.
    expect(endingBalanceGapMinor(19643, 19643 + 80000, 80000, 0)).toBe(0);
    // After the adjustment dated at the period end, the same check finds nothing.
    expect(endingBalanceGapMinor(19643, 19643, 0, 0)).toBe(0);
  });
});
