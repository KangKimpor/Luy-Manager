import { zlibSync } from "fflate";
import { describe, expect, test } from "vitest";

import { extractPdfPages, PdfExtractError } from "./pdf-text";
import { buildImportDrafts, type ImportContext, normalizeNote } from "./screenshot-import";
import { parseAbaStatementPdf, StatementParseError } from "./statement-parser";
import type { AccountBalance, Category } from "./types";

interface SpanSpec {
  x: number;
  y: number;
  text: string;
}

function enc(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * Build a minimal valid PDF 1.4 containing FlateDecode page content streams and
 * a 2-byte CIDFont ToUnicode CMap, matching how ABA Mobile generates statements.
 */
function buildSyntheticPdf(
  pages: readonly (readonly SpanSpec[])[],
  opts: { useCMap?: boolean; pageHeight?: number } = {},
): Uint8Array {
  const useCMap = opts.useCMap ?? true;
  const pageHeight = opts.pageHeight ?? 842;

  const encodeHex = (text: string) => {
    let out = "";
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i) + (useCMap ? 1 : 0);
      out += code.toString(16).padStart(4, "0");
    }
    return `<${out}>`;
  };

  const escapeLiteral = (text: string) =>
    text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

  const pageStream = (spans: readonly SpanSpec[]) => {
    const lines = [`1 0 0 -1 0 ${pageHeight} cm`];
    for (const span of spans) {
      const operand = useCMap ? encodeHex(span.text) : `(${escapeLiteral(span.text)})`;
      lines.push(`BT /F1 9 Tf 1 0 0 -1 0 0 Tm ${span.x} ${-span.y} Td ${operand} Tj ET`);
    }
    return zlibSync(enc(lines.join("\n")));
  };

  const cmapStream = zlibSync(
    enc(
      [
        "/CIDInit /ProcSet findresource begin",
        "12 dict begin",
        "begincmap",
        "1 begincodespacerange",
        "<0000> <FFFF>",
        "endcodespacerange",
        "1 beginbfrange",
        "<0021> <007F> <0020>",
        "endbfrange",
        "endcmap",
        "end",
        "end",
      ].join("\n"),
    ),
  );

  const objects: Array<{ id: number; body: Uint8Array }> = [];
  const pageIds: number[] = [];
  for (let i = 0; i < pages.length; i += 1) {
    const pageId = 5 + i * 2;
    const contentId = pageId + 1;
    pageIds.push(pageId);
    const compressed = pageStream(pages[i]);
    objects.push({
      id: pageId,
      body: enc(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 ${pageHeight}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`,
      ),
    });
    objects.push({
      id: contentId,
      body: concatBytes([
        enc(`<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`),
        compressed,
        enc("\nendstream"),
      ]),
    });
  }

  const headObjects: Array<{ id: number; body: Uint8Array }> = [
    { id: 1, body: enc("<< /Type /Catalog /Pages 2 0 R >>") },
    { id: 2, body: enc(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`) },
    {
      id: 3,
      body: enc(
        useCMap
          ? "<< /Type /Font /Subtype /Type0 /ToUnicode 4 0 R >>"
          : "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      ),
    },
    {
      id: 4,
      body: concatBytes([
        enc(`<< /Length ${cmapStream.length} /Filter /FlateDecode >>\nstream\n`),
        cmapStream,
        enc("\nendstream"),
      ]),
    },
  ];

  const all = [...headObjects, ...objects];
  const chunks: Uint8Array[] = [enc("%PDF-1.4\n")];
  for (const obj of all) {
    chunks.push(enc(`${obj.id} 0 obj\n`), obj.body, enc("\nendobj\n"));
  }
  chunks.push(enc("%%EOF\n"));
  return concatBytes(chunks);
}

function abaHeaderSpans(opts: {
  holder: string;
  accountNo: string;
  currency: "USD" | "KHR";
  opening?: string;
  totalIn?: string;
  totalOut?: string;
  ending?: string;
}): SpanSpec[] {
  const spans: SpanSpec[] = [
    { x: 327, y: 50, text: "ACCOUNT STATEMENT" },
    { x: 364, y: 68, text: "For period: Dec 01, 2026 - Dec 25, 2026" },
    { x: 320, y: 155, text: "Account Holder Name" },
    { x: 418, y: 155, text: opts.holder },
    { x: 320, y: 173, text: "Account Type" },
    { x: 513, y: 173, text: "Savings" },
    { x: 320, y: 191, text: "Account No." },
    { x: 500, y: 191, text: opts.accountNo },
    { x: 320, y: 209, text: "Account Currency" },
    { x: 526, y: 209, text: opts.currency },
    { x: 320, y: 227, text: "Bank SWIFT Code" },
    { x: 498, y: 227, text: "ABAAKHPP" },
  ];
  if (opts.opening !== undefined) {
    spans.push(
      { x: 320, y: 285, text: "Opening Balance" },
      { x: 496, y: 285, text: `${opts.opening} ${opts.currency}` },
    );
  }
  if (opts.totalIn !== undefined) {
    spans.push(
      { x: 320, y: 300, text: "Total Money In" },
      { x: 486, y: 300, text: `+ ${opts.totalIn} ${opts.currency}` },
    );
  }
  if (opts.totalOut !== undefined) {
    spans.push(
      { x: 320, y: 315, text: "Total Money Out" },
      { x: 491, y: 315, text: `- ${opts.totalOut} ${opts.currency}` },
    );
  }
  if (opts.ending !== undefined) {
    spans.push(
      { x: 320, y: 330, text: "Ending Balance" },
      { x: 496, y: 330, text: `${opts.ending} ${opts.currency}` },
    );
  }
  spans.push(
    { x: 50, y: 408, text: "Date" },
    { x: 120, y: 408, text: "Transaction Details" },
    { x: 332, y: 408, text: "Money In" },
    { x: 400, y: 408, text: "Money Out" },
    { x: 512, y: 408, text: "Balance" },
  );
  return spans;
}

describe("parseAbaStatementPdf", () => {
  test("parses multi-page USD ABA statement, reconciles exact minor units, and extracts counterparties", () => {
    const page1: SpanSpec[] = [
      ...abaHeaderSpans({
        holder: "SOKHA CHAN AND DARA VANN",
        accountNo: "010203405",
        currency: "USD",
        opening: "483.28",
        totalIn: "8.00",
        totalOut: "8.13",
        ending: "483.15",
      }),
      { x: 50, y: 438, text: "Dec 01, 2026" },
      { x: 120, y: 438, text: "PURCHASE AT NOODLE SHOP ON Dec 01, 2026 09:47" },
      { x: 336, y: 438, text: "0.00 USD" },
      { x: 411, y: 438, text: "1.14 USD" },
      { x: 502, y: 438, text: "482.14 USD" },
      { x: 120, y: 450, text: "AM ORIGINAL AMOUNT 1.14 USD REF# 100FT00000000001" },
      { x: 50, y: 500, text: "Dec 01, 2026" },
      { x: 120, y: 500, text: "FUNDS RECEIVED FROM SOKHA CHAN (009 888" },
      { x: 336, y: 500, text: "8.00 USD" },
      { x: 411, y: 500, text: "0.00 USD" },
      { x: 502, y: 500, text: "490.14 USD" },
      { x: 120, y: 512, text: "777) ORIGINAL AMOUNT 8.00 USD REF# 100FT00000000002 ON Dec 01, 2026 12:07 PM" },
      { x: 50, y: 812, text: "Advanced Bank of Asia Ltd. | +855 98 203 203 | info@ababank.com" },
    ];

    const page2: SpanSpec[] = [
      { x: 50, y: 80, text: "Date" },
      { x: 120, y: 80, text: "Transaction Details" },
      { x: 332, y: 80, text: "Money In" },
      { x: 400, y: 80, text: "Money Out" },
      { x: 512, y: 80, text: "Balance" },
      { x: 50, y: 110, text: "Dec 01, 2026" },
      { x: 120, y: 110, text: "FUNDS TRANSFERRED TO DARA VANN" },
      { x: 336, y: 110, text: "0.00 USD" },
      { x: 411, y: 110, text: "6.00 USD" },
      { x: 502, y: 110, text: "484.14 USD" },
      { x: 120, y: 122, text: "015100000 ORIGINAL AMOUNT 6.00 USD REF# 100FT00000000003 ON Dec 01, 2026 05:53 PM" },
      { x: 50, y: 180, text: "Dec 17, 2026" },
      { x: 120, y: 180, text: "PURCHASE AT EXAMPLE.COM/BILL,1 TEST RD" },
      { x: 336, y: 180, text: "0.00 USD" },
      { x: 411, y: 180, text: "0.99 USD" },
      { x: 502, y: 180, text: "483.15 USD" },
      { x: 120, y: 192, text: "SINGAPORE BY SOKHA CHAN CARD# 411111xxxxxx1111 ON CAMBODIA TIME 15-DEC-26 RRN# 9000000001" },
      { x: 50, y: 260, text: "Ending Balance" },
      { x: 502, y: 260, text: "483.15 USD" },
    ];

    const parsed = parseAbaStatementPdf(buildSyntheticPdf([page1, page2]));
    expect(parsed.accountNumber).toBe("010203405");
    expect(parsed.currency).toBe("USD");
    expect(parsed.periodFrom).toBe("2026-12-01");
    expect(parsed.periodTo).toBe("2026-12-25");
    expect(parsed.openingBalance).toEqual({ minor: 48328, currency: "USD" });
    expect(parsed.endingBalance).toEqual({ minor: 48315, currency: "USD" });
    expect(parsed.reconciled).toBe(true);
    expect(parsed.reconciliationNote).toBeNull();

    expect(parsed.lines).toEqual([
      {
        direction: "paid",
        counterparty: "NOODLE SHOP",
        amount: "1.14",
        currency: "USD",
        accountNumber: "010203405",
        date: "2026-12-01",
        time: "09:47",
        dateHeader: "explicit",
        categoryGuess: null,
        reference: "100FT00000000001",
      },
      {
        direction: "received",
        counterparty: "SOKHA CHAN",
        amount: "8.00",
        currency: "USD",
        accountNumber: "010203405",
        date: "2026-12-01",
        time: "12:07",
        dateHeader: "explicit",
        categoryGuess: null,
        reference: "100FT00000000002",
      },
      {
        direction: "paid",
        counterparty: "DARA VANN",
        amount: "6.00",
        currency: "USD",
        accountNumber: "010203405",
        date: "2026-12-01",
        time: "17:53",
        dateHeader: "explicit",
        categoryGuess: null,
        reference: "100FT00000000003",
      },
      {
        direction: "paid",
        counterparty: "EXAMPLE.COM/BILL",
        amount: "0.99",
        currency: "USD",
        accountNumber: "010203405",
        date: "2026-12-17",
        time: "00:00",
        dateHeader: "explicit",
        categoryGuess: null,
        reference: "9000000001",
      },
    ]);
  });

  test("preserves exact fractional KHR minor units (hundredths of a riel)", () => {
    const page: SpanSpec[] = [
      ...abaHeaderSpans({
        holder: "SOKHA CHAN",
        accountNo: "010203406",
        currency: "KHR",
        opening: "788,928.55",
        totalIn: "0.00",
        totalOut: "6,000.55",
        ending: "782,928.00",
      }),
      { x: 50, y: 438, text: "Dec 01, 2026" },
      { x: 120, y: 438, text: "PURCHASE AT COFFEE HOUSE PP ON Dec 01, 2026 09:54 AM REF# 100FT999" },
      { x: 336, y: 438, text: "0.00 KHR" },
      { x: 395, y: 438, text: "6,000.55 KHR" },
      { x: 487, y: 438, text: "782,928.00 KHR" },
    ];

    const parsed = parseAbaStatementPdf(buildSyntheticPdf([page], { useCMap: false }));
    expect(parsed.currency).toBe("KHR");
    expect(parsed.openingBalance).toEqual({ minor: 78892855, currency: "KHR" });
    expect(parsed.parsedMoneyOut).toEqual({ minor: 600055, currency: "KHR" });
    expect(parsed.endingBalance).toEqual({ minor: 78292800, currency: "KHR" });
    expect(parsed.reconciled).toBe(true);
    expect(parsed.lines[0]).toMatchObject({
      counterparty: "COFFEE HOUSE PP",
      amount: "6,000.55",
      currency: "KHR",
      accountNumber: "010203406",
    });
  });

  test("attaches continuation text that wraps across a page break and does not break on detail lines starting with Total", () => {
    const page1: SpanSpec[] = [
      ...abaHeaderSpans({
        holder: "SOKHA CHAN",
        accountNo: "010203405",
        currency: "USD",
        opening: "100.00",
        totalIn: "0.00",
        totalOut: "10.00",
        ending: "90.00",
      }),
      { x: 50, y: 745, text: "Dec 10, 2026" },
      { x: 120, y: 745, text: "PURCHASE AT TOTAL ENERGIES STATION" },
      { x: 336, y: 745, text: "0.00 USD" },
      { x: 411, y: 745, text: "10.00 USD" },
      { x: 502, y: 745, text: "90.00 USD" },
      { x: 120, y: 757, text: "Total fuel receipt" },
      { x: 50, y: 812, text: "Advanced Bank of Asia Ltd. | +855 98 203 203 | info@ababank.com" },
    ];
    const page2: SpanSpec[] = [
      { x: 50, y: 80, text: "Date" },
      { x: 120, y: 80, text: "Transaction Details" },
      { x: 332, y: 80, text: "Money In" },
      { x: 400, y: 80, text: "Money Out" },
      { x: 512, y: 80, text: "Balance" },
      { x: 120, y: 110, text: "ON Dec 10, 2026 06:15 PM REF# 100FTWRAP99" },
      { x: 50, y: 160, text: "Ending Balance" },
      { x: 502, y: 160, text: "90.00 USD" },
    ];

    const parsed = parseAbaStatementPdf(buildSyntheticPdf([page1, page2]));
    expect(parsed.reconciled).toBe(true);
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]).toMatchObject({
      counterparty: "TOTAL ENERGIES STATION Total fuel receipt",
      date: "2026-12-10",
      time: "18:15",
      reference: "100FTWRAP99",
    });
  });

  test("handles negative opening/ending balances and reconciles accurately", () => {
    const page: SpanSpec[] = [
      ...abaHeaderSpans({
        holder: "SOKHA CHAN",
        accountNo: "010203405",
        currency: "USD",
        opening: "-10.00",
        totalIn: "0.00",
        totalOut: "2.50",
        ending: "-12.50",
      }),
      { x: 50, y: 438, text: "Dec 01, 2026" },
      { x: 120, y: 438, text: "PURCHASE AT MINI MART ON Dec 01, 2026 08:30 AM REF# 100FTNEG1" },
      { x: 336, y: 438, text: "0.00 USD" },
      { x: 411, y: 438, text: "2.50 USD" },
      { x: 502, y: 438, text: "-12.50 USD" },
    ];

    const parsed = parseAbaStatementPdf(buildSyntheticPdf([page]));
    expect(parsed.openingBalance).toEqual({ minor: -1000, currency: "USD" });
    expect(parsed.endingBalance).toEqual({ minor: -1250, currency: "USD" });
    expect(parsed.reconciled).toBe(true);
  });

  test("does not claim reconciled when header summary figures are missing", () => {
    const page: SpanSpec[] = [
      ...abaHeaderSpans({
        holder: "SOKHA CHAN",
        accountNo: "010203405",
        currency: "USD",
      }),
      { x: 50, y: 438, text: "Dec 01, 2026" },
      { x: 120, y: 438, text: "PURCHASE AT TEST SHOP ON Dec 01, 2026 09:00 AM" },
      { x: 336, y: 438, text: "0.00 USD" },
      { x: 411, y: 438, text: "5.00 USD" },
      { x: 502, y: 438, text: "95.00 USD" },
    ];

    const parsed = parseAbaStatementPdf(buildSyntheticPdf([page]));
    expect(parsed.reconciled).toBe(false);
    expect(parsed.reconciliationNote).toMatch(/Could not verify/i);
  });

  test("flags reconciliation drift when summary totals disagree with parsed rows", () => {
    const page: SpanSpec[] = [
      ...abaHeaderSpans({
        holder: "SOKHA CHAN",
        accountNo: "010203405",
        currency: "USD",
        opening: "100.00",
        totalIn: "0.00",
        totalOut: "10.00",
        ending: "90.00",
      }),
      { x: 50, y: 438, text: "Dec 01, 2026" },
      { x: 120, y: 438, text: "PURCHASE AT TEST SHOP ON Dec 01, 2026 09:00 AM" },
      { x: 336, y: 438, text: "0.00 USD" },
      { x: 411, y: 438, text: "5.00 USD" },
      { x: 502, y: 438, text: "95.00 USD" },
    ];

    const parsed = parseAbaStatementPdf(buildSyntheticPdf([page]));
    expect(parsed.reconciled).toBe(false);
    expect(parsed.reconciliationNote).toContain("Total money out");
  });

  test("an invalid-date row does not duplicate the previous row", () => {
    const page: SpanSpec[] = [
      ...abaHeaderSpans({
        holder: "SOKHA CHAN",
        accountNo: "010203405",
        currency: "USD",
        opening: "100.00",
        totalIn: "0.00",
        totalOut: "5.00",
        ending: "95.00",
      }),
      { x: 50, y: 438, text: "Dec 01, 2026" },
      { x: 120, y: 438, text: "PURCHASE AT BAKERY ON Dec 01, 2026 09:00 AM REF# 100FT1" },
      { x: 336, y: 438, text: "0.00 USD" },
      { x: 411, y: 438, text: "5.00 USD" },
      { x: 502, y: 438, text: "95.00 USD" },
      { x: 50, y: 480, text: "Foo 99, 2026" },
      { x: 120, y: 480, text: "BAD ROW" },
      { x: 336, y: 480, text: "0.00 USD" },
      { x: 411, y: 480, text: "1.00 USD" },
      { x: 502, y: 480, text: "94.00 USD" },
    ];

    const parsed = parseAbaStatementPdf(buildSyntheticPdf([page]));
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0].counterparty).toBe("BAKERY");
  });

  test("rejects non-PDF files, non-ABA PDFs, and aborts a FlateDecode zip bomb inside streaming decompression", () => {
    expect(() => parseAbaStatementPdf(enc("not a pdf"))).toThrow(StatementParseError);
    const nonAba = buildSyntheticPdf([[{ x: 50, y: 50, text: "Random Invoice 12345" }]]);
    expect(() => parseAbaStatementPdf(nonAba)).toThrow(/ABA Bank/);

    // 32 MB of zeroes compresses to ~32 KB; streaming inflate must abort at the 24 MB budget.
    const huge = new Uint8Array(32 * 1024 * 1024);
    const compressed = zlibSync(huge, { level: 9 });
    expect(compressed.length).toBeLessThan(100_000);
    const bomb = concatBytes([
      enc("%PDF-1.4\n"),
      enc("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"),
      enc("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"),
      enc("3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>\nendobj\n"),
      enc(`4 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`),
      compressed,
      enc("\nendstream\nendobj\n%%EOF\n"),
    ]);
    expect(() => extractPdfPages(bomb)).toThrow(PdfExtractError);
  });

  test("handles pathological CMap ranges and long digit runs quickly without DoS", () => {
    const repeatedRanges = Array.from({ length: 200 }, () => "<0000> <FFFF> <0020>").join("\n");
    const cmap = zlibSync(
      enc(`/CIDInit /ProcSet findresource begin begincmap 1 beginbfrange\n${repeatedRanges}\nendbfrange endcmap end`),
    );
    const longDigits = "1".repeat(60_000);
    const pdf = concatBytes([
      enc("%PDF-1.4\n"),
      enc("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"),
      enc(`2 0 obj\n<< /Type /Pages /Kids [${longDigits} 3 0 R] /Count 1 >>\nendobj\n`),
      enc("3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>\nendobj\n"),
      enc("4 0 obj\n<< /Type /Font /ToUnicode 5 0 R >>\nendobj\n"),
      enc(`5 0 obj\n<< /Length ${cmap.length} /Filter /FlateDecode >>\nstream\n`),
      cmap,
      enc("\nendstream\nendobj\n"),
      enc("6 0 obj\n<< /Length 25 >>\nstream\nBT (Hello) Tj ET\nendstream\nendobj\n%%EOF\n"),
    ]);

    const t0 = Date.now();
    const pages = extractPdfPages(pdf);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(pages).toHaveLength(1);
  });

  test("handles unclosed CMap markers and repeated truncated streams in linear time", () => {
    const unclosed = "beginbfchar ".repeat(40_000) + "beginbfrange " + "<0><0>[".repeat(10_000);
    const cmap = zlibSync(enc(unclosed));
    const truncated = zlibSync(new Uint8Array(1024 * 1024)).subarray(0, 120);
    const refs = Array.from({ length: 40 }, () => "6 0 R").join(" ");
    const pdf = concatBytes([
      enc("%PDF-1.4\n"),
      enc("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"),
      enc("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"),
      enc(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents [${refs}] >>\nendobj\n`),
      enc("4 0 obj\n<< /Type /Font /ToUnicode 5 0 R >>\nendobj\n"),
      enc(`5 0 obj\n<< /Length ${cmap.length} /Filter /FlateDecode >>\nstream\n`),
      cmap,
      enc("\nendstream\nendobj\n"),
      enc(`6 0 obj\n<< /Length ${truncated.length} /Filter /FlateDecode >>\nstream\n`),
      truncated,
      enc("\nendstream\nendobj\n%%EOF\n"),
    ]);

    const t0 = Date.now();
    const pages = extractPdfPages(pdf);
    expect(Date.now() - t0).toBeLessThan(500);
    expect(pages).toHaveLength(1);
  });

  test("rejects repeated cached /Contents references and scans unclosed brackets and CMap '<' in linear time", () => {
    // 1. 400 references to one 1 MB stream must trip the 24 MB content budget instead of amplifying memory/CPU.
    const oneMb = zlibSync(new Uint8Array(1024 * 1024).fill(0x20), { level: 9 });
    const manyRefs = Array.from({ length: 400 }, () => "4 0 R").join(" ");
    const amplifiedPdf = concatBytes([
      enc("%PDF-1.4\n"),
      enc("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"),
      enc("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"),
      enc(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents [${manyRefs}] >>\nendobj\n`),
      enc(`4 0 obj\n<< /Length ${oneMb.length} /Filter /FlateDecode >>\nstream\n`),
      oneMb,
      enc("\nendstream\nendobj\n%%EOF\n"),
    ]);
    expect(() => extractPdfPages(amplifiedPdf)).toThrow(PdfExtractError);

    // 2. Unclosed /Contents [ (220 KB) and 256 KB of unclosed '<' in a CMap must stay linear-time.
    const unclosedBrackets = "/Contents [".repeat(20_000);
    const unclosedHex = zlibSync(enc(`beginbfchar ${"<".repeat(250_000)} endbfchar`), { level: 9 });
    const crafted = concatBytes([
      enc("%PDF-1.4\n"),
      enc("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"),
      enc("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"),
      enc(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> ${unclosedBrackets} >>\nendobj\n`),
      enc("4 0 obj\n<< /Type /Font /ToUnicode 5 0 R >>\nendobj\n"),
      enc(`5 0 obj\n<< /Length ${unclosedHex.length} /Filter /FlateDecode >>\nstream\n`),
      unclosedHex,
      enc("\nendstream\nendobj\n%%EOF\n"),
    ]);
    const t0 = Date.now();
    const pages = extractPdfPages(crafted);
    expect(Date.now() - t0).toBeLessThan(500);
    expect(pages).toHaveLength(1);
  });

  test("requires signed amount to match alongside REF# and computes duplicateAccountIds per eligible account", () => {
    const acctA: AccountBalance = {
      accountId: "usd-a",
      userId: "u",
      name: "ABA A",
      institution: "ABA Bank",
      type: "bank",
      currency: "USD",
      icon: null,
      color: null,
      isActive: true,
      includeInNetWorth: true,
      sortOrder: 0,
      countsTowardNetWorth: true,
      currentBalance: 0,
      transactionCount: 1,
      lastActivityAt: null,
    };
    const acctB: AccountBalance = { ...acctA, accountId: "usd-b", name: "ABA B" };
    const food: Category = {
      id: "food",
      userId: "u",
      parentId: null,
      name: "Food",
      icon: null,
      color: null,
      appliesTo: ["expense"],
      isSystem: true,
      sortOrder: 0,
    };

    const drafts = buildImportDrafts(
      [
        {
          direction: "paid",
          counterparty: "SHOP FEE",
          amount: "0.50",
          currency: "USD",
          accountNumber: "010203405",
          date: "2026-12-10",
          time: "10:00",
          categoryGuess: null,
          reference: "100FTSHARE",
        },
        {
          direction: "paid",
          counterparty: "SHOP PRINCIPAL",
          amount: "5.00",
          currency: "USD",
          accountNumber: "010203405",
          date: "2026-12-10",
          time: "10:00",
          categoryGuess: null,
          reference: "100FTSHARE",
        },
      ],
      {
        accounts: [acctA, acctB],
        bankNumbers: {},
        mainAccountIds: [],
        history: [],
        categories: [food],
        ledger: [
          {
            id: "saved-principal",
            accountId: "usd-b",
            amount: -500,
            occurredAt: "2026-12-11T00:00:00.000Z",
            notes: "SHOP PRINCIPAL · REF# 100FTSHARE",
            createdVia: "statement",
          },
        ],
        timezone: "Asia/Phnom_Penh",
        now: new Date("2026-12-25T05:00:00Z"),
      },
      { preserveAllLines: true, requireKnownAccount: true },
    );

    // Fee (0.50) shares REF# with principal (5.00), so ONLY the 5.00 row matches on usd-b.
    expect(drafts[0].duplicateAccountIds).toEqual([]);
    expect(drafts[1].duplicateAccountIds).toEqual(["usd-b"]);
  });

  test("persists REF# in notes, strips it for history matching, matches whole-token REF# on re-import, and consumes each ledger match once", () => {
    const page: SpanSpec[] = [
      ...abaHeaderSpans({
        holder: "SOKHA CHAN",
        accountNo: "010203405",
        currency: "USD",
        opening: "100.00",
        totalIn: "0.00",
        totalOut: "9.40",
        ending: "90.60",
      }),
      { x: 50, y: 438, text: "Dec 01, 2026" },
      { x: 120, y: 438, text: "PURCHASE AT LUNCH SPOT ON Dec 01, 2026 04:17 PM REF# 100FT10" },
      { x: 336, y: 438, text: "0.00 USD" },
      { x: 411, y: 438, text: "3.20 USD" },
      { x: 502, y: 438, text: "96.80 USD" },
      { x: 50, y: 480, text: "Dec 01, 2026" },
      { x: 120, y: 480, text: "PURCHASE AT LUNCH SPOT ON Dec 01, 2026 04:17 PM REF# 100FT1" },
      { x: 336, y: 480, text: "0.00 USD" },
      { x: 411, y: 480, text: "3.20 USD" },
      { x: 502, y: 480, text: "93.60 USD" },
      // Two identical same-minute rows with no REF# must both be preserved.
      { x: 50, y: 520, text: "Dec 02, 2026" },
      { x: 120, y: 520, text: "PURCHASE AT SNACK STAND ON Dec 02, 2026 10:00 AM" },
      { x: 336, y: 520, text: "0.00 USD" },
      { x: 411, y: 520, text: "1.50 USD" },
      { x: 502, y: 520, text: "92.10 USD" },
      { x: 50, y: 560, text: "Dec 02, 2026" },
      { x: 120, y: 560, text: "PURCHASE AT SNACK STAND ON Dec 02, 2026 10:00 AM" },
      { x: 336, y: 560, text: "0.00 USD" },
      { x: 411, y: 560, text: "1.50 USD" },
      { x: 502, y: 560, text: "90.60 USD" },
    ];

    const parsed = parseAbaStatementPdf(buildSyntheticPdf([page]));
    expect(parsed.reconciled).toBe(true);
    expect(parsed.lines).toHaveLength(4);

    const acct: AccountBalance = {
      accountId: "usd-joint",
      userId: "u",
      name: "ABA Dollar Joint",
      institution: "ABA Bank",
      type: "bank",
      currency: "USD",
      icon: null,
      color: null,
      isActive: true,
      includeInNetWorth: true,
      sortOrder: 0,
      countsTowardNetWorth: true,
      currentBalance: 9060,
      transactionCount: 1,
      lastActivityAt: null,
    };
    const food: Category = {
      id: "food",
      userId: "u",
      parentId: null,
      name: "Food",
      icon: null,
      color: null,
      appliesTo: ["expense"],
      isSystem: true,
      sortOrder: 0,
    };

    // normalizeNote strips REF# so history matching still finds Lunch Spot.
    expect(normalizeNote("LUNCH SPOT · REF# 100FT10")).toBe("lunch spot");

    const ctx: ImportContext = {
      accounts: [acct],
      bankNumbers: { "usd-joint": "010203405" },
      mainAccountIds: [],
      history: [
        {
          type: "expense",
          amount: -320,
          currency: "USD",
          categoryId: "food",
          notes: "LUNCH SPOT · REF# 100FT99",
          accountId: "usd-joint",
          transferGroupId: null,
        },
      ],
      categories: [food],
      ledger: [
        {
          id: "t-ref-10",
          accountId: "usd-joint",
          amount: -320,
          occurredAt: "2026-12-03T15:00:00.000Z", // different day, edited note, same REF# 100FT10
          notes: "Team lunch · REF# 100FT10",
          createdVia: "statement",
        },
        {
          id: "t-snack-1",
          accountId: "usd-joint",
          amount: -150,
          occurredAt: "2026-12-02T03:00:00.000Z",
          notes: "SNACK STAND",
          createdVia: "statement",
        },
      ],
      timezone: "Asia/Phnom_Penh",
      now: new Date("2026-12-25T05:00:00Z"),
    };

    const drafts = buildImportDrafts(parsed.lines, ctx, { preserveAllLines: true, requireKnownAccount: true });
    expect(drafts).toHaveLength(4);

    // 100FT10 matched by exact whole-token REF#; 100FT1 must NOT match 100FT10!
    expect(drafts[0]).toMatchObject({
      notes: "LUNCH SPOT · REF# 100FT10",
      categoryId: "food",
      categorySource: "history",
      duplicate: true,
      include: false,
    });
    expect(drafts[1]).toMatchObject({
      notes: "LUNCH SPOT · REF# 100FT1",
      categoryId: "food",
      categorySource: "history",
      duplicate: false,
      include: true,
    });

    // Two identical SNACK STAND rows: one ledger entry consumes only the first row, leaving the second selectable.
    expect(drafts[2]).toMatchObject({ duplicate: true, include: false });
    expect(drafts[3]).toMatchObject({ duplicate: false, include: true });
  });
});
