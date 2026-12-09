'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('./sign-lib.js');

test('isSignableArtifact: exe 类产物需签名，其他不需要', () => {
  assert.equal(S.isSignableArtifact('光影工作志.exe'), true);
  assert.equal(S.isSignableArtifact('光影工作志 Setup 2.14.0.exe'), true);
  assert.equal(S.isSignableArtifact('__uninstaller-nsis-lightframe-worklog.exe'), true);
  assert.equal(S.isSignableArtifact('latest.yml'), false);
  assert.equal(S.isSignableArtifact('resources/app.asar'), false);
  assert.equal(S.isSignableArtifact(''), false);
  assert.equal(S.isSignableArtifact(null), false);
});

test('resolveMode: 无凭据为 none', () => {
  assert.equal(S.resolveMode({}, {}), 'none');
  assert.equal(S.resolveMode({}, { mode: 'none' }), 'none');
});

test('resolveMode: 本地证书为 local', () => {
  assert.equal(S.resolveMode({ CSC_LINK: 'cert.pfx' }, {}), 'local');
  assert.equal(S.resolveMode({ WIN_CSC_LINK: 'cert.pfx' }, {}), 'local');
  assert.equal(S.resolveMode({}, { certificateFile: 'cert.pfx' }), 'local');
});

test('resolveMode: SignPath 凭据齐全为 signpath，缺一即报错', () => {
  const full = {
    SIGNPATH_API_TOKEN: 't',
    SIGNPATH_ORGANIZATION_ID: 'org',
    SIGNPATH_PROJECT_SLUG: 'proj',
    SIGNPATH_SIGNING_POLICY_SLUG: 'pol',
    SIGNPATH_ARTIFACT_CONFIGURATION_SLUG: 'ac'
  };
  assert.equal(S.resolveMode(full, {}), 'signpath');
  const missing = Object.assign({}, full);
  delete missing.SIGNPATH_ARTIFACT_CONFIGURATION_SLUG;
  assert.throws(() => S.resolveMode(missing, {}), /SignPath 配置不完整/);
  // 显式 mode 优先
  assert.equal(S.resolveMode(full, { mode: 'none' }), 'none');
});

test('buildLocalSignArgs: PFX 参数含时间戳/哈希/证书', () => {
  const args = S.buildLocalSignArgs({
    file: 'app.exe', hash: 'sha256', certificateFile: 'cert.pfx', certificatePassword: 'pw'
  });
  assert.equal(args[0], 'sign');
  assert.ok(args.includes('/tr'));
  assert.ok(args.includes('/fd'));
  assert.equal(args[args.indexOf('/fd') + 1], 'sha256');
  assert.equal(args[args.indexOf('/f') + 1], 'cert.pfx');
  assert.equal(args[args.indexOf('/p') + 1], 'pw');
  assert.equal(args[args.length - 1], 'app.exe');
});

test('buildLocalSignArgs: 首遍用 /t，第二遍用 /tr', () => {
  const first = S.buildLocalSignArgs({ file: 'app.exe', hash: 'sha1', certificateFile: 'c.pfx' });
  assert.ok(first.includes('/t'));
  assert.ok(!first.includes('/tr'));
  const second = S.buildLocalSignArgs({ file: 'app.exe', hash: 'sha256', certificateFile: 'c.pfx', isNest: true });
  assert.ok(second.includes('/tr'));
});

test('buildLocalSignArgs: 第二遍双签追加 /as，首遍不加', () => {
  const first = S.buildLocalSignArgs({ file: 'app.exe', hash: 'sha1', certificateFile: 'c.pfx' });
  assert.ok(!first.includes('/as'));
  const second = S.buildLocalSignArgs({ file: 'app.exe', hash: 'sha256', certificateFile: 'c.pfx', isNest: true });
  assert.ok(second.includes('/as'));
});

test('readCertificate: 区分 PFX 与证书存储', () => {
  assert.deepEqual(S.readCertificate({ file: 'c.pfx', password: 'pw' }),
    { kind: 'file', file: 'c.pfx', password: 'pw' });
  assert.deepEqual(S.readCertificate({ thumbprint: 'ABC', subject: 'CN=x', store: 'my', isLocalMachineStore: true }),
    { kind: 'store', thumbprint: 'ABC', subject: 'CN=x', store: 'my', isLocalMachineStore: true });
  assert.equal(S.readCertificate(null), null);
  assert.equal(S.readCertificate({}), null);
});

test('buildStoreSignArgs: 证书存储用 /sha1', () => {
  const args = S.buildStoreSignArgs({ file: 'app.exe', hash: 'sha256', thumbprint: 'ABC123' });
  assert.equal(args[args.indexOf('/sha1') + 1], 'ABC123');
  assert.equal(args[args.length - 1], 'app.exe');
});

test('buildSignPathSubmitRequest: URL 与鉴权头', () => {
  const env = {
    SIGNPATH_API_TOKEN: 'tok',
    SIGNPATH_ORGANIZATION_ID: 'org1',
    SIGNPATH_PROJECT_SLUG: 'proj',
    SIGNPATH_SIGNING_POLICY_SLUG: 'pol',
    SIGNPATH_ARTIFACT_CONFIGURATION_SLUG: 'ac'
  };
  const req = S.buildSignPathSubmitRequest({ file: 'C:/out/app.exe', env: env });
  assert.ok(req.url.includes('/organization/org1/project/proj/signing-policy/pol/artifact-configuration/ac'));
  assert.equal(req.headers.Authorization, 'Bearer tok');
  assert.equal(req.body.artifact.fileName, 'C:/out/app.exe');
});

test('parseSignPathSubmitResponse: 取 id', () => {
  assert.deepEqual(S.parseSignPathSubmitResponse({ id: 'abc' }), { id: 'abc' });
  assert.equal(S.parseSignPathSubmitResponse({}), null);
  assert.equal(S.parseSignPathSubmitResponse(null), null);
});

test('parseSignPathStatusResponse: 识别 signed / failed / pending', () => {
  assert.equal(S.parseSignPathStatusResponse({
    artifacts: [{ status: 'SIGNED', signedDownloadUrl: 'https://x/y' }]
  }).state, 'signed');
  assert.equal(S.parseSignPathStatusResponse({
    artifacts: [{ status: 'FAILED', statusDescription: 'policy' }]
  }).state, 'failed');
  assert.equal(S.parseSignPathStatusResponse({
    artifacts: [{ status: 'PENDING' }]
  }).state, 'pending');
  assert.equal(S.parseSignPathStatusResponse({}).state, 'pending');
});

test('isSignatureAcceptable: 仅 Valid 通过', () => {
  assert.equal(S.isSignatureAcceptable('Valid'), true);
  assert.equal(S.isSignatureAcceptable('valid'), true);
  assert.equal(S.isSignatureAcceptable('NotSigned'), false);
  assert.equal(S.isSignatureAcceptable(''), false);
  assert.equal(S.isSignatureAcceptable(null), false);
});

test('resolveMode: SignPath 变量不完整时报错而不是静默降级', () => {
  assert.throws(
    () => S.resolveMode({ SIGNPATH_API_TOKEN: 't', SIGNPATH_ORGANIZATION_ID: 'org' }, {}),
    /SignPath 配置不完整/
  );
  // 即使同时存在本地证书，也不得悄悄改用另一套发布者身份
  assert.throws(
    () => S.resolveMode({ SIGNPATH_API_TOKEN: 't', CSC_LINK: 'cert.pfx' }, {}),
    /SignPath 配置不完整/
  );
});

test('resolveMode: 非法或凭据不全的显式 mode 报错', () => {
  assert.throws(() => S.resolveMode({}, { mode: 'sign-path' }), /未知签名模式/);
  assert.throws(() => S.resolveMode({}, { mode: 'signpath' }), /SignPath 配置不完整/);
});

test('shouldSignPass: SignPath 每个产物只签一遍，本地模式保留双签', () => {
  assert.equal(S.shouldSignPass('signpath', false), true);
  assert.equal(S.shouldSignPass('signpath', true), false);
  assert.equal(S.shouldSignPass('local', false), true);
  assert.equal(S.shouldSignPass('local', true), true);
  assert.equal(S.shouldSignPass('none', true), true);
});

test('certificateFromEnv: 从环境变量构造证书存储条目', () => {
  const cert = S.certificateFromEnv({
    SIGN_CERT_THUMBPRINT: ' AB CD ',
    SIGN_CERT_STORE: 'TrustedPeople',
    SIGN_CERT_MACHINE: '1',
    SIGN_CERT_SUBJECT: 'CN=Lightframe'
  });
  assert.equal(cert.kind, 'store');
  assert.equal(cert.thumbprint, 'ABCD');
  assert.equal(cert.store, 'TrustedPeople');
  assert.equal(cert.isLocalMachineStore, true);
  assert.equal(cert.subject, 'CN=Lightframe');
  const defaults = S.certificateFromEnv({ SIGN_CERT_THUMBPRINT: 'AB' });
  assert.equal(defaults.store, 'My');
  assert.equal(defaults.isLocalMachineStore, false);
  assert.equal(S.certificateFromEnv({}), null);
});

test('buildStoreSignArgs: 机器证书存储加 /sm，用户存储不加', () => {
  const user = S.buildStoreSignArgs({ file: 'app.exe', hash: 'sha256', thumbprint: 'ABC' });
  assert.ok(!user.includes('/sm'));
  const machine = S.buildStoreSignArgs({
    file: 'app.exe', hash: 'sha256', thumbprint: 'ABC', isLocalMachineStore: true
  });
  assert.ok(machine.includes('/sm'));
});

test('buildStoreSignArgs: 传存储名，第二遍双签追加 /as', () => {
  const args = S.buildStoreSignArgs({
    file: 'app.exe', hash: 'sha256', thumbprint: 'ABC', store: 'TrustedPeople', isNest: true
  });
  assert.equal(args[args.indexOf('/s') + 1], 'TrustedPeople');
  assert.ok(args.includes('/as'));
});

test('parseSignCliArgs: 标志与文件顺序无关', () => {
  assert.deepEqual(S.parseSignCliArgs(['--hash', 'sha256', 'a.exe']), { file: 'a.exe', hash: 'sha256' });
  assert.deepEqual(S.parseSignCliArgs(['a.exe', '--hash', 'sha1']), { file: 'a.exe', hash: 'sha1' });
  assert.deepEqual(S.parseSignCliArgs([]), { file: null, hash: 'sha256' });
});

test('signatureStatusScript: 经环境变量传路径，且不把 Valid 枚举当假值', () => {
  const script = S.signatureStatusScript();
  assert.match(script, /LW_SIGN_FILE/);
  assert.doesNotMatch(script, /\[Console\]::In/);
  assert.match(script, /if \(\$s\)/);
  assert.doesNotMatch(script, /-and \$s\.Status/);
});

test('parseSignatureStatus: 取最后一个非空行，容忍尾随换行', () => {
  assert.equal(S.parseSignatureStatus('Valid\r\n'), 'Valid');
  assert.equal(S.parseSignatureStatus('warning\r\nNotSigned\r\n'), 'NotSigned');
  assert.equal(S.parseSignatureStatus(''), 'Unknown');
  assert.equal(S.parseSignatureStatus(null), 'Unknown');
});

test('isUnsignedStatus: 区分未签名与签名无效', () => {
  assert.equal(S.isUnsignedStatus('NotSigned'), true);
  assert.equal(S.isUnsignedStatus(''), true);
  assert.equal(S.isUnsignedStatus('HashMismatch'), false);
  assert.equal(S.isUnsignedStatus('Valid'), false);
});

test('summarizeSignatureGate: 全有效才放行', () => {
  const ok = S.summarizeSignatureGate([
    { name: 'setup.exe', status: 'Valid' },
    { name: 'app.exe', status: 'Valid' }
  ]);
  assert.equal(ok.ok, true);
  assert.equal(ok.unsigned.length, 0);

  const bad = S.summarizeSignatureGate([
    { name: 'setup.exe', status: 'Valid' },
    { name: 'app.exe', status: 'NotSigned' }
  ]);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.unsigned, ['app.exe']);

  const invalid = S.summarizeSignatureGate([
    { name: 'setup.exe', status: 'HashMismatch' }
  ]);
  assert.equal(invalid.ok, false);
  assert.deepEqual(invalid.invalid, ['setup.exe(HashMismatch)']);

  assert.equal(S.summarizeSignatureGate([]).ok, false);
});
