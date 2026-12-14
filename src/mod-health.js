'use strict';
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { plain } = require('./local');

const validSize = n => Number.isSafeInteger(n) && n >= 0;
const disk = dir => {
  try {
    const {bsize, blocks, bavail} = fs.statfsSync(dir);
    const capacity = blocks * bsize, free = bavail * bsize;
    if (capacity > 0 && validSize(capacity) && validSize(free)) return { capacity, free };
  } catch {}
  return null;
};

// Optional diagnostics are separate from the updater. A missing directory is empty,
// but an inaccessible, redirected or incomplete scan must not look like zero bytes.
async function tree(root, mods = false) {
  const dirs = new Map();
  let bytes = 0, partialFiles = 0, partialBytes = 0, entries = 0;
  async function visit(dir, depth, key) {
    if (depth > 32) throw Error();
    const stat = await fsp.lstat(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink() ||
        (await fsp.realpath(dir)).toLowerCase() !== path.resolve(dir).toLowerCase()) throw Error();
    for await (const item of await fsp.opendir(dir)) {
      if (++entries > 200000 || item.isSymbolicLink()) throw Error();
      const name = path.join(dir, item.name);
      if (item.isDirectory()) {
        const id = mods && depth === 0 && /^\d+_\d+$/.test(item.name) ? item.name : key;
        if (id && !dirs.has(id)) dirs.set(id, 0);
        await visit(name, depth + 1, id);
      } else {
        if (!item.isFile()) throw Error();
        const file = await fsp.lstat(name);
        if (!file.isFile() || file.isSymbolicLink()) throw Error();
        bytes += file.size;
        if (key) dirs.set(key, dirs.get(key) + file.size);
        if (mods ? /\.(part|partial|tmp|crdownload|download)$/i.test(item.name)
                 : /\.(chunk|tmp)$/i.test(item.name)) {
          partialFiles++;
          partialBytes += file.size;
        }
      }
    }
  }
  try {
    try { await fsp.lstat(root); } catch (e) { if (e.code !== 'ENOENT') throw e; return {dirs,bytes,partialFiles,partialBytes}; }
    await visit(root, 0);
    return {dirs,bytes,partialFiles,partialBytes};
  } catch { return null; }
}

async function index(file, mods) {
  if (!mods) return null;
  try {
    if (plain(file).size > 32 * 1024 ** 2) return null;
    const rows = JSON.parse((await fsp.readFile(file,'utf8')).replace(/^\uFEFF/, '')).installedMods;
    if (!Array.isArray(rows)) return null;
    const remaining = new Set(mods.dirs.keys());
    const seen = new Set();
    let missing = 0, changed = 0, pending = 0, outdated = 0, unknown = 0;
    for (const row of rows) {
      const f = row?.installedFile;
      if (row?.downloadInfo?.canResume || row?.downloadInfo?.downloaded?.length ||
          /^(downloading|installing|paused|pending)$/i.test(row?.status)) pending++;
      if (row?.status === 'OutOfDate') outdated++;
      // Never follow pathOnDisk or any path supplied by the library.
      const key = f?.modId + '_' + f?.iD;
      if (!/^\d+_\d+$/.test(key) || seen.has(key)) { unknown++; continue; }
      seen.add(key);
      if (!remaining.delete(key)) missing++;
      else if (!validSize(f.fileSizeOnDisk) || !f.fileSizeOnDisk) unknown++;
      else if (mods.dirs.get(key) !== f.fileSizeOnDisk) changed++;
    }
    return { records: rows.length, missing, changed, extra: remaining.size, unknown, pending, outdated };
  } catch { return null; }
}

async function logs(dir) {
  const stats = { sampled: 0, unreachable: 0, timeout: 0, space: 0, partial: false };
  try {
    plain(dir, true);
    const names = (await fsp.readdir(dir)).filter(n => /^game_83374_[\d.-]+\.log$/i.test(n))
      .sort().reverse().slice(0, 8);
    for (const name of names) {
      const p = path.join(dir,name);
      let handle;
      try {
        const length = plain(p).size;
        handle = await fsp.open(p, 'r');
        const buf = Buffer.alloc(Math.min(length, 256 * 1024));
        const {bytesRead} = await handle.read(buf, 0, buf.length, length - buf.length);
        for (const line of buf.toString('utf8',0,bytesRead).split('\n')) {
          if (!/\[(error|warning|fatal)\]/i.test(line)) continue;
          if (/serverUnreachable|could not resolve host|connection refused|network unreachable/i.test(line)) stats.unreachable++;
          if (/timed?\s*out|ETIMEDOUT/i.test(line)) stats.timeout++;
          if (/ENOSPC|disk full|not enough (?:mod |disk |storage )*space|insufficient (?:disk |storage )*space|out of disk space|notEnoughSpace/i.test(line)) stats.space++;
        }
        stats.sampled++;
      } catch { stats.partial = true; }
      finally { await handle?.close(); }
    }
    return stats;
  } catch { return null; }
}

async function inspect(g) {
  const base = path.join(g.root,'ShooterGame','Binaries','Win64','ShooterGame');
  const user = path.join(base,'ModsUserData');
  const mods = await tree(path.join(base,'Mods','83374'), true);
  const library = await index(path.join(user,'83374','library.json'), mods);
  const history = await logs(path.join(user,'logs'));
  const cache = await tree(path.join(g.apps,'.ark-update-assistant','2399830'));
  const stage = await tree(path.join(g.apps,'downloading','2399830'));
  const system = path.parse(process.env.SystemRoot || process.execPath).root;
  return {
    game: disk(g.root), system: disk(system),
    mods: mods && { count: mods.dirs.size, bytes: mods.bytes, partialFiles: mods.partialFiles, partialBytes: mods.partialBytes },
    library, logs: history,
    patch: cache && { files: cache.partialFiles, bytes: cache.partialBytes },
    stagingBytes: stage?.bytes ?? null,
  };
}
module.exports = { inspect, disk };
