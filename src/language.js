'use strict';
const { execFileSync } = require('node:child_process');
const { system } = require('./local');

function windowsLanguage() {
  // Regional formatting and the browser's preferred languages can differ from the display language.
  try {
    return execFileSync(system('WindowsPowerShell\\v1.0\\powershell'),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '(Get-UICulture).Name'], {
        encoding: 'utf8', windowsHide: true, timeout: 3500, stdio: ['ignore', 'pipe', 'ignore'],
      }).trim() || Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  }
}

function resolveLanguage(mode, locale) {
  if (mode === 'zh' || mode === 'en') return mode;
  return /^zh(?:[-_]|$)/i.test(locale) ? 'zh' : 'en';
}
module.exports = { windowsLanguage, resolveLanguage };
