'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { inspect } = require('../src/mod-health');
const { profile } = require('../src/profile');

function fixture(t) {
  const apps = fs.mkdtempSync(path.join(os.tmpdir(),'ark-mod-fixture-'));
  t.after(()=>fs.rmSync(apps,{recursive:true,force:true}));
  const root = path.join(apps,'common','ARK');
  const base = path.join(root,'ShooterGame','Binaries','Win64','ShooterGame');
  fs.mkdirSync(base,{recursive:true});
  const write = (name, data) => {
    const file = path.resolve(base,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,data);
    return file;
  };
  return { g:{apps,root}, base, write };
}
const library = 'ModsUserData/83374/library.json';
const record = (modId,fileSizeOnDisk) => ({
  pathOnDisk:'C:\\private-path-never-followed', installedFile:{modId,iD:5,fileSizeOnDisk},
});
test('Compare real directories, indexes and unfinished files without changing them',async t=>{
  const {g,write}=fixture(t);
  const rows=[record(10,3),record(11,9),record(12,8),{}];
  rows[0].status='OutOfDate';
  rows[1].downloadInfo={canResume:true,downloaded:[0,1]};
  const raw=JSON.stringify({installedMods:rows});
  const file=write(library,raw);
  write('Mods/83374/10_5/data/a.pak','abc');
  write('Mods/83374/11_5/x.pak','12345');
  write('Mods/83374/13_5/x.pak','a');
  const part=write('Mods/83374/downloads/file.part','test');
  write(path.join(g.apps,'.ark-update-assistant/2399830/1-2/7/a.chunk'),'test');
  write(path.join(g.apps,'.ark-update-assistant/2399830/1-2/started.json'),'not a chunk');
  write(path.join(g.apps,'downloading/2399830/temp.bin'),'xyz');
  const report=await inspect(g);
  assert.deepEqual(report.mods,{count:3,bytes:13,partialFiles:1,partialBytes:4});
  assert.deepEqual(report.library,{records:4,missing:1,changed:1,extra:1,unknown:1,pending:1,outdated:1});
  assert.deepEqual(report.patch,{files:1,bytes:4});
  assert.equal(report.stagingBytes,3);
  assert.equal(fs.readFileSync(file,'utf8'),raw);
  assert.equal(fs.readFileSync(part,'utf8'),'test');
  assert(!JSON.stringify(report).includes('private'));
});
test('Missing or corrupt index is unavailable, not a healthy match. Linked folders are skipped safely.',async t=>{
  const {g,base,write}=fixture(t);
  const empty=await inspect(g);
  assert.equal(empty.mods.count,0);
  assert.equal(empty.library,null);
  assert.equal(empty.logs,null);
  write(library,'{..}');
  write('Mods/83374/10_5/data.pak','abc');
  assert.equal((await inspect(g)).library,null);
  const outside=path.join(g.apps,'private');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside,path.join(base,'Mods/83374/11_5'),'junction');
  const linked=await inspect(g);
  assert.equal(linked.mods,null);
  assert.equal(linked.library,null);
  assert(linked.system.capacity>0 && linked.game.capacity>0);
});
test('Bounded warning counts ignore log settings, irrelevant files and older records',async t=>{
  const {g,write}=fixture(t);
  for(let n=1;n<=9;n++) write('ModsUserData/logs/game_83374_2026.12.0'+n+'.log',
    '[Error] serverUnreachable account-private\n[Log] httpFileDownloadTimeoutSecs\n');
  write('ModsUserData/logs/game_83374_2026.12.10.log',
    '[Error] ENOSPC\n'+'x'.repeat(270000)+'\n[Warning] timed out\n[Error] Not enough mod storage space\n');
  write('ModsUserData/logs/other.log','[Error] timeout');
  const report=await inspect(g);
  assert.deepEqual(report.logs,{sampled:8,unreachable:7,timeout:1,space:1,partial:false});
  assert.doesNotMatch(JSON.stringify(report),/account|private|\.log|[a-z]:\\/i);
});
test('Space history accepts numeric values for the same build only', t=>{
  const {g}=fixture(t);
  const db=profile(g.apps);
  const row={before:100,after:120,at:1000};
  db.saveUpdateSpace('23',{...row,private:'path'});
  assert.deepEqual(db.updateSpace('23'),row);
  assert.equal(db.updateSpace('24'),null);
  db.saveUpdateSpace('23',{...row,before:-1});
  assert.equal(db.updateSpace('23'),null);
});
