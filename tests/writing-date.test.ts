import { expect, it } from 'vitest';
import { byWritingDate, writingDay } from '../src/time/writing-date';
import { createMemory, updateMemory } from '../src/storage/memory-store';
import { parseMemoirMarkdown, serializeMemoirMarkdown } from '../src/storage/file-format';
import { memoryToMarkdown } from '../src/storage/export-data';
import { analyzeDocument } from '../src/documents/document-import';

const memory = createMemory({
  title: '放学', timeText: '初一那年', body: '那天走了很远。', now: new Date(2024, 1, 29, 0, 1),
});

it('defaults to the local day and does not change it on later edits', () => {
  expect(memory.writtenOn).toBe('2024-02-29');
  expect(updateMemory(memory, { body: '修改' }).writtenOn).toBe('2024-02-29');
  expect(writingDay('2025年2月29日')).toBe('');
});

it('keeps missing writing dates last in either direction without mutating the book', () => {
  const entries = [{ writtenOn: '' }, memory, { writtenOn: '2026-10-20' }];
  expect(byWritingDate(entries)).toEqual([entries[2], memory, entries[0]]);
  expect(byWritingDate(entries, true)).toEqual([memory, entries[2], entries[0]]);
  expect(entries[0]?.writtenOn).toBe('');
});

it('round trips both dates without treating a legacy creation time as a writing date', () => {
  const text = serializeMemoirMarkdown(memory, 1);
  expect(parseMemoirMarkdown(text)).toMatchObject({ writtenOn: '2024-02-29', timeText: '初一那年' });
  expect(parseMemoirMarkdown(text.replace(/^written_on:.*$/m, ''))?.writtenOn).toBe('');
  expect(analyzeDocument(memoryToMarkdown(memory), 'test.md')).toMatchObject({
    writtenOn: '2024-02-29', timeText: '初一那年',
  });
});

it('distinguishes a dated signature from the time described in an essay', () => {
  const text = '发生于：2018年秋\n' + '风吹过操场。\n'.repeat(24) + '写于 2026年12月1日';
  expect(analyzeDocument(text, '放学.txt')).toMatchObject({ timeText: '2018年秋', writtenOn: '2026-12-01' });
});
