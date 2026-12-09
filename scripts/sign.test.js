'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const S = require('./sign.js');

test('sign: 缺少 path 时抛错', async () => {
  await assert.rejects(() => S.sign({}, { env: {} }), /缺少 path/);
});

test('sign: 非签名目标直接跳过', async () => {
  await S.sign({ path: 'dist/latest.yml', hash: 'sha256' }, { env: {} });
});

test('sign: 无凭据时安静跳过，不抛错', async () => {
  await S.sign({ path: 'app.exe', hash: 'sha256' }, { env: {} });
});

test('sign: 显式 mode=none 时跳过', async () => {
  await S.sign({ path: 'app.exe', hash: 'sha256' }, { env: {}, mode: 'none' });
});

test('findSignTool: 优先级 SIGNTOOL_PATH > Windows SDK > 缓存', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-signtool-'));
  const kits = path.join(dir, 'kits');
  const sdkTool = path.join(kits, '10.0.1', 'x64', 'signtool.exe');
  const cacheRoot = path.join(dir, 'cache');
  const cacheTool = path.join(cacheRoot, 'pkg', 'windows-10', 'x64', 'signtool.exe');
  const explicit = path.join(dir, 'explicit-signtool.exe');
  fs.mkdirSync(path.dirname(sdkTool), { recursive: true });
  fs.mkdirSync(path.dirname(cacheTool), { recursive: true });
  fs.writeFileSync(sdkTool, '');
  fs.writeFileSync(cacheTool, '');
  fs.writeFileSync(explicit, '');
  try {
    const roots = { kitsRoot: kits, cacheRoot: cacheRoot };
    assert.equal(S.findSignTool({ SIGNTOOL_PATH: explicit }, roots), explicit);
    assert.equal(S.findSignTool({}, roots), sdkTool);
    fs.rmSync(kits, { recursive: true, force: true });
    assert.equal(S.findSignTool({}, roots), cacheTool);
    assert.equal(S.findSignTool({}, { kitsRoot: kits, cacheRoot: path.join(dir, 'empty') }), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('verifyFileSignature: 中文路径能读到真实签名状态', async (t) => {
  if (process.platform !== 'win32') return t.skip('仅 Windows');
  // 用 System32 下的真实 PE（cmd.exe）而非 notepad.exe：后者在部分 Windows Server
  // 上是应用别名/非签名占位，Get-AuthenticodeSignature 会失败返回 Unknown。
  const src = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'cmd.exe');
  if (!fs.existsSync(src)) return t.skip('cmd.exe 不存在');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lw-签名-'));
  const file = path.join(dir, '中文 产物.exe');
  fs.copyFileSync(src, file);
  try {
    const status = await S.verifyFileSignature(file);
    // 旧实现经 stdin 传路径，中文路径会读不到文件而返回 Unknown；
    // 同时 SignatureStatus.Valid 的枚举值为 0，旧布尔判断也会把有效签名误判为 Unknown。
    assert.notEqual(status, 'Unknown');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sign: 找不到证书时 local 模式报错', async () => {
  await assert.rejects(
    () => S.sign({ path: 'app.exe', hash: 'sha256', cscInfo: null }, { env: {}, mode: 'local' }),
    /未找到可用证书|未找到 signtool/
  );
});
