/**
 * Pure parser for ABA Bank PDF account statements.
 *
 * Reads the visual `(x, y)` text spans from `pdf-text.ts`, extracts the
 * statement header (account number, currency, period, opening/ending balances),
 * parses every transaction row across all pages (including continuation lines
 * that wrap across a page break), and checks arithmetic reconciliation in
 * integer minor units before anything reaches the review UI.
 *
 * Pure: no I/O, no AI calls, no Supabase. Every transaction produces the same
 * `ExtractedLine` shape used by screenshot import so account matching,
 * category learning, duplicate detection, and saving stay in one pipeline.
 */

import { type CurrencyCode, type Money, money, parseAmount } from "@/lib/money";

import { extractPdfPages, PdfExtractError, type PdfPageText, type PdfTextSpan } from "./pdf-text";
import type { ExtractedLine } from "./screenshot-import";

export interface ParsedStatement {
  bank: "ABA Bank";
  accountHolder: string | null;
  accountType: string | null;
  /** Digits only, e.g. "010203405". */
  accountNumber: string;
  currency: CurrencyCode;
  /** YYYY-MM-DD when printed in the statement header. */
  periodFrom: string | null;
  /** YYYY-MM-DD when printed in the statement header. */
  periodTo: string | null;
  openingBalance: Money | null;
  totalMoneyIn: Money | null;
  totalMoneyOut: Money | null;
  endingBalance: Money | null;
  /** Sum of parsed inflows in integer minor units. */
  parsedMoneyIn: Money;
  /** Sum of parsed outflows in integer minor units. */
  parsedMoneyOut: Money;
  /** True only when statement summary figures were found and agree with every parsed row. */
  reconciled: boolean;
  reconciliationNote: string | null;
  lines: ExtractedLine[];
}

export class StatementParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StatementParseError";
  }
}

const MONTHS: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

const ROW_Y_TOLERANCE = 3;
const DATE_RE = /^([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})$/;
const STRICT_MONEY_CELL_RE = /^([+-])?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s+(USD|KHR)$/;
const MAX_REF_LENGTH = 60;

interface VisualRow {
  y: number;
  spans: PdfTextSpan[];
}

function groupIntoRows(spans: readonly PdfTextSpan[]): VisualRow[] {
  const sorted = [...spans].sort((a, b) => (Math.abs(a.y - b.y) <= ROW_Y_TOLERANCE ? a.x - b.x : a.y - b.y));
  const rows: VisualRow[] = [];

  for (const span of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(span.y - last.y) <= ROW_Y_TOLERANCE) {
      last.spans.push(span);
    } else {
      rows.push({ y: span.y, spans: [span] });
    }
  }

  for (const row of rows) {
    row.spans.sort((a, b) => a.x - b.x);
  }
  return rows;
}

function parseMonthDayYear(text: string): string | null {
  const match = text.trim().match(DATE_RE);
  if (!match) return null;
  const month = MONTHS[match[1].toLowerCase()];
  if (!month) return null;
  const day = Number(match[2]);
  const year = Number(match[3]);
  if (day < 1 || day > 31 || year < 2000 || year > 2100) return null;
  return `${year}-${month}-${String(day).padStart(2, "0")}`;
}

function to24Hour(hourText: string, minuteText: string, meridiem: string): string | null {
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return null;
  let h = hour % 12;
  if (meridiem.toUpperCase() === "PM") h += 12;
  return `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function parseMoneyCell(text: string): { sign: "+" | "-" | null; amountText: string; currency: CurrencyCode; value: Money } | null {
  const match = text.trim().match(STRICT_MONEY_CELL_RE);
  if (!match) return null;
  const sign = match[1] === "+" || match[1] === "-" ? match[1] : null;
  const amountText = match[2];
  const currency = match[3] as CurrencyCode;
  try {
    const value = parseAmount(amountText, currency);
    return { sign, amountText, currency, value };
  } catch {
    return null;
  }
}

function parseSummaryMoney(text: string, expectedCurrency: CurrencyCode): Money | null {
  const parsed = parseMoneyCell(text);
  if (!parsed || parsed.currency !== expectedCurrency) return null;
  return parsed.sign === "-" ? money(-parsed.value.minor, expectedCurrency) : parsed.value;
}

/** Read a label-value pair sitting on the same visual row in the page 1 header. */
function findHeaderValue(rows: readonly VisualRow[], label: string): string | null {
  const target = label.toLowerCase();
  for (const row of rows) {
    for (let i = 0; i < row.spans.length; i += 1) {
      const span = row.spans[i];
      if (span.text.trim().toLowerCase() === target) {
        const right = row.spans
          .slice(i + 1)
          .filter((other) => other.x > span.x + 10)
          .map((other) => other.text.trim())
          .join(" ")
          .trim();
        if (right) return right;
      }
      if (span.text.trim().toLowerCase().startsWith(`${target} `)) {
        const inline = span.text.trim().slice(label.length).trim();
        if (inline) return inline;
      }
    }
  }
  return null;
}

interface StatementHeader {
  accountHolder: string | null;
  accountType: string | null;
  accountNumber: string;
  currency: CurrencyCode;
  periodFrom: string | null;
  periodTo: string | null;
  openingBalance: Money | null;
  totalMoneyIn: Money | null;
  totalMoneyOut: Money | null;
  endingBalance: Money | null;
}

function parseHeader(firstPage: PdfPageText): StatementHeader {
  const allText = firstPage.spans.map((s) => s.text).join("\n");
  if (!/ACCOUNT\s+STATEMENT/i.test(allText) || !/(ABA\s+BANK|ABAAKHPP|Advanced Bank of Asia|verify\.ababank\.com)/i.test(allText)) {
    throw new StatementParseError("Only ABA Bank PDF account statements are supported right now.");
  }

  const rows = groupIntoRows(firstPage.spans);

  const rawAccountNo =
    findHeaderValue(rows, "Account No.") ??
    findHeaderValue(rows, "Account number:") ??
    allText.match(/Account\s+(?:No\.|number:)\s*([\d\s]{6,25})/i)?.[1] ??
    "";
  const accountNumber = rawAccountNo.replace(/\D/g, "");
  if (!/^\d{6,20}$/.test(accountNumber)) {
    throw new StatementParseError("Could not find the bank account number on this statement.");
  }

  const rawCurrency =
    findHeaderValue(rows, "Account Currency") ??
    allText.match(/Account\s+Currency\s+(USD|KHR)/i)?.[1] ??
    "";
  const currencyCandidate = rawCurrency.trim().toUpperCase();
  if (currencyCandidate !== "USD" && currencyCandidate !== "KHR") {
    throw new StatementParseError(`Unsupported statement currency "${rawCurrency || "unknown"}". Only USD and KHR are supported.`);
  }
  const currency: CurrencyCode = currencyCandidate;

  let periodFrom: string | null = null;
  let periodTo: string | null = null;
  const periodMatch = allText.match(/For\s+period:\s*([A-Za-z]{3}\s+\d{1,2},\s*\d{4})\s*[^A-Za-z0-9]+\s*([A-Za-z]{3}\s+\d{1,2},\s*\d{4})/i);
  if (periodMatch) {
    periodFrom = parseMonthDayYear(periodMatch[1]);
    periodTo = parseMonthDayYear(periodMatch[2]);
  }

  const openingRaw = findHeaderValue(rows, "Opening Balance");
  const inRaw = findHeaderValue(rows, "Total Money In");
  const outRaw = findHeaderValue(rows, "Total Money Out");
  const endingRaw = findHeaderValue(rows, "Ending Balance");

  const openingBalance = openingRaw ? parseSummaryMoney(openingRaw, currency) : null;
  const totalMoneyIn = inRaw ? parseMoneyCell(inRaw)?.value ?? null : null;
  const totalMoneyOut = outRaw ? parseMoneyCell(outRaw)?.value ?? null : null;
  const endingBalance = endingRaw ? parseSummaryMoney(endingRaw, currency) : null;

  return {
    accountHolder: findHeaderValue(rows, "Account Holder Name"),
    accountType: findHeaderValue(rows, "Account Type"),
    accountNumber,
    currency,
    periodFrom,
    periodTo,
    openingBalance,
    totalMoneyIn,
    totalMoneyOut,
    endingBalance,
  };
}

interface RawStatementRow {
  rowDate: string;
  detailsParts: string[];
  moneyIn: { amountText: string; value: Money };
  moneyOut: { amountText: string; value: Money };
  balance: Money;
}

interface TableColumns {
  dateMaxX: number;
  detailsMinX: number;
  moneyOutX: number;
}

function findTableHeader(rows: readonly VisualRow[]): { rowIndex: number; columns: TableColumns } | null {
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const dateSpan = row.spans.find((s) => s.text.trim() === "Date");
    const detailsSpan = row.spans.find((s) => s.text.trim() === "Transaction Details");
    const inSpan = row.spans.find((s) => s.text.trim() === "Money In");
    const outSpan = row.spans.find((s) => s.text.trim() === "Money Out");
    const balSpan = row.spans.find((s) => s.text.trim() === "Balance");
    if (dateSpan && detailsSpan && inSpan && outSpan && balSpan) {
      return {
        rowIndex: i,
        columns: {
          dateMaxX: (dateSpan.x + detailsSpan.x) / 2,
          detailsMinX: detailsSpan.x - 10,
          moneyOutX: outSpan.x,
        },
      };
    }
  }
  return null;
}

/**
 * Distinguish true page footers and table-closing summary rows from transaction
 * detail continuation lines (which sit in the details column at x >= detailsMinX).
 */
function classifyRowBoundary(
  row: VisualRow,
  columns: TableColumns,
  pageHeight: number,
): "none" | "page-footer" | "table-end" {
  const first = row.spans[0];
  if (!first) return "none";

  const joined = row.spans.map((s) => s.text.trim()).join(" ");
  const inLeftMargin = first.x < columns.detailsMinX;

  if (inLeftMargin) {
    if (/^(Ending Balance|Total)\b/i.test(first.text.trim())) {
      return "table-end";
    }
    if (/^(The Ending Balance does not reflect|DISCLAIMER:)/i.test(joined)) {
      return "table-end";
    }
    if (/^Advanced Bank of Asia\b/i.test(joined)) {
      return "page-footer";
    }
  }

  // Page footer region near the bottom margin (e.g. bank contact + "Page N").
  if (row.y >= pageHeight - 60) {
    if (/^Page\s+\d+$/i.test(joined) || /Advanced Bank of Asia|verify\.ababank\.com|DISCLAIMER:/i.test(joined)) {
      return "page-footer";
    }
  }

  return "none";
}

function extractRawRows(pages: readonly PdfPageText[], currency: CurrencyCode): RawStatementRow[] {
  const rawRows: RawStatementRow[] = [];
  // Keep `current` across pages so a long description wrapping past a page break
  // attaches its trailing lines (REF#, timestamp) to the row that started it.
  let current: RawStatementRow | null = null;
  let tableEnded = false;

  for (const page of pages) {
    if (tableEnded) break;
    const visualRows = groupIntoRows(page.spans);
    const header = findTableHeader(visualRows);
    if (!header) continue;

    const { columns } = header;

    for (let i = header.rowIndex + 1; i < visualRows.length; i += 1) {
      const row = visualRows[i];
      const boundary = classifyRowBoundary(row, columns, page.height);
      if (boundary === "table-end") {
        if (current) {
          rawRows.push(current);
          current = null;
        }
        tableEnded = true;
        break;
      }
      if (boundary === "page-footer") {
        // Leave `current` open so continuation lines at the top of the next page attach.
        break;
      }

      const dateSpan = row.spans.find((s) => s.x < columns.dateMaxX && DATE_RE.test(s.text.trim()));
      const moneyCells = row.spans
        .filter((s) => s.x >= columns.detailsMinX + 140 && STRICT_MONEY_CELL_RE.test(s.text.trim()))
        .map((s) => ({ span: s, parsed: parseMoneyCell(s.text) }))
        .filter((item): item is { span: PdfTextSpan; parsed: NonNullable<ReturnType<typeof parseMoneyCell>> } =>
          item.parsed !== null && item.parsed.currency === currency,
        );

      if (dateSpan && moneyCells.length >= 3) {
        if (current) {
          rawRows.push(current);
          current = null;
        }
        const parsedDate = parseMonthDayYear(dateSpan.text);
        if (!parsedDate) continue;

        moneyCells.sort((a, b) => a.span.x - b.span.x);
        const inCell = moneyCells[0];
        const outCell = moneyCells[1];
        const balCell = moneyCells[moneyCells.length - 1];

        const detailSpans = row.spans.filter(
          (s) => s.x >= columns.detailsMinX && s.x < inCell.span.x - 5,
        );
        current = {
          rowDate: parsedDate,
          detailsParts: detailSpans.map((s) => s.text.trim()).filter(Boolean),
          moneyIn: { amountText: inCell.parsed.amountText, value: inCell.parsed.value },
          moneyOut: { amountText: outCell.parsed.amountText, value: outCell.parsed.value },
          balance: balCell.parsed.sign === "-" ? money(-balCell.parsed.value.minor, currency) : balCell.parsed.value,
        };
      } else if (current) {
        const continuation = row.spans
          .filter((s) => s.x >= columns.detailsMinX && s.x <= columns.moneyOutX)
          .map((s) => s.text.trim())
          .filter(Boolean);
        if (continuation.length > 0) {
          current.detailsParts.push(...continuation);
        }
      }
    }
  }

  if (current) {
    rawRows.push(current);
  }

  return rawRows;
}

/** Extract clean counterparty, timestamp, and bank reference from ABA details text. */
function parseTransactionDetails(
  details: string,
  fallbackDate: string,
): { counterparty: string; date: string; time: string; reference?: string } {
  const compact = details.replace(/\s+/g, " ").trim();

  let date = fallbackDate;
  // Default to start of day (00:00) when no clock time is printed (e.g. card settlements)
  // so a same-day posting imported before noon is never rejected as being in the future.
  let time = "00:00";
  const tsMatch = compact.match(/\bON\s+([A-Za-z]{3}\s+\d{1,2},\s*\d{4})\s+(\d{1,2}):(\d{2})\s*([AP]M)\b/i);
  if (tsMatch) {
    const parsedDate = parseMonthDayYear(tsMatch[1]);
    const parsedTime = to24Hour(tsMatch[2], tsMatch[3], tsMatch[4]);
    if (parsedDate) date = parsedDate;
    if (parsedTime) time = parsedTime;
  }

  const refMatch = compact.match(/\b(?:REF#|RRN#)\s*([A-Z0-9-]+)/i);
  const reference = refMatch?.[1]?.slice(0, MAX_REF_LENGTH);

  const counterparty = extractCounterparty(compact);
  return { counterparty, date, time, ...(reference ? { reference } : {}) };
}

function extractCounterparty(compact: string): string {
  let raw: string | null = null;

  const purchase = compact.match(/^PURCHASE\s+AT\s+(.+?)(?:\s+ON\s+(?:[A-Za-z]{3}\s+\d{1,2},\s*\d{4}|CAMBODIA\s+TIME)|\s+BY\s+.+?\s+CARD#|\s+PURCHASE#|\s+ORIGINAL\s+AMOUNT|\s+REF#|$)/i);
  if (purchase) {
    raw = purchase[1];
    if (/\bCARD#/i.test(compact) && raw.includes(",")) {
      raw = raw.split(",")[0];
    }
  }

  if (!raw) {
    const transferred = compact.match(/^FUNDS\s+TRANSFERRED\s+TO\s+(.+?)(?:\s+ORIGINAL\s+AMOUNT|\s+REF#|\s+ON\s+[A-Za-z]{3}\s+\d{1,2},|$)/i);
    if (transferred) {
      raw = transferred[1].replace(/\s+\(?\d[\d\s]{5,20}\)?\s*$/, "");
    }
  }

  if (!raw) {
    const received = compact.match(/^FUNDS\s+RECEIVED\s+FROM\s+(.+?)(?:\s+ORIGINAL\s+AMOUNT|\s+REF#|\s+ON\s+[A-Za-z]{3}\s+\d{1,2},|$)/i);
    if (received) {
      raw = received[1].replace(/\s*\(\s*[\d\s]{6,22}\s*\)\s*$/, "").replace(/\s+\d{6,20}\s*$/, "");
    }
  }

  if (!raw) {
    const paymentTo = compact.match(/^PAYMENT\s+TO\s+(.+?)(?:\s+ORIGINAL\s+AMOUNT|\s+REF#|\s+EXT#|\s+ON\s+[A-Za-z]{3}\s+\d{1,2},|$)/i);
    if (paymentTo) {
      raw = paymentTo[1].replace(/\s+\d{5,20}\s*$/, "");
    }
  }

  if (!raw) {
    const paymentFrom = compact.match(/^PAYMENT\s+FROM\s+(.+?)(?:\s+BANK\s+|\s+ORIGINAL\s+AMOUNT|\s+REF#|$)/i);
    if (paymentFrom) {
      raw = paymentFrom[1].replace(/\s+\(?\d[\d\s]{5,22}\)?\s*$/, "");
    }
  }

  if (!raw) {
    raw = compact.split(/\s+(?:ORIGINAL\s+AMOUNT|ON\s+[A-Za-z]{3}\s+\d{1,2},|REF#|PURCHASE#|BAKONG#|EXT#|REMARK:)/i)[0] ?? compact;
  }

  const cleaned = raw.replace(/\s+/g, " ").trim();
  return (cleaned || "Bank transaction").slice(0, 120);
}

/** Parse an ABA Bank PDF account statement into verified lines and summary totals. */
export function parseAbaStatementPdf(bytes: Uint8Array): ParsedStatement {
  let pages: PdfPageText[];
  try {
    pages = extractPdfPages(bytes);
  } catch (error) {
    if (error instanceof PdfExtractError) throw new StatementParseError(error.message);
    throw new StatementParseError("Could not read this PDF statement.");
  }

  const header = parseHeader(pages[0]);
  const rawRows = extractRawRows(pages, header.currency);
  if (rawRows.length === 0) {
    throw new StatementParseError("No transactions were found in this statement.");
  }

  let inMinor = 0;
  let outMinor = 0;
  let runningExpected = header.openingBalance ? header.openingBalance.minor : null;
  let balanceDrift = false;
  const lines: ExtractedLine[] = [];

  for (const row of rawRows) {
    const rowIn = row.moneyIn.value.minor;
    const rowOut = row.moneyOut.value.minor;
    if ((rowIn > 0 && rowOut > 0) || (rowIn === 0 && rowOut === 0)) {
      throw new StatementParseError("A row on this statement had an unexpected amount shape.");
    }

    inMinor += rowIn;
    outMinor += rowOut;
    if (runningExpected !== null) {
      runningExpected = runningExpected + rowIn - rowOut;
      if (runningExpected !== row.balance.minor) balanceDrift = true;
    }

    const detailsText = row.detailsParts.join(" ");
    const parsedDetails = parseTransactionDetails(detailsText, row.rowDate);
    const direction: "paid" | "received" = rowOut > 0 ? "paid" : "received";
    const amount = rowOut > 0 ? row.moneyOut.amountText : row.moneyIn.amountText;

    lines.push({
      direction,
      counterparty: parsedDetails.counterparty,
      amount,
      currency: header.currency,
      accountNumber: header.accountNumber,
      date: parsedDetails.date,
      time: parsedDetails.time,
      dateHeader: "explicit",
      categoryGuess: null,
      ...(parsedDetails.reference ? { reference: parsedDetails.reference } : {}),
    });
  }

  const parsedMoneyIn = money(inMinor, header.currency);
  const parsedMoneyOut = money(outMinor, header.currency);

  const hasBalanceSummary = header.openingBalance !== null && header.endingBalance !== null;
  const hasFlowSummary = header.totalMoneyIn !== null && header.totalMoneyOut !== null;
  const notes: string[] = [];

  if (!hasBalanceSummary && !hasFlowSummary) {
    notes.push("Could not verify totals because the statement summary was missing.");
  }
  if (header.totalMoneyIn && parsedMoneyIn.minor !== header.totalMoneyIn.minor) {
    notes.push("Total money in does not match the statement summary.");
  }
  if (header.totalMoneyOut && parsedMoneyOut.minor !== header.totalMoneyOut.minor) {
    notes.push("Total money out does not match the statement summary.");
  }
  if (header.openingBalance && header.endingBalance) {
    const computedEnding = header.openingBalance.minor + inMinor - outMinor;
    if (computedEnding !== header.endingBalance.minor) {
      notes.push("Opening and ending balances do not match the parsed rows.");
    }
  }
  if (balanceDrift) {
    notes.push("One or more running balances differed from the statement.");
  }

  return {
    bank: "ABA Bank",
    accountHolder: header.accountHolder,
    accountType: header.accountType,
    accountNumber: header.accountNumber,
    currency: header.currency,
    periodFrom: header.periodFrom,
    periodTo: header.periodTo,
    openingBalance: header.openingBalance,
    totalMoneyIn: header.totalMoneyIn,
    totalMoneyOut: header.totalMoneyOut,
    endingBalance: header.endingBalance,
    parsedMoneyIn,
    parsedMoneyOut,
    reconciled: (hasBalanceSummary || hasFlowSummary) && notes.length === 0,
    reconciliationNote: notes.length > 0 ? notes.join(" ") : null,
    lines,
  };
}
