'use strict';
// Only the live cycle buffers are budgeted here. Manifests, the graph, the
// operating system and I/O buffers also need memory.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { check, plain, folder, sha } = require('./local');
const { schedule } = require('./plan');
const MiB = 2 ** 20;
const invalid = '临时缓存数据不完整或校验失败，已停止写入。';
const unavailable = '无法在游戏盘准备临时缓存，请检查文件夹权限和磁盘状态。';

function budget(resident = 0) {
  const free = os.freemem();
  if (!Number.isFinite(free) || free<=384*MiB) return 0;
  // Small cycles should not force disk spills on otherwise usable PCs.
  // Above the crossover retain the existing quarter-of-surplus policy.
  const available=(free+resident)/MiB;
  return MiB*Math.floor(Math.max((available-384)/32,(available-2048)/4));
}

// Simulate exactly the same lifetimes at review and at write time. Fixed size
// classes keep allocation O(1) without reserving cumulative traffic on disk.
function arrange(plan, ramLimit = budget()) {
  const { steps, peak } = schedule(plan);
  if (peak <= ramLimit) return { steps, peak, ramLimit, ramPeak: peak, spill: 0 };
  const slots = new Map(), bins = new Map();
  let live = 0, ramPeak = 0, spill = 0;
  for (const step of steps) {
    const { id, len } = step.op;
    if (step.stash) {
      if (live + len <= ramLimit) {
        live += len;
        ramPeak = Math.max(ramPeak, live);
      } else {
        const width = Math.max(4096, 2 ** Math.ceil(Math.log2(len)));
        if (!bins.has(width)) bins.set(width, []);
        const free = bins.get(width);
        const offset = free.length ? free.pop() : spill;
        if (offset === spill) spill += width;
        slots.set(id, { offset, width });
        step.diskOffset = offset;
      }
    } else if (step.fromStash) {
      const slot = slots.get(id);
      if (slot) {
        step.diskOffset = slot.offset;
        bins.get(slot.width).push(slot.offset);
        slots.delete(id);
      } else live -= len;
    }
  }
  check(!slots.size && live === 0 && Number.isSafeInteger(spill), invalid, 'ARK-2006');
  return { steps, peak, ramLimit, ramPeak, spill };
}

function estimate(plan, limit) {
  const { peak, ramLimit, ramPeak, spill } = arrange(plan, limit);
  return { peak, ramLimit, ramPeak, spill };
}

// Depots run sequentially. One anonymous file can service the largest job.
function summary(jobs) {
  const result = { ramPeak: 0, spill: 0 };
  for (const j of jobs) {
    result.ramPeak = Math.max(result.ramPeak, j.ramPeak || 0);
    result.spill = Math.max(result.spill, j.spill || 0);
  }
  return result;
}

function refresh({ jobs, totals }) {
  const limit = budget();
  let changed = false;
  for (const job of jobs) {
    if (!(job.ramPeak > limit || (job.spill && limit > job.ramLimit))) continue;
    Object.assign(job, estimate(job.plan, limit));
    changed = true;
  }
  if (changed) {
    const old = totals.spill || 0;
    Object.assign(totals, summary(jobs));
    totals.reserve += totals.spill - old;
    if (totals.needed != null) totals.needed += totals.spill - old;
  }
}

// Open exclusively and remove the name before the first game write. Windows
// releases the allocation when the handle closes, even after process death.
// Recovery never trusts an old scratch file or includes its slots in identity.
function open(g, capacity, remaining = 2**31, writing = false) {
  if (!capacity) return null;
  check(Number.isSafeInteger(capacity) && capacity > 0, unavailable, 'ARK-2003');
  folder(g.work);
  const work = plain(g.work, true);
  check(work.dev === plain(g.root, true).dev, unavailable, 'ARK-2003');
  const noSpace = !writing ? '游戏盘空间不足，未开始写入。' : '可用内存下降，游戏盘无法扩展临时缓存。请释放空间后恢复更新。';
  function checkSpace(delta) {
    const stat = fs.statfsSync(g.work);
    check(stat.bavail * stat.bsize >= delta + remaining, noSpace, 'ARK-2001');
  }
  checkSpace(capacity);
  const name = path.join(g.work, 'cycle-' + randomUUID() + '.tmp');
  let fd;
  try {
    fd = fs.openSync(name, 'wx+', 0o600);
    fs.unlinkSync(name);
    fs.ftruncateSync(fd, capacity);
  } catch (error) {
    if (fd !== undefined) fs.closeSync(fd);
    if (error.code === 'ENOSPC') check(false,noSpace,'ARK-2001');
    throw Object.assign(Error(unavailable), { code: 'ARK-2003' });
  }

  function transfer(io, offset, buf) {
    check(fd !== undefined && Number.isSafeInteger(offset) && offset >= 0 &&
      offset + buf.length <= capacity, invalid, 'ARK-2006');
    let pos = 0;
    while (pos < buf.length) {
      const n = io(fd, buf, pos, buf.length - pos, offset + pos);
      check(n > 0, invalid, 'ARK-2006');
      pos += n;
    }
  }
  return {
    get capacity() { return capacity; },
    extend(next) {
      if (next <= capacity) return;
      check(Number.isSafeInteger(next),invalid,'ARK-2006');
      checkSpace(next-capacity);
      try { fs.ftruncateSync(fd,next); }
      catch (e) {
        if (e.code==='ENOSPC') check(false,noSpace,'ARK-2001');
        throw e;
      }
      capacity=next;
    },
    put(offset, data) { transfer(fs.writeSync, offset, data); },
    take(offset, op) {
      const data = Buffer.allocUnsafe(op.len);
      transfer(fs.readSync, offset, data);
      check(sha(data) === op.sha, invalid, 'ARK-2006');
      return data;
    },
    close() {
      if (fd === undefined) return;
      const handle = fd;
      fd = undefined;
      fs.closeSync(handle);
    },
  };
}
// Planned slots are immutable. New pressure can divert a RAM block into a
// separate, lazily grown file, without colliding with any future planned slot.
function liveStore(g, disk, remaining, now = Date.now, plannedRam = 0) {
  let resident=0, promoted=0, limit=0, nextCheck=0, sampled=0, extra;
  const entries=new Map(), free=new Map();
  function put({op,diskOffset},data) {
    const time=now();
    if (time>=nextCheck || sampled>=32*MiB) {
      limit=budget(resident);
      sampled=0;
      nextCheck=time+1000;
    }
    sampled+=data.length;
    // Do not borrow room required by a future planned in-memory block.
    const promote=diskOffset!==undefined;
    if (resident+data.length<=limit && (!promote || plannedRam+promoted+data.length<=limit)) {
      entries.set(op.id,{data,promote});
      if (promote) promoted+=data.length;
      resident+=data.length;
      return;
    }
    if (diskOffset!==undefined) {
      disk.put(diskOffset,data);
      entries.set(op.id,{file:disk,offset:diskOffset});
      return;
    }
    const width=Math.max(4096,2**Math.ceil(Math.log2(data.length)));
    if (!free.has(width)) free.set(width,[]);
    const offset=free.get(width).pop() ?? extra?.capacity ?? 0;
    if (!extra) extra=open(g,width,remaining,true);
    else extra.extend(offset+width);
    extra.put(offset,data);
    entries.set(op.id,{file:extra,offset,width});
  }
  function release(op,read) {
    const entry=entries.get(op.id);
    if (entry===undefined) return;
    entries.delete(op.id);
    if (entry.data) {
      resident-=entry.data.length;
      if (entry.promote) promoted-=entry.data.length;
      return read ? entry.data : undefined;
    }
    const data=read ? entry.file.take(entry.offset,op) : undefined;
    if (entry.width) free.get(entry.width).push(entry.offset);
    return data;
  }
  return {
    put, take:op=>release(op,true), drop:op=>release(op,false),
    get memory(){return resident;}, get extra(){return extra?.capacity || 0;},
    close(){ entries.clear(); extra?.close(); },
  };
}
module.exports = { arrange, estimate, summary, refresh, open, liveStore };
