import { it, expect } from 'vitest';
import { sameDay } from '../src/revisit';
import { createMemory } from '../src/storage/memory-store';

it('matches the writing date across years, independently of event dates and missing dates', () => {
  const entries = ['2020-02-29', '', '2024-02-29', '2024-02-28'].map(writtenOn =>
    createMemory({ writtenOn, title: '旧事', timeText: '2016-02-29', body: '正文' }));
  expect(sameDay(entries, '2028-02-29')).toEqual([entries[2], entries[0]]);
  expect(sameDay(entries, '2026-03-01')).toEqual([]);
});
