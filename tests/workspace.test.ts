import { expect, it } from 'vitest';
import { createMemory } from '../src/storage/memory-store';
import { recentDays } from '../src/workspace';

it('counts writing dates across years, not event dates or edits', () => {
  const entries = ['2025-12-31', '2025-12-31', '', '2026-01-03'].map(writtenOn =>
    createMemory({ writtenOn, title: '日记', body: '晚霞', timeText: '2026-01-01' }));
  const days = recentDays(entries, new Date(2026, 0, 1));
  expect(days).toHaveLength(112);
  expect(days.at(-1)).toMatchObject({ day: '2026-01-04', future: true });
  expect(days.find(item => item.day === '2025-12-31')?.count).toBe(2);
  expect(days.find(item => item.day === '2026-01-01')?.count).toBe(0);
});
