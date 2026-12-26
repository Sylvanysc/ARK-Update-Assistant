'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { promises: io } = fs;
const L = require('./local');
const { digest } = require('./backup');
const key = name => name.toLowerCase();
const exists = file => fs.lstatSync(file,{throwIfNoEntry:false}) !== undefined;
function fail(backupCode) { throw Object.assign(Error(backupCode), {backupCode}); }
function safeName(name) {
  if (/[<>:"|?*\x00-\x1f]|[. ]$/.test(name) ||
      /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) fail('link');
}
function resolveSource(g, folder) {
  if (!/^[a-z]:[\\/]/i.test(folder) || folder.slice(2).includes(':')) fail('folder');
  const dir = path.resolve(folder);
  L.plain(dir,true);
  let src=dir, prefix='', manifest=null;
  if (exists(path.join(dir,'ShooterGame','Saved'))) src=path.join(dir,'ShooterGame','Saved');
  else if (exists(path.join(dir,'Saved'))) src=path.join(dir,'Saved');
  else if (/^SavedArksLocal$/i.test(path.basename(dir))) prefix='SavedArksLocal';
  else if (!/^(Saved|ARK-Before-Restore-[a-f0-9-]+)$/i.test(path.basename(dir)) && !['SavedArksLocal','LocalProfiles','SaveGames'].some(n=>exists(path.join(dir,n)))) {
    if (!/_WP$/i.test(path.basename(dir)) || !exists(path.join(dir,path.basename(dir)+'.ark'))) fail('folder');
    prefix=path.join('SavedArksLocal',path.basename(dir));
  }
  const live=path.join(g.root,'ShooterGame','Saved');
  L.plain(src,true);
  for (const [a,b] of [[live,src],[src,live]]) {
    const rel=path.relative(a,b);
    if(!path.isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+path.sep))fail('folder');
  }
  // A selection inside an assistant snapshot must also pass its manifest.
  let top=src;
  for(let i=0;i<5;i++,top=path.dirname(top)){
    const file=path.join(top,'backup.json');
    if (/^ARK-Saves-/i.test(path.basename(top)) || exists(file)) {
      if (top.endsWith('.partial') || !exists(file) ||
          key(path.join(top,'ShooterGame','Saved'))!==key(src))fail('manifest');
      if (L.plain(file).size>32*1024**2)fail('manifest');
      try {
        const rows=JSON.parse(fs.readFileSync(file,'utf8')).files;
        manifest=new Map(rows.map(f=>[key(f.name),f]));
        if(manifest.size!==rows.length)fail('manifest');
      } catch { fail('manifest'); }
      break;
    }
    if(top===path.dirname(top))break;
  }
  return {src, live, prefix, manifest};
}
async function inventory(root, external=false) {
  const rows=[];
  async function walk(dir,depth) {
    if(depth>50)fail('folder');
    L.plain(dir,true);
    for(const entry of await io.readdir(dir,{withFileTypes:true})){
      safeName(entry.name);
      const file=path.join(dir,entry.name), name=path.relative(root,file);
      if(entry.isSymbolicLink())fail('link');
      if(entry.isDirectory()){
        if(external && !depth && /^(Logs|Crashes|Temp|Cache|DerivedDataCache)$/i.test(name))continue;
        rows.push({name,dir:true});
        await walk(file,depth+1);
      } else {
        const st=L.plain(file);
        rows.push({name,bytes:st.size,mtime:st.mtimeMs});
      }
    }
  }
  await walk(root,0);
  return rows.sort((a,b)=>a.name.localeCompare(b.name));
}
function isSave(name) {
  return !/^Config[\\/]/i.test(name) &&
    /\.(ark|arkprofile|arktribe|sav|arkbak|profilebak|tribebak|arkprofilebak|arktribebak)$/i.test(name);
}
async function inspect(g,folder) {
  if(L.running().game)fail('running');
  const {src,live,prefix,manifest}=resolveSource(g,folder);
  L.plain(path.dirname(live),true);
  const current=exists(live)?await inventory(live):null;
  const merged=new Map((current||[]).map(f=>[key(f.name),f]));
  const rows=(await inventory(src,true)).filter(f=>!f.dir);
  if(manifest && rows.length!==manifest.size)fail('manifest');
  let count=0, bytes=0, replace=0;
  for(const f of rows) {
    const expected=manifest?.get(key(f.name));
    if(manifest && (expected?.bytes!==f.bytes || !/^[a-f0-9]{64}$/.test(expected.sha256)))fail('manifest');
    const name=path.join(prefix,f.name);
    if(!isSave(name))continue;
    if(!f.bytes && !/bak$/i.test(name))fail('empty');
    const old=merged.get(key(name));
    if(!f.bytes)continue;
    if(old?.dir || old?.source)fail('folder');
    if(old)replace++;
    const source=path.join(src,f.name);
    const hash=await digest(source);
    if(manifest && expected.sha256!==hash)fail('manifest');
    merged.set(key(name),{...f,name,source,hash});
    count++;bytes+=f.bytes;
  }
  if(!count)fail('empty');
  const files=[...merged.values()];
  const needed=files.reduce((n,f)=>n+(f.bytes||0),0);
  const disk=await io.statfs(path.dirname(live));
  if(disk.bavail*disk.bsize<needed+1024**2)fail('space');
  const summary={src,live,count,bytes,replace,needed,verified:!!manifest};
  const stamp=crypto.hash('sha256',JSON.stringify([summary,current,files]));
  return {summary,stamp,folder,files,current};
}
async function restore(g,plan,progress=()=>{}) {
  const lock=path.join(path.dirname(g.work),'update.instance');
  L.folder(path.dirname(lock));
  if(exists(lock))fail('locked');
  fs.writeFileSync(lock,String(process.pid),{flag:'wx'});
  let stage;
  try{
    const fresh=await inspect(g,plan.folder);
    if(fresh.stamp!==plan.stamp)fail('changed');
    const {live}=fresh.summary, dir=path.dirname(live);
    const id=crypto.randomUUID();
    const temp=path.join(dir,'.ark-restore-'+id);
    const previous=path.join(dir,'ARK-Before-Restore-'+id);
    await io.mkdir(temp);
    stage=temp;
    let count=0;
    const total=fresh.files.filter(f=>!f.dir).length;
    for(const f of fresh.files){
      const to=path.join(stage,f.name);
      if(f.dir){L.folder(to);continue;}
      const from=f.source||path.join(live,f.name);
      L.plain(from);
      L.folder(path.dirname(to));
      await io.copyFile(from,to,fs.constants.COPYFILE_EXCL);
      if(L.plain(to).size!==f.bytes || await digest(to)!==(f.hash||await digest(from)))fail('changed');
      progress({count:++count,files:total});
    }
    const before=exists(live)?await inventory(live):null;
    if(JSON.stringify(before)!==JSON.stringify(fresh.current))fail('changed');
    if(L.running().game)fail('running');
    // Keep the original tree intact. No async work between the two renames.
    L.plain(dir,true);
    L.plain(stage,true);
    if(before)fs.renameSync(live,previous);
    try { fs.renameSync(stage,live);stage=null; }
    catch(error){
      if(before){
        try {fs.renameSync(previous,live);}
        catch {throw Object.assign(Error('rollback'),{backupCode:'rollback',previous});}
      }
      throw error;
    }
    return {previous:before?previous:null,count:fresh.summary.count};
  } finally {
    try {if(stage)await io.rm(stage,{recursive:true,force:true});}
    finally {fs.unlinkSync(lock);}
  }
}
module.exports={inspect,restore};
