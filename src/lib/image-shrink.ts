/**
 * Shrink a screenshot in the browser before it is uploaded, and inspect its
 * capture date when available.
 *
 * An iPhone screenshot is a 1 to 3 MB PNG, and a server action accepts 1 MB by
 * default. Scaling the long side to 1280 px cuts upload bytes and vision prompt
 * tokens roughly in half compared to 2000 px while keeping ABA Bank's text
 * sharp enough for reliable extraction.
 */

import { calendarDate, isCalendarDate } from "@/lib/calendar";
import { SCREENSHOT_MAX_BYTES } from "@/lib/domain/screenshot-import";

const MAX_SIDE = 1280;
const MAX_BYTES = SCREENSHOT_MAX_BYTES;
const MAX_CAPTURE_AGE_MS = 120 * 86_400_000;
const METADATA_SCAN_BYTES = 131_072;

/**
 * Look for an embedded EXIF or PNG creation date ("YYYY:MM:DD HH:MM:SS" or ISO)
 * in the file's header bytes before canvas re-encoding strips metadata.
 */
async function readEmbeddedCaptureDate(file: Blob): Promise<string | null> {
  try {
    const slice = file.slice(0, METADATA_SCAN_BYTES);
    const bytes = new Uint8Array(await slice.arrayBuffer());
    const text = new TextDecoder("latin1").decode(bytes);
    // EXIF DateTimeOriginal / PNG Creation Time markers.
    const exif = text.match(/\b(20\d{2}):(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) [0-2]\d:[0-5]\d:[0-5]\d\b/);
    if (exif) {
      const candidate = `${exif[1]}-${exif[2]}-${exif[3]}`;
      if (isCalendarDate(candidate)) return candidate;
    }
    const iso = text.match(/Creation Time\0(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])/);
    if (iso) {
      const candidate = `${iso[1]}-${iso[2]}-${iso[3]}`;
      if (isCalendarDate(candidate)) return candidate;
    }
  } catch {
    // Metadata reading is best effort; fall back to file.lastModified.
  }
  return null;
}

/**
 * Best-effort local capture date (YYYY-MM-DD) for a screenshot file.
 *
 * Lets the server resolve "TODAY" / "YESTERDAY" headers accurately when a
 * screenshot taken yesterday is uploaded today. Returns null when the date is
 * missing, in the future, or older than 120 days.
 */
export async function readScreenshotCaptureDate(
  file: Blob,
  timezone = "Asia/Phnom_Penh",
  now = new Date(),
): Promise<string | null> {
  const todayIso = calendarDate(now, timezone);
  const embedded = await readEmbeddedCaptureDate(file);
  if (embedded && embedded <= todayIso) {
    const embeddedMs = Date.parse(`${embedded}T00:00:00Z`);
    if (Number.isFinite(embeddedMs) && now.getTime() - embeddedMs <= MAX_CAPTURE_AGE_MS) {
      return embedded;
    }
  }

  if (typeof File !== "undefined" && file instanceof File && Number.isFinite(file.lastModified) && file.lastModified > 0) {
    const modifiedMs = file.lastModified;
    // Ignore future timestamps or very old files; also skip timestamps within 2 min of now
    // because some mobile browsers set lastModified to export time when transcoding.
    if (modifiedMs < now.getTime() - 120_000 && now.getTime() - modifiedMs <= MAX_CAPTURE_AGE_MS) {
      const modifiedIso = calendarDate(new Date(modifiedMs), timezone);
      if (modifiedIso <= todayIso) return modifiedIso;
    }
  }

  return null;
}

async function decode(file: Blob): Promise<CanvasImageSource & { width: number; height: number }> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      // Older Safari refuses some formats here; the <img> path below still reads them.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not prepare that image."))), "image/jpeg", quality);
  });
}

export async function shrinkImage(file: Blob): Promise<Blob> {
  const image = await decode(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not prepare that image.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  for (const quality of [0.8, 0.68, 0.55]) {
    const blob = await toJpeg(canvas, quality);
    if (blob.size <= MAX_BYTES) return blob;
  }
  throw new Error("That screenshot is too large. Try a smaller one.");
}
