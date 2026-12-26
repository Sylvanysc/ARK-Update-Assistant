'use strict';
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const L = require('./local');

function fail(code) {
  throw Object.assign(new Error(code), { backupCode: code });
}

// The shell creates its own modal HWND. Elevating just the invisible form
// leaves that popup behind the browser on some Windows configurations.
const bringPickerForward = `
Add-Type -Namespace Ark -Name Picker -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr GetLastActivePopup(System.IntPtr owner);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool IsWindowVisible(System.IntPtr hwnd);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetForegroundWindow(System.IntPtr hwnd);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetWindowPos(System.IntPtr hwnd, System.IntPtr after,
    int x, int y, int width, int height, uint flags);
'@
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 100
$timer.Add_Tick({
  $popup = [Ark.Picker]::GetLastActivePopup($owner.Handle)
  if ($popup -eq $owner.Handle -or ![Ark.Picker]::IsWindowVisible($popup)) { return }
  # HWND_TOPMOST, SWP_NOSIZE | SWP_NOMOVE. Stop after the initial raise.
  if ([Ark.Picker]::SetWindowPos($popup,[IntPtr](-1),0,0,0,0,3)) {
    $timer.Stop()
    [void][Ark.Picker]::SetForegroundWindow($popup)
  }
})
$timer.Start()
`;

function pickerScript(language, game) {
  const title = game === 'restore' ? (language === 'zh' ? '请选择一份助手备份、Saved、SavedArksLocal 或地图文件夹' : 'Select a backup, Saved, SavedArksLocal or map folder') : game ? (language === 'zh' ? '请选择 steamapps 下 common 中的 ARK 游戏文件夹。' : 'Choose the ARK game folder inside steamapps / common.') : language === 'zh' ? '选择一个游戏安装目录以外的存档备份文件夹' : 'Choose a backup folder outside the game directory';
  return [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Windows.Forms',
    '[System.Windows.Forms.Application]::EnableVisualStyles()',
    '$owner=New-Object System.Windows.Forms.Form',
    "$owner.Text='" + title + "'",
    '$owner.ShowInTaskbar=$true',
    '$owner.StartPosition="Manual"',
    '$area=[Windows.Forms.Screen]::FromPoint([Windows.Forms.Cursor]::Position).WorkingArea',
    '$owner.SetBounds($area.X+($area.Width-320)/2,$area.Y+($area.Height-220)/2,320,220)',
    '$owner.TopMost=$true',
    '$owner.Opacity=0',
    '$timer=$null',
    'try {', bringPickerForward, '} catch { if ($timer) { $timer.Dispose() }; $timer=$null }',
    '$owner.Show()',
    '$owner.Activate()',
    '$dialog=New-Object System.Windows.Forms.FolderBrowserDialog',
    ...(game ? ['$dialog.ShowNewFolderButton=$false',
      'if ($env:ARK_GAME_INITIAL) { $dialog.SelectedPath=$env:ARK_GAME_INITIAL }'] : []),
    "$dialog.Description='" + title + "'",
    'try { if ($dialog.ShowDialog($owner) -eq [Windows.Forms.DialogResult]::OK) {',
    '[Console]::Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($dialog.SelectedPath)))',
    '} } finally { if ($timer) { $timer.Dispose() }; $dialog.Dispose(); $owner.Dispose() }',
  ].join('\n');
}

// Only a native folder picker can supply the destination. No commands or
// filesystem paths are accepted from the dashboard.
async function choose(language, game = false, initial = '') {
  const ps = L.system('WindowsPowerShell\\v1.0\\powershell');
  const script = pickerScript(language, game);
  const { stdout } = await promisify(execFile)(ps,
    ['-NoProfile', '-NoLogo', '-STA', '-NonInteractive', '-Command', script],
    { env:{...process.env,ARK_GAME_INITIAL:game ? initial : ''}, windowsHide: true, timeout: 300000, maxBuffer: 65536, cwd: path.dirname(ps) });
  return Buffer.from(stdout.trim(), 'base64').toString('utf8');
}

function destination(root, choice) {
  if (!/^[a-z]:[\\/]/i.test(choice) || choice.slice(2).includes(':')) fail('folder');
  const dest = path.resolve(choice);
  const inside = (base) => {
    const rel = path.relative(base, dest);
    return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
  };
  if (inside(root)) fail('folder');
  try { L.plain(dest, true); } catch { fail('folder'); }
  return dest;
}

async function inventory(root) {
  const files = [];
  async function walk(relative) {
    const dir = path.join(root, relative);
    L.plain(dir, true);
    for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
      if (!relative && /^(Cache|Crashes|Logs|Temp|DerivedDataCache)$/i.test(entry.name)) continue;
      const name = path.join(relative, entry.name);
      if (entry.isSymbolicLink()) fail('link');
      if (entry.isDirectory()) await walk(name);
      else {
        if (!entry.isFile()) fail('link');
        const stat = L.plain(path.join(root, name));
        files.push({ name, bytes: stat.size, modified: stat.mtimeMs });
      }
    }
  }
  if (!fs.existsSync(root)) fail('empty');
  await walk('');
  if (!files.some((f) => f.bytes && !/^Config[\\/]/i.test(f.name) &&
    /\.(ark|arkprofile|arktribe|sav|profilebak|tribebak|arkbak|arkprofilebak|arktribebak|bak)$/i.test(f.name)))
    fail('empty');
  return files.sort((a, b) => a.name.localeCompare(b.name));
}
async function digest(file) {
  const h = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) h.update(chunk);
  return h.digest('hex');
}

async function snapshot(g, folder, progress = () => {}) {
  const dest = destination(g.root, folder);
  if (L.running().game) fail('running');
  const src = path.join(g.root, 'ShooterGame', 'Saved');
  const files = await inventory(src);
  const total = files.reduce((sum, f) => sum + f.bytes, 0);
  const disk = await fsp.statfs(dest);
  if (disk.bavail * disk.bsize < total + 1024 * 1024) fail('space');
  const stamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d+Z$/, 'Z');
  const name = 'ARK-Saves-' + stamp + '-' + crypto.randomUUID().slice(0, 8);
  const output = path.join(dest, name);
  const staging = output + '.partial';
  await fsp.mkdir(staging);
  const checksums = [];
  let bytes = 0;
  try {
    for (const f of files) {
      const from = path.join(src, f.name);
      const to = path.join(staging, 'ShooterGame', 'Saved', f.name);
      progress({ count: checksums.length, files: files.length, bytes, total });
      L.plain(from);
      await fsp.mkdir(path.dirname(to), { recursive: true });
      await fsp.copyFile(from, to, fs.constants.COPYFILE_EXCL);
      const sha256 = await digest(from);
      if (L.plain(to).size !== f.bytes || await digest(to) !== sha256) fail('changed');
      checksums.push({ ...f, sha256 });
      bytes += f.bytes;
    }
    if (L.running().game || JSON.stringify(await inventory(src)) !== JSON.stringify(files)) fail('changed');
    await fsp.writeFile(path.join(staging, 'backup.json'),
      JSON.stringify({ build: g.build, created: new Date().toISOString(), files: checksums }, null, 2),
      { flag: 'wx', flush: true });
    await fsp.rename(staging, output);
  } catch (error) {
    // Only remove this run's newly created staging directory.
    await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  return { name, bytes, total, count: files.length, files: files.length };
}
module.exports = { digest, choose, snapshot, destination, pickerScript };
