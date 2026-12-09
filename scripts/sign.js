'use strict';
// electron-builder 自定义签名入口。
//
// 用法（package.json）：
//   "build": { "win": { "signtoolOptions": { "sign": "./scripts/sign.js" } } }
//
// electron-builder 会对每个待签名产物、每种哈希各调用一次本函数：
//   configuration = { path, hash, isNest, cscInfo, name, site, computeSignToolArgs }
//
// 约定：
//   - 未配置任何凭据时安静跳过（mode=none），保留本地未签名构建能力；
//   - 签名失败一律抛错，由 electron-builder 中止构建，防止产出半签名产物；
//   - SignPath 模式下下载签名文件后由本模块直接覆盖原产物：
//     app-builder-lib 26.18 不会回读自定义钩子写入的 resultOutputPath。

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const lib = require('./sign-lib.js');

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const SIGNPATH_POLL_INTERVAL_MS = 5000;
const SIGNPATH_MAX_ATTEMPTS = 60;

// 环境变量里的毫秒值可能是空串/非法值；AbortSignal.timeout(NaN) 会直接抛 RangeError。
function resolveTimeoutMs(env, key, fallback) {
  const raw = Number((env || {})[key]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

function log(message) {
  // electron-builder 会把 stdout 收进构建日志
  console.log('[sign] ' + message);
}

function runCommand(command, args, options) {
  const opts = options || {};
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, {
      windowsHide: true,
      timeout: opts.timeout || DEFAULT_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
      env: Object.assign({}, process.env, opts.env || {})
    }, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr || stdout || error.message || '').trim();
        reject(new Error(command + ' 失败: ' + detail));
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
    if (opts.input !== undefined && child.stdin) {
      child.stdin.end(String(opts.input));
    }
  });
}

// 查找可用的 signtool.exe：
//   1) SIGNTOOL_PATH 环境变量显式指定；
//   2) Windows SDK (Windows Kits/10/bin/<ver>/x64/signtool.exe)——优先，
//      electron-builder 缓存里的 winCodeSign 版本在部分环境会报内部错误；
//   3) electron-builder 缓存里的 winCodeSign 包（兜底）。
function findSignTool(env, roots) {
  const e = env || process.env;
  const r = roots || {};
  if (e.SIGNTOOL_PATH && fs.existsSync(e.SIGNTOOL_PATH)) return e.SIGNTOOL_PATH;

  const kitsRoot = r.kitsRoot || 'C:\\Program Files (x86)\\Windows Kits\\10\\bin';
  if (fs.existsSync(kitsRoot)) {
    const versions = fs.readdirSync(kitsRoot).sort().reverse();
    for (const v of versions) {
      const c = path.join(kitsRoot, v, 'x64', 'signtool.exe');
      if (fs.existsSync(c)) return c;
    }
  }

  const cacheRoot = r.cacheRoot ||
    path.join(e.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'electron-builder', 'Cache', 'winCodeSign');
  if (fs.existsSync(cacheRoot)) {
    for (const dir of fs.readdirSync(cacheRoot).sort().reverse()) {
      const c = path.join(cacheRoot, dir, 'windows-10', 'x64', 'signtool.exe');
      if (fs.existsSync(c)) return c;
    }
  }
  return null;
}

async function signLocally(configuration, env) {
  // 优先用 electron-builder 解析出的 cscInfo；缺失时回退到环境变量里的证书存储条目。
  const cert = lib.readCertificate(configuration.cscInfo) || lib.certificateFromEnv(env);
  const tool = findSignTool(env);
  if (!tool) {
    throw new Error('未找到 signtool.exe：请安装 Windows SDK，或用 SIGNTOOL_PATH 指定路径');
  }
  let args;
  if (cert && cert.kind === 'file') {
    args = lib.buildLocalSignArgs({
      file: configuration.path,
      hash: configuration.hash,
      certificateFile: cert.file,
      certificatePassword: cert.password,
      isNest: configuration.isNest
    });
  } else if (cert && cert.kind === 'store') {
    args = lib.buildStoreSignArgs({
      file: configuration.path,
      hash: configuration.hash,
      thumbprint: cert.thumbprint,
      isNest: configuration.isNest,
      isLocalMachineStore: cert.isLocalMachineStore,
      store: cert.store
    });
  } else {
    throw new Error('未找到可用证书：请设置 CSC_LINK 环境变量或 build.win.certificateFile');
  }
  log('signtool 签名 ' + path.basename(configuration.path) + ' (' + configuration.hash + ')');
  await runCommand(tool, args);
}

async function signPathFetch(url, env, init) {
  const opts = init || {};
  const headers = Object.assign({}, opts.headers || {});
  const token = env.SIGNPATH_API_TOKEN || '';
  if (token && !headers.Authorization) headers.Authorization = 'Bearer ' + token;
  const timeoutMs = resolveTimeoutMs(env, 'SIGNPATH_HTTP_TIMEOUT_MS', 60000);
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: headers,
    body: opts.body,
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error('SignPath HTTP ' + res.status + ': ' + text.slice(0, 500));
  }
  return text;
}

async function waitForSignPath(statusUrl, env, options) {
  const opts = options || {};
  const interval = resolveTimeoutMs(env, 'SIGNPATH_POLL_INTERVAL_MS', opts.interval || SIGNPATH_POLL_INTERVAL_MS);
  const maxAttempts = resolveTimeoutMs(env, 'SIGNPATH_MAX_ATTEMPTS', opts.maxAttempts || SIGNPATH_MAX_ATTEMPTS);
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const text = await signPathFetch(statusUrl, env);
    let payload = null;
    try { payload = JSON.parse(text); } catch (e) { /* 保留 null */ }
    const status = lib.parseSignPathStatusResponse(payload);
    if (!status) {
      throw new Error('SignPath 状态响应无法解析');
    }
    if (status.state === 'signed') return status;
    if (status.state === 'failed') {
      throw new Error('SignPath 签名失败: ' + (status.reason || '未知原因'));
    }
    if (attempt === maxAttempts) {
      throw new Error('SignPath 签名超时：' + maxAttempts + ' 次轮询仍未完成');
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  throw new Error('SignPath 签名未完成');
}

async function signWithSignPath(configuration, env, options) {
  const opts = options || {};
  const request = lib.buildSignPathSubmitRequest({ file: configuration.path, env: env });
  log('提交 SignPath 签名请求 ' + path.basename(configuration.path) + ' (' + configuration.hash + ')');
  const submitText = await signPathFetch(request.url, env, {
    method: 'POST',
    headers: request.headers,
    body: JSON.stringify(request.body)
  });
  let payload = null;
  try { payload = JSON.parse(submitText); } catch (e) { /* 保留 null */ }
  const parsed = lib.parseSignPathSubmitResponse(payload);
  if (!parsed) {
    throw new Error('SignPath 提交响应无法解析 id');
  }
  const statusUrl = request.url.replace(/\/artifact-configuration-signing-request$/, '/signing-request/' + parsed.id);
  const status = await waitForSignPath(statusUrl, env, opts);
  if (!status.url) {
    throw new Error('SignPath 未返回签名文件下载地址');
  }

  const res = await fetch(status.url, {
    signal: AbortSignal.timeout(resolveTimeoutMs(env, 'SIGNPATH_HTTP_TIMEOUT_MS', 60000))
  });
  if (!res.ok) {
    throw new Error('签名文件下载失败：HTTP ' + res.status);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  // 注意：app-builder-lib 26.18 不会把自定义钩子写在浅拷贝上的 resultOutputPath
  // 回读到 taskConfiguration，因此不能依赖 electron-builder 的 rename。
  // 先写同目录临时文件，再原子 rename 覆盖原路径，避免半写坏原件。
  const tmpFile = configuration.path + '.signed';
  fs.writeFileSync(tmpFile, buf);
  fs.renameSync(tmpFile, configuration.path);
  log('SignPath 签名完成 ' + path.basename(configuration.path));
}

async function sign(configuration, options) {
  const opts = options || {};
  const env = opts.env || process.env;
  if (!configuration || !configuration.path) {
    throw new Error('签名配置缺少 path');
  }
  if (!lib.isSignableArtifact(configuration.path)) {
    return;
  }
  const mode = lib.resolveMode(env, opts);
  if (mode === 'none') {
    log('未配置签名凭据，跳过签名（' + path.basename(configuration.path) + '）');
    return;
  }
  if (!lib.shouldSignPass(mode, configuration.isNest)) {
    log('SignPath 模式每个产物只签一次，跳过第二遍（' + path.basename(configuration.path) + '）');
    return;
  }
  if (mode === 'local') {
    await signLocally(configuration, env);
    return;
  }
  await signWithSignPath(configuration, env, opts);
}

// 读取单个文件的 Authenticode 签名状态。
// 返回形如 'Valid' / 'NotSigned' / 'HashMismatch'；非 Windows 或读取失败返回 'Unknown'。
async function verifyFileSignature(file) {
  if (process.platform !== 'win32') return 'Unknown';
  if (!file || !fs.existsSync(file)) return 'Unknown';
  // 路径经环境变量传入 PowerShell：stdin 在中文路径下存在编码错位，会误判为 Unknown。
  const script = [
    '$p = $env:LW_SIGN_FILE',
    '$s = Get-AuthenticodeSignature -LiteralPath $p',
    'if ($s) { $s.Status.ToString() } else { "Unknown" }'
  ].join('; ');
  try {
    const res = await runCommand('powershell', [
      '-NoProfile', '-NonInteractive', '-Command', script
    ], { timeout: 60000, env: { LW_SIGN_FILE: file } });
    const lines = String(res.stdout || '').trim().split(/\r?\n/).filter((line) => line.trim());
    return (lines.length ? lines[lines.length - 1].trim() : '') || 'Unknown';
  } catch (err) {
    return 'Unknown';
  }
}

// 批量校验产物签名，返回 summarizeSignatureGate 可用的结构。
async function verifyArtifacts(files) {
  const list = Array.isArray(files) ? files : [];
  const results = [];
  for (const file of list) {
    results.push({ name: path.basename(file), file: file, status: await verifyFileSignature(file) });
  }
  return { results: results, gate: lib.summarizeSignatureGate(results) };
}

module.exports = { sign: sign, findSignTool: findSignTool, verifyFileSignature: verifyFileSignature, verifyArtifacts: verifyArtifacts };

if (require.main === module) {
  // 手工补签：node scripts/sign.js <file> [--hash sha256]
  // 证书来源：CSC_LINK / WIN_CSC_LINK 环境变量（PFX 文件路径）。
  const { file, hash } = lib.parseSignCliArgs(process.argv.slice(2));
  if (!file) {
    console.error('用法: node scripts/sign.js <file> [--hash sha256]');
    process.exit(2);
  }
  const link = process.env.CSC_LINK || process.env.WIN_CSC_LINK || null;
  const cscInfo = link ? { file: link, password: process.env.CSC_KEY_PASSWORD || null } : null;
  sign({ path: file, hash: hash, isNest: false, cscInfo: cscInfo }).catch((err) => {
    console.error('[sign] ' + (err && err.message ? err.message : err));
    process.exit(1);
  });
}
