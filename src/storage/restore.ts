import type JSZip from 'jszip';
import { parseStoredLibraryState, withNormalizedManualOrder, type LibraryState } from './memory-store';

const MAX_METADATA = 64 * 1024 * 1024;
const TOO_LARGE = '备份过大，请使用不超过 64 MB 的 JSON 数据。';

export function parseBackup(text: string): LibraryState {
  const data = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (data?.schema !== 'shinian-memoir/v3' || data.library?.version !== 3 ||
      !Array.isArray(data.library.memories) || !data.library.book || !data.library.people) {
    throw new Error('请选择拾年导出的 ZIP、metadata.json 或拾年备份.json。');
  }
  const state = parseStoredLibraryState(JSON.stringify(data.library));
  const ids = new Set<string>();
  if (state.memories.length !== data.library.memories.length) {
    throw new Error('备份中有不完整的篇目，已取消恢复。');
  }
  for (const { id } of state.memories) {
    const key = id.toLowerCase();
    if (ids.has(key) || !/^[\w-]{1,128}$/.test(id) || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(id)) {
      throw new Error('备份包含无效或重复的篇目标识，已取消恢复。');
    }
    ids.add(key);
  }
  return state;
}

async function readMetadata(entry: JSZip.JSZipObject): Promise<string> {
  // JSZip's public stream API is missing from its JSZipObject declarations.
  const file = entry as JSZip.JSZipObject & {
    internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>;
  };
  return new Promise((resolve, reject) => {
    const stream = file.internalStream('uint8array');
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = '';
    stream.on('data', chunk => {
      bytes += chunk.byteLength;
      if (bytes > MAX_METADATA) {
        stream.pause();
        reject(new Error(TOO_LARGE));
        return;
      }
      text += decoder.decode(chunk, { stream: true });
    }).on('end', () => resolve(text + decoder.decode())).on('error', reject).resume();
  });
}

export async function readBackup(file: File): Promise<LibraryState> {
  if (file.size > MAX_METADATA) throw new Error(TOO_LARGE);
  if (/\.json$/i.test(file.name)) return parseBackup(await file.text());
  const { default: Zip } = await import('jszip');
  const zip = await Zip.loadAsync(await file.arrayBuffer());
  const entry = zip.file('metadata.json');
  if (!entry) throw new Error('压缩包中缺少 metadata.json。');
  return parseBackup(await readMetadata(entry));
}

/** Existing entries always win. A backup cannot grant directory access. */
export function planRestore(current: LibraryState, incoming: LibraryState) {
  const ids = new Set(current.memories.map(({ id }) => id.toLowerCase()));
  const added = incoming.memories.filter(({ id }) => !ids.has(id.toLowerCase()));
  const full = current.memories.length === 0;
  const combined = [...current.memories, ...added];
  const state: LibraryState = full
    ? { ...incoming, backupDirectoryName: current.backupDirectoryName }
    : { ...current, memories: current.orderMode === 'manual' ? withNormalizedManualOrder(combined) : combined };
  return { state, full, added: added.length, skipped: incoming.memories.length - added.length };
}
