/**
 * Reading bank screenshots with Google's Gemini, on its free tier.
 *
 * One `generateContent` call per screenshot, asking for JSON that matches a
 * schema. Google documents `generateContent` as fully supported; the newer
 * Interactions API is not needed for a single image and a single answer.
 *
 * What is sent: the screenshot, today's date and the user's category *names*.
 * Nothing from the ledger. On the free tier Google may use what it receives to
 * improve its products, which the owner accepted for this feature.
 *
 * The answer is untrusted text. Every field is checked here, amounts stay text,
 * and turning text into money happens later through the money layer.
 */

import { z } from "zod";

import { CURRENCIES } from "@/lib/money";
import type { ExtractedLine } from "@/lib/domain/screenshot-import";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
/** A thinking model reading a tall screenshot can take a while; a hung call cannot. */
const TIMEOUT_MS = 30_000;

/** A failure whose message is safe and useful to show the person importing. */
export class ScreenshotReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScreenshotReadError";
  }
}

const UNREADABLE = "Could not read this screenshot.";

export function isScreenshotImportConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

/** The JSON shape requested from the model, in the API's schema dialect. */
const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    entries: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          direction: { type: "STRING", enum: ["paid", "received"] },
          counterparty: { type: "STRING" },
          amount: { type: "STRING" },
          currency: { type: "STRING", enum: [...CURRENCIES] },
          accountNumber: { type: "STRING" },
          date: { type: "STRING" },
          time: { type: "STRING" },
          category: { type: "STRING", nullable: true },
        },
        required: ["direction", "counterparty", "amount", "currency", "accountNumber", "date", "time"],
      },
    },
  },
  required: ["entries"],
} as const;

const lineSchema = z.object({
  direction: z.enum(["paid", "received"]),
  counterparty: z.string().trim().min(1).max(120),
  amount: z.string().trim().min(1).max(24),
  currency: z.enum(CURRENCIES),
  accountNumber: z.string().transform((value) => value.replace(/\D/g, "")).pipe(z.string().regex(/^\d{6,20}$/)),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  category: z.string().trim().max(60).nullish(),
});

const answerSchema = z.object({ entries: z.array(lineSchema).max(60) });

function prompt(today: string, expense: readonly string[], income: readonly string[]): string {
  return [
    "This is a screenshot of a Cambodian bank app's list of transaction notifications (for example ABA Bank).",
    "List every transaction card that is fully visible. Skip a card cut off at the edge of the screen. Never invent one.",
    `Today's date is ${today} in Asia/Phnom_Penh. A "TODAY" header means ${today}, "YESTERDAY" the day before.`,
    "A date header such as \"17 DEC 2026\" applies to every card below it until the next header.",
    "For each card:",
    "- direction: \"paid\" when the text says \"is paid from account\", \"received\" when it says \"is received to account\".",
    "- counterparty: the card's bold title, without the words \"Received from\".",
    "- amount: the number exactly as printed, without the currency. Keep its decimal point and any thousands commas as shown.",
    "- currency: USD or KHR as printed.",
    "- accountNumber: the account number after \"account\", digits only.",
    "- date: YYYY-MM-DD from the header above the card. time: the card's time in 24-hour HH:MM.",
    `- category: for a paid card the best fit from [${expense.join(", ")}]; for a received card from [${income.join(", ")}]. Use null when none fits.`,
  ].join("\n");
}

export interface ReadScreenshotOptions {
  /** YYYY-MM-DD in Asia/Phnom_Penh, to resolve "TODAY". */
  today: string;
  expenseCategories: string[];
  incomeCategories: string[];
  /** Injected in tests. */
  fetchImpl?: typeof fetch;
  model?: string;
}

/** Every transaction the model can read on one screenshot. */
export async function readTransactionScreenshot(
  image: { data: string; mimeType: string },
  options: ReadScreenshotOptions,
): Promise<ExtractedLine[]> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ScreenshotReadError("Screenshot import is not set up on this server.");

  const model = options.model ?? (process.env.GEMINI_MODEL || DEFAULT_MODEL);
  const fetchImpl = options.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await fetchImpl(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{
          parts: [
            { inlineData: { mimeType: image.mimeType, data: image.data } },
            { text: prompt(options.today, options.expenseCategories, options.incomeCategories) },
          ],
        }],
        generationConfig: { responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new ScreenshotReadError("Could not reach the AI service. Try again.");
  }

  if (response.status === 429) {
    throw new ScreenshotReadError("The free AI limit is used up for now. Try again in a minute.");
  }
  if (!response.ok) throw new ScreenshotReadError(UNREADABLE);

  try {
    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
    const parsed = answerSchema.parse(JSON.parse(text));
    return parsed.entries.map(({ category, ...line }) => ({ ...line, categoryGuess: category ?? null }));
  } catch {
    throw new ScreenshotReadError(UNREADABLE);
  }
}
