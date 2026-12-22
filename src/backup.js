'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');

const DATA_FILES = ['tasks.json', 'dailyLogs.json', 'settings.json', 'syncmeta.json', 'alarms.json'];
// syncmeta 只是同步游标/时间，不参与去重；否则每 30s 心跳会冲掉最近 10 份业务快照
const HASH_FILES = ['tasks.json', 'dailyLogs.json', 'settings.json', 'alarms.json'];
// 后来才纳入的数据文件：旧恢复点/旧导出包没有它们时按缺失跳过，保持向后兼容
const OPTIONAL_DATA_FILES = ['alarms.json'];

function shouldAutoBackup(settings) {
  return !(settings && settings.backup && settings.backup.enabled === false);
}

function settingsForHash(text) {
  try {
    const s = JSON.parse(text);
    if (s && typeof s === 'object') {
      delete s.lastReminded;
      if (s.widget && typeof s.widget === 'object') {
        delete s.widget.rect;
        delete s.widget.expanded;
        delete s.widget.opacity;
        delete s.widget.blur;
        delete s.widget.scale;
        if (Object.keys(s.widget).length === 0) delete s.widget;
      }
      return JSON.stringify(s);
    }
  } catch (e) { /* 保留原文由后续校验处理 */ }
  return text;
}

function safeId(id) {
  if (typeof id !== 'string' || !/^[0-9]{8}-[0-9]{6}-[0-9]{3}(-[0-9]+)?$/.test(id)) {
    throw new Error('恢复点 ID 非法');
  }
  return id;
}

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function localDay(ts) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
    '-' + String(d.getDate()).padStart(2, '0');
}

function idFor(ts) {
  const d = new Date(ts);
  const p = (n, w) => String(n).padStart(w || 2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' +
    p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '-' + p(d.getMilliseconds(), 3);
}

async function readIfExists(file) {
  try {
    return await fsp.readFile(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

function countTasks(text) {
  try {
    const v = JSON.parse(text);
    return Array.isArray(v) ? v.length : 0;
  } catch (e) {
    return 0;
  }
}

function countLogs(text) {
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).length : 0;
  } catch (e) {
    return 0;
  }
}

function hasSyncCode(text) {
  try {
    const v = JSON.parse(text);
    return !!(v && v.syncCode);
  } catch (e) {
    return false;
  }
}

function createBackupManager(options) {
  const dataDir = options.dataDir;
  const backupDir = options.backupDir;
  const appVersion = options.appVersion || '';
  const recentLimit = options.recentLimit || 10;
  const dailyDays = options.dailyDays || 7;
  const now = options.now || Date.now;
  let queue = Promise.resolve();

  async function list() {
    let entries = [];
    try {
      entries = await fsp.readdir(backupDir);
    } catch (e) {
      return [];
    }
    const out = [];
    for (const name of entries) {
      if (name.startsWith('.')) continue;
      try {
        const meta = JSON.parse(await fsp.readFile(path.join(backupDir, name, 'meta.json'), 'utf8'));
        if (meta && meta.id === name) out.push(meta);
      } catch (e) {
        // 未完成或损坏的恢复点忽略
      }
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }

  async function prune() {
    const all = await list();
    const keep = new Set(all.slice(0, recentLimit).map((m) => m.id));
    const seen = new Set();
    for (const meta of all) {
      const day = localDay(meta.createdAt);
      if (seen.has(day) || seen.size >= dailyDays) continue;
      if (now() - meta.createdAt > dailyDays * 86400000) continue;
      seen.add(day);
      keep.add(meta.id);
    }
    for (const meta of all) {
      if (keep.has(meta.id)) continue;
      try {
        await fsp.rm(path.join(backupDir, meta.id), { recursive: true, force: true });
      } catch (e) {
        // 删除失败下次轮转重试
      }
    }
  }

  async function beforeWrite(reason) {
    const run = async () => {
      const contents = {};
      let any = false;
      for (const name of DATA_FILES) {
        const text = await readIfExists(path.join(dataDir, name));
        if (text !== null) any = true;
        contents[name] = text === null ? 'null' : text;
      }
      if (!any) return { created: false, skipped: 'empty' };
      const setHash = sha256(HASH_FILES.map((name) => {
        const text = name === 'settings.json' ? settingsForHash(contents[name]) : contents[name];
        return sha256(text);
      }).join(''));
      const existing = await list();
      if (existing.length && existing[0].setHash === setHash) {
        return { created: false, setHash, skipped: 'unchanged' };
      }

      const ts = now();
      let id = idFor(ts);
      let suffix = 0;
      while (fs.existsSync(path.join(backupDir, id))) {
        suffix += 1;
        id = idFor(ts) + '-' + suffix;
      }
      const tmpDir = path.join(backupDir, '.tmp-' + id);
      const finalDir = path.join(backupDir, id);
      await fsp.mkdir(tmpDir, { recursive: true });
      const files = {};
      for (const name of DATA_FILES) {
        await fsp.writeFile(path.join(tmpDir, name), contents[name], 'utf8');
        files[name] = { sha256: sha256(contents[name]), size: Buffer.byteLength(contents[name]) };
      }
      const meta = {
        id,
        createdAt: ts,
        reason: reason || 'write',
        appVersion,
        setHash,
        files,
        taskCount: countTasks(contents['tasks.json']),
        logDays: countLogs(contents['dailyLogs.json']),
        hasSyncCode: hasSyncCode(contents['settings.json'])
      };
      await fsp.writeFile(path.join(tmpDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
      await fsp.rename(tmpDir, finalDir);
      await prune();
      return { created: true, id, setHash };
    };
    const result = queue.then(run, run);
    queue = result.then(() => {}, () => {});
    return result;
  }

  async function spaceUsage() {
    let total = 0;
    let entries = [];
    try {
      entries = await fsp.readdir(backupDir);
    } catch (e) {
      return 0;
    }
    for (const name of entries) {
      if (name.startsWith('.')) continue;
      const dir = path.join(backupDir, name);
      try {
        for (const file of await fsp.readdir(dir)) {
          total += (await fsp.stat(path.join(dir, file))).size;
        }
      } catch (e) {
        // 未完成恢复点忽略
      }
    }
    return total;
  }

  async function writeAtomic(file, text) {
    const tmp = file + '.tmp';
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(tmp, text, 'utf8');
    await fsp.rename(tmp, file);
  }

  function checksumOf(value) {
    return sha256(JSON.stringify(value));
  }

  function maskSettings(text, includeSecrets) {
    const s = JSON.parse(text);
    if (!includeSecrets) {
      s.syncCode = '';
      s.serverUrl = '';
    }
    return s;
  }

  async function verifySet(dir, meta) {
    if (!meta || !meta.files) throw new Error('恢复点缺少文件校验信息');
    for (const name of DATA_FILES) {
      const expected = meta.files[name];
      if (!expected || typeof expected.sha256 !== 'string') {
        // 旧恢复点没有后来才纳入的文件（如 alarms.json）：跳过，不阻断恢复
        if (OPTIONAL_DATA_FILES.includes(name)) continue;
        throw new Error('恢复点缺少 ' + name + ' 校验信息');
      }
      const text = await fsp.readFile(path.join(dir, name), 'utf8');
      if (sha256(text) !== expected.sha256 || Buffer.byteLength(text) !== expected.size) {
        throw new Error('恢复点校验失败: ' + name);
      }
    }
    return true;
  }

  async function readMeta(id) {
    safeId(id);
    const dir = path.join(backupDir, id);
    const metaPath = path.join(dir, 'meta.json');
    if (!fs.existsSync(metaPath)) throw new Error('恢复点不存在');
    const meta = JSON.parse(await fsp.readFile(metaPath, 'utf8'));
    await verifySet(dir, meta);
    return { dir, meta };
  }

  async function restoreSet(id) {
    const { dir } = await readMeta(id);
    const pre = await beforeWrite('pre-restore');
    const files = ['tasks.json', 'dailyLogs.json', 'settings.json', 'alarms.json'];
    const originals = {};
    const restored = [];
    try {
      for (const name of files) {
        let text;
        try {
          text = await fsp.readFile(path.join(dir, name), 'utf8');
        } catch (e) {
          // 旧恢复点没有后来才纳入的文件：跳过，保留现有数据
          if (OPTIONAL_DATA_FILES.includes(name) && e.code === 'ENOENT') continue;
          throw e;
        }
        JSON.parse(text); // 恢复点损坏时先失败，不覆盖现有数据
        const target = path.join(dataDir, name);
        originals[name] = await fsp.readFile(target, 'utf8').catch(() => null);
        await writeAtomic(target, text);
        restored.push(name);
      }
      return { preRestoreId: pre.id || '', restoredFiles: restored };
    } catch (err) {
      for (const name of restored) {
        const target = path.join(dataDir, name);
        if (originals[name] === null) await fsp.rm(target, { force: true });
        else await writeAtomic(target, originals[name]);
      }
      throw err;
    }
  }

  async function exportBundle(id, opts) {
    const includeSecrets = !!(opts && opts.includeSecrets);
    const { dir, meta } = await readMeta(id);
    // 旧恢复点可能没有 alarms.json：导出为空列表，保持包结构统一
    const alarmsText = await readIfExists(path.join(dir, 'alarms.json'));
    const files = {
      tasks: JSON.parse(await fsp.readFile(path.join(dir, 'tasks.json'), 'utf8')),
      dailyLogs: JSON.parse(await fsp.readFile(path.join(dir, 'dailyLogs.json'), 'utf8')),
      settings: maskSettings(await fsp.readFile(path.join(dir, 'settings.json'), 'utf8'), includeSecrets),
      syncmeta: JSON.parse(await fsp.readFile(path.join(dir, 'syncmeta.json'), 'utf8')),
      alarms: alarmsText === null || alarmsText === 'null' ? { version: 1, alarms: [] } : JSON.parse(alarmsText)
    };
    const checksums = {};
    Object.keys(files).forEach((key) => { checksums[key] = checksumOf(files[key]); });
    return {
      text: JSON.stringify({
        format: 'lightframe-backup',
        formatVersion: 1,
        exportedAt: new Date(now()).toISOString(),
        appVersion,
        files,
        checksums
      }, null, 2),
      filename: 'lightframe-backup-' + meta.id + '.json'
    };
  }

  function assertBundleShape(bundle) {
    if (!bundle || bundle.format !== 'lightframe-backup' || bundle.formatVersion !== 1) {
      throw new Error('不是受支持的备份文件');
    }
    if (!bundle.files || typeof bundle.files !== 'object') throw new Error('备份文件缺少 files');
    if (!Array.isArray(bundle.files.tasks)) throw new Error('tasks 必须是数组');
    for (const key of ['dailyLogs', 'settings', 'syncmeta']) {
      if (!bundle.files[key] || typeof bundle.files[key] !== 'object' || Array.isArray(bundle.files[key])) {
        throw new Error(key + ' 必须是对象');
      }
    }
    // alarms 为后加字段：旧导出包可以没有，存在时必须是对象
    if (bundle.files.alarms !== undefined &&
      (!bundle.files.alarms || typeof bundle.files.alarms !== 'object' || Array.isArray(bundle.files.alarms))) {
      throw new Error('alarms 必须是对象');
    }
    if (!bundle.checksums || typeof bundle.checksums !== 'object') throw new Error('备份缺少 checksums');
  }

  async function importBundle(text) {
    const bundle = JSON.parse(text);
    assertBundleShape(bundle);
    for (const key of ['tasks', 'dailyLogs', 'settings', 'syncmeta', 'alarms']) {
      if (!(key in bundle.files)) {
        // 旧导出包不含 alarms：允许导入，恢复时跳过
        if (key === 'alarms') continue;
        throw new Error('备份缺少 ' + key);
      }
      if (checksumOf(bundle.files[key]) !== bundle.checksums[key]) {
        throw new Error(key + ' 校验失败');
      }
    }
    return {
      bundle,
      summary: {
        taskCount: Array.isArray(bundle.files.tasks) ? bundle.files.tasks.length : 0,
        logDays: Object.keys(bundle.files.dailyLogs || {}).length,
        hasSyncCode: !!(bundle.files.settings && bundle.files.settings.syncCode)
      }
    };
  }

  async function restoreBundle(bundle) {
    assertBundleShape(bundle);
    const pre = await beforeWrite('pre-restore');
    const writes = [
      ['tasks.json', bundle.files.tasks],
      ['dailyLogs.json', bundle.files.dailyLogs],
      ['settings.json', bundle.files.settings]
    ];
    // 旧导出包没有 alarms：跳过而不是写空，避免误清空现有闹钟
    if (bundle.files.alarms !== undefined) writes.push(['alarms.json', bundle.files.alarms]);
    const originals = {};
    const done = [];
    try {
      for (const [name, value] of writes) {
        const target = path.join(dataDir, name);
        originals[name] = await fsp.readFile(target, 'utf8').catch(() => null);
        await writeAtomic(target, JSON.stringify(value, null, 2));
        done.push(name);
      }
      return { preRestoreId: pre.id || '', restoredFiles: done };
    } catch (err) {
      for (const name of done) {
        const target = path.join(dataDir, name);
        if (originals[name] === null) await fsp.rm(target, { force: true });
        else await writeAtomic(target, originals[name]);
      }
      throw err;
    }
  }

  return {
    beforeWrite, list, prune, spaceUsage,
    restore: restoreSet, exportBundle, importBundle, restoreBundle, checksumOf
  };
}

module.exports = {
  DATA_FILES,
  HASH_FILES,
  createBackupManager,
  safeId,
  settingsForHash,
  shouldAutoBackup,
  sha256,
  localDay
};
