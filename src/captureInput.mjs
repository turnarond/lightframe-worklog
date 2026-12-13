// captureInput.mjs —— 捕获输入的纯函数（剪贴板拆分、拖放路径拼详情），可单测。
// 不读取剪贴板、不碰文件系统：副作用留在 preload / renderer。

export const TITLE_MAX = 160;
export const DETAILS_MAX = 5000;

/**
 * 把剪贴板文本拆成标题与详情：首个非空行做标题，其余做详情。
 * @returns {{title: string, details: string}}
 */
export function splitClipboardText(text) {
  const src = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim();
  if (!src) return { title: '', details: '' };
  const lines = src.split('\n');
  const first = lines[0].trim();
  // 首行超出标题上限的部分并入详情，避免长单行内容被静默丢弃
  const rest = [first.slice(TITLE_MAX)].concat(lines.slice(1)).join('\n').trim();
  return {
    title: first.slice(0, TITLE_MAX),
    details: rest.slice(0, DETAILS_MAX)
  };
}

/**
 * 把拖入的文件/文件夹路径追加到任务详情（每行 `· 路径`），去重且不改入参。
 */
export function appendPathsToDetails(details, paths) {
  const base = String(details == null ? '' : details).replace(/\r\n?/g, '\n').trim();
  const lines = base ? base.split('\n') : [];
  const seen = new Set(lines.map(function (line) { return line.trim(); }));
  (Array.isArray(paths) ? paths : []).forEach(function (item) {
    const value = String(item == null ? '' : item).trim();
    if (!value) return;
    const line = '· ' + value;
    if (seen.has(line) || seen.has(value)) return;
    seen.add(line);
    lines.push(line);
  });
  return lines.join('\n').trim();
}
