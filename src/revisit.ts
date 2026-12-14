import { byWritingDate, localDay } from './time/writing-date';
import type { MemoryEntry } from './storage/memory-store';

export function sameDay(entries: readonly MemoryEntry[], date: string) {
  return byWritingDate(entries.filter(entry => entry.writtenOn?.slice(5) === date.slice(5)));
}

const prompts = [
  '小时候放学回家，推开门最先闻到什么味道？',
  '如果能再坐一次从前的公交车，你会在哪一站下车？',
  '谁的口头禅，你到现在还会模仿？',
  '记忆中最漫长的一个夏天，你是怎么过的？',
  '写一写曾经常去、现在却找不到的小店。',
  '如果给十年前的自己寄一张照片，你会选哪一张？',
  '有哪件旧物，搬过几次家你也舍不得丢？',
  '想起一场雨。那天是谁把伞往你这边挪了挪？',
];

export function promptCard() {
  const card = document.createElement('div');
  card.className = 'prompt-card';
  let index = Math.floor(Math.random() * prompts.length);
  const question = document.createElement('span');
  question.textContent = prompts[index]!;
  const next = document.createElement('button');
  next.type = 'button';
  next.textContent = '换一题';
  next.onclick = () => { index = (index + 1) % prompts.length; question.textContent = prompts[index]!; };
  card.append(question, next);
  return card;
}

export function setupRevisit(getEntries: () => readonly MemoryEntry[], open: (id: string) => void) {
  const dialog = document.querySelector<HTMLDialogElement>('#revisit')!;
  const month = dialog.querySelector<HTMLInputElement>('input')!;
  const grid = dialog.querySelector<HTMLElement>('.day-grid')!;
  const results = dialog.querySelector<HTMLElement>('.day-results')!;
  let selected = localDay();

  function visit(id: string) {
    dialog.close();
    open(id);
  }

  function render() {
    const entries = getEntries();
    month.value = selected.slice(0, 7);
    const year = Number(selected.slice(0, 4));
    const m = Number(selected.slice(5, 7));
    const days = new Date(year, m, 0).getDate();
    const counts = new Map<string, number>();
    for (const entry of entries) {
      const day = entry.writtenOn?.slice(5);
      if (day) counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    grid.replaceChildren();
    for (const name of '一二三四五六日') {
      const cell = document.createElement('span');
      cell.textContent = name;
      grid.append(cell);
    }
    for (let i = 1; i <= days; i++) {
      const date = month.value + '-' + String(i).padStart(2, '0');
      const button = document.createElement('button');
      button.textContent = String(i);
      const count = counts.get(date.slice(5)) ?? 0;
      button.title = date + ' · 历年共 ' + count + ' 篇';
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-pressed', String(date === selected));
      if (count) button.classList.add('has-writing');
      if (i === 1) button.style.gridColumnStart = String((new Date(year, m - 1, 1).getDay() + 6) % 7 + 1);
      button.onclick = () => { selected = date; render(); grid.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus(); };
      grid.append(button);
    }
    const matches = sameDay(entries, selected);
    results.replaceChildren();
    const heading = document.createElement('h3');
    heading.textContent = m + ' 月 ' + Number(selected.slice(8)) + ' 日 · 历年同日';
    results.append(heading);
    if (!matches.length) results.append('这一天还没有写过。选一个带圆点的日期，或随机翻一篇。');
    for (const entry of matches) {
      const button = document.createElement('button');
      button.textContent = entry.writtenOn + '　' + entry.title;
      button.onclick = () => visit(entry.id);
      results.append(button);
    }
    dialog.querySelector<HTMLButtonElement>('#random-entry')!.disabled = !entries.length;
  }

  document.querySelector<HTMLButtonElement>('#open-revisit')!.onclick = () => {
    selected = localDay();
    render();
    dialog.showModal();
  };
  month.onchange = () => {
    if (month.value && month.validity.valid) selected = month.value + '-01';
    render();
  };
  dialog.querySelector<HTMLButtonElement>('#random-entry')!.onclick = () => {
    const entries = getEntries();
    const entry = entries[Math.floor(Math.random() * entries.length)];
    if (entry) visit(entry.id);
  };
}
