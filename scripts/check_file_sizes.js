'use strict';
// 文件大小基线门禁：受控文件不得超过基线。基线只允许下调，
// 上调必须走独立评审提案（条目带 reason/review）。
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DEFAULT_BASELINE = path.join(ROOT, '.file-size-baseline.json');

function wcLines(text) {
  return (String(text).match(/\n/g) || []).length;
}

function checkSizes({ baseline, read }) {
  const findings = [];
  const files = (baseline && baseline.files) || {};
  Object.keys(files).forEach(function (rel) {
    const entry = files[rel];
    if (!entry || typeof entry.max !== 'number') {
      findings.push({ file: rel, message: '基线缺少 max' });
      return;
    }
    let text;
    try {
      text = read(rel);
    } catch (e) {
      findings.push({ file: rel, message: '无法读取: ' + (e && e.message || e) });
      return;
    }
    const current = wcLines(text);
    if (current > entry.max) {
      findings.push({ file: rel, current: current, max: entry.max, message: '超过基线 ' + (current - entry.max) + ' 行' });
    }
  });
  return findings;
}

function main() {
  const baselinePath = process.argv[2] || DEFAULT_BASELINE;
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const findings = checkSizes({
    baseline: baseline,
    read: (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
  });
  if (findings.length) {
    findings.forEach(function (x) {
      console.error('FAIL ' + x.file + ': ' + x.message);
    });
    return 1;
  }
  console.log('file size baseline OK');
  return 0;
}

if (require.main === module) process.exit(main());

module.exports = { wcLines, checkSizes, main };
