import { sortMemories } from '../time';
import { parseMemoirMarkdown, serializeMemoirMarkdown } from './file-format';
import {
  createEmptyLibraryState,
  loadLibraryState,
  LIBRARY_STORAGE_KEY,
  LEGACY_LIBRARY_STORAGE_KEY,
  LEGACY_MEMORY_STORAGE_KEY,
  parseStoredLibraryState,
  saveLibraryState,
  type LibraryState,
  type MemoryEntry,
} from './memory-store';

export interface FileEntryInfo {
  readonly name: string;
  readonly isFile: boolean;
}

export interface FileLibraryAdapter {
  ensureDirectory(path: string): Promise<void>;
  listDirectory(path: string): Promise<readonly FileEntryInfo[]>;
  exists(path: string): Promise<boolean>;
  readText(path: string): Promise<string>;
  writeText(path: string, content: string): Promise<void>;
  remove(path: string): Promise<void>;
}

export interface LibraryLoadResult {
  readonly state: LibraryState;
  readonly migratedCount: number;
  readonly middleSchoolStartYear: number;
  readonly highSchoolStartYear: number;
}

export interface LibraryRepository {
  readonly kind: 'browser' | 'tauri';
  load(): Promise<LibraryLoadResult>;
  save(state: LibraryState): Promise<void>;
}

interface FileRepositoryOptions {
  readonly memoirDirectory: string;
  readonly metaPath: string;
  readonly joinPath: (...parts: string[]) => Promise<string>;
  readonly adapter: FileLibraryAdapter;
  readonly loadLegacyState: () => LibraryState;
  readonly clearLegacyStorage: () => void;
  readonly middleSchoolStartYear: number;
  readonly highSchoolStartYear: number;
}

interface DesktopMeta {
  readonly version: 1;
  readonly preface: string;
  readonly afterword: string;
  readonly groups: readonly string[];
  readonly middleSchoolStartYear: number;
  readonly highSchoolStartYear: number;
  readonly orderMode?: 'auto' | 'manual';
  readonly book?: LibraryState['book'];
  readonly people?: LibraryState['people'];
  readonly backupDirectoryName?: string | null;
}

export function orderedMemories(state: LibraryState): readonly MemoryEntry[] {
  if (state.orderMode === 'auto') return sortMemories(state.memories, state.school).map((entry) => entry.item);
  return [...state.memories].sort((left, right) => {
    const leftOrder = left.manualOrder ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = right.manualOrder ?? Number.MAX_SAFE_INTEGER;
    return leftOrder - rightOrder || left.createdAt.localeCompare(right.createdAt);
  });
}

function memoirFileName(id: string): string {
  return `${id.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')}.md`;
}

interface StoredFile {
  readonly path: string;
  readonly source: string;
  readonly canonical: string;
}

export class FileLibraryRepository implements LibraryRepository {
  readonly kind = 'tauri' as const;
  private readonly files = new Map<string, StoredFile>();
  private metaSource: string | null = null;
  private ready = false;
  private lastSaved: LibraryState | null = null;

  constructor(private readonly options: FileRepositoryOptions) {}

  private async assertUnchanged(path: string, source: string | null): Promise<void> {
    const { adapter } = this.options;
    const current = await adapter.exists(path) ? await adapter.readText(path) : null;
    if (source !== current) {
      throw new Error('本地文件已被其他程序修改。请先导出当前数据，再重新打开拾年。');
    }
  }

  private async writeAll(state: LibraryState): Promise<void> {
    const { adapter, metaPath, memoirDirectory, joinPath } = this.options;
    const meta: DesktopMeta = {
      version: 1,
      preface: state.book.preface,
      afterword: state.book.afterword,
      groups: [...new Set(state.memories.map((memory) => memory.bookGroup).filter(Boolean))],
      ...state.school,
      orderMode: state.orderMode,
      book: state.book,
      people: state.people,
      backupDirectoryName: state.backupDirectoryName,
    };
    const metaText = JSON.stringify(meta, null, 2);
    if (this.lastSaved && this.lastSaved.memories === state.memories &&
        this.lastSaved.orderMode === state.orderMode && this.lastSaved.school === state.school) {
      // Book settings and person corrections do not change any Markdown.
      if (metaText !== this.metaSource) {
        await this.assertUnchanged(metaPath, this.metaSource);
        await adapter.writeText(metaPath, metaText);
        this.metaSource = metaText;
      }
      return;
    }
    this.lastSaved = null;
    const keep = new Set<string>();
    const paths = new Set<string>();
    const pending = new Map<string, StoredFile>();
    for (const [index, memory] of orderedMemories(state).entries()) {
      const previous = this.files.get(memory.id);
      const path = previous?.path ?? await joinPath(memoirDirectory, memoirFileName(memory.id));
      if (keep.has(memory.id) || paths.has(path.toLowerCase())) {
        throw new Error('篇目标识重复，已停止保存。');
      }
      keep.add(memory.id);
      paths.add(path.toLowerCase());
      const canonical = serializeMemoirMarkdown(memory, index + 1);
      if (canonical === previous?.canonical) continue;
      await this.assertUnchanged(path, previous?.source ?? null);
      pending.set(memory.id, { path, source: canonical, canonical });
    }

    // Only delete files we successfully parsed and still own. Never sweep the directory.
    const removed = [...this.files].filter(([id]) => !keep.has(id));
    for (const [, file] of removed) await this.assertUnchanged(file.path, file.source);
    if (metaText !== this.metaSource) await this.assertUnchanged(metaPath, this.metaSource);

    for (const [id, file] of pending) {
      await adapter.writeText(file.path, file.source);
      this.files.set(id, file);
    }
    if (metaText !== this.metaSource) {
      await adapter.writeText(metaPath, metaText);
      this.metaSource = metaText;
    }
    for (const [id, file] of removed) {
      await adapter.remove(file.path);
      this.files.delete(id);
    }
    this.lastSaved = state;
  }

  private async loadMemories(): Promise<readonly MemoryEntry[]> {
    const { adapter, memoirDirectory, joinPath } = this.options;
    const entries = await adapter.listDirectory(memoirDirectory);
    const memories: MemoryEntry[] = [];
    for (const entry of entries) {
      if (!entry.isFile || !entry.name.toLowerCase().endsWith('.md')) continue;
      const path = await joinPath(memoirDirectory, entry.name);
      const source = await adapter.readText(path);
      const memory = parseMemoirMarkdown(source);
      if (!memory) continue;
      if (this.files.has(memory.id)) throw new Error('检测到重复篇目标识，请先检查 memoirs 目录中的副本。');
      this.files.set(memory.id, {
        path, source, canonical: serializeMemoirMarkdown(memory, (memory.manualOrder ?? 0) + 1),
      });
      memories.push(memory);
    }
    return memories.sort((a, b) =>
      (a.manualOrder ?? Infinity) - (b.manualOrder ?? Infinity) || a.createdAt.localeCompare(b.createdAt));
  }

  private async loadMeta(): Promise<LibraryState> {
    const { adapter, metaPath, middleSchoolStartYear, highSchoolStartYear } = this.options;
    if (!(await adapter.exists(metaPath))) {
      return { ...createEmptyLibraryState(), school: { middleSchoolStartYear, highSchoolStartYear } };
    }

    this.metaSource = await adapter.readText(metaPath);
    try {
      const meta = JSON.parse(this.metaSource) as DesktopMeta;
      if (meta.version !== 1) throw new Error();
      return parseStoredLibraryState(JSON.stringify({
        version: 3,
        memories: [],
        school: { middleSchoolStartYear: meta.middleSchoolStartYear, highSchoolStartYear: meta.highSchoolStartYear },
        orderMode: meta.orderMode,
        book: {
          ...meta.book,
          preface: meta.preface ?? meta.book?.preface,
          afterword: meta.afterword ?? meta.book?.afterword,
        },
        people: meta.people,
        backupDirectoryName: meta.backupDirectoryName,
      }));
    } catch {
      throw new Error('无法读取 meta.json，已停止写入。请检查文件或从备份恢复。');
    }
  }

  async load(): Promise<LibraryLoadResult> {
    this.ready = false;
    this.lastSaved = null;
    this.files.clear();
    this.metaSource = null;
    await this.options.adapter.ensureDirectory(this.options.memoirDirectory);
    const meta = await this.loadMeta();
    const memories = await this.loadMemories();
    let state: LibraryState = { ...meta, memories };
    let migratedCount = 0;
    if (this.metaSource === null) {
      // Resume interrupted migration, keeping any files already written.
      const legacy = this.options.loadLegacyState();
      const missing = legacy.memories.filter((memory) => !this.files.has(memory.id));
      if (legacy.memories.length && (!memories.length || missing.length < legacy.memories.length)) {
        state = { ...legacy, memories: [...memories, ...missing] };
        await this.writeAll(state);
        this.options.clearLegacyStorage();
        migratedCount = missing.length;
      }
    }
    this.lastSaved = state;
    this.ready = true;
    return { state, migratedCount, ...state.school };
  }

  async save(state: LibraryState): Promise<void> {
    if (!this.ready) throw new Error('请先成功加载本地数据。');
    await this.writeAll(state);
  }
}

export class BrowserLibraryRepository implements LibraryRepository {
  readonly kind = 'browser' as const;
  private source: string | null | undefined;

  load(): Promise<LibraryLoadResult> {
    const state = loadLibraryState(localStorage);
    this.source = localStorage.getItem(LIBRARY_STORAGE_KEY);
    return Promise.resolve({ state, migratedCount: 0, ...state.school });
  }

  save(state: LibraryState): Promise<void> {
    if (localStorage.getItem(LIBRARY_STORAGE_KEY) !== this.source) {
      return Promise.reject(new Error('其他窗口已修改篇目。请先导出当前数据，再重新打开拾年。'));
    }
    if (!saveLibraryState(localStorage, state)) {
      return Promise.reject(new Error('浏览器本地存储写入失败。'));
    }
    this.source = localStorage.getItem(LIBRARY_STORAGE_KEY);
    return Promise.resolve();
  }
}

async function createTauriRepository(): Promise<LibraryRepository> {
  const [{ appLocalDataDir, join }, fs] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/plugin-fs'),
  ]);
  const appData = await appLocalDataDir();
  const memoirDirectory = await join(appData, 'memoirs');
  const metaPath = await join(appData, 'meta.json');
  return new FileLibraryRepository({
    memoirDirectory,
    metaPath,
    joinPath: join,
    middleSchoolStartYear: 2003,
    highSchoolStartYear: 2006,
    loadLegacyState: () => loadLibraryState(localStorage),
    clearLegacyStorage: () => {
      for (const key of [LIBRARY_STORAGE_KEY, LEGACY_LIBRARY_STORAGE_KEY, LEGACY_MEMORY_STORAGE_KEY]) {
        localStorage.removeItem(key);
      }
    },
    adapter: {
      ensureDirectory: (path) => fs.mkdir(path, { recursive: true }),
      listDirectory: async (path) =>
        (await fs.readDir(path)).map((entry) => ({
          name: entry.name,
          isFile: entry.isFile,
        })),
      exists: (path) => fs.exists(path),
      readText: (path) => fs.readTextFile(path),
      writeText: async (path, content) => {
        const temporary = path + '.' + crypto.randomUUID() + '.tmp';
        try {
          await fs.writeTextFile(temporary, content);
          await fs.rename(temporary, path);
        } catch (error) {
          await fs.remove(temporary).catch(() => undefined);
          throw error;
        }
      },
      remove: (path) => fs.remove(path),
    },
  });
}

export async function createLibraryRepository(): Promise<LibraryRepository> {
  return '__TAURI_INTERNALS__' in window ? createTauriRepository() : new BrowserLibraryRepository();
}