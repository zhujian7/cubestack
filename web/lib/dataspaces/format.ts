// The two formatters the data-space console renders. Both are deliberately
// language-neutral — the console is one of three locales, and a size or an age
// carries no sentence around it.

/** A file size, as a client reads it off a listing. A directory reports 0 by
 * the file service's contract, so this shows "0 B" for one; the console never
 * puts a size on a directory row at all. */
export function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"] as const;
  let value = size;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded = unit === 0 ? value : Math.round(value * 10) / 10;
  return `${rounded} ${units[unit]}`;
}

/** How long ago something was created: "<1h", "12h", "3d". `now` is a parameter
 * so a test can pin the clock; an unknown or unparseable time is "—". */
export function formatAge(createdAt: string | null, now: number = Date.now()): string {
  if (!createdAt) return "—";
  const at = new Date(createdAt).getTime();
  if (Number.isNaN(at)) return createdAt;
  const diff = now - at;
  if (diff < 0) return createdAt;
  const hours = Math.floor(diff / 3_600_000);
  if (hours < 1) return "<1h";
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}
