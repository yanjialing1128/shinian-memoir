import { setupTheme, renderActivity } from './workspace';
import { inferDates } from './time/infer';
import { promptCard, setupRevisit } from './revisit';
import './studio.css';
import './rail.css';
import { byWritingDate, localDay } from './time/writing-date';

import { bookFileName, renderBookHtml } from './book/render-book';
import { buildBook, type BookDocument } from './book/build-book';
import { SaveQueue } from './storage/save-queue';
import { planRestore, readBackup } from './storage/restore';
import {
  generateTitle,
  importDocumentFiles,
  type ImportedDocumentDraft,
} from './documents';
import { listDetectedPeople } from './people/build-index';
import { createDictation, type DictationController } from './speech/dictation';
import {
  chooseBackupDirectory,
  ensureDirectoryPermission,
  forgetBackupDirectory,
  restoreDirectoryHandle,
  supportsDirectoryBackup,
  writeDirectoryBackup,
} from './storage/directory-backup';
import { createLibraryExportBlob } from './storage/export-data';
import {
  createEmptyLibraryState,
  createMemory,
  updateMemory,
  withNormalizedManualOrder,
  type LibraryState,
  type MemoryEntry,
  type PeopleCorrections,
} from './storage/memory-store';
import {
  createLibraryRepository,
  orderedMemories,
} from './storage/library-repository';
import { academicStageLabel, parseTime, type TimePrecision } from './time';



function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Missing required element: ${selector}`);
  }
  return element;
}

let library: LibraryState = createEmptyLibraryState();
let importDrafts: readonly ImportedDocumentDraft[] = [];
let currentBook: BookDocument | null = null;
let draggedMemoryId: string | null = null;

interface TimelinePointerDragState {
  readonly sourceId: string;
  readonly pointerId: number;
  readonly startY: number;
  readonly row: HTMLElement;
  targetId: string | null;
  placement: 'before' | 'after';
}

let timelinePointerDrag: TimelinePointerDragState | null = null;
let backupDirectory: FileSystemDirectoryHandle | null = null;
let backupTimer: number | null = null;
let backupRunning = false;
let dictationBaseText = '';
let dictationInterim = '';
let editorDictationBase = '';
let selectedMemoryId: string | null = library.memories[0]?.id ?? null;
let isCreatingMemory = false;
const timelineSelection = new Set<string>();

const fileInput = requireElement<HTMLInputElement>('#file-input');
const dropImportButton = requireElement<HTMLButtonElement>('#drop-import-button');
const dropZone = requireElement<HTMLDivElement>('#drop-zone');
const manualAddButton = requireElement<HTMLButtonElement>('#manual-add-button');
const searchInput = requireElement<HTMLInputElement>('#search-input');
const searchStatus = requireElement<HTMLSpanElement>('#search-status');
const entryList = requireElement<HTMLDivElement>('#entry-list');
const editorSurface = requireElement<HTMLElement>('#editor-surface');
const librarySummary = requireElement<HTMLParagraphElement>('#library-summary');
const orderButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-order-mode]')];
const viewButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-view]')];
const viewPanels = [...document.querySelectorAll<HTMLElement>('[data-view-panel]')];
const importDialog = requireElement<HTMLDialogElement>('#import-dialog');
const importList = requireElement<HTMLDivElement>('#import-list');
const importStatus = requireElement<HTMLParagraphElement>('#import-status');
const confirmImportButton = requireElement<HTMLButtonElement>('#confirm-import-button');
const editDialog = requireElement<HTMLDialogElement>('#edit-dialog');
const editForm = requireElement<HTMLFormElement>('#edit-form');
const editTimePreview = requireElement<HTMLDivElement>('#edit-time-preview');
const editStatus = requireElement<HTMLParagraphElement>('#edit-status');
const editTimeInput = editForm.elements.namedItem('timeText');
const regenerateTitleButton = requireElement<HTMLButtonElement>('#regenerate-title-button');
const voiceInputButton = requireElement<HTMLButtonElement>('#voice-input-button');
const voiceStatus = requireElement<HTMLParagraphElement>('#voice-status');
const groupOptions = requireElement<HTMLDataListElement>('#group-options');
const peopleDialog = requireElement<HTMLDialogElement>('#people-dialog');
const peopleList = requireElement<HTMLDivElement>('#people-list');
const extraPersonInput = requireElement<HTMLInputElement>('#extra-person-input');
const addExtraPersonButton = requireElement<HTMLButtonElement>('#add-extra-person-button');
const bookDialog = requireElement<HTMLDialogElement>('#book-dialog');
const bookFrame = requireElement<HTMLIFrameElement>('#book-frame');
const bookPreviewTitle = requireElement<HTMLHeadingElement>('#book-preview-title');
const previewBookButton = requireElement<HTMLButtonElement>('#preview-book-button');
const downloadBookButton = requireElement<HTMLButtonElement>('#download-book-button');
const downloadEpubButton = requireElement<HTMLButtonElement>('#download-epub-button');
const printBookButton = requireElement<HTMLButtonElement>('#print-book-button');
const bookStatus = requireElement<HTMLParagraphElement>('#book-status');
const selectedCount = requireElement<HTMLElement>('#selected-count');
const toast = requireElement<HTMLDivElement>('#toast');
const bookTitleInput = requireElement<HTMLInputElement>('#book-title');
const bookSubtitleInput = requireElement<HTMLInputElement>('#book-subtitle');
const bookAuthorInput = requireElement<HTMLInputElement>('#book-author');
const bookPrefaceInput = requireElement<HTMLTextAreaElement>('#book-preface');
const bookAfterwordInput = requireElement<HTMLTextAreaElement>('#book-afterword');
const chapterModeSelect = requireElement<HTMLSelectElement>('#chapter-mode');
const peopleIndexButton = requireElement<HTMLButtonElement>('#open-people-index-button');
const exportDataButton = requireElement<HTMLButtonElement>('#export-data-button');
const chooseBackupButton = requireElement<HTMLButtonElement>('#choose-backup-button');
const forgetBackupButton = requireElement<HTMLButtonElement>('#forget-backup-button');
const backupStatus = requireElement<HTMLParagraphElement>('#backup-status');
const timelineList = requireElement<HTMLDivElement>('#timeline-list');
const timelineOrderMode = requireElement<HTMLSelectElement>('#timeline-order-mode');
let writtenView = false;
const writtenOrder = requireElement<HTMLSelectElement>('#written-order');
const writtenGroup = requireElement<HTMLSelectElement>('#written-group');
const timelineGroupMode = requireElement<HTMLSelectElement>('#timeline-group-mode');
const timelineSelectedCount = requireElement<HTMLElement>('#timeline-selected-count');
const timelineBatchTime = requireElement<HTMLInputElement>('#timeline-batch-time');
const timelineBatchTimeButton = requireElement<HTMLButtonElement>('#timeline-batch-time-button');
const timelineBatchDeleteButton = requireElement<HTMLButtonElement>('#timeline-batch-delete-button');
const timelineSelectAllButton = requireElement<HTMLButtonElement>('#timeline-select-all');
const timelineBatchActions = requireElement<HTMLDivElement>('#timeline-batch-actions');
const timelineClearSelectionButton = requireElement<HTMLButtonElement>('#timeline-clear-selection');
const bookSelectionList = requireElement<HTMLDivElement>('#book-selection-list');
const dataSearchInput = requireElement<HTMLInputElement>('#data-search-input');
const dataSearchResults = requireElement<HTMLDivElement>('#data-search-results');

let toastTimer: number | undefined;
function showToast(message: string, tone: 'normal' | 'error' | 'success' = 'normal'): void {
  toast.textContent = message;
  toast.dataset.tone = tone;
  toast.classList.add('is-visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 3600);
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function updateBackupStatus(message: string, tone: 'normal' | 'error' | 'success' = 'normal'): void {
  backupStatus.textContent = message;
  backupStatus.dataset.tone = tone;
  forgetBackupButton.classList.toggle('is-hidden', !backupDirectory);
}

let timelineCache: { state: LibraryState; ordered: readonly MemoryEntry[] } | undefined;

function getTimelineMemories(): readonly MemoryEntry[] {
  if (!timelineCache || timelineCache.state.memories !== library.memories ||
      timelineCache.state.orderMode !== library.orderMode || timelineCache.state.school !== library.school) {
    timelineCache = { state: library, ordered: orderedMemories(library) };
  }
  return timelineCache.ordered;
}

function scheduleDirectoryBackup(): void {
  if (!backupDirectory) return;
  if (backupTimer !== null) window.clearTimeout(backupTimer);
  backupTimer = window.setTimeout(() => void runDirectoryBackup(), 900);
}

async function runDirectoryBackup(): Promise<void> {
  if (!backupDirectory) return;
  if (backupRunning) { backupPending = true; return; }
  const directory = backupDirectory;
  backupRunning = true;
  updateBackupStatus('自动备份：正在写入……');
  try {
    const granted = await ensureDirectoryPermission(directory, false);
    if (backupDirectory !== directory) return;
    if (!granted) {
      updateBackupStatus('自动备份：需要重新授权文件夹', 'error');
      return;
    }
    const count = await writeDirectoryBackup(directory, library, getTimelineMemories());
    if (backupDirectory !== directory) return;
    const time = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    updateBackupStatus(`自动备份：${backupDirectory.name} · ${count} 篇 · ${time}`, 'success');
  } catch (error) {
    const message = error instanceof Error ? error.message : '自动备份失败。';
    updateBackupStatus(`自动备份：${message}`, 'error');
  } finally {
    backupRunning = false;
    if (backupPending) { backupPending = false; scheduleDirectoryBackup(); }
  }
}

const app = requireElement<HTMLElement>('#app');
const storageNotice = requireElement<HTMLElement>('#storage-notice');
const retryButton = requireElement<HTMLButtonElement>('#retry-save');
const middleYear = requireElement<HTMLInputElement>('#middle-year');
const highYear = requireElement<HTMLInputElement>('#high-year');
let saves: SaveQueue | null = null;
let backupPending = false;
let dirty = false;
let composing = false;
let autosaveTimer: number | undefined;
const draftKey = 'shinian-memoir:writing-draft:v1';

function showStorageError(message: string): void {
  storageNotice.hidden = !message;
  requireElement<HTMLElement>('#storage-message').textContent = message;
  retryButton.textContent = saves ? '重试保存' : '重新加载';
}

function saveStateChanged(): void {
  if (!saves) return;
  const failed = saves.error;
  showStorageError(failed ? '更改尚未保存。' + failed.message : '');
  if (!dirty) {
    if (failed) editorStatus('error', '保存失败');
    else if (saves.busy) editorStatus('saving', '保存中…');
    else if (selectedMemoryId) editorStatus('saved', '已保存');
  }
  if (!saves.busy && !failed) {
    if (!dirty) clearDraft();
    scheduleDirectoryBackup();
  }
}

function persist(nextLibrary: LibraryState): boolean {
  if (!saves) return false;
  library = nextLibrary;
  saves.push(library);
  return true;
}

function fillSettings(): void {
  bookTitleInput.value = library.book.title;
  bookSubtitleInput.value = library.book.subtitle;
  bookAuthorInput.value = library.book.author;
  bookPrefaceInput.value = library.book.preface;
  bookAfterwordInput.value = library.book.afterword;
  chapterModeSelect.value = library.book.chapterMode;
  middleYear.value = String(library.school.middleSchoolStartYear);
  highYear.value = String(library.school.highSchoolStartYear);
}

async function initializeStorage(): Promise<void> {
  app.inert = true;
  try {
    const repository = await createLibraryRepository();
    const loaded = await repository.load();
    library = loaded.state;
    selectedMemoryId = getTimelineMemories()[0]?.id ?? null;
    fillSettings();
    saves = new SaveQueue(state => repository.save(state), saveStateChanged);
    requireElement<HTMLElement>('#storage-description').textContent = repository.kind === 'tauri'
      ? '桌面版将每篇回忆保存为独立 Markdown 文件。数据位于本机应用数据目录 com.shinian.memoir，书籍设置保存在 meta.json。'
      : '网页版将篇目保存在当前浏览器中。清理网站数据前，请先导出 ZIP 备份。';
    renderWorkspace();
    restoreDraft();
    if (loaded.migratedCount > 0) showToast('已迁移 ' + loaded.migratedCount + ' 篇到本地文件', 'success');
    app.inert = false;
  } catch (error) {
    saves = null;
    showStorageError(error instanceof Error ? error.message : '无法读取本地数据。');
    return;
  }
  await initializeBackup().catch(() => updateBackupStatus('自动备份未连接，请重新选择文件夹。', 'error'));
}

retryButton.addEventListener('click', () => {
  if (saves) saves.push(library);
  else location.reload();
});

async function initializeBackup(): Promise<void> {
  if (!supportsDirectoryBackup()) {
    chooseBackupButton.disabled = true;
    updateBackupStatus('自动备份：当前浏览器不支持');
    return;
  }
  backupDirectory = await restoreDirectoryHandle();
  if (!backupDirectory) {
    updateBackupStatus('自动备份：未开启');
    return;
  }
  const granted = await ensureDirectoryPermission(backupDirectory, false);
  updateBackupStatus(
    granted ? `自动备份：${backupDirectory.name} · 已连接` : '自动备份：文件夹需要重新授权',
    granted ? 'success' : 'error',
  );
}

function getVisibleMemories(): readonly MemoryEntry[] {
  const term = searchInput.value.trim().toLocaleLowerCase('zh-CN');
  const timeline = getTimelineMemories();
  if (!term) return timeline;
  const day = /^写于 (\d{4}-\d{2}-\d{2})$/.exec(term)?.[1];
  if (day) return timeline.filter(memory => memory.writtenOn === day);
  return timeline.filter(
    (memory) =>
      memory.title.toLocaleLowerCase('zh-CN').includes(term) ||
      memory.body.toLocaleLowerCase('zh-CN').includes(term) ||
      Boolean(memory.writtenOn?.includes(term)) ||
      memory.timeText.toLocaleLowerCase('zh-CN').includes(term) ||
      memory.bookGroup.toLocaleLowerCase('zh-CN').includes(term),
  );
}

function appendHighlightedText(container: HTMLElement, text: string, term: string): void {
  container.replaceChildren();
  if (!term) {
    container.textContent = text;
    return;
  }
  const lowerText = text.toLocaleLowerCase('zh-CN');
  const lowerTerm = term.toLocaleLowerCase('zh-CN');
  let cursor = 0;
  let matchIndex = lowerText.indexOf(lowerTerm, cursor);
  if (matchIndex === -1) {
    container.textContent = text;
    return;
  }
  while (matchIndex !== -1) {
    if (matchIndex > cursor) container.append(text.slice(cursor, matchIndex));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(matchIndex, matchIndex + term.length);
    container.append(mark);
    cursor = matchIndex + term.length;
    matchIndex = lowerText.indexOf(lowerTerm, cursor);
  }
  if (cursor < text.length) container.append(text.slice(cursor));
}

function excerptAround(text: string, term: string, maximum = 180): string {
  if (!term || text.length <= maximum) return text;
  const index = text.toLocaleLowerCase('zh-CN').indexOf(term.toLocaleLowerCase('zh-CN'));
  if (index === -1) return `${text.slice(0, maximum)}……`;
  const start = Math.max(0, index - 65);
  const end = Math.min(text.length, start + maximum);
  return `${start > 0 ? '……' : ''}${text.slice(start, end)}${end < text.length ? '……' : ''}`;
}

function refreshGroupOptions(): void {
  const groups = [...new Set(library.memories.map((memory) => memory.bookGroup).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, 'zh-CN'));
  groupOptions.replaceChildren();
  for (const group of groups) {
    const option = document.createElement('option');
    option.value = group;
    groupOptions.append(option);
  }
}

function renderTimePreview(container: HTMLElement, rawText: string): void {
  container.replaceChildren();
  if (!rawText.trim()) {
    container.className = 'time-preview';
    const dot = document.createElement('span');
    dot.className = 'time-preview__dot';
    container.append(dot, '输入时间后显示识别结果。');
    return;
  }
  const parsed = parseTime(rawText, library.school);
  const badge = document.createElement('span');
  badge.className = 'time-preview__badge';
  if (!parsed.resolved) {
    container.className = 'time-preview time-preview--unknown';
    badge.textContent = '暂未识别';
    container.append(badge, '会保留原文，并排在时间线末尾。');
    return;
  }
  container.className = 'time-preview time-preview--resolved';
  badge.textContent = parsed.confidence === 'exact' ? '已识别' : '推算时间';
  const normalized = document.createElement('strong');
  normalized.textContent = parsed.normalized;
  container.append(badge, normalized);
}
function setBookSettings(changes: Partial<LibraryState['book']>): void {
  persist({ ...library, book: { ...library.book, ...changes } });
}

function createActionButton(label: string, action: string, extraClass = ''): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `entry-action ${extraClass}`.trim();
  button.dataset.action = action;
  button.textContent = label;
  return button;
}

function createEntryCard(memory: MemoryEntry, position: number, manualMode: boolean): HTMLElement {
  const searchTerm = searchInput.value.trim();
  const card = document.createElement('article');
  card.className = 'entry-card';
  card.dataset.id = memory.id;
  card.draggable = !searchTerm;
  card.classList.toggle('is-active', memory.id === selectedMemoryId);

  const order = document.createElement('div');
  order.className = 'entry-card__order';
  order.textContent = String(position).padStart(2, '0');
  const dragHandle = document.createElement('span');
  dragHandle.className = 'drag-handle';
  dragHandle.title = '拖拽调整顺序';
  dragHandle.setAttribute('aria-hidden', 'true');
  dragHandle.textContent = '⠿';

  const content = document.createElement('div');
  content.className = 'entry-card__content';
  const top = document.createElement('div');
  top.className = 'entry-card__top';

  const selectionLabel = document.createElement('label');
  selectionLabel.className = 'book-check';
  const selection = document.createElement('input');
  selection.type = 'checkbox';
  selection.checked = memory.includedInBook;
  selection.dataset.action = 'toggle-book';
  selection.setAttribute('aria-label', `将《${memory.title}》收录进书稿`);
  const selectionText = document.createElement('span');
  selectionText.textContent = memory.includedInBook ? '已收录' : '未收录';
  selectionLabel.append(selection, selectionText);

  const titleWrap = document.createElement('div');
  titleWrap.className = 'entry-card__title-wrap';
  const title = document.createElement('button');
  title.type = 'button';
  title.className = 'entry-title';
  title.dataset.action = 'select';
  appendHighlightedText(title, memory.title, searchTerm);
  titleWrap.append(title);
  if (memory.titleOrigin === 'generated') {
    const generatedTag = document.createElement('span');
    generatedTag.className = 'origin-tag';
    generatedTag.textContent = '自动拟题';
    titleWrap.append(generatedTag);
  }

  const actions = document.createElement('div');
  actions.className = 'entry-card__actions';
  if (manualMode) {
    const up = createActionButton('↑', 'move-up', 'entry-action--move');
    const down = createActionButton('↓', 'move-down', 'entry-action--move');
    up.setAttribute('aria-label', '上移');
    down.setAttribute('aria-label', '下移');
    actions.append(up, down);
  }
  actions.append(createActionButton('编辑', 'edit'), createActionButton('删除', 'delete', 'entry-action--danger'));
  top.append(titleWrap, selectionLabel, actions);

  const meta = document.createElement('div');
  meta.className = 'entry-card__meta';
  const rawTime = document.createElement('span');
  rawTime.className = 'raw-time';
  rawTime.textContent = memory.timeText + (memory.writtenOn ? '  /  ' + memory.writtenOn : '');
  meta.append(rawTime);
  if (memory.bookGroup) {
    const group = document.createElement('span');
    group.className = 'group-badge';
    group.textContent = memory.bookGroup;
    meta.append(group);
  }
  if (memory.sourceFileName) {
    const source = document.createElement('span');
    source.className = 'source-file';
    source.textContent = memory.sourceFileName;
    meta.append(source);
  }

  const body = document.createElement('p');
  body.className = 'entry-card__excerpt';
  if (searchTerm) appendHighlightedText(body, excerptAround(memory.body, searchTerm), searchTerm);
  else body.textContent = memory.body.slice(0, 60);

  content.append(top, meta, body);
  card.append(order, dragHandle, content);
  return card;
}

let activitySource: typeof library.memories | undefined;
function renderEntryList(): void {
  if (activitySource !== library.memories) {
    activitySource = library.memories;
    renderActivity(library.memories, day => {
      const filter = '写于 ' + day;
      searchInput.value = searchInput.value === filter ? '' : filter;
      renderEntryList();
      searchInput.focus();
    });
  }
  const visible = getVisibleMemories();
  const term = searchInput.value.trim();
  entryList.replaceChildren();
  librarySummary.textContent = `${library.memories.length} 篇 · 已选 ${library.memories.filter((item) => item.includedInBook).length} 篇`;
  searchStatus.textContent = term ? `${visible.length} 个搜索结果` : '';

  if (visible.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = term
      ? '<p>没有找到匹配的篇章。</p><span>试试更短的关键词，或搜索分组名称。</span>'
      : '<p>这里还没有篇章。</p><span>导入一份 Word、PDF 或 Markdown 文档开始。</span>';
    entryList.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  visible.forEach((memory, index) => {
    fragment.append(createEntryCard(memory, index + 1, library.orderMode === 'manual'));
  });
  entryList.append(fragment);
}

function timelineGroupFor(memory: MemoryEntry): { readonly key: string; readonly title: string } {
  if (writtenView) {
    if (writtenGroup.value === 'none') return { key: 'all', title: '全部篇目' };
    const day = memory.writtenOn;
    if (!day) return { key: 'unknown', title: '写作日期待补' };
    const title = day.slice(0, 4) + '年' + (writtenGroup.value === 'month' ? Number(day.slice(5, 7)) + '月' : '');
    return { key: title, title };
  }
  const mode = timelineGroupMode.value;
  if (mode === 'none') return { key: 'all', title: '全部篇目' };
  if (mode === 'group') {
    const title = memory.bookGroup.trim() || '未分组';
    return { key: `group-${title}`, title };
  }

  const parsed = parseTime(memory.timeText, library.school);
  if (!parsed.resolved || !parsed.range) return { key: 'unknown', title: '时间待考' };
  const date = new Date(parsed.range.midDay * 86_400_000);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  if (mode === 'year') return { key: `year-${year}`, title: `${year}年` };

  const startYear = month >= 9 ? year : year - 1;
  const grade = academicStageLabel(startYear, library.school);
  return {
    key: `stage-${startYear}`,
    title: grade ? `${grade} · ${startYear}—${startYear + 1}` : `${startYear}—${startYear + 1} 学年`,
  };
}

function timelinePrecisionLabel(precision: TimePrecision): string {
  switch (precision) {
    case 'day':
      return '精确日期';
    case 'month':
      return '月份';
    case 'season':
      return '季节';
    case 'semester':
      return '学期';
    case 'academic-year':
      return '学年';
    case 'year':
      return '年份';
    case 'fuzzy':
      return '模糊时间';
    case 'unknown':
      return '待识别';
  }
}
function createTimelineDragHandle(enabled: boolean): HTMLButtonElement {
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'timeline-drag-handle';
  handle.draggable = false;
  handle.disabled = !enabled;
  handle.title = enabled ? '拖拽调整顺序' : '切换到手动顺序后可拖拽';
  handle.setAttribute('aria-label', handle.title);
  handle.innerHTML = `
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <circle cx="5" cy="3" r="1.2"></circle>
      <circle cx="11" cy="3" r="1.2"></circle>
      <circle cx="5" cy="8" r="1.2"></circle>
      <circle cx="11" cy="8" r="1.2"></circle>
      <circle cx="5" cy="13" r="1.2"></circle>
      <circle cx="11" cy="13" r="1.2"></circle>
    </svg>
  `;
  return handle;
}

function createTimelineRow(memory: MemoryEntry): HTMLElement {
  const parsed = parseTime(memory.timeText, library.school);
  const row = document.createElement('article');
  const manualMode = !writtenView && library.orderMode === 'manual';
  row.className = manualMode ? 'timeline-row is-manual' : 'timeline-row';
  row.dataset.id = memory.id;
  row.draggable = false;

  const dragHandle = createTimelineDragHandle(manualMode);

  const selectLabel = document.createElement('label');
  selectLabel.className = 'timeline-select';
  const select = document.createElement('input');
  select.type = 'checkbox';
  select.dataset.role = 'timeline-select';
  select.setAttribute('aria-label', '选择《' + memory.title + '》');
  select.checked = timelineSelection.has(memory.id);
  selectLabel.append(select);

  const main = document.createElement('div');
  main.className = 'timeline-row__main';
  const title = document.createElement('button');
  title.type = 'button';
  title.className = 'timeline-row__title';
  title.dataset.action = 'timeline-edit';
  title.textContent = memory.title;
  const meta = document.createElement('div');
  meta.className = 'timeline-row__meta';
  const rawTime = memory.timeText.trim();
  if (rawTime) {
    const rawTimeLabel = document.createElement('span');
    const written = memory.writtenOn ? '写于 ' + memory.writtenOn : '写作日期待补';
    rawTimeLabel.textContent = writtenView ? written : '回忆 · ' + rawTime;
    const precisionLabel = document.createElement('span');
    precisionLabel.className = 'timeline-row__precision';
    precisionLabel.textContent = writtenView ? '回忆 · ' + rawTime : written;
    rawTimeLabel.title = parsed.resolved ? parsed.normalized : timelinePrecisionLabel(parsed.precision);
    meta.append(rawTimeLabel, precisionLabel);
  }
  main.append(title, meta);

  const bookmark = document.createElement('button');
  bookmark.type = 'button';
  bookmark.className = memory.includedInBook
    ? 'timeline-bookmark is-active'
    : 'timeline-bookmark';
  bookmark.dataset.action = 'timeline-toggle-include';
  bookmark.setAttribute('aria-pressed', String(memory.includedInBook));
  bookmark.title = memory.includedInBook ? '已加入书稿，点击移出' : '加入书稿';
  bookmark.setAttribute('aria-label', bookmark.title);
  bookmark.innerHTML = `
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M6 3.75h12v17l-6-4-6 4v-17Z" fill="${memory.includedInBook ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"></path>
    </svg>
  `;
  const actions = document.createElement('div');
  actions.className = 'timeline-row__actions';
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'text-button';
  edit.dataset.action = 'timeline-edit';
  edit.textContent = '编辑';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'text-button';
  remove.dataset.action = 'timeline-delete';
  remove.textContent = '删除';
  actions.append(edit, remove);

  row.append(dragHandle, selectLabel, main, bookmark, actions);
  return row;
}

function renderTimelineView(): void {
  const memories = writtenView
    ? byWritingDate(getTimelineMemories(), writtenOrder.value === 'asc')
    : getTimelineMemories();
  timelineList.replaceChildren();
  timelineSelectedCount.textContent = `已选 ${timelineSelection.size} 篇`;
  timelineBatchActions.hidden = timelineSelection.size === 0;

  if (memories.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '还没有篇目。请先在“设置与数据”中导入文档。';
    timelineList.append(empty);
    return;
  }

  const groups = new Map<string, { title: string; memories: MemoryEntry[] }>();
  for (const memory of memories) {
    const group = timelineGroupFor(memory);
    const existing = groups.get(group.key);
    if (existing) existing.memories.push(memory);
    else groups.set(group.key, { title: group.title, memories: [memory] });
  }

  for (const group of groups.values()) {
    const section = document.createElement('section');
    section.className = 'timeline-group';
    const heading = document.createElement('h2');
    heading.textContent = group.title;
    const list = document.createElement('div');
    list.className = 'timeline-group__list';
    group.memories.forEach((memory) => list.append(createTimelineRow(memory)));
    section.append(heading, list);
    timelineList.append(section);
  }
}

function renderBookSelectionList(): void {
  const memories = getTimelineMemories();
  bookSelectionList.replaceChildren();
  if (memories.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = '还没有可收录的篇目。';
    bookSelectionList.append(empty);
    return;
  }

  memories.forEach((memory, index) => {
    const row = document.createElement('div');
    row.className = 'book-selection-row';
    row.dataset.id = memory.id;
    const includeLabel = document.createElement('label');
    includeLabel.className = 'book-check';
    const include = document.createElement('input');
    include.type = 'checkbox';
    include.checked = memory.includedInBook;
    include.dataset.role = 'book-select';
    include.setAttribute('aria-label', '收录《' + memory.title + '》');
    includeLabel.append(include);
    const title = document.createElement('span');
    title.className = 'book-selection-row__title';
    title.textContent = `${String(index + 1).padStart(2, '0')}　${memory.title}`;
    const time = document.createElement('span');
    time.className = 'book-selection-row__time';
    time.textContent = memory.timeText;
    const controls = document.createElement('div');
    const up = document.createElement('button');
    up.type = 'button';
    up.className = 'entry-action';
    up.dataset.action = 'book-move-up';
    up.textContent = '↑';
    const down = document.createElement('button');
    down.type = 'button';
    down.className = 'entry-action';
    down.dataset.action = 'book-move-down';
    down.textContent = '↓';
    up.disabled = index === 0;
    down.disabled = index === memories.length - 1;
    up.setAttribute('aria-label', '上移《' + memory.title + '》');
    down.setAttribute('aria-label', '下移《' + memory.title + '》');
    controls.append(up, down);
    row.append(includeLabel, title, time, controls);
    bookSelectionList.append(row);
  });
}
function renderBookPanel(): void {
  const count = library.memories.filter((memory) => memory.includedInBook).length;
  selectedCount.textContent = `已选 ${count} 篇`;
  previewBookButton.disabled = count === 0;
  bookStatus.textContent = count === 0 ? '至少选择一篇，才能生成书稿。' : count + ' 篇按' + (library.orderMode === 'manual' ? '手动顺序' : '回忆时间') + '编排。';
  bookStatus.dataset.tone = count === 0 ? 'error' : 'neutral';
  renderBookSelectionList();
}

function editorStatus(state: string, text: string): void {
  const status = editorSurface.querySelector<HTMLElement>('.editor-save-status');
  if (!status) return;
  status.dataset.state = state;
  status.textContent = text;
}

function getEditorBody(): HTMLTextAreaElement | null {
  return editorSurface.querySelector<HTMLTextAreaElement>('textarea[name="body"]');
}

function inferEditorDates(): void {
  const time = editorSurface.querySelector<HTMLInputElement>('.writing-time');
  const written = editorSurface.querySelector<HTMLInputElement>('[name=writtenOn]');
  const hint = editorSurface.querySelector<HTMLElement>('.inference');
  if (!time || !written || !hint) return;
  const result = inferDates(getEditorBody()?.value ?? '', library.school,
    editorSurface.querySelector<HTMLInputElement>('.writing-title')?.value);
  if (time.dataset.auto === 'true') time.value = result.timeText;
  if (written.dataset.auto === 'true') written.value = result.writtenOn || written.dataset.fallback || '';
  hint.replaceChildren();
  const uncertain = time.dataset.auto === 'true' && !result.timeText && result.choices.length > 1;
  const label = document.createElement('span');
  label.textContent = uncertain ? '回忆时间待确认' : time.dataset.auto !== 'true' ? '回忆时间已固定'
    : result.timeText ? '已从内容识别' : '等待正文中的时间线索';
  hint.append(label);
  if (uncertain) {
    for (const value of result.choices.slice(0, 4)) {
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.textContent = value;
      pick.onclick = () => {
        time.value = value;
        time.dispatchEvent(new Event('input', { bubbles: true }));
      };
      hint.append(pick);
    }
  }
  const origin = document.createElement('span');
  origin.textContent = written.dataset.auto !== 'true' ? '写作日期已固定'
    : result.writtenOn ? '日期来自落款' : written.value ? '使用默认日期' : '写作日期待补';
  hint.append(origin);
}

function draftValues() {
  const title = editorSurface.querySelector<HTMLInputElement>('[name="title"]')?.value ?? '';
  const timeText = editorSurface.querySelector<HTMLInputElement>('[name="timeText"]')?.value ?? '';
  const writtenOn = editorSurface.querySelector<HTMLInputElement>('[name="writtenOn"]')?.value ?? '';
  const autoTime = editorSurface.querySelector<HTMLElement>('.writing-time')?.dataset.auto === 'true';
  const autoWritten = editorSurface.querySelector<HTMLElement>('[name=writtenOn]')?.dataset.auto === 'true';
  return { id: selectedMemoryId, title, timeText, writtenOn, autoTime, autoWritten, body: getEditorBody()?.value ?? '' };
}

function clearDraft(): void {
  try { localStorage.removeItem(draftKey); } catch { /* storage can be unavailable */ }
}

function rememberDraft(): boolean {
  try {
    localStorage.setItem(draftKey, JSON.stringify(draftValues()));
    return true;
  } catch {
    return false;
  }
}

function restoreDraft(): void {
  let draft: ReturnType<typeof draftValues>;
  try { draft = JSON.parse(localStorage.getItem(draftKey) ?? 'null'); } catch { return; }
  if (!draft || typeof draft.title !== 'string' || typeof draft.body !== 'string' ||
      typeof draft.timeText !== 'string') return;
  const original = library.memories.find(memory => memory.id === draft.id);
  if (original && (original.writtenOn ?? '') === (draft.writtenOn ?? '') && original.title === draft.title.trim() && original.body === draft.body.trim() &&
      original.timeText === (draft.timeText.trim() || '时间待考')) {
    clearDraft();
    return;
  }
  // Recovery is intentionally a separate draft, never overwrite an existing file on launch.
  isCreatingMemory = true;
  selectedMemoryId = null;
  renderEditorSurface();
  for (const key of ['title', 'timeText', 'writtenOn', 'body'] as const) {
    requireElement<HTMLInputElement | HTMLTextAreaElement>('#editor-surface [name="' + key + '"]').value = draft[key] ?? '';
  }
  requireElement<HTMLElement>('.writing-time').dataset.auto = String(!!draft.autoTime);
  requireElement<HTMLElement>('#editor-surface [name=writtenOn]').dataset.auto = String(!!draft.autoWritten);
  dirty = true;
  inferEditorDates();
  updateWritingInfo();
  renderEntryList();
  editorStatus('dirty', '已恢复草稿 · 保存为新篇');
  showToast('已找回未保存的内容，原篇目保留。');
}

function updateWritingInfo(): void {
  const count = editorSurface.querySelector<HTMLElement>('.writing-count');
  if (count) count.textContent = (getEditorBody()?.value.replace(/\s/g, '').length ?? 0).toLocaleString('zh-CN') + ' 字';
  const preview = editorSurface.querySelector<HTMLElement>('.time-preview');
  const time = editorSurface.querySelector<HTMLInputElement>('.writing-time');
  if (time && preview) {
    preview.hidden = !time.value.trim();
    if (!preview.hidden) renderTimePreview(preview, time.value);
  }
}

function markEditorDirty(): void {
  dirty = true;
  if (!composing) inferEditorDates();
  updateWritingInfo();
  window.clearTimeout(autosaveTimer);
  if (composing) return;
  const recoverable = rememberDraft();
  editorStatus('dirty', recoverable ? '草稿暂存' : '尚未保存');
  autosaveTimer = window.setTimeout(() => saveEditorDraft(true), 1100);
}

function saveEditorDraft(automatic = false): boolean {
  window.clearTimeout(autosaveTimer);
  if (!saves || composing) return false;
  if (!dirty && selectedMemoryId) {
    if (saves.error) saves.push(library);
    return true;
  }
  const draft = draftValues();
  const writtenOn = draft.writtenOn;
  const title = draft.title.trim();
  const timeText = draft.timeText.trim() || '时间待考';
  const body = draft.body.trim();
  if (!title || !body) {
    const hint = !title ? '请填写标题' : '请填写正文';
    editorStatus('dirty', (rememberDraft() ? '草稿暂存 · ' : '未保存 · ') + hint);
    if (!automatic) editorSurface.querySelector<HTMLElement>(!title ? '.writing-title' : '.writing-body')?.focus();
    return false;
  }
  const previous = library.memories.find(memory => memory.id === selectedMemoryId);
  const next = previous
    ? updateMemory(previous, { title, timeText, writtenOn, autoWritten: draft.autoWritten, autoTime: draft.autoTime, body, titleOrigin: title === previous.title ? previous.titleOrigin : 'manual' })
    : createMemory({ title, timeText, writtenOn, autoWritten: draft.autoWritten, autoTime: draft.autoTime, body, titleOrigin: 'manual' });
  const memories = previous ? library.memories.map(item => item === previous ? next : item) : [...library.memories, next];
  selectedMemoryId = next.id;
  isCreatingMemory = false;
  dirty = false;
  rememberDraft();
  editorStatus('saving', '保存中…');
  persist({ ...library, memories });
  const remove = editorSurface.querySelector<HTMLButtonElement>('.remove-writing');
  if (remove) remove.hidden = false;
  renderEntryList();
  return true;
}

function leaveEditor(): boolean {
  editorDictation?.stop();
  if (!dirty || saveEditorDraft(true)) return true;
  if (!window.confirm('标题或正文尚未写完。放弃这份未保存的修改吗？')) return false;
  dirty = false;
  clearDraft();
  isCreatingMemory = false;
  selectedMemoryId ??= getTimelineMemories()[0]?.id ?? null;
  renderEditorSurface();
  return true;
}

function selectMemory(id: string): void {
  if (!leaveEditor()) return;
  isCreatingMemory = false;
  selectedMemoryId = id;
  renderEditorSurface();
  switchView('writing');
}

function renderEditorSurface(): void {
  editorSurface.replaceChildren();
  const memory = isCreatingMemory ? null : library.memories.find((item) => item.id === selectedMemoryId) ?? null;
  if (!memory && !isCreatingMemory) {
    const empty = document.createElement('section');
    empty.className = 'editor-empty';
    const mark = document.createElement('span');
    mark.className = 'editor-empty__mark';
    mark.textContent = '拾年';
    const title = document.createElement('h1');
    title.textContent = '今天，想记下什么？';
    const text = document.createElement('p');
    text.textContent = '直接写下故事，在文末署上日期。拾年会帮你整理时间。';
    const create = document.createElement('button');
    create.type = 'button';
    create.className = 'secondary-button';
    create.textContent = '新的一篇';
    create.addEventListener('click', beginNewMemory);
    empty.append(mark, title, text, promptCard(), create);
    editorSurface.append(empty);
    return;
  }

  const form = document.createElement('form');
  form.className = 'writing-form';
  form.noValidate = true;

  const header = document.createElement('div');
  header.className = 'writing-form__header';
  const titleInput = document.createElement('input');
  titleInput.name = 'title';
  titleInput.setAttribute('aria-label', '篇目标题');
  titleInput.className = 'writing-title';
  titleInput.type = 'text';
  titleInput.maxLength = 100;
  titleInput.placeholder = '标题';
  titleInput.value = memory?.title ?? '';

  const timeInput = document.createElement('input');
  timeInput.name = 'timeText';
  timeInput.className = 'writing-time';
  timeInput.type = 'text';
  timeInput.maxLength = 80;
  timeInput.placeholder = '时间，例如：初中毕业那年 / 2018年秋';
  timeInput.value = memory?.timeText === '时间待考' ? '' : memory?.timeText ?? '';
  timeInput.dataset.auto = String(!memory || !!memory.autoTime || (!timeInput.value && memory.autoTime === undefined));
  timeInput.addEventListener('input', () => { timeInput.dataset.auto = 'false'; });
  timeInput.setAttribute('aria-label', '回忆发生的时间');
  const preview = document.createElement('div');
  preview.className = 'time-preview';
  const timeRow = document.createElement('div');
  timeRow.className = 'writing-date';
  const eventField = document.createElement('label');
  eventField.className = 'date-field';
  eventField.append('回忆时间', timeInput);
  timeInput.placeholder = '根据正文自动识别';
  const writtenField = document.createElement('label');
  writtenField.className = 'date-field date-field--written';
  const writtenInput = document.createElement('input');
  writtenInput.name = 'writtenOn';
  writtenInput.type = 'date';
  writtenInput.value = memory ? memory.writtenOn ?? '' : localDay();
  writtenInput.dataset.auto = String(!memory || !!memory.autoWritten);
  writtenInput.dataset.fallback = memory ? memory.writtenOn ?? '' : localDay();
  writtenInput.addEventListener('input', () => { writtenInput.dataset.auto = 'false'; });
  writtenField.append('写作日期', writtenInput);
  const today = document.createElement('button');
  today.type = 'button';
  today.className = 'today-button';
  today.textContent = '今天';
  today.addEventListener('click', event => {
    event.preventDefault();
    writtenInput.dataset.auto = 'false';
    writtenInput.value = localDay();
    markEditorDirty();
  });
  writtenField.append(today);
  timeRow.append(eventField, writtenField, preview);
  const info = document.createElement('div');
  info.className = 'inference';
  const rescan = document.createElement('button');
  rescan.type = 'button';
  rescan.className = 'rescan';
  rescan.textContent = '重新识别';
  rescan.onclick = () => {
    const result = inferDates(getEditorBody()?.value ?? '', library.school, titleInput.value);
    if (!result.timeText && !result.writtenOn && !result.choices.length) {
      showToast('暂未找到时间信息，原有日期已保留。');
      return;
    }
    if (result.timeText || (!timeInput.value && result.choices.length)) timeInput.dataset.auto = 'true';
    if (result.writtenOn) writtenInput.dataset.auto = 'true';
    markEditorDirty();
  };
  const tools = document.createElement('div');
  tools.className = 'date-tools';
  tools.append(info, rescan);
  const strip = document.createElement('div');
  strip.className = 'chapter-strip';
  strip.textContent = memory?.bookGroup || library.book.title || '我的回忆录';
  header.append(strip, titleInput, timeRow, tools);

  const bodyInput = document.createElement('textarea');
  bodyInput.name = 'body';
  bodyInput.setAttribute('aria-label', '正文');
  bodyInput.className = 'writing-body';
  bodyInput.placeholder = '写下记忆，文末可以直接落款，例如 2026.12.15';
  bodyInput.value = memory?.body ?? '';

  const footer = document.createElement('footer');
  footer.className = 'writing-form__footer';
  const voice = document.createElement('button');
  voice.type = 'button';
  voice.className = 'voice-button';
  voice.textContent = '语音输入';
  voice.addEventListener('click', () => {
    if (voice.classList.contains('is-listening')) {
      editorDictation?.stop();
      return;
    }
    editorDictationBase = bodyInput.value;
    editorDictation?.start();
  });
  const status = document.createElement('span');
  status.className = 'editor-save-status';
  status.setAttribute('role', 'status');
  status.dataset.state = saves?.error ? 'error' : saves?.busy ? 'saving' : 'saved';
  status.textContent = saves?.error ? '保存失败' : saves?.busy ? '保存中…' : memory ? '已保存' : '新篇章';
  const count = document.createElement('span');
  count.className = 'writing-count';
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'primary-button';
  save.textContent = '保存';
  save.title = '保存 (Ctrl + S)';
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'text-button remove-writing';
  remove.textContent = '删除';
  remove.hidden = !memory;
  remove.addEventListener('click', () => {
    const active = library.memories.find(item => item.id === selectedMemoryId);
    if (!active || !window.confirm('确定删除《' + active.title + '》及其未保存的修改吗？')) return;
    app.classList.remove('focus-mode');
    discardEditor();
    deleteMemories(new Set([active.id]));
  });
  voice.title = '语音识别由浏览器提供，可能联网处理音频';
  const focus = document.createElement('button');
  focus.type = 'button';
  focus.className = 'text-button focus-button';
  focus.title = '专注写作，按 Esc 退出';
  focus.textContent = app.classList.contains('focus-mode') ? '退出专注' : '专注';
  focus.addEventListener('click', () => {
    const enabled = app.classList.toggle('focus-mode');
    focus.textContent = enabled ? '退出专注' : '专注';
    bodyInput.focus();
  });
  footer.append(voice, focus, count, status, save, remove);

  if (!memory) {
    const prompt = promptCard();
    bodyInput.addEventListener('input', () => { prompt.hidden = Boolean(bodyInput.value); });
    header.append(prompt);
  }
  form.append(header, bodyInput, footer);
  form.addEventListener('compositionstart', () => { composing = true; window.clearTimeout(autosaveTimer); });
  form.addEventListener('compositionend', () => { composing = false; markEditorDirty(); });
  form.addEventListener('input', markEditorDirty);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    saveEditorDraft();
  });
  editorSurface.append(form);
  if (!memory || memory.autoTime || memory.autoWritten) inferEditorDates();
  else info.textContent = '已保留原有日期';
  updateWritingInfo();
}
function renderDataSearchResults(): void {
  const term = dataSearchInput.value.trim().toLocaleLowerCase('zh-CN');
  dataSearchResults.replaceChildren();
  if (!term) {
    const hint = document.createElement('p');
    hint.className = 'data-search-hint';
    hint.textContent = '输入关键词后显示匹配篇目。';
    dataSearchResults.append(hint);
    return;
  }

  const matches = library.memories.filter(
    (memory) =>
      memory.title.toLocaleLowerCase('zh-CN').includes(term) ||
      memory.body.toLocaleLowerCase('zh-CN').includes(term) ||
      Boolean(memory.writtenOn?.includes(term)) ||
      memory.timeText.toLocaleLowerCase('zh-CN').includes(term) ||
      memory.bookGroup.toLocaleLowerCase('zh-CN').includes(term),
  );
  if (matches.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'data-search-hint';
    empty.textContent = '没有找到匹配篇目。';
    dataSearchResults.append(empty);
    return;
  }

  matches.forEach((memory) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'data-search-result';
    const title = document.createElement('span');
    appendHighlightedText(title, memory.title, dataSearchInput.value.trim());
    const meta = document.createElement('small');
    meta.textContent = `${memory.timeText}${memory.bookGroup ? ` · ${memory.bookGroup}` : ''}`;
    button.append(title, meta);
    button.addEventListener('click', () => {
      selectMemory(memory.id);
    });
    dataSearchResults.append(button);
  });
}
function renderWorkspace(): void {
  const timeline = getTimelineMemories();
  if (!isCreatingMemory && (!selectedMemoryId || !timeline.some((memory) => memory.id === selectedMemoryId))) {
    selectedMemoryId = timeline[0]?.id ?? null;
  }
  orderButtons.forEach((button) => {
    button.classList.toggle('is-active', button.dataset.orderMode === library.orderMode);
  });
  timelineOrderMode.value = library.orderMode;
  refreshGroupOptions();
  if (!dirty) { editorDictation?.stop(); renderEditorSurface(); }
  refreshVisibleView();
}

function updateMemoryById(id: string, changes: Partial<Omit<MemoryEntry, 'id' | 'createdAt'>>): void {
  const memories = library.memories.map((memory) =>
    memory.id === id ? updateMemory(memory, changes) : memory,
  );
  if (persist({ ...library, memories })) renderWorkspace();
}

function reorderMemory(
  sourceId: string,
  targetId: string,
  placement: 'before' | 'after' = 'before',
): void {
  if (!leaveEditor()) return;
  if (searchInput.value.trim() && !requireElement<HTMLElement>("#view-writing").hidden) {
    showToast('请先清空搜索，再拖拽调整顺序。');
    return;
  }
  const ordered = [...getTimelineMemories()];
  const sourceIndex = ordered.findIndex((memory) => memory.id === sourceId);
  const targetIndex = ordered.findIndex((memory) => memory.id === targetId);
  if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) return;
  const [source] = ordered.splice(sourceIndex, 1);
  if (!source) return;
  const remainingTargetIndex = ordered.findIndex((memory) => memory.id === targetId);
  if (remainingTargetIndex === -1) return;
  const insertionIndex = placement === 'after' ? remainingTargetIndex + 1 : remainingTargetIndex;
  ordered.splice(insertionIndex, 0, source);
  const memories = withNormalizedManualOrder(ordered);
  if (persist({ ...library, orderMode: 'manual', memories })) {
    renderWorkspace();
    showToast('已调整手动顺序。');
  }
}

function moveMemory(id: string, offset: -1 | 1): void {
  const ordered = [...getTimelineMemories()];
  const sourceIndex = ordered.findIndex((memory) => memory.id === id);
  const targetIndex = sourceIndex + offset;
  if (sourceIndex === -1 || targetIndex < 0 || targetIndex >= ordered.length) return;
  const [source] = ordered.splice(sourceIndex, 1);
  if (!source) return;
  ordered.splice(targetIndex, 0, source);
  persist({ ...library, orderMode: 'manual', memories: withNormalizedManualOrder(ordered) });
  renderWorkspace();
}

function getFormControl<T extends HTMLInputElement | HTMLTextAreaElement>(
  form: HTMLFormElement,
  name: string,
  kind: 'input' | 'textarea',
): T | null {
  const control = form.elements.namedItem(name);
  if (kind === 'input' && control instanceof HTMLInputElement) return control as T;
  if (kind === 'textarea' && control instanceof HTMLTextAreaElement) return control as T;
  return null;
}

function openEditDialog(memory: MemoryEntry): void {
  const idInput = getFormControl<HTMLInputElement>(editForm, 'id', 'input');
  const titleInput = getFormControl<HTMLInputElement>(editForm, 'title', 'input');
  const timeField = getFormControl<HTMLInputElement>(editForm, 'timeText', 'input');
  const groupField = getFormControl<HTMLInputElement>(editForm, 'bookGroup', 'input');
  const bodyField = getFormControl<HTMLTextAreaElement>(editForm, 'body', 'textarea');
  if (!idInput || !titleInput || !timeField || !groupField || !bodyField) return;
  idInput.value = memory.id;
  titleInput.value = memory.title;
  timeField.value = memory.timeText;
  requireElement<HTMLInputElement>('#edit-form [name=writtenOn]').value = memory.writtenOn ?? '';
  groupField.value = memory.bookGroup;
  bodyField.value = memory.body;
  editStatus.textContent = '';
  regenerateTitleButton.hidden = memory.titleOrigin === 'original';
  renderTimePreview(editTimePreview, memory.timeText);
  editDialog.showModal();
  titleInput.focus();
}

function renderImportDrafts(): void {
  importList.replaceChildren();
  const fragment = document.createDocumentFragment();
  importDrafts.forEach((draft, index) => {
    const card = document.createElement('article');
    card.className = 'import-card';
    card.dataset.localId = draft.localId;
    const head = document.createElement('div');
    head.className = 'import-card__head';
    const indexLabel = document.createElement('span');
    indexLabel.className = 'import-card__index';
    indexLabel.textContent = String(index + 1).padStart(2, '0');
    const fileLabel = document.createElement('span');
    fileLabel.className = 'source-file';
    fileLabel.textContent = draft.sourceFileName;
    const includeLabel = document.createElement('label');
    includeLabel.className = 'book-check';
    const include = document.createElement('input');
    include.type = 'checkbox';
    include.checked = true;
    include.dataset.role = 'import-include';
    includeLabel.append(include, '导入');
    head.append(indexLabel, fileLabel, includeLabel);

    const fields = document.createElement('div');
    fields.className = 'form-grid form-grid--three';
    const makeField = (labelText: string, role: string, value = '', placeholder = ''): HTMLLabelElement => {
      const label = document.createElement('label');
      label.className = 'field';
      label.append(labelText);
      const input = document.createElement('input');
      input.type = role === 'import-written' ? 'date' : 'text';
      input.value = value;
      input.placeholder = placeholder;
      input.dataset.role = role;
      label.append(input);
      return label;
    };
    fields.append(
      makeField('标题', 'import-title', draft.title),
      makeField('写作日期', 'import-written', draft.writtenOn),
      makeField('回忆时间', 'import-time', draft.timeText, '例如：2018年秋'),
      makeField('成书分组', 'import-group', '', '可留空'),
    );

    const badges = document.createElement('div');
    badges.className = 'import-card__badges';
    if (draft.titleGenerated) {
      const tag = document.createElement('span');
      tag.className = 'origin-tag';
      tag.textContent = '原标题缺失，标题由程序生成';
      badges.append(tag);
    }
    for (const warning of draft.warnings) {
      const warningTag = document.createElement('span');
      warningTag.className = 'warning-tag';
      warningTag.textContent = warning;
      badges.append(warningTag);
    }
    const preview = document.createElement('p');
    preview.className = 'import-card__preview';
    preview.textContent = draft.body.length > 360 ? `${draft.body.slice(0, 360)}……` : draft.body;
    card.append(head, fields, badges, preview);
    fragment.append(card);
  });
  importList.append(fragment);
}

async function handleFiles(files: readonly File[]): Promise<void> {
  if (files.length === 0) return;
  if (dropImportButton.disabled) return;
  dropImportButton.disabled = true;
  dropImportButton.textContent = '正在解析…';
  importStatus.textContent = '正在解析 ' + files.length + ' 份文档……';
  confirmImportButton.disabled = true;
  try {
    importDrafts = await importDocumentFiles(files, library.memories.map((memory) => memory.title));
    renderImportDrafts();
    importStatus.textContent = `已解析 ${importDrafts.length} 份文档，请确认后加入。`;
    importDialog.showModal();
  } catch (error) {
    const message = error instanceof Error ? error.message : '文档解析失败。';
    showToast(message, 'error');
    importStatus.textContent = message;
  } finally {
    confirmImportButton.disabled = false;
    dropImportButton.disabled = false;
    dropImportButton.textContent = '选择文件';
    fileInput.value = '';
  }
}

function confirmImport(): void {
  const cards = [...importList.querySelectorAll<HTMLElement>('.import-card')];
  const newMemories: MemoryEntry[] = [];
  let skipped = 0;
  cards.forEach((card) => {
    const include = card.querySelector<HTMLInputElement>('[data-role="import-include"]');
    const title = card.querySelector<HTMLInputElement>('[data-role="import-title"]');
    const time = card.querySelector<HTMLInputElement>('[data-role="import-time"]');
    const group = card.querySelector<HTMLInputElement>('[data-role="import-group"]');
    const draft = importDrafts.find((item) => item.localId === card.dataset.localId);
    if (!include?.checked || !draft) {
      skipped += 1;
      return;
    }
    const titleText = title?.value.trim() || draft.title;
    const inferred = inferDates(draft.body, library.school, titleText);
    const writtenOn = card.querySelector<HTMLInputElement>('[data-role="import-written"]')?.value ?? '';
    const eventTime = time?.value.trim() ?? '';
    newMemories.push(createMemory({
      title: titleText,
      timeText: eventTime || '时间待考',
      writtenOn,
      autoTime: inferred.timeText === eventTime && eventTime === draft.timeText,
      autoWritten: inferred.writtenOn === writtenOn && writtenOn === draft.writtenOn,
      body: draft.body,
      sourceFileName: draft.sourceFileName,
      titleOrigin: draft.titleGenerated && titleText === draft.title ? 'generated' : 'original',
      includedInBook: true,
      bookGroup: group?.value.trim() ?? '',
    }));
  });
  if (newMemories.length === 0) {
    showToast('没有选择任何篇章。');
    return;
  }
  if (!leaveEditor()) return;
  const original = [...library.memories, ...newMemories];
  const memories = library.orderMode === 'manual' ? withNormalizedManualOrder(original) : original;
  if (!persist({ ...library, memories })) return;
  isCreatingMemory = false;
  selectedMemoryId = newMemories[0]?.id ?? selectedMemoryId;
  importDrafts = [];
  importDialog.close();
  renderWorkspace();
  showToast(`已加入 ${newMemories.length} 篇，跳过 ${skipped} 篇。`, 'success');
}
function renderPeopleDialog(): void {
  const detected = listDetectedPeople(library.memories, library.people);
  peopleList.replaceChildren();
  if (detected.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state empty-state--compact';
    empty.innerHTML = '<p>还没有识别到反复出现的人名。</p><span>可以手动补充一个人名。</span>';
    peopleList.append(empty);
  }
  for (const person of detected) {
    const row = document.createElement('article');
    row.className = 'person-row';
    row.dataset.rawName = person.rawName;
    const head = document.createElement('div');
    head.className = 'person-row__head';
    const nameButton = document.createElement('button');
    nameButton.type = 'button';
    nameButton.className = 'person-name';
    nameButton.textContent = person.rawName;
    const count = document.createElement('span');
    count.className = 'person-count';
    count.textContent = person.count > 0 ? `出现 ${person.count} 次` : '手动补充';
    head.append(nameButton, count);

    const aliasLabel = document.createElement('label');
    aliasLabel.className = 'field field--inline';
    aliasLabel.append('显示名');
    const aliasInput = document.createElement('input');
    aliasInput.type = 'text';
    aliasInput.maxLength = 20;
    aliasInput.placeholder = '修正或与另一名字合并';
    aliasInput.value = library.people.aliases[person.rawName] ?? '';
    aliasInput.dataset.role = 'person-alias';
    aliasLabel.append(aliasInput);

    const ignoreLabel = document.createElement('label');
    ignoreLabel.className = 'book-check';
    const ignore = document.createElement('input');
    ignore.type = 'checkbox';
    ignore.checked = person.ignored;
    ignore.dataset.role = 'person-ignore';
    ignoreLabel.append(ignore, '忽略误识别');

    const details = document.createElement('div');
    details.className = 'person-row__details';
    const mentions = library.memories
      .filter((memory) => memory.body.includes(person.rawName))
      .map((memory) => memory.title);
    details.textContent = mentions.length ? `出现在：${mentions.join('、')}` : '还没有出现在正文中。';
    row.append(head, aliasLabel, ignoreLabel, details);
    peopleList.append(row);
  }
}

function openPeopleDialog(): void {
  renderPeopleDialog();
  peopleDialog.showModal();
}

function getCurrentBook(): BookDocument | null {
  if (!library.memories.some(memory => memory.includedInBook)) return null;
  return buildBook(getTimelineMemories(), library.book, library.school, library.people);
}

let editorDictation: DictationController | null = null;

function beginNewMemory(): void {
  if (!leaveEditor()) return;
  dictation.stop();
  editorDictation?.stop();
  isCreatingMemory = true;
  selectedMemoryId = null;
  renderEditorSurface();
  searchInput.value = '';
  switchView('writing');
  editorSurface.querySelector<HTMLInputElement>('.writing-title')?.focus();
}

function switchView(view: 'writing' | 'timeline' | 'book' | 'data'): void {
  if (view !== 'writing' && !leaveEditor()) return;
  if (view === 'timeline' && library.orderMode === 'manual') timelineGroupMode.value = 'none';
  viewButtons.forEach(button => {
    const active = button.dataset.view === view;
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  viewPanels.forEach(panel => { panel.hidden = panel.dataset.viewPanel !== view; });
  refreshVisibleView();
}

function refreshVisibleView(): void {
  const view = viewPanels.find(panel => !panel.hidden)?.dataset.viewPanel;
  if (view === 'writing') renderEntryList();
  if (view === 'timeline') {
    timelineOrderMode.value = library.orderMode;
    renderTimelineView();
  }
  if (view === 'data') renderDataSearchResults();
  if (view === 'book') renderBookPanel();
}

const dictation: DictationController = createDictation({
  onFinalText: (text) => {
    const bodyField = getFormControl<HTMLTextAreaElement>(editForm, 'body', 'textarea');
    if (!bodyField) return;
    dictationBaseText = `${dictationBaseText}${text}`;
    bodyField.value = dictationBaseText;
    bodyField.dispatchEvent(new Event('input', { bubbles: true }));
  },
  onInterimText: (text) => {
    const bodyField = getFormControl<HTMLTextAreaElement>(editForm, 'body', 'textarea');
    if (!bodyField) return;
    dictationInterim = text;
    bodyField.value = `${dictationBaseText}${dictationInterim}`;
    voiceStatus.textContent = text ? `正在识别：${text}` : '语音输入已开启，正在聆听。';
  },
  onStateChange: (listening) => {
    voiceInputButton.classList.toggle('is-listening', listening);
    voiceInputButton.setAttribute('aria-pressed', String(listening));
    voiceInputButton.innerHTML = listening
      ? '<span aria-hidden="true">■</span> 停止语音'
      : '<span aria-hidden="true">●</span> 语音输入';
    if (!listening) voiceStatus.textContent = '语音输入已停止。';
  },
  onError: (message) => {
    voiceStatus.textContent = message;
    showToast(message, 'error');
  },
});

editorDictation = createDictation({
  onFinalText: (text) => {
    const body = getEditorBody();
    if (!body) return;
    editorDictationBase += text;
    body.value = editorDictationBase;
    markEditorDirty();
  },
  onInterimText: (text) => {
    if (text) editorStatus('dirty', '识别中…');
    else if (!dirty && !saves?.busy && !saves?.error) editorStatus('saved', selectedMemoryId ? '已保存' : '新篇章');
  },
  onStateChange: (listening) => {
    const body = getEditorBody();
    if (body) body.readOnly = listening;
    const voice = editorSurface.querySelector<HTMLButtonElement>('.voice-button');
    if (voice) {
      voice.classList.toggle('is-listening', listening);
      voice.textContent = listening ? '停止语音' : '语音输入';
    }
  },
  onError: (message) => showToast(message, 'error'),
});
entryList.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const card = target.closest<HTMLElement>('.entry-card');
  const id = card?.dataset.id;
  if (!card || !id) return;
  const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
  const memory = library.memories.find((item) => item.id === id);
  if (!memory) return;
  if (target.closest('.book-check')) return;
  if (!action || action === 'select') {
    selectMemory(id);
  } else if (action === 'edit') {
    if (!leaveEditor()) return;
    const latest = library.memories.find(item => item.id === id);
    if (latest) openEditDialog(latest);
  } else if (action === 'delete') {
    if (!window.confirm('确定删除《' + memory.title + '》吗？')) return;
    if (id === selectedMemoryId) discardEditor();
    deleteMemories(new Set([id]));
  } else if (action === 'move-up') {
    moveMemory(id, -1);
  } else if (action === 'move-down') {
    moveMemory(id, 1);
  }
});

entryList.addEventListener('change', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.dataset.action !== 'toggle-book') return;
  const id = target.closest<HTMLElement>('.entry-card')?.dataset.id;
  if (id) updateMemoryById(id, { includedInBook: target.checked });
});

entryList.addEventListener('dragstart', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const card = target.closest<HTMLElement>('.entry-card');
  if (!card?.dataset.id) return;
  draggedMemoryId = card.dataset.id;
  card.classList.add('is-dragging');
  event.dataTransfer?.setData('text/plain', draggedMemoryId);
});
entryList.addEventListener('dragover', (event) => {
  event.preventDefault();
  const target = event.target;
  if (target instanceof Element) target.closest<HTMLElement>('.entry-card')?.classList.add('is-drop-target');
});
entryList.addEventListener('dragleave', (event) => {
  const target = event.target;
  if (target instanceof Element) target.closest<HTMLElement>('.entry-card')?.classList.remove('is-drop-target');
});
entryList.addEventListener('drop', (event) => {
  event.preventDefault();
  entryList.querySelectorAll('.is-drop-target').forEach((element) => element.classList.remove('is-drop-target'));
  const target = event.target;
  if (!(target instanceof Element)) return;
  const targetId = target.closest<HTMLElement>('.entry-card')?.dataset.id;
  const sourceId = draggedMemoryId ?? event.dataTransfer?.getData('text/plain');
  if (sourceId && targetId) reorderMemory(sourceId, targetId);
});
entryList.addEventListener('dragend', () => {
  draggedMemoryId = null;
  entryList.querySelectorAll('.is-dragging, .is-drop-target').forEach((element) => element.classList.remove('is-dragging', 'is-drop-target'));
});

orderButtons.forEach((button) => {
  button.addEventListener('click', () => {
    if (button.dataset.orderMode === 'auto') {
      persist({ ...library, orderMode: 'auto' });
      renderWorkspace();
      return;
    }
    const memories = withNormalizedManualOrder(getTimelineMemories());
    if (persist({ ...library, orderMode: 'manual', memories })) renderWorkspace();
  });
});

function discardEditor(): void {
  editorDictation?.stop();
  window.clearTimeout(autosaveTimer);
  dirty = false;
  clearDraft();
}

function deleteMemories(ids: ReadonlySet<string>): void {
  const previous = library.memories;
  const removed = previous.filter(memory => ids.has(memory.id));
  if (!removed.length) return;
  const remaining = previous.filter(memory => !ids.has(memory.id));
  if (!persist({ ...library, memories: remaining })) return;
  const deletedIds = new Set(ids);
  timelineSelection.clear();
  renderWorkspace();
  showToast('已删除 ' + removed.length + ' 篇。');
  const undoDeletion = () => {
    if (!leaveEditor()) return;
    const current = new Map(library.memories.map(memory => [memory.id, memory]));
    const restored = previous.flatMap(memory => {
      const item = current.get(memory.id) ?? (deletedIds.has(memory.id) ? memory : undefined);
      current.delete(memory.id);
      return item ? [item] : [];
    });
    restored.push(...current.values());
    persist({ ...library, memories: restored });
    selectedMemoryId = removed[0]?.id ?? null;
    isCreatingMemory = false;
    renderWorkspace();
    showToast('已撤销删除。', 'success');
  };
  const undo = document.createElement('button');
  undo.type = 'button';
  undo.textContent = '撤销';
  undo.addEventListener('click', undoDeletion);
  toast.append(undo);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.classList.remove('is-visible');
    undo.remove();
  }, 10000);
}

requireElement<HTMLFormElement>('#school-settings').addEventListener('submit', event => {
  event.preventDefault();
  const middleSchoolStartYear = middleYear.valueAsNumber;
  const highSchoolStartYear = highYear.valueAsNumber;
  if (highSchoolStartYear < middleSchoolStartYear + 3) {
    showToast('高一入学年份应至少比初一晚三年。', 'error');
    return;
  }
  persist({ ...library, school: { middleSchoolStartYear, highSchoolStartYear } });
  renderWorkspace();
  showToast('学年已更新，时间线与书稿将按新年份换算。');
});

const restoreInput = requireElement<HTMLInputElement>('#restore-input');
const restoreButton = requireElement<HTMLButtonElement>('#restore-button');
restoreButton.addEventListener('click', () => restoreInput.click());
restoreInput.addEventListener('change', async () => {
  const file = restoreInput.files?.[0];
  if (!file) return;
  restoreInput.value = '';
  restoreButton.disabled = true;
  try {
    const backup = await readBackup(file);
    if (!leaveEditor()) return;
    const plan = planRestore(library, backup);
    if (!plan.full && !plan.added) {
      showToast('全部篇目已存在，未更改本地数据。');
      return;
    }
    const message = plan.full
      ? '恢复 ' + plan.added + ' 篇，并使用备份中的书籍、人物及学年设置？'
      : '新增 ' + plan.added + ' 篇，跳过 ' + plan.skipped + ' 篇同标识的内容。保留本地版本和设置，继续吗？';
    if (!window.confirm(message)) return;
    if (!persist(plan.state)) return;
    isCreatingMemory = false;
    fillSettings();
    renderWorkspace();
    if (await saves?.flush()) showToast('已恢复 ' + plan.added + ' 篇。', 'success');
  } catch (error) {
    showToast(error instanceof Error ? '恢复失败。' + error.message : '无法读取这份备份。', 'error');
  } finally {
    restoreButton.disabled = false;
  }
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.isComposing && app.classList.contains('focus-mode')) {
    editorSurface.querySelector<HTMLButtonElement>('.focus-button')?.click();
  }
  if (event.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey || document.querySelector('dialog[open]')) return;
  if (event.key.toLowerCase() === 's') {
    event.preventDefault();
    if (!editorSurface.closest<HTMLElement>('[hidden]') && getEditorBody()) saveEditorDraft();
    else if (saves?.error) saves.push(library);
  } else if (event.key.toLowerCase() === 'k') {
    event.preventDefault();
    app.classList.remove('focus-mode');
    const focus = editorSurface.querySelector<HTMLButtonElement>('.focus-button');
    if (focus) focus.textContent = '专注';
    switchView('writing');
    searchInput.focus();
    searchInput.select();
  }
});

if ('__TAURI_INTERNALS__' in window) {
  void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
    const desktop = getCurrentWindow();
    let closing = false;
    await desktop.onCloseRequested(async event => {
      event.preventDefault();
      if (closing) return;
      closing = true;
      app.inert = true;
      try {
        if (dirty && !saveEditorDraft(true) && !rememberDraft() &&
            !window.confirm('无法暂存这份草稿。确定放弃修改并退出吗？')) return;
        if (saves && !(await saves.flush()) && !window.confirm('保存失败，退出可能丢失修改。仍要退出吗？')) return;
        await desktop.destroy();
      } finally {
        closing = false;
        app.inert = !saves;
      }
    });
  });
} else {
  window.addEventListener('beforeunload', event => {
    if (saves?.busy || saves?.error || (dirty && !rememberDraft())) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
}

manualAddButton.addEventListener('click', beginNewMemory);

viewButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const view = button.dataset.view;
    if (view === 'writing' || view === 'timeline' || view === 'book' || view === 'data') {
      switchView(view);
    }
  });
});

timelineOrderMode.addEventListener('change', () => {
  const orderMode = timelineOrderMode.value === 'manual' ? 'manual' : 'auto';
  if (orderMode === 'manual') timelineGroupMode.value = 'none';
  const memories = orderMode === 'manual' ? withNormalizedManualOrder(getTimelineMemories()) : library.memories;
  persist({ ...library, orderMode, memories });
  renderWorkspace();
});
timelineGroupMode.addEventListener('change', renderTimelineView);
writtenGroup.addEventListener('change', renderTimelineView);
writtenOrder.addEventListener('change', renderTimelineView);
const axes = document.querySelectorAll<HTMLButtonElement>('[data-axis]');
axes.forEach(button => button.addEventListener('click', () => {
  const next = button.dataset.axis === 'written';
  if (next === writtenView) return;
  writtenView = next;
  axes.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  timelineOrderMode.parentElement!.hidden = writtenView;
  timelineGroupMode.parentElement!.hidden = writtenView;
  writtenOrder.hidden = writtenGroup.hidden = !writtenView;
  timelineSelection.clear();
  timelineBatchTime.value = '';
  timelineBatchTime.type = writtenView ? 'date' : 'text';
  timelineBatchTimeButton.textContent = writtenView ? '批量改写作日期' : '批量改回忆时间';
  requireElement('#axis-caption').textContent = writtenView
    ? '按落笔日期回看写作记录，书稿顺序保持不变。' : '按故事发生的时间回看往事。';
  renderTimelineView();
}));
timelineClearSelectionButton.addEventListener('click', () => {
  timelineSelection.clear();
  renderTimelineView();
});
timelineSelectAllButton.addEventListener('click', () => {
  const ids = getTimelineMemories().map((memory) => memory.id);
  if (timelineSelection.size === ids.length) timelineSelection.clear();
  else ids.forEach((id) => timelineSelection.add(id));
  renderTimelineView();
});
timelineBatchTimeButton.addEventListener('click', () => {
  const timeText = timelineBatchTime.value.trim();
  if (timelineSelection.size === 0 || !timeText) {
    showToast('请选择篇目并填写时间。', 'error');
    return;
  }
  const memories = library.memories.map((memory) =>
    timelineSelection.has(memory.id) ? updateMemory(memory, writtenView ? { writtenOn: timeText, autoWritten: false } : { timeText, autoTime: false }) : memory,
  );
  timelineSelection.clear();
  timelineBatchTime.value = '';
  if (persist({ ...library, memories })) renderWorkspace();
});
timelineBatchDeleteButton.addEventListener('click', () => {
  if (timelineSelection.size === 0 || !window.confirm(`确定删除选中的 ${timelineSelection.size} 篇吗？`)) return;
  deleteMemories(new Set(timelineSelection));
});
timelineList.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const row = target.closest<HTMLElement>('.timeline-row');
  const id = row?.dataset.id;
  const memory = library.memories.find((item) => item.id === id);
  const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
  if (!memory || !action) return;
  if (action === 'timeline-toggle-include') {
    updateMemoryById(memory.id, { includedInBook: !memory.includedInBook });
  } else if (action === 'timeline-edit') {
    openEditDialog(memory);
  } else if (action === 'timeline-delete' && window.confirm(`确定删除《${memory.title}》吗？`)) {
    deleteMemories(new Set([memory.id]));
  }
});
timelineList.addEventListener('change', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  const id = target.closest<HTMLElement>('.timeline-row')?.dataset.id;
  if (!id) return;
  if (target.dataset.role === 'timeline-select') {
    if (target.checked) timelineSelection.add(id);
    else timelineSelection.delete(id);
    renderTimelineView();
  } else if (target.dataset.role === 'timeline-include') {
    updateMemoryById(id, { includedInBook: target.checked });
  }
});
function clearTimelinePointerIndicators(): void {
  timelineList.querySelectorAll('.is-drop-before, .is-drop-after').forEach((element) => {
    element.classList.remove('is-drop-before', 'is-drop-after');
  });
}

function finishTimelinePointerDrag(commit: boolean): void {
  const drag = timelinePointerDrag;
  if (!drag) return;
  clearTimelinePointerIndicators();
  drag.row.classList.remove('is-pointer-dragging');
  drag.row.style.removeProperty('transform');
  drag.row.style.removeProperty('z-index');
  try {
    drag.row.releasePointerCapture(drag.pointerId);
  } catch {}
  timelinePointerDrag = null;
  document.body.classList.remove('is-reordering-timeline');
  if (commit && drag.targetId) reorderMemory(drag.sourceId, drag.targetId, drag.placement);
}

timelineList.addEventListener('pointerdown', (event) => {
  if (writtenView || library.orderMode !== 'manual' || event.button !== 0) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  const handle = target.closest<HTMLButtonElement>('.timeline-drag-handle');
  const row = target.closest<HTMLElement>('.timeline-row');
  if (!handle || !row?.dataset.id) return;
  event.preventDefault();
  handle.setPointerCapture(event.pointerId);
  timelinePointerDrag = {
    sourceId: row.dataset.id,
    pointerId: event.pointerId,
    startY: event.clientY,
    row,
    targetId: null,
    placement: 'before',
  };
  row.classList.add('is-pointer-dragging');
  document.body.classList.add('is-reordering-timeline');
});

document.addEventListener('pointermove', (event) => {
  const drag = timelinePointerDrag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  event.preventDefault();
  const offsetY = event.clientY - drag.startY;
  drag.row.style.transform = `translateY(${offsetY}px)`;
  drag.row.style.zIndex = '20';

  const candidate =
    document
      .elementsFromPoint(event.clientX, event.clientY)
      .map((element) => element.closest<HTMLElement>('.timeline-row'))
      .find((row) => row && row !== drag.row && row.dataset.id) ?? null;

  clearTimelinePointerIndicators();
  if (!candidate || candidate === drag.row || !candidate.dataset.id) {
    drag.targetId = null;
    return;
  }

  const rect = candidate.getBoundingClientRect();
  const placement = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
  drag.targetId = candidate.dataset.id;
  drag.placement = placement;
  candidate.classList.add(placement === 'before' ? 'is-drop-before' : 'is-drop-after');
});

document.addEventListener('pointerup', (event) => {
  if (!timelinePointerDrag || event.pointerId !== timelinePointerDrag.pointerId) return;
  finishTimelinePointerDrag(true);
});

document.addEventListener('pointercancel', (event) => {
  if (!timelinePointerDrag || event.pointerId !== timelinePointerDrag.pointerId) return;
  finishTimelinePointerDrag(false);
});
bookSelectionList.addEventListener('change', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.dataset.role !== 'book-select') return;
  const id = target.closest<HTMLElement>('.book-selection-row')?.dataset.id;
  if (id) updateMemoryById(id, { includedInBook: target.checked });
});
bookSelectionList.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
  const id = target.closest<HTMLElement>('.book-selection-row')?.dataset.id;
  if (!id) return;
  if (action === 'book-move-up') moveMemory(id, -1);
  else if (action === 'book-move-down') moveMemory(id, 1);
});
dropImportButton.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => void handleFiles([...fileInput.files ?? []]));
dropZone.addEventListener('dragover', (event) => {
  event.preventDefault();
  dropZone.classList.add('is-dragging');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('is-dragging'));
dropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropZone.classList.remove('is-dragging');
  void handleFiles([...event.dataTransfer?.files ?? []]);
});
searchInput.addEventListener('input', renderEntryList);
dataSearchInput.addEventListener('input', renderDataSearchResults);
searchInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.isComposing) return;
  const firstCard = entryList.querySelector<HTMLElement>('.entry-card');
  if (firstCard?.dataset.id) {
    selectMemory(firstCard.dataset.id);
    entryList.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }
});
confirmImportButton.addEventListener('click', confirmImport);

editForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const formData = new FormData(editForm);
  const id = String(formData.get('id') ?? '');
  const title = String(formData.get('title') ?? '').trim();
  const writtenOn = String(formData.get('writtenOn') ?? '');
  const timeText = String(formData.get('timeText') ?? '').trim() || '时间待考';
  const bookGroup = String(formData.get('bookGroup') ?? '').trim();
  const body = String(formData.get('body') ?? '').trim();
  if (!title || !body) {
    editStatus.textContent = '标题和正文不能为空。';
    editStatus.dataset.tone = 'error';
    return;
  }
  const existing = id ? library.memories.find((item) => item.id === id) : null;
  let savedMemoryId = existing?.id ?? null;
  if (existing) {
    const detected = inferDates(body, library.school, title);
    const memories = library.memories.map((memory) =>
      memory.id === id
        ? updateMemory(memory, {
            title,
            timeText: memory.autoTime && timeText === memory.timeText ? detected.timeText || '时间待考' : timeText,
            writtenOn: memory.autoWritten && writtenOn === memory.writtenOn ? detected.writtenOn || writtenOn : writtenOn,
            autoTime: !!memory.autoTime && timeText === memory.timeText,
            autoWritten: !!memory.autoWritten && writtenOn === memory.writtenOn,
            body,
            bookGroup,
            titleOrigin: title === existing.title ? existing.titleOrigin : 'manual',
          })
        : memory,
    );
    persist({ ...library, memories });
  } else {
    const newMemory = createMemory({ title, timeText, writtenOn, body, bookGroup, titleOrigin: 'manual' });
    const original = [...library.memories, newMemory];
    const memories = library.orderMode === 'manual' ? withNormalizedManualOrder(original) : original;
    persist({ ...library, memories });
    savedMemoryId = newMemory.id;
  }
  isCreatingMemory = false;
  selectedMemoryId = savedMemoryId ?? selectedMemoryId;
  dictation.stop();
  editDialog.close();
  renderWorkspace();
  showToast(existing ? '篇章已更新。' : '新篇章已加入。', 'success');
});

regenerateTitleButton.addEventListener('click', () => {
  const bodyField = getFormControl<HTMLTextAreaElement>(editForm, 'body', 'textarea');
  const titleField = getFormControl<HTMLInputElement>(editForm, 'title', 'input');
  const idField = getFormControl<HTMLInputElement>(editForm, 'id', 'input');
  if (!bodyField || !titleField) return;
  const existingTitles = library.memories.filter((memory) => memory.id !== (idField?.value ?? '')).map((memory) => memory.title);
  titleField.value = generateTitle(bodyField.value, existingTitles);
  showToast('已根据正文生成新标题。');
});

if (editTimeInput instanceof HTMLInputElement) {
  editTimeInput.addEventListener('input', () => renderTimePreview(editTimePreview, editTimeInput.value));
}

voiceInputButton.addEventListener('click', () => {
  const bodyField = getFormControl<HTMLTextAreaElement>(editForm, 'body', 'textarea');
  if (!bodyField) return;
  if (voiceInputButton.classList.contains('is-listening')) {
    dictation.stop();
    return;
  }
  dictationBaseText = bodyField.value;
  dictationInterim = '';
  voiceStatus.textContent = '语音输入已开启，正在聆听。';
  dictation.start();
});
bookTitleInput.addEventListener('input', () => setBookSettings({ title: bookTitleInput.value }));
bookSubtitleInput.addEventListener('input', () => setBookSettings({ subtitle: bookSubtitleInput.value }));
bookAuthorInput.addEventListener('input', () => setBookSettings({ author: bookAuthorInput.value }));
bookPrefaceInput.addEventListener('input', () => setBookSettings({ preface: bookPrefaceInput.value }));
bookAfterwordInput.addEventListener('input', () => setBookSettings({ afterword: bookAfterwordInput.value }));
chapterModeSelect.addEventListener('change', () => {
  const value = chapterModeSelect.value;
  setBookSettings({ chapterMode: value === 'academic-year' || value === 'manual-group' ? value : 'year' });
});

requireElement<HTMLButtonElement>('#select-all').addEventListener('click', () => {
  persist({ ...library, memories: library.memories.map((memory) => ({ ...memory, includedInBook: true })) });
  renderWorkspace();
});
requireElement<HTMLButtonElement>('#clear-selection').addEventListener('click', () => {
  persist({ ...library, memories: library.memories.map((memory) => ({ ...memory, includedInBook: false })) });
  renderWorkspace();
});

previewBookButton.addEventListener('click', () => {
  currentBook = getCurrentBook();
  if (!currentBook) {
    showToast('至少选择一篇再生成书稿。', 'error');
    return;
  }
  bookPreviewTitle.textContent = currentBook.title;
  bookFrame.srcdoc = renderBookHtml(currentBook);
  bookDialog.showModal();
});

downloadBookButton.addEventListener('click', () => {
  if (!currentBook) return;
  downloadBlob(
    new Blob([renderBookHtml(currentBook)], { type: 'text/html;charset=utf-8' }),
    bookFileName(currentBook.title, 'html'),
  );
  showToast('书稿 HTML 已下载。', 'success');
});

downloadEpubButton.addEventListener('click', async () => {
  if (!currentBook) return;
  downloadEpubButton.disabled = true;
  try {
    const { createEpubBlob } = await import('./book/export-epub');
    downloadBlob(await createEpubBlob(currentBook), bookFileName(currentBook.title, 'epub'));
    showToast('EPUB 已导出，可发送到阅读器。', 'success');
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'EPUB 导出失败。', 'error');
  } finally {
    downloadEpubButton.disabled = false;
  }
});

printBookButton.addEventListener('click', () => {
  bookFrame.contentWindow?.focus();
  bookFrame.contentWindow?.print();
});

requireElement<HTMLButtonElement>('#people-index-button').addEventListener('click', openPeopleDialog);
peopleIndexButton.addEventListener('click', openPeopleDialog);
peopleList.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const nameButton = target.closest<HTMLButtonElement>('.person-name');
  if (nameButton) nameButton.closest('.person-row')?.classList.toggle('is-expanded');
});

peopleList.addEventListener('change', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  const rawName = target.closest<HTMLElement>('.person-row')?.dataset.rawName;
  if (!rawName) return;
  if (target.dataset.role === 'person-alias') {
    const aliases = { ...library.people.aliases };
    const value = target.value.trim();
    if (value) aliases[rawName] = value;
    else delete aliases[rawName];
    const people: PeopleCorrections = { ...library.people, aliases };
    persist({ ...library, people });
    renderPeopleDialog();
  } else if (target.dataset.role === 'person-ignore') {
    const ignored = new Set(library.people.ignoredNames);
    if (target.checked) ignored.add(rawName);
    else ignored.delete(rawName);
    const people: PeopleCorrections = { ...library.people, ignoredNames: [...ignored] };
    persist({ ...library, people });
    renderPeopleDialog();
  }
});

addExtraPersonButton.addEventListener('click', () => {
  const name = extraPersonInput.value.trim();
  if (!name) return;
  const names = new Set(library.people.extraNames);
  names.add(name);
  const people: PeopleCorrections = { ...library.people, extraNames: [...names] };
  persist({ ...library, people });
  extraPersonInput.value = '';
  renderPeopleDialog();
});

exportDataButton.addEventListener('click', async () => {
  exportDataButton.disabled = true;
  try {
    downloadBlob(await createLibraryExportBlob(library, getTimelineMemories()), '拾年回忆录-全部数据.zip');
    showToast('全部数据和 Markdown 已打包。', 'success');
  } catch (error) {
    showToast(error instanceof Error ? error.message : '数据导出失败。', 'error');
  } finally {
    exportDataButton.disabled = false;
  }
});

chooseBackupButton.addEventListener('click', async () => {
  try {
    backupDirectory = await chooseBackupDirectory();
    persist({ ...library, backupDirectoryName: backupDirectory.name });
    updateBackupStatus(`自动备份：${backupDirectory.name} · 正在建立初始备份……`);
    await runDirectoryBackup();
    showToast('自动备份文件夹已连接。', 'success');
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    showToast(error instanceof Error ? error.message : '无法选择备份文件夹。', 'error');
  }
});

forgetBackupButton.addEventListener('click', async () => {
  await forgetBackupDirectory();
  backupDirectory = null;
  persist({ ...library, backupDirectoryName: null });
  updateBackupStatus('自动备份：未开启');
  showToast('自动备份已关闭。');
});

document.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const closeButton = target.closest<HTMLElement>('[data-close-dialog]');
  if (closeButton?.dataset.closeDialog) {
    requireElement<HTMLDialogElement>(`#${closeButton.dataset.closeDialog}`).close();
  }
});

for (const dialog of [importDialog, editDialog, peopleDialog, bookDialog]) {
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}

editDialog.addEventListener('close', () => {
  dictation.stop();
  voiceStatus.textContent = '语音输入使用浏览器中文识别，边说边写入正文。';
});

setupRevisit(() => library.memories, id => {
  if (app.inert) return;
  searchInput.value = '';
  selectMemory(id);
});
setupTheme();
void initializeStorage();

