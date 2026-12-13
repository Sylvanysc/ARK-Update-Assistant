'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { check, plain, folder, confined, sha, atomic, running, parse } = require('./local');
const { loadManifest, buildPlan, schedule } = require('./plan');
const GiB = 2 ** 30;
const add = (items, map) => items.reduce((t, v) => t + map(v), 0);
const equal = (a, b) => a.filename.toLowerCase() === b.filename.toLowerCase();
const files = (m) => m.files.filter((f) => !(f.flags & 64));
const fail = '检测到新增、删除或重命名文件。助手只处理原有文件的变更，请使用 Steam 更新。';
function makeJob(d, oldM, newM) {
  const old = files(oldM),
    next = files(newM),
    map = new Map(old.map((f) => [f.filename.toLowerCase(), f]));
  check(!oldM.filenames_encrypted && !newM.filenames_encrypted, '本机清单已加密，请使用 Steam 更新');
  check(
    old.length === next.length &&
      map.size === old.length &&
      new Set(next.map((f) => f.filename.toLowerCase())).size === next.length,
    fail,
  );
  for (const f of [...old, ...next]) {
    check(
      !f.linktarget && map.has(f.filename.toLowerCase()) && Number.isSafeInteger(f.size) && f.size >= 0,
      fail,
    );
    let offset = 0;
    for (const c of f.chunks) {
      check(
        c.offset === offset &&
          /^[a-f0-9]{40}$/.test(c.sha) &&
          c.cb_original > 0 &&
          c.cb_original <= 16 * 1024 ** 2 &&
          c.cb_compressed > 0,
        '清单数据块不连续',
      );
      offset += c.cb_original;
    }
    check(offset === f.size, '文件长度与清单不一致');
  }
  const plan = buildPlan(oldM, newM);
  check(!plan.deleted.length, fail);
  const downloads = new Map();
  for (const f of plan.files) {
    f.previous = map.get(f.filename.toLowerCase()).sha_content;
    f.expected = next.find((x) => equal(x, f)).sha_content;
    check(
      [f.previous, f.expected].every((h) => /^[a-f0-9]{40}$/.test(h)),
      '缺少可用的文件哈希',
    );
    for (const op of f.ops) if (op.type === 'download') downloads.set(op.sha, { ...op, file: f.filename });
  }
  const counts = {
    download: add([...downloads.values()], (o) => o.compressed),
    cache: add([...downloads.values()], (o) => o.len),
    patch: plan.totals.move + plan.totals.download,
    verify: add(plan.files, (f) => f.size),
    grow: add(plan.files, (f) => Math.max(0, f.size - f.oldSize)),
  };
  return { d, plan, downloads, counts, size: add(next, (f) => f.size) };
}
function summarize(jobs) {
  const totals = {};
  for (const key of ['download', 'cache', 'patch', 'verify', 'grow'])
    totals[key] = add(jobs, (j) => j.counts[key]);
  totals.reserve = totals.cache + totals.grow + 2 * GiB;
  return totals;
}
function localPlan(g) {
  check(
    g.pending && g.target !== g.build && BigInt(g.target) > BigInt(g.build) && g.branch === 'public',
    '仅支持 Steam 已排队的公开分支更新',
  );
  const dir = path.join(g.apps, 'downloading');
  const markers = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const jobs = [];
  for (const d of g.depots) {
    const matches = markers
      .map((s) => s.match(new RegExp('^depot_' + d.id + '_' + d.old + '_(\\d+)\\.delta$')))
      .filter(Boolean);
    if (!matches.length) continue;
    check(matches.length === 1, '存在多个更新目标，请先在 Steam 中刷新下载');
    const target = matches[0][1];
    const get = (id) => {
      const file = path.join(g.steam, 'depotcache', d.id + '_' + id + '.manifest');
      check(fs.existsSync(file), '缺少本地清单，请先在 Steam 下载页检查更新');
      plain(file);
      const m = loadManifest(file);
      check(+m.depot_id === d.id && String(m.gid_manifest) === id, '清单编号不匹配');
      return m;
    };
    jobs.push(makeJob({ ...d, target, marker: matches[0][0] }, get(d.old), get(target)));
  }
  const totals = summarize(jobs);
  check(
    jobs.length && totals.verify > 0 && (!g.stage || g.stage === totals.verify),
    'Steam 差分清单尚不完整。请先让 Steam 尝试更新，暂停后重新检测。',
  );
  const used = new Set();
  for (const j of jobs)
    for (const f of j.plan.files) {
      const name = confined(g.root, f.filename).toLowerCase();
      check(!used.has(name), '内容库文件相互重叠');
      used.add(name);
    }
  return { jobs, totals };
}
function checkRemote(g, jobs, apps) {
  const base = apps[g.appId || 2399830]?.appinfo?.depots;
  check(String(base?.branches?.public?.buildid) === g.target, 'Steam 上的版本已改变，请重新检查更新');
  for (const d of g.depots) {
    const m = apps[d.owner]?.appinfo?.depots?.[d.id]?.manifests?.public || base[d.id]?.manifests?.public;
    check(
      m && String(m.gid || m) === (jobs.find((j) => j.d.id === d.id)?.d.target || d.old),
      '内容库 ' + d.id + ' 的在线清单不匹配，请在 Steam 刷新更新',
    );
  }
}
function validateSource(g, jobs, recover) {
  const names = new Set();
  for (const j of jobs)
    for (const f of j.plan.files) {
      const name = confined(g.root, f.filename);
      check(!names.has(name.toLowerCase()), '内容库文件冲突');
      names.add(name.toLowerCase());
      const st = plain(name);
      check(
        st.size === f.oldSize || (recover && st.size === f.size),
        '安装文件长度异常，请使用 Steam 验证',
      );
    }
  for (const j of jobs)
    for (const f of j.plan.files)
      for (const o of f.ops)
        if (o.src) {
          const p = confined(g.root, o.src.file);
          if (!names.has(p.toLowerCase())) {
            plain(p);
            names.add(p.toLowerCase());
          }
        }
}
async function digest(file, step) {
  const hash = crypto.createHash('sha1');
  for await (const part of fs.createReadStream(file, { highWaterMark: 4 * 1024 ** 2 })) {
    hash.update(part);
    if (step) await step(part.length);
  }
  return hash.digest('hex');
}
async function verifyOld(g, jobs, step) {
  for (const j of jobs)
    for (const f of j.plan.files) {
      const p = confined(g.root, f.filename);
      check((await digest(p, (n) => step?.(n, j.d, f.filename))) === f.previous, '原文件校验失败，请使用 Steam 验证游戏完整性');
    }
}
function cacheFile(g, j, op) {
  return path.join(g.work, String(j.d.id), op.sha + '.chunk');
}
function cached(g, j, op) {
  const p = cacheFile(g, j, op);
  if (!fs.existsSync(p) || plain(p).size !== op.len) return null;
  const b = fs.readFileSync(p);
  return sha(b) === op.sha ? b : null;
}
async function prefetch(g, jobs, fetch, step, gate) {
  for (const j of jobs) {
    folder(path.join(g.work, String(j.d.id)));
    const iter = j.downloads.values();
    let error;
    async function worker() {
      try {
        for (const op of iter) {
          await gate();
          if (error) return;
          step(0, j.d, op.file);
          if (!cached(g, j, op)) {
            const buf = await fetch(j.d, op.sha);
            check(buf.length === op.len && sha(buf) === op.sha, '下载块校验失败');
            atomic(cacheFile(g, j, op), buf);
          }
          step(op.compressed, j.d, op.file);
        }
      } catch (e) {
        error = e;
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker));
    if (error) throw error;
    for (const op of j.downloads.values()) check(cached(g, j, op), '下载缓存损坏');
  }
}
function cacheSize(g, jobs) {
  let bytes = 0;
  for (const j of jobs)
    for (const o of j.downloads.values()) {
      const p = cacheFile(g, j, o);
      if (fs.existsSync(p) && plain(p).size === o.len) bytes += o.len;
    }
  return bytes;
}
async function readAt(handle, offset, len) {
  const buf = Buffer.allocUnsafe(len);
  let n = 0;
  while (n < len) {
    const { bytesRead } = await handle.read(buf, n, len - n, offset + n);
    if (!bytesRead) break;
    n += bytesRead;
  }
  return buf.subarray(0, n);
}
// A resumed pass checks destinations first. A missing source can only be
// replaced by a verified matching block from an authorized Steam session.
async function writeJob(g, j, fetch, step, recover) {
  const handles = new Map(),
    stash = new Map();
  const get = async (name) => {
    const file = confined(g.root, name),
      key = file.toLowerCase();
    if (!handles.has(key)) {
      plain(file);
      handles.set(key, await fs.promises.open(file, 'r+'));
    }
    return handles.get(key);
  };
  try {
    const { steps } = schedule(j.plan);
    for (const f of j.plan.files) {
      const h = await get(f.filename);
      if ((await h.stat()).size < f.size) await h.truncate(f.size);
    }
    let count = 0;
    for (const s of steps) {
      const o = s.op;
      if (s.stash) {
        const b = await readAt(await get(o.src.file), o.src.offset, o.len);
        if (sha(b) === o.sha) stash.set(o.id, b);
        continue;
      }
      const h = await get(o.file);
      if (recover && sha(await readAt(h, o.offset, o.len)) === o.sha) {
        stash.delete(o.id);
        step(o.len, j.d, o.file);
        continue;
      }
      let b;
      if (o.type === 'download') b = cached(g, j, o);
      else if (s.fromStash) {
        b = stash.get(o.id);
        stash.delete(o.id);
      } else b = await readAt(await get(o.src.file), o.src.offset, o.len);
      if (!b || sha(b) !== o.sha) {
        b = await fetch(j.d, o.sha);
        check(b.length === o.len && sha(b) === o.sha, '修复数据校验失败');
      }
      const { bytesWritten } = await h.write(b, 0, b.length, o.offset);
      check(bytesWritten === b.length, '磁盘写入不完整');
      if (++count % 2048 === 0) for (const x of handles.values()) await x.sync();
      step(o.len, j.d, o.file);
    }
    for (const f of j.plan.files) await (await get(f.filename)).truncate(f.size);
  } finally {
    await Promise.all(
      [...handles.values()].map(async (h) => {
        try {
          await h.sync();
        } finally {
          await h.close();
        }
      }),
    );
  }
}
async function verifyNew(g, jobs, step) {
  for (const j of jobs)
    for (const f of j.plan.files) {
      const p = confined(g.root, f.filename);
      check(
        plain(p).size === f.size && (await digest(p, (n) => step(n, j.d, f.filename))) === f.expected,
        '新版本校验失败，未提交安装记录',
      );
    }
}
function buildRecord(g, jobs) {
  let t = g.text;
  let total = g.size;
  for (const { d, size } of jobs) {
    total += size - d.size;
    const re = new RegExp(
      '("' + d.id + '"\\s*\\{[^{}]*?"manifest"\\s*")' + d.old + '("[^{}]*?"size"\\s*")\\d+(")',
    );
    t = t.replace(re, (_, a, b, c) => a + d.target + b + size + c);
  }
  for (const [key, value] of Object.entries({
    buildid: g.target,
    TargetBuildID: g.target,
    StateFlags: 4,
    SizeOnDisk: total,
    LastUpdated: Math.floor(Date.now() / 1000),
    ScheduledAutoUpdate: 0,
    BytesToDownload: 0,
    BytesDownloaded: 0,
    BytesToStage: 0,
    BytesStaged: 0,
    SingleFileUpdateMode: 0,
    UpdateResult: 0,
  })) {
    t = t.replace(new RegExp('("' + key + '"\\s+")[^"]*"', 'i'), (_, head) => head + value + '"');
  }
  const parsed = parse(t);
  check(
    parsed.build === g.target &&
      parsed.flags === 4 &&
      !parsed.stage &&
      !parsed.network &&
      parsed.size === total &&
      parsed.depots.length === g.depots.length,
    '无法生成 Steam 安装记录',
  );
  for (const j of jobs)
    check(
      parsed.depots.some((d) => d.id === j.d.id && d.old === j.d.target && d.size === j.size),
      '无法更新内容库记录',
    );
  return t;
}
function checkIdle(g) {
  const proc = running();
  check(!proc.steam && !proc.game, '请完全退出 Steam 和 ARK 后继续');
  plain(g.file);
  check(fs.readFileSync(g.file, 'utf8') === g.text, 'Steam 安装记录已变更，请重新检测');
}
function commit(g, jobs, text) {
  checkIdle(g);
  const saved = path.join(g.work, 'steam-backup');
  folder(saved);
  const moves = [];
  for (const j of jobs) {
    const p = path.join(g.apps, 'downloading', j.d.marker),
      to = path.join(saved, j.d.marker);
    plain(p);
    check(!fs.existsSync(to), '差分清单备份已存在');
    moves.push([p, to]);
  }
  const moved = [];
  try {
    for (const [p, to] of moves) {
      fs.renameSync(p, to);
      moved.push([p, to]);
    }
    checkIdle(g);
    atomic(g.file, Buffer.from(text));
  } catch (e) {
    for (const [p, to] of moved.reverse()) if (!fs.existsSync(p)) fs.renameSync(to, p);
    throw e;
  }
}
function cleanup(g, jobs) {
  for (const j of jobs)
    for (const o of j.downloads.values()) {
      const p = cacheFile(g, j, o);
      if (fs.existsSync(p)) {
        plain(p);
        fs.unlinkSync(p);
      }
    }
}
module.exports = {
  makeJob,
  localPlan,
  checkRemote,
  summarize,
  validateSource,
  verifyOld,
  prefetch,
  cacheSize,
  writeJob,
  verifyNew,
  buildRecord,
  commit,
  checkIdle,
  cleanup,
};
