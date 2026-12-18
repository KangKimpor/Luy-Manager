/**
 * Shrink a screenshot in the browser before it is uploaded.
 *
 * An iPhone screenshot is a 1 to 3 MB PNG, and a server action accepts 1 MB by
 * default. A JPEG with its long side at 2000 px keeps the bank's small print
 * legible to the model at a few hundred kilobytes.
 */

import { SCREENSHOT_MAX_BYTES } from "@/lib/domain/screenshot-import";

const MAX_SIDE = 2000;
const MAX_BYTES = SCREENSHOT_MAX_BYTES;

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

  for (const quality of [0.85, 0.7, 0.55]) {
    const blob = await toJpeg(canvas, quality);
    if (blob.size <= MAX_BYTES) return blob;
  }
  throw new Error("That screenshot is too large. Try a smaller one.");
}
