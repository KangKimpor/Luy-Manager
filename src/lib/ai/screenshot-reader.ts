/**
 * Reading bank screenshots with a free vision model on Groq.
 *
 * One OpenAI-style chat completion per screenshot, with a strict JSON schema so
 * the answer is constrained to the shape below. Groq's free plan needs no card;
 * it does not keep requests by default, and its 30-day abuse logging can be
 * switched off under Data Controls in the Groq console.
 *
 * What is sent: the screenshot, today's date and the user's category *names*.
 * Nothing from the ledger.
 *
 * The answer is untrusted text. Every field is checked here, amounts stay text,
 * and turning text into money happens later through the money layer.
 */

import { z } from "zod";

import { shiftCalendarDate } from "@/lib/calendar";
import { CURRENCIES } from "@/lib/money";
import type { ExtractedLine } from "@/lib/domain/screenshot-import";

const DEFAULT_MODEL = "qwen/qwen3.8-27b";
const ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
/** A model reading a tall screenshot can take a while; a hung call cannot. */
const TIMEOUT_MS = 30_000;
/** The free plan counts output tokens per minute; a short pause is worth waiting out once. */
const MAX_RETRY_WAIT_S = 25;

/** A failure whose message is safe and useful to show the person importing. */
export class ScreenshotReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScreenshotReadError";
  }
}

const UNREADABLE = "Could not read this screenshot.";
const LIMITED = "The free AI limit is used up for now. Try again later.";

export function isScreenshotImportConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY);
}

/**
 * Normalize a printed clock time into 24-hour HH:MM.
 *
 * Accepting 12-hour strings (e.g. "7:43 PM") here lets the vision model
 * transcribe the clock verbatim instead of doing AM/PM arithmetic in its head,
 * which cuts errors when reasoning effort is set to "none" for speed.
 */
export function normalizeClockTime(raw: string): string | null {
  const trimmed = raw.trim();
  const h24 = trimmed.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (h24) {
    return `${h24[1].padStart(2, "0")}:${h24[2]}`;
  }
  const h12 = trimmed.match(/^(1[0-2]|0?[1-9]):([0-5]\d)\s*(AM|PM)$/i);
  if (h12) {
    let hours = Number(h12[1]) % 12;
    if (h12[3].toUpperCase() === "PM") hours += 12;
    return `${String(hours).padStart(2, "0")}:${h12[2]}`;
  }
  return null;
}

/**
 * The JSON shape requested from the model. Strict mode wants every property
 * required and no extras, so "no category" is an empty string, not a null.
 */
const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    entries: {
      type: "array",
      items: {
        type: "object",
        properties: {
          direction: { type: "string", enum: ["paid", "received"] },
          counterparty: { type: "string" },
          amount: { type: "string" },
          currency: { type: "string", enum: [...CURRENCIES] },
          accountNumber: { type: "string" },
          date: { type: "string" },
          time: { type: "string" },
          dateHeader: { type: "string", enum: ["today", "yesterday", "explicit"] },
          category: { type: "string" },
        },
        required: [
          "direction",
          "counterparty",
          "amount",
          "currency",
          "accountNumber",
          "date",
          "time",
          "dateHeader",
          "category",
        ],
        additionalProperties: false,
      },
    },
  },
  required: ["entries"],
  additionalProperties: false,
} as const;

const lineSchema = z.object({
  direction: z.enum(["paid", "received"]),
  counterparty: z.string().trim().min(1).max(120),
  amount: z.string().trim().min(1).max(24),
  currency: z.enum(CURRENCIES),
  accountNumber: z.string().transform((value) => value.replace(/\D/g, "")).pipe(z.string().regex(/^\d{6,20}$/)),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().transform((value) => normalizeClockTime(value) ?? "").pipe(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)),
  dateHeader: z.enum(["today", "yesterday", "explicit"]).optional(),
  category: z.string().trim().max(60).nullish(),
});

const answerSchema = z.object({ entries: z.array(lineSchema).max(60) });

function safeYesterday(referenceDate: string): string {
  try {
    return shiftCalendarDate(referenceDate, -1);
  } catch {
    return referenceDate;
  }
}

function prompt(referenceDate: string, expense: readonly string[], income: readonly string[]): string {
  const yesterday = safeYesterday(referenceDate);
  return [
    "This is a screenshot of a Cambodian bank app's list of transaction notifications (for example ABA Bank).",
    "List every transaction card that is fully visible. Skip a card cut off at the edge of the screen. Never invent one.",
    `Reference date: ${referenceDate} in Asia/Phnom_Penh. A "TODAY" header means ${referenceDate} (dateHeader: "today"), "YESTERDAY" means ${yesterday} (dateHeader: "yesterday").`,
    "An explicit date header such as \"17 DEC 2026\" applies to every card below it until the next header (dateHeader: \"explicit\").",
    "For each card:",
    "- direction: \"paid\" when the text says \"is paid from account\", \"received\" when it says \"is received to account\".",
    "- counterparty: the card's bold title, without the words \"Received from\".",
    "- amount: the number exactly as printed, without the currency. Keep its decimal point and any thousands commas as shown.",
    "- currency: USD or KHR as printed.",
    "- accountNumber: the account number after \"account\", digits only.",
    "- date: YYYY-MM-DD from the header above the card. dateHeader: \"today\", \"yesterday\", or \"explicit\".",
    "- time: the card's time exactly as printed (HH:MM or h:mm AM/PM).",
    `- category: for a paid card the best fit from [${expense.join(", ")}]; for a received card from [${income.join(", ")}]. Use an empty string when none fits.`,
    "Answer with JSON only.",
  ].join("\n");
}

export interface ReadScreenshotOptions {
  /** YYYY-MM-DD in Asia/Phnom_Penh, to resolve "TODAY" (the screenshot's date when known, else today). */
  today: string;
  expenseCategories: string[];
  incomeCategories: string[];
  /** Injected in tests. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  model?: string;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Seconds the API asked us to wait, or null when it did not say. */
function retryAfter(response: Response): number | null {
  const seconds = Number(response.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

/** Every transaction the model can read on one screenshot. */
export async function readTransactionScreenshot(
  image: { data: string; mimeType: string },
  options: ReadScreenshotOptions,
): Promise<ExtractedLine[]> {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new ScreenshotReadError("Screenshot import is not set up on this server.");

  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? wait;
  const model = options.model ?? (process.env.GROQ_MODEL || DEFAULT_MODEL);
  const body = JSON.stringify({
    model,
    messages: [{
      role: "user",
      content: [
        { type: "text", text: prompt(options.today, options.expenseCategories, options.incomeCategories) },
        { type: "image_url", image_url: { url: `data:${image.mimeType};base64,${image.data}` } },
      ],
    }],
    response_format: { type: "json_schema", json_schema: { name: "bank_screenshot", strict: true, schema: RESPONSE_SCHEMA } },
    // Skip reasoning tokens on Qwen models so extraction stays fast and under the free OTPM cap.
    ...(model.startsWith("qwen/") ? { reasoning_effort: "none" } : {}),
    temperature: 0,
  });

  const send = async (): Promise<Response> => {
    try {
      return await fetchImpl(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
    } catch {
      throw new ScreenshotReadError("Could not reach the AI service. Try again.");
    }
  };

  let response = await send();
  if (response.status === 429) {
    const seconds = retryAfter(response);
    if (seconds === null || seconds > MAX_RETRY_WAIT_S) throw new ScreenshotReadError(LIMITED);
    await sleep(seconds * 1000);
    response = await send();
    if (response.status === 429) throw new ScreenshotReadError(LIMITED);
  }
  if (!response.ok) throw new ScreenshotReadError(UNREADABLE);

  try {
    const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string | null } }> };
    const text = payload.choices?.[0]?.message?.content ?? "";
    const parsed = answerSchema.parse(JSON.parse(text));
    return parsed.entries.map(({ category, dateHeader, ...line }) => ({
      ...line,
      ...(dateHeader ? { dateHeader } : {}),
      categoryGuess: category ? category : null,
    }));
  } catch {
    throw new ScreenshotReadError(UNREADABLE);
  }
}
