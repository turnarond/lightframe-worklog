'use strict';
// Windows 代码签名：纯函数层（可单测）。
// 三种模式：
//   none     —— 无凭据，安静跳过（保留本地未签名构建能力）
//   local    —— 本地证书，调用 signtool.exe
//   signpath —— SignPath 云端签名服务（提交 → 轮询 → 下载替换）

const SIGNPATH_API_BASE = 'https://api.signpath.io';
const SIGNPATH_ENV_KEYS = [
  'SIGNPATH_API_TOKEN',
  'SIGNPATH_ORGANIZATION_ID',
  'SIGNPATH_PROJECT_SLUG',
  'SIGNPATH_SIGNING_POLICY_SLUG',
  'SIGNPATH_ARTIFACT_CONFIGURATION_SLUG'
];
const SIGN_MODES = ['none', 'local', 'signpath'];

// SignPath 凭据状态：absent（一个都没配）/ partial（配了一半）/ complete。
// 半配置必须显式报错：否则会静默退回未签名构建，产物看似正常却没有签名。
function signPathConfigState(env) {
  const e = env || {};
  const missing = SIGNPATH_ENV_KEYS.filter((k) => !e[k]);
  if (missing.length === SIGNPATH_ENV_KEYS.length) return { state: 'absent', missing };
  return missing.length ? { state: 'partial', missing } : { state: 'complete', missing: [] };
}

// 需要签名的产物：应用 exe、NSIS 安装包、NSIS 卸载器。
function isSignableArtifact(file) {
  if (!file || typeof file !== 'string') return false;
  const lower = file.toLowerCase();
  if (lower.endsWith('.exe') === false) return false;
  if (lower.includes('uninstaller')) return true;
  if (lower.includes(' setup ')) return true;
  if (lower.endsWith('.exe')) return true;
  return false;
}

// 模式判定：SignPath 优先（凭据齐全时），其次本地证书，最后 none。
// 半配置的 SignPath 变量或非法显式 mode 一律抛错，不静默降级。
function resolveMode(env, options) {
  const e = env || {};
  const opts = options || {};
  const sp = signPathConfigState(e);
  if (sp.state === 'partial') {
    throw new Error('SignPath 配置不完整，缺少: ' + sp.missing.join(', ') +
      '；请补齐全部 SIGNPATH_* 变量，或全部清空后改用本地证书/未签名构建');
  }
  if (opts.mode) {
    if (!SIGN_MODES.includes(opts.mode)) {
      throw new Error('未知签名模式: ' + opts.mode + '（可选 none / local / signpath）');
    }
    if (opts.mode === 'signpath' && sp.state !== 'complete') {
      throw new Error('SignPath 配置不完整，缺少: ' + sp.missing.join(', '));
    }
    return opts.mode;
  }
  if (sp.state === 'complete') return 'signpath';
  if (opts.certificateFile || (e.CSC_LINK || e.WIN_CSC_LINK)) return 'local';
  if (e.SIGN_CERT_THUMBPRINT) return 'local';
  return 'none';
}

// 从环境变量构造证书存储条目（thumbprint 方式）。
// 用于没有 PFX 文件、只有 Windows 证书存储里已安装证书的场景。
// 返回形态与 readCertificate 一致（kind: 'store'）。
function certificateFromEnv(env) {
  const e = env || {};
  const thumbprint = String(e.SIGN_CERT_THUMBPRINT || '').replace(/\s+/g, '');
  if (!thumbprint) return null;
  const store = e.SIGN_CERT_STORE || 'My';
  return {
    kind: 'store',
    thumbprint: thumbprint,
    subject: e.SIGN_CERT_SUBJECT || null,
    store: store,
    isLocalMachineStore: String(e.SIGN_CERT_MACHINE || '').toLowerCase() === '1' ||
      String(e.SIGN_CERT_MACHINE || '').toLowerCase() === 'true'
  };
}

// 本地证书模式：构造 signtool 参数。
// isNest 为第二遍签名（sha1 → sha256 双签）时，用 RFC3161 时间戳。
// 新版 Windows Kits 的 signtool 在 RFC3161（/tr）模式下必须配 /td 指定时间戳摘要算法，
// 否则报 "No file timestamp algorithm specified"；与 electron-builder 自身行为一致。
function buildLocalSignArgs({ file, hash, certificateFile, certificatePassword, timestampUrl, isNest }) {
  const args = ['sign'];
  const ts = timestampUrl || 'http://timestamp.digicert.com';
  const rfc3161 = !!isNest || hash === 'sha256';
  args.push(rfc3161 ? '/tr' : '/t', ts);
  args.push('/fd', hash || 'sha256');
  if (rfc3161) args.push('/td', 'sha256');
  if (certificateFile) args.push('/f', certificateFile);
  if (certificatePassword) args.push('/p', certificatePassword);
  // 第二遍是追加签名（sha1 主签名 + sha256 副签名），必须 /as，否则新签名会取代旧签名
  if (isNest) args.push('/as');
  args.push(file);
  return args;
}

// 本地证书模式：从 electron-builder 传入的 cscInfo 提取证书信息。
// cscInfo 可能是 { file, password }（PFX 文件）或证书存储条目（thumbprint/subject/store）。
function readCertificate(cscInfo) {
  if (!cscInfo) return null;
  if (cscInfo.file) {
    return { kind: 'file', file: cscInfo.file, password: cscInfo.password || null };
  }
  if (cscInfo.thumbprint) {
    return {
      kind: 'store',
      thumbprint: cscInfo.thumbprint,
      subject: cscInfo.subject || null,
      store: cscInfo.store || null,
      isLocalMachineStore: !!cscInfo.isLocalMachineStore
    };
  }
  return null;
}

// 证书存储模式的 signtool 参数（需要 /sha1 与 /sm /n）。
function buildStoreSignArgs({ file, hash, thumbprint, timestampUrl, isNest, isLocalMachineStore, store }) {
  const args = ['sign'];
  const ts = timestampUrl || 'http://timestamp.digicert.com';
  const rfc3161 = !!isNest || hash === 'sha256';
  args.push(rfc3161 ? '/tr' : '/t', ts);
  args.push('/fd', hash || 'sha256');
  if (isLocalMachineStore) args.push('/sm');
  if (store) args.push('/s', store);
  args.push('/sha1', thumbprint);
  if (isNest) args.push('/as');
  args.push(file);
  return args;
}

// SignPath 模式：提交签名请求的 URL 与请求体。
function buildSignPathSubmitRequest({ file, env, apiBase }) {
  const e = env || {};
  const base = apiBase || e.SIGNPATH_API_BASE || SIGNPATH_API_BASE;
  const organizationId = e.SIGNPATH_ORGANIZATION_ID;
  const url = base + '/api/v1/organization/' + encodeURIComponent(organizationId) +
    '/project/' + encodeURIComponent(e.SIGNPATH_PROJECT_SLUG) +
    '/signing-policy/' + encodeURIComponent(e.SIGNPATH_SIGNING_POLICY_SLUG) +
    '/artifact-configuration/' + encodeURIComponent(e.SIGNPATH_ARTIFACT_CONFIGURATION_SLUG) +
    '/artifact-configuration-signing-request';
  return {
    url: url,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + (e.SIGNPATH_API_TOKEN || '')
    },
    body: {
      artifact: {
        fileName: file,
        downloadUrl: file
      }
    }
  };
}

// SignPath 模式：从提交响应中解析 artifact 与签名请求 id。
function parseSignPathSubmitResponse(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const id = payload.id || payload.signingRequestId || null;
  if (!id) return null;
  return { id: String(id) };
}

// SignPath 模式：轮询签名请求状态。
// SignPath 返回的 artifact 里有 status 与 signedDownloadUrl。
function parseSignPathStatusResponse(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const artifacts = payload.artifacts || payload.artifact || [];
  const list = Array.isArray(artifacts) ? artifacts : [artifacts];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const status = String(item.status || '').toUpperCase();
    if (status === 'SIGNED' || status === 'COMPLETED') {
      const url = item.signedDownloadUrl || item.downloadUrl || null;
      if (url) return { state: 'signed', url: String(url) };
      return { state: 'signed', url: null };
    }
    if (status === 'FAILED' || status === 'REJECTED' || status === 'CANCELED') {
      return { state: 'failed', reason: item.statusDescription || item.reason || status };
    }
  }
  return { state: 'pending', url: null };
}

// 发布闸门：判断产物是否已签名。
// signed 形如 'Valid' / 'NotSigned' / 'HashMismatch' / 'UnknownError'。
function isSignatureAcceptable(signatureStatus) {
  return String(signatureStatus || '').trim().toLowerCase() === 'valid';
}

// 发布闸门：是否为「未签名」（区别于「签名存在但无效」）。
function isUnsignedStatus(signatureStatus) {
  const s = String(signatureStatus || '').trim().toLowerCase();
  return s === '' || s === 'notsigned' || s === 'unsigned';
}

// 发布闸门：汇总多个产物的签名状态，给出可读结论。
function summarizeSignatureGate(results) {
  const list = Array.isArray(results) ? results : [];
  if (!list.length) return { ok: false, message: '未找到可校验的签名产物', unsigned: [], invalid: [] };
  const unsigned = [];
  const invalid = [];
  for (const item of list) {
    const name = item && item.name ? item.name : '(unknown)';
    if (!item || isUnsignedStatus(item.status)) {
      unsigned.push(name);
    } else if (!isSignatureAcceptable(item.status)) {
      invalid.push(name + '(' + item.status + ')');
    }
  }
  if (unsigned.length || invalid.length) {
    const parts = [];
    if (unsigned.length) parts.push('未签名: ' + unsigned.join(', '));
    if (invalid.length) parts.push('签名无效: ' + invalid.join(', '));
    return { ok: false, message: parts.join('；'), unsigned: unsigned, invalid: invalid };
  }
  return { ok: true, message: '全部产物签名有效', unsigned: [], invalid: [] };
}

// 是否需要执行这一遍签名。SignPath 云端签名每个产物只做一次；
// electron-builder 默认会对同一产物按 sha1 / sha256 调用两遍（isNest 为第二遍），
// 第二遍重复提交没有意义，还可能被服务端拒绝或产生嵌套签名。
function shouldSignPass(mode, isNest) {
  return !(mode === 'signpath' && isNest);
}

// 手工补签入口的参数解析：--hash <值> 与文件位置无关。
function parseSignCliArgs(argv) {
  const args = Array.isArray(argv) ? argv : [];
  let file = null;
  let hash = 'sha256';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--hash') {
      hash = args[i + 1] || hash;
      i++;
    } else if (!file && !String(args[i]).startsWith('--')) {
      file = args[i];
    }
  }
  return { file: file, hash: hash };
}

// verifyFileSignature 使用的 PowerShell 脚本。
// 路径经环境变量传入：stdin 在中文路径下存在编码错位。
// 只判断 $s 是否存在：SignatureStatus.Valid 的枚举值为 0，PowerShell 视为假值。
function signatureStatusScript() {
  return [
    '$p = $env:LW_SIGN_FILE',
    '$s = Get-AuthenticodeSignature -LiteralPath $p',
    'if ($s) { $s.Status.ToString() } else { "Unknown" }'
  ].join('; ');
}

// 解析 PowerShell 输出：取最后一个非空行。带尾随换行时不能直接 pop()。
function parseSignatureStatus(stdout) {
  const lines = String(stdout || '').trim().split(/\r?\n/).filter((line) => line.trim());
  return (lines.length ? lines[lines.length - 1].trim() : '') || 'Unknown';
}

module.exports = {
  SIGNPATH_API_BASE,
  isSignableArtifact,
  resolveMode,
  buildLocalSignArgs,
  buildStoreSignArgs,
  readCertificate,
  certificateFromEnv,
  buildSignPathSubmitRequest,
  parseSignPathSubmitResponse,
  parseSignPathStatusResponse,
  isSignatureAcceptable,
  isUnsignedStatus,
  summarizeSignatureGate,
  shouldSignPass,
  parseSignCliArgs,
  signatureStatusScript,
  parseSignatureStatus
};