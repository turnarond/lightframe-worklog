'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('./release.js');

const noopLog = { log() {} };

test('checkSignatureGate: 无非 exe 产物时跳过', async () => {
  const r = await R.checkSignatureGate({}, ['latest.yml', 'app.exe.blockmap'], noopLog, {});
  assert.equal(r.ok, true);
  assert.equal(r.required, false);
});

test('checkSignatureGate: 未强制时未签名仅告警放行', async () => {
  const r = await R.checkSignatureGate({}, ['missing-installer.exe'], noopLog, {});
  assert.equal(r.ok, true);
  assert.equal(r.required, false);
  assert.equal(r.gate.ok, false);
});

test('checkSignatureGate: 强制时未签名阻断', async () => {
  await assert.rejects(
    () => R.checkSignatureGate({ 'require-signature': true }, ['missing-installer.exe'], noopLog, {}),
    /签名校验未通过/
  );
});

test('checkSignatureGate: 强制但没有可校验 exe 时阻断（不 fail-open）', async () => {
  await assert.rejects(
    () => R.checkSignatureGate({ 'require-signature': true }, ['latest.yml'], noopLog, {}),
    /没有可校验的 exe/
  );
});

test('checkSignatureGate: 强制开关带值时同样生效', async () => {
  await assert.rejects(
    () => R.checkSignatureGate({ 'require-signature': '1' }, ['missing-installer.exe'], noopLog, {}),
    /签名校验未通过/
  );
});
