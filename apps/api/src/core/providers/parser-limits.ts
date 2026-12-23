import { inflateSync } from 'node:zlib';
import { type ParserInput } from './parser.js';

/**
 * What one reading may send: these bound the cost of a call and stay under the limits of the
 * provider. Larger files are kept as documents and are not read.
 */
export const PARSE_MAX_IMAGE_BYTES = 3_750_000;
export const PARSE_MAX_PDF_BYTES = 4_500_000;
export const PARSE_MAX_PDF_PAGES = 5;
const MAX_PIXELS_PER_SIDE = 8000;
const MAX_INFLATED = 4 * 1024 * 1024;
/** Object streams looked into; a short document has a handful. */
const MAX_STREAMS = 500;

export const maxParseBytes = (mimeType: string) =>
  mimeType === 'application/pdf' ? PARSE_MAX_PDF_BYTES : PARSE_MAX_IMAGE_BYTES;

export function withinParseLimits({ content, mimeType }: ParserInput): boolean {
  if (content.length > maxParseBytes(mimeType)) return false;
  if (mimeType === 'application/pdf') {
    const pages = pdfPages(content);
    // No visible page means the cost cannot be bounded (encrypted or damaged).
    return pages > 0 && pages <= PARSE_MAX_PDF_PAGES;
  }
  // The header states the size; where it cannot be read the provider decides.
  if (mimeType === 'image/png' && content.length >= 24) {
    return Math.max(content.readUInt32BE(16), content.readUInt32BE(20)) <= MAX_PIXELS_PER_SIDE;
  }
  return true;
}

const NAMES = /^\/(?:Type|Pages?|ObjStm|Encrypt)$/;

/** Whether a name that matters here is spelled with codes. */
function hidden(text: string): boolean {
  for (const [name] of text.matchAll(
    /\/[A-Za-z]{0,7}#[0-9A-Fa-f]{2}(?:[A-Za-z]|#[0-9A-Fa-f]{2}){0,7}/g,
  )) {
    const plain = name.replace(/#(..)/g, (_, code: string) =>
      String.fromCharCode(parseInt(code, 16)),
    );
    if (NAMES.test(plain)) return true;
  }
  return false;
}

/** Page objects in the file, also inside compressed object streams. */
export function pdfPages(content: Buffer): number {
  const text = content.toString('latin1');
  // A name may be spelled with codes, "/P#61ge"; no scanner writes these names so.
  if (hidden(text)) return 0;
  if (/\/Encrypt\b/.test(text)) return 0;
  const count = (part: string) => part.match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
  let pages = count(text);
  let inflated = 0;
  let streams = 0;
  // Searched with `indexOf`: one lazy pattern over the whole file would be quadratic on some.
  for (const match of text.matchAll(/\/Type\s*\/ObjStm/g)) {
    if (++streams > MAX_STREAMS || inflated > MAX_INFLATED) return Number.POSITIVE_INFINITY;
    const keyword = text.indexOf('stream', match.index + match[0].length);
    if (keyword < 0) break;
    const start = text.indexOf('\n', keyword) + 1;
    const end = text.indexOf('endstream', start);
    if (start === 0 || end < 0) break;
    try {
      const plain = inflateSync(content.subarray(start, end), { maxOutputLength: MAX_INFLATED });
      inflated += plain.length;
      const part = plain.toString('latin1');
      if (hidden(part)) return 0;
      pages += count(part);
    } catch {
      return 0;
    }
  }
  return pages;
}
