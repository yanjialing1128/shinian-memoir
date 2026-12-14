import { expect, it } from 'vitest';
import { inferDates } from '../src/time/infer';
import { analyzeDocument } from '../src/documents/document-import';

it.each(['2024.2.29', '2024-02-29', '2024年2月29日', '二〇二四年二月二十九日', '写于 2024/2/29 23:10', '——20240229', '2024.02.29 于武汉'])('separates %s from the story', stamp => {
  expect(inferDates('记得初二下学期，花开了。\n\n' + stamp)).toMatchObject({
    writtenOn: '2024-02-29', timeText: '初二下学期',
  });
});

it('leaves conflicting dates to the writer', () => {
  expect(inferDates('2009年相遇，2018年秋重逢。\n2025.1.1')).toMatchObject({
    timeText: '', choices: ['2009年', '2018年秋'], writtenOn: '2025-01-01',
  });
});

it('does not assign an invalid or isolated signature to the story', () => {
  expect(inferDates('一点感想。\n2023.02.29')).toMatchObject({ writtenOn: '', timeText: '' });
  expect(inferDates('一点感想。\n2024.02.29').timeText).toBe('');
  expect(inferDates('那是2020年9月1日。')).toMatchObject({ timeText: '2020年9月1日', writtenOn: '' });
});

it('uses a signature for relative years, and prefers compatible detail', () => {
  expect(inferDates('去年秋天去了海边。\n2025.1.1').timeText).toBe('2024年秋天');
  expect(inferDates('2018年，在2018年秋天。').timeText).toBe('2018年秋天');
});

it('searches the whole imported essay without deleting the signature', () => {
  const draft = analyzeDocument('# 远方\n' + '翻过一页。\n'.repeat(30) + '那是2008年夏天。\n2025.7.1', '日记.txt');
  expect(draft).toMatchObject({ writtenOn: '2025-07-01', timeText: '2008年夏天' });
  expect(draft.body).toContain('2025.7.1');
});
