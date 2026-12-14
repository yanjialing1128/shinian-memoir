import { localDay } from './time/writing-date';
import type { MemoryEntry } from './storage/memory-store';

export function recentDays(entries: readonly MemoryEntry[], now = new Date()) {
  const counts = new Map<string, number>();
  for (const { writtenOn } of entries) {
    if (writtenOn) counts.set(writtenOn, (counts.get(writtenOn) ?? 0) + 1);
  }
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);
  cursor.setDate(cursor.getDate() - 15 * 7 - (cursor.getDay() + 6) % 7);
  return Array.from({ length: 112 }, () => {
    const day = localDay(cursor);
    const cell = { day, count: counts.get(day) ?? 0, future: day > localDay(now) };
    cursor.setDate(cursor.getDate() + 1);
    return cell;
  });
}

export function renderActivity(entries: readonly MemoryEntry[], choose: (day: string) => void) {
  const panel = document.querySelector<HTMLElement>('#activity')!;
  const days = recentDays(entries);
  const total = days.filter(item => !item.future && item.count).length;
  const title = document.createElement('div');
  title.textContent = '近 16 周';
  const label = document.createElement('strong');
  label.textContent = '写作 ' + total + ' 天';
  title.append(label);
  const grid = document.createElement('div');
  grid.className = 'heatmap';
  for (const { day, count, future } of days) {
    const cell = document.createElement(count && !future ? 'button' : 'span');
    cell.dataset.level = future ? 'future' : String(Math.min(3, count));
    cell.title = day + ' · ' + count + ' 篇';
    if (count && !future) {
      cell.setAttribute('aria-label', cell.title);
      cell.onclick = () => choose(day);
    }
    grid.append(cell);
  }
  panel.replaceChildren(title, grid);
}

export function setupTheme() {
  const button = document.querySelector<HTMLButtonElement>('#theme')!;
  const key = 'shinian:theme';
  function apply(dark: boolean) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    button.setAttribute('aria-pressed', String(dark));
    button.title = dark ? '切换浅色模式' : '切换深色模式';
    button.querySelector('span')!.textContent = dark ? '浅色' : '深色';
  }
  try { apply(localStorage.getItem(key) === 'dark'); } catch { apply(false); }
  button.onclick = () => {
    const dark = document.documentElement.dataset.theme !== 'dark';
    apply(dark);
    try { localStorage.setItem(key, dark ? 'dark' : 'light'); } catch { /* session only */ }
  };
}
