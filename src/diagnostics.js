'use strict';
const version = require('../package.json').version;
const stages = {
  scan: '检测安装',
  ready: '更新前检查',
  auth: '登录授权',
  review: '更新前检查',
  metadata: '核对清单',
  download: '下载数据',
  old: '检查原始文件',
  patch: '原地写入',
  verify: '校验新版本',
  commit: '提交安装记录',
  blocked: '检查更新条件',
  missing: '查找游戏',
};
const systemCodes = [
  'INSTALL_REDIRECT',
  'ENOSPC',
  'EACCES',
  'EPERM',
  'EBUSY',
  'EIO',
  'ENOENT',
  'ETIMEDOUT',
  'ENOTFOUND',
  'ECONNRESET',
  'ECONNREFUSED',
  'EAI_AGAIN',
  'ENETUNREACH',
];
function codeOf(e) {
  const text = String(e?.message || '');
  const http =
    e?.statusCode ??
    e?.response?.status ??
    text.match(/\bHTTP(?:\/[\d.]+)?(?:\s+(?:error|status))?[\s:]+([3-5]\d\d)\b/i)?.[1];
  if (/Proxy CONNECT|establish tunnel|proxy authentication/i.test(text)) return 'PROXY';
  if (/^[3-5]\d\d$/.test(String(http))) return 'HTTP ' + http;
  if (Number.isInteger(e?.eresult) && e.eresult > 0 && e.eresult <= 999)
    return 'Steam EResult ' + e.eresult;
  if (systemCodes.includes(e?.code)) return e.code;
  if (/timeout|timed out/i.test(text)) return 'TIMEOUT';
  if (text.startsWith('已取消')) return 'CANCELLED';
  return 'UNKNOWN';
}
// No raw exception text, URL, credentials, file names or log data in issue links.
function diagnostic(phase, e) {
  return { stage: Object.hasOwn(stages, phase) ? stages[phase] : '其他', code: codeOf(e) };
}
module.exports = { version, codeOf, diagnostic };
