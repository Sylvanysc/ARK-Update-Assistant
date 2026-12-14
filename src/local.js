'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const { APP, products } = require('./catalog');
const names = Object.fromEntries(products.filter((p) => p.id).map((p) => [p.id, p.zh]));
const check = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const system = (name) => path.join(process.env.SystemRoot, 'System32', name + '.exe');
function reg(sub, key) {
  try {
    const out = execFileSync(system('reg'), ['query', 'HKCU\\Software\\Valve\\Steam' + sub, '/v', key], {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.match(/REG_(?:DWORD|SZ)\s+([^\r\n]+)/)?.[1].trim();
  } catch {
    return undefined;
  }
}
function running() {
  const rows = execFileSync(system('tasklist'), ['/NH', '/FO', 'CSV'], {
    windowsHide: true,
    timeout: 10000,
    encoding: 'utf8',
  });
  check(rows.includes('","'), '无法读取进程列表');
  return { steam: /^"steam\.exe"/im.test(rows), game: /^"ArkAscended[^"]*\.exe"/im.test(rows) };
}
function client() {
  const r = running();
  return { ...r, active: r.steam && Number(reg('\\ActiveProcess', 'ActiveUser')) > 0 };
}
function openSteam() {
  spawn(system('rundll32'), ['url.dll,FileProtocolHandler', 'steam://open/downloads'], {
    windowsHide: true,
    stdio: 'ignore',
  }).unref();
}
function parse(text) {
  const get = (key, raw = text) => raw.match(new RegExp('"' + key + '"\\s+"([^"]*)"', 'i'))?.[1];
  check(get('appid') === String(APP), '清单不属于 ARK');
  const dir = get('installdir'),
    build = get('buildid'),
    rawTarget = get('TargetBuildID');
  check(
    dir && /^[a-z0-9 _.-]+$/i.test(dir) && !dir.includes('..') && !/[. ]$/.test(dir),
    '安装文件夹名无效',
  );
  const target = rawTarget && rawTarget !== '0' ? rawTarget : build;
  check(/^\d+$/.test(build) && /^\d+$/.test(target), '版本号缺失');
  const section = text.match(/"InstalledDepots"\s*\{((?:[^{}]|\{[^{}]*\})*)\}/i)?.[1] || '';
  const depots = Array.from(section.matchAll(/"(\d+)"\s*\{([^{}]*)\}/g), ([, id, block]) => {
    const old = get('manifest', block),
      size = Number(get('size', block)),
      owner = Number(get('dlcappid', block) || APP);
    check(
      /^\d+$/.test(old) &&
        Number.isSafeInteger(size) &&
        size >= 0 &&
        Number.isSafeInteger(owner) &&
        owner > 0,
      '内容库清单不完整',
    );
    return { id: Number(id), old, size, owner, name: names[id] || '内容库 ' + id };
  });
  check(
    depots.some((d) => d.id === 2399831) && new Set(depots.map((d) => d.id)).size === depots.length,
    '未识别本体或有重复内容库',
  );
  const branch = get('BetaKey') || 'public',
    flags = Number(get('StateFlags'));
  return {
    dir,
    build,
    target,
    depots,
    branch,
    flags,
    size: Number(get('SizeOnDisk')),
    stage: Number(get('BytesToStage') || 0),
    network: Number(get('BytesToDownload') || 0),
    pending: build !== target || !!(flags & 2),
  };
}
function locate() {
  const steam = path.resolve(
    reg('', 'SteamPath') ||
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'),
  );
  const libraries = path.join(steam, 'steamapps', 'libraryfolders.vdf');
  const extra = fs.existsSync(libraries)
    ? [...fs.readFileSync(libraries, 'utf8').matchAll(/"path"\s+"([^"]+)"/gi)].map((m) =>
        m[1].replaceAll('\\\\', '\\'),
      )
    : [];
  for (const lib of new Set([steam, ...extra])) {
    const apps = path.resolve(lib, 'steamapps'),
      file = path.join(apps, 'appmanifest_' + APP + '.acf');
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8'),
      meta = parse(text);
    const root = path.join(apps, 'common', meta.dir);
    if (!fs.existsSync(path.join(root, 'ShooterGame', 'Binaries', 'Win64', 'ArkAscended.exe'))) continue;
    const stat = fs.statfsSync(root);
    const work = path.join(apps, '.ark-update-assistant', APP + '', meta.build + '-' + meta.target);
    return {
      ...meta,
      steam,
      apps,
      file,
      text,
      root,
      work,
      capacity: stat.blocks * stat.bsize,
      free: stat.bavail * stat.bsize,
      volume: path.parse(root).root,
    };
  }
  return null;
}
function confined(root, rel) {
  check(!path.isAbsolute(rel) && !/[<>:"|?*\x00-\x1f]/.test(rel), '检测到异常路径');
  const parts = rel.split(/[\\/]/);
  check(
    parts.every(
      (p) =>
        p &&
        !/[. ]$/.test(p) &&
        !/^(?:saved|modsuserdata|mods|con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p),
    ),
    '检测到受保护的文件路径',
  );
  const file = path.join(root, ...parts);
  check(path.relative(root, file).split(path.sep)[0] !== '..', '文件超出安装目录');
  return file;
}
function installPath(p, isDir = false) {
  return plain(p, isDir, true);
}
function plain(p, isDir = false, gamePath = false) {
  const a = fs.lstatSync(p);
  const redirected = a.isSymbolicLink() ||
    fs.realpathSync.native(p).toLowerCase() !== path.resolve(p).toLowerCase();
  if (gamePath && redirected) {
    throw Object.assign(Error('检测到 ARK 安装路径存在链接或重定向，助手已停止更新。请在 Steam「设置 → 存储空间」中选中 ARK，点击「移动」，移到未重定向的游戏库后重新检测。'), { code: 'INSTALL_REDIRECT' });
  }
  check(
    !redirected && (isDir ? a.isDirectory() : a.isFile() && a.nlink === 1),
    '遇到链接、重定向或非普通文件，已停止',
  );
  return a;
}
function folder(p) {
  if (!fs.existsSync(p)) {
    folder(path.dirname(p));
    fs.mkdirSync(p);
  }
  plain(p, true);
}
function sha(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex');
}
function atomic(file, buf) {
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  fs.writeFileSync(temp, buf, { flag: 'wx', flush: true });
  try {
    fs.renameSync(temp, file);
  } catch (e) {
    fs.unlinkSync(temp);
    throw e;
  }
}
module.exports = {
  APP,
  parse,
  locate,
  confined,
  installPath,
  plain,
  folder,
  atomic,
  check,
  sha,
  client,
  running,
  openSteam,
  system,
};
