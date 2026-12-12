import { describe, expect, it } from 'vitest';
import { serializeMemoirMarkdown } from '../src/storage/file-format';
import {
  FileLibraryRepository,
  type FileEntryInfo,
  type FileLibraryAdapter,
} from '../src/storage/library-repository';
import { createEmptyLibraryState, createMemory, type LibraryState } from '../src/storage/memory-store';

class MemoryFileAdapter implements FileLibraryAdapter {
  readonly writes: string[] = [];
  readonly directories = new Set<string>();
  readonly files = new Map<string, string>();

  async ensureDirectory(path: string): Promise<void> {
    this.directories.add(path);
  }

  async listDirectory(path: string): Promise<readonly FileEntryInfo[]> {
    const prefix = `${path}/`;
    return [...this.files.keys()]
      .filter((filePath) => filePath.startsWith(prefix) && !filePath.slice(prefix.length).includes('/'))
      .map((filePath) => ({ name: filePath.slice(prefix.length), isFile: true }));
  }

  async exists(path: string): Promise<boolean> {
    return this.files.has(path) || this.directories.has(path);
  }

  async readText(path: string): Promise<string> {
    const value = this.files.get(path);
    if (value === undefined) throw new Error(`Missing file: ${path}`);
    return value;
  }

  async writeText(path: string, content: string): Promise<void> {
    this.writes.push(path);
    this.files.set(path, content);
  }

  async remove(path: string): Promise<void> {
    this.files.delete(path);
  }
}

function createRepository(
  adapter: MemoryFileAdapter,
  legacyState: LibraryState,
  onClear: () => void,
): FileLibraryRepository {
  return new FileLibraryRepository({
    memoirDirectory: 'local/com.shinian.memoir/memoirs',
    metaPath: 'local/com.shinian.memoir/meta.json',
    joinPath: async (...parts) => parts.join('/'),
    adapter,
    loadLegacyState: () => legacyState,
    clearLegacyStorage: onClear,
    middleSchoolStartYear: 2003,
    highSchoolStartYear: 2006,
  });
}

describe('Tauri Markdown repository', () => {
  it('migrates localStorage data when the memoirs directory is empty', async () => {
    const adapter = new MemoryFileAdapter();
    const memory = createMemory({
      title: '初三那个同桌',
      timeText: '初二下学期',
      body: '正文内容……\n\n第二段……',
      bookGroup: '初中',
      now: new Date('2026-09-21T00:10:00Z'),
    });
    const legacy = { ...createEmptyLibraryState(), memories: [memory] };
    let cleared = false;
    const repository = createRepository(adapter, legacy, () => {
      cleared = true;
    });

    const result = await repository.load();
    const markdown = adapter.files.get(`local/com.shinian.memoir/memoirs/${memory.id}.md`);

    expect(result.migratedCount).toBe(1);
    expect(cleared).toBe(true);
    expect(markdown).toContain('title: "初三那个同桌"');
    expect(markdown).toContain('time: "初二下学期"');
    expect(markdown).toContain('group: "初中"');
    expect(markdown).toContain('inBook: true');
    expect(adapter.files.get('local/com.shinian.memoir/meta.json')).toContain('"middleSchoolStartYear": 2003');
  });

  it('does not migrate when the memoirs directory already contains Markdown files', async () => {
    const adapter = new MemoryFileAdapter();
    const memory = createMemory({
      title: '已经存在',
      timeText: '2018年秋',
      body: '不会再次迁移。',
    });
    await adapter.writeText(
      `local/com.shinian.memoir/memoirs/${memory.id}.md`,
      serializeMemoirMarkdown(memory, 1),
    );
    await adapter.writeText(
      'local/com.shinian.memoir/meta.json',
      JSON.stringify({ version: 1, preface: '序', afterword: '后记', groups: [], middleSchoolStartYear: 2003, highSchoolStartYear: 2006 }),
    );
    let migrationCalled = false;
    const repository = new FileLibraryRepository({
      memoirDirectory: 'local/com.shinian.memoir/memoirs',
      metaPath: 'local/com.shinian.memoir/meta.json',
      joinPath: async (...parts) => parts.join('/'),
      adapter,
      loadLegacyState: () => {
        migrationCalled = true;
        return { ...createEmptyLibraryState(), memories: [memory] };
      },
      clearLegacyStorage: () => undefined,
      middleSchoolStartYear: 2003,
      highSchoolStartYear: 2006,
    });

    const result = await repository.load();

    expect(result.migratedCount).toBe(0);
    expect(migrationCalled).toBe(false);
    expect(result.state.memories[0]?.title).toBe('已经存在');
  });
});
describe('safe incremental writes', () => {
  const base = 'local/com.shinian.memoir/';
  const meta = base + 'meta.json';
  const dir = base + 'memoirs/';
  const a = createMemory({ title: '甲', timeText: '初二下学期', body: '甲的原文' });
  const b = createMemory({ title: '乙', timeText: '2010年秋', body: '乙的原文' });

  async function setup() {
    const adapter = new MemoryFileAdapter();
    const library = { ...createEmptyLibraryState(), memories: [a, b] };
    const repo = createRepository(adapter, createEmptyLibraryState(), () => {});
    await repo.load();
    await repo.save(library);
    adapter.writes.length = 0;
    return { adapter, repo, library };
  }

  it('writes only one changed body and skips unchanged snapshots', async () => {
    const { adapter, repo, library } = await setup();
    await repo.save(library);
    expect(adapter.writes).toEqual([]);
    await repo.save({ ...library, memories: [{ ...a, body: '更新' }, b] });
    expect(adapter.writes).toEqual([dir + a.id + '.md']);
  });

  it('keeps malformed and externally added Markdown, even on explicit deletion', async () => {
    const { adapter, repo, library } = await setup();
    adapter.files.set(dir + 'notes.md', '普通笔记');
    await repo.load();
    adapter.files.set(dir + 'other.md', '外部添加');
    await repo.save({ ...library, memories: [] });
    expect([...adapter.files.keys()].sort()).toEqual([dir + 'notes.md', dir + 'other.md', meta].sort());
  });

  it('refuses to overwrite or delete a file changed by another editor', async () => {
    const { adapter, repo, library } = await setup();
    const path = dir + a.id + '.md';
    adapter.files.set(path, '修改');
    await expect(repo.save({ ...library, memories: [{ ...a, body: '另一份' }, b] })).rejects.toThrow('其他程序');
    await expect(repo.save({ ...library, memories: [b] })).rejects.toThrow('其他程序');
    expect(adapter.files.get(path)).toBe('修改');
    expect(adapter.writes).toEqual([]);
  });

  it('preserves empty-library settings across restarts and avoids stale migration', async () => {
    const { adapter, repo, library } = await setup();
    const school = { middleSchoolStartYear: 2014, highSchoolStartYear: 2019 };
    await repo.save({ ...library, memories: [], school, book: { ...library.book, author: '测试' } });
    const reloaded = await createRepository(adapter, library, () => {}).load();
    expect(reloaded.state.memories).toHaveLength(0);
    expect(reloaded.state.school).toEqual(school);
    expect(reloaded.state.book.author).toBe('测试');
  });

  it('does not replace unreadable metadata with defaults', async () => {
    const { adapter, repo, library } = await setup();
    adapter.files.set(meta, '{broken');
    await expect(repo.load()).rejects.toThrow('meta.json');
    await expect(repo.save(library)).rejects.toThrow('加载');
    expect(adapter.files.get(meta)).toBe('{broken');
  });

  it('honours a renamed Markdown file without creating a duplicate', async () => {
    const { adapter, repo, library } = await setup();
    adapter.files.delete(dir + a.id + '.md');
    adapter.files.set(dir + '保留文件名.md', serializeMemoirMarkdown(a, 1));
    await repo.load();
    await repo.save({ ...library, memories: [{ ...a, body: '修改后' }, b] });
    expect(adapter.writes).toEqual([dir + '保留文件名.md']);
  });

  it('resumes an interrupted migration before retiring legacy records', async () => {
    const adapter = new MemoryFileAdapter();
    adapter.files.set(dir + a.id + '.md', serializeMemoirMarkdown(a, 1));
    let cleared = false;
    const repo = createRepository(adapter, { ...createEmptyLibraryState(), memories: [a, b] }, () => { cleared = true; });
    expect((await repo.load()).state.memories.map(m => m.id)).toEqual([a.id, b.id]);
    expect(adapter.files.has(dir + b.id + '.md')).toBe(true);
    expect(cleared).toBe(true);
  });
});
