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

/** Page objects in the file, also inside compressed object streams. */
export function pdfPages(content: Buffer): number {
  const text = content.toString('latin1');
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
      pages += count(plain.toString('latin1'));
    } catch {
      return 0;
    }
  }
  return pages;
}
