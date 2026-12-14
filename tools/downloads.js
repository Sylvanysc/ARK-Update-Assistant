'use strict';
// Shared by the GitHub Actions job and the maintainer's local dashboard.
function snapshot(pages,retired=require('./replaced-assets.json')) {
  if(!Array.isArray(pages)||!pages.every(Array.isArray))throw Error('Missing pages');
  const rows=[],tags=new Set();
  let total=0;
  for(const rel of pages.flat()){
    const tag=rel.tag_name;
    if(rel.draft||!/^v[0-9][0-9a-zA-Z._-]*$/.test(tag))continue;
    const assets=rel.assets.filter(a=>a.state==='uploaded'&&a.name==='ARK-Update-Assistant-'+tag+'-win-x64.zip');
    if(!assets.length)continue;
    let zip=assets[0].download_count;
    if(tags.has(tag)||assets.length!==1||!Number.isSafeInteger(zip)||zip<0)throw Error('Invalid or duplicate count');
    // GitHub starts a fresh counter when an asset is replaced under the same tag.
    const seen=new Set([assets[0].id]);
    for(const old of retired){
      if(old.tag!==tag||seen.has(old.id))continue;
      if(!Number.isSafeInteger(old.id)||old.id<=0||!Number.isSafeInteger(old.download_count)||old.download_count<0)throw Error('Invalid archived asset');
      seen.add(old.id);
      zip+=old.download_count;
    }
    total+=zip;
    tags.add(tag);
    rows.push({tag,time:new Date(rel.published_at).toISOString(),zip});
  }
  if(!rows.length||!Number.isSafeInteger(total))throw Error('Invalid release snapshot');
  rows.sort((a,b)=>b.time.localeCompare(a.time));
  return {at:new Date().toISOString(),rows};
}
module.exports={snapshot};
if(require.main===module){
  const pages=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
  console.log(JSON.stringify(snapshot(pages)));
}
