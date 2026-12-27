'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { plain, folder, atomic, system, check } = require('./local');

// Only the assistant's own QR grant is accepted. Neither secrets nor account IDs
// are passed as arguments, environment variables, script text or temporary files.
function dpapi(input, protect) {
  const ps = system(path.join('WindowsPowerShell', 'v1.0', 'powershell'));
  const script = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Security',
    '$buffer = [IO.MemoryStream]::new()',
    '[Console]::OpenStandardInput().CopyTo($buffer)',
    "$context = [Text.Encoding]::UTF8.GetBytes('ARK-Update-Assistant/session/v1')",
    '$raw = $buffer.ToArray()',
    'try { $result = [Security.Cryptography.ProtectedData]::' +
      (protect ? 'Protect' : 'Unprotect') +
      '($raw,$context,[Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Console]::OpenStandardOutput().Write($result,0,$result.Length) } finally {',
    '[Array]::Clear($raw,0,$raw.Length)',
    '[Array]::Clear($buffer.GetBuffer(),0,$buffer.Length)',
    'if ($result) { [Array]::Clear($result,0,$result.Length) }',
    '$buffer.Dispose() }',
  ].join(';');
  const proc = spawnSync(ps, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
    input,
    stdio: ['pipe', 'pipe', 'ignore'],
    timeout: 12000,
    maxBuffer: 65536,
    cwd: path.dirname(ps),
  });
  check(proc.status === 0 && proc.stdout?.length, 'Windows 用户加密服务不可用');
  return proc.stdout;
}

function normalizeLook(value){
  const {base,photo,surface,highlight}=value;
  check([0,1].includes(base) && [surface,highlight].every(c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c)),'Invalid colors');
  check(typeof photo==='string' && photo.length<=16*1024**2+32 &&
    (!photo || /^data:image[/](jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(photo)),'Invalid photo');
  const out={base,photo,surface,highlight};
  for(const [k,min,max] of [['spanX',40,100],['focusY',0,100],['shade',0,85]]){
    const n=Number(value[k]);
    check(Number.isInteger(n)&&n>=min&&n<=max,'Invalid position');
    out[k]=n;
  }
  return out;
}
function profile(base = process.env.LOCALAPPDATA, crypt = dpapi) {
  const dir = base && path.isAbsolute(base) ? path.join(base, 'ARK-Update-Assistant') : null;
  const session = dir && path.join(dir, 'session-v1.dpapi');
  const notice = dir && path.join(dir, 'notice-v1.dismissed');
  const network = dir && path.join(dir, 'network-v1.json');
  const language = dir && path.join(dir, 'language-v1.txt');
  const backupFolder = dir && path.join(dir, 'backup-folder-v1.txt');
  const theme = dir && path.join(dir,'theme-v1.txt');
  const appearance = dir && path.join(dir,'appearance-v1.json');
  const downloads = dir && path.join(dir,'download-count-v1.json');
  const space = dir && path.join(dir, 'last-update-space-v1.json');
  function store(file, buf) {
    check(dir, '无法定位本地用户目录');
    folder(dir);
    if (fs.existsSync(file)) plain(file);
    atomic(file, buf);
  }
  function remove(file) {
    check(dir, '无法定位本地用户目录');
    if (fs.existsSync(file)) {
      plain(file);
      fs.unlinkSync(file);
    }
  }
  return {
    resumeDir:dir,
    appearance() {
      let map=0, custom=null;
      try{
        if(theme && fs.existsSync(theme) && plain(theme).size===1)
          map=Number(fs.readFileSync(theme,'utf8'));
        if(appearance && fs.existsSync(appearance) && plain(appearance).size<17*1024**2)
          custom=normalizeLook(JSON.parse(fs.readFileSync(appearance,'utf8')));
      }catch{}
      return {map:map===1 || (map===2 && custom)?map:0,custom};
    },
    saveAppearance(value) { store(appearance,JSON.stringify(normalizeLook(value))); },
    saveTheme(value) { check(/^[012]$/.test(value),'Invalid theme');store(theme,value); },
    downloadData() {
      if (!downloads || !fs.existsSync(downloads)) return null;
      check(plain(downloads).size <= 512,'Invalid download snapshot');
      return JSON.parse(fs.readFileSync(downloads,'utf8'));
    },
    saveDownloads(data) { store(downloads,JSON.stringify(data)); },
    updateSpace(build) {
      try {
        if (!space || plain(space).size > 1024) return null;
        const row = JSON.parse(fs.readFileSync(space, 'utf8'));
        if (row.build === build && [row.before, row.after, row.at].every(n => Number.isSafeInteger(n) && n >= 0))
          return {before: row.before, after: row.after, at: row.at};
      } catch {}
      return null;
    },
    saveUpdateSpace(build, { before, after, at }) {
      store(space, JSON.stringify({ build, before, after, at }));
    },
    backupFolder() {
      try {
        if (backupFolder && fs.existsSync(backupFolder) && plain(backupFolder).size < 65536)
          return fs.readFileSync(backupFolder, 'utf8');
      } catch {}
      return '';
    },
    saveBackupFolder(folder) { store(backupFolder, folder); },
    language() {
      try {
        if (language && fs.existsSync(language) && plain(language).size === 2) {
          const mode = fs.readFileSync(language, 'utf8');
          if (mode === 'zh' || mode === 'en') return mode;
        }
      } catch {
        // A corrupt or inaccessible preference must not prevent startup.
      }
      return 'system';
    },
    saveLanguage(mode) {
      check(['system', 'zh', 'en'].includes(mode), 'Invalid language');
      if (mode === 'system') remove(language);
      else store(language, mode);
    },
    network() {
      if (!network || !fs.existsSync(network)) return { mode: 'system', address: '' };
      check(plain(network).size < 1024, '网络设置文件异常。');
      return require('./network').normalize(JSON.parse(fs.readFileSync(network, 'utf8')));
    },
    saveNetwork(config) {
      store(network, JSON.stringify(require('./network').normalize(config)));
    },
    saved: () => !!session && fs.existsSync(session),
    dismissed: () => {
      try {
        return (
          !!notice &&
          fs.existsSync(notice) &&
          plain(notice).size === 1 &&
          fs.readFileSync(notice, 'utf8') === '1'
        );
      } catch {
        return false;
      }
    },
    dismiss: (value) => (value ? store(notice, '1') : remove(notice)),
    forget: () => remove(session),
    save(value) {
      const data = Buffer.from(value, 'utf8');
      try {
        store(session, crypt(data, true));
      } finally {
        data.fill(0);
      }
    },
    load() {
      check(session && plain(session).size <= 65536, '授权文件异常');
      const data = crypt(fs.readFileSync(session), false);
      try {
        return data.toString('utf8');
      } finally {
        data.fill(0);
      }
    },
  };
}
module.exports = { profile };
