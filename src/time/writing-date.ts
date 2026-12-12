export function localDay(date = new Date()): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(value => String(value).padStart(2, '0')).join('-');
}

export function writingDay(value: unknown): string {
  if (typeof value !== 'string') return '';
  const match = /^(\d{4})[-年./](\d{1,2})[-月./](\d{1,2})日?$/.exec(value.trim());
  if (!match) return '';
  const [, year, month, day] = match;
  const iso = year + '-' + month!.padStart(2, '0') + '-' + day!.padStart(2, '0');
  const date = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso) ? iso : '';
}

export function byWritingDate<T extends { readonly writtenOn?: string }>(
  items: readonly T[], oldestFirst = false,
): T[] {
  return [...items].sort((a, b) => {
    const left = a.writtenOn ?? '';
    const right = b.writtenOn ?? '';
    if (!left || !right) return Number(!left) - Number(!right);
    return oldestFirst ? left.localeCompare(right) : right.localeCompare(left);
  });
}
