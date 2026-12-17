'use strict';
// 按提案 §2 的口径计算机械投影：
//   projection = wc-l 行数 − Σ(仍存在于 renderer.js 的可迁移函数跨度)
// 可迁移集合 = 映射文件里的 11 个视图分片 + lateMigrations。
// 已迁出或已重命名的函数跨度为 0，并列入 absent。
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const STOP_THRESHOLD = 800;
// 与提案 §5 的 11 个视图分片一一对应；拼错或新增分片必须显式更新这里
const KNOWN_SHARDS = [
  'calendarView', 'composeView', 'taskView', 'dailyView', 'weeklyView', 'usageView',
  'syncView', 'settingsView', 'widgetView', 'backupView', 'paletteView'
];

function wcLines(text) {
  return (String(text).match(/\n/g) || []).length;
}

function topLevelFunctions(text) {
  const out = [];
  String(text).split(/\r?\n/).forEach((line, i) => {
    const m = /^  (?:async )?function ([A-Za-z_$][\w$]*)\s*\(/.exec(line);
    if (m) out.push({ name: m[1], line: i + 1 });
  });
  return out;
}

function validateMap(map) {
  const errors = [];
  if (!map || map.version !== 1) errors.push('映射文件 version 必须为 1');
  if (!map || !map.shards || typeof map.shards !== 'object') {
    errors.push('映射文件缺少 shards');
    return errors;
  }
  const seen = new Map();
  Object.keys(map.shards).forEach((shard) => {
    if (KNOWN_SHARDS.indexOf(shard) < 0) { errors.push('未知分片: ' + shard); return; }
    const names = map.shards[shard];
    if (!Array.isArray(names)) { errors.push(shard + ' 必须是数组'); return; }
    names.forEach((name) => {
      if (seen.has(name)) errors.push('函数重复归属: ' + name + '（' + seen.get(name) + ' / ' + shard + '）');
      else seen.set(name, shard);
    });
  });
  (map.lateMigrations || []).forEach((name) => {
    if (seen.has(name)) errors.push('lateMigration 与分片重复: ' + name);
    seen.set(name, 'lateMigrations');
  });
  return errors;
}

function measure({ text, map }) {
  const errors = validateMap(map);
  if (errors.length) throw new Error(errors.join('\n'));
  const total = wcLines(text);
  const starts = topLevelFunctions(text);
  const spans = new Map();
  starts.forEach((s, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].line : total + 1;
    spans.set(s.name, end - s.line);
  });
  const migratable = [];
  Object.keys(map.shards).forEach((k) => map.shards[k].forEach((n) => migratable.push(n)));
  (map.lateMigrations || []).forEach((n) => migratable.push(n));
  const present = migratable.filter((n) => spans.has(n));
  const absent = migratable.filter((n) => !spans.has(n));
  const remainingMigratableSpan = present.reduce((sum, n) => sum + (spans.get(n) || 0), 0);
  const projection = total - remainingMigratableSpan;
  return {
    lines: total,
    remainingMigratableSpan: remainingMigratableSpan,
    absent: absent,
    projection: projection,
    stop: projection > STOP_THRESHOLD
  };
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') { out.json = true; continue; }
    if (a === '--file' || a === '--map') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error('缺少参数值: ' + a);
      out[a.slice(2)] = value;
    }
  }
  return out;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    return 2;
  }
  const file = path.resolve(ROOT, args.file || 'src/renderer.js');
  const mapFile = path.resolve(ROOT, args.map || 'scripts/renderer-split-map.json');
  const text = fs.readFileSync(file, 'utf8');
  const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
  const result = measure({ text: text, map: map });
  result.file = path.relative(ROOT, file);
  const ordered = {
    file: result.file, lines: result.lines, remainingMigratableSpan: result.remainingMigratableSpan,
    absent: result.absent, projection: result.projection, stop: result.stop
  };
  if (args.json) process.stdout.write(JSON.stringify(ordered) + '\n');
  else {
    console.log('文件: ' + ordered.file);
    console.log('当前行数: ' + ordered.lines);
    console.log('仍可迁移跨度: ' + ordered.remainingMigratableSpan);
    console.log('投影: ' + ordered.projection + (ordered.stop ? '（>800，停止）' : '（≤800，继续）'));
    console.log('已迁出/重命名: ' + (ordered.absent.length ? ordered.absent.join(', ') : '（无）'));
  }
  return 0;
}

if (require.main === module) process.exit(main());

module.exports = { wcLines, topLevelFunctions, validateMap, measure, parseArgs, STOP_THRESHOLD };
