import { parseTime } from './parse-time';
import type { ParseOptions } from './types';
import { writingDay } from './writing-date';

const signature = /(?:^|[。！？\s—-])(?:[-—~·]*\s*)?(写于|写作日期|落笔于|记于|记录于|作于|完稿于|于)?\s*[:：]?\s*((?:19|20)\d{2}\s*(?:年|[-./])\s*\d{1,2}\s*(?:月|[-./])\s*\d{1,2}[日号]?|\d{8})(?:\s*(?:[上下]午|凌晨|晚间?|夜|深夜|清晨|星期[一二三四五六日天]|周[一二三四五六日天]|\d{1,2}[:时点]\d{1,2}(?::\d{2})?分?))*\s*(?:[，,·]?\s*(?:于|在|写于|记于)[\u4e00-\u9fff]{1,12})?[。.]?$/u;
const expressions = /(?<!\d)(?:19|20)\d{2}(?:年(?:\d{1,2}月(?:\d{1,2}[日号]?)?|(?:的|那年)?[春夏秋冬][天季]?)?|[-/.]\d{1,2}(?:[-/.]\d{1,2})?)|(?:[初高][一二三]|[七八九]年级)(?:那年)?(?:的)?(?:[上下]学期|[春夏秋冬][天季]?|寒假|暑假|开学|毕业)?|中考[前后]?|初中毕业/g;

function normalize(text: string) {
  return text.normalize('NFKC').replace(/([〇零一二三四五六七八九]{4})年/g, (_, year: string) =>
    [...year].map(c => '〇一二三四五六七八九'.indexOf(c.replace('零', '〇'))).join('') + '年')
    .replace(/([年月])([一二三四五六七八九十]{1,3})(?=[月日号])/g, (_, unit: string, digits: string) => {
      const [a, b] = digits.split('十');
      const n = (c = '') => '〇一二三四五六七八九'.indexOf(c);
      return unit + (b === undefined ? n(a) : (n(a) || 1) * 10 + n(b));
    });
}

export function inferDates(body: string, options: ParseOptions = {}, title = '') {
  const lines = normalize(body.trim()).split(/\r?\n/);
  let writtenOn = '';
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 3); i--) {
    const line = lines[i]!.trim();
    const match = signature.exec(line.replace(/\s+/g, ' '));
    if (!match || (!match[1] && (match.index > 0 || i !== lines.length - 1 || i === 0))) continue;
    const date = match[2]!.replace(/\s/g, '').replace('号', '日').replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');
    writtenOn = writingDay(date);
    lines[i] = line.replace(/\s+/g, ' ').slice(0, match.index);
    break;
  }
  const text = (normalize(title) + '\n' + lines.join('\n'))
    .replace(/(\d{4})\s+年/g, '$1年')
    .replace(/(\d{4}年|[初高][一二三])(?:的)?(?:那个|那一个|那年)(?=[春夏秋冬])/g, '$1')
    .replace(/([初高][一二三])(?:的)?(上半|下半)学期/g, (_, grade, term) => grade + term[0] + '学期');
  const candidates = new Map<string, NonNullable<ReturnType<typeof parseTime>['range']>>();
  const add = (value: string) => {
    const range = parseTime(value, options).range;
    if (range) candidates.set(value, range);
  };
  for (const match of text.matchAll(expressions)) {
    const value = match[0].replace(/年那年/, '年').replace(/的$/, '');
    if (/^高[一二三]$/.test(value) && /^高[一二三](?:个|倍|点|些|米|分)/.test(text.slice(match.index))) continue;
    add(value);
  }
  if (writtenOn) {
    for (const m of text.matchAll(/(去年|前年|那是\d{1,2}年前)(?:的)?([春夏秋冬]天?|\d{1,2}月(?:\d{1,2}日)?)?/g)) {
      const diff = m[1] === '去年' ? 1 : m[1] === '前年' ? 2 : Number(m[1]!.slice(2, -2));
      add((Number(writtenOn.slice(0, 4)) - diff) + '年' + (m[2] ?? ''));
    }
  }
  const choices = [...candidates.keys()];
  const specific = choices.find(key => {
    const r = candidates.get(key)!;
    return [...candidates.values()].every(other => r.startDay >= other.startDay && r.endDay <= other.endDay);
  });
  return { writtenOn, timeText: specific ?? '', choices };
}
