import { describe, expect, it } from 'vitest';
import { createEmptyLibraryState, createMemory, type LibraryState } from '../src/storage/memory-store';
import { createLibraryExportBlob } from '../src/storage/export-data';
import { parseBackup, planRestore, readBackup } from '../src/storage/restore';
import { SaveQueue } from '../src/storage/save-queue';
import { buildBook } from '../src/book';
import { parseTime } from '../src/time';

const empty = createEmptyLibraryState();
const a = createMemory({ title: '甲', timeText: '高一上学期', body: '第一段文字。' });
const b = createMemory({ title: '乙', timeText: '2016年8月', body: '第二段文字。' });
const school = { middleSchoolStartYear: 2014, highSchoolStartYear: 2019 };
const library = { ...empty, memories: [a, b], school };
const json = (state: LibraryState) => JSON.stringify({ schema: 'shinian-memoir/v3', library: state });

describe('library recovery', () => {
  it('round trips real ZIP exports including school and book settings', async () => {
    const blob = await createLibraryExportBlob(library, [b, a]);
    const backup = await readBackup(new File([blob], '拾年.zip'));
    expect(planRestore(empty, backup).state).toEqual(library);
  });

  it('reads folder backup JSON and keeps local content and permissions', async () => {
    const local = { ...empty, memories: [{ ...a, body: '本地版本' }], backupDirectoryName: '本地' };
    const data = await readBackup(new File([json(library)], '拾年备份.json'));
    const plan = planRestore(local, data);
    expect([plan.added, plan.skipped, plan.full]).toEqual([1, 1, false]);
    expect(plan.state.memories).toEqual([...local.memories, b]);
    expect(plan.state.school).toEqual(empty.school);
    expect(plan.state.backupDirectoryName).toBe('本地');
    expect(planRestore(plan.state, data).added).toBe(0);
  });

  it('rejects wrong formats, duplicate IDs, invalid paths and partial libraries', () => {
    expect(() => parseBackup('{}')).toThrow();
    expect(() => parseBackup(json({ ...library, memories: [a, a] }))).toThrow();
    expect(() => parseBackup(json({ ...library, memories: [{ ...a, id: '../x' }] }))).toThrow();
    expect(() => parseBackup(json({ ...library, memories: [a, { ...b, title: '' }] }))).toThrow();
  });

  it('uses the configured school year for labels and September boundaries', () => {
    expect(parseTime(a.timeText, school).range?.start).toBe('2019-09-01');
    const academic = buildBook([b, a], { ...empty.book, chapterMode: 'academic-year' }, school);
    expect(academic.chapters[0]?.title).toContain('初二');
    expect(academic.chapters[1]?.title).toContain('高一');
    expect(buildBook([a], empty.book, school).chapters[0]?.title).toBe('2019年');
  });
});

describe('save queue', () => {
  it('serializes writes and coalesces intermediate snapshots', async () => {
    const seen: LibraryState[] = [];
    let release!: () => void;
    const paused = new Promise<void>(resolve => { release = resolve; });
    const saves = new SaveQueue(async state => {
      seen.push(state);
      await paused;
    }, () => {});
    saves.push(empty);
    await Promise.resolve();
    saves.push({ ...empty, memories: [a] });
    saves.push(library);
    expect(seen).toEqual([empty]);
    release();
    expect(await saves.flush()).toBe(true);
    expect(seen).toEqual([empty, library]);
    expect(saves.busy).toBe(false);
  });

  it('reports failures and allows a successful retry', async () => {
    let failed = true;
    const saves = new SaveQueue(async () => {
      if (failed) throw new Error('disk full');
    }, () => {});
    saves.push(library);
    expect(await saves.flush()).toBe(false);
    expect(saves.error?.message).toBe('disk full');
    failed = false;
    saves.push(library);
    expect(await saves.flush()).toBe(true);
    expect(saves.error).toBeNull();
  });
});
