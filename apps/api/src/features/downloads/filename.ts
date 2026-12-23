const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};
const MAX_CHARACTERS = 80;

/** Characters that separate paths, are reserved on some system, hide or reorder a name. */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}"*/:<>?\\|;%]/gu;

/**
 * `attachment` with a name made from the title: the extension follows the stored type, never the
 * title, so a file cannot pose as another kind.
 */
export function contentDisposition(title: string, mimeType: string): string {
  const extension = EXTENSIONS[mimeType] ?? 'bin';
  const cleaned = title.replace(UNSAFE, ' ').replace(/\s+/g, ' ');
  // No hidden files, no trailing dots or spaces.
  const name = Array.from(cleaned.replace(/^[. ]+/, ''))
    .slice(0, MAX_CHARACTERS)
    .join('')
    .replace(/[. ]+$/, '');
  const encoded = encodeURIComponent(`${name || 'document'}.${extension}`).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="document.${extension}"; filename*=UTF-8''${encoded}`;
}
