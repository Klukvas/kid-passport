/**
 * The form in which titles and queries are compared: case and diacritics do not matter. Marks are
 * dropped from Latin letters only; in Cyrillic "й" and "ї" are letters of their own, while "ё"
 * and "ґ" are commonly typed as "е" and "г".
 */
export function foldForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .replace(/ё/g, 'е')
    .replace(/ґ/g, 'г')
    .replace(/[’ʼ‘`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}
