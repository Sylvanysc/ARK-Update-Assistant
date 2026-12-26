'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const L=require('../src/local'),B=require('../src/backup'),R=require('../src/restore');
const {profile}=require('../src/profile');
const world='SavedArksLocal/TheIsland_WP/TheIsland_WP.ark',other='SavedArksLocal/Other_WP/Other_WP.ark';
const put=(base,file,data)=>{const target=path.join(base,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,data);};
const get=(base,file)=>fs.readFileSync(path.join(base,file),'utf8');
function setup(t){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'ark-restore-'));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const g={root:path.join(base,'ARK'),work:path.join(base,'work','0'),build:'10'};
 const live=path.join(g.root,'ShooterGame','Saved'),src=path.join(base,'外部','Saved');
 put(live,world,'now');put(live,other,'other');
 put(src,world,'past');put(src,'SavedArksLocal/LocalPlayer.arkprofile','profile');
 const running=t.mock.method(L,'running',()=>({game:false}));
 return {base,g,live,src,running};
}
test('manual imports merge saves, leave configs and unrelated worlds intact, keep reusable original',async t=>{
 const {g,live,src}=setup(t);
 put(live,'Config/Windows/Game.ini','now');put(src,'Config/Windows/Game.ini','bad');
 put(src,'not-a-save.exe','bad');put(src,'SaveGames/测试.sav','mod');
 const p=await R.inspect(g,src);
 assert.equal(p.summary.count,3);assert.equal(p.summary.replace,1);
 const {previous}=await R.restore(g,p);
 assert.equal(get(live,world),'past');assert.equal(get(live,other),'other');
 assert.equal(get(live,'Config/Windows/Game.ini'),'now');assert.equal(get(live,'SaveGames/测试.sav'),'mod');
 assert(!fs.existsSync(path.join(live,'not-a-save.exe')));
 assert.equal(get(previous,world),'now');
 await R.restore(g,await R.inspect(g,previous));
 assert.equal(get(live,world),'now');
});
test('snapshot validates hashes including changed same-size saves and missing manifest',async t=>{
 const {g,base,live}=setup(t);
 const folder=path.join(base,(await B.snapshot(g,base)).name);
 put(live,world,'new');
 const p=await R.inspect(g,folder);assert(p.summary.verified);
 await R.restore(g,p);assert.equal(get(live,world),'now');
 put(path.join(folder,'ShooterGame','Saved'),world,'xxx');
 await assert.rejects(R.inspect(g,folder),{backupCode:'manifest'});
 await assert.rejects(R.inspect(g,path.join(folder,'ShooterGame','Saved','SavedArksLocal')),{backupCode:'manifest'});
 fs.unlinkSync(path.join(folder,'backup.json'));
 await assert.rejects(R.inspect(g,folder),{backupCode:'manifest'});
});
test('single world and SavedArksLocal are rooted correctly even after reinstall',async t=>{
 const {g,src,live}=setup(t);
 fs.renameSync(live,live+'-away');
 const folder=path.join(src,'SavedArksLocal');
 const a=await R.inspect(g,path.dirname(path.join(src,world)));
 assert.equal(a.summary.count,1);assert.equal((await R.restore(g,a)).previous,null);
 assert.equal(get(live,world),'past');
 await R.restore(g,await R.inspect(g,folder));
 assert.equal(get(live,'SavedArksLocal/LocalPlayer.arkprofile'),'profile');
});
test('live folder, concurrent changes, game launch, links and low space block restore',async t=>{
 const {g,src,live,running}=setup(t);
 await assert.rejects(R.inspect(g,live),{backupCode:'folder'});
 const a=await R.inspect(g,src);
 put(src,world,'altered');
 await assert.rejects(R.restore(g,a),{backupCode:'changed'});
 const b=await R.inspect(g,src);
 await assert.rejects(R.restore(g,b,()=>running.mock.mockImplementation(()=>({game:true}))),{backupCode:'running'});
 running.mock.mockImplementation(()=>({game:false}));
 const link=path.join(src,'link');fs.symlinkSync(live,link,'junction');
 await assert.rejects(R.inspect(g,src),{backupCode:'link'});fs.unlinkSync(link);
 t.mock.method(fs.promises,'statfs',async()=>({bsize:1,bavail:0}));
 await assert.rejects(R.inspect(g,src),{backupCode:'space'});
 assert.equal(get(live,world),'now');
});
test('failed switch rolls back and releases the update lock',async t=>{
 const {g,src,live}=setup(t);
 const p=await R.inspect(g,src),rename=fs.renameSync;
 t.mock.method(fs,'renameSync',(a,b)=>{if(path.basename(a).startsWith('.ark-restore-'))throw Error('switch error');rename(a,b)});
 await assert.rejects(R.restore(g,p),/switch error/);
 assert.equal(get(live,world),'now');
 assert.deepEqual(fs.readdirSync(path.dirname(live)),['Saved']);
 assert(!fs.existsSync(path.join(path.dirname(g.work),'update.instance')));
});
test('appearance persists independently of temporary dashboard ports and rejects invalid input',t=>{
 const {base}=setup(t),db=profile(base);
 const look={base:1,highlight:'#ff7700',surface:'#442211',spanX:50,focusY:25,shade:45,photo:''};
 db.saveAppearance(look);db.saveTheme('2');
 assert.deepEqual(profile(base).appearance(),{custom:look,map:2});
 for(const invalid of [{photo:'https://example.test/'},{base:3},{highlight:'url(x)'},{spanX:0}])
   assert.throws(()=>db.saveAppearance({...look,...invalid}));
});
