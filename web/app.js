'use strict';
const $ = (id) => document.getElementById(id);
const token = location.hash.slice(1) || sessionStorage.getItem('page');
sessionStorage.setItem('page', token);
history.replaceState(null, '', '/');
const GiB = 2 ** 30;
const bytes = (n) =>
  n == null
    ? '—'
    : !n
      ? '0 MiB'
      : n >= GiB
        ? (n / GiB).toFixed(2) + ' GiB'
        : (n / 2 ** 20).toFixed(1) + ' MiB';
const text = (id, value) => {
  $(id).textContent = value;
};
const element = (name, value, cls) => {
  const el = document.createElement(name);
  el.textContent = value;
  if (cls) el.className = cls;
  return el;
};
let actual,
  sim,
  frame,
  dialog = '',
  seen = '',
  closed = false,
  polling = false;
const titles = {
  scan: '正在检测本机安装',
  missing: '尚未找到游戏',
  current: '本机暂无待更新项',
  ready: '有可用更新',
  blocked: '还需要一点准备',
  auth: '等待 Steam 授权',
  metadata: '核对内容清单',
  download: '正在下载增量数据',
  old: '检查原始文件',
  patch: '正在原地写入',
  verify: '正在验证新版本',
  finished: '更新已完成',
  error: '任务已停止',
};
async function request(action) {
  const res = await fetch(action ? '/action' : '/status', {
    method: action ? 'POST' : 'GET',
    headers: { 'X-ARK-Page': token },
    body: action || null,
    cache: 'no-store',
  });
  if (!res.ok) throw Error('request');
  return res.json();
}
function modal(type, title) {
  dialog = type;
  text('modalTitle', title);
  $('content').replaceChildren();
  if (!$('modal').open) $('modal').showModal();
}
function close() {
  if (dialog === 'qr') $('content').replaceChildren();
  if ($('modal').open) $('modal').close();
  dialog = '';
}
function note(t) {
  $('content').append(element('p', t));
}
function button(t, cb) {
  const b = element('button', t, 'cta');
  b.onclick = cb;
  $('content').append(b);
  return b;
}
function detail() {
  const s = sim || actual;
  modal('logs', '活动记录');
  if (!s?.log?.length) note('当前没有事件。');
  for (const item of s?.log || []) {
    const row = element('div', '', 'entry');
    row.append(element('time', item.at), document.createTextNode(item.text));
    $('content').append(row);
  }
}
function authorize() {
  modal('confirm', '确认更新本机 ARK');
  note('本次将处理已安装内容的变更文件。请先正常退出游戏和 Steam 客户端，并另外备份重要数据。');
  const saved = actual.saved;
  const remember = element('input', '');
  remember.type = 'checkbox';
  remember.id = 'remember';
  if (saved) note('将用上次保存的助手授权自动登录。若要更换账号，请先关闭此窗口并点击「忘记登录」。');
  else {
    const saveLabel = element('label', '', 'saveChoice');
    saveLabel.append(remember, document.createTextNode('记住登录 · 仅限个人电脑'));
    $('content').append(saveLabel);
    note(
      '勾选后，首次扫码成功将用 Windows 当前用户加密保存助手授权。下次确认更新时自动登录。不勾选则仅限本次使用。',
    );
  }
  note('助手不读取 Steam 客户端令牌。若手机提示异常登录或信息不符，请取消。');
  note('写入开始后不能暂停。意外中断可能需要修复游戏或重新下载。请接通电源并保持程序运行。');
  const label = element('label', ''),
    box = element('input', '');
  box.type = 'checkbox';
  label.append(box, document.createTextNode('我已了解风险，确认授权并执行更新'));
  $('content').append(label);
  const b = button(saved ? '自动登录并更新' : '继续到 Steam Guard', () => {
    close();
    send(saved || remember.checked ? 'start-remember' : 'start');
  });
  b.disabled = true;
  box.onchange = () => {
    b.disabled = !box.checked;
  };
}
function qr(s) {
  if (dialog === 'qr') return;
  modal('qr', 'Steam Guard 授权');
  if (s.qr) {
    const image = element('img', '');
    image.alt = 'Steam Guard 授权二维码';
    image.src = s.qr;
    $('content').append(image);
  }
  note('请用手机 Steam 核对登录请求。若提示异常，请取消。不要转发此二维码或验证码。');
  button('取消登录', () => {
    close();
    send('cancel');
  });
}
function bind(id, title, fn) {
  const b = $(id);
  b.hidden = !title;
  b.disabled = !fn;
  b.onclick = fn || null;
  if (title) b.textContent = title;
}
async function send(key) {
  if (sim || closed) return;
  try {
    actual = await request(key);
    if (key === 'quit') {
      closed = true;
      modal('quit', '助手已退出');
      note('本机服务已关闭，可以关闭这个标签页。');
      return;
    }
    paint(actual);
  } catch {
    await poll();
  }
}
function paint(s) {
  const g = s.install,
    t = s.totals,
    p = s.phase,
    d = s.done || {},
    items = g?.depots || [];
  $('banner').hidden = !sim;
  $('demo').disabled = s.busy && !sim;
  $('demo').textContent = sim ? '退出演示' : '体验演示';
  $('quit').disabled = !!sim || s.busy;
  text('title', s.paused ? '下载已暂停' : s.recovery && p === 'ready' ? '继续未完成的更新' : titles[p]);
  text('message', s.message);
  text('version', g ? '版本 ' + g.build + (g.build !== g.target ? ' → ' + g.target : '') : '版本未知');
  text(
    'steam',
    s.steam.active ? 'Steam 已登录' : s.steam.steam ? 'Steam 运行中 · 登录未确认' : 'Steam 已退出',
  );
  $('dot').className = s.steam.active ? 'ok' : '';
  text(
    'auth',
    s.authorized ? '助手已授权' : p === 'auth' ? '助手登录中' : s.saved ? '已保存登录' : '助手未授权',
  );
  $('forget').hidden = !s.saved;
  $('forget').disabled = !!s.busy;
  $('review').disabled = !!sim || s.busy;
  $('warning').hidden = !s.alert;
  text('warning', s.alert || '');
  text('disk', g ? '安装于 ' + g.volume.slice(0, 2).toUpperCase() : '未检测到安装盘');
  if (!s.qr) seen = '';
  if (dialog === 'qr' && (!s.qr || p !== 'auth')) close();
  if (sim) {
    bind(
      'main',
      p === 'finished'
        ? '再看一次'
        : p === 'download'
          ? s.paused
            ? '继续演示'
            : '暂停演示'
          : '演示进行中',
      p === 'finished'
        ? demo
        : p === 'download'
          ? () => {
              s.paused = !s.paused;
              paint(s);
            }
          : null,
    );
    bind('alt', '退出演示', leave);
  } else if (p === 'ready') {
    bind('main', s.recovery ? '恢复更新' : s.saved ? '开始更新' : '授权并更新', authorize);
    bind('alt', '重新检测', () => send('scan'));
  } else if (p === 'auth') {
    bind('main', s.qr ? '显示二维码' : '正在连接…', s.qr ? () => qr(s) : null);
    if (s.qr && seen !== s.qr) {
      seen = s.qr;
      qr(s);
    }
    bind('alt', '取消', () => send('cancel'));
  } else if (p === 'download') {
    bind('main', s.paused ? '继续下载' : '暂停下载', () => send('pause'));
    bind('alt', '取消下载', () => send('cancel'));
  } else if (s.busy) {
    bind('main', ['patch', 'verify'].includes(p) ? '请保持程序运行' : '正在检查…', null);
    bind('alt', ['old', 'metadata'].includes(p) ? '取消' : '', () => send('cancel'));
  } else {
    bind('main', '重新检测', () => send('scan'));
    bind('alt', 'Steam 下载页 ↗', () => send('steam'));
  }
  text(
    'speed',
    s.speed && !s.paused && s.busy
      ? bytes(s.speed) + '/s'
      : p === 'current'
        ? '暂无任务'
        : s.paused
          ? '已暂停'
          : '',
  );
  const bars = [];
  for (const [key, label] of [
    ['download', '网络下载'],
    ['patch', '原地写入'],
    ['verify', '文件校验'],
  ]) {
    const row = element('div', '', 'bar'),
      bar = element('progress', '');
    bar.max = t?.[key] || 1;
    bar.value = d[key] || 0;
    bar.setAttribute('aria-label', label);
    row.append(
      element('span', label),
      bar,
      element('b', t ? bytes(d[key] || 0) + ' / ' + bytes(t[key]) : '—'),
    );
    bars.push(row);
  }
  $('bars').replaceChildren(...bars);
  text(
    'hint',
    p === 'old'
      ? '旧文件检查 ' + Math.floor((100 * (d.old || 0)) / t.old) + '%'
      : p === 'current'
        ? '依据本机记录。若 Steam 刚发布更新，请先刷新下载页。'
        : '写入和校验显示处理量，不计入额外空间。',
  );
  text('free', g ? (g.free / GiB).toFixed(1) : '—');
  text('used', bytes(g?.size));
  text('drive', g ? g.volume.slice(0, 2).toUpperCase() + ' 盘' : '未知');
  text('cache', bytes(t?.cache));
  text('reserve', bytes(t?.reserve));
  $('arc').setAttribute(
    'stroke-dasharray',
    (g ? Math.min(100, (100 * g.free) / (g.capacity || g.size + g.free)) : 0) + ' 100',
  );
  text(
    'spaceHint',
    t
      ? '估算含文件增长及 2 GiB 余量。已缓存 ' + bytes(t.cached || 0) + '。'
      : '检测到补丁清单后，自动估算临时空间。',
  );
  text('amount', items.length);
  const rows = [];
  for (const item of items) {
    if ($('filter').checked && !item.counts) continue;
    const row = element('tr', ''),
      name = element('td', ''),
      pair = element('span', item.name, 'label');
    pair.append(element('span', item.id === 2399831 ? 'BASE' : 'DLC', 'tag'));
    name.append(pair);
    const badge = element('td', ''),
      active = s.busy && item.id === s.depot;
    const label =
      p === 'finished' && item.counts
        ? '已校验'
        : active
          ? '处理中'
          : item.counts
            ? item.files + ' 个变更文件'
            : '已安装';
    badge.append(element('span', label, 'status' + (item.counts && p !== 'finished' ? ' pending' : '')));
    row.append(
      name,
      element('td', item.id),
      element('td', bytes(item.size)),
      element('td', bytes(item.counts?.download)),
      badge,
    );
    rows.push(row);
  }
  $('depots').replaceChildren(...rows);
  $('empty').hidden = !!rows.length;
  text('empty', items.length ? '没有匹配的更新' : '尚未检测到已安装内容');
}
function demo() {
  clearInterval(frame);
  close();
  const depots = ['游戏本体', '焦土', '畸变', '灭绝'].map((name, i) => ({
    id: [2399831, 2849450, 3059650, 3349320][i],
    name,
    files: i ? 3 : 13,
    size: [213.6, 5.52, 6.32, 4.96][i] * GiB,
    counts: { download: [1.2, 0.2, 0.03, 0.27][i] * GiB },
  }));
  sim = {
    phase: 'download',
    message: '正在演示增量下载，可试用暂停和继续。',
    steam: {},
    authorized: false,
    busy: true,
    install: {
      build: '示例 A',
      target: '示例 B',
      volume: 'D:',
      size: 230.4 * GiB,
      capacity: 512 * GiB,
      free: 26 * GiB,
      depots,
    },
    totals: {
      download: 1.7 * GiB,
      patch: 188 * GiB,
      verify: 207 * GiB,
      cache: 2.2 * GiB,
      reserve: 4.2 * GiB,
    },
    done: {},
    log: [],
    depot: 2399831,
  };
  let tick = 8;
  function draw() {
    if (sim.paused) return;
    const idx = Math.floor(tick / 40),
      key = ['download', 'patch', 'verify'][idx];
    sim.phase = key || 'finished';
    if (idx)
      sim.message = [
        '',
        '模拟写入，实际更新时请勿关闭程序。',
        '模拟核对文件哈希。',
        '演示结束，未更改本机文件。',
      ][idx];
    if (!key) {
      clearInterval(frame);
      sim.busy = false;
      sim.depot = null;
    } else {
      sim.done[key] = sim.totals[key] * (((tick % 40) + 1) / 40);
      sim.speed = sim.totals[key] / 12;
      sim.depot = depots[Math.floor((tick % 40) / 10)].id;
    }
    if (tick === 8 || tick % 40 === 0) sim.log.unshift({ at: '演示', text: sim.message });
    tick++;
    paint(sim);
  }
  draw();
  frame = setInterval(draw, 300);
}
function leave() {
  clearInterval(frame);
  sim = null;
  close();
  paint(actual);
  poll();
}
$('leave').onclick = leave;
$('demo').onclick = () => (sim ? leave() : demo());
$('filter').onchange = () => paint(sim || actual);
$('logs').onclick = detail;
$('close').onclick = close;
$('modal').onclose = () => {
  if (!$('modal').open) close();
};
$('quit').onclick = () => send('quit');
$('forget').onclick = () => {
  modal('forget', '忘记本机登录');
  note(
    '这会删除本机加密保存的助手授权，下次更新需重新扫码。Steam 客户端的登录状态不受影响，也不会撤销服务器上的会话。',
  );
  button('确认删除', async () => {
    try {
      actual = await request('forget');
      close();
      paint(actual);
    } catch {
      note('无法删除，请确认任务已停止并检查本机目录权限。');
    }
  });
};
let initialized = false;
const notice = $('notice'),
  reading = $('reading'),
  dismiss = $('dismiss');
function showNotice() {
  if (notice.open) return;
  dismiss.disabled = !actual.noticeHidden;
  dismiss.textContent = actual.noticeHidden ? '恢复每次显示' : '不再显示';
  $('exitNotice').hidden = !actual.noticeRequired;
  $('exitNotice').disabled = !!actual.busy;
  text(
    'readHint',
    actual.noticeHidden ? '启动时已隐藏，可随时恢复。' : '向下滚动到底部，即可选择「不再显示」。',
  );
  $('readProgress').value = 0;
  notice.showModal();
  reading.scrollTop = 0;
  reading.focus({ preventScroll: true });
}
reading.onscroll = () => {
  const limit = reading.scrollHeight - reading.clientHeight;
  if (!notice.open || limit <= 0) return;
  $('readProgress').value = (100 * reading.scrollTop) / limit;
  if (dismiss.disabled && reading.scrollTop > 0 && reading.scrollTop >= limit - 1) {
    dismiss.disabled = false;
    text('readHint', '已到达底部，可选择下次不再显示。');
  }
};
async function setNotice(key) {
  try {
    actual = await request(key);
    notice.close();
    paint(actual);
  } catch {
    text('readHint', '无法保存设置。可选择「我已了解」仅关闭本次提示。');
  }
}
notice.oncancel = (e) => {
  if (actual.noticeRequired) e.preventDefault();
};
$('review').onclick = showNotice;
$('understood').onclick = () => setNotice('notice-once');
dismiss.onclick = () => {
  if (!dismiss.disabled) setNotice(actual.noticeHidden ? 'notice-reset' : 'notice-hide');
};
$('exitNotice').onclick = async () => {
  if (actual.busy) return;
  notice.close();
  await send('quit');
  if (!closed) showNotice();
};
$('help').onclick = () => {
  modal('help', '使用与隐私');
  note('1. 先在 Steam 下载页检查 ARK 更新。助手读取公开分支的本机安装记录、已安装 DLC 和缓存清单。');
  note(
    '2. 出现完整计划后，备份存档，正常退出 Steam 和游戏。首次扫码前可选择记住登录。助手不读取 Steam 客户端的登录令牌。',
  );
  note('3. 下载时可暂停。写入开始后请保持电脑供电，不要启动 Steam。完成后重新打开 Steam。');
  note(
    '本工具只监听本机。可在状态栏忘记登录，在页脚重新打开安全声明。中断后若版本或清单已变化，请使用 Steam 验证文件。',
  );
};
async function poll() {
  if (closed || sim || polling) return;
  polling = true;
  try {
    const data = await request();
    if (!sim && !closed) {
      actual = data;
      paint(data);
      $('exitNotice').disabled = !!data.busy;
      if (!initialized) {
        initialized = true;
        if (data.noticeRequired) showNotice();
      }
    }
  } catch {
    if (!closed && !sim) {
      text('title', '本机服务未连接');
      text('message', '请重新打开助手，使用新打开的页面。');
      bind('main', '重试连接', poll);
      bind('alt', '', null);
    }
  } finally {
    polling = false;
  }
}
poll();
setInterval(poll, 1100);
