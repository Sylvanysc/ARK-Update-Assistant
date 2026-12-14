'use strict';
require('./quiet');
const { createInterface } = require('node:readline');
const { Writable } = require('node:stream');
const { LoginSession, EAuthTokenPlatformType, EAuthSessionGuardType: Guard } = require('steam-session');
const { check } = require('./local');
const { translate } = require('../web/i18n');

// One interactive sign-in at the local terminal. Never accept credentials from
// browser requests, command-line arguments, environment variables or files.
function prompt(label, signal, input = process.stdin, output = process.stdout, language = 'zh') {
  check(input.isTTY && output.isTTY, '请双击助手程序，使用本机交互式控制台登录。');
  signal.throwIfAborted();
  const silent = new Writable({
    write(_chunk, _enc, next) {
      next();
    },
  });
  const rl = createInterface({ input, output: silent, terminal: true, historySize: 0 });
  output.write(language === 'en'
    ? '\nARK Update Assistant  ·  ' + translate(label, language) + ' (hidden input, Enter to confirm, Ctrl+C to cancel)\n> '
    : '\nARK 更新助手  ·  ' + label + '（输入隐藏，按回车确认，Ctrl+C 取消）\n> ');
  return new Promise((resolve, reject) => {
    const cancel = () => reject(Error('已取消授权'));
    const stop = () => rl.close();
    signal.addEventListener('abort', stop, { once: true });
    rl.once('close', () => {
      signal.removeEventListener('abort', stop);
      output.write('\n');
      cancel();
    });
    rl.once('SIGINT', stop);
    rl.once('line', (value) => {
      resolve(value);
      stop();
    });
  });
}

async function passwordLogin(ctx, report, options = {}) {
  const ask = options.ask || ((label, signal) => prompt(label, signal, process.stdin, process.stdout, ctx.language));
  const session =
    options.session ||
    new LoginSession(EAuthTokenPlatformType.SteamClient, {
      agent: ctx.network?.agent,
      machineFriendlyName: 'ARK Update Assistant',
    });
  session.loginTimeout = 180000;
  const stop = new AbortController();
  let timer;
  const cancelled = new Promise((_, reject) => {
    ctx.cancelLogin = () => reject(Error('已取消授权'));
    timer = setTimeout(() => reject(Error('timeout')), options.timeout || 180000);
  });
  const approved = new Promise((resolve, reject) => {
    session.once('authenticated', () => resolve(session.refreshToken));
    session.on('error', reject);
    session.once('timeout', () => reject(Error('timeout')));
  });
  const input = async (label) => {
    stop.signal.throwIfAborted();
    const value = await ask(label, stop.signal);
    stop.signal.throwIfAborted();
    return value;
  };
  async function login() {
    report('请切换到助手控制台，输入 Steam 账号名和密码。输入内容不会显示。');
    let accountName = (await input('Steam 账号名')).trim();
    check(accountName.length > 0, '账号名不能为空');
    let password = await input('Steam 密码');
    check(password.length > 0, '密码不能为空');
    report('正在向 Steam 请求登录，请留意验证提示。');
    let start;
    try { start = session.startWithCredentials({ accountName, password }); }
    finally { accountName = password = ''; }
    const result = await start;
    if (stop.signal.aborted) {
      session.cancelLoginAttempt();
      return;
    }
    if (result.actionRequired) {
      const has = (type) => result.validActions?.some((a) => a.type === type);
      const email = has(Guard.EmailCode);
      const confirm = has(Guard.DeviceConfirmation) || has(Guard.EmailConfirmation);
      if (email || has(Guard.DeviceCode)) {
        const where = email ? '邮箱验证码' : '手机令牌验证码';
        report('请在助手控制台输入 Steam ' + where + '。' + (confirm ? '也可按 Steam 提示确认。' : ''));
        let code = (await input('Steam ' + where + (confirm ? '，也可按 Steam 提示确认' : ''))).trim();
        check(code.length > 0, '验证码不能为空');
        let submission;
        try { submission = session.submitSteamGuardCode(code); } finally { code = ''; }
        await submission;
      } else if (confirm) {
        report(
          has(Guard.EmailConfirmation)
            ? '请查看 Steam 确认邮件。'
            : '请在 Steam 手机应用中核对并确认本次登录。',
        );
      } else throw Error('请在官方 Steam 客户端检查验证方式。');
    }
    return approved;
  }
  try {
    // An out-of-band confirmation can arrive while waiting for a code.
    return await Promise.race([cancelled, approved, login()]);
  } finally {
    clearTimeout(timer);
    stop.abort();
    session.cancelLoginAttempt();
    session.refreshToken = session.accessToken = null;
    ctx.cancelLogin = null;
  }
}
module.exports = { passwordLogin, prompt };
