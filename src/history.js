'use strict';
// No directory deletion. Only inspect completed, older build pairs in this library.
// Revalidate the preview under the same exclusive lock used by the updater.
const fs = require('node:fs'), path = require('node:path');
const { setImmediate: yieldIO } = require('node:timers/promises');
const { plain, check, parse, sha, APP } = require('./local');
const base = g => path.join(g.apps,'.ark-update-assistant',String(APP));
const exists = file => !!fs.lstatSync(file,{throwIfNoEntry:false});
function unchanged(g) {
  plain(g.file);
  check(fs.readFileSync(g.file,'utf8') === g.text,'Steam 安装记录已变更，请重新检测');
}
async function inspect(g, preview) {
  const root = base(g), files = new Map();
  let bytes = 0, removed = 0, skipped = 0, protectedJobs = 0;
  unchanged(g);
  if (exists(root)) {
    plain(root,true);
    for (const name of fs.readdirSync(root)) {
      if (!/^\d{1,20}-\d{1,20}$/.test(name)) continue;
      const dir = path.join(root,name);
      try {
        plain(dir,true);
        const [from,to] = name.split('-');
        if (BigInt(from)>=BigInt(to) || BigInt(to)>BigInt(g.build) ||
            path.resolve(dir)===path.resolve(g.work) || exists(path.join(dir,'started.json'))) {
          protectedJobs++;
          continue;
        }
        const acf = path.join(dir,'appmanifest.backup');
        if (!exists(acf) || plain(acf).size > 4*1024**2) continue;
        const old = parse(fs.readFileSync(acf,'utf8'));
        if(old.build!==from || old.target!==to || old.dir!==g.dir) continue;
        for (const depot of old.depots) {
          const sub = path.join(dir,String(depot.id));
          if(!exists(sub)) continue;
          plain(sub,true);
          for(const item of fs.readdirSync(sub)) {
            if (!/^[a-f0-9]{40}\.chunk$/.test(item)) continue;
            await yieldIO();
            const file = path.join(sub,item);
            try {
              const st = plain(file);
              if (!st.size || st.size > 16*1024**2 || sha(fs.readFileSync(file))!==item.slice(0,40)) {
                skipped++;
                continue;
              }
              const identity = st.dev+'-'+st.ino+'-'+st.size+'-'+st.mtimeMs;
              if(preview) {
                if(preview.files.get(file)!==identity || exists(path.join(dir,'started.json'))) continue;
                unchanged(g);
                const current = plain(file);
                if(current.ino!==st.ino || current.dev!==st.dev || current.mtimeMs!==st.mtimeMs) continue;
                fs.unlinkSync(file);
                removed+=st.size;
              } else {
                files.set(file,identity);
                bytes+=st.size;
              }
            } catch { skipped++; }
          }
        }
      } catch { skipped++; }
    }
  }
  return {bytes,files,removed,skipped,protectedJobs};
}
async function clean(g, preview) {
  const root = base(g);
  plain(root,true);
  const lock = path.join(root,'update.instance');
  fs.writeFileSync(lock,String(process.pid),{flag:'wx'});
  try { return await inspect(g,preview); }
  finally { fs.unlinkSync(lock); }
}
module.exports = {inspect, clean};
