'use strict';
const $ = (key) => document.getElementById(key);
const demo = location.hash === '#demo';
const phases = {
  download: ['增量下载', 'Download'], old: ['原文件检查', 'Originals'], patch: ['原地写入', 'Write'],
  verify: ['文件校验', 'Verify'], finished: ['更新完成', 'Complete'], commit: ['提交记录', 'Commit'],
  review: ['等待确认更新', 'Awaiting confirmation'], auth: ['等待授权', 'Authorizing'],
  locking: ['准备写入', 'Preparing to write'],
  metadata: ['核对清单', 'Checking manifests'], error: ['任务已停止', 'Stopped'],
  paused: ['下载已暂停', 'Paused'], offline: ['连接已断开', 'Disconnected'],
  idle: ['等待更新任务', 'Waiting for update'],
};
const size = (n) => n >= 2 ** 30 ? (n / 2 ** 30).toFixed(2) + ' GiB' :
  n >= 2 ** 20 ? (n / 2 ** 20).toFixed(2) + ' MiB' : Math.round(n / 1024) + ' KiB';
let en = false, follow = true, last = 0, signature = '';
const tr = (zh, english) => en ? english : zh;
const name = (phase) => (phases[phase] || phases.idle)[+en];
const stream = $('stream');
function setFollow(value) {
  follow = value;
  $('follow').textContent = follow ? tr('暂停滚动','Pause scroll') : tr('跟随最新','Follow latest');
  if (follow) stream.scrollTop = stream.scrollHeight;
}
$('follow').onclick = () => setFollow(!follow);
stream.addEventListener('wheel', (e) => { if (e.deltaY < 0) setFollow(false); });
function paint(s) {
  last = Date.now();
  en = s.language === 'en';
  document.documentElement.lang = en ? 'en' : 'zh-CN';
  document.title = tr('实时终端','Live terminal') + ' · ARK';
  $('kind').textContent = demo ? tr('演示','DEMO') : tr('本机','LOCAL');
  $('caption').textContent = tr('时间  /  阶段  /  文件名  /  阶段累计','Time  /  Stage  /  File  /  Stage total');
  $('hint').textContent = tr('只读视图，关闭此页不会取消任务。请保持主程序运行。','Read-only view. Closing this tab does not cancel the task. Keep the app running.');
  const p = s.phase, key = p === 'finished' ? 'verify' : p;
  const total = s.totals?.[key], done = s.done?.[key] || 0;
  const pct = total ? Math.min(100, done * 100 / total) : 0;
  $('phase').textContent = name(s.paused ? 'paused' : p);
  $('bar').value = pct;
  $('percent').textContent = total ? pct.toFixed(1) + '%' : '—';
  $('amount').textContent = total ? size(done) + ' / ' + size(total) : '—';
  $('rate').textContent = total && s.speed && !s.paused && p !== 'finished' ? size(s.speed) + '/s' : '';
  const rows = s.trace || [], item = rows.at(-1);
  $('file').textContent = item && item.phase === p ? item.file : $('phase').textContent;
  const next = [s.language, rows.length, item?.at, item?.file, item?.done].join('|');
  if (signature !== next) {
    signature = next;
    const previous = stream.scrollTop;
    const list = rows.map((entry) => {
      const row = document.createElement('div');
      row.className = 'entry';
      for (const [tag, value] of [['time', new Date(entry.at).toTimeString().slice(0,8)],
        ['b', name(entry.phase)], ['span', entry.file], ['em', size(entry.done)]]) {
        const node = document.createElement(tag);
        node.textContent = value;
        row.append(node);
      }
      return row;
    });
    stream.replaceChildren(...list);
    stream.scrollTop = previous;
  }
  setFollow(follow);
}
function disconnected() {
  $('phase').textContent = name('offline');
  $('file').textContent = tr('请从主界面重新打开终端。','Reopen this view from the dashboard.');
  $('rate').textContent = '';
}
if (demo) {
  const channel = new BroadcastChannel('ark-demo-progress');
  channel.onmessage = ({data}) => paint(data);
  channel.postMessage('ready');
  setInterval(() => { if (last && Date.now() - last > 6000) disconnected(); }, 2000);
} else {
  const headers = { 'X-ARK-Page': sessionStorage.getItem('page') };
  async function refresh() {
    try {
      const response = await fetch('/progress', { headers, cache: 'no-store' });
      if (!response.ok) throw Error();
      const state = await response.json();
      paint(state);
      setTimeout(refresh, document.hidden ? 1800 : 400);
    } catch { disconnected(); }
  }
  refresh();
}
