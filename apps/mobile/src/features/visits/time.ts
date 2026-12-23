/** `930`, `9:30`, `09.30` and `9 30` all mean the same; null for what is not a time. */
export function parseTime(typed: string): string | null {
  const found = /^(\d{1,2})[\s:.,-]?(\d{2})$/.exec(typed.trim());
  if (!found) return null;
  const [hours, minutes] = [Number(found[1]), Number(found[2])];
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${found[2]}`;
}
