'use strict';
// Optional Windows integration test. Requires 5 GiB free on the test drive.
// node tests/spill-large.js
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const crypto = require('node:crypto'), E = require('../src/engine'), L = require('../src/local');
const MiB = 2 ** 20, GiB = 2 ** 30;
async function main() {
  const parent = fs.realpathSync(process.cwd());
  const space = fs.statfsSync(parent);
  assert(space.bavail * space.bsize >= 5 * GiB);
  const base = fs.mkdtempSync(path.join(parent, 'ark-large-'));
  const free = os.freemem;
  try {
    const g = { root:path.join(base,'game'), work:path.join(base,'cache') };
    fs.mkdirSync(g.root);
    fs.mkdirSync(g.work);
    const file = path.join(g.root,'fixture.bin');
    let seed = 311;
    const random = () => (seed = Math.imul(1664525,seed)+1013904223 >>> 0) / 4294967296;
    const source = Array.from({length:1536}, (_,id) => ({ id, len:Math.floor((0.5 + random()/2) * MiB) }));
    const target = source.slice();
    for (let i=target.length-1;i>0;i--) {
      const j = Math.floor(random()*(i+1));
      [target[i],target[j]] = [target[j],target[i]];
    }
    function manifest(rows, fd) {
      const hash = crypto.createHash('sha1');
      let size = 0;
      const chunks = rows.map(({id,len}) => {
        const b = Buffer.alloc(len,id%251);
        b.writeUInt32LE(id);
        if (fd !== undefined) assert.equal(fs.writeSync(fd,b),len);
        hash.update(b);
        const offset = size;
        size += len;
        return {offset,cb_original:len,cb_compressed:len,sha:L.sha(b)};
      });
      return {files:[{filename:'fixture.bin',size,sha_content:hash.digest('hex'),chunks}]};
    }
    const fd = fs.openSync(file,'wx');
    let old;
    try { old = manifest(source,fd); } finally { fs.closeSync(fd); }
    const next = manifest(target);
    os.freemem = () => 2.25 * GiB;
    const job = E.makeJob({id:2399831,old:'1',target:'2'},old,next);
    assert(job.peak > 128*MiB && job.ramPeak <= 64*MiB && job.spill > 0);
    const jobs = [job], totals = E.summarize(jobs);
    assert.equal((await E.space(g,{jobs,totals},false,true)).needed, 256*MiB + job.spill);
    E.validateSource(g,jobs,false);
    await E.verifyOld(g,jobs);
    let written = 0;
    await E.writeJob(g,job,()=>assert.fail('unexpected download'),n=>{written+=n;},false);
    assert.equal(written,totals.patch);
    await E.verifyNew(g,jobs,()=>{});
    assert.deepEqual(fs.readdirSync(g.work),[]);
    console.log({verified:totals.verify, written, peak:job.peak, ramPeak:job.ramPeak, spill:job.spill});
  } finally {
    os.freemem = free;
    const actual = fs.realpathSync(base);
    assert.equal(path.dirname(actual),parent);
    assert.equal(actual,base);
    assert(path.basename(actual).startsWith('ark-large-'));
    fs.rmSync(actual,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});

