// quickParse.mjs —— 速记输入的本地自然语言解析（纯函数，可单测）。
// 只识别显式 token：#分类、!优先级、日期词；不做模糊猜测，解析结果可撤销。
// 日期只有日期粒度（任务模型没有 dueTime），时间短语保留在标题里。

const WEEKDAY_INDEX = { '一': 0, '二': 1, '三': 2, '四': 3, '五': 4, '六': 5, '日': 6, '天': 6 };
const PRIORITY = { '高': 'high', '中': 'mid', '低': 'low', 'high': 'high', 'mid': 'mid', 'low': 'low' };
const RELATIVE = { '今天': 0, '今日': 0, '明天': 1, '明日': 1, '后天': 2, '大后天': 3 };

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

export function ymd(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d, n) {
  const x = startOfDay(d);
  x.setDate(x.getDate() + n);
  return x;
}

function validYmd(y, m, d) {
  const x = new Date(y, m - 1, d);
  return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d;
}

// 月日没有年份：从今年起在 5 年窗口内找第一个合法且不早于今天的日期。
// 这样 2月29日 会落到下一个闰年，而不是在平年被忽略。
function resolveMonthDay(now, mo, d) {
  const today = startOfDay(now);
  for (let i = 0; i <= 4; i++) {
    const y = now.getFullYear() + i;
    if (!validYmd(y, mo, d)) continue;
    const target = new Date(y, mo - 1, d);
    if (target >= today) return target;
  }
  return null;
}

function toDate(value) {
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  if (typeof value === 'string' && value) {
    const n = Date.parse(value);
    if (!Number.isNaN(n)) return new Date(n);
  }
  return new Date();
}

function consume(state, match, kind, value) {
  state.matched.push({ kind: kind, text: match[0], value: value });
  state.rest = state.rest.slice(0, match.index) + ' ' + state.rest.slice(match.index + match[0].length);
  return value;
}

// 按优先级找「一个」日期：ISO > 月日 > 斜杠 > 周几 > 相对词。
function resolveDate(state, now) {
  const today = startOfDay(now);

  let m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(state.rest);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (validYmd(y, mo, d)) return consume(state, m, 'date', ymd(new Date(y, mo - 1, d)));
  }

  // 中文显式年份必须排在「M月D日」之前，否则年份会残留在标题里
  m = /(\d{4})年(\d{1,2})月(\d{1,2})[日号]?/.exec(state.rest);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (validYmd(y, mo, d)) return consume(state, m, 'date', ymd(new Date(y, mo - 1, d)));
  }

  m = /(\d{1,2})月(\d{1,2})[日号]/.exec(state.rest);
  if (m) {
    const target = resolveMonthDay(now, Number(m[1]), Number(m[2]));
    if (target) return consume(state, m, 'date', ymd(target));
  }

  m = /(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/.exec(state.rest);
  if (m) {
    const target = resolveMonthDay(now, Number(m[1]), Number(m[2]));
    if (target) return consume(state, m, 'date', ymd(target));
  }

  m = /(下|本|这)?(?:周|星期)([一二三四五六日天])/.exec(state.rest);
  if (m) {
    const monday = addDays(today, -((today.getDay() + 6) % 7));
    let target = addDays(monday, WEEKDAY_INDEX[m[2]]);
    if (m[1] === '下') target = addDays(target, 7);
    else if (!m[1] && target < today) target = addDays(target, 7);
    return consume(state, m, 'date', ymd(target));
  }

  m = /(大后天|后天|明天|明日|今天|今日)/.exec(state.rest);
  if (m) return consume(state, m, 'date', ymd(addDays(today, RELATIVE[m[1]])));

  return null;
}

/**
 * 解析速记文本。
 * @param {string} text
 * @param {{now?: Date|number|string, categories?: string[]}} [options]
 * @returns {{title: string, dueDate: string|null, category: string|null, priority: string|null,
 *            matched: Array<{kind: string, text: string, value: string}>}}
 */
export function parseQuickInput(text, options) {
  const opts = options || {};
  const original = String(text == null ? '' : text);
  const now = toDate(opts.now);
  const state = { rest: original, matched: [] };

  let priority = null;
  const pm = /!(高|中|低|high|mid|low)(?![a-zA-Z])/i.exec(state.rest);
  if (pm) {
    const mapped = PRIORITY[pm[1].toLowerCase()] || PRIORITY[pm[1]];
    if (mapped) priority = consume(state, pm, 'priority', mapped);
  }

  let category = null;
  const cm = /#([^\s#]+)/.exec(state.rest);
  if (cm) {
    const name = cm[1];
    const cats = opts.categories;
    if (!Array.isArray(cats) || cats.indexOf(name) >= 0) {
      category = consume(state, cm, 'category', name);
    }
  }

  const dueDate = resolveDate(state, now);

  const cleaned = state.rest.replace(/\s+/g, ' ').trim();
  const title = cleaned || original.trim();
  return {
    title: title,
    dueDate: dueDate,
    category: category,
    priority: priority,
    matched: state.matched
  };
}
