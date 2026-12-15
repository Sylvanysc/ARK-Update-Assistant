'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict'), test = require('node:test');
const { setTimeout: wait } = require('node:timers/promises');
const B = require('../src/backup'), L = require('../src/local'), E = require('../src/engine');
const net = require('../src/connection'), network = require('../src/network');
const { create } = require('../src/controller');
const { profile } = require('../src/profile');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ark-save-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const g = { root: path.join(dir, 'ARK'), work: path.join(dir, 'work'), text:'fixture',
    depots: [{id:2399831,owner:2399830,size:8}], size:8, build:'10',target:'11',pending:true, free:10*2**30 };
  const src = path.join(g.root,'ShooterGame','Saved');
  const folder = path.join(dir,'我的存档 1');
  fs.mkdirSync(folder);
  const write = (name, data = name) => {
    const file = path.join(src,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file, data);
    return file;
  };
  const running = t.mock.method(L,'running',()=>({game:false}));
  return { dir,g,src,folder,write,running };
}
test('Independent verified snapshots keep worlds, profiles, tribes, transfers, mods and settings', async t => {
  const {g,src,folder,write} = fixture(t);
  const keep = ['SavedArksLocal/TheIsland_WP/TheIsland_WP.ark','SavedArksLocal/LocalPlayer.arkprofile',
    'SavedArksLocal/123.arktribe','LocalProfiles/PlayerLocalData.arkprofile',
    'Config/Windows/Game.ini','Config/Windows/GameUserSettings.ini','Config/Windows/Input.ini',
    'Config/Windows/Engine.ini','Config/Windows/Scalability.ini','SaveGames/模组.sav'];
  for (const name of [...keep,'Logs/latest.log','Crashes/error','Cache/temp','Temp/other']) write(name);
  const first = await B.snapshot(g,folder);
  const base = path.join(folder,first.name);
  const manifest = JSON.parse(fs.readFileSync(path.join(base,'backup.json')));
  assert.equal(manifest.files.length, keep.length);
  for (const name of keep) {
    const row = manifest.files.find(f=>f.name===path.normalize(name));
    const data = fs.readFileSync(path.join(base,'ShooterGame','Saved',name));
    assert.equal(data.toString(),name);
    assert.equal(row.sha256,crypto.createHash('sha256').update(fs.readFileSync(path.join(src,name))).digest('hex'));
  }
  assert(!fs.existsSync(path.join(base,'ShooterGame','Saved','Logs')));
  write(keep[0],'newer');
  const other = await B.snapshot(g,folder);
  assert.notEqual(other.name,first.name);
  assert.equal(fs.readFileSync(path.join(base,'ShooterGame','Saved',keep[0]),'utf8'),keep[0]);
});
test('Unsafe destinations, missing saves, running game and insufficient space fail closed',async t=>{
  const {g,src,folder,write,running} = fixture(t);
  write('Config/Windows/Game.ini.bak');
  for(const target of [g.root,src,path.join(folder,'..','ARK'),'relative',path.join(folder,'absent')])
    assert.throws(()=>B.destination(g.root,target),{backupCode:'folder'});
  await assert.rejects(B.snapshot(g,folder),{backupCode:'empty'});
  write('world.ark');
  running.mock.mockImplementationOnce(()=>({game:true}));
  await assert.rejects(B.snapshot(g,folder),{backupCode:'running'});
  t.mock.method(fs.promises,'statfs',async()=>({bavail:0,bsize:4096}));
  await assert.rejects(B.snapshot(g,folder),{backupCode:'space'});
  assert.deepEqual(fs.readdirSync(folder),[]);
});
test('Interrupted or inconsistent copies never replace previous backups',async t=>{
  const {g,folder,write} = fixture(t);
  const file=write('world.ark');
  const {name}=await B.snapshot(g,folder);
  await assert.rejects(B.snapshot(g,folder,()=>fs.appendFileSync(file,'!')),{backupCode:'changed'});
  assert.deepEqual(fs.readdirSync(folder),[name]);
});

async function until(fn) {
  for(let i=0;i<300;i++){if(fn())return; await wait(10);}
  assert.fail('Controller timed out');
}
test('Sign-in alone cannot start an update. Standalone, cancel, failure, skip and verified paths',async t=>{
  const {dir,g,folder,write}=fixture(t);
  write('world.ark');
  const db=profile(dir);
  const mock=(lib,key,fn=()=>{})=>t.mock.method(lib,key,fn);
  mock(L,'client',()=>({game:false,steam:false}));
  mock(L,'locate',()=>g);
  mock(E,'localPlan',()=>({jobs:[{d:g.depots[0],size:10,counts:{},plan:{files:[{oldSize:8}]}}],
    totals:{reserve:1,grow:2,patch:10,download:2,verify:10}}));
  mock(E,'cacheSize',()=>0);
  for (const k of ['checkIdle','validateSource','buildRecord','preserveMarkers','checkRemote','commit','cleanup']) mock(E,k);
  mock(network,'resolveRoute',()=>({label:'fixture'}));
  mock(network,'activate',()=>({close(){}}));
  const login=mock(net,'signIn',async()=>({}));
  mock(net,'logout');
  const remote=mock(net,'metadata',async()=>({}));
  mock(net,'downloader');
  mock(net,'verifyManifests',async()=>{});
  mock(E,'guardFiles',async()=>({check(){},async close(){}}));
  for(const [k,index,n] of [['prefetch',3,2],['verifyOld',2,8],['writeJob',3,10],['verifyNew',2,10]])
    mock(E,k,async(...args)=>args[index](n,g.depots[0],path.join(dir,'fixture.ucas')));
  const picker=mock(B,'choose',async()=>folder);
  const {state:s,action}=create(db,'zh-CN');
  t.after(()=>{if(s.phase==='review')action('cancel');});
  const scan=async()=>{action('scan-legacy');await until(()=>!s.busy);assert.equal(s.phase,'ready');};
  const sign=async key=>{
    action(key);
    await until(()=>s.phase==='review'||!s.busy);
    assert.equal(s.phase,'review',s.message);
    assert.equal(s.backup.status,'idle');
    assert(s.authorized && s.busy);
    assert.throws(()=>action('confirm-update'));
  };
  action('notice-once');
  await scan();
  action('backup');
  await until(()=>!s.busy);
  assert.equal(s.backup.status,'verified');
  assert.equal(profile(dir).backupFolder(),folder);
  assert.equal(login.mock.callCount(),0);
  await sign('start');
  action('cancel');
  await until(()=>!s.busy);
  assert.equal(s.phase,'ready');
  assert.equal(remote.mock.callCount(),0);
  assert(!s.authorized);
  await scan();
  await sign('start-pw');
  const real=B.snapshot;
  const snap=mock(B,'snapshot',async()=>{throw Object.assign(Error(),{code:'ENOSPC'});});
  action('backup');
  await until(()=>s.backup.status==='failed');
  assert.equal(s.backup.error,'space');
  assert.throws(()=>action('confirm-update'));
  assert.equal(remote.mock.callCount(),0);
  action('confirm-skip');
  await until(()=>!s.busy);
  assert.equal(s.phase,'finished',s.message);
  assert.equal(remote.mock.callCount(),1);
  snap.mock.mockImplementation(real);
  await scan();
  await sign('start-remember');
  action('backup');
  assert.throws(()=>action('confirm-skip'));
  await until(()=>s.backup.status==='verified');
  assert.equal(remote.mock.callCount(),1);
  assert.equal(picker.mock.callCount(),1);
  action('confirm-update');
  assert.throws(()=>action('confirm-update'));
  await until(()=>!s.busy);
  assert.equal(s.phase,'finished',s.message);
  assert.equal(remote.mock.callCount(),2);
  assert(s.updateSpace.before > 0 && s.updateSpace.after > 0);
  assert.deepEqual(profile(dir).updateSpace(g.target), s.updateSpace);
  assert.equal(profile(dir).updateSpace(g.build), null);
  assert.deepEqual(s.trace.map(e=>e.phase),['download','old','patch','verify']);
  assert(s.trace.every(e=>e.file==='fixture.ucas'));
});
