/**
 * Pure PDF text extraction for bank statements.
 *
 * Uses `fflate` streaming decompression (`Unzlib` / `Inflate`) so a zip bomb
 * aborts inside `ondata` as soon as the inflated byte budget is exceeded,
 * rather than allocating the full uncompressed payload first. Parses ToUnicode
 * CMaps with bounded entry counts, walks `/Pages` in reading order, and
 * projects text fragments into top-down `(x, y)` page coordinates.
 *
 * Pure and dependency-free beyond `fflate`, so it runs identically in Node,
 * server actions, and unit tests without native canvas or worker files.
 */

import { Inflate, Unzlib } from "fflate";

/** Keep below Vercel's ~4.5 MB request body ceiling so uploads fail cleanly. */
export const PDF_MAX_BYTES = 4 * 1024 * 1024;
const MAX_INFLATED_BYTES = 24 * 1024 * 1024;
const INFLATE_CHUNK_BYTES = 16 * 1024;
const MAX_PAGES = 200;
const MAX_CMAP_SOURCE_BYTES = 256 * 1024;
const MAX_CMAP_ENTRIES = 16_384;
const MAX_STREAM_TOKENS = 200_000;

export interface PdfTextSpan {
  /** 1-based page number. */
  page: number;
  /** Visual horizontal coordinate in PDF points, left-to-right. */
  x: number;
  /** Visual vertical coordinate in PDF points, top-to-bottom. */
  y: number;
  text: string;
}

export interface PdfPageText {
  page: number;
  /** Page height in PDF points from /MediaBox (defaults to A4 842). */
  height: number;
  spans: PdfTextSpan[];
}

export class PdfExtractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfExtractError";
  }
}

interface PdfObject {
  id: number;
  dict: string;
  body: string;
  streamRaw: Uint8Array | null;
}

interface CMap {
  /** Maps integer code (1-byte or 2-byte) to decoded Unicode string. */
  map: Map<number, string>;
  /** Byte width per character code (1 or 2). */
  byteWidth: 1 | 2;
}

type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function multiplyMatrix(a: Matrix, b: Matrix): Matrix {
  // Standard PDF row-vector matrix product: [x y 1] * b * a
  return [
    b[0] * a[0] + b[1] * a[2],
    b[0] * a[1] + b[1] * a[3],
    b[2] * a[0] + b[3] * a[2],
    b[2] * a[1] + b[3] * a[3],
    b[4] * a[0] + b[5] * a[2] + a[4],
    b[4] * a[1] + b[5] * a[3] + a[5],
  ];
}

function bytesToLatin1(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let out = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return out;
}

function concatBytes(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function decodeAsciiHex(raw: Uint8Array, budget: { remaining: number }): Uint8Array {
  const hex = bytesToLatin1(raw).replace(/[^0-9a-fA-F]/g, "");
  const byteLength = Math.ceil(hex.length / 2);
  budget.remaining -= byteLength;
  if (budget.remaining < 0) {
    throw new PdfExtractError("This PDF is too large to read.");
  }
  const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
  const out = new Uint8Array(byteLength);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function parseFilters(dict: string): string[] {
  const arr = dict.match(/\/Filter\s*\[([^\]]{1,200})\]/);
  if (arr) {
    return [...arr[1].matchAll(/\/([A-Za-z0-9]{1,32})/g)].map((m) => m[1]);
  }
  const single = dict.match(/\/Filter\s*\/([A-Za-z0-9]{1,32})/);
  return single ? [single[1]] : [];
}

function isImageObject(dict: string): boolean {
  return /\/Subtype\s*\/Image(?![A-Za-z0-9])/.test(dict);
}

/**
 * Streaming FlateDecode with immediate abort on budget overflow.
 *
 * Feeding small slices lets `ondata` throw as soon as decompressed output
 * crosses `budget.remaining`, preventing a small compressed bomb from
 * allocating hundreds of megabytes before a post-hoc length check runs.
 */
function streamFlateDecode(
  input: Uint8Array,
  budget: { remaining: number },
  rawDeflate: boolean,
): Uint8Array | null {
  const chunks: Uint8Array[] = [];
  let total = 0;
  let overflow = false;
  let failed = false;

  const decoder = rawDeflate ? new Inflate() : new Unzlib();
  decoder.ondata = (chunk) => {
    if (overflow) return;
    budget.remaining -= chunk.length;
    if (budget.remaining < 0) {
      overflow = true;
      return;
    }
    chunks.push(chunk);
    total += chunk.length;
  };

  try {
    for (let offset = 0; offset < input.length; offset += INFLATE_CHUNK_BYTES) {
      const end = Math.min(offset + INFLATE_CHUNK_BYTES, input.length);
      const isFinal = end === input.length;
      decoder.push(input.subarray(offset, end), isFinal);
      if (overflow) {
        throw new PdfExtractError("This PDF is too large to read.");
      }
    }
    if (input.length === 0) {
      decoder.push(new Uint8Array(0), true);
    }
  } catch (error) {
    if (error instanceof PdfExtractError) throw error;
    failed = true;
  }

  if (overflow) throw new PdfExtractError("This PDF is too large to read.");
  if (failed) return null;
  return concatBytes(chunks, total);
}

/**
 * Parse indirect objects while respecting stream byte lengths so binary data
 * containing "endobj" never splits an object prematurely.
 */
function parseObjects(bytes: Uint8Array): Map<number, PdfObject> {
  const text = bytesToLatin1(bytes);
  const objects = new Map<number, PdfObject>();
  // Bounded digit runs avoid quadratic backtracking on long numeric sequences.
  const objHeader = /(?:^|[\r\n\s])(\d{1,10})\s+(\d{1,5})\s+obj(?=[\s<\[(\/%])/g;

  let cursor = 0;
  while (cursor < text.length) {
    objHeader.lastIndex = cursor;
    const match = objHeader.exec(text);
    if (!match) break;

    const id = Number(match[1]);
    const objKeywordPos = text.indexOf("obj", match.index);
    const bodyStart = objKeywordPos + 3;
    const endobjPos = text.indexOf("endobj", bodyStart);
    if (endobjPos === -1) break;

    const streamKeyword = findStreamStart(text, bodyStart, endobjPos);
    if (streamKeyword !== -1) {
      const dictPart = text.slice(bodyStart, streamKeyword).trim();
      let dataStart = streamKeyword + 6;
      if (text[dataStart] === "\r" && text[dataStart + 1] === "\n") dataStart += 2;
      else if (text[dataStart] === "\n" || text[dataStart] === "\r") dataStart += 1;

      const lengthMatch = dictPart.match(/\/Length\s+(\d{1,10})(?!\s+\d{1,5}\s+R)/);
      let dataEnd = -1;
      if (lengthMatch) {
        const declared = Number(lengthMatch[1]);
        const candidateEnd = dataStart + declared;
        if (candidateEnd <= bytes.length) {
          const after = text.slice(candidateEnd, candidateEnd + 32);
          if (/^[\r\n\s]*endstream/.test(after)) {
            dataEnd = candidateEnd;
          }
        }
      }
      if (dataEnd === -1) {
        dataEnd = text.indexOf("endstream", dataStart);
      }
      if (dataEnd === -1) break;

      const realEndobj = text.indexOf("endobj", dataEnd + 9);
      const nextCursor = realEndobj === -1 ? dataEnd + 9 : realEndobj + 6;

      let trimmedEnd = dataEnd;
      if (!lengthMatch) {
        while (trimmedEnd > dataStart && (bytes[trimmedEnd - 1] === 0x0a || bytes[trimmedEnd - 1] === 0x0d)) {
          trimmedEnd -= 1;
        }
      }

      objects.set(id, {
        id,
        dict: dictPart,
        body: dictPart,
        streamRaw: bytes.subarray(dataStart, trimmedEnd),
      });
      cursor = nextCursor;
    } else {
      const body = text.slice(bodyStart, endobjPos).trim();
      objects.set(id, {
        id,
        dict: body,
        body,
        streamRaw: null,
      });
      cursor = endobjPos + 6;
    }
  }

  return objects;
}

/** Find a standalone `stream` keyword preceded by `>>` inside an object header. */
function findStreamStart(text: string, from: number, limit: number): number {
  const slice = text.slice(from, limit);
  const match = slice.match(/>>[\s\r\n]*stream(?=[\r\n])/);
  if (!match || match.index === undefined) return -1;
  return from + match.index + match[0].length - 6;
}

function inflateStream(
  obj: PdfObject,
  budget: { remaining: number },
  cache: Map<number, Uint8Array | null>,
): Uint8Array | null {
  if (cache.has(obj.id)) return cache.get(obj.id) ?? null;
  if (!obj.streamRaw || isImageObject(obj.dict)) {
    cache.set(obj.id, null);
    return null;
  }
  const filters = parseFilters(obj.dict);
  let data: Uint8Array = obj.streamRaw;

  if (filters.length === 0) {
    budget.remaining -= data.length;
    if (budget.remaining < 0) {
      throw new PdfExtractError("This PDF is too large to read.");
    }
    cache.set(obj.id, data);
    return data;
  }

  for (const filter of filters) {
    if (filter === "FlateDecode") {
      const before = budget.remaining;
      const unzlibbed = streamFlateDecode(data, budget, false);
      if (unzlibbed !== null) {
        data = unzlibbed;
      } else {
        // Only fall back to raw deflate when zlib rejected the header before producing bytes.
        // Never refund budget after output was produced, preventing repeated truncated-stream CPU abuse.
        if (budget.remaining < before) {
          cache.set(obj.id, null);
          return null;
        }
        const rawInflated = streamFlateDecode(data, budget, true);
        if (rawInflated === null) {
          cache.set(obj.id, null);
          return null;
        }
        data = rawInflated;
      }
    } else if (filter === "ASCIIHexDecode") {
      data = decodeAsciiHex(data, budget);
    } else {
      cache.set(obj.id, null);
      return null;
    }
  }

  cache.set(obj.id, data);
  return data;
}

function decodeUtf16Hex(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length === 0) return "";
  const padded = clean.length % 2 === 1 ? `0${clean}` : clean;
  if (padded.length <= 2) {
    return String.fromCodePoint(Number.parseInt(padded, 16));
  }
  const units: number[] = [];
  for (let i = 0; i + 4 <= padded.length; i += 4) {
    units.push(Number.parseInt(padded.slice(i, i + 4), 16));
  }
  return String.fromCharCode(...units);
}

/** Linear-time section scan between `open` and `close` markers (no backtracking). */
function extractSections(source: string, open: string, close: string): string[] {
  const sections: string[] = [];
  let cursor = 0;
  while (cursor < source.length) {
    const start = source.indexOf(open, cursor);
    if (start === -1) break;
    const bodyStart = start + open.length;
    const end = source.indexOf(close, bodyStart);
    if (end === -1) break;
    sections.push(source.slice(bodyStart, end));
    cursor = end + close.length;
  }
  return sections;
}

/** Read the next `<hex>` token starting at or after `pos`, scanning at most 66 chars for `>`. */
function readHexToken(src: string, pos: number): { hex: string; next: number } | null {
  let i = pos;
  while (i < src.length && /\s/.test(src[i])) i += 1;
  if (i >= src.length || src[i] !== "<") return null;
  const limit = Math.min(src.length, i + 66);
  let close = -1;
  for (let j = i + 1; j < limit; j += 1) {
    if (src[j] === ">") {
      close = j;
      break;
    }
  }
  if (close === -1) return null;
  const raw = src.slice(i + 1, close).replace(/\s+/g, "");
  if (raw.length === 0 || !/^[0-9a-fA-F]+$/.test(raw)) return null;
  return { hex: raw, next: close + 1 };
}

function parseCMap(source: string, entryBudget: { remaining: number }): CMap {
  const map = new Map<number, string>();
  let byteWidth: 1 | 2 = 1;
  const bounded = source.length > MAX_CMAP_SOURCE_BYTES ? source.slice(0, MAX_CMAP_SOURCE_BYTES) : source;

  for (const section of extractSections(bounded, "begincodespacerange", "endcodespacerange")) {
    let i = 0;
    while (i < section.length) {
      const open = section.indexOf("<", i);
      if (open === -1) break;
      const tok = readHexToken(section, open);
      if (!tok) {
        i = open + 1;
        continue;
      }
      if (tok.hex.length > 2) byteWidth = 2;
      i = tok.next;
    }
  }

  for (const section of extractSections(bounded, "beginbfchar", "endbfchar")) {
    let i = 0;
    while (i < section.length && entryBudget.remaining > 0) {
      const open = section.indexOf("<", i);
      if (open === -1) break;
      const srcTok = readHexToken(section, open);
      if (!srcTok) {
        i = open + 1;
        continue;
      }
      const dstTok = readHexToken(section, srcTok.next);
      if (!dstTok) {
        i = srcTok.next;
        continue;
      }
      if (srcTok.hex.length > 2) byteWidth = 2;
      map.set(Number.parseInt(srcTok.hex, 16), decodeUtf16Hex(dstTok.hex));
      entryBudget.remaining -= 1;
      i = dstTok.next;
    }
  }

  for (const section of extractSections(bounded, "beginbfrange", "endbfrange")) {
    let i = 0;
    while (i < section.length && entryBudget.remaining > 0) {
      const open = section.indexOf("<", i);
      if (open === -1) break;
      const startTok = readHexToken(section, open);
      if (!startTok) {
        i = open + 1;
        continue;
      }
      const endTok = readHexToken(section, startTok.next);
      if (!endTok) {
        i = startTok.next;
        continue;
      }

      if (startTok.hex.length > 2) byteWidth = 2;
      const start = Number.parseInt(startTok.hex, 16);
      const end = Number.parseInt(endTok.hex, 16);
      let nextPos = endTok.next;
      while (nextPos < section.length && /\s/.test(section[nextPos])) nextPos += 1;

      if (section[nextPos] === "[") {
        const closeBracket = section.indexOf("]", nextPos + 1);
        if (closeBracket === -1) break;
        if (end >= start) {
          let cursor = nextPos + 1;
          let offset = 0;
          const maxCount = Math.min(end - start + 1, entryBudget.remaining);
          while (cursor < closeBracket && offset < maxCount) {
            const itemOpen = section.indexOf("<", cursor);
            if (itemOpen === -1 || itemOpen >= closeBracket) break;
            const targetTok = readHexToken(section, itemOpen);
            if (!targetTok || targetTok.next > closeBracket + 1) {
              cursor = itemOpen + 1;
              continue;
            }
            map.set(start + offset, decodeUtf16Hex(targetTok.hex));
            offset += 1;
            entryBudget.remaining -= 1;
            cursor = targetTok.next;
          }
        }
        i = closeBracket + 1;
      } else {
        const baseTok = readHexToken(section, nextPos);
        if (!baseTok) {
          i = nextPos + 1;
          continue;
        }
        if (end >= start) {
          const baseTarget = Number.parseInt(baseTok.hex, 16);
          const count = Math.min(end - start + 1, entryBudget.remaining);
          for (let k = 0; k < count; k += 1) {
            const cp = baseTarget + k;
            if (cp <= 0x10ffff) {
              map.set(start + k, String.fromCodePoint(cp));
            }
          }
          entryBudget.remaining -= count;
        }
        i = baseTok.next;
      }
    }
  }

  return { map, byteWidth };
}

/** Find the index just after `/key` (as a whole PDF name) in `dict`, or -1. */
function findDictKeyValueStart(dict: string, key: string): number {
  const needle = `/${key}`;
  let cursor = 0;
  while (cursor < dict.length) {
    const pos = dict.indexOf(needle, cursor);
    if (pos === -1) return -1;
    const after = pos + needle.length;
    if (after < dict.length && /[A-Za-z0-9_.-]/.test(dict[after])) {
      cursor = after;
      continue;
    }
    let val = after;
    while (val < dict.length && /\s/.test(dict[val])) val += 1;
    return val;
  }
  return -1;
}

function resolveRefId(dict: string, key: string): number | null {
  const valStart = findDictKeyValueStart(dict, key);
  if (valStart === -1) return null;
  const match = dict.slice(valStart, valStart + 32).match(/^(\d{1,10})\s+\d{1,5}\s+R\b/);
  return match ? Number(match[1]) : null;
}

function resolveRefList(dict: string, key: string): number[] {
  const valStart = findDictKeyValueStart(dict, key);
  if (valStart === -1) return [];
  if (dict[valStart] === "[") {
    const close = dict.indexOf("]", valStart + 1);
    if (close === -1) return [];
    const inner = dict.slice(valStart + 1, close);
    return [...inner.matchAll(/(?:^|[\s\[])(\d{1,10})\s+\d{1,5}\s+R\b/g)].map((m) => Number(m[1]));
  }
  const single = resolveRefId(dict, key);
  return single !== null ? [single] : [];
}

function resolvePageOrder(objects: Map<number, PdfObject>): PdfObject[] {
  const catalog = [...objects.values()].find((obj) => /\/Type\s*\/Catalog(?![A-Za-z])/.test(obj.dict));
  const rootPagesId = catalog ? resolveRefId(catalog.dict, "Pages") : null;

  if (rootPagesId !== null) {
    const ordered: PdfObject[] = [];
    const visited = new Set<number>();

    const visit = (id: number) => {
      if (visited.has(id) || ordered.length >= MAX_PAGES) return;
      visited.add(id);
      const node = objects.get(id);
      if (!node) return;
      if (/\/Type\s*\/Pages(?![A-Za-z])/.test(node.dict)) {
        for (const kid of resolveRefList(node.dict, "Kids")) {
          visit(kid);
        }
      } else if (/\/Type\s*\/Page(?![A-Za-z])/.test(node.dict)) {
        ordered.push(node);
      }
    };

    visit(rootPagesId);
    if (ordered.length > 0) return ordered;
  }

  return [...objects.values()]
    .filter((obj) => /\/Type\s*\/Page(?![A-Za-z])/.test(obj.dict))
    .slice(0, MAX_PAGES);
}

function resolveFontCMapMap(
  page: PdfObject,
  objects: Map<number, PdfObject>,
  cmapsByObjId: Map<number, CMap>,
): Map<string, CMap> {
  const result = new Map<string, CMap>();

  const chain: PdfObject[] = [];
  const seen = new Set<number>();
  let cur: PdfObject | undefined = page;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.push(cur);
    const parentId = resolveRefId(cur.dict, "Parent");
    cur = parentId !== null ? objects.get(parentId) : undefined;
  }

  for (const node of chain) {
    let resourcesText = node.dict;
    const resRef = resolveRefId(node.dict, "Resources");
    if (resRef !== null) {
      resourcesText = objects.get(resRef)?.dict ?? resourcesText;
    }

    let fontDictText: string | null = null;
    const fontRef = resolveRefId(resourcesText, "Font");
    if (fontRef !== null) {
      fontDictText = objects.get(fontRef)?.dict ?? null;
    } else {
      const fontVal = findDictKeyValueStart(resourcesText, "Font");
      if (fontVal !== -1 && resourcesText.slice(fontVal, fontVal + 2) === "<<") {
        const close = resourcesText.indexOf(">>", fontVal + 2);
        if (close !== -1) fontDictText = resourcesText.slice(fontVal + 2, close);
      }
    }

    if (!fontDictText) continue;
    for (const match of fontDictText.matchAll(/\/([A-Za-z0-9_.-]{1,40})\s+(\d{1,10})\s+\d{1,5}\s+R\b/g)) {
      const fontName = match[1];
      if (result.has(fontName)) continue;
      const fontObj = objects.get(Number(match[2]));
      if (!fontObj) continue;
      const toUnicodeId = resolveRefId(fontObj.dict, "ToUnicode");
      if (toUnicodeId !== null) {
        const cmap = cmapsByObjId.get(toUnicodeId);
        if (cmap) result.set(fontName, cmap);
      }
    }
  }

  return result;
}

function decodeHexOperand(hex: string, cmap: CMap | null): string {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length === 0) return "";
  const step = cmap ? cmap.byteWidth * 2 : clean.length % 4 === 0 && clean.length >= 4 ? 4 : 2;
  let out = "";
  for (let i = 0; i + step <= clean.length; i += step) {
    const code = Number.parseInt(clean.slice(i, i + step), 16);
    if (cmap?.map.has(code)) {
      out += cmap.map.get(code)!;
    } else if (code >= 0x20 && code <= 0x7e) {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

function decodeLiteralOperand(raw: string, cmap: CMap | null): string {
  const bytes: number[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "\\" && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === "n") {
        bytes.push(0x0a);
        i += 1;
      } else if (next === "r") {
        bytes.push(0x0d);
        i += 1;
      } else if (next === "t") {
        bytes.push(0x09);
        i += 1;
      } else if (next === "b") {
        bytes.push(0x08);
        i += 1;
      } else if (next === "f") {
        bytes.push(0x0c);
        i += 1;
      } else if (next === "\r" || next === "\n") {
        i += 1;
        if (next === "\r" && raw[i + 1] === "\n") i += 1;
      } else if (next >= "0" && next <= "7") {
        let oct = next;
        i += 1;
        for (let k = 0; k < 2 && i + 1 < raw.length && raw[i + 1] >= "0" && raw[i + 1] <= "7"; k += 1) {
          i += 1;
          oct += raw[i];
        }
        bytes.push(Number.parseInt(oct, 8) & 0xff);
      } else {
        bytes.push(next.charCodeAt(0) & 0xff);
        i += 1;
      }
    } else {
      bytes.push(ch.charCodeAt(0) & 0xff);
    }
  }

  if (cmap && cmap.byteWidth === 2 && bytes.length % 2 === 0) {
    let out = "";
    for (let i = 0; i < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1];
      out += cmap.map.get(code) ?? "";
    }
    return out;
  }

  let out = "";
  for (const b of bytes) {
    if (cmap?.map.has(b)) out += cmap.map.get(b)!;
    else out += String.fromCharCode(b);
  }
  return out;
}

type Token =
  | { kind: "num"; value: number }
  | { kind: "name"; value: string }
  | { kind: "hex"; value: string }
  | { kind: "str"; value: string }
  | { kind: "arr"; items: Token[] }
  | { kind: "op"; value: string };

function tokenizeContentStream(src: string): Token[] {
  const tokens: Token[] = [];
  const n = src.length;
  let i = 0;

  const readToken = (): Token | null => {
    while (i < n) {
      const c = src.charCodeAt(i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d || c === 0x0c || c === 0x00) {
        i += 1;
        continue;
      }
      if (c === 0x25) {
        while (i < n && src.charCodeAt(i) !== 0x0a && src.charCodeAt(i) !== 0x0d) i += 1;
        continue;
      }
      break;
    }
    if (i >= n) return null;

    const ch = src[i];
    if (ch === "(") {
      i += 1;
      let depth = 1;
      const start = i;
      while (i < n && depth > 0) {
        if (src[i] === "\\") {
          i += 2;
          continue;
        }
        if (src[i] === "(") depth += 1;
        else if (src[i] === ")") depth -= 1;
        if (depth > 0) i += 1;
      }
      const value = src.slice(start, i);
      if (i < n && src[i] === ")") i += 1;
      return { kind: "str", value };
    }

    if (ch === "<") {
      if (src[i + 1] === "<") {
        i += 2;
        let depth = 1;
        while (i < n && depth > 0) {
          if (src[i] === "<" && src[i + 1] === "<") {
            depth += 1;
            i += 2;
          } else if (src[i] === ">" && src[i + 1] === ">") {
            depth -= 1;
            i += 2;
          } else {
            i += 1;
          }
        }
        return readToken();
      }
      i += 1;
      const start = i;
      while (i < n && src[i] !== ">") i += 1;
      const value = src.slice(start, i);
      if (i < n && src[i] === ">") i += 1;
      return { kind: "hex", value };
    }

    if (ch === "[") {
      i += 1;
      const items: Token[] = [];
      while (i < n) {
        while (i < n && /\s/.test(src[i])) i += 1;
        if (i >= n || src[i] === "]") {
          if (src[i] === "]") i += 1;
          break;
        }
        if (items.length >= 4096) break;
        const item = readToken();
        if (!item) break;
        items.push(item);
      }
      return { kind: "arr", items };
    }

    if (ch === "/") {
      i += 1;
      const start = i;
      while (i < n && !/[\s<>\[\]()/{}%]/.test(src[i])) i += 1;
      return { kind: "name", value: src.slice(start, i) };
    }

    const start = i;
    while (i < n && !/[\s<>\[\]()/{}%]/.test(src[i])) i += 1;
    const word = src.slice(start, i);
    if (word === "") {
      i += 1;
      return readToken();
    }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
      return { kind: "num", value: Number(word) };
    }
    return { kind: "op", value: word };
  };

  while (i < n) {
    if (tokens.length >= MAX_STREAM_TOKENS) {
      throw new PdfExtractError("This PDF has more content than statement import supports.");
    }
    const tok = readToken();
    if (!tok) break;
    tokens.push(tok);
  }
  return tokens;
}

function pageHeightFromDict(page: PdfObject, objects: Map<number, PdfObject>): number {
  let cur: PdfObject | undefined = page;
  const seen = new Set<number>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    const box = cur.dict.match(
      /\/MediaBox\s*\[\s*([+-]?\d{1,6}(?:\.\d+)?)\s+([+-]?\d{1,6}(?:\.\d+)?)\s+([+-]?\d{1,6}(?:\.\d+)?)\s+([+-]?\d{1,6}(?:\.\d+)?)\s*\]/,
    );
    if (box) {
      const h = Number(box[4]) - Number(box[2]);
      if (Number.isFinite(h) && h > 100 && h < 10_000) return h;
    }
    const parentId = resolveRefId(cur.dict, "Parent");
    cur = parentId !== null ? objects.get(parentId) : undefined;
  }
  return 842; // A4 default
}

function extractSpansFromStream(
  streamText: string,
  pageNumber: number,
  pageHeight: number,
  fontCMaps: Map<string, CMap>,
  fallbackCMap: CMap | null,
): PdfTextSpan[] {
  const tokens = tokenizeContentStream(streamText);
  const operands: Token[] = [];
  const ctmStack: Matrix[] = [];
  let ctm: Matrix = [...IDENTITY];
  let inText = false;
  let tm: Matrix = [...IDENTITY];
  let tlm: Matrix = [...IDENTITY];
  let leading = 0;
  let activeFont: string | null = null;

  const spans: PdfTextSpan[] = [];
  let runText = "";
  let runX = 0;
  let runY = 0;
  let hasRun = false;

  const flushRun = () => {
    if (!hasRun) return;
    const cleaned = runText.replace(/\s+/g, " ").trim();
    if (cleaned.length > 0) {
      spans.push({ page: pageNumber, x: runX, y: runY, text: cleaned });
    }
    runText = "";
    hasRun = false;
  };

  const currentPoint = (): { x: number; y: number } => {
    const combined = multiplyMatrix(ctm, tm);
    return { x: combined[4], y: pageHeight - combined[5] };
  };

  const appendText = (piece: string) => {
    if (!piece) return;
    const pt = currentPoint();
    if (!hasRun) {
      runX = pt.x;
      runY = pt.y;
      runText = piece;
      hasRun = true;
      return;
    }
    if (Math.abs(pt.y - runY) > 2.5) {
      flushRun();
      runX = pt.x;
      runY = pt.y;
      runText = piece;
      hasRun = true;
      return;
    }
    runText += piece;
  };

  const activeCMap = (): CMap | null => (activeFont ? fontCMaps.get(activeFont) ?? fallbackCMap : fallbackCMap);

  const decodeToken = (tok: Token): string => {
    const cmap = activeCMap();
    if (tok.kind === "hex") return decodeHexOperand(tok.value, cmap);
    if (tok.kind === "str") return decodeLiteralOperand(tok.value, cmap);
    return "";
  };

  const numArg = (indexFromEnd: number): number => {
    const tok = operands[operands.length - indexFromEnd];
    return tok?.kind === "num" ? tok.value : 0;
  };

  for (const tok of tokens) {
    if (tok.kind !== "op") {
      operands.push(tok);
      continue;
    }

    switch (tok.value) {
      case "q":
        ctmStack.push([...ctm]);
        break;
      case "Q":
        ctm = ctmStack.pop() ?? [...IDENTITY];
        break;
      case "cm":
        if (operands.length >= 6) {
          const m: Matrix = [numArg(6), numArg(5), numArg(4), numArg(3), numArg(2), numArg(1)];
          ctm = multiplyMatrix(ctm, m);
        }
        break;
      case "BT":
        flushRun();
        inText = true;
        tm = [...IDENTITY];
        tlm = [...IDENTITY];
        break;
      case "ET":
        flushRun();
        inText = false;
        break;
      case "Tf":
        if (operands.length >= 2) {
          const fontTok = operands[operands.length - 2];
          if (fontTok?.kind === "name") activeFont = fontTok.value;
        }
        break;
      case "TL":
        if (operands.length >= 1) leading = numArg(1);
        break;
      case "Tm":
        if (inText && operands.length >= 6) {
          flushRun();
          tm = [numArg(6), numArg(5), numArg(4), numArg(3), numArg(2), numArg(1)];
          tlm = [...tm];
        }
        break;
      case "Td":
      case "TD":
        if (inText && operands.length >= 2) {
          const tx = numArg(2);
          const ty = numArg(1);
          if (tok.value === "TD") leading = -ty;
          const prevY = currentPoint().y;
          const next = multiplyMatrix(tlm, [1, 0, 0, 1, tx, ty]);
          tlm = next;
          tm = [...next];
          if (Math.abs(currentPoint().y - prevY) > 2.5) flushRun();
        }
        break;
      case "T*":
        if (inText) {
          flushRun();
          const next = multiplyMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
          tlm = next;
          tm = [...next];
        }
        break;
      case "Tj":
        if (inText && operands.length >= 1) {
          appendText(decodeToken(operands[operands.length - 1]));
        }
        break;
      case "'":
        if (inText && operands.length >= 1) {
          flushRun();
          const next = multiplyMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
          tlm = next;
          tm = [...next];
          appendText(decodeToken(operands[operands.length - 1]));
        }
        break;
      case '"':
        if (inText && operands.length >= 3) {
          flushRun();
          const next = multiplyMatrix(tlm, [1, 0, 0, 1, 0, -leading]);
          tlm = next;
          tm = [...next];
          appendText(decodeToken(operands[operands.length - 1]));
        }
        break;
      case "TJ":
        if (inText && operands.length >= 1) {
          const arr = operands[operands.length - 1];
          if (arr.kind === "arr") {
            let text = "";
            for (const item of arr.items) {
              if (item.kind === "num") {
                if (item.value <= -180 && text.length > 0 && !text.endsWith(" ")) text += " ";
              } else {
                text += decodeToken(item);
              }
            }
            appendText(text);
          }
        }
        break;
      default:
        break;
    }

    operands.length = 0;
  }

  flushRun();
  return spans;
}

/** Extract visual text spans per page from a PDF buffer. */
export function extractPdfPages(bytes: Uint8Array): PdfPageText[] {
  if (bytes.length === 0) throw new PdfExtractError("Choose a PDF statement file.");
  if (bytes.length > PDF_MAX_BYTES) {
    throw new PdfExtractError("That PDF is too large. Try a statement under 4 MB.");
  }

  const head = bytesToLatin1(bytes.subarray(0, Math.min(bytes.length, 1024)));
  if (!head.includes("%PDF-")) {
    throw new PdfExtractError("That file does not look like a PDF.");
  }

  const objects = parseObjects(bytes);
  const budget = { remaining: MAX_INFLATED_BYTES };
  const cmapEntryBudget = { remaining: MAX_CMAP_ENTRIES };
  const inflatedCache = new Map<number, Uint8Array | null>();

  const cmapsByObjId = new Map<number, CMap>();
  const toUnicodeIds = new Set<number>();
  for (const obj of objects.values()) {
    const ref = resolveRefId(obj.dict, "ToUnicode");
    if (ref !== null) toUnicodeIds.add(ref);
  }

  const mergedMap = new Map<number, string>();
  let mergedWidth: 1 | 2 = 1;
  for (const id of toUnicodeIds) {
    const obj = objects.get(id);
    if (!obj) continue;
    const raw = inflateStream(obj, budget, inflatedCache);
    if (!raw) continue;
    const cmap = parseCMap(bytesToLatin1(raw), cmapEntryBudget);
    cmapsByObjId.set(id, cmap);
    if (cmap.byteWidth === 2) mergedWidth = 2;
    for (const [k, v] of cmap.map) {
      if (!mergedMap.has(k)) mergedMap.set(k, v);
    }
  }
  const fallbackCMap: CMap | null = mergedMap.size > 0 ? { map: mergedMap, byteWidth: mergedWidth } : null;

  const pageObjects = resolvePageOrder(objects);
  if (pageObjects.length === 0) {
    throw new PdfExtractError("Could not find any pages in this PDF.");
  }

  const pages: PdfPageText[] = [];
  const contentBudget = { remaining: MAX_INFLATED_BYTES };
  for (let i = 0; i < pageObjects.length; i += 1) {
    const pageObj = pageObjects[i];
    const pageNumber = i + 1;
    const pageHeight = pageHeightFromDict(pageObj, objects);
    const fontCMaps = resolveFontCMapMap(pageObj, objects, cmapsByObjId);
    const contentIds = resolveRefList(pageObj.dict, "Contents");
    const chunks: string[] = [];

    for (const contentId of contentIds) {
      const contentObj = objects.get(contentId);
      if (!contentObj) continue;
      const inflated = inflateStream(contentObj, budget, inflatedCache);
      if (!inflated) continue;
      // Charge the document content budget on every reference, including cache hits,
      // so repeating one cached stream reference cannot amplify memory or CPU.
      contentBudget.remaining -= inflated.length;
      if (contentBudget.remaining < 0) {
        throw new PdfExtractError("This PDF is too large to read.");
      }
      chunks.push(bytesToLatin1(inflated));
    }

    const spans = extractSpansFromStream(chunks.join("\n"), pageNumber, pageHeight, fontCMaps, fallbackCMap);
    spans.sort((a, b) => (Math.abs(a.y - b.y) <= 2.5 ? a.x - b.x : a.y - b.y));
    pages.push({ page: pageNumber, height: pageHeight, spans });
  }

  return pages;
}
