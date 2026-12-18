'use strict';
// Interactive Windows smoke test. The instrumented dialog reads its own
// extended window style and cancels itself without selecting a folder.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { pickerScript } = require('../src/backup');
const { system } = require('../src/local');
const ps = system('WindowsPowerShell\\v1.0\\powershell');
for (const [language, game] of [['zh', true], ['en', false]]) {
  const script = pickerScript(language, game)
    .replace('public static extern System.IntPtr GetLastActivePopup', `public static extern int GetWindowLong(System.IntPtr hwnd, int index);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool PostMessage(System.IntPtr hwnd, uint msg, System.IntPtr wp, System.IntPtr lp);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr GetLastActivePopup`)
    .replace('if ($timer) { $timer.Dispose() }; $timer=$null', 'throw')
    .replace('[void][Ark.Picker]::SetForegroundWindow($popup)', `$&
    $topmost=([Ark.Picker]::GetWindowLong($popup,-20) -band 8)
    [Console]::Write("topmost=$topmost")
    [void][Ark.Picker]::PostMessage($popup,16,[IntPtr]::Zero,[IntPtr]::Zero)`);
  assert.equal(execFileSync(ps, ['-NoProfile','-NoLogo','-STA','-NonInteractive','-Command',script],
    {encoding:'utf8', windowsHide:true, timeout:15000,env:{...process.env,ARK_GAME_INITIAL:''}}), 'topmost=8');
  console.log(game ? 'Game picker OK' : 'Backup picker OK');
}
