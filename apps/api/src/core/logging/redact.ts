/** Path segments after these are bearer secrets (emergency link, download, invite, objection). */
const SECRET_PATH = /(\/(?:e|downloads|i|object)\/)[^/\s?#"']+/g;

export function redactPath(url: string): string {
  // Query strings are dropped whole: they may carry tokens or search text.
  return url.replace(/[?#].*$/, '').replace(SECRET_PATH, '$1[redacted]');
}

export function redact(text: string): string {
  return (
    text
      .replace(SECRET_PATH, '$1[redacted]')
      .replace(/([?&](?:token|code)=)[^&\s"']+/gi, '$1[redacted]')
      .replace(/\bBearer\s+[^\s"',]+/gi, 'Bearer [redacted]')
      .replace(/(__Host-kp_session=)[^;\s"']+/g, '$1[redacted]')
      .replace(/[^\s"'<>()/\\=:,;]+@[^\s"'<>()/\\=:,;]+\.[A-Za-z]{2,}/g, '[email]')
      // Opaque 256-bit and 128-bit tokens. UUIDs contain hyphens in fixed places and are kept.
      .replace(
        /(?<![A-Za-z0-9_-])(?![0-9a-f]{8}-[0-9a-f]{4}-)(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Z])[A-Za-z0-9_-]{22,}(?![A-Za-z0-9_-])/g,
        '[redacted]',
      )
  );
}

/** An error without its message: database and validation messages quote the data. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const code = (error as { code?: unknown }).code;
  const frames = (error.stack ?? '')
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .join('\n');
  return `${error.name}${typeof code === 'string' ? ` ${code}` : ''}\n${redact(frames)}`;
}
